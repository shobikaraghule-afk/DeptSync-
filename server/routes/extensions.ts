import express, { type Response } from 'express';
import {
  createNotification,
  db,
  getProgrammeAcademicConfigs,
  logActivity,
  logAudit,
} from '../db.ts';
import {
  canAccessModule,
  canPublishCampusEvent,
  getActiveEventCoordinatorNames,
  hasPermission,
  type AuthedRequest,
} from '../auth.ts';
import { requireAuth } from './core.ts';
import { findOverlappingBookingAcrossRange } from './operations.ts';
import {
  ACADEMIC_CATEGORIES,
  inferProgrammeCategory,
  PROGRAMMES_BY_CATEGORY,
  programmeMatches,
  type AcademicCategory,
} from '../../src/shared/types.ts';
import {
  getSectionsForProgramme,
  getSubjectsForProgramme,
  isValidAcademicCategory,
  sectionMatches,
} from '../../src/shared/academicConfig.ts';
import {
  compareDateTimes,
  daysBetweenDateStr,
  getNowKolkata,
  normalizeTimeStr,
  validateActualHostelReturn,
  validateEventSchedule,
  validateHostelSchedule,
  validateLibraryDates,
} from '../../src/shared/dateTimeValidation.ts';

export const extensionsRouter = express.Router();

function sanitizeHttpLinks(rawLinks: unknown): { valid: boolean; links: string[] } {
  if (!Array.isArray(rawLinks)) return { valid: true, links: [] };
  const cleaned: string[] = [];
  for (const item of rawLinks) {
    const str = String(item || '').trim();
    if (!str) continue;
    try {
      const parsed = new URL(str);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, links: [] };
      }
      cleaned.push(parsed.toString());
    } catch {
      return { valid: false, links: [] };
    }
  }
  return { valid: true, links: cleaned };
}

function isSafeAttachmentUrl(url: unknown): boolean {
  if (url === null || url === undefined || url === '') return true;
  const s = String(url).trim();
  if (s.startsWith('/uploads/') || s.startsWith('/api/files/')) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function canManageAnnouncementLifecycle(
  user: NonNullable<AuthedRequest['authUser']>,
  existing: Record<string, unknown>
): boolean {
  if (['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) return true;
  const pub = canPublishCampusEvent(user);
  if (pub.scopedEventNames !== null) {
    if (String(existing.category) !== 'Events') return false;
    const evtName = existing.event_name ? String(existing.event_name).trim().toLowerCase() : '';
    if (!evtName) return false;
    return pub.scopedEventNames.some((n) => n.trim().toLowerCase() === evtName);
  }
  if (String(existing.publisher_id) === user.id && pub.allowed) return true;
  if (String(existing.category) === 'Events' && user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member' && String(existing.publisher_id) === user.id) {
    return true;
  }
  return false;
}

// ==========================================
// 1. EVENTS & INFO (CAMPUS MODULE)
// ==========================================

extensionsRouter.get('/events-info', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const pub = canPublishCampusEvent(user);
  const coordNames = getActiveEventCoordinatorNames(user);
  const isEventApprover = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);

  const rows = db.prepare(`
    SELECT e.*,
           COALESCE(h.display_name, h.hall_name) AS hall_name,
           h.capacity_label AS hall_capacity_label,
           fb.status AS hall_booking_status
    FROM campus_events_info e
    LEFT JOIN campus_halls h ON h.id = e.hall_id
    LEFT JOIN facility_bookings fb ON fb.id = e.hall_booking_id
    ORDER BY e.created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const regStats = db.prepare(`
    SELECT event_id,
           SUM(CASE WHEN status != 'Cancelled' THEN 1 ELSE 0 END) AS reg_count,
           SUM(CASE WHEN status = 'Checked In' THEN 1 ELSE 0 END) AS attended_count
    FROM event_registrations
    GROUP BY event_id
  `).all() as Array<{ event_id: string; reg_count: number; attended_count: number }>;
  const regMap = new Map<string, { regCount: number; attendedCount: number }>();
  for (const rs of regStats) {
    regMap.set(rs.event_id, { regCount: Number(rs.reg_count || 0), attendedCount: Number(rs.attended_count || 0) });
  }

  const fbStats = db.prepare(`
    SELECT event_id, COUNT(*) AS fb_count
    FROM event_feedback
    GROUP BY event_id
  `).all() as Array<{ event_id: string; fb_count: number }>;
  const fbMap = new Map<string, number>();
  for (const fs of fbStats) fbMap.set(fs.event_id, Number(fs.fb_count || 0));

  const myRegs = db.prepare(`
    SELECT * FROM event_registrations
    WHERE participant_user_id = ?
    ORDER BY created_at DESC
  `).all(user.id) as Array<Record<string, unknown>>;
  const myRegMap = new Map<string, Record<string, unknown>>();
  for (const mr of myRegs) {
    const eid = String(mr.event_id);
    const existing = myRegMap.get(eid);
    if (!existing || (String(existing.status) === 'Cancelled' && String(mr.status) !== 'Cancelled')) {
      myRegMap.set(eid, mr);
    }
  }

  const myFbRows = db.prepare(`SELECT event_id FROM event_feedback WHERE participant_user_id = ?`).all(user.id) as Array<{ event_id: string }>;
  const myFbSet = new Set(myFbRows.map((x) => String(x.event_id)));

  const formRows = db.prepare(`
    SELECT event_id, form_status, form_title, open_date, close_date, questions_json
    FROM event_registration_forms
  `).all() as Array<Record<string, unknown>>;
  const formSummaryMap = new Map<string, {
    exists: boolean;
    formStatus: 'Draft' | 'Published' | 'Closed';
    formTitle: string;
    openDate: string | null;
    closeDate: string | null;
    questionCount: number;
  }>();
  for (const fr of formRows) {
    let qCount = 0;
    try {
      const parsed = JSON.parse(String(fr.questions_json || '[]'));
      if (Array.isArray(parsed)) qCount = parsed.length;
    } catch {
      qCount = 0;
    }
    formSummaryMap.set(String(fr.event_id), {
      exists: true,
      formStatus: (fr.form_status ? String(fr.form_status) : 'Draft') as 'Draft' | 'Published' | 'Closed',
      formTitle: String(fr.form_title || ''),
      openDate: fr.open_date ? String(fr.open_date) : null,
      closeDate: fr.close_date ? String(fr.close_date) : null,
      questionCount: qCount,
    });
  }

  const visibleRows = rows.filter((r) => {
    const cat = String(r.category);
    const approvalStatus = String(r.approval_status || 'Approved');
    const pubStatus = String(r.publication_status || 'Published');
    const isCreator = String(r.publisher_id) === user.id;
    const evtName = r.event_name ? String(r.event_name).trim().toLowerCase() : '';
    const isScopedCoord = Boolean(evtName && coordNames.some((n) => n.trim().toLowerCase() === evtName));
    const canInspectHidden = isEventApprover || isCreator || (cat === 'Events' && isScopedCoord);

    if (pubStatus === 'Unpublished' && !canInspectHidden) return false;
    if (cat === 'Events' && approvalStatus !== 'Approved' && !canInspectHidden) return false;
    return true;
  });

  res.json({
    canPublish: pub.allowed,
    canApproveEvents: isEventApprover,
    scopedEventNames: pub.scopedEventNames,
    items: visibleRows.map((r) => {
      const id = String(r.id);
      const counts = regMap.get(id) ?? { regCount: 0, attendedCount: 0 };
      const myRegRow = myRegMap.get(id);
      let myRegistration = null;
      if (myRegRow) {
        let teamMembers: Array<{ name: string; rollNumber?: string; department?: string }> = [];
        try {
          const parsed = JSON.parse(String(myRegRow.team_members_json || '[]'));
          if (Array.isArray(parsed)) teamMembers = parsed;
        } catch {
          teamMembers = [];
        }
        let responses = [];
        try {
          const parsedResp = JSON.parse(String(myRegRow.responses_json || '[]'));
          if (Array.isArray(parsedResp)) responses = parsedResp;
        } catch {
          responses = [];
        }
        myRegistration = {
          id: String(myRegRow.id),
          eventId: String(myRegRow.event_id),
          formId: myRegRow.form_id ? String(myRegRow.form_id) : null,
          registrationType: String(myRegRow.registration_type) as 'Individual' | 'Team',
          teamName: myRegRow.team_name ? String(myRegRow.team_name) : null,
          participantUserId: myRegRow.participant_user_id ? String(myRegRow.participant_user_id) : null,
          participantName: String(myRegRow.participant_name),
          participantCode: myRegRow.participant_code ? String(myRegRow.participant_code) : null,
          department: myRegRow.department ? String(myRegRow.department) : null,
          classSection: myRegRow.class_section ? String(myRegRow.class_section) : null,
          teamMembers,
          responses,
          qrToken: String(myRegRow.qr_token),
          status: String(myRegRow.status) as 'Registered' | 'Checked In' | 'Cancelled',
          attendedAt: myRegRow.attended_at ? String(myRegRow.attended_at) : null,
          attendanceRecordedByName: myRegRow.attendance_recorded_by_name ? String(myRegRow.attendance_recorded_by_name) : null,
          certificateCode: myRegRow.certificate_code ? String(myRegRow.certificate_code) : null,
          certificateIssuedAt: myRegRow.certificate_issued_at ? String(myRegRow.certificate_issued_at) : null,
          createdAt: String(myRegRow.created_at),
        };
      }
      return {
        id,
        category: String(r.category) as 'Events' | 'General Information',
        announcementType: String(r.announcement_type),
        title: String(r.title),
        eventName: r.event_name ? String(r.event_name) : null,
        description: String(r.description),
        startDate: r.start_date ? String(r.start_date) : null,
        endDate: r.end_date ? String(r.end_date) : null,
        startTime: r.start_time ? String(r.start_time) : null,
        endTime: r.end_time ? String(r.end_time) : null,
        eligibility: r.eligibility ? String(r.eligibility) : null,
        targetAudience: r.target_audience ? String(r.target_audience) : null,
        attachments: JSON.parse(String(r.attachments || '[]')),
        links: JSON.parse(String(r.links || '[]')),
        publisherId: String(r.publisher_id),
        publisherName: String(r.publisher_name),
        publisherRole: String(r.publisher_role),
        createdAt: String(r.created_at),
        publicationStatus: (r.publication_status ? String(r.publication_status) : 'Published') as 'Published' | 'Unpublished',
        publishedAt: r.published_at ? String(r.published_at) : String(r.created_at),
        unpublishedAt: r.unpublished_at ? String(r.unpublished_at) : null,
        unpublishedByName: r.unpublished_by_name ? String(r.unpublished_by_name) : null,
        eventStatus: (r.event_status ? String(r.event_status) : 'Active') as 'Active' | 'Cancelled',
        cancelledAt: r.cancelled_at ? String(r.cancelled_at) : null,
        cancelledByName: r.cancelled_by_name ? String(r.cancelled_by_name) : null,
        cancelReason: r.cancel_reason ? String(r.cancel_reason) : null,
        approvalStatus: (r.approval_status ? String(r.approval_status) : 'Approved') as 'Pending Approval' | 'Approved' | 'Rejected',
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        approvedAt: r.approved_at ? String(r.approved_at) : null,
        approvalNote: r.approval_note ? String(r.approval_note) : null,
        approvalHistory: JSON.parse(String(r.approval_history || '[]')),
        hallId: r.hall_id ? String(r.hall_id) : null,
        hallName: r.hall_name ? String(r.hall_name) : null,
        hallCapacityLabel: r.hall_capacity_label ? String(r.hall_capacity_label) : null,
        hallBookingId: r.hall_booking_id ? String(r.hall_booking_id) : null,
        hallBookingStatus: r.hall_booking_status ? String(r.hall_booking_status) : null,
        registrationMode: (r.registration_mode ? String(r.registration_mode) : 'Both') as 'Individual' | 'Team' | 'Both',
        maxTeamSize: Number(r.max_team_size || 4),
        registrationDeadline: r.registration_deadline ? String(r.registration_deadline) : null,
        scheduleNotes: r.schedule_notes ? String(r.schedule_notes) : null,
        registrationFormSummary: formSummaryMap.get(id) ?? {
          exists: false,
          formStatus: null,
          formTitle: null,
          openDate: null,
          closeDate: null,
          questionCount: 0,
        },
        registrationCount: counts.regCount,
        attendedCount: counts.attendedCount,
        feedbackCount: fbMap.get(id) ?? 0,
        myRegistration,
        myFeedbackSubmitted: myFbSet.has(id),
      };
    }),
  });
});

extensionsRouter.post('/events-info', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const pub = canPublishCampusEvent(user);
  if (!pub.allowed) {
    res.status(403).json({ error: 'You do not have permission to publish campus Events & Info.' });
    return;
  }

  const {
    category,
    announcementType,
    title,
    eventName,
    description,
    startDate,
    endDate,
    startTime,
    endTime,
    eligibility,
    targetAudience,
    attachments,
    links,
    hallId,
    registrationMode,
    maxTeamSize,
    registrationDeadline,
    scheduleNotes,
  } = req.body ?? {};

  if (!['Events', 'General Information'].includes(category) || !announcementType || !title || !description) {
    res.status(400).json({ error: 'Category, announcement type, title, and description are required.' });
    return;
  }

  const cleanLinks = sanitizeHttpLinks(links);
  if (!cleanLinks.valid) {
    res.status(400).json({ error: 'External links must start with http:// or https://.' });
    return;
  }

  // Event Coordinator with no standing publishing role/designation is scoped strictly to their assigned event
  if (pub.scopedEventNames !== null) {
    if (category !== 'Events') {
      res.status(403).json({ error: 'Event Coordinator designation only permits publishing announcements for your assigned event.' });
      return;
    }
    const cleanEvent = String(eventName || '').trim().toLowerCase();
    const matches = pub.scopedEventNames.some((n) => n.trim().toLowerCase() === cleanEvent);
    if (!cleanEvent || !matches) {
      res.status(403).json({
        error: `Event Coordinator publishing is scoped strictly to your assigned event(s): ${pub.scopedEventNames.join(', ')}.`,
      });
      return;
    }
  }

  const cleanHallId = category === 'Events' && hallId ? String(hallId).trim() : null;
  if (category === 'Events' || startDate || registrationDeadline) {
    const evtErr = validateEventSchedule({
      startDate,
      endDate,
      startTime,
      endTime,
      registrationDeadline,
      requireFuture: true,
    });
    if (evtErr) {
      res.status(400).json({ error: evtErr });
      return;
    }
  }

  const cleanEvtStartTime = startTime ? normalizeTimeStr(String(startTime)) : null;
  const cleanEvtEndTime = endTime ? normalizeTimeStr(String(endTime)) : null;
  let hallRow: Record<string, unknown> | undefined;
  if (cleanHallId) {
    if (!startDate || !cleanEvtStartTime || !cleanEvtEndTime) {
      res.status(400).json({ error: 'Event start date, start time, and end time are required when booking a hall venue.' });
      return;
    }
    if (compareDateTimes(String(endDate || startDate).trim(), cleanEvtEndTime, String(startDate).trim(), cleanEvtStartTime) <= 0) {
      res.status(400).json({ error: 'Event end date/time must be after start date/time to reserve a hall venue.' });
      return;
    }
    hallRow = db.prepare('SELECT id, hall_name, display_name, is_available, COALESCE(is_active, 1) AS is_active FROM campus_halls WHERE id = ?').get(cleanHallId) as Record<string, unknown> | undefined;
    if (!hallRow || !hallRow.is_active || !hallRow.is_available) {
      res.status(400).json({ error: 'Selected hall venue is unavailable.' });
      return;
    }
    const overlap = findOverlappingBookingAcrossRange(
      'Hall',
      cleanHallId,
      String(startDate).trim(),
      String(endDate || startDate).trim(),
      cleanEvtStartTime,
      cleanEvtEndTime
    );
    if (overlap) {
      const hName = String(hallRow.display_name || hallRow.hall_name);
      res.status(409).json({
        error: `Hall conflict: ${hName} is already ${String(overlap.status).toLowerCase()} for ${overlap.start_time}–${overlap.end_time} on ${overlap.conflict_date}.`,
      });
      return;
    }
  }

  const id = `EVT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const activeDesigs = user.designations
    .filter((d) => d.isActive && (!d.expiresAt || new Date(d.expiresAt).getTime() >= Date.now()))
    .map((d) => d.designation);
  const roleLabel = activeDesigs.length > 0 ? `${user.baseRole} (${activeDesigs.join(', ')})` : user.baseRole;

  const isApprover = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);
  const approvalStatus = category === 'Events' && !isApprover ? 'Pending Approval' : 'Approved';
  const approvalHistory = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: approvalStatus,
      note: approvalStatus === 'Pending Approval' ? 'Submitted for event approval.' : 'Published and approved.',
      changedAt: now,
    },
  ];

  const cleanRegMode = ['Individual', 'Team', 'Both'].includes(registrationMode) ? String(registrationMode) : 'Both';
  const cleanMaxTeamSize = Math.min(20, Math.max(2, Number(maxTeamSize || 4) || 4));
  let hallBookingId: string | null = null;
  let hallBookingStatus: string | null = null;

  db.exec('BEGIN');
  try {
    if (cleanHallId && hallRow) {
      hallBookingId = `BK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const hallAutoApprove = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
      hallBookingStatus = hallAutoApprove ? 'Approved' : 'Pending';
      const facilityName = String(hallRow.display_name || hallRow.hall_name);
      db.prepare(`
        INSERT INTO facility_bookings (
          id, facility_kind, facility_id, facility_name, booking_date, start_time, end_time, shift,
          purpose, department, status, requested_by, requested_by_name, approved_by, approved_by_name, created_at, updated_at
        ) VALUES (?, 'Hall', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        hallBookingId,
        cleanHallId,
        facilityName,
        String(startDate).trim(),
        cleanEvtStartTime,
        cleanEvtEndTime,
        `Event: ${String(title).trim()}`,
        user.department ?? 'Campus Events',
        hallBookingStatus,
        user.id,
        user.fullName,
        hallAutoApprove ? user.id : null,
        hallAutoApprove ? user.fullName : null,
        now,
        now
      );
      db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Created', ?, ?, ?, ?)`)
        .run(hallBookingId, `Created from Event Management for "${String(title).trim()}" (${hallBookingStatus})`, user.id, user.fullName, now);
    }

    db.prepare(`
      INSERT INTO campus_events_info (
        id, category, announcement_type, title, event_name, description,
        start_date, end_date, start_time, end_time, eligibility, target_audience,
        attachments, links, publisher_id, publisher_name, publisher_role, created_at,
        publication_status, published_at, event_status,
        approval_status, approved_by, approved_by_name, approved_at, approval_history,
        hall_id, hall_booking_id, registration_mode, max_team_size, registration_deadline, schedule_notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Published', ?, 'Active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(category),
      String(announcementType).trim(),
      String(title).trim(),
      eventName ? String(eventName).trim() : null,
      String(description).trim(),
      startDate ? String(startDate).trim() : null,
      endDate ? String(endDate).trim() : null,
      cleanEvtStartTime,
      cleanEvtEndTime,
      eligibility ? String(eligibility).trim() : null,
      targetAudience ? String(targetAudience).trim() : null,
      JSON.stringify(Array.isArray(attachments) ? attachments : []),
      JSON.stringify(cleanLinks.links),
      user.id,
      user.fullName,
      roleLabel,
      now,
      now,
      approvalStatus,
      approvalStatus === 'Approved' ? user.id : null,
      approvalStatus === 'Approved' ? user.fullName : null,
      approvalStatus === 'Approved' ? now : null,
      JSON.stringify(approvalHistory),
      cleanHallId,
      hallBookingId,
      cleanRegMode,
      cleanMaxTeamSize,
      registrationDeadline ? String(registrationDeadline).trim() : null,
      scheduleNotes ? String(scheduleNotes).trim() : null,
      now
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (approvalStatus === 'Pending Approval') {
    for (const aid of ['DEMO-CA-001', 'DEMO-HOD-001', 'DEMO-SA-001']) {
      if (aid !== user.id) {
        createNotification(
          aid,
          'Event Pending Approval',
          `${user.fullName} submitted "${String(title).trim()}" for college event approval.`,
          'events-info',
          id
        );
      }
    }
  }
  if (hallBookingId && hallBookingStatus === 'Pending' && hallRow) {
    createNotification(
      'DEMO-CA-001',
      'New Hall Booking Request (Event)',
      `${user.fullName} requested ${String(hallRow.display_name || hallRow.hall_name)} on ${startDate} (${startTime}–${endTime}) for event "${String(title).trim()}".`,
      'hall-booking',
      hallBookingId
    );
  }

  logAudit(user.id, user.fullName, 'PUBLISH_EVENT_INFO', 'campus_events_info', id, null, { category, title, eventName, approvalStatus, hallId: cleanHallId }, user.baseRole, 'Events & Info', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Published ${category}: ${String(title).trim()}`, 'Events & Info', id, { category, approvalStatus }, user.department);
  res.status(201).json({ id, approvalStatus, hallBookingId, hallBookingStatus });
});

