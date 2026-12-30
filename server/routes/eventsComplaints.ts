import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import {
  createNotification,
  db,
  generateEventQrToken,
  getApprovedRosterWithDesignations,
  logActivity,
  logAudit,
  UPLOADS_DIR,
} from '../db.ts';
import {
  canAccessModule,
  getActiveEventCoordinatorNames,
  type AuthedRequest,
} from '../auth.ts';
import { requireAuth } from './core.ts';
import type {
  AttachmentItem,
  ComplaintPriority,
  RegistrationAnswerEntry,
  RegistrationFormQuestion,
  RegistrationQuestionType,
} from '../../src/shared/types.ts';
import { getNowKolkata } from '../../src/shared/dateTimeValidation.ts';

export const eventsComplaintsRouter = express.Router();

const VALID_QUESTION_TYPES = new Set<RegistrationQuestionType>([
  'short_answer',
  'long_answer',
  'dropdown',
  'multiple_choice',
  'checkboxes',
  'file_upload',
  'image_upload',
  'url',
  'date',
  'number',
]);

const CHOICE_TYPES = new Set<RegistrationQuestionType>(['dropdown', 'multiple_choice', 'checkboxes']);

function isEventOrganiser(user: NonNullable<AuthedRequest['authUser']>, eventRow: Record<string, unknown>): boolean {
  if (['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) return true;
  if (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') return true;
  if (String(eventRow.publisher_id) === user.id) return true;
  const eventName = eventRow.event_name ? String(eventRow.event_name).trim().toLowerCase() : '';
  if (eventName) {
    const coordNames = getActiveEventCoordinatorNames(user);
    if (coordNames.some((n) => n.trim().toLowerCase() === eventName)) return true;
  }
  return false;
}

function mapRegistrationRow(r: Record<string, unknown>) {
  let teamMembers: Array<{ name: string; rollNumber?: string; department?: string }> = [];
  try {
    const parsed = JSON.parse(String(r.team_members_json || '[]'));
    if (Array.isArray(parsed)) teamMembers = parsed;
  } catch {
    teamMembers = [];
  }
  let responses: RegistrationAnswerEntry[] = [];
  try {
    const parsedResp = JSON.parse(String(r.responses_json || '[]'));
    if (Array.isArray(parsedResp)) responses = parsedResp;
  } catch {
    responses = [];
  }
  return {
    id: String(r.id),
    eventId: String(r.event_id),
    formId: r.form_id ? String(r.form_id) : null,
    registrationType: String(r.registration_type) as 'Individual' | 'Team',
    teamName: r.team_name ? String(r.team_name) : null,
    participantUserId: r.participant_user_id ? String(r.participant_user_id) : null,
    participantName: String(r.participant_name),
    participantCode: r.participant_code ? String(r.participant_code) : null,
    department: r.department ? String(r.department) : null,
    classSection: r.class_section ? String(r.class_section) : null,
    teamMembers,
    responses,
    qrToken: String(r.qr_token),
    status: String(r.status) as 'Registered' | 'Checked In' | 'Cancelled',
    attendedAt: r.attended_at ? String(r.attended_at) : null,
    attendanceRecordedByName: r.attendance_recorded_by_name ? String(r.attendance_recorded_by_name) : null,
    certificateCode: r.certificate_code ? String(r.certificate_code) : null,
    certificateIssuedAt: r.certificate_issued_at ? String(r.certificate_issued_at) : null,
    createdAt: String(r.created_at),
  };
}

function parseStoredQuestions(raw: unknown): RegistrationFormQuestion[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function checkAudienceEligibility(
  user: NonNullable<AuthedRequest['authUser']>,
  evt: Record<string, unknown>
): { eligible: boolean; reason: string | null } {
  const combined = `${String(evt.target_audience || '')} ${String(evt.eligibility || '')}`.toLowerCase();
  if (!combined.trim()) return { eligible: true, reason: null };

  const mentionsStudentsOnly = /\bstudents?\s+only\b/.test(combined) && !/\b(faculty|staff)\b/.test(combined);
  if (mentionsStudentsOnly && user.baseRole !== 'Student') {
    return {
      eligible: false,
      reason: `This event is restricted to Students only (${String(evt.target_audience || evt.eligibility)}).`,
    };
  }

  const mentionsStaffOnly = /\b(faculty|staff)\s+only\b/.test(combined) && !/\bstudents?\b/.test(combined);
  if (mentionsStaffOnly && user.baseRole === 'Student') {
    return {
      eligible: false,
      reason: `This event is restricted to Faculty/Staff only (${String(evt.target_audience || evt.eligibility)}).`,
    };
  }

  return { eligible: true, reason: null };
}

function evaluateRegistrationAvailability(
  evt: Record<string, unknown>,
  formRow: Record<string, unknown> | undefined,
  todayDate: string
): { canSubmit: boolean; reason: string | null } {
  if (String(evt.event_status || 'Active') === 'Cancelled') {
    return { canSubmit: false, reason: 'This event has been cancelled and registrations are closed.' };
  }
  if (String(evt.publication_status || 'Published') !== 'Published') {
    return { canSubmit: false, reason: 'This event announcement is currently unpublished.' };
  }
  if (String(evt.approval_status) !== 'Approved') {
    return { canSubmit: false, reason: 'Online registration opens only after event approval.' };
  }
  if (!formRow) {
    return { canSubmit: false, reason: 'The organiser has not configured and published the online registration form yet.' };
  }
  const fStatus = String(formRow.form_status || 'Draft');
  if (fStatus === 'Draft') {
    return { canSubmit: false, reason: 'The registration form is still in Draft and not published yet.' };
  }
  if (fStatus === 'Closed') {
    return { canSubmit: false, reason: 'Registration is closed for this event.' };
  }
  const openDate = formRow.open_date ? String(formRow.open_date).trim() : '';
  const closeDate = formRow.close_date ? String(formRow.close_date).trim() : '';
  if (openDate && todayDate < openDate) {
    return { canSubmit: false, reason: `Registration opens on ${openDate}.` };
  }
  if (closeDate && todayDate > closeDate) {
    return { canSubmit: false, reason: `Registration closed on ${closeDate}.` };
  }
  const evtDeadline = evt.registration_deadline ? String(evt.registration_deadline).trim() : '';
  if (!closeDate && evtDeadline && todayDate > evtDeadline) {
    return { canSubmit: false, reason: `Registration closed on ${evtDeadline}.` };
  }
  return { canSubmit: true, reason: null };
}

function validateAndNormalizeQuestions(
  rawQuestions: unknown,
  isPublishing: boolean
): { ok: true; questions: RegistrationFormQuestion[] } | { ok: false; error: string } {
  if (!Array.isArray(rawQuestions)) {
    return { ok: false, error: 'Questions must be an array.' };
  }
  if (rawQuestions.length > 60) {
    return { ok: false, error: 'Registration forms cannot exceed 60 questions.' };
  }

  const seenIds = new Set<string>();
  const normalized: RegistrationFormQuestion[] = [];

  for (let idx = 0; idx < rawQuestions.length; idx++) {
    const raw = rawQuestions[idx];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: `Question #${idx + 1} is invalid.` };
    }
    const q = raw as Record<string, unknown>;
    const title = String(q.title || '').trim();
    if (!title) {
      return { ok: false, error: `Question #${idx + 1} must have a question title.` };
    }
    const qType = String(q.type || '') as RegistrationQuestionType;
    if (!VALID_QUESTION_TYPES.has(qType)) {
      return { ok: false, error: `Unsupported answer type "${qType}" on question "${title}".` };
    }
    let qId = String(q.id || '').trim() || `q-${Date.now()}-${idx}`;
    if (seenIds.has(qId)) {
      qId = `${qId}-${idx}`;
    }
    seenIds.add(qId);

    const description = q.description ? String(q.description).trim() : '';
    const required = Boolean(q.required);

    let options: string[] | undefined;
    if (CHOICE_TYPES.has(qType)) {
      const rawOpts = Array.isArray(q.options) ? q.options : [];
      const cleanOpts: string[] = [];
      const optSet = new Set<string>();
      for (const opt of rawOpts) {
        const s = String(opt || '').trim();
        if (!s || optSet.has(s)) continue;
        optSet.add(s);
        cleanOpts.push(s);
      }
      if (isPublishing && cleanOpts.length === 0) {
        return { ok: false, error: `Question "${title}" requires at least one choice option before publishing.` };
      }
      options = cleanOpts;
    }

    const vRaw = q.validation && typeof q.validation === 'object' ? (q.validation as Record<string, unknown>) : {};
    const validation: RegistrationFormQuestion['validation'] = {};
    if (qType === 'short_answer' || qType === 'long_answer') {
      const minLen = vRaw.minLength !== undefined && vRaw.minLength !== null && vRaw.minLength !== '' ? Number(vRaw.minLength) : null;
      const maxLen = vRaw.maxLength !== undefined && vRaw.maxLength !== null && vRaw.maxLength !== '' ? Number(vRaw.maxLength) : null;
      if (minLen !== null && (!Number.isFinite(minLen) || minLen < 0)) {
        return { ok: false, error: `Invalid minimum length on question "${title}".` };
      }
      if (maxLen !== null && (!Number.isFinite(maxLen) || maxLen < 1)) {
        return { ok: false, error: `Invalid maximum length on question "${title}".` };
      }
      if (minLen !== null && maxLen !== null && minLen > maxLen) {
        return { ok: false, error: `Minimum length cannot exceed maximum length on question "${title}".` };
      }
      if (minLen !== null) validation.minLength = Math.floor(minLen);
      if (maxLen !== null) validation.maxLength = Math.floor(maxLen);
    } else if (qType === 'number') {
      const minVal = vRaw.min !== undefined && vRaw.min !== null && vRaw.min !== '' ? Number(vRaw.min) : null;
      const maxVal = vRaw.max !== undefined && vRaw.max !== null && vRaw.max !== '' ? Number(vRaw.max) : null;
      if (minVal !== null && !Number.isFinite(minVal)) {
        return { ok: false, error: `Invalid minimum number on question "${title}".` };
      }
      if (maxVal !== null && !Number.isFinite(maxVal)) {
        return { ok: false, error: `Invalid maximum number on question "${title}".` };
      }
      if (minVal !== null && maxVal !== null && minVal > maxVal) {
        return { ok: false, error: `Minimum value cannot exceed maximum value on question "${title}".` };
      }
      if (minVal !== null) validation.min = minVal;
      if (maxVal !== null) validation.max = maxVal;
    } else if (qType === 'file_upload' || qType === 'image_upload') {
      const rawTypes = Array.isArray(vRaw.allowedFileTypes)
        ? vRaw.allowedFileTypes
        : typeof vRaw.allowedFileTypes === 'string'
          ? String(vRaw.allowedFileTypes).split(',')
          : [];
      const cleanTypes = rawTypes
        .map((t) => String(t || '').trim().toLowerCase())
        .filter(Boolean)
        .map((t) => (t.startsWith('.') ? t : `.${t}`));
      if (cleanTypes.length > 0) validation.allowedFileTypes = Array.from(new Set(cleanTypes));
      const maxMb = vRaw.maxFileSizeMb !== undefined && vRaw.maxFileSizeMb !== null && vRaw.maxFileSizeMb !== '' ? Number(vRaw.maxFileSizeMb) : null;
      if (maxMb !== null) {
        if (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 15) {
          return { ok: false, error: `Max file size on question "${title}" must be between 1 and 15 MB.` };
        }
        validation.maxFileSizeMb = Math.round(maxMb * 10) / 10;
      }
    }

    normalized.push({
      id: qId,
      title,
      description: description || undefined,
      type: qType,
      required,
      options,
      validation: Object.keys(validation).length > 0 ? validation : undefined,
    });
  }

  return { ok: true, questions: normalized };
}

function validateDynamicResponses(
  questions: RegistrationFormQuestion[],
  rawResponses: unknown
): { ok: true; entries: RegistrationAnswerEntry[] } | { ok: false; error: string } {
  const answerById = new Map<string, unknown>();
  if (Array.isArray(rawResponses)) {
    for (const item of rawResponses) {
      if (item && typeof item === 'object' && 'questionId' in item) {
        answerById.set(String((item as Record<string, unknown>).questionId), (item as Record<string, unknown>).value);
      }
    }
  } else if (rawResponses && typeof rawResponses === 'object') {
    for (const [k, v] of Object.entries(rawResponses as Record<string, unknown>)) {
      answerById.set(k, v);
    }
  }

  const entries: RegistrationAnswerEntry[] = [];

  for (const q of questions) {
    const rawVal = answerById.get(q.id);
    const v = q.validation ?? {};

    if (q.type === 'checkboxes') {
      const selected = Array.isArray(rawVal)
        ? rawVal.map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      if (q.required && selected.length === 0) {
        return { ok: false, error: `Please select at least one option for "${q.title}".` };
      }
      if (q.options && q.options.length > 0) {
        const validSet = new Set(q.options);
        for (const s of selected) {
          if (!validSet.has(s)) {
            return { ok: false, error: `Invalid choice "${s}" for "${q.title}".` };
          }
        }
      }
      entries.push({
        questionId: q.id,
        questionTitle: q.title,
        answerType: q.type,
        value: selected,
      });
      continue;
    }

    if (q.type === 'file_upload' || q.type === 'image_upload') {
      let attachment: AttachmentItem | null = null;
      if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
        const obj = rawVal as Record<string, unknown>;
        const url = String(obj.url || '').trim();
        const name = String(obj.name || '').trim();
        const mimeType = String(obj.mimeType || '').trim();
        const size = Number(obj.size || 0);
        if (url && name) {
          if (!url.startsWith('/api/files/')) {
            return { ok: false, error: `Uploaded file reference is invalid for "${q.title}".` };
          }
          const safeBase = path.basename(url.slice('/api/files/'.length));
          const resolved = path.resolve(UPLOADS_DIR, safeBase);
          if (!safeBase || !resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
            return { ok: false, error: `Uploaded file was not found on server for "${q.title}".` };
          }
          const statSize = fs.statSync(resolved).size;
          if (q.type === 'image_upload' && !mimeType.startsWith('image/')) {
            return { ok: false, error: `"${q.title}" requires an image file upload.` };
          }
          if (v.allowedFileTypes && v.allowedFileTypes.length > 0) {
            const ext = path.extname(name).toLowerCase() || path.extname(safeBase).toLowerCase();
            if (!v.allowedFileTypes.includes(ext)) {
              return { ok: false, error: `"${q.title}" accepts only: ${v.allowedFileTypes.join(', ')}.` };
            }
          }
          if (v.maxFileSizeMb && statSize > v.maxFileSizeMb * 1024 * 1024) {
            return { ok: false, error: `File for "${q.title}" exceeds the ${v.maxFileSizeMb} MB limit.` };
          }
          attachment = {
            name,
            url: `/api/files/${safeBase}`,
            mimeType: mimeType || 'application/octet-stream',
            size: size || statSize,
          };
        }
      }
      if (q.required && !attachment) {
        return { ok: false, error: `Please upload a ${q.type === 'image_upload' ? 'valid image' : 'file'} for "${q.title}".` };
      }
      entries.push({
        questionId: q.id,
        questionTitle: q.title,
        answerType: q.type,
        value: attachment,
      });
      continue;
    }

    const strVal = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : '';
    if (!strVal) {
      if (q.required) {
        return { ok: false, error: `"${q.title}" is required.` };
      }
      entries.push({
        questionId: q.id,
        questionTitle: q.title,
        answerType: q.type,
        value: '',
      });
      continue;
    }

    if (q.type === 'short_answer' || q.type === 'long_answer') {
      if (v.minLength !== undefined && v.minLength !== null && strVal.length < v.minLength) {
        return { ok: false, error: `"${q.title}" must be at least ${v.minLength} characters.` };
      }
      if (v.maxLength !== undefined && v.maxLength !== null && strVal.length > v.maxLength) {
        return { ok: false, error: `"${q.title}" cannot exceed ${v.maxLength} characters.` };
      }
    } else if (q.type === 'dropdown' || q.type === 'multiple_choice') {
      if (q.options && q.options.length > 0 && !q.options.includes(strVal)) {
        return { ok: false, error: `Invalid selection for "${q.title}".` };
      }
    } else if (q.type === 'url') {
      try {
        const parsedUrl = new URL(strVal);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          return { ok: false, error: `"${q.title}" must be an http:// or https:// URL.` };
        }
      } catch {
        return { ok: false, error: `"${q.title}" must be a valid URL starting with http:// or https://.` };
      }
    } else if (q.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(strVal)) {
        return { ok: false, error: `"${q.title}" must be a valid YYYY-MM-DD date.` };
      }
    } else if (q.type === 'number') {
      const num = Number(strVal);
      if (!Number.isFinite(num)) {
        return { ok: false, error: `"${q.title}" must be a valid number.` };
      }
      if (v.min !== undefined && v.min !== null && num < v.min) {
        return { ok: false, error: `"${q.title}" must be at least ${v.min}.` };
      }
      if (v.max !== undefined && v.max !== null && num > v.max) {
        return { ok: false, error: `"${q.title}" cannot exceed ${v.max}.` };
      }
    }

    entries.push({
      questionId: q.id,
      questionTitle: q.title,
      answerType: q.type,
      value: strVal,
    });
  }

  return { ok: true, entries };
}

