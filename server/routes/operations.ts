import express, { type Response } from 'express';
import {
  createNotification,
  db,
  ensureStudentIdQrToken,
  generateGatePassQrToken,
  getApprovedRosterWithDesignations,
  logActivity,
  logAudit,
} from '../db.ts';
import {
  canAccessModule,
  canRecordGateTimes,
  canRecordLatecomer,
  hasDesignation,
  hasPermission,
  type AuthedRequest,
} from '../auth.ts';
import { requireAuth } from './core.ts';
import { CAMPUS_BLOCKS, inferProgrammeCategory, programmeMatches } from '../../src/shared/types.ts';
import { isProgrammeInCategory, isValidAcademicCategory, resolveCategoryAndProgramme, validateStaffDepartmentAccess } from '../../src/shared/academicConfig.ts';
import { addDaysToDateStr, getNowKolkata, isValidDateStr, normalizeTimeStr, validateActualDateTime, validateNotInPast, validateStartEndSchedule } from '../../src/shared/dateTimeValidation.ts';

export const operationsRouter = express.Router();

// ==========================================
// 1. LATECOMER MANAGEMENT
// ==========================================

operationsRouter.get('/latecomers', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'latecomer')) {
    res.status(403).json({ error: 'Not authorised to access Latecomer Management.' });
    return;
  }

  // Super Admin & Campus Administrator receive strictly department/programme-level aggregate statistics (zero student names/records)
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    const academicCategory = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : 'ALL';
    const department = typeof req.query.department === 'string' && req.query.department.trim() ? req.query.department.trim() : 'ALL';
    const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : 'ALL';
    const period = typeof req.query.period === 'string' && ['daily', 'weekly', 'monthly', 'all'].includes(req.query.period)
      ? req.query.period
      : 'all';
    const anchorDate = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getNowKolkata().date;

    const anchorMs = new Date(`${anchorDate}T23:59:59Z`).getTime();
    const weekStartMs = anchorMs - 7 * 86400000;
    const monthPrefix = anchorDate.slice(0, 7);

    const rows = db.prepare(`
      SELECT l.record_date, l.shift, l.department, l.id_confiscated, l.punishment_completed, l.id_returned, l.overall_status,
             COALESCE(r.academic_year, 'Unassigned') as academic_year
      FROM latecomer_records l
      LEFT JOIN approved_student_roster r ON r.id = l.roster_id
      ORDER BY l.record_date DESC
    `).all() as Array<Record<string, unknown>>;

    const filtered = rows.filter((r) => {
      const rDept = String(r.department || 'Unassigned');
      const rYear = String(r.academic_year || 'Unassigned');
      const rDate = String(r.record_date || '');
      if (academicCategory !== 'ALL' && isValidAcademicCategory(academicCategory)) {
        const rCat = inferProgrammeCategory(rDept);
        if (rCat !== academicCategory && !isProgrammeInCategory(academicCategory, rDept)) return false;
      }
      if (department !== 'ALL' && !programmeMatches(rDept, department)) return false;
      if (academicYear !== 'ALL' && rYear !== academicYear) return false;
      if (period === 'daily' && rDate !== anchorDate) return false;
      if (period === 'weekly') {
        const dMs = new Date(`${rDate}T12:00:00Z`).getTime();
        if (Number.isNaN(dMs) || dMs < weekStartMs || dMs > anchorMs) return false;
      }
      if (period === 'monthly' && !rDate.startsWith(monthPrefix)) return false;
      return true;
    });

    const deptMap = new Map<string, { department: string; totalIncidents: number; activeCount: number; completedCount: number; firstShiftCount: number; secondShiftCount: number }>();
    const yearMap = new Map<string, { academicYear: string; totalIncidents: number; activeCount: number; completedCount: number }>();
    const trendMap = new Map<string, { periodLabel: string; totalIncidents: number; activeCount: number; completedCount: number }>();

    let activeCount = 0;
    let completedCount = 0;
    let idConfiscatedCount = 0;
    let idReturnedCount = 0;
    let punishmentCompletedCount = 0;

    for (const r of filtered) {
      const isCompleted = String(r.overall_status) === 'Completed';
      if (isCompleted) completedCount++; else activeCount++;
      if (Number(r.id_confiscated) === 1) idConfiscatedCount++;
      if (Number(r.id_returned) === 1) idReturnedCount++;
      if (Number(r.punishment_completed) === 1) punishmentCompletedCount++;

      const dept = String(r.department || 'Unassigned');
      const dCurr = deptMap.get(dept) ?? { department: dept, totalIncidents: 0, activeCount: 0, completedCount: 0, firstShiftCount: 0, secondShiftCount: 0 };
      dCurr.totalIncidents++;
      if (isCompleted) dCurr.completedCount++; else dCurr.activeCount++;
      if (String(r.shift) === 'First Shift') dCurr.firstShiftCount++; else dCurr.secondShiftCount++;
      deptMap.set(dept, dCurr);

      const yr = String(r.academic_year || 'Unassigned');
      const yCurr = yearMap.get(yr) ?? { academicYear: yr, totalIncidents: 0, activeCount: 0, completedCount: 0 };
      yCurr.totalIncidents++;
      if (isCompleted) yCurr.completedCount++; else yCurr.activeCount++;
      yearMap.set(yr, yCurr);

      const rDate = String(r.record_date || '');
      const bucket = period === 'monthly' ? rDate.slice(0, 7) : rDate;
      const tCurr = trendMap.get(bucket) ?? { periodLabel: bucket, totalIncidents: 0, activeCount: 0, completedCount: 0 };
      tCurr.totalIncidents++;
      if (isCompleted) tCurr.completedCount++; else tCurr.activeCount++;
      trendMap.set(bucket, tCurr);
    }

    res.json({
      isAdminAggregate: true,
      canRecord: false,
      myRecords: [],
      recordedByMe: [],
      records: [],
      aggregateReport: {
        filtersApplied: { department, academicYear, period, date: anchorDate },
        totals: {
          totalIncidents: filtered.length,
          activeCount,
          completedCount,
          idConfiscatedCount,
          idReturnedCount,
          punishmentCompletedCount,
        },
        departmentBreakdown: Array.from(deptMap.values()).sort((a, b) => b.totalIncidents - a.totalIncidents),
        academicYearBreakdown: Array.from(yearMap.values()),
        periodTrends: Array.from(trendMap.values()).sort((a, b) => b.periodLabel.localeCompare(a.periodLabel)).slice(0, 14),
      },
    });
    return;
  }

  const isRecorder = canRecordLatecomer(user);
  const allRows = db.prepare('SELECT * FROM latecomer_records ORDER BY record_date DESC, created_at DESC').all() as Array<Record<string, unknown>>;

  const mapRow = (r: Record<string, unknown>) => ({
    id: String(r.id),
    rosterId: r.roster_id ? String(r.roster_id) : null,
    studentUserId: r.student_user_id ? String(r.student_user_id) : null,
    studentName: String(r.student_name),
    rollNumber: String(r.roll_number),
    recordDate: String(r.record_date),
    entryTime: String(r.entry_time),
    shift: String(r.shift),
    department: String(r.department),
    classSection: String(r.class_section),
    reason: r.reason ? String(r.reason) : null,
    recorderId: String(r.recorder_id),
    recorderName: String(r.recorder_name),
    recorderRoleLabel: String(r.recorder_role_label),
    idConfiscated: Boolean(r.id_confiscated),
    punishmentType: r.punishment_type ? String(r.punishment_type) : null,
    punishmentCompleted: Boolean(r.punishment_completed),
    completedBy: r.completed_by ? String(r.completed_by) : null,
    completedByName: r.completed_by_name ? String(r.completed_by_name) : null,
    completedAt: r.completed_at ? String(r.completed_at) : null,
    idReturned: Boolean(r.id_returned),
    returnedBy: r.returned_by ? String(r.returned_by) : null,
    returnedByName: r.returned_by_name ? String(r.returned_by_name) : null,
    returnedAt: r.returned_at ? String(r.returned_at) : null,
    overallStatus: String(r.overall_status),
    createdAt: String(r.created_at),
  });

  const mapped = allRows.map(mapRow);

  if (user.baseRole === 'Student') {
    const myRecords = mapped.filter((r) => r.studentUserId === user.id);
    const recordedByMe = isRecorder ? mapped.filter((r) => r.recorderId === user.id) : [];
    res.json({ isAdminAggregate: false, canRecord: isRecorder, myRecords, recordedByMe, records: [] });
    return;
  }

  const scoped = user.baseRole === 'HOD' && user.department
    ? mapped.filter((r) => r.department === user.department)
    : user.baseRole === 'Faculty/Staff' && user.department && !isRecorder
      ? mapped.filter((r) => r.department === user.department || r.recorderId === user.id)
      : mapped;

  res.json({
    isAdminAggregate: false,
    canRecord: isRecorder,
    myRecords: [],
    recordedByMe: mapped.filter((r) => r.recorderId === user.id),
    records: scoped,
  });
});

operationsRouter.post('/latecomers', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordLatecomer(user)) {
    res.status(403).json({ error: 'You do not have permission to record latecomer entries.' });
    return;
  }

  const { rosterId, recordDate, entryTime, shift, reason, idConfiscated, punishmentType } = req.body ?? {};
  if (!rosterId || !recordDate || !entryTime || !['First Shift', 'Second Shift'].includes(shift)) {
    res.status(400).json({ error: 'Student, date, entry time, and shift are required.' });
    return;
  }

  const cleanEntryTime = normalizeTimeStr(String(entryTime));
  const lateTimeErr = validateActualDateTime({
    date: recordDate,
    time: entryTime,
    label: 'Latecomer entry',
    maxFutureSkewMinutes: 0,
  });
  if (lateTimeErr) {
    res.status(400).json({ error: lateTimeErr });
    return;
  }

  const student = getApprovedRosterWithDesignations().find((s) => s.id === String(rosterId));
  if (!student) {
    res.status(404).json({ error: 'Approved student roster entry not found.' });
    return;
  }
  if (student.linkedUserId && student.linkedUserId === user.id) {
    res.status(403).json({ error: 'A recorder cannot log or manage their own latecomer entry.' });
    return;
  }

  const id = `LC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const activeDesigs = user.designations.filter((d) => d.isActive).map((d) => d.designation);
  const recorderRoleLabel = activeDesigs.length > 0
    ? `${user.baseRole} · ${activeDesigs.join(', ')}`
    : user.staffClassification ?? user.baseRole;

  db.prepare(`
    INSERT INTO latecomer_records (
      id, roster_id, student_user_id, student_name, roll_number, record_date, entry_time, shift,
      department, class_section, reason, recorder_id, recorder_name, recorder_role_label,
      id_confiscated, punishment_type, punishment_completed, id_returned, overall_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'Active', ?)
  `).run(
    id,
    student.id,
    student.linkedUserId,
    student.fullName,
    student.rollNumber ?? 'Not stored',
    String(recordDate).trim(),
    cleanEntryTime,
    String(shift),
    student.department ?? 'BCA',
    student.classSection ?? 'Not assigned',
    reason ? String(reason).trim() : null,
    user.id,
    user.fullName,
    recorderRoleLabel,
    idConfiscated ? 1 : 0,
    punishmentType ? String(punishmentType).trim() : null,
    now
  );

  if (student.linkedUserId) {
    createNotification(
      student.linkedUserId,
      'Latecomer Entry Recorded',
      `Entry recorded on ${String(recordDate).trim()} at ${cleanEntryTime} (${shift}).`,
      'latecomer',
      id
    );
  }
  logAudit(user.id, user.fullName, 'CREATE_LATECOMER_RECORD', 'latecomer_records', id, null, {
    studentName: student.fullName,
    recordDate,
    entryTime,
    shift,
    idConfiscated: Boolean(idConfiscated),
  });
  res.status(201).json({ id });
});

operationsRouter.patch('/latecomers/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordLatecomer(user)) {
    res.status(403).json({ error: 'You do not have permission to update latecomer records.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM latecomer_records WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Latecomer record not found.' });
    return;
  }
  if (existing.student_user_id === user.id) {
    res.status(403).json({ error: 'A recorder must not approve, clear, or modify their own latecomer entry.' });
    return;
  }
  if (existing.overall_status === 'Completed' && user.baseRole !== 'Super Admin') {
    res.status(400).json({ error: 'Completed latecomer history records are immutable.' });
    return;
  }

  const { idConfiscated, punishmentType, punishmentCompleted, idReturned } = req.body ?? {};
  const now = new Date().toISOString();

  const nextConfiscated = typeof idConfiscated === 'boolean' ? (idConfiscated ? 1 : 0) : Number(existing.id_confiscated);
  const nextPunType = punishmentType !== undefined ? (punishmentType ? String(punishmentType) : null) : (existing.punishment_type ? String(existing.punishment_type) : null);
  const nextPunDone = typeof punishmentCompleted === 'boolean' ? (punishmentCompleted ? 1 : 0) : Number(existing.punishment_completed);
  const nextIdRet = typeof idReturned === 'boolean' ? (idReturned ? 1 : 0) : Number(existing.id_returned);

  const completedBy = nextPunDone && !existing.punishment_completed ? user.id : (existing.completed_by ? String(existing.completed_by) : null);
  const completedByName = nextPunDone && !existing.punishment_completed ? user.fullName : (existing.completed_by_name ? String(existing.completed_by_name) : null);
  const completedAt = nextPunDone && !existing.punishment_completed ? now : (existing.completed_at ? String(existing.completed_at) : null);

  const returnedBy = nextIdRet && !existing.id_returned ? user.id : (existing.returned_by ? String(existing.returned_by) : null);
  const returnedByName = nextIdRet && !existing.id_returned ? user.fullName : (existing.returned_by_name ? String(existing.returned_by_name) : null);
  const returnedAt = nextIdRet && !existing.id_returned ? now : (existing.returned_at ? String(existing.returned_at) : null);

  const isCompleted = nextPunDone === 1 && (nextConfiscated === 0 || nextIdRet === 1);
  const nextStatus = isCompleted ? 'Completed' : 'Active';

  db.prepare(`
    UPDATE latecomer_records
    SET id_confiscated = ?, punishment_type = ?, punishment_completed = ?,
        completed_by = ?, completed_by_name = ?, completed_at = ?,
        id_returned = ?, returned_by = ?, returned_by_name = ?, returned_at = ?,
        overall_status = ?
    WHERE id = ?
  `).run(
    nextConfiscated,
    nextPunType,
    nextPunDone,
    completedBy,
    completedByName,
    completedAt,
    nextIdRet,
    returnedBy,
    returnedByName,
    returnedAt,
    nextStatus,
    id
  );

  logAudit(user.id, user.fullName, 'UPDATE_LATECOMER_RECORD', 'latecomer_records', id, {
    overallStatus: existing.overall_status,
    punishmentCompleted: Boolean(existing.punishment_completed),
    idReturned: Boolean(existing.id_returned),
  }, {
    overallStatus: nextStatus,
    punishmentCompleted: Boolean(nextPunDone),
    idReturned: Boolean(nextIdRet),
  });
  res.json({ overallStatus: nextStatus });
});

// ==========================================
// 2. OD MANAGEMENT (STUDENT & STAFF)
// ==========================================

operationsRouter.get('/od', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'od')) {
    res.status(403).json({ error: 'Not authorised to access OD Management.' });
    return;
  }
  const allOds = db.prepare('SELECT * FROM od_requests ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  const allRecipients = db.prepare('SELECT * FROM od_recipients').all() as Array<Record<string, unknown>>;
  const allHist = db.prepare('SELECT * FROM od_decision_history ORDER BY id DESC').all() as Array<Record<string, unknown>>;

  const isGlobalAdmin = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const visible = allOds.filter((od) => {
    // SA & CA strictly handle Non-Student (staff) OD requests — never individual student OD requests
    if (isGlobalAdmin) return String(od.applicant_type) !== 'Student';
    if (od.applicant_id === user.id) return true;
    return allRecipients.some((r) => r.od_id === od.id && r.recipient_id === user.id);
  });

  res.json({
    requests: visible.map((od) => ({
      id: String(od.id),
      applicantId: String(od.applicant_id),
      applicantType: String(od.applicant_type),
      applicantName: String(od.applicant_name),
      applicantCode: String(od.applicant_code),
      department: String(od.department),
      academicYear: od.academic_year ? String(od.academic_year) : null,
      classSection: od.class_section ? String(od.class_section) : null,
      eventName: String(od.event_name),
      eventDescription: od.event_description ? String(od.event_description) : null,
      reason: String(od.reason),
      startDate: String(od.start_date),
      endDate: od.end_date ? String(od.end_date) : null,
      startTime: od.start_time ? String(od.start_time) : null,
      endTime: od.end_time ? String(od.end_time) : null,
      overallStatus: String(od.overall_status),
      createdAt: String(od.created_at),
      updatedAt: String(od.updated_at),
      recipients: allRecipients
        .filter((r) => r.od_id === od.id)
        .map((r) => ({
          id: Number(r.id),
          recipientId: String(r.recipient_id),
          recipientName: String(r.recipient_name),
          recipientRole: String(r.recipient_role),
          decision: String(r.decision),
          note: r.note ? String(r.note) : null,
          decidedAt: r.decided_at ? String(r.decided_at) : null,
        })),
      history: allHist
        .filter((h) => h.od_id === od.id)
        .map((h) => ({
          id: Number(h.id),
          recipientName: String(h.recipient_name),
          previousDecision: String(h.previous_decision),
          newDecision: String(h.new_decision),
          note: h.note ? String(h.note) : null,
          changedAt: String(h.changed_at),
        })),
    })),
  });
});

operationsRouter.post('/od', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole !== 'Student') {
    res.status(403).json({
      error: 'Staff members are not permitted to apply for On-Duty (OD) through DeptSync. Only students may submit OD requests.',
    });
    return;
  }
  if (!canAccessModule(user, 'od')) {
    res.status(403).json({ error: 'Not authorised to submit OD requests.' });
    return;
  }
  const { eventName, eventDescription, reason, startDate, endDate, startTime, endTime, recipientIds } = req.body ?? {};
  if (!eventName || !reason || !startDate || !Array.isArray(recipientIds) || recipientIds.length === 0) {
    res.status(400).json({ error: 'Event name, reason, start date, and at least one authorised recipient are required.' });
    return;
  }
  const odDateErr = validateStartEndSchedule({
    startDate,
    startTime,
    endDate,
    endTime,
    label: 'OD request',
    requireFutureStart: true,
    allowSameDayEndWithoutTime: true,
  });
  if (odDateErr) {
    res.status(400).json({ error: odDateErr });
    return;
  }

  const applicantType = 'Student';
  const uniqueRecipientIds = Array.from(new Set(recipientIds.map(String))).filter((rid) => rid !== user.id);
  if (uniqueRecipientIds.length === 0) {
    res.status(400).json({ error: 'You cannot select yourself as the approver for your own OD request.' });
    return;
  }

  const validRecipients = uniqueRecipientIds
    .map((rid) => db.prepare('SELECT id, full_name, base_role, staff_classification FROM users WHERE id = ? AND is_active = 1').get(rid) as Record<string, unknown> | undefined)
    .filter((r): r is Record<string, unknown> => Boolean(r));

  if (validRecipients.length === 0) {
    res.status(400).json({ error: 'No valid authorised recipients selected.' });
    return;
  }

  const validStudentApprovers = validRecipients.every(
    (r) => String(r.base_role) === 'HOD' || (String(r.base_role) === 'Faculty/Staff' && String(r.staff_classification) === 'Faculty Member')
  );
  if (!validStudentApprovers) {
    res.status(400).json({ error: 'Student OD requests must be routed strictly to HOD, Class Incharge, or Subject Faculty (not Super Admin or Campus Administrator).' });
    return;
  }

  const id = `OD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO od_requests (
        id, applicant_id, applicant_type, applicant_name, applicant_code, department, academic_year, class_section,
        event_name, event_description, reason, start_date, end_date, start_time, end_time, overall_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
    `).run(
      id,
      user.id,
      applicantType,
      user.fullName,
      user.rollNumber ?? user.institutionalId ?? 'Not stored',
      user.department ?? 'Not assigned',
      user.academicYear,
      user.classSection,
      String(eventName).trim(),
      eventDescription ? String(eventDescription).trim() : null,
      String(reason).trim(),
      String(startDate),
      endDate ? String(endDate) : null,
      startTime ? String(startTime) : null,
      endTime ? String(endTime) : null,
      now,
      now
    );

    const insRec = db.prepare(`INSERT INTO od_recipients (od_id, recipient_id, recipient_name, recipient_role, decision) VALUES (?, ?, ?, ?, 'Pending')`);
    for (const r of validRecipients) {
      const roleLabel = r.staff_classification ? String(r.staff_classification) : String(r.base_role);
      insRec.run(id, String(r.id), String(r.full_name), roleLabel);
      createNotification(String(r.id), 'New OD Request', `${user.fullName} submitted an OD request for "${eventName}".`, 'od', id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'SUBMIT_OD_REQUEST', 'od_requests', id, null, { eventName, startDate, recipientIds: uniqueRecipientIds });
  res.status(201).json({ id });
});

operationsRouter.patch('/od/:id/decide', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const { decision, note } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const od = db.prepare('SELECT * FROM od_requests WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!od) {
    res.status(404).json({ error: 'OD request not found.' });
    return;
  }
  if (od.applicant_id === user.id) {
    res.status(403).json({ error: 'Applicants cannot approve their own OD request.' });
    return;
  }
  if (String(od.applicant_type) === 'Student' && ['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Super Admin and Campus Administrator do not process individual student OD requests.' });
    return;
  }

  const recipientRow = db.prepare('SELECT * FROM od_recipients WHERE od_id = ? AND recipient_id = ?').get(id, user.id) as Record<string, unknown> | undefined;
  if (!recipientRow) {
    res.status(403).json({ error: 'Only assigned recipients can decide on this OD request.' });
    return;
  }

  const now = new Date().toISOString();
  const prevDecision = String(recipientRow.decision);

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE od_recipients SET decision = ?, note = ?, decided_at = ? WHERE id = ?')
      .run(decision, note ? String(note).trim() : null, now, Number(recipientRow.id));

    db.prepare(`
      INSERT INTO od_decision_history (od_id, recipient_id, recipient_name, previous_decision, new_decision, note, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, user.id, user.fullName, prevDecision, decision, note ? String(note).trim() : null, now);

    const allRecs = db.prepare('SELECT decision FROM od_recipients WHERE od_id = ?').all(id) as Array<{ decision: string }>;
    // Critical Rule: Any ONE authorised recipient approval is sufficient for OD approval!
    let nextOverall = 'Pending';
    if (allRecs.some((r) => r.decision === 'Approved')) {
      nextOverall = 'Approved';
    } else if (allRecs.every((r) => r.decision === 'Rejected')) {
      nextOverall = 'Rejected';
    }

    db.prepare('UPDATE od_requests SET overall_status = ?, updated_at = ? WHERE id = ?').run(nextOverall, now, id);
    db.exec('COMMIT');

    const isRevision = prevDecision !== 'Pending' && prevDecision !== decision;
    createNotification(
      String(od.applicant_id),
      isRevision ? `OD Decision Revised (${decision})` : `OD Request ${decision}`,
      `${user.fullName} ${isRevision ? `changed their decision from ${prevDecision} to ${decision}` : decision.toLowerCase()} on "${od.event_name}". Overall status: ${nextOverall}.`,
      'od',
      id
    );
    logAudit(user.id, user.fullName, 'DECIDE_OD_REQUEST', 'od_requests', id, { recipientDecision: prevDecision }, {
      recipientDecision: decision,
      overallStatus: nextOverall,
    });
    res.json({ overallStatus: nextOverall });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
});