extensionsRouter.put('/events-info/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const pub = canPublishCampusEvent(user);
  if (!pub.allowed) {
    res.status(403).json({ error: 'You do not have permission to edit campus Events & Info.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Announcement not found.' });
    return;
  }

  const {
    category,
    announcementType,
    title,
    eventName,
    description,
    startDate,
    endDate,
    startTime,
    endTime,
    eligibility,
    targetAudience,
    attachments,
    links,
    hallId,
    registrationMode,
    maxTeamSize,
    registrationDeadline,
    scheduleNotes,
  } = req.body ?? {};

  const nextCategory = category ? String(category) : String(existing.category);
  const nextType = announcementType ? String(announcementType).trim() : String(existing.announcement_type);
  const nextTitle = title ? String(title).trim() : String(existing.title);
  const nextDesc = description ? String(description).trim() : String(existing.description);
  const nextEventName = eventName !== undefined ? (eventName ? String(eventName).trim() : null) : (existing.event_name ? String(existing.event_name) : null);

  if (!['Events', 'General Information'].includes(nextCategory) || !nextType || !nextTitle || !nextDesc) {
    res.status(400).json({ error: 'Category, announcement type, title, and description are required.' });
    return;
  }

  if (links !== undefined) {
    const cleanLinks = sanitizeHttpLinks(links);
    if (!cleanLinks.valid) {
      res.status(400).json({ error: 'External links must start with http:// or https://.' });
      return;
    }
  }

  if (pub.scopedEventNames !== null) {
    if (String(existing.publisher_id) !== user.id || nextCategory !== 'Events') {
      res.status(403).json({ error: 'Event Coordinator editing is restricted to your own assigned event announcements.' });
      return;
    }
    const cleanEvent = (nextEventName || '').trim().toLowerCase();
    const matches = pub.scopedEventNames.some((n) => n.trim().toLowerCase() === cleanEvent);
    if (!cleanEvent || !matches) {
      res.status(403).json({
        error: `Event Coordinator editing is scoped strictly to your assigned event(s): ${pub.scopedEventNames.join(', ')}.`,
      });
      return;
    }
  } else if (user.baseRole === 'Student' && String(existing.publisher_id) !== user.id) {
    res.status(403).json({ error: 'Students can only edit their own published announcements.' });
    return;
  }

  const nextStartDate = startDate !== undefined ? (startDate ? String(startDate).trim() : null) : (existing.start_date ? String(existing.start_date) : null);
  const nextEndDate = endDate !== undefined ? (endDate ? String(endDate).trim() : null) : (existing.end_date ? String(existing.end_date) : null);
  const nextStartTime = startTime !== undefined ? (startTime ? String(startTime).trim() : null) : (existing.start_time ? String(existing.start_time) : null);
  const nextEndTime = endTime !== undefined ? (endTime ? String(endTime).trim() : null) : (existing.end_time ? String(existing.end_time) : null);
  const nextHallId =
    nextCategory !== 'Events'
      ? null
      : hallId !== undefined
        ? (hallId ? String(hallId).trim() : null)
        : (existing.hall_id ? String(existing.hall_id) : null);

  const normNextStartTime = nextStartTime ? normalizeTimeStr(String(nextStartTime)) : null;
  const normNextEndTime = nextEndTime ? normalizeTimeStr(String(nextEndTime)) : null;
  const existingNormStart = existing.start_time ? normalizeTimeStr(String(existing.start_time)) : null;
  const existingNormEnd = existing.end_time ? normalizeTimeStr(String(existing.end_time)) : null;

  const scheduleChanged =
    nextStartDate !== (existing.start_date ? String(existing.start_date) : null) ||
    nextEndDate !== (existing.end_date ? String(existing.end_date) : null) ||
    normNextStartTime !== existingNormStart ||
    normNextEndTime !== existingNormEnd ||
    (registrationDeadline !== undefined && String(registrationDeadline ?? '') !== String(existing.registration_deadline ?? ''));
  if (nextCategory === 'Events' || nextStartDate || registrationDeadline) {
    const existingIsHistorical = Boolean(existing.start_date && String(existing.start_date) < getNowKolkata().date);
    const isAdminHistoricalEdit =
      ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole) &&
      existingIsHistorical &&
      nextStartDate === String(existing.start_date);
    const evtEditErr = validateEventSchedule({
      startDate: nextStartDate,
      endDate: nextEndDate,
      startTime: nextStartTime,
      endTime: nextEndTime,
      registrationDeadline: registrationDeadline !== undefined ? registrationDeadline : existing.registration_deadline,
      requireFuture: !isAdminHistoricalEdit && scheduleChanged,
    });
    if (evtEditErr) {
      res.status(400).json({ error: evtEditErr });
      return;
    }
  }

  let nextHallBookingId = existing.hall_booking_id ? String(existing.hall_booking_id) : null;
  let hallRow: Record<string, unknown> | undefined;
  if (nextHallId) {
    if (!nextStartDate || !normNextStartTime || !normNextEndTime || compareDateTimes(nextEndDate || nextStartDate, normNextEndTime, nextStartDate, normNextStartTime) <= 0) {
      res.status(400).json({ error: 'Valid event date, start time, and end time are required when booking a hall venue.' });
      return;
    }
    hallRow = db.prepare('SELECT id, hall_name, display_name, is_available, COALESCE(is_active, 1) AS is_active FROM campus_halls WHERE id = ?').get(nextHallId) as Record<string, unknown> | undefined;
    if (!hallRow || !hallRow.is_active || !hallRow.is_available) {
      res.status(400).json({ error: 'Selected hall venue is unavailable.' });
      return;
    }
    const overlap = findOverlappingBookingAcrossRange(
      'Hall',
      nextHallId,
      nextStartDate,
      nextEndDate || nextStartDate,
      normNextStartTime,
      normNextEndTime,
      nextHallBookingId ?? undefined
    );
    if (overlap) {
      res.status(409).json({
        error: `Hall conflict: ${String(hallRow.display_name || hallRow.hall_name)} is already ${String(overlap.status).toLowerCase()} for ${overlap.start_time}–${overlap.end_time} on ${overlap.conflict_date}.`,
      });
      return;
    }
  }

  const now = new Date().toISOString();
  const nextRegMode = registrationMode && ['Individual', 'Team', 'Both'].includes(registrationMode)
    ? String(registrationMode)
    : String(existing.registration_mode || 'Both');
  const nextMaxTeamSize = maxTeamSize !== undefined ? Math.min(20, Math.max(2, Number(maxTeamSize) || 4)) : Number(existing.max_team_size || 4);

  db.exec('BEGIN');
  try {
    if (!nextHallId && nextHallBookingId) {
      db.prepare(`UPDATE facility_bookings SET status = 'Cancelled', updated_at = ? WHERE id = ?`).run(now, nextHallBookingId);
      db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Cancelled', ?, ?, ?, ?)`)
        .run(nextHallBookingId, 'Hall booking cleared from event schedule.', user.id, user.fullName, now);
      nextHallBookingId = null;
    } else if (nextHallId && hallRow) {
      const facilityName = String(hallRow.display_name || hallRow.hall_name);
      const hallAutoApprove = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
      if (nextHallBookingId) {
        const nextBkStatus = hallAutoApprove ? 'Approved' : 'Pending';
        db.prepare(`
          UPDATE facility_bookings
          SET facility_id = ?, facility_name = ?, booking_date = ?, start_time = ?, end_time = ?,
              purpose = ?, status = ?, updated_at = ?
          WHERE id = ?
        `).run(nextHallId, facilityName, nextStartDate, nextStartTime, nextEndTime, `Event: ${nextTitle}`, nextBkStatus, now, nextHallBookingId);
        db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Rescheduled', ?, ?, ?, ?)`)
          .run(nextHallBookingId, `Updated event schedule: ${facilityName} on ${nextStartDate} (${nextStartTime}–${nextEndTime})`, user.id, user.fullName, now);
      } else {
        nextHallBookingId = `BK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const nextBkStatus = hallAutoApprove ? 'Approved' : 'Pending';
        db.prepare(`
          INSERT INTO facility_bookings (
            id, facility_kind, facility_id, facility_name, booking_date, start_time, end_time, shift,
            purpose, department, status, requested_by, requested_by_name, approved_by, approved_by_name, created_at, updated_at
          ) VALUES (?, 'Hall', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          nextHallBookingId,
          nextHallId,
          facilityName,
          nextStartDate,
          nextStartTime,
          nextEndTime,
          `Event: ${nextTitle}`,
          user.department ?? 'Campus Events',
          nextBkStatus,
          user.id,
          user.fullName,
          hallAutoApprove ? user.id : null,
          hallAutoApprove ? user.fullName : null,
          now,
          now
        );
        db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Created', ?, ?, ?, ?)`)
          .run(nextHallBookingId, `Created from Event Management for "${nextTitle}" (${nextBkStatus})`, user.id, user.fullName, now);
      }
    }

    db.prepare(`
      UPDATE campus_events_info
      SET category = ?, announcement_type = ?, title = ?, event_name = ?, description = ?,
          start_date = ?, end_date = ?, start_time = ?, end_time = ?, eligibility = ?, target_audience = ?,
          attachments = ?, links = ?, hall_id = ?, hall_booking_id = ?,
          registration_mode = ?, max_team_size = ?, registration_deadline = ?, schedule_notes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextCategory,
      nextType,
      nextTitle,
      nextEventName,
      nextDesc,
      nextStartDate,
      nextEndDate,
      normNextStartTime,
      normNextEndTime,
      eligibility !== undefined ? (eligibility ? String(eligibility).trim() : null) : (existing.eligibility ? String(existing.eligibility) : null),
      targetAudience !== undefined ? (targetAudience ? String(targetAudience).trim() : null) : (existing.target_audience ? String(existing.target_audience) : null),
      attachments !== undefined ? JSON.stringify(Array.isArray(attachments) ? attachments : []) : String(existing.attachments || '[]'),
      links !== undefined ? JSON.stringify(sanitizeHttpLinks(links).links) : String(existing.links || '[]'),
      nextHallId,
      nextHallBookingId,
      nextRegMode,
      nextMaxTeamSize,
      registrationDeadline !== undefined ? (registrationDeadline ? String(registrationDeadline).trim() : null) : (existing.registration_deadline ? String(existing.registration_deadline) : null),
      scheduleNotes !== undefined ? (scheduleNotes ? String(scheduleNotes).trim() : null) : (existing.schedule_notes ? String(existing.schedule_notes) : null),
      now,
      id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const detailsChanged =
    String(existing.title || '') !== nextTitle ||
    String(existing.start_date || '') !== String(nextStartDate || '') ||
    String(existing.end_date || '') !== String(nextEndDate || '') ||
    String(existing.start_time || '') !== String(nextStartTime || '') ||
    String(existing.end_time || '') !== String(nextEndTime || '') ||
    String(existing.hall_id || '') !== String(nextHallId || '') ||
    String(existing.eligibility || '') !== String(eligibility !== undefined ? (eligibility ? String(eligibility).trim() : '') : (existing.eligibility || '')) ||
    String(existing.schedule_notes || '') !== String(scheduleNotes !== undefined ? (scheduleNotes ? String(scheduleNotes).trim() : '') : (existing.schedule_notes || ''));

  if (
    nextCategory === 'Events' &&
    detailsChanged &&
    String(existing.publication_status || 'Published') === 'Published' &&
    String(existing.event_status || 'Active') !== 'Cancelled'
  ) {
    const activeRegistrants = db.prepare(`
      SELECT DISTINCT participant_user_id
      FROM event_registrations
      WHERE event_id = ? AND status != 'Cancelled' AND participant_user_id IS NOT NULL
    `).all(id) as Array<{ participant_user_id: string }>;
    for (const reg of activeRegistrants) {
      createNotification(
        reg.participant_user_id,
        `Event Details Updated: ${nextTitle}`,
        `Schedule or event details were updated by ${user.fullName}. Check Events & Info for updated date, time, or venue details.`,
        'events-info',
        id
      );
    }
  }

  logAudit(user.id, user.fullName, 'UPDATE_EVENT_INFO', 'campus_events_info', id, { title: existing.title, category: existing.category }, { title: nextTitle, category: nextCategory, eventName: nextEventName, hallId: nextHallId }, user.baseRole, 'Events & Info', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Updated ${nextCategory}: ${nextTitle}`, 'Events & Info', id, { category: nextCategory }, user.department);
  res.json({ ok: true });
});