// ==========================================
// 1. EVENT APPROVAL WORKFLOW
// ==========================================

eventsComplaintsRouter.patch('/events-info/:id/approve', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin, Campus Administrator, or HOD can approve or reject events.' });
    return;
  }

  const id = String(req.params.id);
  const { decision, note } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!evt) {
    res.status(404).json({ error: 'Event announcement not found.' });
    return;
  }
  if (String(evt.publisher_id) === user.id && user.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Publishers cannot approve their own pending event submission.' });
    return;
  }

  const now = new Date().toISOString();
  let prevHist: Array<Record<string, unknown>> = [];
  try {
    prevHist = JSON.parse(String(evt.approval_history || '[]'));
    if (!Array.isArray(prevHist)) prevHist = [];
  } catch {
    prevHist = [];
  }

  const cleanNote = note ? String(note).trim() : `Event ${String(decision).toLowerCase()} by ${user.fullName}.`;
  const nextHist = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: String(decision),
      note: cleanNote,
      changedAt: now,
    },
    ...prevHist,
  ];

  db.prepare(`
    UPDATE campus_events_info
    SET approval_status = ?, approved_by = ?, approved_by_name = ?, approved_at = ?,
        approval_note = ?, approval_history = ?, updated_at = ?
    WHERE id = ?
  `).run(String(decision), user.id, user.fullName, now, cleanNote, JSON.stringify(nextHist), now, id);

  createNotification(
    String(evt.publisher_id),
    `Event ${decision}: ${String(evt.title)}`,
    `Your event "${String(evt.title)}" was ${String(decision).toLowerCase()} by ${user.fullName}. ${cleanNote}`,
    'events-info',
    id
  );
  logAudit(
    user.id,
    user.fullName,
    'APPROVE_EVENT',
    'campus_events_info',
    id,
    { approvalStatus: evt.approval_status },
    { approvalStatus: decision, note: cleanNote },
    user.baseRole,
    'Events & Info',
    user.department
  );
  logActivity(user.id, user.fullName, user.baseRole, `${decision} event: ${String(evt.title)}`, 'Events & Info', id, { decision }, user.department);
  res.json({ ok: true, approvalStatus: decision });
});