// Aggregate Student OD Analytics for Super Admin & Campus Administrator (Zero student names/personal records)
operationsRouter.get('/od/student-analytics', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Aggregate student OD analytics are restricted to Super Admin and Campus Administrator.' });
    return;
  }

  const academicCategory = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : 'ALL';
  const department = typeof req.query.department === 'string' && req.query.department.trim() ? req.query.department.trim() : 'ALL';
  const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : 'ALL';
  const period = typeof req.query.period === 'string' && ['weekly', 'monthly', 'all'].includes(req.query.period) ? req.query.period : 'all';
  const anchorDate = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : getNowKolkata().date;

  const anchorMs = new Date(`${anchorDate}T23:59:59Z`).getTime();
  const weekStartMs = anchorMs - 7 * 86400000;
  const monthPrefix = anchorDate.slice(0, 7);

  const rows = db.prepare(`
    SELECT department, academic_year, event_name, reason, start_date, overall_status
    FROM od_requests
    WHERE applicant_type = 'Student'
    ORDER BY start_date DESC
  `).all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const rDept = String(r.department || 'Unassigned');
    const rYear = String(r.academic_year || 'Unassigned');
    const rDate = String(r.start_date || '');
    if (academicCategory !== 'ALL' && isValidAcademicCategory(academicCategory)) {
      const rCat = inferProgrammeCategory(rDept);
      if (rCat !== academicCategory && !isProgrammeInCategory(academicCategory, rDept)) return false;
    }
    if (department !== 'ALL' && !programmeMatches(rDept, department)) return false;
    if (academicYear !== 'ALL' && rYear !== academicYear) return false;
    if (period === 'weekly') {
      const dMs = new Date(`${rDate}T12:00:00Z`).getTime();
      if (Number.isNaN(dMs) || dMs < weekStartMs || dMs > anchorMs) return false;
    }
    if (period === 'monthly' && !rDate.startsWith(monthPrefix)) return false;
    return true;
  });

  const deptMap = new Map<string, { department: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const yearMap = new Map<string, { academicYear: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const periodMap = new Map<string, { periodLabel: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const reasonMap = new Map<string, { category: string; totalRequests: number; approvedCount: number; pendingCount: number }>();

  let approvedCount = 0; let pendingCount = 0; let rejectedCount = 0;
  for (const r of filtered) {
    const st = String(r.overall_status);
    if (st === 'Approved') approvedCount++;
    else if (st === 'Rejected') rejectedCount++;
    else pendingCount++;

    const dept = String(r.department || 'Unassigned');
    const dC = deptMap.get(dept) ?? { department: dept, totalRequests: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    dC.totalRequests++;
    if (st === 'Approved') dC.approvedCount++; else if (st === 'Rejected') dC.rejectedCount++; else dC.pendingCount++;
    deptMap.set(dept, dC);

    const yr = String(r.academic_year || 'Unassigned');
    const yC = yearMap.get(yr) ?? { academicYear: yr, totalRequests: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    yC.totalRequests++;
    if (st === 'Approved') yC.approvedCount++; else if (st === 'Rejected') yC.rejectedCount++; else yC.pendingCount++;
    yearMap.set(yr, yC);

    const pLabel = String(r.start_date || '').slice(0, 7) || 'Unknown';
    const pC = periodMap.get(pLabel) ?? { periodLabel: pLabel, totalRequests: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    pC.totalRequests++;
    if (st === 'Approved') pC.approvedCount++; else if (st === 'Rejected') pC.rejectedCount++; else pC.pendingCount++;
    periodMap.set(pLabel, pC);

    const cat = String(r.event_name || r.reason || 'General On-Duty').trim();
    const rC = reasonMap.get(cat) ?? { category: cat, totalRequests: 0, approvedCount: 0, pendingCount: 0 };
    rC.totalRequests++;
    if (st === 'Approved') rC.approvedCount++; else if (st === 'Pending') rC.pendingCount++;
    reasonMap.set(cat, rC);
  }

  res.json({
    filtersApplied: { department, academicYear, period, date: anchorDate },
    totals: {
      totalRequests: filtered.length,
      approvedCount,
      pendingCount,
      rejectedCount,
    },
    departmentSummary: Array.from(deptMap.values()).sort((a, b) => b.totalRequests - a.totalRequests),
    academicYearSummary: Array.from(yearMap.values()),
    periodSummary: Array.from(periodMap.values()).sort((a, b) => b.periodLabel.localeCompare(a.periodLabel)),
    reasonCategories: Array.from(reasonMap.values()).sort((a, b) => b.totalRequests - a.totalRequests),
  });
});

// ==========================================
// 3. LEAVE MANAGEMENT (FULL-DAY + ATTENDANCE INTEGRATION)
// ==========================================

operationsRouter.get('/leave', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'leave')) {
    res.status(403).json({ error: 'Not authorised to access Leave Management.' });
    return;
  }

  const categories = db.prepare('SELECT * FROM leave_categories WHERE is_active = 1 ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const allLeaves = db.prepare('SELECT * FROM leave_requests ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  const allRecipients = db.prepare('SELECT * FROM leave_recipients').all() as Array<Record<string, unknown>>;
  const allHist = db.prepare('SELECT * FROM leave_decision_history ORDER BY id DESC').all() as Array<Record<string, unknown>>;

  const isGlobalAdmin = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const visible = allLeaves.filter((lv) => {
    // SA & CA strictly handle Non-Student (staff) leave requests — never individual student leave requests
    if (isGlobalAdmin) return String(lv.applicant_type) !== 'Student';
    if (lv.applicant_id === user.id) return true;
    return allRecipients.some((r) => r.leave_id === lv.id && r.recipient_id === user.id);
  });

  res.json({
    categories: categories.map((c) => ({ id: Number(c.id), name: String(c.name) })),
    requests: visible.map((lv) => ({
      id: String(lv.id),
      applicantId: String(lv.applicant_id),
      applicantType: String(lv.applicant_type),
      applicantName: String(lv.applicant_name),
      applicantCode: String(lv.applicant_code),
      department: String(lv.department),
      academicYear: lv.academic_year ? String(lv.academic_year) : null,
      classSection: lv.class_section ? String(lv.class_section) : null,
      categoryName: String(lv.category_name),
      startDate: String(lv.start_date),
      endDate: String(lv.end_date),
      numDays: Number(lv.num_days),
      reason: String(lv.reason),
      overallStatus: String(lv.overall_status),
      createdAt: String(lv.created_at),
      updatedAt: String(lv.updated_at),
      recipients: allRecipients
        .filter((r) => r.leave_id === lv.id)
        .map((r) => ({
          id: Number(r.id),
          recipientId: String(r.recipient_id),
          recipientName: String(r.recipient_name),
          recipientRole: String(r.recipient_role),
          decision: String(r.decision),
          note: r.note ? String(r.note) : null,
          decidedAt: r.decided_at ? String(r.decided_at) : null,
        })),
      history: allHist
        .filter((h) => h.leave_id === lv.id)
        .map((h) => ({
          id: Number(h.id),
          recipientName: String(h.recipient_name),
          previousDecision: String(h.previous_decision),
          newDecision: String(h.new_decision),
          note: h.note ? String(h.note) : null,
          changedAt: String(h.changed_at),
        })),
    })),
  });
});

operationsRouter.post('/leave', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'leave')) {
    res.status(403).json({ error: 'Not authorised to submit leave requests.' });
    return;
  }
  const { categoryName, startDate, endDate, reason, recipientIds } = req.body ?? {};
  if (!categoryName || !startDate || !endDate || !reason || !Array.isArray(recipientIds) || recipientIds.length === 0) {
    res.status(400).json({ error: 'Category, start date, end date, reason, and authorised recipients are required.' });
    return;
  }
  const leaveDateErr = validateStartEndSchedule({
    startDate,
    endDate,
    label: 'Leave request',
    requireFutureStart: true,
    allowSameDayEndWithoutTime: true,
  });
  if (leaveDateErr) {
    res.status(400).json({ error: leaveDateErr });
    return;
  }

  const applicantType = user.baseRole === 'Student' ? 'Student' : 'Staff';
  const uniqueIds = Array.from(new Set(recipientIds.map(String))).filter((rid) => rid !== user.id);
  if (uniqueIds.length === 0) {
    res.status(400).json({ error: 'You cannot approve your own leave request.' });
    return;
  }

  const validRecipients = uniqueIds
    .map((rid) => db.prepare('SELECT id, full_name, base_role, staff_classification FROM users WHERE id = ? AND is_active = 1').get(rid) as Record<string, unknown> | undefined)
    .filter((r): r is Record<string, unknown> => Boolean(r));

  if (applicantType === 'Student') {
    const validStudentApprover = validRecipients.every(
      (r) => String(r.base_role) === 'HOD' || (String(r.base_role) === 'Faculty/Staff' && String(r.staff_classification) === 'Faculty Member')
    );
    if (!validStudentApprover) {
      res.status(400).json({ error: 'Student leave requests must be sent strictly to HOD, Class Incharge, or Subject Faculty (not Super Admin or Campus Administrator).' });
      return;
    }
  } else {
    const validStaffApprover = validRecipients.every((r) => ['Campus Administrator', 'Super Admin'].includes(String(r.base_role)));
    if (!validStaffApprover) {
      res.status(400).json({ error: 'Staff leave requests must be sent to Campus Administrator or Super Admin.' });
      return;
    }
  }

  const d1 = new Date(`${startDate}T00:00:00Z`).getTime();
  const d2 = new Date(`${endDate}T00:00:00Z`).getTime();
  const numDays = Math.max(1, Math.round((d2 - d1) / 86400000) + 1);

  const id = `LV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO leave_requests (
        id, applicant_id, applicant_type, applicant_name, applicant_code, department, academic_year, class_section,
        category_name, start_date, end_date, num_days, reason, overall_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
    `).run(
      id,
      user.id,
      applicantType,
      user.fullName,
      user.rollNumber ?? user.institutionalId ?? 'Not stored',
      user.department ?? 'Not assigned',
      user.academicYear,
      user.classSection,
      String(categoryName),
      String(startDate),
      String(endDate),
      numDays,
      String(reason).trim(),
      now,
      now
    );

    const insRec = db.prepare(`INSERT INTO leave_recipients (leave_id, recipient_id, recipient_name, recipient_role, decision) VALUES (?, ?, ?, ?, 'Pending')`);
    for (const r of validRecipients) {
      const roleLabel = r.staff_classification ? String(r.staff_classification) : String(r.base_role);
      insRec.run(id, String(r.id), String(r.full_name), roleLabel);
      createNotification(String(r.id), 'New Leave Request', `${user.fullName} requested ${numDays} day(s) of ${categoryName}.`, 'leave', id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'SUBMIT_LEAVE_REQUEST', 'leave_requests', id, null, { categoryName, startDate, endDate, numDays });
  res.status(201).json({ id, numDays });
});