extensionsRouter.patch('/events-info/:id/publication', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Announcement not found.' });
    return;
  }
  if (!canManageAnnouncementLifecycle(user, existing)) {
    res.status(403).json({ error: 'Only the announcement creator or authorised administrators can unpublish or republish this announcement.' });
    return;
  }

  const action = String(req.body?.action || '').trim();
  if (!['Unpublish', 'Republish'].includes(action)) {
    res.status(400).json({ error: 'Action must be Unpublish or Republish.' });
    return;
  }

  const nextPubStatus = action === 'Unpublish' ? 'Unpublished' : 'Published';
  const currentPubStatus = String(existing.publication_status || 'Published');
  if (currentPubStatus === nextPubStatus) {
    res.status(400).json({ error: `Announcement is already ${nextPubStatus.toLowerCase()}.` });
    return;
  }

  const now = new Date().toISOString();
  const note = req.body?.note ? String(req.body.note).trim() : `${action}ed by ${user.fullName}.`;
  let prevHist: Array<Record<string, unknown>> = [];
  try {
    prevHist = JSON.parse(String(existing.approval_history || '[]'));
    if (!Array.isArray(prevHist)) prevHist = [];
  } catch {
    prevHist = [];
  }

  const nextHist = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: nextPubStatus,
      note,
      changedAt: now,
    },
    ...prevHist,
  ];

  if (nextPubStatus === 'Unpublished') {
    db.prepare(`
      UPDATE campus_events_info
      SET publication_status = 'Unpublished', unpublished_at = ?, unpublished_by = ?, unpublished_by_name = ?,
          approval_history = ?, updated_at = ?
      WHERE id = ?
    `).run(now, user.id, user.fullName, JSON.stringify(nextHist), now, id);
  } else {
    db.prepare(`
      UPDATE campus_events_info
      SET publication_status = 'Published', published_at = ?, approval_history = ?, updated_at = ?
      WHERE id = ?
    `).run(now, JSON.stringify(nextHist), now, id);
  }

  logAudit(
    user.id,
    user.fullName,
    nextPubStatus === 'Unpublished' ? 'UNPUBLISH_EVENT_INFO' : 'REPUBLISH_EVENT_INFO',
    'campus_events_info',
    id,
    { publicationStatus: currentPubStatus },
    { publicationStatus: nextPubStatus, note },
    user.baseRole,
    'Events & Info',
    user.department
  );
  logActivity(
    user.id,
    user.fullName,
    user.baseRole,
    `${action}ed ${String(existing.category)}: ${String(existing.title)}`,
    'Events & Info',
    id,
    { publicationStatus: nextPubStatus },
    user.department
  );
  res.json({ ok: true, publicationStatus: nextPubStatus });
});

extensionsRouter.patch('/events-info/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  if (String(existing.category) !== 'Events') {
    res.status(400).json({ error: 'Cancel Event applies only to Events. Use Unpublish for General Information announcements.' });
    return;
  }
  if (!canManageAnnouncementLifecycle(user, existing)) {
    res.status(403).json({ error: 'Only the event creator, assigned coordinator, or authorised administrators can cancel this event.' });
    return;
  }
  if (String(existing.event_status || 'Active') === 'Cancelled') {
    res.status(400).json({ error: 'This event has already been cancelled.' });
    return;
  }

  const cleanReason = String(req.body?.reason || '').trim() || `Cancelled by ${user.fullName}.`;
  const now = new Date().toISOString();
  let prevHist: Array<Record<string, unknown>> = [];
  try {
    prevHist = JSON.parse(String(existing.approval_history || '[]'));
    if (!Array.isArray(prevHist)) prevHist = [];
  } catch {
    prevHist = [];
  }

  const nextHist = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: 'Cancelled',
      note: `Event cancelled: ${cleanReason}`,
      changedAt: now,
    },
    ...prevHist,
  ];

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE campus_events_info
      SET event_status = 'Cancelled', cancelled_at = ?, cancelled_by = ?, cancelled_by_name = ?,
          cancel_reason = ?, approval_history = ?, updated_at = ?
      WHERE id = ?
    `).run(now, user.id, user.fullName, cleanReason, JSON.stringify(nextHist), now, id);

    if (existing.hall_booking_id) {
      const booking = db.prepare('SELECT id, status FROM facility_bookings WHERE id = ?').get(String(existing.hall_booking_id)) as { id: string; status: string } | undefined;
      if (booking && ['Pending', 'Approved'].includes(String(booking.status))) {
        db.prepare(`UPDATE facility_bookings SET status = 'Cancelled', updated_at = ? WHERE id = ?`).run(now, booking.id);
        db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Cancelled', ?, ?, ?, ?)`)
          .run(booking.id, `Hall booking automatically cancelled because event "${String(existing.title)}" was cancelled (${cleanReason}).`, user.id, user.fullName, now);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const activeRegistrants = db.prepare(`
    SELECT DISTINCT participant_user_id
    FROM event_registrations
    WHERE event_id = ? AND status != 'Cancelled' AND participant_user_id IS NOT NULL
  `).all(id) as Array<{ participant_user_id: string }>;

  const notifiedUsers = new Set<string>();
  for (const r of activeRegistrants) {
    if (!r.participant_user_id || notifiedUsers.has(r.participant_user_id)) continue;
    notifiedUsers.add(r.participant_user_id);
    createNotification(
      r.participant_user_id,
      `Event Cancelled: ${String(existing.title)}`,
      `"${String(existing.title)}" has been cancelled by ${user.fullName}. Reason: ${cleanReason}`,
      'events-info',
      id
    );
  }
  if (String(existing.publisher_id) !== user.id && !notifiedUsers.has(String(existing.publisher_id))) {
    createNotification(
      String(existing.publisher_id),
      `Event Cancelled: ${String(existing.title)}`,
      `Your event "${String(existing.title)}" was cancelled by ${user.fullName}. Reason: ${cleanReason}`,
      'events-info',
      id
    );
  }

  logAudit(
    user.id,
    user.fullName,
    'CANCEL_EVENT',
    'campus_events_info',
    id,
    { eventStatus: existing.event_status || 'Active' },
    { eventStatus: 'Cancelled', cancelReason: cleanReason, notifiedParticipants: notifiedUsers.size },
    user.baseRole,
    'Events & Info',
    user.department
  );
  logActivity(
    user.id,
    user.fullName,
    user.baseRole,
    `Cancelled event: ${String(existing.title)}`,
    'Events & Info',
    id,
    { cancelReason: cleanReason },
    user.department
  );

  res.json({ ok: true, eventStatus: 'Cancelled', notifiedCount: notifiedUsers.size });
});

// ==========================================
// 2. COMPLAINTS & FEEDBACK (STUDENT SERVICES)
// ==========================================

const COMPLAINT_HANDLER_ROLES = [
  'Super Admin',
  'Campus Administrator',
  'HOD',
  'Maintenance Staff',
  'Hostel Warden',
  'Librarian',
];

const OPERATIONAL_DEPARTMENTS = [
  'Campus Maintenance',
  'IT & Lab Support',
  'Academic Administration',
  'Hostel Administration',
  'Central Library',
  'Campus Security',
  'Administration',
  'BCA',
  'Computer Science',
];

extensionsRouter.get('/complaints', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'complaints-feedback')) {
    res.status(403).json({ error: 'Not authorised to access Complaints & Feedback.' });
    return;
  }

  const isGlobalHandler = COMPLAINT_HANDLER_ROLES.includes(user.baseRole);
  const canViewConfidentialIdentity = ['Super Admin', 'Campus Administrator', 'HOD', 'Hostel Warden', 'Librarian'].includes(user.baseRole);

  const rows = db.prepare('SELECT * FROM complaints_feedback ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;

  const visible = rows.filter((r) => {
    if (isGlobalHandler) return true;
    if (String(r.assigned_to || '') === user.id) return true;
    return r.submitter_id === user.id;
  });

  const canHandleAny = isGlobalHandler || visible.some((r) => String(r.assigned_to || '') === user.id);

  const assignableUsers = isGlobalHandler
    ? (db.prepare(`
        SELECT id, full_name, base_role, department, job_title
        FROM users
        WHERE is_active = 1 AND base_role != 'Student'
        ORDER BY base_role ASC, full_name ASC
      `).all() as Array<Record<string, unknown>>).map((u) => ({
        id: String(u.id),
        fullName: String(u.full_name),
        baseRole: String(u.base_role),
        department: u.department ? String(u.department) : null,
        jobTitle: u.job_title ? String(u.job_title) : null,
      }))
    : [];

  res.json({
    canHandle: canHandleAny,
    canAssign: isGlobalHandler,
    canViewReports: isGlobalHandler,
    assignableUsers,
    assignableDepartments: OPERATIONAL_DEPARTMENTS,
    items: visible.map((r) => {
      const privacy = String(r.privacy) as 'Anonymous' | 'Confidential' | 'Standard';
      const isOwn = r.submitter_id === user.id;

      // Enforce strict difference between Anonymous and Confidential!
      let submitterId: string | null = null;
      let submitterName: string | null = null;
      let submitterRole: string | null = null;

      if (privacy === 'Anonymous') {
        // Never disclose submitter identity to handlers or other users
        submitterId = null;
        submitterName = 'Anonymous Submitter';
        submitterRole = null;
      } else if (privacy === 'Confidential') {
        if (isOwn || canViewConfidentialIdentity) {
          submitterId = String(r.submitter_id);
          submitterName = String(r.submitter_name);
          submitterRole = String(r.submitter_role);
        } else {
          submitterId = null;
          submitterName = 'Confidential (Restricted)';
          submitterRole = null;
        }
      } else {
        submitterId = String(r.submitter_id);
        submitterName = String(r.submitter_name);
        submitterRole = String(r.submitter_role);
      }

      let resolutionUpdates = [];
      try {
        const parsed = JSON.parse(String(r.resolution_updates || '[]'));
        if (Array.isArray(parsed)) resolutionUpdates = parsed;
      } catch {
        resolutionUpdates = [];
      }

      return {
        id: String(r.id),
        referenceId: String(r.reference_id),
        submissionType: String(r.submission_type) as 'Complaint' | 'Feedback',
        category: String(r.category),
        description: String(r.description),
        privacy,
        submitterId,
        submitterName,
        submitterRole,
        department: privacy === 'Anonymous' ? null : (r.department ? String(r.department) : null),
        photoUrl: r.photo_url ? String(r.photo_url) : null,
        photoName: r.photo_name ? String(r.photo_name) : null,
        status: String(r.status),
        priority: (r.priority ? String(r.priority) : 'Medium') as 'Low' | 'Medium' | 'High' | 'Urgent',
        assignedDepartment: r.assigned_department ? String(r.assigned_department) : null,
        assignedTo: r.assigned_to ? String(r.assigned_to) : null,
        assignedToName: r.assigned_to_name ? String(r.assigned_to_name) : null,
        assignedByName: r.assigned_by_name ? String(r.assigned_by_name) : null,
        assignedAt: r.assigned_at ? String(r.assigned_at) : null,
        resolutionSummary: r.resolution_summary ? String(r.resolution_summary) : null,
        resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
        resolvedByName: r.resolved_by_name ? String(r.resolved_by_name) : null,
        resolutionUpdates,
        history: JSON.parse(String(r.history || '[]')),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    }),
  });
});

extensionsRouter.post('/complaints', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'complaints-feedback')) {
    res.status(403).json({ error: 'Not authorised to submit Complaints & Feedback.' });
    return;
  }

  const { submissionType, category, description, privacy, photoUrl, photoName } = req.body ?? {};
  if (!['Complaint', 'Feedback'].includes(submissionType) || !category || !description || !String(description).trim()) {
    res.status(400).json({ error: 'Submission type, category, and full description are required.' });
    return;
  }
  if (!isSafeAttachmentUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid photo attachment URL.' });
    return;
  }

  const cleanPrivacy = ['Anonymous', 'Confidential', 'Standard'].includes(privacy) ? String(privacy) : 'Standard';
  const id = `CMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const referenceId = `REF-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const now = new Date().toISOString();

  const initialHistory = [
    {
      actorName: cleanPrivacy === 'Anonymous' ? 'Anonymous Submitter' : user.fullName,
      actorRole: cleanPrivacy === 'Anonymous' ? 'Hidden' : user.baseRole,
      status: 'Submitted',
      note: `${submissionType} submitted (${cleanPrivacy}).`,
      changedAt: now,
    },
  ];

  db.prepare(`
    INSERT INTO complaints_feedback (
      id, reference_id, submission_type, category, description, privacy,
      submitter_id, submitter_name, submitter_role, department, photo_url, photo_name,
      status, priority, resolution_updates, history, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', 'Medium', '[]', ?, ?, ?)
  `).run(
    id,
    referenceId,
    String(submissionType),
    String(category).trim(),
    String(description).trim(),
    cleanPrivacy,
    user.id,
    user.fullName,
    user.baseRole,
    user.department ?? null,
    photoUrl ? String(photoUrl) : null,
    photoName ? String(photoName) : null,
    JSON.stringify(initialHistory),
    now,
    now
  );

  // Notify Campus Admin & Maintenance without exposing Anonymous identity
  const notifyTargets = ['DEMO-CA-001', 'DEMO-MNT-001'];
  for (const tid of notifyTargets) {
    createNotification(
      tid,
      `New ${submissionType} (${referenceId})`,
      `A ${cleanPrivacy.toLowerCase()} ${String(submissionType).toLowerCase()} in "${category}" was submitted.`,
      'complaints-feedback',
      id
    );
  }

  logAudit(
    cleanPrivacy === 'Anonymous' ? 'ANONYMOUS' : user.id,
    cleanPrivacy === 'Anonymous' ? 'Anonymous Submitter' : user.fullName,
    'SUBMIT_COMPLAINT_FEEDBACK',
    'complaints_feedback',
    id,
    null,
    { referenceId, submissionType, category, privacy: cleanPrivacy },
    cleanPrivacy === 'Anonymous' ? 'Hidden' : user.baseRole,
    'Complaints & Feedback',
    cleanPrivacy === 'Anonymous' ? null : user.department
  );
  logActivity(
    cleanPrivacy === 'Anonymous' ? 'ANONYMOUS' : user.id,
    cleanPrivacy === 'Anonymous' ? 'Anonymous Submitter' : user.fullName,
    cleanPrivacy === 'Anonymous' ? 'Hidden' : user.baseRole,
    `Submitted ${submissionType}`,
    'Complaints & Feedback',
    id,
    { referenceId, category, privacy: cleanPrivacy },
    cleanPrivacy === 'Anonymous' ? null : user.department
  );

  res.status(201).json({ id, referenceId });
});