// ==========================================
// 1B. DYNAMIC ONLINE REGISTRATION FORM BUILDER
// ==========================================

eventsComplaintsRouter.get('/events-info/:id/registration-form', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const eventId = String(req.params.id);
  const evt = db.prepare(`
    SELECT e.*, COALESCE(h.display_name, h.hall_name) AS hall_name
    FROM campus_events_info e
    LEFT JOIN campus_halls h ON h.id = e.hall_id
    WHERE e.id = ?
  `).get(eventId) as Record<string, unknown> | undefined;

  if (!evt || String(evt.category) !== 'Events') {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }

  const organiser = isEventOrganiser(user, evt);
  if (!organiser && (String(evt.publication_status || 'Published') !== 'Published' || String(evt.approval_status) !== 'Approved')) {
    res.status(404).json({ error: 'Event registration form is unavailable.' });
    return;
  }

  const formRow = db.prepare('SELECT * FROM event_registration_forms WHERE event_id = ?').get(eventId) as Record<string, unknown> | undefined;
  const todayDate = getNowKolkata().date;
  const availability = evaluateRegistrationAvailability(evt, formRow, todayDate);
  const eligibility = checkAudienceEligibility(user, evt);

  const myRegRow = db.prepare(`
    SELECT * FROM event_registrations
    WHERE event_id = ? AND participant_user_id = ? AND status != 'Cancelled'
    ORDER BY created_at DESC
    LIMIT 1
  `).get(eventId, user.id) as Record<string, unknown> | undefined;

  res.json({
    canManage: organiser,
    event: {
      id: String(evt.id),
      title: String(evt.title),
      eventName: evt.event_name ? String(evt.event_name) : null,
      description: String(evt.description),
      startDate: evt.start_date ? String(evt.start_date) : null,
      endDate: evt.end_date ? String(evt.end_date) : null,
      startTime: evt.start_time ? String(evt.start_time) : null,
      endTime: evt.end_time ? String(evt.end_time) : null,
      hallName: evt.hall_name ? String(evt.hall_name) : null,
      eligibility: evt.eligibility ? String(evt.eligibility) : null,
      targetAudience: evt.target_audience ? String(evt.target_audience) : null,
      approvalStatus: String(evt.approval_status || 'Approved'),
      publicationStatus: String(evt.publication_status || 'Published'),
      eventStatus: String(evt.event_status || 'Active'),
      cancelReason: evt.cancel_reason ? String(evt.cancel_reason) : null,
      registrationMode: (evt.registration_mode ? String(evt.registration_mode) : 'Both') as 'Individual' | 'Team' | 'Both',
      maxTeamSize: Number(evt.max_team_size || 4),
      registrationDeadline: evt.registration_deadline ? String(evt.registration_deadline) : null,
    },
    form: formRow
      ? {
          id: String(formRow.id),
          eventId: String(formRow.event_id),
          formTitle: String(formRow.form_title),
          formDescription: formRow.form_description ? String(formRow.form_description) : '',
          formInstructions: formRow.form_instructions ? String(formRow.form_instructions) : '',
          formStatus: String(formRow.form_status || 'Draft') as 'Draft' | 'Published' | 'Closed',
          openDate: formRow.open_date ? String(formRow.open_date) : null,
          closeDate: formRow.close_date ? String(formRow.close_date) : null,
          registrationMode: (evt.registration_mode ? String(evt.registration_mode) : 'Both') as 'Individual' | 'Team' | 'Both',
          maxTeamSize: Number(evt.max_team_size || 4),
          questions: parseStoredQuestions(formRow.questions_json),
          updatedAt: String(formRow.updated_at),
        }
      : null,
    availability,
    eligibility,
    myRegistration: myRegRow ? mapRegistrationRow(myRegRow) : null,
  });
});