operationsRouter.patch('/leave/:id/decide', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const { decision, note } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const lv = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!lv) {
    res.status(404).json({ error: 'Leave request not found.' });
    return;
  }
  if (lv.applicant_id === user.id) {
    res.status(403).json({ error: 'Applicants cannot approve their own leave request.' });
    return;
  }
  if (String(lv.applicant_type) === 'Student' && ['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Super Admin and Campus Administrator do not process individual student leave requests.' });
    return;
  }

  const rec = db.prepare('SELECT * FROM leave_recipients WHERE leave_id = ? AND recipient_id = ?').get(id, user.id) as Record<string, unknown> | undefined;
  if (!rec) {
    res.status(403).json({ error: 'Only assigned recipients can review this leave request.' });
    return;
  }

  const now = new Date().toISOString();
  const prevDecision = String(rec.decision);

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE leave_recipients SET decision = ?, note = ?, decided_at = ? WHERE id = ?')
      .run(decision, note ? String(note).trim() : null, now, Number(rec.id));

    db.prepare(`
      INSERT INTO leave_decision_history (leave_id, recipient_id, recipient_name, previous_decision, new_decision, note, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, user.id, user.fullName, prevDecision, decision, note ? String(note).trim() : null, now);

    const allRecs = db.prepare('SELECT decision FROM leave_recipients WHERE leave_id = ?').all(id) as Array<{ decision: string }>;
    let nextOverall = 'Pending';
    if (allRecs.some((r) => r.decision === 'Approved')) {
      nextOverall = 'Approved';
    } else if (allRecs.every((r) => r.decision === 'Rejected')) {
      nextOverall = 'Rejected';
    }
    db.prepare('UPDATE leave_requests SET overall_status = ?, updated_at = ? WHERE id = ?').run(nextOverall, now, id);

    // Sync approved Student Leave into Attendance as explicit 'Leave' status!
    if (nextOverall === 'Approved' && lv.applicant_type === 'Student') {
      const existingEntries = db.prepare(`
        SELECT e.id, e.status FROM attendance_entries e
        JOIN attendance_sessions s ON s.id = e.session_id
        WHERE e.user_id = ? AND s.session_date >= ? AND s.session_date <= ? AND e.status != 'Leave'
      `).all(String(lv.applicant_id), String(lv.start_date), String(lv.end_date)) as Array<{ id: string; status: string }>;

      for (const ent of existingEntries) {
        db.prepare(`UPDATE attendance_entries SET status = 'Leave', leave_request_id = ?, updated_by = ?, updated_at = ? WHERE id = ?`)
          .run(id, user.id, now, ent.id);
        db.prepare(`INSERT INTO attendance_entry_history (entry_id, previous_status, new_status, changed_by, reason, changed_at) VALUES (?, ?, 'Leave', ?, ?, ?)`)
          .run(ent.id, ent.status, user.id, `Approved leave request ${id} applied`, now);
      }
    }

    db.exec('COMMIT');
    createNotification(
      String(lv.applicant_id),
      `Leave Request ${nextOverall}`,
      `${user.fullName} set decision to ${decision} on your ${lv.category_name} (${lv.start_date} to ${lv.end_date}).`,
      'leave',
      id
    );
    logAudit(user.id, user.fullName, 'DECIDE_LEAVE_REQUEST', 'leave_requests', id, { recipientDecision: prevDecision }, {
      recipientDecision: decision,
      overallStatus: nextOverall,
    });
    res.json({ overallStatus: nextOverall });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
});

// Aggregate Student Leave Analytics for Super Admin & Campus Administrator (Zero student names/personal records)
operationsRouter.get('/leave/student-analytics', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Aggregate student leave analytics are restricted to Super Admin and Campus Administrator.' });
    return;
  }

  const academicCategory = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : 'ALL';
  const department = typeof req.query.department === 'string' && req.query.department.trim() ? req.query.department.trim() : 'ALL';
  const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : 'ALL';
  const period = typeof req.query.period === 'string' && ['weekly', 'monthly', 'all'].includes(req.query.period) ? req.query.period : 'all';
  const anchorDate = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : getNowKolkata().date;

  const anchorMs = new Date(`${anchorDate}T23:59:59Z`).getTime();
  const weekStartMs = anchorMs - 7 * 86400000;
  const monthPrefix = anchorDate.slice(0, 7);

  const rows = db.prepare(`
    SELECT department, academic_year, category_name, start_date, num_days, overall_status
    FROM leave_requests
    WHERE applicant_type = 'Student'
    ORDER BY start_date DESC
  `).all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const rDept = String(r.department || 'Unassigned');
    const rYear = String(r.academic_year || 'Unassigned');
    const rDate = String(r.start_date || '');
    if (academicCategory !== 'ALL' && isValidAcademicCategory(academicCategory)) {
      const rCat = inferProgrammeCategory(rDept);
      if (rCat !== academicCategory && !isProgrammeInCategory(academicCategory, rDept)) return false;
    }
    if (department !== 'ALL' && !programmeMatches(rDept, department)) return false;
    if (academicYear !== 'ALL' && rYear !== academicYear) return false;
    if (period === 'weekly') {
      const dMs = new Date(`${rDate}T12:00:00Z`).getTime();
      if (Number.isNaN(dMs) || dMs < weekStartMs || dMs > anchorMs) return false;
    }
    if (period === 'monthly' && !rDate.startsWith(monthPrefix)) return false;
    return true;
  });

  const deptMap = new Map<string, { department: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const yearMap = new Map<string, { academicYear: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const periodMap = new Map<string, { periodLabel: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>();
  const categoryMap = new Map<string, { category: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number }>();

  let approvedCount = 0; let pendingCount = 0; let rejectedCount = 0; let totalDays = 0;
  for (const r of filtered) {
    const st = String(r.overall_status);
    const days = Number(r.num_days ?? 1);
    totalDays += days;
    if (st === 'Approved') approvedCount++;
    else if (st === 'Rejected') rejectedCount++;
    else pendingCount++;

    const dept = String(r.department || 'Unassigned');
    const dC = deptMap.get(dept) ?? { department: dept, totalRequests: 0, totalDays: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    dC.totalRequests++;
    dC.totalDays += days;
    if (st === 'Approved') dC.approvedCount++; else if (st === 'Rejected') dC.rejectedCount++; else dC.pendingCount++;
    deptMap.set(dept, dC);

    const yr = String(r.academic_year || 'Unassigned');
    const yC = yearMap.get(yr) ?? { academicYear: yr, totalRequests: 0, totalDays: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    yC.totalRequests++;
    yC.totalDays += days;
    if (st === 'Approved') yC.approvedCount++; else if (st === 'Rejected') yC.rejectedCount++; else yC.pendingCount++;
    yearMap.set(yr, yC);

    const pLabel = String(r.start_date || '').slice(0, 7) || 'Unknown';
    const pC = periodMap.get(pLabel) ?? { periodLabel: pLabel, totalRequests: 0, totalDays: 0, approvedCount: 0, pendingCount: 0, rejectedCount: 0 };
    pC.totalRequests++;
    pC.totalDays += days;
    if (st === 'Approved') pC.approvedCount++; else if (st === 'Rejected') pC.rejectedCount++; else pC.pendingCount++;
    periodMap.set(pLabel, pC);

    const cat = String(r.category_name || 'General Leave').trim();
    const cC = categoryMap.get(cat) ?? { category: cat, totalRequests: 0, totalDays: 0, approvedCount: 0, pendingCount: 0 };
    cC.totalRequests++;
    cC.totalDays += days;
    if (st === 'Approved') cC.approvedCount++; else if (st === 'Pending') cC.pendingCount++;
    categoryMap.set(cat, cC);
  }

  res.json({
    filtersApplied: { department, academicYear, period, date: anchorDate },
    totals: {
      totalRequests: filtered.length,
      totalDays,
      approvedCount,
      pendingCount,
      rejectedCount,
    },
    departmentSummary: Array.from(deptMap.values()).sort((a, b) => b.totalRequests - a.totalRequests),
    academicYearSummary: Array.from(yearMap.values()),
    periodSummary: Array.from(periodMap.values()).sort((a, b) => b.periodLabel.localeCompare(a.periodLabel)),
    categorySummary: Array.from(categoryMap.values()).sort((a, b) => b.totalRequests - a.totalRequests),
  });
});

// ==========================================
// 4. GATE PASS (STUDENT-ONLY + QR + GEO-FENCING)
// ==========================================

export interface GeofenceConfig {
  configured: boolean;
  enabled: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  label: string;
  strictMode: boolean;
}

export type GeofenceState =
  | 'UNCONFIGURED'
  | 'DISABLED'
  | 'VERIFIED_INSIDE'
  | 'OUTSIDE_BOUNDARY'
  | 'GPS_UNAVAILABLE'
  | 'PERMISSION_DENIED';

function getLocalDateStr(d = new Date()): string {
  return getNowKolkata(d).date;
}

function getLocalTimeStr(d = new Date()): string {
  return getNowKolkata(d).time;
}

export function getGeofenceConfig(): GeofenceConfig {
  const rows = db
    .prepare(`SELECT key, value FROM app_settings WHERE key LIKE 'geofence_%'`)
    .all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;

  const lat = map.geofence_lat ? Number(map.geofence_lat) : NaN;
  const lng = map.geofence_lng ? Number(map.geofence_lng) : NaN;
  const radius = map.geofence_radius_m ? Number(map.geofence_radius_m) : NaN;
  const configured =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Number.isFinite(radius) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    radius >= 20;

  return {
    configured,
    enabled: map.geofence_enabled === '1',
    latitude: configured ? lat : null,
    longitude: configured ? lng : null,
    radiusMeters: configured ? radius : null,
    label: map.geofence_label || 'Campus Geo-Fence Boundary (Admin Configurable)',
    strictMode: map.geofence_strict === '1',
  };
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function evaluateGeofence(rawLat: unknown, rawLng: unknown, unavailableNote?: string): {
  geoState: GeofenceState;
  geoVerified: boolean;
  locationAvailable: boolean;
  geoStatus: string;
  distanceMeters: number | null;
  withinBoundary: boolean | null;
  latitude: number | null;
  longitude: number | null;
  config: GeofenceConfig;
} {
  const config = getGeofenceConfig();
  const lat = rawLat !== undefined && rawLat !== null && String(rawLat).trim() !== '' ? Number(rawLat) : NaN;
  const lng = rawLng !== undefined && rawLng !== null && String(rawLng).trim() !== '' ? Number(rawLng) : NaN;
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;

  if (!config.configured) {
    return {
      geoState: 'UNCONFIGURED',
      geoVerified: false,
      locationAvailable: hasCoords,
      geoStatus: 'Not Geo-Verified — Campus Geo-Fence Not Configured by Administrator',
      distanceMeters: null,
      withinBoundary: null,
      latitude: hasCoords ? lat : null,
      longitude: hasCoords ? lng : null,
      config,
    };
  }
  if (!config.enabled) {
    return {
      geoState: 'DISABLED',
      geoVerified: false,
      locationAvailable: hasCoords,
      geoStatus: 'Geo-Fence Disabled by Admin',
      distanceMeters: null,
      withinBoundary: null,
      latitude: hasCoords ? lat : null,
      longitude: hasCoords ? lng : null,
      config,
    };
  }
  if (!hasCoords) {
    const cleanNote = unavailableNote ? unavailableNote.trim() : '';
    const isPermissionIssue = /denied|permission|policy/i.test(cleanNote);
    return {
      geoState: isPermissionIssue ? 'PERMISSION_DENIED' : 'GPS_UNAVAILABLE',
      geoVerified: false,
      locationAvailable: false,
      geoStatus: cleanNote
        ? `Not Geo-Verified — ${cleanNote}`
        : 'Not Geo-Verified — Device GPS Location Unavailable',
      distanceMeters: null,
      withinBoundary: null,
      latitude: null,
      longitude: null,
      config,
    };
  }
  const dist = Math.round(haversineMeters(lat, lng, config.latitude!, config.longitude!));
  const within = dist <= config.radiusMeters!;
  return {
    geoState: within ? 'VERIFIED_INSIDE' : 'OUTSIDE_BOUNDARY',
    geoVerified: within,
    locationAvailable: true,
    geoStatus: within
      ? `Geo-Verified Inside Boundary (${dist}m / ${config.radiusMeters}m)`
      : `Outside Campus Boundary (${dist}m vs ${config.radiusMeters}m limit)`,
    distanceMeters: dist,
    withinBoundary: within,
    latitude: lat,
    longitude: lng,
    config,
  };
}

function isGeofenceBlocked(geoEval: ReturnType<typeof evaluateGeofence>): { blocked: boolean; reason: string | null } {
  if (!geoEval.config.configured || !geoEval.config.enabled || !geoEval.config.strictMode) {
    return { blocked: false, reason: null };
  }
  if (geoEval.withinBoundary === false) {
    return {
      blocked: true,
      reason: `Gate transaction blocked by strict campus geo-fence: ${geoEval.geoStatus}.`,
    };
  }
  if (geoEval.withinBoundary === null) {
    return {
      blocked: true,
      reason: `Gate transaction blocked by strict campus geo-fence: device GPS location could not be verified (${geoEval.geoStatus}).`,
    };
  }
  return { blocked: false, reason: null };
}

function insertGatePassTransaction(params: {
  gatePassId: string;
  action: string;
  recordedDate: string;
  recordedTime: string;
  recordedBy: string;
  recordedByName: string;
  verificationMethod: string;
  geoStatus?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  distanceMeters?: number | null;
  details?: string | null;
  createdAt?: string;
}) {
  db.prepare(`
    INSERT INTO gate_pass_transactions (
      gate_pass_id, action, recorded_date, recorded_time, recorded_by, recorded_by_name,
      verification_method, geo_status, latitude, longitude, distance_meters, details, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.gatePassId,
    params.action,
    params.recordedDate,
    params.recordedTime,
    params.recordedBy,
    params.recordedByName,
    params.verificationMethod,
    params.geoStatus ?? null,
    params.latitude ?? null,
    params.longitude ?? null,
    params.distanceMeters ?? null,
    params.details ?? null,
    params.createdAt ?? new Date().toISOString()
  );
}

function syncExpiredGatePasses(): void {
  const now = new Date();
  const todayDate = getLocalDateStr(now);
  const nowTime = getLocalTimeStr(now);
  const nowIso = now.toISOString();

  const candidates = db.prepare(`
    SELECT id, student_user_id, reviewed_by, leaving_date, created_at, department
    FROM gate_passes
    WHERE status = 'Approved' AND (actual_departure_time IS NULL OR actual_departure_time = '')
  `).all() as Array<Record<string, unknown>>;

  for (const row of candidates) {
    const leavingDate = row.leaving_date ? String(row.leaving_date) : String(row.created_at).slice(0, 10);
    if (leavingDate < todayDate) {
      const id = String(row.id);
      const actorId = row.reviewed_by ? String(row.reviewed_by) : String(row.student_user_id);
      db.prepare(`UPDATE gate_passes SET status = 'Expired', expired_at = ? WHERE id = ? AND status = 'Approved'`).run(nowIso, id);
      insertGatePassTransaction({
        gatePassId: id,
        action: 'EXPIRED',
        recordedDate: todayDate,
        recordedTime: nowTime,
        recordedBy: actorId,
        recordedByName: 'System Expiry Policy',
        verificationMethod: 'System',
        details: `Authorised leaving date (${leavingDate}) elapsed without gate exit.`,
        createdAt: nowIso,
      });
      createNotification(
        String(row.student_user_id),
        'Gate Pass Expired',
        `Your approved gate pass for ${leavingDate} expired because no exit was recorded before the day ended.`,
        'gate-pass',
        id
      );
      logAudit(actorId, 'System Expiry Policy', 'EXPIRE_GATE_PASS', 'gate_passes', id, { status: 'Approved' }, { status: 'Expired', leavingDate }, 'System', 'Gate Pass', String(row.department || ''));
    }
  }
}