extensionsRouter.patch('/complaints/:id/status', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM complaints_feedback WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Record not found.' });
    return;
  }

  const isAssignedHandler = String(existing.assigned_to || '') === user.id;
  if (!COMPLAINT_HANDLER_ROLES.includes(user.baseRole) && !isAssignedHandler) {
    res.status(403).json({ error: 'Only authorised staff, administrators, or assigned handlers can update complaint status.' });
    return;
  }

  const { status, note } = req.body ?? {};
  const allowedStatuses = ['Submitted', 'Under Review', 'In Review', 'Assigned', 'In Progress', 'Resolved', 'Closed', 'Rejected'];
  if (!allowedStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid status value.' });
    return;
  }

  const now = new Date().toISOString();
  const prevHistory = JSON.parse(String(existing.history || '[]')) as Array<Record<string, unknown>>;
  const nextHistory = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: String(status),
      note: note ? String(note).trim() : `Status changed to ${status}.`,
      changedAt: now,
    },
    ...prevHistory,
  ];

  const isTerminalResolved = status === 'Resolved' || status === 'Closed';
  const resolvedAt = isTerminalResolved ? (existing.resolved_at ? String(existing.resolved_at) : now) : (existing.resolved_at ? String(existing.resolved_at) : null);
  const resolvedBy = isTerminalResolved ? (existing.resolved_by ? String(existing.resolved_by) : user.id) : (existing.resolved_by ? String(existing.resolved_by) : null);
  const resolvedByName = isTerminalResolved ? (existing.resolved_by_name ? String(existing.resolved_by_name) : user.fullName) : (existing.resolved_by_name ? String(existing.resolved_by_name) : null);

  db.prepare(`
    UPDATE complaints_feedback
    SET status = ?, resolved_at = ?, resolved_by = ?, resolved_by_name = ?, history = ?, updated_at = ?
    WHERE id = ?
  `).run(String(status), resolvedAt, resolvedBy, resolvedByName, JSON.stringify(nextHistory), now, id);

  createNotification(
    String(existing.submitter_id),
    `Complaint Status Updated (${existing.reference_id})`,
    `Your ${String(existing.submission_type).toLowerCase()} is now "${status}".`,
    'complaints-feedback',
    id
  );
  logAudit(user.id, user.fullName, 'UPDATE_COMPLAINT_STATUS', 'complaints_feedback', id, { status: existing.status }, { status, note }, user.baseRole, 'Complaints & Feedback', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Updated complaint ${existing.reference_id} to ${status}`, 'Complaints & Feedback', id, { status }, user.department);
  res.json({ ok: true });
});

// ==========================================
// 3. LOST & FOUND (STUDENT SERVICES)
// ==========================================

extensionsRouter.get('/lost-found', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'lost-found')) {
    res.status(403).json({ error: 'Not authorised to access Lost & Found.' });
    return;
  }

  const rows = db.prepare('SELECT * FROM lost_found_items ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  res.json({
    items: rows.map((r) => ({
      id: String(r.id),
      recordCode: String(r.record_code),
      itemName: String(r.item_name),
      itemDescription: String(r.item_description),
      classification: String(r.classification) as 'Lost' | 'Found',
      photoUrl: r.photo_url ? String(r.photo_url) : null,
      photoName: r.photo_name ? String(r.photo_name) : null,
      eventDate: String(r.event_date),
      approxTime: r.approx_time ? String(r.approx_time) : null,
      location: String(r.location),
      contactInfo: String(r.contact_info),
      submitterId: String(r.submitter_id),
      submitterName: String(r.submitter_name),
      status: String(r.status),
      history: JSON.parse(String(r.history || '[]')),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
  });
});

extensionsRouter.post('/lost-found', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'lost-found')) {
    res.status(403).json({ error: 'Not authorised to submit Lost & Found items.' });
    return;
  }

  const { itemName, itemDescription, classification, photoUrl, photoName, eventDate, approxTime, location, contactInfo } = req.body ?? {};
  if (!itemName || !itemDescription || !['Lost', 'Found'].includes(classification) || !eventDate || !location || !contactInfo) {
    res.status(400).json({ error: 'Item name, description, classification, date, location, and contact/claim information are required.' });
    return;
  }

  const id = `LF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const recordCode = `LF-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const now = new Date().toISOString();

  const history = [
    {
      actorName: user.fullName,
      status: 'Open',
      note: `${classification} item reported at ${location}.`,
      changedAt: now,
    },
  ];

  db.prepare(`
    INSERT INTO lost_found_items (
      id, record_code, item_name, item_description, classification, photo_url, photo_name,
      event_date, approx_time, location, contact_info, submitter_id, submitter_name,
      status, history, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?)
  `).run(
    id,
    recordCode,
    String(itemName).trim(),
    String(itemDescription).trim(),
    String(classification),
    photoUrl ? String(photoUrl) : null,
    photoName ? String(photoName) : null,
    String(eventDate),
    approxTime ? String(approxTime).trim() : null,
    String(location).trim(),
    String(contactInfo).trim(),
    user.id,
    user.fullName,
    JSON.stringify(history),
    now,
    now
  );

  logAudit(user.id, user.fullName, 'SUBMIT_LOST_FOUND', 'lost_found_items', id, null, { recordCode, itemName, classification }, user.baseRole, 'Lost & Found', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Reported ${classification} item: ${itemName}`, 'Lost & Found', id, { recordCode, location }, user.department);
  res.status(201).json({ id, recordCode });
});