eventsComplaintsRouter.put('/events-info/:id/registration-form', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const eventId = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  if (!evt || String(evt.category) !== 'Events') {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  if (!isEventOrganiser(user, evt)) {
    res.status(403).json({ error: 'Only authorised event creators, coordinators, or administrators can configure the registration form.' });
    return;
  }

  const {
    formTitle,
    formDescription = '',
    formInstructions = '',
    formStatus = 'Draft',
    openDate,
    closeDate,
    registrationMode,
    maxTeamSize,
    questions = [],
  } = req.body ?? {};

  const cleanTitle = String(formTitle || '').trim();
  if (!cleanTitle) {
    res.status(400).json({ error: 'Form title is required.' });
    return;
  }

  const cleanStatus = ['Draft', 'Published', 'Closed'].includes(String(formStatus))
    ? (String(formStatus) as 'Draft' | 'Published' | 'Closed')
    : 'Draft';

  if (cleanStatus === 'Published' && String(evt.event_status || 'Active') === 'Cancelled') {
    res.status(400).json({ error: 'Cannot publish or reopen registration for a cancelled event.' });
    return;
  }

  const cleanOpenDate = openDate ? String(openDate).trim() : null;
  const cleanCloseDate = closeDate ? String(closeDate).trim() : null;
  if (cleanOpenDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanOpenDate)) {
    res.status(400).json({ error: 'Registration opening date must be YYYY-MM-DD.' });
    return;
  }
  if (cleanCloseDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanCloseDate)) {
    res.status(400).json({ error: 'Registration closing date must be YYYY-MM-DD.' });
    return;
  }
  if (cleanOpenDate && cleanCloseDate && cleanOpenDate > cleanCloseDate) {
    res.status(400).json({ error: 'Registration closing date cannot be earlier than opening date.' });
    return;
  }

  const validated = validateAndNormalizeQuestions(questions, cleanStatus === 'Published');
  if (!validated.ok) {
    res.status(400).json({ error: validated.error });
    return;
  }

  const nextRegMode = registrationMode && ['Individual', 'Team', 'Both'].includes(String(registrationMode))
    ? String(registrationMode)
    : String(evt.registration_mode || 'Both');
  const nextMaxTeamSize = maxTeamSize !== undefined
    ? Math.min(20, Math.max(2, Number(maxTeamSize) || 4))
    : Number(evt.max_team_size || 4);

  const now = new Date().toISOString();
  const existingForm = db.prepare('SELECT id FROM event_registration_forms WHERE event_id = ?').get(eventId) as { id: string } | undefined;
  const formId = existingForm ? existingForm.id : `EFORM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  db.exec('BEGIN');
  try {
    if (existingForm) {
      db.prepare(`
        UPDATE event_registration_forms
        SET form_title = ?, form_description = ?, form_instructions = ?, form_status = ?,
            open_date = ?, close_date = ?, questions_json = ?, updated_at = ?
        WHERE event_id = ?
      `).run(
        cleanTitle,
        String(formDescription || '').trim(),
        String(formInstructions || '').trim(),
        cleanStatus,
        cleanOpenDate,
        cleanCloseDate,
        JSON.stringify(validated.questions),
        now,
        eventId
      );
    } else {
      db.prepare(`
        INSERT INTO event_registration_forms (
          id, event_id, form_title, form_description, form_instructions, form_status,
          open_date, close_date, questions_json, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        formId,
        eventId,
        cleanTitle,
        String(formDescription || '').trim(),
        String(formInstructions || '').trim(),
        cleanStatus,
        cleanOpenDate,
        cleanCloseDate,
        JSON.stringify(validated.questions),
        user.id,
        now,
        now
      );
    }

    db.prepare(`
      UPDATE campus_events_info
      SET registration_mode = ?, max_team_size = ?,
          registration_deadline = COALESCE(?, registration_deadline),
          updated_at = ?
      WHERE id = ?
    `).run(nextRegMode, nextMaxTeamSize, cleanCloseDate, now, eventId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(
    user.id,
    user.fullName,
    cleanStatus === 'Published' ? 'PUBLISH_EVENT_REG_FORM' : cleanStatus === 'Closed' ? 'CLOSE_EVENT_REG_FORM' : 'SAVE_EVENT_REG_FORM',
    'event_registration_forms',
    formId,
    null,
    { eventId, formStatus: cleanStatus, questionCount: validated.questions.length },
    user.baseRole,
    'Events & Info',
    user.department
  );
  logActivity(
    user.id,
    user.fullName,
    user.baseRole,
    `${cleanStatus === 'Published' ? 'Published' : cleanStatus === 'Closed' ? 'Closed' : 'Saved Draft'} registration form for ${String(evt.title)}`,
    'Events & Info',
    eventId,
    { formStatus: cleanStatus, questionCount: validated.questions.length },
    user.department
  );

  res.json({
    ok: true,
    form: {
      id: formId,
      eventId,
      formTitle: cleanTitle,
      formDescription: String(formDescription || '').trim(),
      formInstructions: String(formInstructions || '').trim(),
      formStatus: cleanStatus,
      openDate: cleanOpenDate,
      closeDate: cleanCloseDate,
      registrationMode: nextRegMode as 'Individual' | 'Team' | 'Both',
      maxTeamSize: nextMaxTeamSize,
      questions: validated.questions,
      updatedAt: now,
    },
  });
});

// ==========================================
// 2. EVENT REGISTRATIONS, TEAMS & ROSTER HELPERS
// ==========================================

eventsComplaintsRouter.get('/events-info/:id/registrations', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }

  const id = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!evt) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }

  const organiser = isEventOrganiser(user, evt);
  const rows = organiser
    ? (db.prepare('SELECT * FROM event_registrations WHERE event_id = ? ORDER BY created_at DESC').all(id) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM event_registrations WHERE event_id = ? AND participant_user_id = ? ORDER BY created_at DESC').all(id, user.id) as Array<Record<string, unknown>>);

  const formRow = db.prepare('SELECT id, form_title, form_status, questions_json FROM event_registration_forms WHERE event_id = ?').get(id) as Record<string, unknown> | undefined;

  const rosterOptions = organiser
    ? getApprovedRosterWithDesignations().map((s) => ({
        rosterId: s.id,
        userId: s.linkedUserId,
        fullName: s.fullName,
        rollNumber: s.rollNumber,
        department: s.department,
        classSection: s.classSection,
      }))
    : [];

  res.json({
    canManage: organiser,
    formQuestions: formRow ? parseStoredQuestions(formRow.questions_json) : [],
    formStatus: formRow ? String(formRow.form_status) : null,
    registrations: rows.map(mapRegistrationRow),
    rosterOptions,
  });
});