function mapGatePassRow(
  g: Record<string, unknown>,
  txRows: Array<Record<string, unknown>>,
  includeQrToken: boolean
) {
  const id = String(g.id);
  const transactions = txRows
    .filter((t) => String(t.gate_pass_id) === id)
    .map((t) => ({
      id: Number(t.id),
      action: String(t.action),
      recordedDate: String(t.recorded_date),
      recordedTime: String(t.recorded_time),
      recordedByName: String(t.recorded_by_name),
      verificationMethod: String(t.verification_method),
      geoStatus: t.geo_status ? String(t.geo_status) : null,
      distanceMeters: t.distance_meters !== null && t.distance_meters !== undefined ? Number(t.distance_meters) : null,
      details: t.details ? String(t.details) : null,
      createdAt: String(t.created_at),
    }));

  return {
    id,
    studentUserId: String(g.student_user_id),
    studentName: String(g.student_name),
    rollNumber: String(g.roll_number),
    department: String(g.department),
    academicYear: String(g.academic_year),
    classSection: String(g.class_section),
    studentSignature: g.student_signature ? String(g.student_signature) : null,
    leavingDate: g.leaving_date ? String(g.leaving_date) : String(g.created_at).slice(0, 10),
    expectedReturnDate: g.expected_return_date ? String(g.expected_return_date) : (g.leaving_date ? String(g.leaving_date) : String(g.created_at).slice(0, 10)),
    expectedReturnTime: g.expected_return_time ? String(g.expected_return_time) : null,
    reason: String(g.reason),
    recipientId: String(g.recipient_id),
    recipientName: String(g.recipient_name),
    requestedLeavingTime: String(g.requested_leaving_time),
    actualDepartureDate: g.actual_departure_date ? String(g.actual_departure_date) : null,
    actualDepartureTime: g.actual_departure_time ? String(g.actual_departure_time) : null,
    departureRecorderName: g.departure_recorder_name ? String(g.departure_recorder_name) : null,
    departureGeoStatus: g.departure_geo_status ? String(g.departure_geo_status) : null,
    departureGeoDistanceM: g.departure_geo_distance_m !== null && g.departure_geo_distance_m !== undefined ? Number(g.departure_geo_distance_m) : null,
    actualReturnDate: g.actual_return_date ? String(g.actual_return_date) : null,
    actualReturnTime: g.actual_return_time ? String(g.actual_return_time) : null,
    returnRecorderName: g.return_recorder_name ? String(g.return_recorder_name) : null,
    returnGeoStatus: g.return_geo_status ? String(g.return_geo_status) : null,
    returnGeoDistanceM: g.return_geo_distance_m !== null && g.return_geo_distance_m !== undefined ? Number(g.return_geo_distance_m) : null,
    qrToken: includeQrToken && g.qr_token ? String(g.qr_token) : null,
    qrIssuedAt: g.qr_issued_at ? String(g.qr_issued_at) : null,
    cancelledAt: g.cancelled_at ? String(g.cancelled_at) : null,
    cancelReason: g.cancel_reason ? String(g.cancel_reason) : null,
    expiredAt: g.expired_at ? String(g.expired_at) : null,
    transactions,
    status: String(g.status),
    reviewerName: g.reviewer_name ? String(g.reviewer_name) : null,
    reviewerNote: g.reviewer_note ? String(g.reviewer_note) : null,
    reviewedAt: g.reviewed_at ? String(g.reviewed_at) : null,
    createdAt: String(g.created_at),
  };
}

interface CampusPresenceCheck {
  eligibleForEntry: boolean;
  presenceStatus: 'ELIGIBLE_FOR_ENTRY' | 'ALREADY_INSIDE' | 'OUT_ON_GATE_PASS';
  message: string;
  lastEntry: {
    id: string;
    entryDate: string;
    entryTime: string;
    recordedByName: string;
    createdAt: string;
  } | null;
  openExitPass: {
    id: string;
    leavingDate: string;
    actualDepartureDate: string | null;
    actualDepartureTime: string;
    reason: string;
  } | null;
}

function evaluateStudentCampusPresence(studentUserId: string, todayDate: string): CampusPresenceCheck {
  const openPassRow = db.prepare(`
    SELECT id, leaving_date, actual_departure_date, actual_departure_time, reason
    FROM gate_passes
    WHERE student_user_id = ?
      AND status = 'Approved'
      AND actual_departure_time IS NOT NULL
      AND actual_departure_time != ''
      AND (actual_return_time IS NULL OR actual_return_time = '')
    ORDER BY created_at DESC
    LIMIT 1
  `).get(studentUserId) as Record<string, unknown> | undefined;

  const lastEntryRow = db.prepare(`
    SELECT id, entry_date, entry_time, recorded_by_name, created_at
    FROM campus_entry_logs
    WHERE student_user_id = ? AND entry_date = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).get(studentUserId, todayDate) as Record<string, unknown> | undefined;

  const lastGateTxRow = db.prepare(`
    SELECT t.action, t.recorded_date, t.recorded_time, t.created_at
    FROM gate_pass_transactions t
    JOIN gate_passes gp ON gp.id = t.gate_pass_id
    WHERE gp.student_user_id = ? AND t.recorded_date = ? AND t.action IN ('EXIT', 'RETURN')
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT 1
  `).get(studentUserId, todayDate) as Record<string, unknown> | undefined;

  const lastEntry = lastEntryRow
    ? {
        id: String(lastEntryRow.id),
        entryDate: String(lastEntryRow.entry_date),
        entryTime: String(lastEntryRow.entry_time),
        recordedByName: String(lastEntryRow.recorded_by_name),
        createdAt: String(lastEntryRow.created_at),
      }
    : null;

  const openExitPass = openPassRow
    ? {
        id: String(openPassRow.id),
        leavingDate: String(openPassRow.leaving_date || todayDate),
        actualDepartureDate: openPassRow.actual_departure_date ? String(openPassRow.actual_departure_date) : null,
        actualDepartureTime: String(openPassRow.actual_departure_time),
        reason: String(openPassRow.reason),
      }
    : null;

  if (openExitPass) {
    return {
      eligibleForEntry: false,
      presenceStatus: 'OUT_ON_GATE_PASS',
      message: `Student currently has an active Gate Pass exit (${openExitPass.actualDepartureDate || openExitPass.leavingDate} at ${openExitPass.actualDepartureTime}) awaiting Return verification. Use Verify Return with their approved Gate Pass QR to complete that pass.`,
      lastEntry,
      openExitPass,
    };
  }

  if (lastEntry) {
    const returnedAfterEntry =
      lastGateTxRow &&
      String(lastGateTxRow.action) === 'RETURN' &&
      String(lastGateTxRow.created_at) >= lastEntry.createdAt;
    return {
      eligibleForEntry: false,
      presenceStatus: 'ALREADY_INSIDE',
      message: returnedAfterEntry
        ? `Duplicate Entry blocked: student arrived at ${lastEntry.entryTime} and returned via Gate Pass at ${String(lastGateTxRow.recorded_time)}, so they are already recorded inside campus.`
        : `Duplicate Entry blocked: student is already recorded as inside campus today (${lastEntry.entryDate} at ${lastEntry.entryTime} by ${lastEntry.recordedByName}).`,
      lastEntry,
      openExitPass: null,
    };
  }

  if (lastGateTxRow && String(lastGateTxRow.action) === 'RETURN') {
    return {
      eligibleForEntry: false,
      presenceStatus: 'ALREADY_INSIDE',
      message: `Student already returned inside campus via Gate Pass today (${String(lastGateTxRow.recorded_date)} at ${String(lastGateTxRow.recorded_time)}).`,
      lastEntry: null,
      openExitPass: null,
    };
  }

  return {
    eligibleForEntry: true,
    presenceStatus: 'ELIGIBLE_FOR_ENTRY',
    message: 'Verified active Student ID — eligible to record normal campus arrival.',
    lastEntry: null,
    openExitPass: null,
  };
}

operationsRouter.get('/gate-passes/geofence-config', requireAuth, (req: AuthedRequest, res: Response) => {
  if (!canAccessModule(req.authUser!, 'gate-pass')) {
    res.status(403).json({ error: 'Not authorised to view gate pass geo-fence status.' });
    return;
  }
  res.json({ geofence: getGeofenceConfig() });
});

operationsRouter.get('/gate-passes', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'gate-pass')) {
    res.status(403).json({ error: 'Not authorised to access Gate Pass.' });
    return;
  }

  syncExpiredGatePasses();

  const canRecordDep = canRecordGateTimes(user);
  const canConfigureGeofence = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const rows = db.prepare(`
    SELECT g.*, rev.full_name as reviewer_name, dep.full_name as departure_recorder_name, ret.full_name as return_recorder_name
    FROM gate_passes g
    LEFT JOIN users rev ON rev.id = g.reviewed_by
    LEFT JOIN users dep ON dep.id = g.departure_recorded_by
    LEFT JOIN users ret ON ret.id = g.return_recorded_by
    ORDER BY g.created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const txRows = db.prepare(`SELECT * FROM gate_pass_transactions ORDER BY id DESC`).all() as Array<Record<string, unknown>>;
  const entryRows = db.prepare(`SELECT * FROM campus_entry_logs ORDER BY created_at DESC, id DESC LIMIT 300`).all() as Array<Record<string, unknown>>;

  const visible = rows.filter((g) => {
    if (['Super Admin', 'Campus Administrator'].includes(user.baseRole) || canRecordDep) return true;
    if (user.baseRole === 'Student') return g.student_user_id === user.id;
    return g.recipient_id === user.id || (user.baseRole === 'HOD' && programmeMatches(String(g.department || ''), user.department));
  });

  const visibleEntries = entryRows.filter((e) => {
    if (['Super Admin', 'Campus Administrator'].includes(user.baseRole) || canRecordDep) return true;
    if (user.baseRole === 'Student') return String(e.student_user_id) === user.id;
    return Boolean(user.department && programmeMatches(String(e.department || ''), user.department));
  });

  const mappedEntries = visibleEntries.map((e) => ({
    id: String(e.id),
    studentUserId: String(e.student_user_id),
    studentName: String(e.student_name),
    rollNumber: String(e.roll_number),
    department: String(e.department),
    academicYear: e.academic_year ? String(e.academic_year) : null,
    classSection: e.class_section ? String(e.class_section) : null,
    operationType: 'Entry' as const,
    entryDate: String(e.entry_date),
    entryTime: String(e.entry_time),
    verificationResult: String(e.verification_result),
    verificationMethod: String(e.verification_method),
    geoState: e.geo_state ? String(e.geo_state) : null,
    geoVerified: Boolean(e.geo_verified),
    geoStatus: e.geo_status ? String(e.geo_status) : null,
    distanceMeters: e.distance_meters !== null && e.distance_meters !== undefined ? Number(e.distance_meters) : null,
    recordedBy: String(e.recorded_by),
    recordedByName: String(e.recorded_by_name),
    notes: e.notes ? String(e.notes) : null,
    createdAt: String(e.created_at),
  }));

  const passById = new Map<string, Record<string, unknown>>();
  for (const g of visible) passById.set(String(g.id), g);

  const exitReturnHistory = txRows
    .filter((t) => ['EXIT', 'RETURN'].includes(String(t.action)) && passById.has(String(t.gate_pass_id)))
    .map((t) => {
      const g = passById.get(String(t.gate_pass_id))!;
      const opType = String(t.action) === 'EXIT' ? ('Exit' as const) : ('Return' as const);
      const geoStatus = t.geo_status ? String(t.geo_status) : null;
      return {
        id: `GP-TX-${String(t.id)}`,
        operationType: opType,
        studentUserId: String(g.student_user_id),
        studentName: String(g.student_name),
        rollNumber: String(g.roll_number),
        department: String(g.department),
        classSection: g.class_section ? String(g.class_section) : null,
        actualDate: String(t.recorded_date),
        actualTime: String(t.recorded_time),
        verificationResult: opType === 'Return' ? 'Verified · Pass Completed' : 'Verified · Gate Exit Logged',
        verificationMethod: String(t.verification_method),
        geoVerified: Boolean(geoStatus && geoStatus.startsWith('Geo-Verified Inside Boundary')),
        geoStatus,
        distanceMeters: t.distance_meters !== null && t.distance_meters !== undefined ? Number(t.distance_meters) : null,
        securityOfficerId: String(t.recorded_by),
        securityOfficerName: String(t.recorded_by_name),
        gatePassId: String(g.id),
        notes: t.details ? String(t.details) : null,
        createdAt: String(t.created_at),
      };
    });

  const entryHistory = mappedEntries.map((e) => ({
    id: e.id,
    operationType: 'Entry' as const,
    studentUserId: e.studentUserId,
    studentName: e.studentName,
    rollNumber: e.rollNumber,
    department: e.department,
    classSection: e.classSection,
    actualDate: e.entryDate,
    actualTime: e.entryTime,
    verificationResult: e.verificationResult,
    verificationMethod: e.verificationMethod,
    geoVerified: e.geoVerified,
    geoStatus: e.geoStatus,
    distanceMeters: e.distanceMeters,
    securityOfficerId: e.recordedBy,
    securityOfficerName: e.recordedByName,
    gatePassId: null,
    notes: e.notes,
    createdAt: e.createdAt,
  }));

  const gateOperationsHistory = [...entryHistory, ...exitReturnHistory].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );

  const nowIso = new Date().toISOString();
  const backfillTokenStmt = db.prepare(`UPDATE gate_passes SET qr_token = ?, qr_issued_at = ? WHERE id = ?`);
  const myStudentQr = user.baseRole === 'Student' ? ensureStudentIdQrToken(user.id) : null;

  res.json({
    canRecordDeparture: canRecordDep,
    canConfigureGeofence,
    geofence: getGeofenceConfig(),
    myStudentQrToken: myStudentQr?.token ?? null,
    entryLogs: mappedEntries,
    gateOperationsHistory,
    passes: visible.map((g) => {
      const id = String(g.id);
      const status = String(g.status);
      if (status === 'Approved' && !g.qr_token) {
        const nextToken = generateGatePassQrToken(id);
        backfillTokenStmt.run(nextToken, nowIso, id);
        g.qr_token = nextToken;
        g.qr_issued_at = nowIso;
      }
      const canSeeActiveQr =
        status === 'Approved' &&
        (g.student_user_id === user.id || canRecordDep || ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole));
      return mapGatePassRow(g, txRows, canSeeActiveQr);
    }),
  });
});