extensionsRouter.patch('/lost-found/:id/status', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'lost-found')) {
    res.status(403).json({ error: 'Not authorised to update Lost & Found records.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM lost_found_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Lost & Found item not found.' });
    return;
  }

  const isStaffHandler = ['Super Admin', 'Campus Administrator', 'HOD', 'Maintenance Staff', 'Hostel Warden', 'Librarian'].includes(user.baseRole);
  if (!isStaffHandler && existing.submitter_id !== user.id) {
    res.status(403).json({ error: 'Only the submitter or authorised staff can update this item status.' });
    return;
  }

  const { status, note } = req.body ?? {};
  if (!['Open', 'Claimed', 'Recovered', 'Closed'].includes(status)) {
    res.status(400).json({ error: 'Invalid Lost & Found status.' });
    return;
  }

  const now = new Date().toISOString();
  const prevHistory = JSON.parse(String(existing.history || '[]')) as Array<Record<string, unknown>>;
  const nextHistory = [
    {
      actorName: user.fullName,
      status: String(status),
      note: note ? String(note).trim() : `Marked as ${status}.`,
      changedAt: now,
    },
    ...prevHistory,
  ];

  db.prepare('UPDATE lost_found_items SET status = ?, history = ?, updated_at = ? WHERE id = ?')
    .run(String(status), JSON.stringify(nextHistory), now, id);

  logAudit(user.id, user.fullName, 'UPDATE_LOST_FOUND', 'lost_found_items', id, { status: existing.status }, { status, note }, user.baseRole, 'Lost & Found', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Lost & Found ${existing.record_code} marked ${status}`, 'Lost & Found', id, { status }, user.department);
  res.json({ ok: true });
});

// ==========================================
// 4. LIBRARY MANAGEMENT
// ==========================================

function isLibraryManager(user: { baseRole: string }): boolean {
  // Strictly Librarian ONLY — Super Admin and Campus Administrator are READ-ONLY for Library operations
  return user.baseRole === 'Librarian';
}

function isLibraryReadOnlyAdmin(user: { baseRole: string }): boolean {
  return user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
}

function recomputeLibraryBookCounts(bookId: string, nowIso: string = new Date().toISOString()): {
  totalCopies: number;
  issuedCopies: number;
  lostDamagedCopies: number;
  availableCopies: number;
} {
  const copies = db.prepare(`SELECT id, status FROM library_copies WHERE book_id = ?`).all(bookId) as Array<{ id: string; status: string }>;
  const activeIssuedTxCount = (db.prepare(
    `SELECT COUNT(*) as c FROM library_transactions WHERE book_id = ? AND status = 'Issued'`
  ).get(bookId) as { c: number }).c;

  if (copies.length > 0) {
    const totalCopies = copies.length;
    const issuedByCopy = copies.filter((c) => c.status === 'Issued').length;
    const issuedCopies = Math.max(issuedByCopy, activeIssuedTxCount);
    const lostDamagedCopies = copies.filter((c) => c.status === 'Lost' || c.status === 'Damaged').length;
    const availableCopies = Math.max(0, totalCopies - issuedCopies - lostDamagedCopies);
    db.prepare(`UPDATE library_books SET total_copies = ?, available_copies = ?, updated_at = ? WHERE id = ?`)
      .run(totalCopies, availableCopies, nowIso, bookId);
    return { totalCopies, issuedCopies, lostDamagedCopies, availableCopies };
  }

  const bookRow = db.prepare(`SELECT total_copies FROM library_books WHERE id = ?`).get(bookId) as { total_copies: number } | undefined;
  const totalCopies = Number(bookRow?.total_copies ?? 0);
  const availableCopies = Math.max(0, totalCopies - activeIssuedTxCount);
  db.prepare(`UPDATE library_books SET available_copies = ?, updated_at = ? WHERE id = ?`)
    .run(availableCopies, nowIso, bookId);
  return { totalCopies, issuedCopies: activeIssuedTxCount, lostDamagedCopies: 0, availableCopies };
}

function mapLibraryCopy(c: Record<string, unknown>) {
  return {
    id: String(c.id),
    bookId: String(c.book_id),
    copyCode: String(c.copy_code),
    status: String(c.status),
    shelfLocation: c.shelf_location ? String(c.shelf_location) : null,
    conditionNotes: c.condition_notes ? String(c.condition_notes) : null,
    isDemo: Boolean(c.is_demo),
    createdAt: String(c.created_at),
    updatedAt: String(c.updated_at),
  };
}

function mapLibraryTransaction(t: Record<string, unknown>, todayStr: string) {
  const rawStatus = String(t.status);
  const dueDate = String(t.due_date);
  const isActive = rawStatus === 'Issued';
  const daysUntilDue = isActive ? daysBetweenDateStr(todayStr, dueDate) : undefined;
  const isOverdue = isActive && dueDate < todayStr;
  const overdueDays = isOverdue ? Math.max(1, daysBetweenDateStr(dueDate, todayStr)) : 0;
  const isDueSoon = isActive && !isOverdue && daysUntilDue !== undefined && daysUntilDue >= 0 && daysUntilDue <= 3;
  const effectiveStatus = isOverdue ? 'Overdue' : rawStatus;

  return {
    id: String(t.id),
    bookId: String(t.book_id),
    bookTitle: String(t.book_title),
    bookAuthor: String(t.book_author),
    bookCategory: t.book_category ? String(t.book_category) : undefined,
    bookLanguage: t.book_language ? String(t.book_language) : undefined,
    copyId: t.copy_id ? String(t.copy_id) : null,
    copyCode: t.copy_code ? String(t.copy_code) : null,
    borrowerUserId: String(t.borrower_user_id),
    borrowerName: String(t.borrower_name),
    borrowerCode: t.borrower_code ? String(t.borrower_code) : null,
    issueDate: String(t.issue_date),
    dueDate,
    returnDate: t.return_date ? String(t.return_date) : null,
    status: effectiveStatus,
    isOverdue,
    overdueDays,
    isDueSoon,
    daysUntilDue,
    renewCount: Number(t.renew_count ?? 0),
    lastRenewedAt: t.last_renewed_at ? String(t.last_renewed_at) : null,
    returnCondition: t.return_condition ? String(t.return_condition) : null,
    conditionNotes: t.condition_notes ? String(t.condition_notes) : null,
    issuedByName: String(t.issued_by_name),
    returnedToName: t.returned_to_name ? String(t.returned_to_name) : null,
  };
}

function buildLibrarySummary(
  mappedBooks: Array<{
    category: string;
    language: string;
    department: string | null;
    totalCopies: number;
    availableCopies: number;
    issuedCopies: number;
    lostDamagedCopies: number;
  }>,
  allTransactions: Array<{ status: string; isOverdue?: boolean; isDueSoon?: boolean }>,
  pendingReservations: number
) {
  const byCategoryMap = new Map<string, { category: string; titles: number; totalCopies: number; availableCopies: number }>();
  const byLanguageMap = new Map<string, { language: string; titles: number; totalCopies: number; availableCopies: number }>();
  const byDepartmentMap = new Map<string, { department: string; titles: number; totalCopies: number }>();

  let totalCopies = 0;
  let availableCopies = 0;
  let issuedCopies = 0;
  let lostDamagedCopies = 0;

  for (const b of mappedBooks) {
    totalCopies += b.totalCopies;
    availableCopies += b.availableCopies;
    issuedCopies += b.issuedCopies;
    lostDamagedCopies += b.lostDamagedCopies;

    const cEntry = byCategoryMap.get(b.category) ?? { category: b.category, titles: 0, totalCopies: 0, availableCopies: 0 };
    cEntry.titles += 1;
    cEntry.totalCopies += b.totalCopies;
    cEntry.availableCopies += b.availableCopies;
    byCategoryMap.set(b.category, cEntry);

    const lEntry = byLanguageMap.get(b.language) ?? { language: b.language, titles: 0, totalCopies: 0, availableCopies: 0 };
    lEntry.titles += 1;
    lEntry.totalCopies += b.totalCopies;
    lEntry.availableCopies += b.availableCopies;
    byLanguageMap.set(b.language, lEntry);

    const deptKey = b.department || 'General / Non-Academic';
    const dEntry = byDepartmentMap.get(deptKey) ?? { department: deptKey, titles: 0, totalCopies: 0 };
    dEntry.titles += 1;
    dEntry.totalCopies += b.totalCopies;
    byDepartmentMap.set(deptKey, dEntry);
  }

  return {
    totalTitles: mappedBooks.length,
    totalCopies,
    availableCopies,
    issuedCopies,
    lostDamagedCopies,
    activeTransactions: allTransactions.filter((t) => t.status === 'Issued' || t.status === 'Overdue').length,
    overdueCount: allTransactions.filter((t) => t.isOverdue).length,
    dueSoonCount: allTransactions.filter((t) => t.isDueSoon).length,
    pendingReservations,
    byCategory: Array.from(byCategoryMap.values()).sort((a, b) => a.category.localeCompare(b.category)),
    byLanguage: Array.from(byLanguageMap.values()).sort((a, b) => a.language.localeCompare(b.language)),
    byDepartment: Array.from(byDepartmentMap.values()).sort((a, b) => a.department.localeCompare(b.department)),
  };
}

extensionsRouter.get('/library/overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'library')) {
    res.status(403).json({ error: 'Not authorised to access Library Management.' });
    return;
  }

  const canManageLibrary = isLibraryManager(user);
  const canViewReports = canManageLibrary || isLibraryReadOnlyAdmin(user);
  const isReadOnlyAdmin = isLibraryReadOnlyAdmin(user);
  const todayStr = getNowKolkata().date;

  const books = db.prepare('SELECT * FROM library_books ORDER BY title ASC').all() as Array<Record<string, unknown>>;
  const copyRows = db.prepare('SELECT * FROM library_copies ORDER BY copy_code ASC').all() as Array<Record<string, unknown>>;
  const copiesByBook = new Map<string, Array<ReturnType<typeof mapLibraryCopy>>>();
  for (const cr of copyRows) {
    const bId = String(cr.book_id);
    const list = copiesByBook.get(bId) ?? [];
    list.push(mapLibraryCopy(cr));
    copiesByBook.set(bId, list);
  }

  const activeTxCountsRaw = db.prepare(`
    SELECT book_id, COUNT(*) as c FROM library_transactions WHERE status = 'Issued' GROUP BY book_id
  `).all() as Array<{ book_id: string; c: number }>;
  const activeTxCountByBook = new Map(activeTxCountsRaw.map((r) => [r.book_id, Number(r.c)]));

  const mappedBooks = books.map((b) => {
    const bookId = String(b.id);
    const bookCopies = copiesByBook.get(bookId) ?? [];
    const activeTx = activeTxCountByBook.get(bookId) ?? 0;
    const totalCopies = bookCopies.length > 0 ? bookCopies.length : Number(b.total_copies);
    const issuedCopies = bookCopies.length > 0
      ? Math.max(bookCopies.filter((c) => c.status === 'Issued').length, activeTx)
      : activeTx;
    const lostDamagedCopies = bookCopies.filter((c) => c.status === 'Lost' || c.status === 'Damaged').length;
    const availableCopies = Math.max(0, totalCopies - issuedCopies - lostDamagedCopies);

    return {
      id: bookId,
      title: String(b.title),
      author: String(b.author),
      category: String(b.category),
      isbn: b.isbn ? String(b.isbn) : null,
      language: b.language ? String(b.language) : 'English',
      subject: b.subject ? String(b.subject) : null,
      department: b.department ? String(b.department) : null,
      programmeType: b.programme_type ? String(b.programme_type) : 'General',
      keywords: b.keywords ? String(b.keywords) : null,
      description: b.description ? String(b.description) : null,
      isDemo: Boolean(b.is_demo),
      totalCopies,
      issuedCopies,
      lostDamagedCopies,
      availableCopies,
      copyCodes: bookCopies.map((c) => c.copyCode),
      copies: canViewReports ? bookCopies : undefined,
      createdAt: String(b.created_at),
      updatedAt: String(b.updated_at),
    };
  });

  const myTxRows = db.prepare(`
    SELECT t.*, b.title as book_title, b.author as book_author, b.category as book_category, b.language as book_language
    FROM library_transactions t
    JOIN library_books b ON b.id = t.book_id
    WHERE t.borrower_user_id = ?
    ORDER BY t.created_at DESC
  `).all(user.id) as Array<Record<string, unknown>>;

  const myResRows = db.prepare(`
    SELECT r.*, b.title as book_title, u.institutional_id as requester_inst_id, rs.roll_number as requester_roll
    FROM library_reservations r
    JOIN library_books b ON b.id = r.book_id
    LEFT JOIN users u ON u.id = r.requester_user_id
    LEFT JOIN approved_student_roster rs ON rs.linked_user_id = r.requester_user_id
    WHERE r.requester_user_id = ?
    ORDER BY r.created_at DESC
  `).all(user.id) as Array<Record<string, unknown>>;

  let allTransactions: Array<ReturnType<typeof mapLibraryTransaction>> = [];
  let allReservations: Array<Record<string, unknown>> = [];
  let borrowers: Array<{ id: string; fullName: string; role: string; code: string | null }> = [];
  let reportSummary: ReturnType<typeof buildLibrarySummary> | null = null;

  if (canViewReports) {
    const txRows = db.prepare(`
      SELECT t.*, b.title as book_title, b.author as book_author, b.category as book_category, b.language as book_language
      FROM library_transactions t
      JOIN library_books b ON b.id = t.book_id
      ORDER BY t.created_at DESC
    `).all() as Array<Record<string, unknown>>;
    allTransactions = txRows.map((t) => mapLibraryTransaction(t, todayStr));

    const resRows = db.prepare(`
      SELECT r.*, b.title as book_title, u.institutional_id as requester_inst_id, rs.roll_number as requester_roll
      FROM library_reservations r
      JOIN library_books b ON b.id = r.book_id
      LEFT JOIN users u ON u.id = r.requester_user_id
      LEFT JOIN approved_student_roster rs ON rs.linked_user_id = r.requester_user_id
      ORDER BY
        CASE r.status WHEN 'Pending' THEN 0 WHEN 'Approved' THEN 1 ELSE 2 END ASC,
        r.created_at DESC
    `).all() as Array<Record<string, unknown>>;
    allReservations = resRows.map((r) => ({
      id: String(r.id),
      bookId: String(r.book_id),
      bookTitle: String(r.book_title),
      requesterUserId: String(r.requester_user_id),
      requesterName: String(r.requester_name),
      requesterCode: r.requester_roll ? String(r.requester_roll) : (r.requester_inst_id ? String(r.requester_inst_id) : String(r.requester_user_id)),
      status: String(r.status),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    reportSummary = buildLibrarySummary(
      mappedBooks,
      allTransactions,
      allReservations.filter((r) => r.status === 'Pending').length
    );
  }

  if (canManageLibrary) {
    const userRows = db.prepare(`
      SELECT u.id, u.full_name, u.base_role, u.institutional_id, r.roll_number
      FROM users u
      LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
      WHERE u.is_active = 1 AND u.is_fictional_legacy = 0
      ORDER BY u.full_name ASC
    `).all() as Array<Record<string, unknown>>;
    borrowers = userRows.map((u) => ({
      id: String(u.id),
      fullName: String(u.full_name),
      role: String(u.base_role),
      code: u.roll_number ? String(u.roll_number) : (u.institutional_id ? String(u.institutional_id) : null),
    }));
  }

  res.json({
    isLibrarian: canManageLibrary,
    canManageLibrary,
    canViewReports,
    isReadOnlyAdmin,
    books: mappedBooks,
    myTransactions: myTxRows.map((t) => mapLibraryTransaction(t, todayStr)),
    myReservations: myResRows.map((r) => ({
      id: String(r.id),
      bookId: String(r.book_id),
      bookTitle: String(r.book_title),
      requesterUserId: String(r.requester_user_id),
      requesterName: String(r.requester_name),
      requesterCode: r.requester_roll ? String(r.requester_roll) : (r.requester_inst_id ? String(r.requester_inst_id) : String(r.requester_user_id)),
      status: String(r.status),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    allTransactions,
    allReservations,
    borrowers,
    reportSummary,
  });
});

extensionsRouter.get('/library/reports', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user) && !isLibraryReadOnlyAdmin(user)) {
    res.status(403).json({ error: 'Library reports are restricted to Librarian, Super Admin, and Campus Administrator.' });
    return;
  }
  const todayStr = getNowKolkata().date;
  const books = db.prepare('SELECT * FROM library_books ORDER BY title ASC').all() as Array<Record<string, unknown>>;
  const copyRows = db.prepare('SELECT * FROM library_copies').all() as Array<Record<string, unknown>>;
  const txRows = db.prepare(`
    SELECT t.*, b.title as book_title, b.author as book_author, b.category as book_category, b.language as book_language
    FROM library_transactions t JOIN library_books b ON b.id = t.book_id ORDER BY t.created_at DESC
  `).all() as Array<Record<string, unknown>>;
  const pendingRes = (db.prepare(`SELECT COUNT(*) as c FROM library_reservations WHERE status = 'Pending'`).get() as { c: number }).c;

  const mappedBooks = books.map((b) => {
    const id = String(b.id);
    const copies = copyRows.filter((c) => String(c.book_id) === id);
    const activeTx = txRows.filter((t) => String(t.book_id) === id && String(t.status) === 'Issued').length;
    const totalCopies = copies.length > 0 ? copies.length : Number(b.total_copies);
    const issuedCopies = copies.length > 0 ? Math.max(copies.filter((c) => String(c.status) === 'Issued').length, activeTx) : activeTx;
    const lostDamagedCopies = copies.filter((c) => String(c.status) === 'Lost' || String(c.status) === 'Damaged').length;
    return {
      category: String(b.category),
      language: b.language ? String(b.language) : 'English',
      department: b.department ? String(b.department) : null,
      totalCopies,
      issuedCopies,
      lostDamagedCopies,
      availableCopies: Math.max(0, totalCopies - issuedCopies - lostDamagedCopies),
    };
  });

  const mappedTx = txRows.map((t) => mapLibraryTransaction(t, todayStr));
  res.json({
    readOnly: !isLibraryManager(user),
    generatedAtIst: `${todayStr} ${getNowKolkata().time} IST`,
    summary: buildLibrarySummary(mappedBooks, mappedTx, pendingRes),
    transactions: mappedTx,
  });
});

extensionsRouter.get('/library/books/:id/copies', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'library')) {
    res.status(403).json({ error: 'Not authorised to access Library Management.' });
    return;
  }
  const bookId = String(req.params.id);
  const book = db.prepare('SELECT id, title FROM library_books WHERE id = ?').get(bookId) as Record<string, unknown> | undefined;
  if (!book) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }
  const copies = db.prepare('SELECT * FROM library_copies WHERE book_id = ? ORDER BY copy_code ASC').all(bookId) as Array<Record<string, unknown>>;
  res.json({
    bookId,
    bookTitle: String(book.title),
    canManage: isLibraryManager(user),
    copies: copies.map(mapLibraryCopy),
  });
});

extensionsRouter.post('/library/books', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can add library books. Administrators have read-only Library access.' });
    return;
  }

  const {
    title,
    author,
    category,
    isbn,
    language,
    subject,
    department,
    programmeType,
    keywords,
    description,
    totalCopies,
    shelfLocation,
    copyCodes,
  } = req.body ?? {};
  const copies = Math.floor(Number(totalCopies ?? (Array.isArray(copyCodes) ? copyCodes.length : 1)));
  if (!title || !author || !category || Number.isNaN(copies) || copies < 1) {
    res.status(400).json({ error: 'Title, author, category, and at least 1 physical copy are required.' });
    return;
  }

  const id = `BK-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();
  const shortTag = id.replace(/^BK-/, '').slice(-6).toUpperCase();

  const desiredCodes: string[] = [];
  if (Array.isArray(copyCodes) && copyCodes.length > 0) {
    for (const raw of copyCodes) {
      const code = String(raw ?? '').trim().toUpperCase();
      if (code) desiredCodes.push(code);
    }
    if (desiredCodes.length !== new Set(desiredCodes).size) {
      res.status(409).json({ error: 'Duplicate physical copy barcode detected in submission.' });
      return;
    }
  }
  while (desiredCodes.length < copies) {
    desiredCodes.push(`DS-LIB-${shortTag}-C${String(desiredCodes.length + 1).padStart(2, '0')}`);
  }

  for (const code of desiredCodes) {
    const dup = db.prepare('SELECT id FROM library_copies WHERE UPPER(copy_code) = UPPER(?)').get(code);
    if (dup) {
      res.status(409).json({ error: `Physical copy barcode "${code}" already exists in the library catalogue.` });
      return;
    }
  }

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO library_books (
        id, title, author, category, isbn, language, subject, department, programme_type,
        keywords, description, total_copies, available_copies, is_demo, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      id,
      String(title).trim(),
      String(author).trim(),
      String(category).trim(),
      isbn && String(isbn).trim() ? String(isbn).trim() : null,
      language && String(language).trim() ? String(language).trim() : 'English',
      subject && String(subject).trim() ? String(subject).trim() : null,
      department && String(department).trim() ? String(department).trim() : null,
      programmeType && ['Aided', 'Self-Finance', 'General'].includes(String(programmeType)) ? String(programmeType) : 'General',
      keywords && String(keywords).trim() ? String(keywords).trim() : null,
      description && String(description).trim() ? String(description).trim() : null,
      desiredCodes.length,
      desiredCodes.length,
      user.id,
      now,
      now
    );

    const insertCopy = db.prepare(`
      INSERT INTO library_copies (id, book_id, copy_code, status, shelf_location, condition_notes, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, 'Available', ?, NULL, 0, ?, ?)
    `);
    for (let i = 0; i < desiredCodes.length; i += 1) {
      insertCopy.run(
        `LC-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        id,
        desiredCodes[i],
        shelfLocation && String(shelfLocation).trim() ? String(shelfLocation).trim() : 'General Stack',
        now,
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'ADD_LIBRARY_BOOK', 'library_books', id, null, { title, author, totalCopies: desiredCodes.length, copyCodes: desiredCodes }, user.baseRole, 'Library Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Added book: ${title}`, 'Library Management', id, { copies: desiredCodes.length }, user.department);
  res.status(201).json({ id, copyCodes: desiredCodes });
});

extensionsRouter.patch('/library/books/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can edit library books. Administrators have read-only Library access.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM library_books WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }

  const { title, author, category, isbn, language, subject, department, programmeType, keywords, description } = req.body ?? {};
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE library_books
    SET title = ?, author = ?, category = ?, isbn = ?, language = ?, subject = ?, department = ?,
        programme_type = ?, keywords = ?, description = ?, updated_at = ?
    WHERE id = ?
  `).run(
    title !== undefined && String(title).trim() ? String(title).trim() : String(existing.title),
    author !== undefined && String(author).trim() ? String(author).trim() : String(existing.author),
    category !== undefined && String(category).trim() ? String(category).trim() : String(existing.category),
    isbn !== undefined ? (isbn && String(isbn).trim() ? String(isbn).trim() : null) : (existing.isbn ? String(existing.isbn) : null),
    language !== undefined && String(language).trim() ? String(language).trim() : String(existing.language ?? 'English'),
    subject !== undefined ? (subject && String(subject).trim() ? String(subject).trim() : null) : (existing.subject ? String(existing.subject) : null),
    department !== undefined ? (department && String(department).trim() ? String(department).trim() : null) : (existing.department ? String(existing.department) : null),
    programmeType !== undefined && ['Aided', 'Self-Finance', 'General'].includes(String(programmeType))
      ? String(programmeType)
      : String(existing.programme_type ?? 'General'),
    keywords !== undefined ? (keywords && String(keywords).trim() ? String(keywords).trim() : null) : (existing.keywords ? String(existing.keywords) : null),
    description !== undefined ? (description && String(description).trim() ? String(description).trim() : null) : (existing.description ? String(existing.description) : null),
    now,
    id
  );

  // Availability is always derived strictly from physical copies & active transactions (never manually overridden)
  const counts = recomputeLibraryBookCounts(id, now);
  logAudit(user.id, user.fullName, 'UPDATE_LIBRARY_BOOK', 'library_books', id, { title: existing.title }, { title: title ?? existing.title, ...counts }, user.baseRole, 'Library Management', user.department);
  res.json({ ok: true, ...counts });
});

extensionsRouter.delete('/library/books/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can delete library books. Administrators have read-only Library access.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM library_books WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }
  const activeTx = (db.prepare(`SELECT COUNT(*) as c FROM library_transactions WHERE book_id = ? AND status = 'Issued'`).get(id) as { c: number }).c;
  if (activeTx > 0) {
    res.status(409).json({ error: `Cannot delete "${existing.title}" because ${activeTx} copy(ies) are currently issued.` });
    return;
  }
  const anyTx = (db.prepare(`SELECT COUNT(*) as c FROM library_transactions WHERE book_id = ?`).get(id) as { c: number }).c;
  if (anyTx > 0) {
    res.status(409).json({ error: `Cannot delete "${existing.title}" because historical borrowing records exist. Preserve history or update individual copy status instead.` });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM library_reservations WHERE book_id = ?').run(id);
    db.prepare('DELETE FROM library_copies WHERE book_id = ?').run(id);
    db.prepare('DELETE FROM library_books WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'DELETE_LIBRARY_BOOK', 'library_books', id, { title: existing.title }, null, user.baseRole, 'Library Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Deleted book: ${existing.title}`, 'Library Management', id, {}, user.department);
  res.json({ ok: true });
});