eventsComplaintsRouter.post('/events-info/:id/registrations', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to register for events.' });
    return;
  }

  const id = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!evt || String(evt.category) !== 'Events') {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  if (String(evt.event_status || 'Active') === 'Cancelled') {
    res.status(400).json({ error: 'This event has been cancelled and no longer accepts registrations.' });
    return;
  }
  if (String(evt.publication_status || 'Published') !== 'Published') {
    res.status(400).json({ error: 'Registrations cannot be submitted while the event announcement is unpublished.' });
    return;
  }
  if (String(evt.approval_status) !== 'Approved') {
    res.status(400).json({ error: 'Online registration is open only for Approved events.' });
    return;
  }

  const organiser = isEventOrganiser(user, evt);
  const {
    registrationType = 'Individual',
    teamName,
    teamMembers = [],
    responses: rawResponses,
    addedByOrganiser = false,
    participantUserId,
    participantName,
    participantCode,
    department,
    classSection,
  } = req.body ?? {};

  const isOrganiserAdd = Boolean(addedByOrganiser);
  if (isOrganiserAdd && !organiser) {
    res.status(403).json({ error: 'Only authorised organisers can manually add participants or teams.' });
    return;
  }

  const formRow = db.prepare('SELECT * FROM event_registration_forms WHERE event_id = ?').get(id) as Record<string, unknown> | undefined;
  const todayDate = getNowKolkata().date;

  let validatedResponses: RegistrationAnswerEntry[] = [];
  if (!isOrganiserAdd) {
    const eligibility = checkAudienceEligibility(user, evt);
    if (!eligibility.eligible) {
      res.status(403).json({ error: eligibility.reason || 'Your account role is not eligible for this event.' });
      return;
    }

    const availability = evaluateRegistrationAvailability(evt, formRow, todayDate);
    if (!availability.canSubmit) {
      res.status(400).json({ error: availability.reason || 'Registration is currently unavailable.' });
      return;
    }

    const questions = formRow ? parseStoredQuestions(formRow.questions_json) : [];
    const respCheck = validateDynamicResponses(questions, rawResponses);
    if (!respCheck.ok) {
      res.status(400).json({ error: respCheck.error });
      return;
    }
    validatedResponses = respCheck.entries;
  }

  const regMode = String(evt.registration_mode || 'Both');
  const cleanType = registrationType === 'Team' ? 'Team' : 'Individual';
  if (regMode !== 'Both' && regMode !== cleanType) {
    res.status(400).json({ error: `This event only accepts ${regMode} registrations.` });
    return;
  }

  const maxTeamSize = Math.max(2, Number(evt.max_team_size || 4));
  const cleanTeamName = cleanType === 'Team' ? String(teamName || '').trim() : null;
  if (cleanType === 'Team' && !cleanTeamName) {
    res.status(400).json({ error: 'Team Name is required for Team registration.' });
    return;
  }

  const sanitizedMembers: Array<{ name: string; rollNumber?: string; department?: string }> = [];
  if (cleanType === 'Team' && Array.isArray(teamMembers)) {
    for (const m of teamMembers) {
      if (m && typeof m === 'object' && String((m as Record<string, unknown>).name || '').trim()) {
        sanitizedMembers.push({
          name: String((m as Record<string, unknown>).name).trim(),
          rollNumber: (m as Record<string, unknown>).rollNumber ? String((m as Record<string, unknown>).rollNumber).trim() : undefined,
          department: (m as Record<string, unknown>).department ? String((m as Record<string, unknown>).department).trim() : undefined,
        });
      }
    }
    if (1 + sanitizedMembers.length > maxTeamSize) {
      res.status(400).json({ error: `Team size cannot exceed ${maxTeamSize} participants (including Team Lead).` });
      return;
    }
  }

  let targetUserId: string | null = user.id;
  let targetName = user.fullName;
  let targetCode: string | null = user.rollNumber ?? user.institutionalId ?? user.loginId;
  let targetDept: string | null = user.programme ?? user.department ?? null;
  let targetSection: string | null = user.classSection ?? null;

  if (isOrganiserAdd) {
    targetUserId = participantUserId ? String(participantUserId).trim() : null;
    if (targetUserId) {
      const targetRow = db.prepare('SELECT id, full_name, institutional_id, department, programme, class_section FROM users WHERE id = ? AND is_active = 1').get(targetUserId) as Record<string, unknown> | undefined;
      if (!targetRow) {
        res.status(404).json({ error: 'Selected user account was not found or is inactive.' });
        return;
      }
      targetName = String(targetRow.full_name);
      targetCode = participantCode ? String(participantCode).trim() : (targetRow.institutional_id ? String(targetRow.institutional_id) : null);
      targetDept = department ? String(department).trim() : (targetRow.programme ? String(targetRow.programme) : targetRow.department ? String(targetRow.department) : null);
      targetSection = classSection ? String(classSection).trim() : (targetRow.class_section ? String(targetRow.class_section) : null);
    } else {
      targetName = String(participantName || '').trim();
      if (!targetName) {
        res.status(400).json({ error: 'Participant name is required.' });
        return;
      }
      targetCode = participantCode ? String(participantCode).trim() : null;
      targetDept = department ? String(department).trim() : null;
      targetSection = classSection ? String(classSection).trim() : null;
    }
  }

  if (targetUserId) {
    const dup = db.prepare(`
      SELECT id, status FROM event_registrations
      WHERE event_id = ? AND participant_user_id = ? AND status != 'Cancelled'
      LIMIT 1
    `).get(id, targetUserId) as { id: string; status: string } | undefined;
    if (dup) {
      res.status(409).json({ error: `${targetName} already has an active registration (${dup.status}) for this event.` });
      return;
    }
  }

  const regId = `EREG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const qrToken = generateEventQrToken(regId);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO event_registrations (
      id, event_id, form_id, registration_type, team_name, participant_user_id, participant_name, participant_code,
      department, class_section, team_members_json, responses_json, qr_token, status, added_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registered', ?, ?, ?)
  `).run(
    regId,
    id,
    formRow ? String(formRow.id) : null,
    cleanType,
    cleanTeamName,
    targetUserId,
    targetName,
    targetCode,
    targetDept,
    targetSection,
    JSON.stringify(sanitizedMembers),
    JSON.stringify(validatedResponses),
    qrToken,
    user.id,
    now,
    now
  );

  if (targetUserId) {
    createNotification(
      targetUserId,
      `Event Registration Confirmed`,
      `Registered for "${String(evt.title)}" (${cleanType}${cleanTeamName ? ` · Team: ${cleanTeamName}` : ''}). Your Event Attendance QR is available in Events & Info.`,
      'events-info',
      id
    );
  }
  logAudit(user.id, user.fullName, 'EVENT_REGISTER', 'event_registrations', regId, null, {
    eventId: id,
    formId: formRow ? String(formRow.id) : null,
    registrationType: cleanType,
    teamName: cleanTeamName,
    participantName: targetName,
    answerCount: validatedResponses.length,
  }, user.baseRole, 'Events & Info', user.department);
  logActivity(user.id, user.fullName, user.baseRole, `Registered ${targetName} for event ${String(evt.title)}`, 'Events & Info', regId, { eventId: id }, user.department);

  const created = db.prepare('SELECT * FROM event_registrations WHERE id = ?').get(regId) as Record<string, unknown>;
  res.status(201).json({ registration: mapRegistrationRow(created) });
});