operationsRouter.post('/gate-passes', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole !== 'Student') {
    res.status(403).json({ error: 'Gate Pass requests are restricted to students.' });
    return;
  }
  const {
    rollNumber,
    reason,
    recipientId,
    requestedLeavingTime,
    leavingDate,
    expectedReturnDate,
    expectedReturnTime,
    studentSignature,
  } = req.body ?? {};

  const finalRoll = (typeof rollNumber === 'string' && rollNumber.trim()) || user.rollNumber;
  if (!finalRoll) {
    res.status(400).json({ error: 'Roll Number (Student ID) is compulsory for Gate Pass requests.' });
    return;
  }
  if (!reason || !String(reason).trim() || !recipientId || !requestedLeavingTime || !expectedReturnTime) {
    res.status(400).json({ error: 'Reason, authorised recipient, departure time, and expected return time are required.' });
    return;
  }
  if (!studentSignature || !String(studentSignature).trim()) {
    res.status(400).json({ error: 'Student Signature is required for Gate Pass requests.' });
    return;
  }

  const finalLeavingDate =
    typeof leavingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(leavingDate.trim())
      ? leavingDate.trim()
      : getLocalDateStr();
  const finalReturnDate =
    typeof expectedReturnDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expectedReturnDate.trim())
      ? expectedReturnDate.trim()
      : finalLeavingDate;
  const cleanLeavingTime = normalizeTimeStr(String(requestedLeavingTime));
  const cleanReturnTime = normalizeTimeStr(String(expectedReturnTime));

  if (!cleanLeavingTime || !cleanReturnTime) {
    res.status(400).json({ error: 'Departure and expected return times must use valid HH:MM or AM/PM format.' });
    return;
  }
  const gpPastErr = validateNotInPast({
    date: finalLeavingDate,
    time: cleanLeavingTime,
    label: 'Gate pass planned departure',
    requireTimeIfToday: true,
  });
  if (gpPastErr) {
    res.status(400).json({ error: gpPastErr });
    return;
  }
  const gpOrderErr = validateStartEndSchedule({
    startDate: finalLeavingDate,
    startTime: cleanLeavingTime,
    endDate: finalReturnDate,
    endTime: cleanReturnTime,
    label: 'Gate pass',
    requireFutureStart: true,
    requireTimes: true,
  });
  if (gpOrderErr) {
    res.status(400).json({ error: gpOrderErr });
    return;
  }

  const recipient = db.prepare(`
    SELECT id, full_name, base_role, staff_classification
    FROM users
    WHERE id = ? AND is_active = 1
      AND (base_role = 'HOD' OR (base_role = 'Faculty/Staff' AND COALESCE(staff_classification, 'Faculty Member') != 'Regular Staff'))
  `).get(String(recipientId)) as Record<string, unknown> | undefined;
  if (!recipient || String(recipient.id) === user.id) {
    res.status(400).json({ error: 'Select a valid HOD or teaching Faculty Member recipient.' });
    return;
  }

  const id = `GP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowObj = new Date();
  const nowIso = nowObj.toISOString();
  const nowDate = getLocalDateStr(nowObj);
  const nowTime = getLocalTimeStr(nowObj);

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO gate_passes (
        id, student_user_id, student_name, roll_number, department, academic_year, class_section,
        student_signature, leaving_date, expected_return_date, expected_return_time,
        reason, recipient_id, recipient_name, requested_leaving_time, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
    `).run(
      id,
      user.id,
      user.fullName,
      String(finalRoll),
      user.department ?? 'BCA',
      user.academicYear ?? 'Not assigned',
      user.classSection ?? 'Not assigned',
      String(studentSignature).trim(),
      finalLeavingDate,
      finalReturnDate,
      cleanReturnTime,
      String(reason).trim(),
      String(recipient.id),
      String(recipient.full_name),
      cleanLeavingTime,
      nowIso
    );

    insertGatePassTransaction({
      gatePassId: id,
      action: 'REQUESTED',
      recordedDate: nowDate,
      recordedTime: nowTime,
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'Student Portal',
      details: `Planned exit ${finalLeavingDate} ${cleanLeavingTime} · Expected return ${finalReturnDate} ${cleanReturnTime} · Sent to ${String(recipient.full_name)}`,
      createdAt: nowIso,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(recipient.id),
    'New Gate Pass Request',
    `${user.fullName} (${finalRoll}) requested a gate pass for ${finalLeavingDate} at ${cleanLeavingTime} (return ${finalReturnDate} ${cleanReturnTime}).`,
    'gate-pass',
    id
  );
  logAudit(user.id, user.fullName, 'SUBMIT_GATE_PASS', 'gate_passes', id, null, { finalRoll, leavingDate: finalLeavingDate, requestedLeavingTime: cleanLeavingTime, expectedReturnDate: finalReturnDate, expectedReturnTime: cleanReturnTime }, user.baseRole, 'Gate Pass', user.department);
  logActivity(user.id, user.fullName, user.baseRole, 'Gate Pass Submission', 'Gate Pass', id, { finalRoll, leavingDate: finalLeavingDate }, user.department);
  res.status(201).json({ id });
});