extensionsRouter.post('/library/books/:id/copies', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can add physical book copies. Administrators have read-only Library access.' });
    return;
  }

  const bookId = String(req.params.id);
  const book = db.prepare('SELECT id, title FROM library_books WHERE id = ?').get(bookId) as Record<string, unknown> | undefined;
  if (!book) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }

  const { copyCode, shelfLocation, conditionNotes } = req.body ?? {};
  const cleanCode = String(copyCode ?? '').trim().toUpperCase();
  if (!cleanCode) {
    res.status(400).json({ error: 'A unique physical copy code / barcode is required.' });
    return;
  }
  const dup = db.prepare('SELECT id FROM library_copies WHERE UPPER(copy_code) = UPPER(?)').get(cleanCode);
  if (dup) {
    res.status(409).json({ error: `Physical copy barcode "${cleanCode}" already exists.` });
    return;
  }

  const now = new Date().toISOString();
  const copyId = `LC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let counts;
  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO library_copies (id, book_id, copy_code, status, shelf_location, condition_notes, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, 'Available', ?, ?, 0, ?, ?)
    `).run(
      copyId,
      bookId,
      cleanCode,
      shelfLocation && String(shelfLocation).trim() ? String(shelfLocation).trim() : 'General Stack',
      conditionNotes && String(conditionNotes).trim() ? String(conditionNotes).trim() : null,
      now,
      now
    );
    counts = recomputeLibraryBookCounts(bookId, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'ADD_LIBRARY_COPY', 'library_copies', copyId, null, { bookId, copyCode: cleanCode, shelfLocation }, user.baseRole, 'Library Management', user.department);
  res.status(201).json({ id: copyId, copyCode: cleanCode, ...counts });
});

extensionsRouter.patch('/library/copies/:copyId', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can update physical book copies. Administrators have read-only Library access.' });
    return;
  }

  const copyId = String(req.params.copyId);
  const existing = db.prepare('SELECT * FROM library_copies WHERE id = ?').get(copyId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Physical copy not found.' });
    return;
  }

  const { status, shelfLocation, conditionNotes } = req.body ?? {};
  const nextStatus = status !== undefined ? String(status) : String(existing.status);
  if (!['Available', 'Damaged', 'Lost'].includes(nextStatus)) {
    res.status(400).json({ error: 'Physical copy status must be Available, Damaged, or Lost.' });
    return;
  }
  if (String(existing.status) === 'Issued') {
    res.status(409).json({ error: 'This copy is currently issued. Process its return or mark the active transaction as Lost/Damaged instead.' });
    return;
  }

  const now = new Date().toISOString();
  let counts;
  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE library_copies SET status = ?, shelf_location = ?, condition_notes = ?, updated_at = ? WHERE id = ?
    `).run(
      nextStatus,
      shelfLocation !== undefined ? (shelfLocation && String(shelfLocation).trim() ? String(shelfLocation).trim() : null) : (existing.shelf_location ? String(existing.shelf_location) : null),
      conditionNotes !== undefined ? (conditionNotes && String(conditionNotes).trim() ? String(conditionNotes).trim() : null) : (existing.condition_notes ? String(existing.condition_notes) : null),
      now,
      copyId
    );
    counts = recomputeLibraryBookCounts(String(existing.book_id), now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'UPDATE_LIBRARY_COPY', 'library_copies', copyId, { status: existing.status }, { status: nextStatus, conditionNotes }, user.baseRole, 'Library Management', user.department);
  res.json({ ok: true, ...counts });
});

extensionsRouter.delete('/library/copies/:copyId', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can delete physical book copies. Administrators have read-only Library access.' });
    return;
  }

  const copyId = String(req.params.copyId);
  const existing = db.prepare('SELECT * FROM library_copies WHERE id = ?').get(copyId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Physical copy not found.' });
    return;
  }
  if (String(existing.status) === 'Issued') {
    res.status(409).json({ error: 'Cannot delete a physical copy that is currently issued.' });
    return;
  }
  const hasTx = (db.prepare('SELECT COUNT(*) as c FROM library_transactions WHERE copy_id = ?').get(copyId) as { c: number }).c;
  if (hasTx > 0) {
    res.status(409).json({ error: 'Cannot delete this copy because borrowing history references it. Mark it Lost or Damaged instead.' });
    return;
  }

  const now = new Date().toISOString();
  let counts;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM library_copies WHERE id = ?').run(copyId);
    counts = recomputeLibraryBookCounts(String(existing.book_id), now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'DELETE_LIBRARY_COPY', 'library_copies', copyId, { copyCode: existing.copy_code }, null, user.baseRole, 'Library Management', user.department);
  res.json({ ok: true, ...counts });
});

extensionsRouter.post('/library/reservations', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'library')) {
    res.status(403).json({ error: 'Not authorised to reserve library books.' });
    return;
  }
  if (isLibraryReadOnlyAdmin(user)) {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only Library access and cannot manage or place reservations.' });
    return;
  }
  const { bookId } = req.body ?? {};
  const book = db.prepare('SELECT * FROM library_books WHERE id = ?').get(String(bookId)) as Record<string, unknown> | undefined;
  if (!book) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }

  const dup = db.prepare(`SELECT id FROM library_reservations WHERE book_id = ? AND requester_user_id = ? AND status IN ('Pending', 'Approved')`).get(String(bookId), user.id);
  if (dup) {
    res.status(409).json({ error: 'You already have a pending or approved reservation for this book.' });
    return;
  }

  const id = `LRES-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO library_reservations (id, book_id, requester_user_id, requester_name, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Pending', ?, ?)
  `).run(id, String(bookId), user.id, user.fullName, now, now);

  createNotification('DEMO-LIB-001', 'New Library Reservation', `${user.fullName} requested reservation for "${book.title}".`, 'library', id);
  logActivity(user.id, user.fullName, user.baseRole, `Reserved book: ${book.title}`, 'Library Management', id, { bookId }, user.department);
  res.status(201).json({ id });
});

extensionsRouter.patch('/library/reservations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (isLibraryReadOnlyAdmin(user)) {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only Library access and cannot manage reservations.' });
    return;
  }
  const id = String(req.params.id);
  const { status } = req.body ?? {};
  const row = db.prepare('SELECT * FROM library_reservations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Reservation not found.' });
    return;
  }
  const canManage = isLibraryManager(user);
  if (!canManage && !(row.requester_user_id === user.id && status === 'Cancelled')) {
    res.status(403).json({ error: 'Only the Librarian can manage reservations (requesters may cancel their own pending request).' });
    return;
  }
  if (!['Approved', 'Rejected', 'Fulfilled', 'Cancelled'].includes(status)) {
    res.status(400).json({ error: 'Status must be Approved, Rejected, Fulfilled, or Cancelled.' });
    return;
  }
  const currentStatus = String(row.status);
  if (['Rejected', 'Fulfilled', 'Cancelled'].includes(currentStatus)) {
    res.status(409).json({ error: `Cannot update reservation because it is already ${currentStatus}.` });
    return;
  }
  if (['Approved', 'Rejected'].includes(status) && currentStatus !== 'Pending') {
    res.status(409).json({ error: `Only Pending reservations can be approved or rejected (current status: ${currentStatus}).` });
    return;
  }

  // IMPORTANT: Approving a reservation NEVER automatically issues a physical book copy
  // and does NOT create a library_transactions record or reduce available_copies.
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE library_reservations SET status = ?, updated_at = ? WHERE id = ?').run(String(status), nowIso, id);

  const bookRow = db.prepare('SELECT title FROM library_books WHERE id = ?').get(String(row.book_id)) as { title: string } | undefined;
  const bookTitle = bookRow?.title ?? 'requested book';
  if (status === 'Approved' || status === 'Rejected') {
    createNotification(
      String(row.requester_user_id),
      status === 'Approved' ? 'Library Reservation Approved' : 'Library Reservation Rejected',
      status === 'Approved'
        ? `Your reservation request for "${bookTitle}" has been approved. Visit the library desk to collect an available physical copy (not yet issued).`
        : `Your reservation request for "${bookTitle}" was rejected by the Librarian.`,
      'library',
      id
    );
  }
  logAudit(user.id, user.fullName, 'UPDATE_LIBRARY_RESERVATION', 'library_reservations', id, { status: row.status }, { status }, user.baseRole, 'Library Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `${status} reservation for ${bookTitle}`, 'Library Management', id, { requesterUserId: row.requester_user_id, status }, user.department);
  res.json({ ok: true, status: String(status), updatedAt: nowIso });
});

extensionsRouter.post('/library/issue', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can issue books. Administrators have read-only Library access.' });
    return;
  }

  const { bookId, copyId, copyCode, borrowerUserId, dueDate, issueDate: reqIssueDate } = req.body ?? {};
  if (!bookId || !borrowerUserId || !dueDate) {
    res.status(400).json({ error: 'Book, borrower, and due date are required.' });
    return;
  }

  const now = new Date().toISOString();
  const todayKolkata = getNowKolkata().date;
  const issueDate =
    typeof reqIssueDate === 'string' && reqIssueDate.trim() ? reqIssueDate.trim() : todayKolkata;

  const libDateErr = validateLibraryDates({
    issueDate,
    dueDate,
    requireDueNotPast: true,
  });
  if (libDateErr) {
    res.status(400).json({ error: libDateErr });
    return;
  }
  if (issueDate < todayKolkata) {
    res.status(400).json({ error: `Library issue date cannot be in the past (today is ${todayKolkata} IST).` });
    return;
  }

  const book = db.prepare('SELECT * FROM library_books WHERE id = ?').get(String(bookId)) as Record<string, unknown> | undefined;
  if (!book) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }

  let selectedCopy: Record<string, unknown> | undefined;
  if (copyId || copyCode) {
    selectedCopy = copyId
      ? (db.prepare('SELECT * FROM library_copies WHERE id = ? AND book_id = ?').get(String(copyId), String(bookId)) as Record<string, unknown> | undefined)
      : (db.prepare('SELECT * FROM library_copies WHERE UPPER(copy_code) = UPPER(?) AND book_id = ?').get(String(copyCode).trim(), String(bookId)) as Record<string, unknown> | undefined);
    if (!selectedCopy) {
      res.status(404).json({ error: 'Selected physical copy was not found for this book.' });
      return;
    }
    if (String(selectedCopy.status) !== 'Available') {
      res.status(409).json({ error: `Copy ${selectedCopy.copy_code} cannot be issued because its status is "${selectedCopy.status}".` });
      return;
    }
  } else {
    selectedCopy = db.prepare(
      `SELECT * FROM library_copies WHERE book_id = ? AND status = 'Available' ORDER BY copy_code ASC LIMIT 1`
    ).get(String(bookId)) as Record<string, unknown> | undefined;
    if (!selectedCopy) {
      res.status(409).json({ error: 'No available physical copies of this book can be issued right now.' });
      return;
    }
  }

  const borrower = db.prepare(`
    SELECT u.id, u.full_name, u.institutional_id, r.roll_number
    FROM users u LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
    WHERE u.id = ? AND u.is_active = 1
  `).get(String(borrowerUserId)) as Record<string, unknown> | undefined;
  if (!borrower) {
    res.status(404).json({ error: 'Borrower user account not found.' });
    return;
  }

  const id = `LTX-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const borrowerCode = borrower.roll_number ? String(borrower.roll_number) : (borrower.institutional_id ? String(borrower.institutional_id) : null);
  let counts;

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO library_transactions (
        id, book_id, copy_id, copy_code, borrower_user_id, borrower_name, borrower_code,
        issue_date, due_date, status, renew_count, issued_by, issued_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Issued', 0, ?, ?, ?)
    `).run(
      id,
      String(bookId),
      String(selectedCopy.id),
      String(selectedCopy.copy_code),
      String(borrower.id),
      String(borrower.full_name),
      borrowerCode,
      issueDate,
      String(dueDate).trim(),
      user.id,
      user.fullName,
      now
    );

    db.prepare(`UPDATE library_copies SET status = 'Issued', updated_at = ? WHERE id = ?`).run(now, String(selectedCopy.id));
    counts = recomputeLibraryBookCounts(String(bookId), now);
    db.prepare(`UPDATE library_reservations SET status = 'Fulfilled', updated_at = ? WHERE book_id = ? AND requester_user_id = ? AND status IN ('Pending', 'Approved')`)
      .run(now, String(bookId), String(borrower.id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(String(borrower.id), 'Library Book Issued', `"${book.title}" (Copy ${selectedCopy.copy_code}) issued to you. Due date: ${dueDate}.`, 'library', id);
  logAudit(user.id, user.fullName, 'ISSUE_LIBRARY_BOOK', 'library_transactions', id, null, { bookTitle: book.title, copyCode: selectedCopy.copy_code, borrowerName: borrower.full_name, dueDate, ...counts }, user.baseRole, 'Library Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Issued "${book.title}" (${selectedCopy.copy_code}) to ${borrower.full_name}`, 'Library Management', id, { dueDate }, user.department);
  res.status(201).json({ id, copyCode: String(selectedCopy.copy_code), ...counts });
});

extensionsRouter.patch('/library/transactions/:id/return', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can record book returns. Administrators have read-only Library access.' });
    return;
  }

  const id = String(req.params.id);
  const tx = db.prepare('SELECT * FROM library_transactions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  if (tx.status !== 'Issued') {
    res.status(400).json({ error: `Transaction is already closed with status "${tx.status}".` });
    return;
  }

  const now = new Date().toISOString();
  const reqReturnDate = req.body?.returnDate;
  const returnDate =
    typeof reqReturnDate === 'string' && reqReturnDate.trim() ? reqReturnDate.trim() : getNowKolkata().date;
  const rawCondition = req.body?.returnCondition ? String(req.body.returnCondition) : 'Good';
  if (!['Good', 'Damaged', 'Lost'].includes(rawCondition)) {
    res.status(400).json({ error: 'Return condition must be Good, Damaged, or Lost.' });
    return;
  }
  const conditionNotes = req.body?.conditionNotes ? String(req.body.conditionNotes).trim() : null;

  const returnErr = validateLibraryDates({
    issueDate: tx.issue_date,
    returnDate,
    requireDueNotPast: false,
  });
  if (returnErr) {
    res.status(400).json({ error: returnErr });
    return;
  }

  const nextTxStatus = rawCondition === 'Good' ? 'Returned' : rawCondition;
  const nextCopyStatus = rawCondition === 'Good' ? 'Available' : rawCondition;
  let counts;

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE library_transactions
      SET status = ?, return_date = ?, return_condition = ?, condition_notes = ?, returned_to = ?, returned_to_name = ?
      WHERE id = ?
    `).run(nextTxStatus, returnDate, rawCondition, conditionNotes, user.id, user.fullName, id);

    if (tx.copy_id) {
      db.prepare(`UPDATE library_copies SET status = ?, condition_notes = COALESCE(?, condition_notes), updated_at = ? WHERE id = ?`)
        .run(nextCopyStatus, conditionNotes, now, String(tx.copy_id));
    }
    counts = recomputeLibraryBookCounts(String(tx.book_id), now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(tx.borrower_user_id),
    `Library Book ${nextTxStatus}`,
    `Your library book (${tx.copy_code || 'copy'}) was recorded as ${nextTxStatus} on ${returnDate}.`,
    'library',
    id
  );
  logAudit(user.id, user.fullName, 'RETURN_LIBRARY_BOOK', 'library_transactions', id, { status: tx.status }, { status: nextTxStatus, returnDate, returnCondition: rawCondition, conditionNotes, ...counts }, user.baseRole, 'Library Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Recorded library ${nextTxStatus.toLowerCase()} (${tx.borrower_name})`, 'Library Management', id, { returnDate, returnCondition: rawCondition }, user.department);
  res.json({ ok: true, status: nextTxStatus, ...counts });
});