eventsComplaintsRouter.patch('/events-info/:id/registrations/:regId', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const eventId = String(req.params.id);
  const regId = String(req.params.regId);

  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  const reg = db.prepare('SELECT * FROM event_registrations WHERE id = ? AND event_id = ?').get(regId, eventId) as Record<string, unknown> | undefined;
  if (!evt || !reg) {
    res.status(404).json({ error: 'Event registration not found.' });
    return;
  }

  const organiser = isEventOrganiser(user, evt);
  const isOwn = reg.participant_user_id === user.id;
  if (!organiser && !isOwn) {
    res.status(403).json({ error: 'Not authorised to modify this registration.' });
    return;
  }

  const { teamName, teamMembers, status } = req.body ?? {};
  const now = new Date().toISOString();

  if (String(evt.event_status || 'Active') === 'Cancelled' && status === 'Checked In') {
    res.status(400).json({ error: 'Attendance check-in is disabled because this event has been cancelled.' });
    return;
  }

  if (!organiser) {
    if (status !== 'Cancelled') {
      res.status(403).json({ error: 'Participants can only cancel their own registration.' });
      return;
    }
    if (String(reg.status) === 'Checked In') {
      res.status(400).json({ error: 'Cannot cancel a registration after verified attendance check-in.' });
      return;
    }
    db.prepare(`UPDATE event_registrations SET status = 'Cancelled', updated_at = ? WHERE id = ?`).run(now, regId);
    logAudit(user.id, user.fullName, 'CANCEL_EVENT_REGISTRATION', 'event_registrations', regId, { status: reg.status }, { status: 'Cancelled' }, user.baseRole, 'Events & Info', user.department);
    res.json({ ok: true });
    return;
  }

  const nextStatus = status && ['Registered', 'Checked In', 'Cancelled'].includes(status) ? String(status) : String(reg.status);
  const nextTeamName = teamName !== undefined ? (teamName ? String(teamName).trim() : null) : (reg.team_name ? String(reg.team_name) : null);
  const nextMembersJson =
    teamMembers !== undefined && Array.isArray(teamMembers)
      ? JSON.stringify(
          teamMembers
            .filter((m) => m && typeof m === 'object' && String((m as Record<string, unknown>).name || '').trim())
            .map((m) => ({
              name: String((m as Record<string, unknown>).name).trim(),
              rollNumber: (m as Record<string, unknown>).rollNumber ? String((m as Record<string, unknown>).rollNumber).trim() : undefined,
              department: (m as Record<string, unknown>).department ? String((m as Record<string, unknown>).department).trim() : undefined,
            }))
        )
      : String(reg.team_members_json || '[]');

  const becameCheckedIn = nextStatus === 'Checked In' && String(reg.status) !== 'Checked In';
  db.prepare(`
    UPDATE event_registrations
    SET team_name = ?, team_members_json = ?, status = ?,
        attended_at = ?, attendance_recorded_by = ?, attendance_recorded_by_name = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextTeamName,
    nextMembersJson,
    nextStatus,
    becameCheckedIn ? now : (reg.attended_at ? String(reg.attended_at) : null),
    becameCheckedIn ? user.id : (reg.attendance_recorded_by ? String(reg.attendance_recorded_by) : null),
    becameCheckedIn ? user.fullName : (reg.attendance_recorded_by_name ? String(reg.attendance_recorded_by_name) : null),
    now,
    regId
  );

  logAudit(user.id, user.fullName, 'UPDATE_EVENT_REGISTRATION', 'event_registrations', regId, { status: reg.status }, { status: nextStatus, teamName: nextTeamName }, user.baseRole, 'Events & Info', user.department);
  const updated = db.prepare('SELECT * FROM event_registrations WHERE id = ?').get(regId) as Record<string, unknown>;
  res.json({ ok: true, registration: mapRegistrationRow(updated) });
});

// ==========================================
// 3. EVENT QR ATTENDANCE SCANNING
// ==========================================

eventsComplaintsRouter.post('/events-info/:id/attendance/scan', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const eventId = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  if (!evt || String(evt.category) !== 'Events') {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  if (!isEventOrganiser(user, evt)) {
    res.status(403).json({ error: 'Only authorised event organisers or coordinators can record QR attendance.' });
    return;
  }
  if (String(evt.event_status || 'Active') === 'Cancelled') {
    res.status(400).json({ error: 'Attendance cannot be recorded because this event has been cancelled.' });
    return;
  }
  if (String(evt.approval_status) !== 'Approved') {
    res.status(400).json({ error: 'Attendance cannot be recorded for unapproved events.' });
    return;
  }

  const cleanToken = typeof req.body?.qrToken === 'string' ? req.body.qrToken.trim() : '';
  if (!cleanToken) {
    res.status(400).json({ error: 'A valid Event Attendance QR token is required.' });
    return;
  }

  const reg = db.prepare('SELECT * FROM event_registrations WHERE qr_token = ?').get(cleanToken) as Record<string, unknown> | undefined;
  if (!reg) {
    res.status(404).json({ error: 'Invalid Event QR code: no matching registration found.' });
    return;
  }
  if (String(reg.event_id) !== eventId) {
    res.status(400).json({ error: 'This QR code belongs to a different event and cannot be checked in here.' });
    return;
  }
  if (String(reg.status) === 'Cancelled') {
    res.status(400).json({ error: 'Registration was cancelled and cannot be checked in.' });
    return;
  }
  if (String(reg.status) === 'Checked In') {
    res.status(409).json({
      error: `Attendance already verified for ${String(reg.participant_name)} at ${String(reg.attended_at || '')}. Duplicate scan prevented.`,
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE event_registrations
    SET status = 'Checked In', attended_at = ?, attendance_recorded_by = ?, attendance_recorded_by_name = ?, updated_at = ?
    WHERE id = ?
  `).run(now, user.id, user.fullName, now, String(reg.id));

  if (reg.participant_user_id) {
    createNotification(
      String(reg.participant_user_id),
      `Event Attendance Verified`,
      `Your attendance for "${String(evt.title)}" was verified by ${user.fullName}. Your participation certificate is now unlocked.`,
      'events-info',
      eventId
    );
  }
  logAudit(
    user.id,
    user.fullName,
    'SCAN_EVENT_ATTENDANCE_QR',
    'event_registrations',
    String(reg.id),
    { status: reg.status },
    { status: 'Checked In', eventId, attendedAt: now },
    user.baseRole,
    'Events & Info',
    user.department
  );
  logActivity(user.id, user.fullName, user.baseRole, `QR Checked In: ${String(reg.participant_name)}`, 'Events & Info', String(reg.id), { eventId }, user.department);

  const updated = db.prepare('SELECT * FROM event_registrations WHERE id = ?').get(String(reg.id)) as Record<string, unknown>;
  res.json({ ok: true, registration: mapRegistrationRow(updated) });
});

// ==========================================
// 4. POST-EVENT FEEDBACK
// ==========================================

eventsComplaintsRouter.get('/events-info/:id/feedback', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Events & Info.' });
    return;
  }
  const eventId = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  if (!evt) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }

  const organiser = isEventOrganiser(user, evt);
  const allRows = db.prepare('SELECT * FROM event_feedback WHERE event_id = ? ORDER BY created_at DESC').all(eventId) as Array<Record<string, unknown>>;
  const avgRating =
    allRows.length > 0
      ? Math.round((allRows.reduce((acc, r) => acc + Number(r.rating), 0) / allRows.length) * 10) / 10
      : null;

  const visibleRows = organiser ? allRows : allRows.filter((r) => String(r.participant_user_id) === user.id);

  res.json({
    canManage: organiser,
    totalFeedback: allRows.length,
    averageRating: avgRating,
    feedback: visibleRows.map((r) => ({
      id: String(r.id),
      eventId: String(r.event_id),
      participantUserId: String(r.participant_user_id),
      participantName: String(r.participant_name),
      rating: Number(r.rating),
      comments: String(r.comments),
      createdAt: String(r.created_at),
    })),
  });
});