operationsRouter.patch('/gate-passes/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const gp = db.prepare('SELECT * FROM gate_passes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!gp) {
    res.status(404).json({ error: 'Gate pass not found.' });
    return;
  }
  const isOwner = String(gp.student_user_id) === user.id;
  if (!isOwner && user.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Only the requesting student or Super Admin can cancel this gate pass request.' });
    return;
  }
  if (String(gp.status) !== 'Pending') {
    res.status(400).json({ error: `Only Pending requests can be cancelled (current status: ${String(gp.status)}).` });
    return;
  }

  const cleanReason = req.body?.reason ? String(req.body.reason).trim() : `Cancelled by ${user.fullName}.`;
  const nowObj = new Date();
  const nowIso = nowObj.toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE gate_passes
      SET status = 'Cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, qr_token = NULL
      WHERE id = ?
    `).run(nowIso, user.id, cleanReason, id);

    insertGatePassTransaction({
      gatePassId: id,
      action: 'CANCELLED',
      recordedDate: getLocalDateStr(nowObj),
      recordedTime: getLocalTimeStr(nowObj),
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'Portal',
      details: cleanReason,
      createdAt: nowIso,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(gp.student_user_id),
    'Gate Pass Cancelled',
    `Your gate pass request (${String(gp.leaving_date)} ${String(gp.requested_leaving_time)}) was cancelled. ${cleanReason}`,
    'gate-pass',
    id
  );
  if (String(gp.recipient_id) && String(gp.recipient_id) !== user.id) {
    createNotification(
      String(gp.recipient_id),
      'Gate Pass Request Cancelled',
      `${String(gp.student_name)} cancelled their pending gate pass request (${String(gp.leaving_date)}).`,
      'gate-pass',
      id
    );
  }
  logAudit(user.id, user.fullName, 'CANCEL_GATE_PASS', 'gate_passes', id, { status: gp.status }, { status: 'Cancelled', reason: cleanReason }, user.baseRole, 'Gate Pass', String(gp.department));
  logActivity(user.id, user.fullName, user.baseRole, 'Cancelled Gate Pass Request', 'Gate Pass', id, { reason: cleanReason }, String(gp.department));
  res.json({ ok: true, status: 'Cancelled' });
});

operationsRouter.patch('/gate-passes/:id/decide', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Security Personnel') {
    res.status(403).json({ error: 'Security Personnel verify approved passes and record departure/return, and cannot approve original Gate Pass requests.' });
    return;
  }
  const id = String(req.params.id);
  const { decision, reviewerNote } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const gp = db.prepare('SELECT * FROM gate_passes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!gp) {
    res.status(404).json({ error: 'Gate pass not found.' });
    return;
  }
  if (gp.student_user_id === user.id) {
    res.status(403).json({ error: 'Students cannot approve their own gate pass.' });
    return;
  }
  if (gp.recipient_id !== user.id && user.baseRole !== 'HOD' && user.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Not authorised to decide on this gate pass.' });
    return;
  }
  if (String(gp.status) !== 'Pending') {
    res.status(409).json({ error: `This gate pass has already been finalized (${String(gp.status)}) and cannot be decided again.` });
    return;
  }

  const nowObj = new Date();
  const nowIso = nowObj.toISOString();
  const nowDate = getLocalDateStr(nowObj);
  const nowTime = getLocalTimeStr(nowObj);
  const cleanNote = reviewerNote ? String(reviewerNote).trim() : null;
  const qrToken = decision === 'Approved' ? generateGatePassQrToken(id) : null;
  const qrIssuedAt = decision === 'Approved' ? nowIso : null;

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE gate_passes SET status = ?, reviewed_by = ?, reviewer_note = ?, reviewed_at = ?, qr_token = ?, qr_issued_at = ? WHERE id = ?')
      .run(decision, user.id, cleanNote, nowIso, qrToken, qrIssuedAt, id);

    insertGatePassTransaction({
      gatePassId: id,
      action: decision === 'Approved' ? 'APPROVED' : 'REJECTED',
      recordedDate: nowDate,
      recordedTime: nowTime,
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'Authority Review',
      details: cleanNote ? `Reviewer note: ${cleanNote}` : `${decision} by ${user.fullName}`,
      createdAt: nowIso,
    });

    if (decision === 'Approved' && qrToken) {
      insertGatePassTransaction({
        gatePassId: id,
        action: 'QR_GENERATED',
        recordedDate: nowDate,
        recordedTime: nowTime,
        recordedBy: user.id,
        recordedByName: user.fullName,
        verificationMethod: 'Automatic QR Issuer',
        details: 'Unique cryptographic verification QR generated and bound to gate pass.',
        createdAt: nowIso,
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(gp.student_user_id),
    `Gate Pass ${decision}`,
    decision === 'Approved'
      ? `Your gate pass request was approved by ${user.fullName}.${cleanNote ? ` Note: ${cleanNote}` : ''} Your unique Gate Pass QR code is now ready.`
      : `Your gate pass request was rejected by ${user.fullName}.${cleanNote ? ` Reason: ${cleanNote}` : ''}`,
    'gate-pass',
    id
  );
  logAudit(user.id, user.fullName, 'DECIDE_GATE_PASS', 'gate_passes', id, { status: gp.status }, { decision, qrIssued: Boolean(qrToken) }, user.baseRole, 'Gate Pass', String(gp.department));
  logActivity(user.id, user.fullName, user.baseRole, `Gate Pass ${decision}`, 'Gate Pass', id, { decision }, String(gp.department));
  res.json({ ok: true, qrToken });
});

operationsRouter.post('/gate-passes/inspect-entry-qr', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'Only authorised Security Personnel or Gate Staff can verify student campus entry QR codes.' });
    return;
  }

  const { qrToken, latitude, longitude, geoUnavailableReason } = req.body ?? {};
  const cleanToken = typeof qrToken === 'string' ? qrToken.trim() : '';
  if (!cleanToken) {
    res.status(400).json({ error: 'A valid Student ID QR token is required.' });
    return;
  }
  if (cleanToken.startsWith('DS-GP-')) {
    res.status(400).json({
      error: 'This is a Gate Pass QR token, not a Student ID QR. Switch to Verify Exit or Verify Return to process an approved Gate Pass.',
    });
    return;
  }

  const stu = db.prepare(`
    SELECT u.id, u.login_id, u.full_name, u.base_role, u.institutional_id, u.department, u.programme,
           u.academic_year, u.semester, u.class_section, u.is_hostel_resident, u.is_active, u.is_fictional_legacy, u.profile_photo,
           r.id as roster_id, r.full_name as roster_name, r.roll_number, r.department as roster_dept,
           r.programme as roster_prog, r.academic_year as roster_year, r.semester as roster_sem,
           r.class_section as roster_section, r.is_hostel_resident as roster_hostel
    FROM users u
    LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
    WHERE u.student_qr_token = ?
  `).get(cleanToken) as Record<string, unknown> | undefined;

  if (!stu) {
    const isGatePassMatch = db.prepare(`SELECT id FROM gate_passes WHERE qr_token = ?`).get(cleanToken);
    if (isGatePassMatch) {
      res.status(400).json({
        error: 'This is a Gate Pass QR token, not a Student ID QR. Switch to Verify Exit or Verify Return to process a Gate Pass.',
      });
      return;
    }
    res.status(404).json({ error: 'Invalid Student ID QR code: no matching student account exists in the system.' });
    return;
  }

  const studentUserId = String(stu.id);
  const isStudentActive = String(stu.base_role) === 'Student' && Number(stu.is_active) === 1 && Number(stu.is_fictional_legacy) === 0;
  const studentName = stu.roster_name ? String(stu.roster_name) : String(stu.full_name);
  const rollNumber = stu.roll_number ? String(stu.roll_number) : (stu.institutional_id ? String(stu.institutional_id) : String(stu.login_id));
  const department = stu.roster_dept ? String(stu.roster_dept) : String(stu.department || 'Unassigned');
  const programme = stu.roster_prog ? String(stu.roster_prog) : (stu.programme ? String(stu.programme) : department);
  const academicYear = stu.roster_year ? String(stu.roster_year) : (stu.academic_year ? String(stu.academic_year) : 'Not assigned');
  const semester = stu.roster_sem ? String(stu.roster_sem) : (stu.semester ? String(stu.semester) : null);
  const classSection = stu.roster_section ? String(stu.roster_section) : (stu.class_section ? String(stu.class_section) : 'Not assigned');
  const isHostelResident = stu.roster_id ? Boolean(stu.roster_hostel) : Boolean(stu.is_hostel_resident);

  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);

  let verificationStatus = 'INVALID';
  let statusMessage = '';
  let eligibleForEntry = false;
  let presence: CampusPresenceCheck = {
    eligibleForEntry: false,
    presenceStatus: 'ELIGIBLE_FOR_ENTRY',
    message: '',
    lastEntry: null,
    openExitPass: null,
  };

  if (studentUserId === user.id) {
    verificationStatus = 'SELF_BLOCKED';
    statusMessage = 'Students cannot self-confirm their own campus entry.';
  } else if (!isStudentActive) {
    verificationStatus = 'ACCOUNT_INACTIVE';
    statusMessage = 'Student account is deactivated or legacy and cannot be verified for campus entry.';
  } else {
    presence = evaluateStudentCampusPresence(studentUserId, getLocalDateStr());
    eligibleForEntry = presence.eligibleForEntry;
    verificationStatus = presence.eligibleForEntry ? 'VALID_FOR_ENTRY' : presence.presenceStatus;
    statusMessage = presence.message;
  }

  res.json({
    found: true,
    verificationStatus,
    statusMessage,
    eligibleForEntry,
    presenceStatus: presence.presenceStatus,
    blockedByGeofence: geoBlock.blocked,
    geofenceBlockReason: geoBlock.reason,
    geoResult: geoEval,
    student: {
      userId: studentUserId,
      rosterId: stu.roster_id ? String(stu.roster_id) : null,
      fullName: studentName,
      rollNumber,
      department,
      programme,
      academicYear,
      semester,
      classSection,
      isHostelResident,
      isActive: isStudentActive,
      profilePhoto: stu.profile_photo ? String(stu.profile_photo) : null,
    },
    lastEntry: presence.lastEntry,
    openExitPass: presence.openExitPass,
  });
});

operationsRouter.post('/gate-passes/verify-entry-qr', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'Only authorised Security Personnel or Gate Staff can record student campus entry.' });
    return;
  }

  const { qrToken, latitude, longitude, geoUnavailableReason, notes } = req.body ?? {};
  const cleanToken = typeof qrToken === 'string' ? qrToken.trim() : '';
  if (!cleanToken) {
    res.status(400).json({ error: 'A valid Student ID QR token is required.' });
    return;
  }
  if (cleanToken.startsWith('DS-GP-')) {
    res.status(400).json({
      error: 'This is a Gate Pass QR token, not a Student ID QR. Switch to Verify Exit or Verify Return to process a Gate Pass.',
    });
    return;
  }

  const stu = db.prepare(`
    SELECT u.id, u.login_id, u.full_name, u.base_role, u.institutional_id, u.department, u.programme,
           u.academic_year, u.class_section, u.is_active, u.is_fictional_legacy,
           r.id as roster_id, r.full_name as roster_name, r.roll_number, r.department as roster_dept,
           r.academic_year as roster_year, r.class_section as roster_section
    FROM users u
    LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
    WHERE u.student_qr_token = ?
  `).get(cleanToken) as Record<string, unknown> | undefined;

  if (!stu) {
    const isGatePassMatch = db.prepare(`SELECT id FROM gate_passes WHERE qr_token = ?`).get(cleanToken);
    if (isGatePassMatch) {
      res.status(400).json({
        error: 'This is a Gate Pass QR token, not a Student ID QR. Switch to Verify Exit or Verify Return to process a Gate Pass.',
      });
      return;
    }
    res.status(404).json({ error: 'Invalid Student ID QR code: no matching student account exists in the system.' });
    return;
  }

  const studentUserId = String(stu.id);
  if (studentUserId === user.id) {
    res.status(403).json({ error: 'Students cannot self-confirm their own campus entry.' });
    return;
  }
  if (String(stu.base_role) !== 'Student' || Number(stu.is_active) !== 1 || Number(stu.is_fictional_legacy) !== 0) {
    res.status(403).json({ error: 'Student account is inactive or ineligible for campus entry verification.' });
    return;
  }

  const now = new Date();
  const todayDate = getLocalDateStr(now);
  const nowTime = getLocalTimeStr(now);
  const nowIso = now.toISOString();

  const presence = evaluateStudentCampusPresence(studentUserId, todayDate);
  if (!presence.eligibleForEntry) {
    res.status(409).json({
      error: presence.message,
      presenceStatus: presence.presenceStatus,
    });
    return;
  }

  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);
  if (geoBlock.blocked) {
    res.status(403).json({
      error: geoBlock.reason,
      geoResult: geoEval,
    });
    return;
  }

  const studentName = stu.roster_name ? String(stu.roster_name) : String(stu.full_name);
  const rollNumber = stu.roll_number ? String(stu.roll_number) : (stu.institutional_id ? String(stu.institutional_id) : String(stu.login_id));
  const department = stu.roster_dept ? String(stu.roster_dept) : String(stu.department || 'Unassigned');
  const academicYear = stu.roster_year ? String(stu.roster_year) : (stu.academic_year ? String(stu.academic_year) : null);
  const classSection = stu.roster_section ? String(stu.roster_section) : (stu.class_section ? String(stu.class_section) : null);
  const cleanNotes = typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 240) : 'Normal campus arrival verified via Student ID QR.';
  const entryId = `ENT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  db.prepare(`
    INSERT INTO campus_entry_logs (
      id, student_user_id, roster_id, student_name, roll_number, department, academic_year, class_section,
      operation_type, entry_date, entry_time, verification_result, verification_method,
      geo_state, geo_verified, geo_status, latitude, longitude, distance_meters,
      recorded_by, recorded_by_name, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Entry', ?, ?, 'Verified', 'Student ID QR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entryId,
    studentUserId,
    stu.roster_id ? String(stu.roster_id) : null,
    studentName,
    rollNumber,
    department,
    academicYear,
    classSection,
    todayDate,
    nowTime,
    geoEval.geoState,
    geoEval.geoVerified ? 1 : 0,
    geoEval.geoStatus,
    geoEval.latitude,
    geoEval.longitude,
    geoEval.distanceMeters,
    user.id,
    user.fullName,
    cleanNotes,
    nowIso
  );

  createNotification(
    studentUserId,
    'Campus Entry Verified',
    `Security (${user.fullName}) recorded your campus arrival via Student ID QR on ${todayDate} at ${nowTime}. Geo-fence status: ${geoEval.geoStatus}.`,
    'gate-pass',
    entryId
  );
  logAudit(
    user.id,
    user.fullName,
    'QR_VERIFY_CAMPUS_ENTRY',
    'campus_entry_logs',
    entryId,
    null,
    {
      studentUserId,
      studentName,
      rollNumber,
      entryDate: todayDate,
      entryTime: nowTime,
      geoStatus: geoEval.geoStatus,
      geoVerified: geoEval.geoVerified,
      distanceMeters: geoEval.distanceMeters,
    },
    user.baseRole,
    'Gate Pass',
    department
  );
  logActivity(
    user.id,
    user.fullName,
    user.baseRole,
    'QR Verified Student Campus Entry',
    'Gate Pass',
    entryId,
    { studentName, rollNumber, entryDate: todayDate, entryTime: nowTime, geoStatus: geoEval.geoStatus },
    department
  );

  res.status(201).json({
    ok: true,
    entryId,
    operationType: 'Entry',
    studentUserId,
    studentName,
    rollNumber,
    department,
    recordedDate: todayDate,
    recordedTime: nowTime,
    verificationResult: 'Verified',
    geoResult: geoEval,
  });
});

operationsRouter.post('/gate-passes/inspect-qr', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'Only authorised Security Personnel or Gate Staff can inspect Gate Pass QR codes.' });
    return;
  }

  syncExpiredGatePasses();

  const { qrToken, latitude, longitude, geoUnavailableReason } = req.body ?? {};
  const cleanToken = typeof qrToken === 'string' ? qrToken.trim() : '';
  if (!cleanToken) {
    res.status(400).json({ error: 'A valid Gate Pass QR token is required.' });
    return;
  }
  if (cleanToken.startsWith('DS-ID-')) {
    res.status(400).json({
      error: 'This is a Student ID QR token for normal campus arrival, not an approved Gate Pass QR. Switch to Verify Entry to record arrival, or scan the student\'s approved Gate Pass QR for Exit/Return.',
    });
    return;
  }

  const gp = db.prepare(`
    SELECT g.*, rev.full_name as reviewer_name, dep.full_name as departure_recorder_name, ret.full_name as return_recorder_name
    FROM gate_passes g
    LEFT JOIN users rev ON rev.id = g.reviewed_by
    LEFT JOIN users dep ON dep.id = g.departure_recorded_by
    LEFT JOIN users ret ON ret.id = g.return_recorded_by
    WHERE g.qr_token = ?
  `).get(cleanToken) as Record<string, unknown> | undefined;

  if (!gp) {
    const isStudentQrMatch = db.prepare(`SELECT id FROM users WHERE student_qr_token = ?`).get(cleanToken);
    if (isStudentQrMatch) {
      res.status(400).json({
        error: 'This is a Student ID QR token for normal campus arrival, not an approved Gate Pass QR. Switch to Verify Entry for arrival.',
      });
      return;
    }
    res.status(404).json({ error: 'Invalid QR code: no matching Gate Pass exists in the system.' });
    return;
  }

  const txRows = db.prepare(`SELECT * FROM gate_pass_transactions WHERE gate_pass_id = ? ORDER BY id DESC`).all(String(gp.id)) as Array<Record<string, unknown>>;
  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);

  const status = String(gp.status);
  let verificationStatus = 'INVALID';
  let statusMessage = '';
  let validForExit = false;
  let validForReturn = false;
  let recommendedAction: 'EXIT' | 'RETURN' | 'NONE' = 'NONE';

  if (status === 'Pending') {
    verificationStatus = 'PENDING';
    statusMessage = 'This gate pass is still Pending approval and cannot be used at the gate.';
  } else if (status === 'Rejected') {
    verificationStatus = 'REJECTED';
    statusMessage = 'This gate pass was Rejected and cannot be used for gate exit or return.';
  } else if (status === 'Cancelled') {
    verificationStatus = 'CANCELLED';
    statusMessage = 'This gate pass was Cancelled and cannot be used at the gate.';
  } else if (status === 'Expired') {
    verificationStatus = 'EXPIRED';
    statusMessage = 'This gate pass has Expired (authorised leaving date passed without exit).';
  } else if (status === 'Completed' || (gp.actual_departure_time && gp.actual_return_time)) {
    verificationStatus = 'COMPLETED';
    statusMessage = 'This gate pass is Completed (exit and return have already been verified).';
  } else if (status === 'Approved') {
    if (!gp.actual_departure_time) {
      verificationStatus = 'VALID_FOR_EXIT';
      validForExit = true;
      recommendedAction = 'EXIT';
      statusMessage = 'Valid Approved Gate Pass — authorised for Gate Exit verification.';
    } else if (!gp.actual_return_time) {
      verificationStatus = 'VALID_FOR_RETURN';
      validForReturn = true;
      recommendedAction = 'RETURN';
      statusMessage = 'Student exit already logged — authorised for Gate Return verification.';
    }
  }

  res.json({
    found: true,
    verificationStatus,
    statusMessage,
    validForExit,
    validForReturn,
    recommendedAction,
    blockedByGeofence: geoBlock.blocked,
    geofenceBlockReason: geoBlock.reason,
    geoResult: geoEval,
    pass: mapGatePassRow(gp, txRows, status === 'Approved'),
  });
});

operationsRouter.post('/gate-passes/verify-qr', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'Only authorised Security Personnel or Gate Staff can verify Gate Pass QR codes.' });
    return;
  }

  syncExpiredGatePasses();

  const { qrToken, action, latitude, longitude, geoUnavailableReason, recordedDate, recordedTime } = req.body ?? {};
  const cleanToken = typeof qrToken === 'string' ? qrToken.trim() : '';
  const txAction = action === 'RETURN' ? 'RETURN' : action === 'EXIT' ? 'EXIT' : null;
  if (!cleanToken || !txAction) {
    res.status(400).json({ error: 'A valid Gate Pass QR token and transaction type (EXIT or RETURN) are required.' });
    return;
  }
  if (cleanToken.startsWith('DS-ID-')) {
    res.status(400).json({
      error: 'This is a Student ID QR token for normal campus arrival, not an approved Gate Pass QR. Switch to Verify Entry for arrival.',
    });
    return;
  }

  const gp = db.prepare('SELECT * FROM gate_passes WHERE qr_token = ?').get(cleanToken) as Record<string, unknown> | undefined;
  if (!gp) {
    const isStudentQrMatch = db.prepare(`SELECT id FROM users WHERE student_qr_token = ?`).get(cleanToken);
    if (isStudentQrMatch) {
      res.status(400).json({
        error: 'This is a Student ID QR token for normal campus arrival, not an approved Gate Pass QR. Switch to Verify Entry for arrival.',
      });
      return;
    }
    res.status(404).json({ error: 'Invalid QR code: no matching Gate Pass exists in the system.' });
    return;
  }
  if (String(gp.student_user_id) === user.id) {
    res.status(403).json({ error: 'Students cannot self-confirm their own gate exit or return.' });
    return;
  }

  const status = String(gp.status);
  if (status !== 'Approved') {
    res.status(400).json({ error: `Gate pass status is "${status}" and cannot be used for ${txAction.toLowerCase()} verification.` });
    return;
  }

  const todayDate = getLocalDateStr();
  const leavingDate = gp.leaving_date ? String(gp.leaving_date) : String(gp.created_at).slice(0, 10);
  if (txAction === 'EXIT' && !gp.actual_departure_time && leavingDate < todayDate) {
    res.status(400).json({ error: `Gate pass expired: authorised leaving date (${leavingDate}) has already passed.` });
    return;
  }

  if (txAction === 'EXIT' && gp.actual_departure_time) {
    res.status(409).json({
      error: `Gate exit already recorded on ${gp.actual_departure_date || leavingDate} at ${gp.actual_departure_time}. Duplicate exit verification is blocked.`,
    });
    return;
  }
  if (txAction === 'RETURN') {
    if (!gp.actual_departure_time) {
      res.status(400).json({ error: 'Gate exit must be verified before recording a gate return.' });
      return;
    }
    if (gp.actual_return_time) {
      res.status(409).json({
        error: `Gate return already recorded on ${gp.actual_return_date || todayDate} at ${gp.actual_return_time}. Duplicate return verification is blocked.`,
      });
      return;
    }
  }

  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);
  if (geoBlock.blocked) {
    res.status(403).json({
      error: geoBlock.reason,
      geoResult: geoEval,
    });
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const finalDate = typeof recordedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(recordedDate.trim()) ? recordedDate.trim() : getLocalDateStr(now);
  const parsedRecTime = typeof recordedTime === 'string' ? normalizeTimeStr(recordedTime) : '';
  const finalTime = parsedRecTime || getLocalTimeStr(now);
  const actualScanErr = validateActualDateTime({
    date: finalDate,
    time: finalTime,
    label: txAction === 'RETURN' ? 'Actual gate return' : 'Actual gate exit',
    referenceDate: txAction === 'RETURN' ? (gp.actual_departure_date || leavingDate) : undefined,
    referenceTime: txAction === 'RETURN' ? gp.actual_departure_time : undefined,
    referenceLabel: 'exit',
    now: getNowKolkata(now),
  });
  if (actualScanErr) {
    res.status(400).json({ error: actualScanErr });
    return;
  }
  const passId = String(gp.id);

  db.exec('BEGIN');
  try {
    if (txAction === 'EXIT') {
      db.prepare(`
        UPDATE gate_passes
        SET actual_departure_date = ?, actual_departure_time = ?, departure_recorded_by = ?,
            departure_geo_status = ?, departure_geo_distance_m = ?
        WHERE id = ?
      `).run(finalDate, finalTime, user.id, geoEval.geoStatus, geoEval.distanceMeters, passId);
    } else {
      db.prepare(`
        UPDATE gate_passes
        SET actual_return_date = ?, actual_return_time = ?, return_recorded_by = ?,
            return_geo_status = ?, return_geo_distance_m = ?, status = 'Completed'
        WHERE id = ?
      `).run(finalDate, finalTime, user.id, geoEval.geoStatus, geoEval.distanceMeters, passId);
    }

    insertGatePassTransaction({
      gatePassId: passId,
      action: txAction,
      recordedDate: finalDate,
      recordedTime: finalTime,
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'QR',
      geoStatus: geoEval.geoStatus,
      latitude: geoEval.latitude,
      longitude: geoEval.longitude,
      distanceMeters: geoEval.distanceMeters,
      details: txAction === 'RETURN' ? 'Return verified via QR; gate pass marked Completed.' : 'Exit verified via QR.',
      createdAt: nowIso,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(gp.student_user_id),
    txAction === 'EXIT' ? 'Gate Exit Verified (QR)' : 'Gate Return Verified · Pass Completed',
    `Security (${user.fullName}) verified your ${txAction === 'EXIT' ? 'exit' : 'return'} via QR on ${finalDate} at ${finalTime}. Geo-fence status: ${geoEval.geoStatus}.`,
    'gate-pass',
    passId
  );
  logAudit(
    user.id,
    user.fullName,
    txAction === 'EXIT' ? 'QR_VERIFY_GATE_EXIT' : 'QR_VERIFY_GATE_RETURN',
    'gate_passes',
    passId,
    null,
    { action: txAction, recordedDate: finalDate, recordedTime: finalTime, geoStatus: geoEval.geoStatus, geoVerified: geoEval.geoVerified, distanceMeters: geoEval.distanceMeters, nextStatus: txAction === 'RETURN' ? 'Completed' : 'Approved' },
    user.baseRole,
    'Gate Pass',
    String(gp.department)
  );
  logActivity(
    user.id,
    user.fullName,
    user.baseRole,
    `QR Verified Gate ${txAction === 'EXIT' ? 'Exit' : 'Return'}`,
    'Gate Pass',
    passId,
    { recordedDate: finalDate, recordedTime: finalTime, geoStatus: geoEval.geoStatus },
    String(gp.department)
  );

  res.json({
    ok: true,
    passId,
    action: txAction,
    nextStatus: txAction === 'RETURN' ? 'Completed' : 'Approved',
    studentName: String(gp.student_name),
    rollNumber: String(gp.roll_number),
    department: String(gp.department),
    recordedDate: finalDate,
    recordedTime: finalTime,
    geoResult: geoEval,
  });
});

operationsRouter.patch('/gate-passes/:id/departure', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'You do not have permission to verify and record actual gate departure time.' });
    return;
  }
  syncExpiredGatePasses();

  const id = String(req.params.id);
  const { actualDepartureTime, actualDepartureDate, latitude, longitude, geoUnavailableReason } = req.body ?? {};
  const nowObj = new Date();
  const parsedDepTime = typeof actualDepartureTime === 'string' ? normalizeTimeStr(actualDepartureTime) : '';
  const finalTime = parsedDepTime || getLocalTimeStr(nowObj);
  const finalDate = typeof actualDepartureDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(actualDepartureDate.trim()) ? actualDepartureDate.trim() : getLocalDateStr(nowObj);

  const gp = db.prepare('SELECT * FROM gate_passes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!gp) {
    res.status(404).json({ error: 'Gate pass not found.' });
    return;
  }
  if (gp.status !== 'Approved') {
    res.status(400).json({ error: `Gate pass is "${String(gp.status)}" and cannot have exit recorded.` });
    return;
  }
  if (gp.actual_departure_time) {
    res.status(409).json({ error: 'Actual exit has already been recorded for this gate pass.' });
    return;
  }
  const actualDepErr = validateActualDateTime({
    date: finalDate,
    time: finalTime,
    label: 'Actual gate departure',
    now: getNowKolkata(nowObj),
  });
  if (actualDepErr) {
    res.status(400).json({ error: actualDepErr });
    return;
  }

  const nowIso = nowObj.toISOString();
  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);
  if (geoBlock.blocked) {
    res.status(403).json({ error: geoBlock.reason, geoResult: geoEval });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE gate_passes
      SET actual_departure_date = ?, actual_departure_time = ?, departure_recorded_by = ?,
          departure_geo_status = ?, departure_geo_distance_m = ?
      WHERE id = ?
    `).run(finalDate, finalTime, user.id, geoEval.geoStatus, geoEval.distanceMeters, id);

    insertGatePassTransaction({
      gatePassId: id,
      action: 'EXIT',
      recordedDate: finalDate,
      recordedTime: finalTime,
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'Manual',
      geoStatus: geoEval.geoStatus,
      latitude: geoEval.latitude,
      longitude: geoEval.longitude,
      distanceMeters: geoEval.distanceMeters,
      details: 'Exit logged via authorised gate desk fallback.',
      createdAt: nowIso,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(gp.student_user_id),
    'Gate Exit Verified',
    `Security (${user.fullName}) recorded your gate exit on ${finalDate} at ${finalTime}. Geo-fence status: ${geoEval.geoStatus}.`,
    'gate-pass',
    id
  );
  logAudit(user.id, user.fullName, 'RECORD_GATE_DEPARTURE', 'gate_passes', id, { actualDepartureTime: gp.actual_departure_time }, { actualDepartureDate: finalDate, actualDepartureTime: finalTime, geoStatus: geoEval.geoStatus }, user.baseRole, 'Gate Pass', String(gp.department));
  logActivity(user.id, user.fullName, user.baseRole, 'Gate Pass Verification & Departure', 'Gate Pass', id, { actualDepartureDate: finalDate, actualDepartureTime: finalTime }, String(gp.department));
  res.json({ ok: true, geoResult: geoEval });
});