extensionsRouter.patch('/library/transactions/:id/renew', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can renew issued books. Administrators have read-only Library access.' });
    return;
  }

  const id = String(req.params.id);
  const tx = db.prepare('SELECT * FROM library_transactions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  if (tx.status !== 'Issued') {
    res.status(400).json({ error: 'Only actively issued books can be renewed.' });
    return;
  }

  const { newDueDate } = req.body ?? {};
  if (!newDueDate) {
    res.status(400).json({ error: 'A new due date is required to renew this book.' });
    return;
  }
  const renewErr = validateLibraryDates({
    issueDate: tx.issue_date,
    dueDate: newDueDate,
    requireDueNotPast: true,
  });
  if (renewErr) {
    res.status(400).json({ error: renewErr });
    return;
  }
  if (String(newDueDate).trim() <= String(tx.due_date)) {
    res.status(400).json({ error: `New due date must be later than the current due date (${tx.due_date}).` });
    return;
  }

  const now = new Date().toISOString();
  const nextRenewCount = Number(tx.renew_count ?? 0) + 1;
  db.prepare(`UPDATE library_transactions SET due_date = ?, renew_count = ?, last_renewed_at = ? WHERE id = ?`)
    .run(String(newDueDate).trim(), nextRenewCount, now, id);

  createNotification(String(tx.borrower_user_id), 'Library Book Renewed', `Your library loan due date has been extended to ${newDueDate}.`, 'library', id);
  logAudit(user.id, user.fullName, 'RENEW_LIBRARY_BOOK', 'library_transactions', id, { dueDate: tx.due_date }, { dueDate: String(newDueDate).trim(), renewCount: nextRenewCount }, user.baseRole, 'Library Management', user.department);
  res.json({ ok: true, dueDate: String(newDueDate).trim(), renewCount: nextRenewCount });
});

extensionsRouter.patch('/library/transactions/:id/condition', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!isLibraryManager(user)) {
    res.status(403).json({ error: 'Only the Librarian can record lost or damaged books. Administrators have read-only Library access.' });
    return;
  }

  const id = String(req.params.id);
  const tx = db.prepare('SELECT * FROM library_transactions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  if (tx.status !== 'Issued') {
    res.status(400).json({ error: `Only actively issued books can be flagged Lost or Damaged (current status: ${tx.status}).` });
    return;
  }
  const { status, notes } = req.body ?? {};
  if (!['Lost', 'Damaged'].includes(String(status))) {
    res.status(400).json({ error: 'Condition status must be Lost or Damaged.' });
    return;
  }

  const now = new Date().toISOString();
  const todayIst = getNowKolkata().date;
  const conditionNotes = notes ? String(notes).trim() : null;
  let counts;

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE library_transactions
      SET status = ?, return_date = ?, return_condition = ?, condition_notes = ?, returned_to = ?, returned_to_name = ?
      WHERE id = ?
    `).run(String(status), todayIst, String(status), conditionNotes, user.id, user.fullName, id);
    if (tx.copy_id) {
      db.prepare(`UPDATE library_copies SET status = ?, condition_notes = COALESCE(?, condition_notes), updated_at = ? WHERE id = ?`)
        .run(String(status), conditionNotes, now, String(tx.copy_id));
    }
    counts = recomputeLibraryBookCounts(String(tx.book_id), now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(String(tx.borrower_user_id), `Library Copy Flagged ${status}`, `Your issued copy (${tx.copy_code || ''}) was marked ${status}.`, 'library', id);
  logAudit(user.id, user.fullName, 'FLAG_LIBRARY_CONDITION', 'library_transactions', id, { status: tx.status }, { status, conditionNotes, ...counts }, user.baseRole, 'Library Management', user.department);
  res.json({ ok: true, status: String(status), ...counts });
});

// ==========================================
// 5. HOSTEL MANAGEMENT
// ==========================================

extensionsRouter.get('/hostel/overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'hostel')) {
    res.status(403).json({ error: 'Not authorised to access Hostel Management.' });
    return;
  }

  const isManager =
    ['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && hasPermission(user, 'hostel.manage'));

  const residentRows = db.prepare(`
    SELECT r.*, ha.room_number
    FROM approved_student_roster r
    LEFT JOIN hostel_allocations ha ON ha.roster_id = r.id AND ha.is_active = 1
    WHERE r.is_hostel_resident = 1 AND COALESCE(r.is_fictional_sample, 0) = 0
    ORDER BY r.full_name ASC
  `).all() as Array<Record<string, unknown>>;

  const visibleStudents = isManager
    ? residentRows
    : residentRows.filter((r) => r.linked_user_id === user.id);

  const roomRows = db.prepare(`
    SELECT hr.*,
      (SELECT COUNT(*) FROM hostel_allocations ha WHERE ha.room_id = hr.id AND ha.is_active = 1) as occupied_count
    FROM hostel_rooms hr
    ORDER BY hr.room_number ASC
  `).all() as Array<Record<string, unknown>>;

  const entryRows = isManager
    ? (db.prepare('SELECT * FROM hostel_entry_exit ORDER BY created_at DESC').all() as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM hostel_entry_exit WHERE student_user_id = ? ORDER BY created_at DESC').all(user.id) as Array<Record<string, unknown>>);

  res.json({
    isManager,
    students: visibleStudents.map((s) => ({
      rosterId: String(s.id),
      userId: s.linked_user_id ? String(s.linked_user_id) : null,
      fullName: String(s.full_name),
      rollNumber: s.roll_number ? String(s.roll_number) : null,
      department: s.department ? String(s.department) : null,
      academicYear: s.academic_year ? String(s.academic_year) : null,
      classSection: s.class_section ? String(s.class_section) : null,
      roomNumber: s.room_number ? String(s.room_number) : null,
      isHostelResident: Boolean(s.is_hostel_resident),
    })),
    rooms: isManager
      ? roomRows.map((rm) => ({
          id: String(rm.id),
          roomNumber: String(rm.room_number),
          blockOrWing: rm.block_or_wing ? String(rm.block_or_wing) : null,
          capacity: rm.capacity !== null && rm.capacity !== undefined ? Number(rm.capacity) : null,
          occupiedCount: Number(rm.occupied_count),
          isAvailable: Boolean(rm.is_available),
          notes: rm.notes ? String(rm.notes) : null,
          updatedAt: String(rm.updated_at),
        }))
      : [],
    entryExits: entryRows.map((ee) => ({
      id: String(ee.id),
      studentUserId: String(ee.student_user_id),
      studentName: String(ee.student_name),
      rollNumber: ee.roll_number ? String(ee.roll_number) : null,
      leavingDate: String(ee.leaving_date),
      leavingTime: String(ee.leaving_time),
      purpose: String(ee.purpose),
      goingWithFamily: Boolean(ee.going_with_family),
      expectedReturnDate: String(ee.expected_return_date),
      expectedReturnTime: String(ee.expected_return_time),
      actualReturnDate: ee.actual_return_date ? String(ee.actual_return_date) : null,
      actualReturnTime: ee.actual_return_time ? String(ee.actual_return_time) : null,
      status: String(ee.status),
      recordedByName: String(ee.recorded_by_name),
      returnRecordedByName: ee.return_recorded_by_name ? String(ee.return_recorded_by_name) : null,
      createdAt: String(ee.created_at),
    })),
  });
});

extensionsRouter.post('/hostel/rooms', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const isManager = ['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole);
  if (!isManager) {
    res.status(403).json({ error: 'Only the Hostel Warden or administrators can add hostel rooms.' });
    return;
  }

  const { roomNumber, blockOrWing, capacity, notes } = req.body ?? {};
  if (!roomNumber || !String(roomNumber).trim()) {
    res.status(400).json({ error: 'Room number is required.' });
    return;
  }

  const id = `HRM-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO hostel_rooms (id, room_number, block_or_wing, capacity, is_available, notes, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(id, String(roomNumber).trim(), blockOrWing ? String(blockOrWing).trim() : null, capacity ? Number(capacity) : null, notes ? String(notes).trim() : null, now);
  } catch {
    res.status(409).json({ error: 'A hostel room with that number already exists.' });
    return;
  }

  logAudit(user.id, user.fullName, 'ADD_HOSTEL_ROOM', 'hostel_rooms', id, null, { roomNumber, blockOrWing, capacity }, user.baseRole, 'Hostel Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Added hostel room ${roomNumber}`, 'Hostel Management', id, { capacity }, user.department);
  res.status(201).json({ id });
});

extensionsRouter.patch('/hostel/rooms/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only the Hostel Warden or administrators can update hostel room availability.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM hostel_rooms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Hostel room not found.' });
    return;
  }

  const { isAvailable, capacity, notes } = req.body ?? {};
  const now = new Date().toISOString();
  db.prepare(`UPDATE hostel_rooms SET is_available = ?, capacity = ?, notes = ?, updated_at = ? WHERE id = ?`).run(
    typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : Number(existing.is_available),
    capacity !== undefined ? (capacity ? Number(capacity) : null) : (existing.capacity !== null && existing.capacity !== undefined ? Number(existing.capacity) : null),
    notes !== undefined ? (notes ? String(notes).trim() : null) : (existing.notes ? String(existing.notes) : null),
    now,
    id
  );

  logAudit(user.id, user.fullName, 'UPDATE_HOSTEL_ROOM', 'hostel_rooms', id, existing, req.body, user.baseRole, 'Hostel Management', user.department);
  res.json({ ok: true });
});

extensionsRouter.post('/hostel/allocations', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only the Hostel Warden or administrators can allocate or change hostel rooms.' });
    return;
  }

  const { rosterId, roomId, notes } = req.body ?? {};
  if (!rosterId || !roomId) {
    res.status(400).json({ error: 'Hostel student and room are required.' });
    return;
  }

  const student = db.prepare('SELECT * FROM approved_student_roster WHERE id = ? AND is_hostel_resident = 1').get(String(rosterId)) as Record<string, unknown> | undefined;
  if (!student) {
    res.status(404).json({ error: 'Registered hostel resident not found.' });
    return;
  }

  const room = db.prepare('SELECT * FROM hostel_rooms WHERE id = ?').get(String(roomId)) as Record<string, unknown> | undefined;
  if (!room || !room.is_available) {
    res.status(400).json({ error: 'Selected hostel room is not available.' });
    return;
  }

  if (room.capacity !== null && room.capacity !== undefined) {
    const occ = (db.prepare('SELECT COUNT(*) as c FROM hostel_allocations WHERE room_id = ? AND is_active = 1').get(String(roomId)) as { c: number }).c;
    if (occ >= Number(room.capacity)) {
      res.status(409).json({ error: `Room ${room.room_number} has reached its configured capacity (${room.capacity}).` });
      return;
    }
  }

  const now = new Date().toISOString();
  const id = `HAL-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE hostel_allocations SET is_active = 0 WHERE roster_id = ? AND is_active = 1').run(String(rosterId));
    db.prepare(`
      INSERT INTO hostel_allocations (id, roster_id, student_user_id, room_id, room_number, is_active, assigned_by, assigned_at, notes)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(id, String(rosterId), student.linked_user_id ? String(student.linked_user_id) : null, String(roomId), String(room.room_number), user.id, now, notes ? String(notes).trim() : null);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (student.linked_user_id) {
    createNotification(String(student.linked_user_id), 'Hostel Room Allocated', `You have been allocated Hostel Room ${room.room_number}.`, 'hostel', id);
  }
  logAudit(user.id, user.fullName, 'ALLOCATE_HOSTEL_ROOM', 'hostel_allocations', id, null, { studentName: student.full_name, roomNumber: room.room_number }, user.baseRole, 'Hostel Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Allocated room ${room.room_number} to ${student.full_name}`, 'Hostel Management', id, { roomNumber: room.room_number }, user.department);
  res.status(201).json({ id });
});

extensionsRouter.post('/hostel/entry-exit', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'hostel')) {
    res.status(403).json({ error: 'Not authorised to access Hostel Entry & Exit.' });
    return;
  }

  const isManager = ['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const { studentUserId, leavingDate, leavingTime, purpose, goingWithFamily, expectedReturnDate, expectedReturnTime } = req.body ?? {};

  const targetUserId = isManager && studentUserId ? String(studentUserId) : user.id;
  const studentRow = db.prepare(`
    SELECT u.id, u.full_name, r.roll_number, r.is_hostel_resident
    FROM users u LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
    WHERE u.id = ? AND u.base_role = 'Student' AND (u.is_hostel_resident = 1 OR r.is_hostel_resident = 1)
  `).get(targetUserId) as Record<string, unknown> | undefined;

  if (!studentRow) {
    res.status(400).json({ error: 'Only registered hostel resident students can have hostel entry/exit records.' });
    return;
  }

  if (!leavingDate || !leavingTime || !purpose || !expectedReturnDate || !expectedReturnTime) {
    res.status(400).json({ error: 'Leaving date/time, purpose, and expected return date/time are required.' });
    return;
  }
  const cleanLeavingTime = normalizeTimeStr(String(leavingTime));
  const cleanExpRetTime = normalizeTimeStr(String(expectedReturnTime));
  const hostelErr = validateHostelSchedule({
    leavingDate,
    leavingTime,
    expectedReturnDate,
    expectedReturnTime,
    requireFuture: true,
  });
  if (hostelErr) {
    res.status(400).json({ error: hostelErr });
    return;
  }

  const id = `HEE-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();
  const initialStatus = isManager ? 'Out' : 'Pending';

  db.prepare(`
    INSERT INTO hostel_entry_exit (
      id, student_user_id, student_name, roll_number, leaving_date, leaving_time,
      purpose, going_with_family, expected_return_date, expected_return_time,
      status, recorded_by, recorded_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(studentRow.id),
    String(studentRow.full_name),
    studentRow.roll_number ? String(studentRow.roll_number) : null,
    String(leavingDate).trim(),
    cleanLeavingTime,
    String(purpose).trim(),
    goingWithFamily ? 1 : 0,
    String(expectedReturnDate).trim(),
    cleanExpRetTime,
    initialStatus,
    user.id,
    user.fullName,
    now,
    now
  );

  if (!isManager) {
    createNotification('DEMO-HST-001', 'New Hostel Outing Record', `${studentRow.full_name} logged a hostel outing (${leavingDate} to ${expectedReturnDate}).`, 'hostel', id);
  }
  logAudit(user.id, user.fullName, 'CREATE_HOSTEL_ENTRY_EXIT', 'hostel_entry_exit', id, null, { studentName: studentRow.full_name, leavingDate, expectedReturnDate, goingWithFamily: Boolean(goingWithFamily) }, user.baseRole, 'Hostel Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Logged hostel outing for ${studentRow.full_name}`, 'Hostel Management', id, { leavingDate, expectedReturnDate }, user.department);
  res.status(201).json({ id, status: initialStatus });
});