eventsComplaintsRouter.post('/events-info/:id/feedback', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to submit event feedback.' });
    return;
  }
  const eventId = String(req.params.id);
  const evt = db.prepare('SELECT * FROM campus_events_info WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  if (!evt || String(evt.category) !== 'Events' || String(evt.approval_status) !== 'Approved') {
    res.status(404).json({ error: 'Approved event not found.' });
    return;
  }

  const activeReg = db.prepare(`
    SELECT id, status FROM event_registrations
    WHERE event_id = ? AND participant_user_id = ? AND status != 'Cancelled'
    LIMIT 1
  `).get(eventId, user.id) as { id: string; status: string } | undefined;
  if (!activeReg) {
    res.status(403).json({ error: 'Only registered participants of this event can submit post-event feedback.' });
    return;
  }

  const existingFb = db.prepare('SELECT id FROM event_feedback WHERE event_id = ? AND participant_user_id = ?').get(eventId, user.id);
  if (existingFb) {
    res.status(409).json({ error: 'You have already submitted feedback for this event.' });
    return;
  }

  const rating = Number(req.body?.rating);
  const comments = String(req.body?.comments || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !comments) {
    res.status(400).json({ error: 'A rating between 1 and 5 and feedback comments are required.' });
    return;
  }

  const fbId = `EFB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO event_feedback (id, event_id, participant_user_id, participant_name, rating, comments, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(fbId, eventId, user.id, user.fullName, rating, comments, now);

  logAudit(user.id, user.fullName, 'SUBMIT_EVENT_FEEDBACK', 'event_feedback', fbId, null, { eventId, rating }, user.baseRole, 'Events & Info', user.department);
  res.status(201).json({ id: fbId });
});

// ==========================================
// 5. VERIFIED-ATTENDANCE CERTIFICATES
// ==========================================

function resolveCertificateData(eventId: string, regId: string, user: NonNullable<AuthedRequest['authUser']>, issueIfMissing: boolean) {
  const evt = db.prepare(`
    SELECT e.*, COALESCE(h.display_name, h.hall_name) AS hall_name
    FROM campus_events_info e
    LEFT JOIN campus_halls h ON h.id = e.hall_id
    WHERE e.id = ?
  `).get(eventId) as Record<string, unknown> | undefined;
  const reg = db.prepare('SELECT * FROM event_registrations WHERE id = ? AND event_id = ?').get(regId, eventId) as Record<string, unknown> | undefined;

  if (!evt || !reg) {
    return { status: 404, error: 'Event registration record not found.' };
  }
  const organiser = isEventOrganiser(user, evt);
  const isOwn = reg.participant_user_id === user.id;
  if (!organiser && !isOwn) {
    return { status: 403, error: 'Not authorised to access this event certificate.' };
  }
  if (String(evt.approval_status) !== 'Approved') {
    return { status: 400, error: 'Certificates cannot be generated for unapproved events.' };
  }
  if (String(reg.status) !== 'Checked In' || !reg.attended_at) {
    return { status: 403, error: 'Certificates can only be issued after verified QR/organiser attendance check-in.' };
  }

  let certCode = reg.certificate_code ? String(reg.certificate_code) : null;
  let issuedAt = reg.certificate_issued_at ? String(reg.certificate_issued_at) : null;

  if (!certCode && issueIfMissing) {
    const year = new Date().getFullYear();
    certCode = `CERT-${year}-${regId.replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase()}`;
    issuedAt = new Date().toISOString();
    db.prepare(`UPDATE event_registrations SET certificate_code = ?, certificate_issued_at = ?, updated_at = ? WHERE id = ?`)
      .run(certCode, issuedAt, issuedAt, regId);
    if (reg.participant_user_id) {
      createNotification(
        String(reg.participant_user_id),
        `Event Certificate Ready`,
        `Certificate ${certCode} issued for "${String(evt.title)}". Download or print it from Events & Info.`,
        'events-info',
        eventId
      );
    }
    logAudit(user.id, user.fullName, 'ISSUE_EVENT_CERTIFICATE', 'event_registrations', regId, null, { certCode, eventId }, user.baseRole, 'Events & Info', user.department);
  }

  if (!certCode) {
    return { status: 404, error: 'Certificate has not been issued yet.' };
  }

  return {
    status: 200,
    certificate: {
      certificateCode: certCode,
      issuedAt: issuedAt!,
      institutionName: 'SDNB Vaishnav College for Women',
      institutionLocation: 'Chromepet, Chennai',
      participantName: String(reg.participant_name),
      participantCode: reg.participant_code ? String(reg.participant_code) : null,
      department: reg.department ? String(reg.department) : null,
      registrationType: String(reg.registration_type),
      teamName: reg.team_name ? String(reg.team_name) : null,
      eventTitle: String(evt.title),
      eventName: evt.event_name ? String(evt.event_name) : String(evt.title),
      startDate: evt.start_date ? String(evt.start_date) : null,
      endDate: evt.end_date ? String(evt.end_date) : null,
      hallName: evt.hall_name ? String(evt.hall_name) : null,
      attendedAt: String(reg.attended_at),
      verifiedByName: reg.attendance_recorded_by_name ? String(reg.attendance_recorded_by_name) : String(evt.publisher_name),
    },
  };
}

eventsComplaintsRouter.post('/events-info/:id/certificates/:regId/issue', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = resolveCertificateData(String(req.params.id), String(req.params.regId), req.authUser!, true);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ certificate: result.certificate });
});

eventsComplaintsRouter.get('/events-info/:id/certificates/:regId', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = resolveCertificateData(String(req.params.id), String(req.params.regId), req.authUser!, true);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ certificate: result.certificate });
});

// ==========================================
// 6. COMPLAINT ASSIGNMENT, PRIORITY, RESOLUTION & REPORTS
// ==========================================

const COMPLAINT_HANDLER_ROLES = ['Super Admin', 'Campus Administrator', 'HOD', 'Maintenance Staff', 'Hostel Warden', 'Librarian'];
const VALID_PRIORITIES: ComplaintPriority[] = ['Low', 'Medium', 'High', 'Urgent'];

function isComplaintHandler(user: NonNullable<AuthedRequest['authUser']>, row: Record<string, unknown>): boolean {
  return COMPLAINT_HANDLER_ROLES.includes(user.baseRole) || String(row.assigned_to || '') === user.id;
}

eventsComplaintsRouter.get('/complaints/reports', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!COMPLAINT_HANDLER_ROLES.includes(user.baseRole)) {
    res.status(403).json({ error: 'Only authorised complaint handlers and administrators can view Complaint Reports.' });
    return;
  }

  const startDate = typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate) ? req.query.startDate : '';
  const endDate = typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate) ? req.query.endDate : '';

  const rows = db.prepare(`
    SELECT category, status, priority, assigned_department, created_at, resolved_at
    FROM complaints_feedback
    ORDER BY created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const createdDay = String(r.created_at || '').slice(0, 10);
    if (startDate && createdDay < startDate) return false;
    if (endDate && createdDay > endDate) return false;
    return true;
  });

  const isResolvedStatus = (st: string) => st === 'Resolved' || st === 'Closed';

  let pendingCount = 0;
  let resolvedCount = 0;
  const catMap = new Map<string, { category: string; count: number; resolved: number; pending: number }>();
  const deptMap = new Map<string, { department: string; count: number; resolved: number; pending: number }>();
  const prioMap = new Map<string, number>();
  const statusMap = new Map<string, number>();
  const trendMap = new Map<string, { period: string; submitted: number; resolved: number }>();

  for (const r of filtered) {
    const st = String(r.status || 'Submitted');
    const resolved = isResolvedStatus(st);
    if (resolved) resolvedCount++; else pendingCount++;

    const cat = String(r.category || 'Uncategorized');
    const cEntry = catMap.get(cat) ?? { category: cat, count: 0, resolved: 0, pending: 0 };
    cEntry.count++;
    if (resolved) cEntry.resolved++; else cEntry.pending++;
    catMap.set(cat, cEntry);

    // Aggregate by assigned operational department (NEVER expose Anonymous submitter's academic department)
    const dept = r.assigned_department ? String(r.assigned_department) : 'Unassigned';
    const dEntry = deptMap.get(dept) ?? { department: dept, count: 0, resolved: 0, pending: 0 };
    dEntry.count++;
    if (resolved) dEntry.resolved++; else dEntry.pending++;
    deptMap.set(dept, dEntry);

    const prio = String(r.priority || 'Medium');
    prioMap.set(prio, (prioMap.get(prio) ?? 0) + 1);
    statusMap.set(st, (statusMap.get(st) ?? 0) + 1);

    const period = String(r.created_at || '').slice(0, 7) || 'Unknown';
    const tEntry = trendMap.get(period) ?? { period, submitted: 0, resolved: 0 };
    tEntry.submitted++;
    if (resolved) tEntry.resolved++;
    trendMap.set(period, tEntry);
  }

  res.json({
    total: filtered.length,
    pendingCount,
    resolvedCount,
    byCategory: Array.from(catMap.values()).sort((a, b) => b.count - a.count),
    byDepartment: Array.from(deptMap.values()).sort((a, b) => b.count - a.count),
    byPriority: VALID_PRIORITIES.map((p) => ({ priority: p, count: prioMap.get(p) ?? 0 })),
    byStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
    resolutionTrends: Array.from(trendMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
  });
});