operationsRouter.patch('/gate-passes/:id/return', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canRecordGateTimes(user)) {
    res.status(403).json({ error: 'You do not have permission to record actual gate return/entry time.' });
    return;
  }
  syncExpiredGatePasses();

  const id = String(req.params.id);
  const { actualReturnTime, actualReturnDate, latitude, longitude, geoUnavailableReason } = req.body ?? {};
  const nowObj = new Date();
  const parsedRetTime = typeof actualReturnTime === 'string' ? normalizeTimeStr(actualReturnTime) : '';
  const finalTime = parsedRetTime || getLocalTimeStr(nowObj);
  const finalDate = typeof actualReturnDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(actualReturnDate.trim()) ? actualReturnDate.trim() : getLocalDateStr(nowObj);

  const gp = db.prepare('SELECT * FROM gate_passes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!gp) {
    res.status(404).json({ error: 'Gate pass not found.' });
    return;
  }
  if (gp.status !== 'Approved') {
    res.status(400).json({ error: `Gate pass is "${String(gp.status)}" and cannot have return recorded.` });
    return;
  }
  if (!gp.actual_departure_time) {
    res.status(400).json({ error: 'Gate exit must be verified before recording return.' });
    return;
  }
  if (gp.actual_return_time) {
    res.status(409).json({ error: 'Actual return has already been recorded for this gate pass.' });
    return;
  }
  const actualRetErr = validateActualDateTime({
    date: finalDate,
    time: finalTime,
    label: 'Actual gate return',
    referenceDate: gp.actual_departure_date || gp.leaving_date,
    referenceTime: gp.actual_departure_time,
    referenceLabel: 'departure',
    now: getNowKolkata(nowObj),
  });
  if (actualRetErr) {
    res.status(400).json({ error: actualRetErr });
    return;
  }

  const nowIso = nowObj.toISOString();
  const geoEval = evaluateGeofence(latitude, longitude, typeof geoUnavailableReason === 'string' ? geoUnavailableReason : undefined);
  const geoBlock = isGeofenceBlocked(geoEval);
  if (geoBlock.blocked) {
    res.status(403).json({ error: geoBlock.reason, geoResult: geoEval });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE gate_passes
      SET actual_return_date = ?, actual_return_time = ?, return_recorded_by = ?,
          return_geo_status = ?, return_geo_distance_m = ?, status = 'Completed'
      WHERE id = ?
    `).run(finalDate, finalTime, user.id, geoEval.geoStatus, geoEval.distanceMeters, id);

    insertGatePassTransaction({
      gatePassId: id,
      action: 'RETURN',
      recordedDate: finalDate,
      recordedTime: finalTime,
      recordedBy: user.id,
      recordedByName: user.fullName,
      verificationMethod: 'Manual',
      geoStatus: geoEval.geoStatus,
      latitude: geoEval.latitude,
      longitude: geoEval.longitude,
      distanceMeters: geoEval.distanceMeters,
      details: 'Return logged via authorised gate desk fallback; gate pass marked Completed.',
      createdAt: nowIso,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(gp.student_user_id),
    'Gate Return Verified · Pass Completed',
    `Security (${user.fullName}) recorded your gate return on ${finalDate} at ${finalTime}. Geo-fence status: ${geoEval.geoStatus}.`,
    'gate-pass',
    id
  );
  logAudit(user.id, user.fullName, 'RECORD_GATE_RETURN', 'gate_passes', id, { actualReturnTime: gp.actual_return_time }, { actualReturnDate: finalDate, actualReturnTime: finalTime, geoStatus: geoEval.geoStatus, nextStatus: 'Completed' }, user.baseRole, 'Gate Pass', String(gp.department));
  logActivity(user.id, user.fullName, user.baseRole, 'Gate Pass Return Entry', 'Gate Pass', id, { actualReturnDate: finalDate, actualReturnTime: finalTime }, String(gp.department));
  res.json({ ok: true, nextStatus: 'Completed', geoResult: geoEval });
});

// ==========================================
// 5. CLASSROOM & LAB MANAGEMENT + HALL BOOKING
// ==========================================

export function findOverlappingBooking(
  facilityKind: string,
  facilityId: string,
  bookingDate: string,
  startTime: string,
  endTime: string,
  excludeBookingId?: string
): Record<string, unknown> | undefined {
  const cleanStart = normalizeTimeStr(startTime) || startTime;
  const cleanEnd = normalizeTimeStr(endTime) || endTime;
  const cleanDate = bookingDate.trim();
  return db.prepare(`
    SELECT id, purpose, start_time, end_time, status, requested_by_name
    FROM facility_bookings
    WHERE facility_kind = ? AND facility_id = ? AND booking_date = ?
      AND status IN ('Pending', 'Approved')
      AND start_time < ? AND end_time > ?
      ${excludeBookingId ? 'AND id != ?' : ''}
    LIMIT 1
  `).get(
    ...(excludeBookingId
      ? [facilityKind, facilityId, cleanDate, cleanEnd, cleanStart, excludeBookingId]
      : [facilityKind, facilityId, cleanDate, cleanEnd, cleanStart])
  ) as Record<string, unknown> | undefined;
}

export function findOverlappingBookingAcrossRange(
  facilityKind: string,
  facilityId: string,
  startDate: string,
  endDate: string,
  startTime: string,
  endTime: string,
  excludeBookingId?: string
): (Record<string, unknown> & { conflict_date: string }) | undefined {
  const sDate = startDate.trim();
  const eDate = endDate && isValidDateStr(endDate.trim()) ? endDate.trim() : sDate;
  if (!isValidDateStr(sDate) || eDate < sDate) {
    const single = findOverlappingBooking(facilityKind, facilityId, sDate, startTime, endTime, excludeBookingId);
    return single ? { ...single, conflict_date: sDate } : undefined;
  }
  // Check up to 31 consecutive days to guard against runaway date ranges
  let cursor = sDate;
  for (let i = 0; i < 31 && cursor <= eDate; i++) {
    const hit = findOverlappingBooking(facilityKind, facilityId, cursor, startTime, endTime, excludeBookingId);
    if (hit) {
      return { ...hit, conflict_date: cursor };
    }
    cursor = addDaysToDateStr(cursor, 1);
  }
  return undefined;
}

operationsRouter.get('/rooms', requireAuth, (req: AuthedRequest, res: Response) => {
  if (!canAccessModule(req.authUser!, 'classroom-lab')) {
    res.status(403).json({ error: 'Not authorised to access Classroom & Lab Management.' });
    return;
  }
  const { date, startTime, endTime, roomType } = req.query;
  const requestedRoomType =
    typeof roomType === 'string' && roomType.trim()
      ? roomType.trim() === 'Lab'
        ? 'Laboratory'
        : roomType.trim()
      : null;

  let sql = 'SELECT * FROM campus_rooms WHERE 1=1';
  const sqlParams: string[] = [];
  if (requestedRoomType === 'Classroom') {
    sql += ` AND room_type = 'Classroom'`;
  } else if (requestedRoomType === 'Laboratory') {
    sql += ` AND room_type IN ('Laboratory', 'Lab')`;
  } else {
    sql += ` AND room_type IN ('Classroom', 'Laboratory', 'Lab')`;
  }
  sql += ' ORDER BY block ASC, room_type ASC, id ASC';

  const rows = db.prepare(sql).all(...sqlParams) as Array<Record<string, unknown>>;

  const rooms = rows.map((r) => {
    let slotAvailable = Boolean(r.is_available) && Boolean(r.is_active);
    let conflictNote: string | null = null;

    if (slotAvailable && typeof date === 'string' && date && typeof startTime === 'string' && startTime && typeof endTime === 'string' && endTime) {
      const conflict = findOverlappingBooking('Room', String(r.id), date, startTime, endTime);
      if (conflict) {
        slotAvailable = false;
        conflictNote = `Booked (${conflict.start_time}–${conflict.end_time}) · ${conflict.status}`;
      }
    }

    const displayName = r.display_name ? String(r.display_name) : String(r.room_name);
    const originalName = r.original_name ? String(r.original_name) : String(r.room_name);
    const rawCap = r.capacity !== null && r.capacity !== undefined ? Number(r.capacity) : null;
    const normalizedRoomType = String(r.room_type) === 'Lab' ? 'Laboratory' : String(r.room_type);

    return {
      id: String(r.id),
      roomName: displayName,
      displayName,
      originalName,
      roomType: normalizedRoomType,
      block: String(r.block),
      floor: r.floor ? String(r.floor) : null,
      location: r.location ? String(r.location) : String(r.block),
      capacity: rawCap,
      capacityVerified: Boolean(r.capacity_verified) && rawCap !== null,
      isProvisionalCapacity: Boolean(r.is_provisional_capacity ?? 1) && !Boolean(r.capacity_verified),
      facilities: {
        wifi: String(r.wifi_status || 'Available'),
        projector: String(r.projector_status || 'Available'),
        smartBoard: String(r.smart_board_status || 'Not Available'),
      },
      description: r.description ? String(r.description) : null,
      isAvailable: Boolean(r.is_available),
      isActive: Boolean(r.is_active),
      slotAvailable,
      conflictNote,
      updatedAt: String(r.updated_at),
    };
  });

  res.json({ rooms, blocks: CAMPUS_BLOCKS });
});

operationsRouter.post('/rooms', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only authorised administrators can add rooms or laboratories.' });
    return;
  }
  const { roomName, originalName, displayName, roomType, block, floor, location, capacity, description, wifiStatus, projectorStatus, smartBoardStatus } = req.body ?? {};
  const normalizedType = roomType === 'Lab' ? 'Laboratory' : roomType;
  if (!roomName || !['Classroom', 'Laboratory'].includes(normalizedType) || !(CAMPUS_BLOCKS as readonly string[]).includes(block)) {
    res.status(400).json({ error: 'Room name, valid room type (Classroom or Laboratory), and valid campus block are required.' });
    return;
  }
  const parsedCap = capacity !== null && capacity !== undefined && String(capacity).trim() !== '' && Number(capacity) > 0 ? Number(capacity) : 55;
  const isCustomVerified = capacity !== null && capacity !== undefined && String(capacity).trim() !== '' && Number(capacity) > 0;
  const resolvedDisplay = String(displayName || roomName).trim();
  const resolvedOriginal = String(originalName || roomName).trim();
  const id = `RM-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO campus_rooms (
      id, room_name, original_name, display_name, room_type, block, floor, location,
      capacity, capacity_verified, is_provisional_capacity, wifi_status, projector_status, smart_board_status,
      description, is_available, is_active, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
  `).run(
    id,
    resolvedDisplay,
    resolvedOriginal,
    resolvedDisplay,
    normalizedType,
    String(block),
    floor ? String(floor).trim() : null,
    location ? String(location).trim() : String(block),
    parsedCap,
    isCustomVerified ? 1 : 0,
    isCustomVerified ? 0 : 1,
    wifiStatus === 'Not Available' ? 'Not Available' : 'Available',
    projectorStatus === 'Not Available' ? 'Not Available' : 'Available',
    smartBoardStatus === 'Available' ? 'Available' : 'Not Available',
    description ? String(description).trim() : null,
    now
  );
  logAudit(user.id, user.fullName, 'ADD_CAMPUS_ROOM', 'campus_rooms', id, null, { roomName: resolvedDisplay, roomType: normalizedType, block });
  res.status(201).json({ id });
});

operationsRouter.patch('/rooms/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Not authorised to modify room details.' });
    return;
  }
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM campus_rooms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  const { roomName, originalName, displayName, roomType, block, floor, location, capacity, capacityVerified, description, isAvailable, isActive, wifiStatus, projectorStatus, smartBoardStatus } = req.body ?? {};
  const nextDisplay = displayName ? String(displayName).trim() : roomName ? String(roomName).trim() : String(existing.display_name || existing.room_name);
  const nextOriginal = originalName ? String(originalName).trim() : String(existing.original_name || existing.room_name);
  const rawType = roomType ? String(roomType) : String(existing.room_type);
  const normalizedType = rawType === 'Lab' ? 'Laboratory' : rawType;
  if (!['Classroom', 'Laboratory'].includes(normalizedType)) {
    res.status(400).json({ error: 'Room type must be Classroom or Laboratory.' });
    return;
  }
  const nextCap =
    capacity !== undefined
      ? (capacity !== null && String(capacity).trim() !== '' && Number(capacity) > 0 ? Number(capacity) : null)
      : (existing.capacity !== null && existing.capacity !== undefined ? Number(existing.capacity) : null);
  const nextCapVerified =
    typeof capacityVerified === 'boolean'
      ? (capacityVerified && nextCap !== null ? 1 : 0)
      : capacity !== undefined && nextCap !== null && Number(capacity) !== Number(existing.capacity)
        ? 1
        : Number(existing.capacity_verified || 0);
  const nextProvisional = nextCapVerified === 1 ? 0 : 1;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE campus_rooms
    SET room_name = ?, original_name = ?, display_name = ?, room_type = ?, block = ?, floor = ?, location = ?,
        capacity = ?, capacity_verified = ?, is_provisional_capacity = ?,
        wifi_status = ?, projector_status = ?, smart_board_status = ?,
        description = ?, is_available = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextDisplay,
    nextOriginal,
    nextDisplay,
    normalizedType,
    block ? String(block) : String(existing.block),
    floor !== undefined ? (floor ? String(floor) : null) : (existing.floor ? String(existing.floor) : null),
    location !== undefined ? (location ? String(location) : null) : (existing.location ? String(existing.location) : String(existing.block)),
    nextCap,
    nextCapVerified,
    nextProvisional,
    wifiStatus !== undefined ? (wifiStatus === 'Not Available' ? 'Not Available' : 'Available') : String(existing.wifi_status || 'Available'),
    projectorStatus !== undefined ? (projectorStatus === 'Not Available' ? 'Not Available' : 'Available') : String(existing.projector_status || 'Available'),
    smartBoardStatus !== undefined ? (smartBoardStatus === 'Available' ? 'Available' : 'Not Available') : String(existing.smart_board_status || 'Not Available'),
    description !== undefined ? (description ? String(description) : null) : (existing.description ? String(existing.description) : null),
    typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : Number(existing.is_available),
    typeof isActive === 'boolean' ? (isActive ? 1 : 0) : Number(existing.is_active),
    now,
    id
  );
  logAudit(user.id, user.fullName, 'UPDATE_CAMPUS_ROOM', 'campus_rooms', id, existing, req.body);
  res.json({ ok: true });
});

operationsRouter.get('/halls', requireAuth, (req: AuthedRequest, res: Response) => {
  if (!canAccessModule(req.authUser!, 'hall-booking') && !canAccessModule(req.authUser!, 'classroom-lab') && !canAccessModule(req.authUser!, 'events-info')) {
    res.status(403).json({ error: 'Not authorised to access Hall Booking.' });
    return;
  }
  const { date, startTime, endTime } = req.query;
  const rows = db.prepare('SELECT * FROM campus_halls WHERE COALESCE(is_active, 1) = 1 ORDER BY id ASC').all() as Array<Record<string, unknown>>;

  const halls = rows.map((h) => {
    let slotAvailable = Boolean(h.is_available);
    let conflictNote: string | null = null;

    if (slotAvailable && typeof date === 'string' && date && typeof startTime === 'string' && startTime && typeof endTime === 'string' && endTime) {
      const conflict = findOverlappingBooking('Hall', String(h.id), date, startTime, endTime);
      if (conflict) {
        slotAvailable = false;
        conflictNote = `Reserved (${conflict.start_time}–${conflict.end_time}) · ${conflict.status}`;
      }
    }

    const displayName = h.display_name ? String(h.display_name) : String(h.hall_name);
    const originalName = h.original_name ? String(h.original_name) : String(h.hall_name);
    const rawCap = h.capacity !== null && h.capacity !== undefined ? Number(h.capacity) : null;
    const capMin = h.capacity_min !== null && h.capacity_min !== undefined ? Number(h.capacity_min) : rawCap;
    const capMax = h.capacity_max !== null && h.capacity_max !== undefined ? Number(h.capacity_max) : rawCap;
    const capacityLabel = h.capacity_label ? String(h.capacity_label) : (rawCap !== null ? rawCap.toLocaleString('en-IN') : null);

    return {
      id: String(h.id),
      hallName: displayName,
      displayName,
      originalName,
      hallType: String(h.hall_type),
      block: h.block ? String(h.block) : null,
      floor: h.floor ? String(h.floor) : null,
      location: h.location ? String(h.location) : (h.block ? String(h.block) : null),
      capacity: rawCap,
      capacityLabel,
      capacityMin: capMin,
      capacityMax: capMax,
      capacityVerified: Boolean(h.capacity_verified) && (rawCap !== null || Boolean(capacityLabel)),
      description: h.description ? String(h.description) : null,
      isAvailable: Boolean(h.is_available),
      isActive: h.is_active !== undefined ? Boolean(h.is_active) : true,
      slotAvailable,
      conflictNote,
      updatedAt: String(h.updated_at),
    };
  });

  res.json({ halls });
});

operationsRouter.patch('/halls/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin or Campus Administrator can edit hall metadata.' });
    return;
  }
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM campus_halls WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Hall not found.' });
    return;
  }
  const { block, floor, location, capacity, capacityLabel, description, isAvailable } = req.body ?? {};
  const nextCap =
    capacity !== undefined
      ? (capacity !== null && String(capacity).trim() !== '' && Number(capacity) > 0 ? Number(capacity) : null)
      : (existing.capacity !== null && existing.capacity !== undefined ? Number(existing.capacity) : null);
  const nextLabel =
    capacityLabel !== undefined
      ? (capacityLabel ? String(capacityLabel).trim() : null)
      : capacity !== undefined && nextCap !== null
        ? nextCap.toLocaleString('en-IN')
        : (existing.capacity_label ? String(existing.capacity_label) : null);
  const nextCapVerified = nextCap !== null || Boolean(nextLabel) ? 1 : 0;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE campus_halls SET block = ?, floor = ?, location = ?, capacity = ?, capacity_label = ?, capacity_verified = ?, description = ?, is_available = ?, updated_at = ?
    WHERE id = ?
  `).run(
    block !== undefined ? (block ? String(block) : null) : (existing.block ? String(existing.block) : null),
    floor !== undefined ? (floor ? String(floor) : null) : (existing.floor ? String(existing.floor) : null),
    location !== undefined ? (location ? String(location) : null) : (existing.location ? String(existing.location) : null),
    nextCap,
    nextLabel,
    nextCapVerified,
    description !== undefined ? (description ? String(description) : null) : (existing.description ? String(existing.description) : null),
    typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : Number(existing.is_available),
    now,
    id
  );
  logAudit(user.id, user.fullName, 'UPDATE_CAMPUS_HALL', 'campus_halls', id, existing, req.body);
  res.json({ ok: true });
});