extensionsRouter.patch('/hostel/entry-exit/:id/return', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Hostel Warden', 'Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only the Hostel Warden or administrators can update or record actual hostel returns.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM hostel_entry_exit WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Hostel entry/exit record not found.' });
    return;
  }

  const { action, actualReturnDate, actualReturnTime } = req.body ?? {};
  const now = new Date().toISOString();

  if (action === 'markOut') {
    db.prepare(`UPDATE hostel_entry_exit SET status = 'Out', updated_at = ? WHERE id = ?`).run(now, id);
    logAudit(user.id, user.fullName, 'HOSTEL_MARK_OUT', 'hostel_entry_exit', id, { status: existing.status }, { status: 'Out' }, user.baseRole, 'Hostel Management', user.department);
    res.json({ ok: true });
    return;
  }

  if (!actualReturnDate || !actualReturnTime) {
    res.status(400).json({ error: 'Actual return date and time are required.' });
    return;
  }
  const cleanActualRetTime = normalizeTimeStr(String(actualReturnTime));
  const actualRetErr = validateActualHostelReturn({
    leavingDate: existing.leaving_date,
    leavingTime: existing.leaving_time,
    actualReturnDate,
    actualReturnTime,
  });
  if (actualRetErr) {
    res.status(400).json({ error: actualRetErr });
    return;
  }

  db.prepare(`
    UPDATE hostel_entry_exit
    SET actual_return_date = ?, actual_return_time = ?, status = 'Returned',
        return_recorded_by = ?, return_recorded_by_name = ?, updated_at = ?
    WHERE id = ?
  `).run(String(actualReturnDate).trim(), cleanActualRetTime, user.id, user.fullName, now, id);

  logAudit(user.id, user.fullName, 'RECORD_HOSTEL_RETURN', 'hostel_entry_exit', id, { status: existing.status }, { actualReturnDate: String(actualReturnDate).trim(), actualReturnTime: cleanActualRetTime, status: 'Returned' }, user.baseRole, 'Hostel Management', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Recorded hostel return for ${existing.student_name}`, 'Hostel Management', id, { actualReturnDate: String(actualReturnDate).trim(), actualReturnTime: cleanActualRetTime }, user.department);
  res.json({ ok: true });
});

// ==========================================
// 6. REPORTS & ANALYTICS (DEDICATED MODULE)
// ==========================================

extensionsRouter.get('/reports', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'reports')) {
    res.status(403).json({ error: 'Not authorised to access Reports & Analytics.' });
    return;
  }

  const isGlobal = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const reqCat = isGlobal && typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim()
    ? req.query.academicCategory.trim()
    : 'ALL';
  const reqProg = isGlobal && typeof req.query.programme === 'string' && req.query.programme.trim()
    ? req.query.programme.trim()
    : 'ALL';
  const reqSection = isGlobal && typeof req.query.classSection === 'string' && req.query.classSection.trim()
    ? req.query.classSection.trim()
    : 'ALL';
  const reqSubject = isGlobal && typeof req.query.subject === 'string' && req.query.subject.trim()
    ? req.query.subject.trim()
    : 'ALL';

  const configs = getProgrammeAcademicConfigs();
  const resolvedConfigCat =
    reqCat !== 'ALL' && isValidAcademicCategory(reqCat)
      ? reqCat
      : reqProg !== 'ALL'
        ? inferProgrammeCategory(reqProg)
        : null;
  const availableSections =
    reqProg !== 'ALL' && resolvedConfigCat
      ? getSectionsForProgramme(resolvedConfigCat, reqProg, configs)
      : [];
  const availableSubjects =
    reqProg !== 'ALL' && resolvedConfigCat
      ? getSubjectsForProgramme(resolvedConfigCat, reqProg, configs)
      : [];

  const matchesScope = (rowDept: string | null | undefined, rowCat?: string | null): boolean => {
    if (!isGlobal) {
      return programmeMatches(rowDept, user.department ?? '__NONE__');
    }
    if (reqProg !== 'ALL') {
      if (!programmeMatches(rowDept, reqProg)) return false;
      if (reqCat !== 'ALL' && rowCat && rowCat !== reqCat) return false;
      return true;
    }
    if (reqCat !== 'ALL' && (ACADEMIC_CATEGORIES as readonly string[]).includes(reqCat)) {
      if (rowCat) return rowCat === reqCat;
      const catProgs = PROGRAMMES_BY_CATEGORY[reqCat as AcademicCategory];
      return catProgs.some((p) => programmeMatches(rowDept, p));
    }
    return true;
  };

  const count = (sql: string, ...params: Array<string | number | null>): number => {
    const row = db.prepare(sql).get(...params) as { c: number };
    return Number(row?.c ?? 0);
  };

  const countMatching = (
    rows: Array<{ department: string | null; academic_category?: string | null; extra?: unknown }>,
    predicate?: (r: { department: string | null; academic_category?: string | null; extra?: unknown }) => boolean
  ): number => {
    let total = 0;
    for (const r of rows) {
      if (!matchesScope(r.department, r.academic_category)) continue;
      if (predicate && !predicate(r)) continue;
      total += 1;
    }
    return total;
  };

  // Attendance
  const attSessRows = db
    .prepare('SELECT id, COALESCE(programme, department) AS department, academic_category, class_section, subject, paper_type FROM attendance_sessions')
    .all() as Array<{ id: string; department: string | null; academic_category: string | null; class_section: string | null; subject: string | null; paper_type: string }>;
  const matchedSessIds = new Set(
    attSessRows
      .filter((s) => {
        if (!matchesScope(s.department, s.academic_category)) return false;
        if (reqSection !== 'ALL' && !sectionMatches(s.class_section, reqSection, s.department)) return false;
        if (reqSubject !== 'ALL' && String(s.subject ?? '').toLowerCase() !== reqSubject.toLowerCase()) return false;
        return true;
      })
      .map((s) => s.id)
  );
  const attSessions = matchedSessIds.size;
  const attTheory = attSessRows.filter((s) => matchedSessIds.has(s.id) && s.paper_type === 'Theory').length;
  const attPractical = attSessRows.filter((s) => matchedSessIds.has(s.id) && s.paper_type === 'Practical').length;

  const attEntryRows = db.prepare('SELECT session_id FROM attendance_entries').all() as Array<{ session_id: string }>;
  const attEntries = attEntryRows.filter((e) => matchedSessIds.has(e.session_id)).length;

  const attCorrRows = db
    .prepare(`SELECT session_id FROM attendance_correction_requests WHERE status = 'Pending'`)
    .all() as Array<{ session_id: string }>;
  const attCorrectionsPending = attCorrRows.filter((c) => matchedSessIds.has(c.session_id)).length;

  // Timetable
  const ttRows = db
    .prepare('SELECT department, class_section, title, category, lab_details FROM timetable_records')
    .all() as Array<{ department: string | null; class_section: string | null; title: string | null; category: string; lab_details: string | null }>;
  const ttScoped = ttRows.filter((r) => {
    if (!matchesScope(r.department)) return false;
    if (reqSection !== 'ALL' && !sectionMatches(r.class_section, reqSection, r.department)) return false;
    if (reqSubject !== 'ALL' && String(r.title ?? '').toLowerCase() !== reqSubject.toLowerCase()) return false;
    return true;
  });
  const ttTotal = ttScoped.length;
  const ttLabs = ttScoped.filter((r) => r.category === 'Laboratory' || r.lab_details !== null).length;
  const ttChanges = count('SELECT COUNT(*) as c FROM timetable_history');

  // Latecomer
  const lcRows = db
    .prepare('SELECT department, class_section, overall_status FROM latecomer_records')
    .all() as Array<{ department: string | null; class_section: string | null; overall_status: string }>;
  const lcScoped = lcRows.filter((r) => matchesScope(r.department) && (reqSection === 'ALL' || sectionMatches(r.class_section, reqSection, r.department)));
  const lcActive = lcScoped.filter((r) => r.overall_status === 'Active').length;
  const lcCompleted = lcScoped.filter((r) => r.overall_status === 'Completed').length;

  // OD & Leave
  const odRows = db
    .prepare('SELECT department, class_section, overall_status FROM od_requests')
    .all() as Array<{ department: string | null; class_section: string | null; overall_status: string }>;
  const odScoped = odRows.filter((r) => matchesScope(r.department) && (reqSection === 'ALL' || sectionMatches(r.class_section, reqSection, r.department)));
  const odPending = odScoped.filter((r) => r.overall_status === 'Pending').length;
  const odApproved = odScoped.filter((r) => r.overall_status === 'Approved').length;
  const odRejected = odScoped.filter((r) => r.overall_status === 'Rejected').length;

  const lvRows = db
    .prepare('SELECT department, class_section, overall_status FROM leave_requests')
    .all() as Array<{ department: string | null; class_section: string | null; overall_status: string }>;
  const lvScoped = lvRows.filter((r) => matchesScope(r.department) && (reqSection === 'ALL' || sectionMatches(r.class_section, reqSection, r.department)));
  const lvPending = lvScoped.filter((r) => r.overall_status === 'Pending').length;
  const lvApproved = lvScoped.filter((r) => r.overall_status === 'Approved').length;
  const lvRejected = lvScoped.filter((r) => r.overall_status === 'Rejected').length;

  // Department Updates
  const updRows = db.prepare('SELECT department, target_classes FROM department_updates').all() as Array<{ department: string | null; target_classes: string }>;
  const updCount = updRows.filter((r) => {
    if (!matchesScope(r.department)) return false;
    if (reqSection === 'ALL') return true;
    try {
      const cls: string[] = JSON.parse(r.target_classes || '[]');
      return cls.some((c) => sectionMatches(c, reqSection, r.department));
    } catch { return false; }
  }).length;
  const asgRows = db.prepare('SELECT id, department, target_classes, subject FROM assignments').all() as Array<{ id: string; department: string | null; target_classes: string; subject: string | null }>;
  const matchedAsgIds = new Set(
    asgRows
      .filter((a) => {
        if (!matchesScope(a.department)) return false;
        if (reqSubject !== 'ALL' && String(a.subject ?? '').toLowerCase() !== reqSubject.toLowerCase()) return false;
        if (reqSection !== 'ALL') {
          try {
            const cls: string[] = JSON.parse(a.target_classes || '[]');
            if (!cls.some((c) => sectionMatches(c, reqSection, a.department))) return false;
          } catch { return false; }
        }
        return true;
      })
      .map((a) => a.id)
  );
  const asgCount = matchedAsgIds.size;
  const subRows = db.prepare('SELECT assignment_id FROM assignment_submissions').all() as Array<{ assignment_id: string }>;
  const asgSubs = subRows.filter((s) => matchedAsgIds.has(s.assignment_id)).length;
  const matRows = db.prepare('SELECT department, target_classes, subject FROM study_materials').all() as Array<{ department: string | null; target_classes: string; subject: string | null }>;
  const matCount = matRows.filter((m) => {
    if (!matchesScope(m.department)) return false;
    if (reqSubject !== 'ALL' && String(m.subject ?? '').toLowerCase() !== reqSubject.toLowerCase()) return false;
    if (reqSection !== 'ALL') {
      try {
        const cls: string[] = JSON.parse(m.target_classes || '[]');
        if (!cls.some((c) => sectionMatches(c, reqSection, m.department))) return false;
      } catch { return false; }
    }
    return true;
  }).length;

  // Gate Pass
  const gpRows = db
    .prepare('SELECT department, status, actual_departure_time, actual_return_time FROM gate_passes')
    .all() as Array<{ department: string | null; status: string; actual_departure_time: string | null; actual_return_time: string | null }>;
  const gpMatched = gpRows.filter((g) => matchesScope(g.department));
  const gpTotal = gpMatched.length;
  const gpApproved = gpMatched.filter((g) => g.status === 'Approved').length;
  const gpDeparted = gpMatched.filter((g) => g.actual_departure_time !== null).length;
  const gpReturned = gpMatched.filter((g) => g.actual_return_time !== null).length;

  // Events & Info
  const evtEvents = count(`SELECT COUNT(*) as c FROM campus_events_info WHERE category = 'Events'`);
  const evtInfo = count(`SELECT COUNT(*) as c FROM campus_events_info WHERE category = 'General Information'`);

  // Classroom & Lab + Hall Booking (strictly separated counts)
  const totalClassrooms = count(`SELECT COUNT(*) as c FROM campus_rooms WHERE is_active = 1 AND room_type = 'Classroom'`);
  const totalLaboratories = count(`SELECT COUNT(*) as c FROM campus_rooms WHERE is_active = 1 AND room_type IN ('Laboratory', 'Lab')`);
  const roomsCount = totalClassrooms + totalLaboratories;
  const roomBookings = count(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Room'`);
  const hallsCount = count('SELECT COUNT(*) as c FROM campus_halls');
  const hallBookings = count(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Hall'`);
  const hallCancelled = count(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Hall' AND status = 'Cancelled'`);

  // Student Services
  const cmpRows = db
    .prepare('SELECT department, privacy, status FROM complaints_feedback')
    .all() as Array<{ department: string | null; privacy: string; status: string }>;
  const cmpMatched = cmpRows.filter((c) => (isGlobal || c.privacy !== 'Anonymous') && matchesScope(c.department));
  const cmpTotal = cmpMatched.length;
  const cmpResolved = cmpMatched.filter((c) => ['Resolved', 'Closed'].includes(c.status)).length;
  const lfTotal = count('SELECT COUNT(*) as c FROM lost_found_items');
  const lfRecovered = count(`SELECT COUNT(*) as c FROM lost_found_items WHERE status IN ('Claimed', 'Recovered', 'Closed')`);

  // Library (counts only, no private borrower names)
  const libBooks = count('SELECT COUNT(*) as c FROM library_books');
  const libIssued = count(`SELECT COUNT(*) as c FROM library_transactions WHERE status = 'Issued'`);
  const libReturned = count(`SELECT COUNT(*) as c FROM library_transactions WHERE status = 'Returned'`);
  const todayStr = getNowKolkata().date;
  const libOverdue = count(`SELECT COUNT(*) as c FROM library_transactions WHERE status = 'Issued' AND due_date < ?`, todayStr);

  // Hostel (only exposed for Super Admin & Campus Administrator in Reports)
  const hostelAuthorized = isGlobal;
  const hostelRooms = hostelAuthorized ? count('SELECT COUNT(*) as c FROM hostel_rooms') : null;
  const hostelResidents = hostelAuthorized
    ? countMatching(
        (db.prepare('SELECT COALESCE(programme, department) AS department, academic_category FROM approved_student_roster WHERE is_hostel_resident = 1 AND COALESCE(is_fictional_sample, 0) = 0').all() as Array<{ department: string | null; academic_category: string | null }>)
      )
    : null;
  const hostelOutings = hostelAuthorized ? count('SELECT COUNT(*) as c FROM hostel_entry_exit') : null;

  const filterLabel = reqProg !== 'ALL'
    ? `${reqProg}${reqCat !== 'ALL' ? ` (${reqCat})` : ''}`
    : reqCat !== 'ALL'
      ? `${reqCat} (All Programmes)`
      : null;

  res.json({
    scopeLabel: isGlobal
      ? filterLabel
        ? `${user.baseRole === 'Super Admin' ? 'College-Wide Scope' : 'Campus Operational Scope'} · ${filterLabel}`
        : user.baseRole === 'Super Admin'
          ? 'College-Wide Scope'
          : 'Campus Operational Scope'
      : `Departmental Scope (${user.department ?? 'Assigned'})`,
    filtersApplied: isGlobal ? { academicCategory: reqCat, programme: reqProg, classSection: reqSection, subject: reqSubject } : null,
    availableSections: isGlobal ? availableSections : [],
    availableSubjects: isGlobal ? availableSubjects : [],
    sections: {
      attendance: { sessions: attSessions, theorySessions: attTheory, practicalSessions: attPractical, markedEntries: attEntries, pendingCorrections: attCorrectionsPending },
      timetable: { totalRecords: ttTotal, laboratorySchedules: ttLabs, recordedChanges: ttChanges },
      latecomer: { active: lcActive, completed: lcCompleted, total: lcActive + lcCompleted },
      odLeave: {
        od: { pending: odPending, approved: odApproved, rejected: odRejected, total: odPending + odApproved + odRejected },
        leave: { pending: lvPending, approved: lvApproved, rejected: lvRejected, total: lvPending + lvApproved + lvRejected },
      },
      departmentUpdates: { announcements: updCount, assignments: asgCount, assignmentSubmissions: asgSubs, studyMaterials: matCount },
      gatePass: { total: gpTotal, approved: gpApproved, actualDepartures: gpDeparted, actualReturns: gpReturned },
      eventsInfo: { events: evtEvents, generalInfo: evtInfo, total: evtEvents + evtInfo },
      classroomLab: { totalClassrooms, totalLaboratories, totalRoomsAndLabs: roomsCount, roomBookings },
      hallBooking: { totalHalls: hallsCount, bookings: hallBookings, cancellations: hallCancelled },
      studentServices: { complaintsAndFeedback: cmpTotal, resolvedComplaints: cmpResolved, lostFoundItems: lfTotal, recoveredItems: lfRecovered },
      library: { booksCatalogued: libBooks, currentlyIssued: libIssued, returned: libReturned, overdue: libOverdue },
      hostel: hostelAuthorized ? { roomsConfigured: hostelRooms, registeredResidents: hostelResidents, entryExitRecords: hostelOutings } : null,
    },
  });
});