eventsComplaintsRouter.patch('/complaints/:id/assign', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!COMPLAINT_HANDLER_ROLES.includes(user.baseRole)) {
    res.status(403).json({ error: 'Only authorised administrators or handlers can assign complaints.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM complaints_feedback WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Complaint record not found.' });
    return;
  }

  const { assignedDepartment, assignedTo, note } = req.body ?? {};
  const cleanDept = assignedDepartment ? String(assignedDepartment).trim() : null;
  let cleanUserId: string | null = assignedTo ? String(assignedTo).trim() : null;
  let cleanUserName: string | null = null;

  if (cleanUserId) {
    const assignee = db.prepare(`SELECT id, full_name, base_role FROM users WHERE id = ? AND is_active = 1`).get(cleanUserId) as { id: string; full_name: string; base_role: string } | undefined;
    if (!assignee || assignee.base_role === 'Student') {
      res.status(400).json({ error: 'Assigned handler must be an active staff or administrator account.' });
      return;
    }
    cleanUserName = String(assignee.full_name);
  }

  if (!cleanDept && !cleanUserId) {
    res.status(400).json({ error: 'Select an operational department or staff handler to assign.' });
    return;
  }

  const now = new Date().toISOString();
  const currentStatus = String(existing.status);
  const nextStatus = ['Submitted', 'Under Review', 'In Review'].includes(currentStatus) ? 'Assigned' : currentStatus;
  const prevHistory = JSON.parse(String(existing.history || '[]')) as Array<Record<string, unknown>>;
  const assignDetail = [
    cleanDept ? `Department: ${cleanDept}` : null,
    cleanUserName ? `Handler: ${cleanUserName}` : null,
    note ? String(note).trim() : null,
  ].filter(Boolean).join(' · ');

  const nextHistory = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: nextStatus,
      note: `Assigned (${assignDetail})`,
      changedAt: now,
    },
    ...prevHistory,
  ];

  db.prepare(`
    UPDATE complaints_feedback
    SET assigned_department = ?, assigned_to = ?, assigned_to_name = ?, assigned_by = ?, assigned_by_name = ?,
        assigned_at = ?, status = ?, history = ?, updated_at = ?
    WHERE id = ?
  `).run(cleanDept, cleanUserId, cleanUserName, user.id, user.fullName, now, nextStatus, JSON.stringify(nextHistory), now, id);

  if (cleanUserId && cleanUserId !== user.id) {
    createNotification(
      cleanUserId,
      `Complaint Assigned (${existing.reference_id})`,
      `A ${String(existing.privacy).toLowerCase()} ${String(existing.submission_type).toLowerCase()} in "${String(existing.category)}" was assigned to you.`,
      'complaints-feedback',
      id
    );
  }
  createNotification(
    String(existing.submitter_id),
    `Complaint Assigned (${existing.reference_id})`,
    `Your ${String(existing.submission_type).toLowerCase()} has been assigned${cleanDept ? ` to ${cleanDept}` : ''}${cleanUserName ? ` (${cleanUserName})` : ''}.`,
    'complaints-feedback',
    id
  );
  logAudit(user.id, user.fullName, 'ASSIGN_COMPLAINT', 'complaints_feedback', id, { assignedTo: existing.assigned_to, assignedDepartment: existing.assigned_department }, { assignedTo: cleanUserId, assignedDepartment: cleanDept, status: nextStatus }, user.baseRole, 'Complaints & Feedback', user.department);
  res.json({ ok: true, status: nextStatus });
});

eventsComplaintsRouter.patch('/complaints/:id/priority', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM complaints_feedback WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Complaint record not found.' });
    return;
  }
  if (!isComplaintHandler(user, existing)) {
    res.status(403).json({ error: 'Only authorised handlers can update complaint priority.' });
    return;
  }

  const priority = String(req.body?.priority || '');
  if (!VALID_PRIORITIES.includes(priority as ComplaintPriority)) {
    res.status(400).json({ error: 'Priority must be Low, Medium, High, or Urgent.' });
    return;
  }

  const now = new Date().toISOString();
  const prevHistory = JSON.parse(String(existing.history || '[]')) as Array<Record<string, unknown>>;
  const note = req.body?.note ? String(req.body.note).trim() : `Priority updated from ${existing.priority || 'Medium'} to ${priority}.`;
  const nextHistory = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: String(existing.status),
      note,
      changedAt: now,
    },
    ...prevHistory,
  ];

  db.prepare(`UPDATE complaints_feedback SET priority = ?, history = ?, updated_at = ? WHERE id = ?`)
    .run(priority, JSON.stringify(nextHistory), now, id);
  logAudit(user.id, user.fullName, 'UPDATE_COMPLAINT_PRIORITY', 'complaints_feedback', id, { priority: existing.priority }, { priority }, user.baseRole, 'Complaints & Feedback', user.department);
  res.json({ ok: true });
});

eventsComplaintsRouter.post('/complaints/:id/resolution', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM complaints_feedback WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Complaint record not found.' });
    return;
  }
  if (!isComplaintHandler(user, existing)) {
    res.status(403).json({ error: 'Only authorised handlers or assigned staff can record resolution updates.' });
    return;
  }

  const { actionTaken, description, resolutionDate, targetStatus } = req.body ?? {};
  const cleanAction = String(actionTaken || '').trim();
  const cleanDesc = String(description || '').trim();
  const cleanDate = typeof resolutionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(resolutionDate.trim())
    ? resolutionDate.trim()
    : getNowKolkata().date;

  if (!cleanAction || !cleanDesc) {
    res.status(400).json({ error: 'Action taken and resolution description are required.' });
    return;
  }

  const nextStatus = targetStatus && ['In Progress', 'Resolved', 'Closed'].includes(targetStatus)
    ? String(targetStatus)
    : String(existing.status);
  const now = new Date().toISOString();

  let prevResolutions: Array<Record<string, unknown>> = [];
  try {
    prevResolutions = JSON.parse(String(existing.resolution_updates || '[]'));
    if (!Array.isArray(prevResolutions)) prevResolutions = [];
  } catch {
    prevResolutions = [];
  }

  const nextResolutions = [
    {
      actionTaken: cleanAction,
      description: cleanDesc,
      resolutionDate: cleanDate,
      actorName: user.fullName,
      actorRole: user.baseRole,
      recordedAt: now,
    },
    ...prevResolutions,
  ];

  const prevHistory = JSON.parse(String(existing.history || '[]')) as Array<Record<string, unknown>>;
  const nextHistory = [
    {
      actorName: user.fullName,
      actorRole: user.baseRole,
      status: nextStatus,
      note: `Resolution update (${cleanDate}): ${cleanAction} — ${cleanDesc}`,
      changedAt: now,
    },
    ...prevHistory,
  ];

  const resolvedAt = nextStatus === 'Resolved' || nextStatus === 'Closed' ? now : (existing.resolved_at ? String(existing.resolved_at) : null);
  const resolvedBy = nextStatus === 'Resolved' || nextStatus === 'Closed' ? user.id : (existing.resolved_by ? String(existing.resolved_by) : null);
  const resolvedByName = nextStatus === 'Resolved' || nextStatus === 'Closed' ? user.fullName : (existing.resolved_by_name ? String(existing.resolved_by_name) : null);

  db.prepare(`
    UPDATE complaints_feedback
    SET status = ?, resolution_summary = ?, resolved_at = ?, resolved_by = ?, resolved_by_name = ?,
        resolution_updates = ?, history = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, `${cleanAction}: ${cleanDesc}`, resolvedAt, resolvedBy, resolvedByName, JSON.stringify(nextResolutions), JSON.stringify(nextHistory), now, id);

  createNotification(
    String(existing.submitter_id),
    `Resolution Update (${existing.reference_id})`,
    `${cleanAction} — Status: ${nextStatus}.`,
    'complaints-feedback',
    id
  );
  logAudit(user.id, user.fullName, 'RECORD_COMPLAINT_RESOLUTION', 'complaints_feedback', id, { status: existing.status }, { status: nextStatus, actionTaken: cleanAction }, user.baseRole, 'Complaints & Feedback', user.department);
  res.json({ ok: true, status: nextStatus });
});