operationsRouter.get('/bookings', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const { kind, roomType } = req.query;
  const canRoom = canAccessModule(user, 'classroom-lab');
  const canHall = canAccessModule(user, 'hall-booking');
  if (kind === 'Hall' && !canHall) {
    res.status(403).json({ error: 'Not authorised to access facility bookings.' });
    return;
  }
  if (kind === 'Room' && !canRoom) {
    res.status(403).json({ error: 'Not authorised to access facility bookings.' });
    return;
  }
  if (!canRoom && !canHall) {
    res.status(403).json({ error: 'Not authorised to access facility bookings.' });
    return;
  }

  const normalizedRoomType =
    typeof roomType === 'string' && roomType.trim()
      ? roomType.trim() === 'Lab'
        ? 'Laboratory'
        : roomType.trim()
      : null;

  let sql = `
    SELECT b.*, cr.room_type AS room_type
    FROM facility_bookings b
    LEFT JOIN campus_rooms cr ON (b.facility_kind = 'Room' AND cr.id = b.facility_id)
    WHERE 1=1
  `;
  const params: string[] = [];
  if (typeof kind === 'string' && ['Room', 'Hall'].includes(kind)) {
    sql += ` AND b.facility_kind = ?`;
    params.push(kind);
    if (kind === 'Room' && normalizedRoomType === 'Classroom') {
      sql += ` AND cr.room_type = 'Classroom'`;
    } else if (kind === 'Room' && normalizedRoomType === 'Laboratory') {
      sql += ` AND cr.room_type IN ('Laboratory', 'Lab')`;
    }
  } else {
    const allowedKinds: string[] = [];
    if (canRoom) allowedKinds.push('Room');
    if (canHall) allowedKinds.push('Hall');
    sql += ` AND b.facility_kind IN (${allowedKinds.map(() => '?').join(', ')})`;
    params.push(...allowedKinds);
  }
  sql += ` ORDER BY b.booking_date DESC, b.start_time ASC`;
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const histRows = db.prepare('SELECT * FROM facility_booking_history ORDER BY id DESC').all() as Array<Record<string, unknown>>;

  res.json({
    bookings: rows.map((b) => ({
      id: String(b.id),
      facilityKind: String(b.facility_kind),
      roomType:
        String(b.facility_kind) === 'Room' && b.room_type
          ? String(b.room_type) === 'Lab'
            ? 'Laboratory'
            : String(b.room_type)
          : null,
      facilityId: String(b.facility_id),
      facilityName: String(b.facility_name),
      bookingDate: String(b.booking_date),
      startTime: String(b.start_time),
      endTime: String(b.end_time),
      shift: b.shift ? String(b.shift) : null,
      purpose: String(b.purpose),
      department: String(b.department),
      status: String(b.status),
      requestedBy: String(b.requested_by),
      requestedByName: String(b.requested_by_name),
      approvedBy: b.approved_by ? String(b.approved_by) : null,
      approvedByName: b.approved_by_name ? String(b.approved_by_name) : null,
      createdAt: String(b.created_at),
      updatedAt: String(b.updated_at),
      history: histRows.filter((h) => h.booking_id === b.id).map((h) => ({
        id: Number(h.id),
        action: String(h.action),
        details: String(h.details),
        actorName: String(h.actor_name),
        createdAt: String(h.created_at),
      })),
    })),
  });
});

operationsRouter.post('/bookings', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const canBook =
    ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    hasPermission(user, 'booking.create') ||
    hasDesignation(user, 'Event Coordinator');

  if (!canBook) {
    res.status(403).json({ error: 'You do not have permission to create room or hall bookings.' });
    return;
  }

  const { facilityKind, facilityId, bookingDate, startTime, endTime, shift, purpose, department, academicCategory } = req.body ?? {};
  if (!['Room', 'Hall'].includes(facilityKind) || !facilityId || !bookingDate || !startTime || !endTime || !purpose) {
    res.status(400).json({ error: 'Facility, date, start time, end time, and purpose are required.' });
    return;
  }
  const cleanStartTime = normalizeTimeStr(startTime);
  const cleanEndTime = normalizeTimeStr(endTime);
  const bookingDateErr = validateStartEndSchedule({
    startDate: bookingDate,
    startTime,
    endDate: bookingDate,
    endTime,
    label: `${facilityKind} booking`,
    requireFutureStart: true,
    requireTimes: true,
  });
  if (bookingDateErr) {
    res.status(400).json({ error: bookingDateErr });
    return;
  }

  const requestedDeptRaw = typeof department === 'string' && department.trim()
    ? department.trim()
    : (user.department ?? 'Administration');
  const resolvedBookingScope = resolveCategoryAndProgramme(
    requestedDeptRaw,
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const deptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: resolvedBookingScope.academicCategory || (typeof academicCategory === 'string' ? academicCategory : null),
    programme: resolvedBookingScope.programme || requestedDeptRaw,
    allowAdministration: true,
  });
  if (deptAccessErr) {
    res.status(403).json({ error: deptAccessErr });
    return;
  }

  let facilityName = '';
  if (facilityKind === 'Room') {
    const r = db.prepare('SELECT room_name, display_name, is_active, is_available FROM campus_rooms WHERE id = ?').get(String(facilityId)) as Record<string, unknown> | undefined;
    if (!r || !r.is_active || !r.is_available) {
      res.status(400).json({ error: 'Selected classroom or laboratory is unavailable.' });
      return;
    }
    facilityName = String(r.display_name || r.room_name);
  } else {
    const h = db.prepare('SELECT hall_name, display_name, is_available FROM campus_halls WHERE id = ?').get(String(facilityId)) as Record<string, unknown> | undefined;
    if (!h || !h.is_available) {
      res.status(400).json({ error: 'Selected hall is unavailable.' });
      return;
    }
    facilityName = String(h.display_name || h.hall_name);
  }

  // Strict backend overlap prevention!
  const overlap = findOverlappingBooking(String(facilityKind), String(facilityId), String(bookingDate).trim(), cleanStartTime, cleanEndTime);
  if (overlap) {
    res.status(409).json({
      error: `Time overlap conflict: ${facilityName} is already ${String(overlap.status).toLowerCase()} for ${overlap.start_time}–${overlap.end_time} on ${bookingDate}.`,
    });
    return;
  }

  const id = `BK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const autoApprove = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const initialStatus = autoApprove ? 'Approved' : 'Pending';

  db.prepare(`
    INSERT INTO facility_bookings (
      id, facility_kind, facility_id, facility_name, booking_date, start_time, end_time, shift,
      purpose, department, status, requested_by, requested_by_name, approved_by, approved_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(facilityKind),
    String(facilityId),
    facilityName,
    String(bookingDate).trim(),
    cleanStartTime,
    cleanEndTime,
    shift ? String(shift) : null,
    String(purpose).trim(),
    resolvedBookingScope.programme || requestedDeptRaw,
    initialStatus,
    user.id,
    user.fullName,
    autoApprove ? user.id : null,
    autoApprove ? user.fullName : null,
    now,
    now
  );

  db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, 'Created', `Requested ${facilityName} on ${bookingDate} (${cleanStartTime}–${cleanEndTime}). Status: ${initialStatus}`, user.id, user.fullName, now);

  if (!autoApprove) {
    const approverIds = facilityKind === 'Hall' ? ['DEMO-CA-001'] : ['DEMO-CA-001', 'DEMO-HOD-001', 'DEMO-LAB-001'];
    for (const aid of approverIds) {
      createNotification(
        aid,
        `New ${facilityKind} Booking Request`,
        `${user.fullName} requested ${facilityName} on ${bookingDate} (${cleanStartTime}–${cleanEndTime}).`,
        facilityKind === 'Hall' ? 'hall-booking' : 'classroom-lab',
        id
      );
    }
  }

  logAudit(user.id, user.fullName, 'CREATE_BOOKING', 'facility_bookings', id, null, { facilityKind, facilityName, bookingDate: String(bookingDate).trim(), startTime: cleanStartTime, endTime: cleanEndTime });
  res.status(201).json({ id, status: initialStatus });
});

operationsRouter.patch('/bookings/:id/decide', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const { decision } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const booking = db.prepare('SELECT * FROM facility_bookings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const canApprove =
    ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole) ||
    (booking.facility_kind === 'Room' && user.baseRole === 'Lab Incharge');

  if (!canApprove) {
    res.status(403).json({ error: 'Not authorised to approve or reject facility bookings.' });
    return;
  }
  if (booking.requested_by === user.id && user.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Requesters cannot approve their own booking.' });
    return;
  }

  if (decision === 'Approved') {
    const overlap = findOverlappingBooking(
      String(booking.facility_kind),
      String(booking.facility_id),
      String(booking.booking_date),
      String(booking.start_time),
      String(booking.end_time),
      id
    );
    if (overlap) {
      res.status(409).json({ error: 'Cannot approve because an overlapping booking already exists.' });
      return;
    }
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE facility_bookings SET status = ?, approved_by = ?, approved_by_name = ?, updated_at = ? WHERE id = ?')
    .run(decision, user.id, user.fullName, now, id);
  db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, decision, `Booking ${decision.toLowerCase()} by ${user.fullName}`, user.id, user.fullName, now);

  createNotification(
    String(booking.requested_by),
    `${booking.facility_kind} Booking ${decision}`,
    `Your booking for ${booking.facility_name} on ${booking.booking_date} was ${decision.toLowerCase()}.`,
    booking.facility_kind === 'Hall' ? 'hall-booking' : 'classroom-lab',
    id
  );
  logAudit(user.id, user.fullName, 'DECIDE_BOOKING', 'facility_bookings', id, { status: booking.status }, { status: decision });
  res.json({ ok: true });
});

operationsRouter.patch('/bookings/:id/reschedule', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const { bookingDate, startTime, endTime, purpose } = req.body ?? {};
  const booking = db.prepare('SELECT * FROM facility_bookings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const canEdit = booking.requested_by === user.id || ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);
  if (!canEdit) {
    res.status(403).json({ error: 'Not authorised to reschedule this booking.' });
    return;
  }
  if (user.baseRole === 'HOD' && booking.requested_by !== user.id) {
    const existingScope = resolveCategoryAndProgramme(String(booking.department ?? ''), null);
    const deptErr = validateStaffDepartmentAccess({
      user,
      academicCategory: existingScope.academicCategory,
      programme: existingScope.programme || String(booking.department ?? ''),
      allowAdministration: true,
    });
    if (deptErr) {
      res.status(403).json({ error: deptErr });
      return;
    }
  }
  const nextDate = bookingDate ? String(bookingDate).trim() : String(booking.booking_date);
  const rawNextStart = startTime ? String(startTime) : String(booking.start_time);
  const rawNextEnd = endTime ? String(endTime) : String(booking.end_time);
  const nextStart = normalizeTimeStr(rawNextStart);
  const nextEnd = normalizeTimeStr(rawNextEnd);
  const isHistoricalCorrection =
    ['Super Admin', 'Campus Administrator'].includes(user.baseRole) &&
    String(booking.booking_date) < getNowKolkata().date &&
    nextDate === String(booking.booking_date);
  const rescheduleErr = validateStartEndSchedule({
    startDate: nextDate,
    startTime: rawNextStart,
    endDate: nextDate,
    endTime: rawNextEnd,
    label: 'Booking reschedule',
    requireFutureStart: !isHistoricalCorrection,
    requireTimes: true,
  });
  if (rescheduleErr) {
    res.status(400).json({ error: rescheduleErr });
    return;
  }

  const overlap = findOverlappingBooking(String(booking.facility_kind), String(booking.facility_id), nextDate, nextStart, nextEnd, id);
  if (overlap) {
    res.status(409).json({ error: `Overlap conflict on ${nextDate} (${overlap.start_time}–${overlap.end_time}).` });
    return;
  }

  const now = new Date().toISOString();
  const nextStatus = ['Super Admin', 'Campus Administrator'].includes(user.baseRole) ? String(booking.status) : 'Pending';
  db.prepare(`UPDATE facility_bookings SET booking_date = ?, start_time = ?, end_time = ?, purpose = ?, status = ?, updated_at = ? WHERE id = ?`)
    .run(nextDate, nextStart, nextEnd, purpose ? String(purpose).trim() : String(booking.purpose), nextStatus, now, id);
  db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Rescheduled', ?, ?, ?, ?)`)
    .run(id, `Rescheduled from ${booking.booking_date} ${booking.start_time}–${booking.end_time} to ${nextDate} ${nextStart}–${nextEnd}`, user.id, user.fullName, now);

  createNotification(
    String(booking.requested_by),
    'Booking Rescheduled',
    `${booking.facility_name} booking updated to ${nextDate} (${nextStart}–${nextEnd}).`,
    booking.facility_kind === 'Hall' ? 'hall-booking' : 'classroom-lab',
    id
  );
  logAudit(user.id, user.fullName, 'RESCHEDULE_BOOKING', 'facility_bookings', id, {
    bookingDate: booking.booking_date,
    startTime: booking.start_time,
    endTime: booking.end_time,
  }, { bookingDate: nextDate, startTime: nextStart, endTime: nextEnd });
  res.json({ ok: true, status: nextStatus });
});

operationsRouter.patch('/bookings/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const id = String(req.params.id);
  const booking = db.prepare('SELECT * FROM facility_bookings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const canCancel = booking.requested_by === user.id || ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);
  if (!canCancel) {
    res.status(403).json({ error: 'Not authorised to cancel this booking.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`UPDATE facility_bookings SET status = 'Cancelled', updated_at = ? WHERE id = ?`).run(now, id);
  db.prepare(`INSERT INTO facility_booking_history (booking_id, action, details, actor_id, actor_name, created_at) VALUES (?, 'Cancelled', ?, ?, ?, ?)`)
    .run(id, `Cancelled by ${user.fullName}`, user.id, user.fullName, now);
  logAudit(user.id, user.fullName, 'CANCEL_BOOKING', 'facility_bookings', id, { status: booking.status }, { status: 'Cancelled' });
  res.json({ ok: true });
});
