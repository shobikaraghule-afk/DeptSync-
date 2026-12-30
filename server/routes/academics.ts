import express, { type Response } from 'express';
import {
  createNotification,
  db,
  getApprovedRosterWithDesignations,
  getProgrammeAcademicConfigs,
  logAudit,
} from '../db.ts';
import {
  canAccessModule,
  canManageTimetable,
  canTakeAttendance,
  hasPermission,
  type AuthedRequest,
} from '../auth.ts';
import { requireAuth } from './core.ts';
import {
  ACADEMIC_CATEGORIES,
  ACADEMIC_YEARS,
  evaluatePaperEligibility,
  formatDisplayNameInitial,
  getTimetableStatus,
  inferProgrammeCategory,
  normalizeProgrammeKey,
  PROGRAMMES_BY_CATEGORY,
  programmeMatches,
  SEMESTERS,
  type AcademicCategory,
} from '../../src/shared/types.ts';
import {
  formatStoredClassSection,
  getSectionsForProgramme,
  getSubjectsForProgramme,
  isProgrammeInCategory,
  isSubjectConfiguredForProgramme,
  isValidAcademicCategory,
  resolveCategoryAndProgramme,
  sectionMatches,
  validateAcademicSelection,
  validateStaffDepartmentAccess,
} from '../../src/shared/academicConfig.ts';
import {
  getAllProgrammesWithStructure,
  getSemesterCycle,
  getShiftForCategory,
  validateTimetableShiftAndDuration,
} from '../../src/shared/timetableRules.ts';
import { getNowKolkata, normalizeTimeStr, validateAssignmentDeadline, validateStartEndSchedule } from '../../src/shared/dateTimeValidation.ts';

function inferCategoryForProgramme(progOrDept: string | null | undefined): AcademicCategory {
  return inferProgrammeCategory(progOrDept) ?? 'UG Self-Finance';
}

function inferSemesterForYear(year: string | null | undefined): string[] {
  if (year === 'First Year') return ['I', 'II'];
  if (year === 'Second Year') return ['III', 'IV'];
  if (year === 'Third Year') return ['V', 'VI'];
  return [];
}

export const academicsRouter = express.Router();

// ==========================================
// 1. ATTENDANCE MODULE
// ==========================================

academicsRouter.get('/attendance/sessions', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({
      error: 'Super Admin and Campus Administrator view aggregate programme attendance reports and correction requests rather than individual class sessions.',
    });
    return;
  }
  if (!canAccessModule(user, 'attendance')) {
    res.status(403).json({ error: 'Not authorised to access Attendance.' });
    return;
  }
  const { classSection, subject, paperType } = req.query;

  let sql = `
    SELECT s.*, u.full_name as creator_name, u.is_phd_verified as creator_phd,
      (SELECT COUNT(*) FROM attendance_entries e WHERE e.session_id = s.id) as total_marked,
      (SELECT COUNT(*) FROM attendance_entries e WHERE e.session_id = s.id AND e.status = 'Present') as present_count,
      (SELECT COUNT(*) FROM attendance_entries e WHERE e.session_id = s.id AND e.status = 'OD') as od_count,
      (SELECT COUNT(*) FROM attendance_entries e WHERE e.session_id = s.id AND e.status = 'Absent') as absent_count,
      (SELECT COUNT(*) FROM attendance_entries e WHERE e.session_id = s.id AND e.status = 'Leave') as leave_count
    FROM attendance_sessions s
    LEFT JOIN users u ON u.id = s.created_by
    WHERE 1=1
  `;
  const params: string[] = [];

  if (typeof paperType === 'string' && paperType) {
    sql += ` AND s.paper_type = ?`;
    params.push(paperType);
  }

  sql += ` ORDER BY s.session_date DESC, s.created_at DESC`;
  const rawRows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const rows = rawRows.filter((r) => {
    const sProg = r.programme ? String(r.programme) : String(r.department);
    if (user.baseRole === 'Student') {
      if (String(r.session_type) !== 'Event' && !sectionMatches(String(r.class_section), user.classSection, sProg)) {
        return false;
      }
    } else if (user.baseRole === 'HOD' && user.department) {
      if (!programmeMatches(String(r.department), user.department) && !programmeMatches(sProg, user.department)) {
        return false;
      }
    }
    if (typeof classSection === 'string' && classSection.trim()) {
      if (!sectionMatches(String(r.class_section), classSection, sProg)) return false;
    }
    if (typeof subject === 'string' && subject.trim()) {
      if (String(r.subject).toLowerCase() !== subject.trim().toLowerCase()) return false;
    }
    return true;
  });

  res.json({
    sessions: rows.map((r) => {
      const creatorRaw = r.creator_name ? String(r.creator_name) : String(r.created_by);
      return {
        id: String(r.id),
        department: String(r.department),
        academicCategory: r.academic_category ? String(r.academic_category) : 'UG Self-Finance',
        programme: r.programme ? String(r.programme) : String(r.department),
        academicYear: String(r.academic_year),
        semester: r.semester ? String(r.semester) : 'III',
        classSection: String(r.class_section),
        subject: String(r.subject),
        sessionDate: String(r.session_date),
        sessionType: String(r.session_type),
        paperType: String(r.paper_type),
        periodInfo: String(r.period_info),
        targetAudience: r.target_audience ? JSON.parse(String(r.target_audience)) : null,
        createdBy: String(r.created_by),
        creatorName: formatDisplayNameInitial(creatorRaw, Boolean(r.creator_phd)),
        createdAt: String(r.created_at),
        totalMarked: Number(r.total_marked),
        presentCount: Number(r.present_count),
        odCount: Number(r.od_count),
        absentCount: Number(r.absent_count),
        leaveCount: Number(r.leave_count),
      };
    }),
  });
});

academicsRouter.get('/attendance/sessions/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({
      error: 'Super Admin and Campus Administrator cannot inspect individual attendance session rosters.',
    });
    return;
  }
  if (!canAccessModule(user, 'attendance')) {
    res.status(403).json({ error: 'Not authorised to access Attendance.' });
    return;
  }
  const sessionId = String(req.params.id);
  const session = db.prepare('SELECT * FROM attendance_sessions WHERE id = ?').get(sessionId) as Record<string, unknown> | undefined;
  if (!session) {
    res.status(404).json({ error: 'Attendance session not found.' });
    return;
  }

  let entrySql = `
    SELECT e.*, r.full_name, r.roll_number, r.class_section, r.academic_year
    FROM attendance_entries e
    JOIN approved_student_roster r ON r.id = e.roster_id
    WHERE e.session_id = ?
  `;
  const params: string[] = [sessionId];

  if (user.baseRole === 'Student' && !canTakeAttendance(user, String(session.class_section))) {
    entrySql += ` AND e.user_id = ?`;
    params.push(user.id);
  }

  entrySql += ` ORDER BY r.full_name ASC`;
  const entries = db.prepare(entrySql).all(...params) as Array<Record<string, unknown>>;

  res.json({
    session: {
      id: String(session.id),
      department: String(session.department),
      academicYear: String(session.academic_year),
      classSection: String(session.class_section),
      subject: String(session.subject),
      sessionDate: String(session.session_date),
      sessionType: String(session.session_type),
      paperType: String(session.paper_type),
      periodInfo: String(session.period_info),
      createdBy: String(session.created_by),
    },
    entries: entries.map((e) => ({
      id: String(e.id),
      rosterId: String(e.roster_id),
      userId: e.user_id ? String(e.user_id) : null,
      fullName: String(e.full_name),
      displayName: formatDisplayNameInitial(String(e.full_name)),
      rollNumber: e.roll_number ? String(e.roll_number) : null,
      classSection: e.class_section ? String(e.class_section) : null,
      academicYear: e.academic_year ? String(e.academic_year) : null,
      status: String(e.status),
      leaveRequestId: e.leave_request_id ? String(e.leave_request_id) : null,
      updatedAt: String(e.updated_at),
    })),
  });
});

academicsRouter.post('/attendance/sessions', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only oversight access in Attendance.' });
    return;
  }

  const {
    department,
    academicCategory,
    programme,
    academicYear,
    semester,
    classSection,
    subject,
    sessionDate,
    sessionType,
    paperType,
    periodInfo,
    targetAudience,
    marks,
  } = req.body ?? {};

  if (!department || !academicYear || !subject || !sessionDate || !sessionType || !paperType || !periodInfo) {
    res.status(400).json({ error: 'All session metadata fields are required.' });
    return;
  }

  const resolved = resolveCategoryAndProgramme(
    typeof programme === 'string' && programme.trim() ? programme.trim() : String(department),
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const cleanCategory = resolved.academicCategory;
  const cleanProgramme = resolved.programme;
  const configs = getProgrammeAcademicConfigs();
  const isEventSession = String(sessionType) === 'Event';
  const reqSection = typeof classSection === 'string' ? classSection.trim() : '';
  const isEventAllScope = isEventSession && (!reqSection || reqSection === 'All Sections' || reqSection === 'BCA (All)');

  const deptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: cleanCategory,
    programme: cleanProgramme,
    configs,
  });
  if (deptAccessErr) {
    res.status(403).json({ error: deptAccessErr });
    return;
  }

  const validationErr = validateAcademicSelection({
    academicCategory: cleanCategory,
    programme: cleanProgramme,
    section: isEventAllScope ? null : reqSection,
    subject: isEventSession ? null : String(subject),
    requireSection: !isEventSession || !isEventAllScope,
    requireSubject: !isEventSession,
    configs,
  });
  if (validationErr) {
    res.status(400).json({ error: validationErr });
    return;
  }

  const storedClassSection = isEventAllScope
    ? 'All Sections'
    : formatStoredClassSection(cleanProgramme, reqSection);

  if (!canTakeAttendance(user, storedClassSection)) {
    res.status(403).json({ error: 'You are not authorised to create attendance sessions for this class.' });
    return;
  }

  if (!isEventSession) {
    const existingSameDay = db.prepare(`
      SELECT id, class_section FROM attendance_sessions
      WHERE LOWER(subject) = LOWER(?) AND session_date = ? AND period_info = ?
    `).all(String(subject).trim(), String(sessionDate), String(periodInfo)) as Array<{ id: string; class_section: string }>;

    if (existingSameDay.some((s) => sectionMatches(s.class_section, storedClassSection, cleanProgramme))) {
      res.status(409).json({
        error: 'A conflicting attendance session already exists for this class, subject, date, and period.',
      });
      return;
    }
  }

  const now = new Date().toISOString();
  const sessionId = `ATT-SES-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanSemester = typeof semester === 'string' && semester.trim() ? semester.trim() : 'III';

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO attendance_sessions (
        id, department, academic_category, programme, academic_year, semester, class_section, subject, session_date,
        session_type, paper_type, period_info, target_audience, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      cleanProgramme,
      cleanCategory,
      cleanProgramme,
      String(academicYear),
      cleanSemester,
      storedClassSection,
      String(subject).trim(),
      String(sessionDate),
      String(sessionType),
      String(paperType),
      String(periodInfo),
      targetAudience ? JSON.stringify(targetAudience) : null,
      user.id,
      now
    );

    const entriesList: Array<{ rosterId: string; status: string }> = Array.isArray(marks) ? marks : [];
    const rosterMap = new Map(getApprovedRosterWithDesignations().map((r) => [r.id, r]));

    const insertEntry = db.prepare(`
      INSERT INTO attendance_entries (id, session_id, roster_id, user_id, status, leave_request_id, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertHist = db.prepare(`
      INSERT INTO attendance_entry_history (entry_id, previous_status, new_status, changed_by, reason, changed_at)
      VALUES (?, NULL, ?, ?, ?, ?)
    `);

    for (const m of entriesList) {
      const rosterItem = rosterMap.get(String(m.rosterId));
      if (!rosterItem) continue;

      let finalStatus =
        m.status === 'Absent'
          ? 'Absent'
          : m.status === 'OD'
            ? 'OD'
            : m.status === 'Leave'
              ? 'Leave'
              : 'Present';
      let leaveReqId: string | null = null;

      // Check approved student leave integration
      if (rosterItem.linkedUserId) {
        const approvedLeave = db.prepare(`
          SELECT id FROM leave_requests
          WHERE applicant_id = ? AND overall_status = 'Approved'
            AND start_date <= ? AND end_date >= ?
          LIMIT 1
        `).get(rosterItem.linkedUserId, String(sessionDate), String(sessionDate)) as { id: string } | undefined;

        if (approvedLeave) {
          finalStatus = 'Leave';
          leaveReqId = approvedLeave.id;
        }
      }

      const entryId = `ATT-ENT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      insertEntry.run(entryId, sessionId, rosterItem.id, rosterItem.linkedUserId, finalStatus, leaveReqId, user.id, now);
      insertHist.run(entryId, finalStatus, user.id, leaveReqId ? `Auto-marked Leave via approved request ${leaveReqId}` : 'Initial session marking', now);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(user.id, user.fullName, 'CREATE_ATTENDANCE_SESSION', 'attendance_sessions', sessionId, null, {
    classSection,
    subject,
    sessionDate,
    paperType,
  });

  res.status(201).json({ sessionId });
});

academicsRouter.patch('/attendance/entries/:entryId', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only oversight access in Attendance.' });
    return;
  }

  const entryId = String(req.params.entryId);
  const { status, reason } = req.body ?? {};
  if (!['Present', 'Absent', 'OD', 'Leave'].includes(status)) {
    res.status(400).json({ error: 'Invalid attendance status. Must be Present, Absent, OD, or Leave.' });
    return;
  }

  const row = db.prepare(`
    SELECT e.*, s.class_section FROM attendance_entries e
    JOIN attendance_sessions s ON s.id = e.session_id
    WHERE e.id = ?
  `).get(entryId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Attendance entry not found.' });
    return;
  }

  if (user.baseRole === 'Student' && row.user_id === user.id) {
    res.status(403).json({ error: 'Students cannot directly modify their own attendance. Submit a Correction Request instead.' });
    return;
  }

  if (user.baseRole !== 'HOD' && !(user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member')) {
    res.status(403).json({ error: 'Not authorised to modify saved attendance entries.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE attendance_entries SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .run(status, user.id, now, entryId);
  db.prepare('INSERT INTO attendance_entry_history (entry_id, previous_status, new_status, changed_by, reason, changed_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(entryId, String(row.status), status, user.id, reason ? String(reason) : 'Direct authorised correction', now);

  logAudit(user.id, user.fullName, 'UPDATE_ATTENDANCE_ENTRY', 'attendance_entries', entryId, { status: row.status }, { status, reason });
  res.json({ ok: true });
});

// Individual Attendance Report (Theory and Practical strictly separated! Attended = Present + OD)
// Supports exact roll-number search for authorised staff and self-view for Students.
academicsRouter.get('/attendance/individual', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({
      error: 'Super Admin and Campus Administrator view aggregate programme attendance reports rather than individual student attendance records.',
    });
    return;
  }

  const hasRollParam = typeof req.query.rollNumber === 'string';
  const rollQuery = hasRollParam ? String(req.query.rollNumber).trim() : '';
  const requestedUserId = typeof req.query.userId === 'string' && req.query.userId.trim() ? req.query.userId.trim() : user.id;

  if (user.baseRole === 'Student') {
    if (hasRollParam && rollQuery && user.rollNumber && rollQuery.toLowerCase() !== user.rollNumber.trim().toLowerCase()) {
      res.status(403).json({ error: 'Students may view only their own individual attendance records.' });
      return;
    }
    if (!hasRollParam && requestedUserId !== user.id) {
      res.status(403).json({ error: 'Students may view only their own individual attendance records.' });
      return;
    }
  }

  const isAuthorisedStaff =
    user.baseRole === 'HOD' ||
    (user.baseRole === 'Faculty/Staff' && (user.staffClassification === 'Faculty Member' || hasPermission(user, 'attendance.take')));

  if (user.baseRole !== 'Student' && !isAuthorisedStaff) {
    res.status(403).json({ error: 'Not authorised to view individual academic attendance reports.' });
    return;
  }

  let roster: Record<string, unknown> | undefined;
  if (hasRollParam) {
    if (!rollQuery) {
      res.status(400).json({ error: 'Please enter a student roll number.' });
      return;
    }
    // Exact case-insensitive roll-number match — never partial LIKE matching
    roster = db.prepare(`
      SELECT * FROM approved_student_roster
      WHERE LOWER(TRIM(COALESCE(roll_number, ''))) = LOWER(?)
        AND COALESCE(is_fictional_sample, 0) = 0
      LIMIT 1
    `).get(rollQuery) as Record<string, unknown> | undefined;

    if (!roster) {
      res.status(404).json({ error: 'Student not found' });
      return;
    }
  } else {
    roster = db.prepare(`
      SELECT * FROM approved_student_roster
      WHERE (linked_user_id = ? OR id = ?)
        AND COALESCE(is_fictional_sample, 0) = 0
      LIMIT 1
    `).get(requestedUserId, requestedUserId) as Record<string, unknown> | undefined;
    if (!roster && user.baseRole !== 'Student') {
      res.status(404).json({ error: 'Student not found' });
      return;
    }
  }

  // Enforce staff department restrictions so staff can only view students in authorised departments/programmes
  if (user.baseRole !== 'Student' && roster) {
    const studentProg = roster.programme ? String(roster.programme) : (roster.department ? String(roster.department) : null);
    const studentCat = roster.academic_category ? String(roster.academic_category) : null;
    if (studentProg) {
      const deptAccessErr = validateStaffDepartmentAccess({
        user,
        academicCategory: studentCat,
        programme: studentProg,
      });
      if (deptAccessErr) {
        res.status(403).json({ error: deptAccessErr });
        return;
      }
    }
  }

  const targetUserId = roster?.linked_user_id ? String(roster.linked_user_id) : null;
  const targetRosterId = roster?.id ? String(roster.id) : '__NONE__';

  const rows = targetUserId
    ? (db.prepare(`
        SELECT DISTINCT e.id as entry_id, e.status, e.leave_request_id, s.id as session_id,
               s.subject, s.paper_type, s.session_type, s.session_date, s.period_info, s.class_section,
               s.programme as sess_programme, s.semester as sess_semester
        FROM attendance_entries e
        JOIN attendance_sessions s ON s.id = e.session_id
        WHERE (e.roster_id = ? OR e.user_id = ?)
          AND s.paper_type IN ('Theory', 'Practical', 'Event')
        ORDER BY s.session_date DESC, s.created_at DESC
      `).all(targetRosterId, targetUserId) as Array<Record<string, unknown>>)
    : (db.prepare(`
        SELECT DISTINCT e.id as entry_id, e.status, e.leave_request_id, s.id as session_id,
               s.subject, s.paper_type, s.session_type, s.session_date, s.period_info, s.class_section,
               s.programme as sess_programme, s.semester as sess_semester
        FROM attendance_entries e
        JOIN attendance_sessions s ON s.id = e.session_id
        WHERE e.roster_id = ?
          AND s.paper_type IN ('Theory', 'Practical', 'Event')
        ORDER BY s.session_date DESC, s.created_at DESC
      `).all(targetRosterId) as Array<Record<string, unknown>>);

  const theoryRows = rows.filter((r) => r.paper_type === 'Theory');
  const practicalRows = rows.filter((r) => r.paper_type === 'Practical');
  const eventRows = rows.filter((r) => r.paper_type === 'Event');
  const academicRows = [...theoryRows, ...practicalRows];

  const countValid = (list: Array<Record<string, unknown>>) => {
    const present = list.filter((r) => r.status === 'Present').length;
    const od = list.filter((r) => r.status === 'OD').length;
    const absent = list.filter((r) => r.status === 'Absent').length;
    const leave = list.filter((r) => r.status === 'Leave').length;
    const attended = present + od;
    const countableTotal = present + od + absent;
    return { present, od, attended, absent, leave, countableTotal, totalSessions: list.length };
  };

  const tCounts = countValid(theoryRows);
  const pCounts = countValid(practicalRows);
  const oCounts = countValid(academicRows);

  const theoryEligibility = evaluatePaperEligibility(tCounts.attended, tCounts.countableTotal, 'Theory');
  const practicalEligibility = evaluatePaperEligibility(pCounts.attended, pCounts.countableTotal, 'Practical');
  const overallEligibility = evaluatePaperEligibility(oCounts.attended, oCounts.countableTotal, 'Theory');
  if (overallEligibility.percentage !== null) {
    overallEligibility.detail =
      overallEligibility.percentage >= 75
        ? 'Overall attendance meets the 75% threshold.'
        : `Overall attendance is ${overallEligibility.percentage}% (below 75% requirement).`;
  } else {
    overallEligibility.detail = 'No academic attendance sessions recorded yet.';
  }

  const shortageMessages: string[] = [];
  if (theoryEligibility.percentage !== null && theoryEligibility.percentage < 75) {
    shortageMessages.push(`Theory attendance is ${theoryEligibility.percentage}% (below 75% requirement): ${theoryEligibility.status}.`);
  }
  if (practicalEligibility.percentage !== null && practicalEligibility.percentage < 75) {
    shortageMessages.push(`Practical attendance is ${practicalEligibility.percentage}% (below 75% requirement): ${practicalEligibility.status}.`);
  }

  // Look up subject codes from programme_subjects for the student's programme & semester
  const studentProgNorm = normalizeProgrammeKey(
    roster?.programme ? String(roster.programme) : (roster?.department ? String(roster.department) : '')
  );
  const studentSem = roster?.semester ? String(roster.semester) : '';
  const subjectCodeMap = new Map<string, string>();
  if (studentProgNorm) {
    const subjRows = db.prepare(`
      SELECT subject_name, subject_code, semester
      FROM programme_subjects
      WHERE REPLACE(UPPER(programme), '.', '') = REPLACE(UPPER(?), '.', '')
        AND subject_code IS NOT NULL AND subject_code <> ''
    `).all(studentProgNorm) as Array<{ subject_name: string; subject_code: string; semester: string }>;
    for (const sr of subjRows) {
      if (sr.semester === studentSem || !subjectCodeMap.has(sr.subject_name.toLowerCase())) {
        subjectCodeMap.set(sr.subject_name.toLowerCase(), sr.subject_code);
      }
    }
  }

  // Subject-wise breakdown (separated by Theory vs Practical)
  const subjectMap = new Map<string, { subject: string; subjectCode: string | null; paperType: 'Theory' | 'Practical'; present: number; od: number; absent: number; leave: number }>();
  for (const r of academicRows) {
    const pt = String(r.paper_type) as 'Theory' | 'Practical';
    const subjName = String(r.subject);
    const key = `${subjName}::${pt}`;
    const curr = subjectMap.get(key) ?? {
      subject: subjName,
      subjectCode: subjectCodeMap.get(subjName.toLowerCase()) ?? null,
      paperType: pt,
      present: 0,
      od: 0,
      absent: 0,
      leave: 0,
    };
    if (r.status === 'Present') curr.present++;
    else if (r.status === 'OD') curr.od++;
    else if (r.status === 'Absent') curr.absent++;
    else if (r.status === 'Leave') curr.leave++;
    subjectMap.set(key, curr);
  }

  const subjects = Array.from(subjectMap.values()).map((s) => {
    const attended = s.present + s.od;
    const conducted = s.present + s.od + s.absent;
    return {
      ...s,
      conducted,
      attended,
      eligibility: evaluatePaperEligibility(attended, conducted, s.paperType),
    };
  });

  const legacyCount = targetUserId
    ? (db.prepare('SELECT COUNT(*) as c FROM legacy_attendance WHERE user_id = ?').get(targetUserId) as { c: number }).c
    : 0;

  const rawClassSection = roster?.class_section ? String(roster.class_section) : null;
  const shortSection = rawClassSection && rawClassSection.includes('/') ? rawClassSection.split('/').pop()! : rawClassSection;

  res.json({
    student: roster
      ? {
          rosterId: String(roster.id),
          fullName: String(roster.full_name),
          displayName: formatDisplayNameInitial(String(roster.full_name)),
          rollNumber: roster.roll_number ? String(roster.roll_number) : 'Not stored',
          programme: roster.programme ? String(roster.programme) : (roster.department ? String(roster.department) : 'Not assigned'),
          department: roster.department ? String(roster.department) : (roster.programme ? String(roster.programme) : 'Not assigned'),
          academicCategory: roster.academic_category ? String(roster.academic_category) : 'Not assigned',
          semester: roster.semester ? String(roster.semester) : 'Not assigned',
          classSection: rawClassSection ?? 'Not assigned',
          section: shortSection ?? 'Not assigned',
          academicYear: roster.academic_year ? String(roster.academic_year) : 'Not assigned',
          academicStatus: roster.academic_status ? String(roster.academic_status) : 'Active',
          isDemoExpansion: Boolean(roster.is_demo_expansion),
          recordOrigin: roster.record_origin ? String(roster.record_origin) : 'configured_demo',
        }
      : null,
    belowThresholdWarning: shortageMessages.length > 0,
    shortageMessages,
    overallSummary: {
      ...oCounts,
      eligibility: overallEligibility,
    },
    theorySummary: {
      ...tCounts,
      eligibility: theoryEligibility,
    },
    practicalSummary: {
      ...pCounts,
      eligibility: practicalEligibility,
    },
    eventCount: eventRows.length,
    subjects,
    history: rows.map((r) => ({
      entryId: String(r.entry_id),
      sessionId: String(r.session_id),
      subject: String(r.subject),
      paperType: String(r.paper_type),
      sessionType: String(r.session_type),
      sessionDate: String(r.session_date),
      periodInfo: String(r.period_info),
      status: String(r.status),
      leaveRequestId: r.leave_request_id ? String(r.leave_request_id) : null,
    })),
    legacyAttendanceRowsPreserved: legacyCount,
  });
});

// Class Attendance Report (One Class at a Time for HOD / Teaching Faculty)
academicsRouter.get('/attendance/class-report', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const isTeachingViewer =
    user.baseRole === 'HOD' ||
    (user.baseRole === 'Faculty/Staff' && (user.staffClassification === 'Faculty Member' || hasPermission(user, 'attendance.take')));
  if (!isTeachingViewer) {
    res.status(403).json({ error: 'Not authorised to view class attendance rosters.' });
    return;
  }

  const { academicCategory, programme, department, academicYear, classSection, subject, startDate, endDate } = req.query;
  if (!classSection || typeof classSection !== 'string' || !classSection.trim()) {
    res.status(400).json({ error: 'Select a single Class/Section for the class attendance report.' });
    return;
  }

  const reqProg =
    typeof programme === 'string' && programme.trim()
      ? programme.trim()
      : typeof department === 'string' && department.trim()
        ? department.trim()
        : (user.programme ?? user.department ?? '');
  const reqCat = typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null;

  if (reqProg) {
    const resolved = resolveCategoryAndProgramme(reqProg, reqCat);
    const configs = getProgrammeAcademicConfigs();
    const deptAccessErr = validateStaffDepartmentAccess({
      user,
      academicCategory: resolved.academicCategory || reqCat,
      programme: resolved.programme || reqProg,
      configs,
    });
    if (deptAccessErr) {
      res.status(403).json({ error: deptAccessErr });
      return;
    }
    const validationErr = validateAcademicSelection({
      academicCategory: resolved.academicCategory,
      programme: resolved.programme,
      section: classSection,
      subject: typeof subject === 'string' && subject.trim() ? subject.trim() : null,
      requireSection: true,
      configs,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }
  }

  const students = getApprovedRosterWithDesignations().filter((s) => {
    const sProg = s.programme ?? s.department ?? '';
    if (reqProg && !programmeMatches(sProg, reqProg) && !programmeMatches(s.department, reqProg)) return false;
    return sectionMatches(s.classSection, classSection, reqProg || sProg);
  });

  let sessSql = `SELECT * FROM attendance_sessions WHERE paper_type IN ('Theory', 'Practical')`;
  const params: string[] = [];
  if (typeof academicYear === 'string' && academicYear) {
    sessSql += ` AND academic_year = ?`;
    params.push(academicYear);
  }
  if (typeof startDate === 'string' && startDate) {
    sessSql += ` AND session_date >= ?`;
    params.push(startDate);
  }
  if (typeof endDate === 'string' && endDate) {
    sessSql += ` AND session_date <= ?`;
    params.push(endDate);
  }

  const rawSessions = db.prepare(sessSql).all(...params) as Array<Record<string, unknown>>;
  const sessions = rawSessions.filter((s) => {
    const sProg = s.programme ? String(s.programme) : String(s.department);
    if (reqProg && !programmeMatches(sProg, reqProg) && !programmeMatches(String(s.department), reqProg)) return false;
    if (!sectionMatches(String(s.class_section), classSection, reqProg || sProg)) return false;
    if (typeof subject === 'string' && subject.trim()) {
      if (String(s.subject).toLowerCase() !== subject.trim().toLowerCase()) return false;
    }
    return true;
  });
  const sessionIds = sessions.map((s) => String(s.id));

  const reportRows = students.map((st) => {
    let tPres = 0;
    let tOd = 0;
    let tAbs = 0;
    let tLeave = 0;
    let pPres = 0;
    let pOd = 0;
    let pAbs = 0;
    let pLeave = 0;

    if (sessionIds.length > 0) {
      const placeholders = sessionIds.map(() => '?').join(',');
      const entries = db.prepare(`
        SELECT e.status, s.paper_type
        FROM attendance_entries e
        JOIN attendance_sessions s ON s.id = e.session_id
        WHERE e.roster_id = ? AND e.session_id IN (${placeholders})
      `).all(st.id, ...sessionIds) as Array<{ status: string; paper_type: string }>;

      for (const e of entries) {
        if (e.paper_type === 'Theory') {
          if (e.status === 'Present') tPres++;
          else if (e.status === 'OD') tOd++;
          else if (e.status === 'Absent') tAbs++;
          else if (e.status === 'Leave') tLeave++;
        } else if (e.paper_type === 'Practical') {
          if (e.status === 'Present') pPres++;
          else if (e.status === 'OD') pOd++;
          else if (e.status === 'Absent') pAbs++;
          else if (e.status === 'Leave') pLeave++;
        }
      }
    }

    const tElig = evaluatePaperEligibility(tPres + tOd, tPres + tOd + tAbs, 'Theory');
    const pElig = evaluatePaperEligibility(pPres + pOd, pPres + pOd + pAbs, 'Practical');
    const hasShortage =
      (tElig.percentage !== null && tElig.percentage < 75) ||
      (pElig.percentage !== null && pElig.percentage < 75);

    return {
      rosterId: st.id,
      fullName: st.fullName,
      displayName: st.displayName,
      rollNumber: st.rollNumber ?? 'Not stored',
      academicYear: st.academicYear ?? 'Not assigned',
      classSection: st.classSection ?? 'Not assigned',
      hasShortage,
      theory: {
        present: tPres,
        od: tOd,
        attended: tPres + tOd,
        absent: tAbs,
        leave: tLeave,
        eligibility: tElig,
      },
      practical: {
        present: pPres,
        od: pOd,
        attended: pPres + pOd,
        absent: pAbs,
        leave: pLeave,
        eligibility: pElig,
      },
    };
  });

  res.json({
    classSection,
    sessionsCount: sessions.length,
    shortageCount: reportRows.filter((r) => r.hasShortage).length,
    rows: reportRows,
  });
});

// Super Admin & Campus Administrator Overall & Programme Aggregate Attendance Overview (Zero individual student rows)
academicsRouter.get('/attendance/admin-overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Overall & programme aggregate attendance reports are restricted to Super Admin and Campus Administrator.' });
    return;
  }

  const academicCategory = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : 'ALL';
  const programme = typeof req.query.programme === 'string' && req.query.programme.trim() ? req.query.programme.trim() : 'ALL';
  const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : 'ALL';
  const semester = typeof req.query.semester === 'string' && req.query.semester.trim() ? req.query.semester.trim() : 'ALL';
  const classSection = typeof req.query.classSection === 'string' && req.query.classSection.trim() ? req.query.classSection.trim() : 'ALL';
  const subject = typeof req.query.subject === 'string' && req.query.subject.trim() ? req.query.subject.trim() : 'ALL';

  const allSessions = db.prepare(`SELECT * FROM attendance_sessions ORDER BY session_date DESC`).all() as Array<Record<string, unknown>>;
  const allEntries = db.prepare(`SELECT session_id, roster_id, status FROM attendance_entries`).all() as Array<{ session_id: string; roster_id: string; status: string }>;
  const roster = getApprovedRosterWithDesignations({ includeFictionalSamples: false });

  const configs = getProgrammeAcademicConfigs();

  const sessionMatchesHierarchy = (s: Record<string, unknown>, includeSecSubj: boolean) => {
    const sProg = s.programme ? String(s.programme) : String(s.department);
    const sCat = s.academic_category ? String(s.academic_category) : inferCategoryForProgramme(sProg);
    const sYear = s.academic_year ? String(s.academic_year) : '';
    const sSem = s.semester ? String(s.semester) : 'III';
    const sSec = s.class_section ? String(s.class_section) : '';
    const sSubj = s.subject ? String(s.subject) : '';
    if (academicCategory !== 'ALL' && sCat !== academicCategory) return false;
    if (programme !== 'ALL' && !programmeMatches(sProg, programme) && !programmeMatches(String(s.department), programme)) return false;
    if (academicYear !== 'ALL' && sYear !== academicYear) return false;
    if (semester !== 'ALL' && sSem !== semester) return false;
    if (includeSecSubj) {
      if (classSection !== 'ALL' && !sectionMatches(sSec, classSection, sProg)) return false;
      if (subject !== 'ALL' && sSubj.toLowerCase() !== subject.toLowerCase()) return false;
    }
    return true;
  };

  const filteredSessions = allSessions.filter((s) => sessionMatchesHierarchy(s, true));

  const studentMatchesFilter = (st: ReturnType<typeof getApprovedRosterWithDesignations>[number]) => {
    const stProg = st.programme ?? st.department ?? 'BCA';
    const stCat = st.academicCategory ?? inferCategoryForProgramme(stProg);
    const stSem = st.semester ?? 'III';
    if (academicCategory !== 'ALL' && stCat !== academicCategory) return false;
    if (programme !== 'ALL' && !programmeMatches(stProg, programme) && !programmeMatches(st.department, programme)) return false;
    if (academicYear !== 'ALL' && st.academicYear !== academicYear) return false;
    if (semester !== 'ALL' && stSem !== semester) return false;
    if (classSection !== 'ALL' && !sectionMatches(st.classSection, classSection, stProg)) return false;
    return true;
  };

  const scopedStudents = roster.filter(studentMatchesFilter);

  const selectedCatForConfig =
    academicCategory !== 'ALL' && isValidAcademicCategory(academicCategory)
      ? academicCategory
      : programme !== 'ALL'
        ? inferCategoryForProgramme(programme)
        : null;
  const availableSections =
    programme !== 'ALL' && selectedCatForConfig
      ? getSectionsForProgramme(selectedCatForConfig, programme, configs)
      : [];
  const availableSubjects =
    programme !== 'ALL' && selectedCatForConfig
      ? getSubjectsForProgramme(selectedCatForConfig, programme, configs)
      : [];

  const entriesBySession = new Map<string, Array<{ roster_id: string; status: string }>>();
  for (const e of allEntries) {
    const list = entriesBySession.get(e.session_id) ?? [];
    list.push({ roster_id: e.roster_id, status: e.status });
    entriesBySession.set(e.session_id, list);
  }

  const rosterIdsInScope = new Set(scopedStudents.map((s) => s.id));
  const countableSessions = filteredSessions.filter((s) => s.paper_type === 'Theory' || s.paper_type === 'Practical');
  const eventSessionsCount = filteredSessions.filter((s) => s.paper_type === 'Event').length;
  const theorySessionsCount = countableSessions.filter((s) => s.paper_type === 'Theory').length;
  const practicalSessionsCount = countableSessions.filter((s) => s.paper_type === 'Practical').length;

  let presentCount = 0;
  let odCount = 0;
  let absentCount = 0;
  let leaveCount = 0;
  let tAttended = 0;
  let tTotal = 0;
  let pAttended = 0;
  let pTotal = 0;

  const perStudentStats = new Map<string, { tAtt: number; tTot: number; pAtt: number; pTot: number }>();
  for (const st of scopedStudents) {
    perStudentStats.set(st.id, { tAtt: 0, tTot: 0, pAtt: 0, pTot: 0 });
  }

  const subjectAgg = new Map<string, { subject: string; paperType: string; sessionsCount: number; attended: number; total: number }>();
  const dateAgg = new Map<string, { date: string; sessionsCount: number; attended: number; total: number }>();

  for (const s of countableSessions) {
    const sid = String(s.id);
    const pType = String(s.paper_type);
    const subjKey = `${String(s.subject)}::${pType}`;
    const sDate = String(s.session_date);

    const subjRec = subjectAgg.get(subjKey) ?? { subject: String(s.subject), paperType: pType, sessionsCount: 0, attended: 0, total: 0 };
    subjRec.sessionsCount += 1;

    const dRec = dateAgg.get(sDate) ?? { date: sDate, sessionsCount: 0, attended: 0, total: 0 };
    dRec.sessionsCount += 1;

    const sessEntries = entriesBySession.get(sid) ?? [];
    for (const e of sessEntries) {
      if (!rosterIdsInScope.has(e.roster_id)) continue;
      if (e.status === 'Present') presentCount++;
      else if (e.status === 'OD') odCount++;
      else if (e.status === 'Absent') absentCount++;
      else if (e.status === 'Leave') leaveCount++;

      const isCountable = e.status === 'Present' || e.status === 'OD' || e.status === 'Absent';
      const isAttended = e.status === 'Present' || e.status === 'OD';
      if (isCountable) {
        subjRec.total += 1;
        dRec.total += 1;
        if (isAttended) {
          subjRec.attended += 1;
          dRec.attended += 1;
        }
        const stStat = perStudentStats.get(e.roster_id);
        if (pType === 'Theory') {
          tTotal += 1;
          if (isAttended) tAttended += 1;
          if (stStat) {
            stStat.tTot += 1;
            if (isAttended) stStat.tAtt += 1;
          }
        } else if (pType === 'Practical') {
          pTotal += 1;
          if (isAttended) pAttended += 1;
          if (stStat) {
            stStat.pTot += 1;
            if (isAttended) stStat.pAtt += 1;
          }
        }
      }
    }
    subjectAgg.set(subjKey, subjRec);
    dateAgg.set(sDate, dRec);
  }

  const overallTotal = tTotal + pTotal;
  const overallAttended = tAttended + pAttended;

  const theoryBands = { eligible: 0, condonation: 0, restricted: 0, detained: 0, noSessions: 0 };
  const practicalBands = { eligible: 0, condonation: 0, restricted: 0, detained: 0, noSessions: 0 };
  let shortageStudentsCount = 0;

  for (const stStat of perStudentStats.values()) {
    const tPct = stStat.tTot > 0 ? Math.round((stStat.tAtt / stStat.tTot) * 1000) / 10 : null;
    const pPct = stStat.pTot > 0 ? Math.round((stStat.pAtt / stStat.pTot) * 1000) / 10 : null;

    if (tPct === null) theoryBands.noSessions++;
    else if (tPct >= 75) theoryBands.eligible++;
    else if (tPct >= 65) theoryBands.condonation++;
    else if (tPct >= 50) theoryBands.restricted++;
    else theoryBands.detained++;

    if (pPct === null) practicalBands.noSessions++;
    else if (pPct >= 75) practicalBands.eligible++;
    else if (pPct >= 65) practicalBands.condonation++;
    else if (pPct >= 50) practicalBands.restricted++;
    else practicalBands.detained++;

    if ((tPct !== null && tPct < 75) || (pPct !== null && pPct < 75)) {
      shortageStudentsCount++;
    }
  }

  // Verified programme summary across all categories (or filtered category/programme)
  const programmeSummaries: Array<{
    academicCategory: string;
    programme: string;
    studentsCount: number;
    sessionsCount: number;
    theoryPct: number | null;
    practicalPct: number | null;
    overallPct: number | null;
    shortageCount: number;
  }> = [];

  for (const cat of ACADEMIC_CATEGORIES) {
    if (academicCategory !== 'ALL' && cat !== academicCategory) continue;
    for (const prog of PROGRAMMES_BY_CATEGORY[cat]) {
      if (programme !== 'ALL' && !programmeMatches(prog, programme)) continue;
      const progStudents = roster.filter((st) => {
        const stProg = st.programme ?? st.department ?? '';
        const stCat = st.academicCategory ?? inferCategoryForProgramme(stProg);
        if (stCat !== cat || (!programmeMatches(stProg, prog) && !programmeMatches(st.department, prog))) return false;
        if (academicYear !== 'ALL' && st.academicYear !== academicYear) return false;
        if (semester !== 'ALL' && (st.semester ?? 'III') !== semester) return false;
        if (classSection !== 'ALL' && !sectionMatches(st.classSection, classSection, prog)) return false;
        return true;
      });
      const progSess = countableSessions.filter((s) => {
        const sProg = s.programme ? String(s.programme) : String(s.department);
        const sCat = s.academic_category ? String(s.academic_category) : inferCategoryForProgramme(sProg);
        return sCat === cat && (programmeMatches(sProg, prog) || programmeMatches(String(s.department), prog));
      });

      let ptAtt = 0; let ptTot = 0; let ppAtt = 0; let ppTot = 0;
      const pStMap = new Map<string, { tAtt: number; tTot: number; pAtt: number; pTot: number }>();
      for (const st of progStudents) pStMap.set(st.id, { tAtt: 0, tTot: 0, pAtt: 0, pTot: 0 });
      const progRosterSet = new Set(progStudents.map((s) => s.id));

      for (const s of progSess) {
        const pType = String(s.paper_type);
        for (const e of entriesBySession.get(String(s.id)) ?? []) {
          if (!progRosterSet.has(e.roster_id)) continue;
          const isCountable = e.status === 'Present' || e.status === 'OD' || e.status === 'Absent';
          if (!isCountable) continue;
          const isAtt = e.status === 'Present' || e.status === 'OD';
          const stStat = pStMap.get(e.roster_id);
          if (pType === 'Theory') {
            ptTot++; if (isAtt) ptAtt++;
            if (stStat) { stStat.tTot++; if (isAtt) stStat.tAtt++; }
          } else {
            ppTot++; if (isAtt) ppAtt++;
            if (stStat) { stStat.pTot++; if (isAtt) stStat.pAtt++; }
          }
        }
      }

      let pShortages = 0;
      for (const v of pStMap.values()) {
        const tp = v.tTot > 0 ? (v.tAtt / v.tTot) * 100 : null;
        const pp = v.pTot > 0 ? (v.pAtt / v.pTot) * 100 : null;
        if ((tp !== null && tp < 75) || (pp !== null && pp < 75)) pShortages++;
      }

      const pAllTot = ptTot + ppTot;
      const pAllAtt = ptAtt + ppAtt;
      programmeSummaries.push({
        academicCategory: cat,
        programme: prog,
        studentsCount: progStudents.length,
        sessionsCount: progSess.length,
        theoryPct: ptTot > 0 ? Math.round((ptAtt / ptTot) * 1000) / 10 : null,
        practicalPct: ppTot > 0 ? Math.round((ppAtt / ppTot) * 1000) / 10 : null,
        overallPct: pAllTot > 0 ? Math.round((pAllAtt / pAllTot) * 1000) / 10 : null,
        shortageCount: pShortages,
      });
    }
  }

  res.json({
    filtersApplied: { academicCategory, programme, academicYear, semester, classSection, subject },
    availableSections,
    availableSubjects,
    overview: {
      totalStudentsInScope: scopedStudents.length,
      totalSessions: filteredSessions.length,
      theorySessionsCount,
      practicalSessionsCount,
      eventSessionsCount,
      overallAttendancePct: overallTotal > 0 ? Math.round((overallAttended / overallTotal) * 1000) / 10 : null,
      theoryPct: tTotal > 0 ? Math.round((tAttended / tTotal) * 1000) / 10 : null,
      practicalPct: pTotal > 0 ? Math.round((pAttended / pTotal) * 1000) / 10 : null,
      presentCount,
      odCount,
      absentCount,
      leaveCount,
      shortageStudentsCount,
    },
    theoryBands,
    practicalBands,
    programmeSummaries,
    subjectSummaries: Array.from(subjectAgg.values()).map((s) => ({
      ...s,
      attendancePct: s.total > 0 ? Math.round((s.attended / s.total) * 1000) / 10 : null,
    })),
    recentTrends: Array.from(dateAgg.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 10)
      .map((d) => ({
        ...d,
        attendancePct: d.total > 0 ? Math.round((d.attended / d.total) * 1000) / 10 : null,
      })),
  });
});

// Role-based Top-10 Attendance Leaderboard & Shortage Monitoring
academicsRouter.get('/attendance/leaderboard', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({
      error: 'The attendance leaderboard is not available for Super Admin or Campus Administrator accounts.',
    });
    return;
  }
  if (!canAccessModule(user, 'attendance')) {
    res.status(403).json({ error: 'Not authorised to view attendance leaderboard.' });
    return;
  }

  const isGlobalAdmin = false;
  const requestedCatRaw = typeof req.query.academicCategory === 'string' ? req.query.academicCategory.trim() : '';
  const requestedProgRaw = typeof req.query.programme === 'string' ? req.query.programme.trim() : '';
  if ((requestedCatRaw || requestedProgRaw) && user.baseRole !== 'Student') {
    const deptAccessErr = validateStaffDepartmentAccess({
      user,
      academicCategory: requestedCatRaw || null,
      programme: requestedProgRaw || null,
    });
    if (deptAccessErr) {
      res.status(403).json({ error: deptAccessErr });
      return;
    }
  }
  const academicCategory = requestedCatRaw || 'UG Self-Finance';
  const programme = requestedProgRaw || (user.programme ?? user.department ?? 'BCA');
  const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim()
    ? req.query.academicYear.trim()
    : (user.academicYear ?? 'Second Year');
  const semester = typeof req.query.semester === 'string' && req.query.semester.trim()
    ? req.query.semester.trim()
    : (user.semester ?? 'III');
  const requestedClass = typeof req.query.classSection === 'string' && req.query.classSection.trim()
    ? req.query.classSection.trim()
    : (user.classSection ?? 'BCA/B');

  const progAliases =
    normalizeProgrammeKey(programme) === 'B.C.A' ? ['B.C.A', 'BCA'] : [programme, programme];

  // Step 1: Retrieve ALL active students strictly belonging to the selected Programme/Year/Semester/Section
  const allRosterRows = db.prepare(`
    SELECT id, full_name, linked_user_id, roll_number, department, programme, academic_category,
           academic_year, semester, class_section, academic_status, is_demo_expansion, record_origin,
           is_fictional_sample, leaderboard_eligible
    FROM approved_student_roster
    WHERE COALESCE(is_fictional_sample, 0) = 0
      AND COALESCE(academic_status, 'Active') = 'Active'
      AND (programme IN (?, ?) OR department IN (?, ?))
      AND academic_year = ?
      AND COALESCE(semester, '') = ?
      AND class_section IS NOT NULL
  `).all(
    progAliases[0],
    progAliases[1],
    progAliases[0],
    progAliases[1],
    academicYear,
    semester
  ) as Array<Record<string, unknown>>;

  const scopedStudents = allRosterRows.filter((r) => {
    if (Boolean(r.is_fictional_sample)) return false;
    const sec = r.class_section ? String(r.class_section) : null;
    const prog = r.programme ? String(r.programme) : (r.department ? String(r.department) : programme);
    return sectionMatches(sec, requestedClass, prog);
  });

  // Step 2: Batch-retrieve ALL legitimate Theory/Practical attendance entries for the selected class scope
  const classEntryRows = db.prepare(`
    SELECT e.roster_id, e.status, s.paper_type, s.class_section, COALESCE(s.programme, s.department) AS sess_prog
    FROM attendance_entries e
    JOIN attendance_sessions s ON s.id = e.session_id
    WHERE s.paper_type IN ('Theory', 'Practical')
      AND s.academic_year = ?
      AND COALESCE(s.semester, '') = ?
      AND (s.programme IN (?, ?) OR s.department IN (?, ?))
  `).all(
    academicYear,
    semester,
    progAliases[0],
    progAliases[1],
    progAliases[0],
    progAliases[1]
  ) as Array<{ roster_id: string; status: string; paper_type: string; class_section: string; sess_prog: string }>;

  const entriesByRoster = new Map<string, Array<{ status: string; paper_type: string }>>();
  for (const er of classEntryRows) {
    if (!sectionMatches(er.class_section, requestedClass, er.sess_prog)) continue;
    const list = entriesByRoster.get(er.roster_id) ?? [];
    list.push({ status: er.status, paper_type: er.paper_type });
    entriesByRoster.set(er.roster_id, list);
  }

  // Step 3: Calculate exact overall, theory, and practical attendance percentages
  const countStats = (list: Array<{ status: string }>) => {
    const present = list.filter((r) => r.status === 'Present').length;
    const od = list.filter((r) => r.status === 'OD').length;
    const absent = list.filter((r) => r.status === 'Absent').length;
    const attended = present + od;
    const total = present + od + absent;
    return { present, od, absent, attended, total, pct: total > 0 ? Math.round((attended / total) * 1000) / 10 : null };
  };

  const evaluated = scopedStudents.map((r) => {
    const rid = String(r.id);
    const fullName = String(r.full_name);
    const rows = entriesByRoster.get(rid) ?? [];
    const overall = countStats(rows);
    const theory = countStats(rows.filter((x) => x.paper_type === 'Theory'));
    const practical = countStats(rows.filter((x) => x.paper_type === 'Practical'));
    const tElig = evaluatePaperEligibility(theory.attended, theory.total, 'Theory');
    const pElig = evaluatePaperEligibility(practical.attended, practical.total, 'Practical');
    const meetsOverallThreshold = overall.total > 0 && overall.pct !== null && overall.pct >= 75;
    const hasShortage =
      (overall.pct !== null && overall.pct < 75) ||
      (theory.pct !== null && theory.pct < 75) ||
      (practical.pct !== null && practical.pct < 75);

    return {
      rosterId: rid,
      fullName,
      displayName: formatDisplayNameInitial(fullName),
      rollNumber: r.roll_number ? String(r.roll_number) : 'Not stored',
      programme: r.programme ? String(r.programme) : (r.department ? String(r.department) : programme),
      academicYear: r.academic_year ? String(r.academic_year) : academicYear,
      semester: r.semester ? String(r.semester) : semester,
      classSection: r.class_section ? String(r.class_section) : null,
      scopeBadge: r.class_section ? String(r.class_section) : requestedClass,
      isFictionalSample: false,
      isDemoExpansion: Boolean(r.is_demo_expansion),
      recordOrigin: r.record_origin ? String(r.record_origin) : 'configured_demo',
      leaderboardEligible: Boolean(r.leaderboard_eligible),
      meetsOverallThreshold,
      present: overall.present,
      od: overall.od,
      attended: overall.attended,
      totalCountable: overall.total,
      percentage: overall.pct,
      theoryPercentage: theory.pct,
      practicalPercentage: practical.pct,
      theoryStatus: tElig.status,
      practicalStatus: pElig.status,
      hasShortage,
    };
  });

  // Step 4: MANDATORY >= 75% ATTENDANCE ELIGIBILITY FILTER **BEFORE** RANKING!
  //   - Overall < 75%: EXCLUDE
  //   - Overall = 75%: ELIGIBLE
  //   - Overall > 75%: ELIGIBLE
  //   - Zero recorded sessions: EXCLUDE
  //   - Explicitly excluded roster flags (e.g. Ananya Krishnan ROSTER-002): EXCLUDE
  const unrecordedCount = evaluated.filter((e) => e.totalCountable === 0).length;
  const excludedBelowThresholdCount = evaluated.filter(
    (e) => e.totalCountable > 0 && e.percentage !== null && e.percentage < 75
  ).length;
  const eligiblePool = evaluated.filter(
    (e) => e.leaderboardEligible && e.meetsOverallThreshold && e.totalCountable > 0 && e.percentage !== null && e.percentage >= 75
  );

  // Steps 5 & 6: Rank ONLY the eligible students in descending order of attendance score
  eligiblePool.sort((a, b) => {
    if ((b.percentage ?? 0) !== (a.percentage ?? 0)) return (b.percentage ?? 0) - (a.percentage ?? 0);
    if (b.attended !== a.attended) return b.attended - a.attended;
    return a.displayName.localeCompare(b.displayName);
  });

  // Step 7: Display ONLY the Top 10 qualifying students (never pad with ineligible or fake rows)
  const top10 = eligiblePool.slice(0, 10).map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  const shortages = evaluated
    .filter((e) => e.hasShortage)
    .sort((a, b) => (a.percentage ?? 0) - (b.percentage ?? 0));

  res.json({
    isAdminCombined: isGlobalAdmin,
    filtersApplied: {
      academicCategory,
      programme,
      academicYear,
      semester,
      classSection: isGlobalAdmin ? null : requestedClass,
    },
    entries: top10,
    shortages,
    totalClassStudents: evaluated.length,
    eligibleCount: eligiblePool.length,
    excludedBelowThresholdCount,
    unrecordedCount,
    totalEvaluated: eligiblePool.length,
    pendingClassAssignmentCount: 0,
    pendingClassStudents: [],
  });
});

// Attendance Correction Requests
academicsRouter.get('/attendance/corrections', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  let sql = `
    SELECT c.*, s.subject, s.session_date, s.paper_type, s.class_section,
           stu.full_name as student_name, stu.institutional_id as roll_number,
           rev.full_name as reviewer_name, rev.is_phd_verified as reviewer_phd
    FROM attendance_correction_requests c
    JOIN attendance_sessions s ON s.id = c.session_id
    JOIN users stu ON stu.id = c.student_user_id
    LEFT JOIN users rev ON rev.id = c.reviewed_by
    WHERE 1=1
  `;
  const params: string[] = [];
  if (user.baseRole === 'Student') {
    sql += ` AND c.student_user_id = ?`;
    params.push(user.id);
  }
  sql += ` ORDER BY c.created_at DESC`;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({
    corrections: rows.map((r) => ({
      id: String(r.id),
      studentUserId: String(r.student_user_id),
      studentName: formatDisplayNameInitial(String(r.student_name)),
      rollNumber: r.roll_number ? String(r.roll_number) : 'Not stored',
      entryId: String(r.entry_id),
      sessionId: String(r.session_id),
      subject: String(r.subject),
      sessionDate: String(r.session_date),
      paperType: String(r.paper_type),
      classSection: String(r.class_section),
      originalStatus: String(r.original_status),
      requestedStatus: String(r.requested_status),
      reason: String(r.reason),
      evidenceUrl: r.evidence_url ? String(r.evidence_url) : null,
      evidenceName: r.evidence_name ? String(r.evidence_name) : null,
      status: String(r.status),
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewerName: r.reviewer_name ? formatDisplayNameInitial(String(r.reviewer_name), Boolean(r.reviewer_phd)) : null,
      reviewerNote: r.reviewer_note ? String(r.reviewer_note) : null,
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
      createdAt: String(r.created_at),
    })),
  });
});

academicsRouter.post('/attendance/corrections', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole !== 'Student') {
    res.status(403).json({ error: 'Only students submit attendance correction requests.' });
    return;
  }
  const { entryId, requestedStatus, reason, evidenceUrl, evidenceName } = req.body ?? {};
  if (!entryId || !['Present', 'OD', 'Leave'].includes(requestedStatus) || !reason || !String(reason).trim()) {
    res.status(400).json({ error: 'Attendance entry, requested status (Present, OD, or Leave), and reason are required.' });
    return;
  }

  const entry = db.prepare(`
    SELECT e.*, s.subject, s.session_date, s.created_by
    FROM attendance_entries e
    JOIN attendance_sessions s ON s.id = e.session_id
    WHERE e.id = ? AND e.user_id = ?
  `).get(String(entryId), user.id) as Record<string, unknown> | undefined;

  if (!entry) {
    res.status(404).json({ error: 'Attendance entry not found for your account.' });
    return;
  }

  const id = `COR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO attendance_correction_requests (
      id, student_user_id, entry_id, session_id, original_status, requested_status,
      reason, evidence_url, evidence_name, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
  `).run(
    id,
    user.id,
    String(entryId),
    String(entry.session_id),
    String(entry.status),
    String(requestedStatus),
    String(reason).trim(),
    evidenceUrl ? String(evidenceUrl) : null,
    evidenceName ? String(evidenceName) : null,
    now
  );

  createNotification(
    String(entry.created_by),
    'Attendance Correction Request',
    `${user.fullName} requested correction for ${entry.subject} (${entry.session_date}).`,
    'attendance',
    id
  );
  logAudit(user.id, user.fullName, 'SUBMIT_CORRECTION_REQUEST', 'attendance_correction_requests', id, null, {
    entryId,
    originalStatus: entry.status,
    requestedStatus,
  });
  res.status(201).json({ id });
});

academicsRouter.patch('/attendance/corrections/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only oversight access in Attendance.' });
    return;
  }
  if (!['HOD', 'Faculty/Staff'].includes(user.baseRole) || (user.baseRole === 'Faculty/Staff' && user.staffClassification !== 'Faculty Member')) {
    res.status(403).json({ error: 'Only authorised Faculty or HOD can review attendance correction requests.' });
    return;
  }
  const id = String(req.params.id);
  const { decision, reviewerNote } = req.body ?? {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
    return;
  }

  const reqRow = db.prepare('SELECT * FROM attendance_correction_requests WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!reqRow) {
    res.status(404).json({ error: 'Correction request not found.' });
    return;
  }
  if (reqRow.student_user_id === user.id) {
    res.status(403).json({ error: 'Students cannot approve their own correction requests.' });
    return;
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE attendance_correction_requests
      SET status = ?, reviewed_by = ?, reviewer_note = ?, reviewed_at = ?
      WHERE id = ?
    `).run(decision, user.id, reviewerNote ? String(reviewerNote).trim() : null, now, id);

    if (decision === 'Approved') {
      db.prepare('UPDATE attendance_entries SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .run(String(reqRow.requested_status), user.id, now, String(reqRow.entry_id));
      db.prepare(`
        INSERT INTO attendance_entry_history (entry_id, previous_status, new_status, changed_by, reason, changed_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        String(reqRow.entry_id),
        String(reqRow.original_status),
        String(reqRow.requested_status),
        user.id,
        `Correction request ${id} approved`,
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createNotification(
    String(reqRow.student_user_id),
    `Attendance Correction ${decision}`,
    `Your attendance correction request was ${decision.toLowerCase()} by ${user.fullName}.`,
    'attendance',
    id
  );
  logAudit(user.id, user.fullName, 'REVIEW_CORRECTION_REQUEST', 'attendance_correction_requests', id, { status: reqRow.status }, {
    decision,
    reviewerNote,
  });
  res.json({ ok: true });
});

// ==========================================
// 2. UNIFIED TIMETABLE MODULE
// ==========================================

// Academic structure & semester-wise subjects lookup (cascading selectors)
academicsRouter.get('/academic-structure', requireAuth, (_req: AuthedRequest, res: Response) => {
  const programmes = getAllProgrammesWithStructure();
  const shiftTemplates = {
    'UG Aided': getShiftForCategory('UG Aided'),
    'UG Self-Finance': getShiftForCategory('UG Self-Finance'),
    'PG Self-Finance': getShiftForCategory('PG Self-Finance'),
    'M.Phil.': getShiftForCategory('M.Phil.'),
    'Ph.D.': getShiftForCategory('Ph.D.'),
  };
  res.json({ programmes, shiftTemplates });
});

academicsRouter.get('/subjects', requireAuth, (req: AuthedRequest, res: Response) => {
  const { academicCategory, programme, academicYear, semester, subjectType, paperClassification } = req.query;
  const clauses: string[] = ['1=1'];
  const params: string[] = [];

  if (typeof academicCategory === 'string' && academicCategory.trim() && academicCategory !== 'ALL') {
    clauses.push('academic_category = ?');
    params.push(academicCategory.trim());
  }
  if (typeof programme === 'string' && programme.trim() && programme !== 'ALL') {
    const norm = normalizeProgrammeKey(programme.trim());
    clauses.push('(programme = ? OR programme = ?)');
    params.push(norm, programme.trim());
  }
  if (typeof academicYear === 'string' && academicYear.trim() && academicYear !== 'ALL') {
    clauses.push('academic_year = ?');
    params.push(academicYear.trim());
  }
  if (typeof semester === 'string' && semester.trim() && semester !== 'ALL') {
    clauses.push('semester = ?');
    params.push(semester.trim());
  }
  if (typeof subjectType === 'string' && subjectType.trim() && subjectType !== 'ALL') {
    clauses.push('subject_type = ?');
    params.push(subjectType.trim());
  }
  if (typeof paperClassification === 'string' && paperClassification.trim() && paperClassification !== 'ALL') {
    clauses.push('paper_classification = ?');
    params.push(paperClassification.trim());
  }

  const rows = db.prepare(`
    SELECT * FROM programme_subjects
    WHERE ${clauses.join(' AND ')}
    ORDER BY academic_category, programme, academic_year, semester, paper_classification, subject_name
  `).all(...params) as Array<Record<string, unknown>>;

  res.json({
    subjects: rows.map((r) => ({
      id: String(r.id),
      academicCategory: String(r.academic_category),
      programme: String(r.programme),
      academicYear: String(r.academic_year),
      semester: String(r.semester),
      subjectName: String(r.subject_name),
      subjectCode: r.subject_code ? String(r.subject_code) : null,
      subjectType: String(r.subject_type),
      paperClassification: String(r.paper_classification),
      credits: Number(r.credits ?? 4),
      isDemoCurriculum: Boolean(r.is_demo_curriculum),
      curriculumSource: String(r.curriculum_source ?? 'Demonstration'),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
  });
});

academicsRouter.get('/timetable/resources', requireAuth, (req: AuthedRequest, res: Response) => {
  const { academicCategory, programme } = req.query;
  const rooms = db.prepare(`
    SELECT id, room_name, display_name, room_type, block, floor, capacity, is_available
    FROM campus_rooms
    WHERE is_active = 1
    ORDER BY room_type, block, room_name
  `).all() as Array<Record<string, unknown>>;

  const halls = db.prepare(`
    SELECT id, hall_name, display_name, hall_type, block, floor, capacity, is_available
    FROM campus_halls
    WHERE COALESCE(is_active, 1) = 1
    ORDER BY hall_name
  `).all() as Array<Record<string, unknown>>;

  const facultyRows = db.prepare(`
    SELECT id, login_id, full_name, base_role, staff_classification, official_designation,
           department, programme, academic_category, is_phd_verified, is_demo
    FROM users
    WHERE is_active = 1
      AND (base_role IN ('HOD', 'Lab Incharge') OR (base_role = 'Faculty/Staff' AND staff_classification = 'Faculty Member'))
    ORDER BY full_name ASC
  `).all() as Array<Record<string, unknown>>;

  const filterProg = typeof programme === 'string' && programme.trim() && programme !== 'ALL' ? programme.trim() : null;
  const filterCat = typeof academicCategory === 'string' && academicCategory.trim() && academicCategory !== 'ALL' ? academicCategory.trim() : null;

  const matchedFaculty = filterProg
    ? facultyRows.filter((f) => {
        const pMatch = programmeMatches(String(f.programme ?? f.department ?? ''), filterProg);
        const cMatch = !filterCat || !f.academic_category || String(f.academic_category) === filterCat;
        return pMatch && cMatch;
      })
    : facultyRows;

  // Always include non-programme-restricted core faculty as well if programme has none or for substitution
  const facultyList = (matchedFaculty.length > 0 ? matchedFaculty : facultyRows).map((f) => ({
    id: String(f.id),
    loginId: String(f.login_id),
    fullName: String(f.full_name),
    displayName: formatDisplayNameInitial(String(f.full_name), Boolean(f.is_phd_verified)),
    baseRole: String(f.base_role),
    staffClassification: f.staff_classification ? String(f.staff_classification) : null,
    officialDesignation: f.official_designation ? String(f.official_designation) : null,
    department: f.department ? String(f.department) : null,
    programme: f.programme ? String(f.programme) : null,
    academicCategory: f.academic_category ? String(f.academic_category) : null,
    isDemo: Boolean(f.is_demo),
    matchesProgramme: filterProg ? programmeMatches(String(f.programme ?? f.department ?? ''), filterProg) : true,
  }));

  res.json({
    classrooms: rooms
      .filter((r) => String(r.room_type) === 'Classroom')
      .map((r) => ({
        id: String(r.id),
        name: String(r.room_name),
        displayName: r.display_name ? String(r.display_name) : String(r.room_name),
        roomType: 'Classroom',
        block: String(r.block),
        floor: r.floor ? String(r.floor) : null,
        capacity: r.capacity ? Number(r.capacity) : null,
        isAvailable: Boolean(r.is_available),
      })),
    laboratories: rooms
      .filter((r) => String(r.room_type) === 'Laboratory')
      .map((r) => ({
        id: String(r.id),
        name: String(r.room_name),
        displayName: r.display_name ? String(r.display_name) : String(r.room_name),
        roomType: 'Laboratory',
        block: String(r.block),
        floor: r.floor ? String(r.floor) : null,
        capacity: r.capacity ? Number(r.capacity) : null,
        isAvailable: Boolean(r.is_available),
      })),
    halls: halls.map((h) => ({
      id: String(h.id),
      name: String(h.hall_name),
      displayName: h.display_name ? String(h.display_name) : String(h.hall_name),
      roomType: String(h.hall_type ?? 'Hall'),
      block: h.block ? String(h.block) : 'Campus Hall',
      floor: h.floor ? String(h.floor) : null,
      capacity: h.capacity ? Number(h.capacity) : null,
      isAvailable: Boolean(h.is_available),
    })),
    faculty: facultyList,
  });
});

function checkTimetableConflict(
  eventDate: string,
  dayOrder: string,
  academicYear: string | null,
  semester: string | null,
  startTime: string,
  endTime: string,
  venue: string,
  facultyId: string | null,
  classSection: string,
  activityType: string,
  excludeId?: string
): string | null {
  const cycle = semester ? getSemesterCycle(semester) : null;
  const rows = db.prepare(`
    SELECT id, title, venue, faculty_id, substitution_faculty_id, academic_year, class_section, activity_type,
           event_date, day_order, semester, start_time, end_time
    FROM timetable_records
    WHERE start_time < ? AND end_time > ? ${excludeId ? 'AND id != ?' : ''}
      AND (event_date = ? OR day_order = ?)
  `).all(...(excludeId ? [endTime, startTime, excludeId, eventDate, dayOrder] : [endTime, startTime, eventDate, dayOrder])) as Array<Record<string, unknown>>;

  for (const r of rows) {
    const sameDate = String(r.event_date) === eventDate;
    const sameDayOrder = String(r.day_order) === dayOrder;
    const rCycle = r.semester ? getSemesterCycle(String(r.semester)) : null;
    const sameCycle = !cycle || !rCycle || cycle === rCycle;
    if (!sameDate && !(sameDayOrder && sameCycle)) continue;

    if (String(r.venue).toLowerCase() === venue.toLowerCase()) {
      return `Venue conflict: ${r.venue} is already scheduled for "${r.title}" (${r.day_order}, ${r.start_time}–${r.end_time}).`;
    }
    if (facultyId && (r.faculty_id === facultyId || r.substitution_faculty_id === facultyId)) {
      return `Faculty conflict: Selected faculty is already scheduled for "${r.title}" (${r.day_order}, ${r.start_time}–${r.end_time}).`;
    }
    const sameYear = !academicYear || !r.academic_year || String(r.academic_year) === academicYear;
    const sameSem = !semester || !r.semester || String(r.semester) === semester;
    if (activityType === 'Class' && r.class_section === classSection && sameYear && sameSem) {
      return `Class conflict: ${classSection} (${r.academic_year}${r.semester ? ` · Sem ${r.semester}` : ''}) already has "${r.title}" scheduled (${r.day_order}, ${r.start_time}–${r.end_time}).`;
    }
  }
  return null;
}

academicsRouter.get('/timetable', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'timetable')) {
    res.status(403).json({ error: 'Not authorised to access Timetable.' });
    return;
  }
  let sql = `SELECT * FROM timetable_records WHERE 1=1`;
  const params: Array<string | number> = [];

  const qCat = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : '';
  const qProg = typeof req.query.programme === 'string' && req.query.programme.trim() ? req.query.programme.trim() : '';
  const qYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : '';
  const qSem = typeof req.query.semester === 'string' && req.query.semester.trim() ? req.query.semester.trim() : '';
  const qSec = typeof req.query.classSection === 'string' && req.query.classSection.trim() ? req.query.classSection.trim() : '';
  const qShift = typeof req.query.shift === 'string' && req.query.shift.trim() ? req.query.shift.trim() : '';
  const qDay = typeof req.query.dayOrder === 'string' && req.query.dayOrder.trim() ? req.query.dayOrder.trim() : '';
  const qCatType = typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim() : '';
  const reqLimit = Number(req.query.limit ?? 200);
  const safeLimit = Number.isFinite(reqLimit) && reqLimit > 0 ? Math.min(reqLimit, 1000) : 200;

  if (user.baseRole === 'Student' && user.classSection) {
    sql += ` AND (class_section = ? OR activity_type = 'Event')`;
    params.push(user.classSection);
  } else if (user.baseRole === 'Lab Incharge') {
    if ((qCat && qCat !== 'ALL') || (qProg && qProg !== 'ALL')) {
      const deptErr = validateStaffDepartmentAccess({ user, academicCategory: qCat || null, programme: qProg || null });
      if (deptErr) {
        res.status(403).json({ error: deptErr });
        return;
      }
    }
    sql += ` AND (category = 'Laboratory' OR lab_details IS NOT NULL)`;
    if (user.department && !qProg) {
      const norm = normalizeProgrammeKey(user.department);
      sql += ` AND (department IN (?, ?) OR programme IN (?, ?))`;
      params.push(user.department, norm, user.department, norm);
    }
  } else if (user.baseRole === 'HOD' && user.department) {
    if ((qCat && qCat !== 'ALL') || (qProg && qProg !== 'ALL')) {
      const deptErr = validateStaffDepartmentAccess({ user, academicCategory: qCat || null, programme: qProg || null });
      if (deptErr) {
        res.status(403).json({ error: deptErr });
        return;
      }
    }
    if (!qProg) {
      const norm = normalizeProgrammeKey(user.department);
      sql += ` AND (department IN (?, ?) OR programme IN (?, ?) OR category = 'College Event')`;
      params.push(user.department, norm, user.department, norm);
    }
  }

  if (qCat && qCat !== 'ALL') {
    sql += ` AND academic_category = ?`;
    params.push(qCat);
  }
  if (qProg && qProg !== 'ALL') {
    const norm = normalizeProgrammeKey(qProg);
    const aliases = norm === 'B.C.A' ? ['B.C.A', 'BCA'] : [norm, qProg];
    sql += ` AND (programme IN (?, ?) OR department IN (?, ?))`;
    params.push(aliases[0], aliases[1], aliases[0], aliases[1]);
  }
  if (qYear && qYear !== 'ALL') {
    sql += ` AND academic_year = ?`;
    params.push(qYear);
  }
  if (qSem && qSem !== 'ALL') {
    sql += ` AND semester = ?`;
    params.push(qSem);
  }
  if (qSec && qSec !== 'ALL') {
    const stored = qProg && qProg !== 'ALL' ? formatStoredClassSection(qProg, qSec) : qSec;
    sql += ` AND (class_section = ? OR class_section = ?)`;
    params.push(qSec, stored);
  }
  if (qShift && qShift !== 'ALL') {
    sql += ` AND shift = ?`;
    params.push(qShift);
  }
  if (qDay && qDay !== 'ALL') {
    sql += ` AND day_order = ?`;
    params.push(qDay);
  }
  if (qCatType && qCatType !== 'ALL') {
    sql += ` AND category = ?`;
    params.push(qCatType);
  }

  const countRow = db.prepare(sql.replace('SELECT * FROM', 'SELECT COUNT(*) as c FROM')).get(...params) as { c: number };
  sql += ` ORDER BY event_date ASC, start_time ASC LIMIT ?`;
  const rows = db.prepare(sql).all(...params, safeLimit) as Array<Record<string, unknown>>;
  const historyRows = db.prepare(`
    SELECT h.*, u.full_name as editor_name FROM timetable_history h
    LEFT JOIN users u ON u.id = h.changed_by
    ORDER BY h.id DESC LIMIT 40
  `).all() as Array<Record<string, unknown>>;

  res.json({
    totalCount: Number(countRow?.c ?? rows.length),
    records: rows.map((r) => ({
      id: String(r.id),
      academicCategory: r.academic_category ? String(r.academic_category) : inferCategoryForProgramme(String(r.department)),
      programme: r.programme ? String(r.programme) : normalizeProgrammeKey(String(r.department)),
      department: String(r.department),
      academicYear: String(r.academic_year),
      semester: r.semester ? String(r.semester) : null,
      classSection: String(r.class_section),
      shift: r.shift ? String(r.shift) : getShiftForCategory(r.academic_category ? String(r.academic_category) : null).shiftCode,
      activityType: String(r.activity_type),
      title: String(r.title),
      description: r.description ? String(r.description) : null,
      category: String(r.category),
      subjectId: r.subject_id ? String(r.subject_id) : null,
      facultyId: r.faculty_id ? String(r.faculty_id) : null,
      facultyName: String(r.faculty_name),
      substitutionFacultyId: r.substitution_faculty_id ? String(r.substitution_faculty_id) : null,
      substitutionFacultyName: r.substitution_faculty_name ? String(r.substitution_faculty_name) : null,
      substitutionNote: r.substitution_note ? String(r.substitution_note) : null,
      eventDate: String(r.event_date),
      dayOrder: String(r.day_order),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      venue: String(r.venue),
      labDetails: r.lab_details ? String(r.lab_details) : null,
      isDemo: Boolean(r.is_demo),
      curriculumSource: r.curriculum_source ? String(r.curriculum_source) : 'Configured',
      status: getTimetableStatus(String(r.event_date), String(r.start_time), String(r.end_time)),
      updatedAt: String(r.updated_at),
    })),
    history: historyRows.map((h) => ({
      id: Number(h.id),
      timetableId: String(h.timetable_id),
      action: String(h.action),
      snapshot: String(h.snapshot),
      changedBy: String(h.changed_by),
      editorName: h.editor_name ? String(h.editor_name) : String(h.changed_by),
      changedAt: String(h.changed_at),
    })),
  });
});

// Super Admin & Campus Administrator Institutional / Batch-Level Timetable Overview (Read-Only)
academicsRouter.get('/timetable/admin-overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Institutional timetable overview is restricted to Super Admin and Campus Administrator.' });
    return;
  }

  const academicCategory = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() ? req.query.academicCategory.trim() : 'ALL';
  const programme = typeof req.query.programme === 'string' && req.query.programme.trim() ? req.query.programme.trim() : 'ALL';
  const academicYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() ? req.query.academicYear.trim() : 'ALL';
  const semester = typeof req.query.semester === 'string' && req.query.semester.trim() ? req.query.semester.trim() : 'ALL';
  const classSection = typeof req.query.classSection === 'string' && req.query.classSection.trim() ? req.query.classSection.trim() : 'ALL';
  const subject = typeof req.query.subject === 'string' && req.query.subject.trim() ? req.query.subject.trim() : 'ALL';

  const configs = getProgrammeAcademicConfigs();
  const selectedCatForConfig =
    academicCategory !== 'ALL' && isValidAcademicCategory(academicCategory)
      ? academicCategory
      : programme !== 'ALL'
        ? inferCategoryForProgramme(programme)
        : null;
  const availableSections =
    programme !== 'ALL' && selectedCatForConfig
      ? getSectionsForProgramme(selectedCatForConfig, programme, configs)
      : [];
  const availableSubjects =
    programme !== 'ALL' && selectedCatForConfig
      ? getSubjectsForProgramme(selectedCatForConfig, programme, configs)
      : [];

  const allRecords = db.prepare(`SELECT * FROM timetable_records ORDER BY event_date ASC, start_time ASC`).all() as Array<Record<string, unknown>>;
  const campusRooms = db
    .prepare(`SELECT room_name, display_name, original_name, block, room_type, capacity FROM campus_rooms WHERE is_active = 1`)
    .all() as Array<{ room_name: string; display_name: string | null; original_name: string | null; block: string; room_type: string; capacity: number | null }>;
  const campusHalls = db
    .prepare(`SELECT hall_name, display_name, original_name, block, hall_type, capacity FROM campus_halls WHERE COALESCE(is_active, 1) = 1`)
    .all() as Array<{ hall_name: string; display_name: string | null; original_name: string | null; block: string | null; hall_type: string; capacity: number | null }>;

  const roomLookup = new Map<string, { block: string; room_type: string }>();
  for (const r of campusRooms) {
    const meta = { block: r.block, room_type: r.room_type };
    roomLookup.set(r.room_name.toLowerCase(), meta);
    if (r.display_name) roomLookup.set(r.display_name.toLowerCase(), meta);
    if (r.original_name) roomLookup.set(r.original_name.toLowerCase(), meta);
  }
  for (const h of campusHalls) {
    const meta = { block: h.block ?? 'Separate Area', room_type: h.hall_type || 'Hall' };
    roomLookup.set(h.hall_name.toLowerCase(), meta);
    if (h.display_name) roomLookup.set(h.display_name.toLowerCase(), meta);
    if (h.original_name) roomLookup.set(h.original_name.toLowerCase(), meta);
  }

  const filtered = allRecords.filter((r) => {
    const dept = String(r.department);
    const cat = inferCategoryForProgramme(dept);
    const yr = String(r.academic_year);
    const yrSems = inferSemesterForYear(yr);
    if (academicCategory !== 'ALL' && cat !== academicCategory) return false;
    if (programme !== 'ALL' && !programmeMatches(dept, programme)) return false;
    if (academicYear !== 'ALL' && yr !== academicYear) return false;
    if (semester !== 'ALL' && yrSems.length > 0 && !yrSems.includes(semester)) return false;
    if (classSection !== 'ALL' && !sectionMatches(String(r.class_section), classSection, dept)) return false;
    if (subject !== 'ALL' && String(r.title).trim().toLowerCase() !== subject.toLowerCase()) return false;
    return true;
  });

  // Utilisation & conflict calculations
  const facultyMap = new Map<string, { facultyName: string; department: string; periodsCount: number; labCount: number; substitutionCount: number }>();
  const venueMap = new Map<string, { venue: string; blockOrType: string; periodsCount: number; regularCount: number; labCount: number; eventExamCount: number }>();
  const conflicts: Array<{ date: string; reason: string; recordA: string; recordB: string }> = [];

  for (let i = 0; i < filtered.length; i++) {
    const r = filtered[i];
    const fName = String(r.faculty_name);
    const fKey = `${r.faculty_id ?? fName}`;
    const fCurr = facultyMap.get(fKey) ?? { facultyName: fName, department: String(r.department), periodsCount: 0, labCount: 0, substitutionCount: 0 };
    fCurr.periodsCount += 1;
    if (String(r.category) === 'Laboratory') fCurr.labCount += 1;
    if (r.substitution_faculty_id || r.substitution_faculty_name) fCurr.substitutionCount += 1;
    facultyMap.set(fKey, fCurr);

    const vName = String(r.venue);
    const roomMeta = roomLookup.get(vName.toLowerCase());
    const vCurr = venueMap.get(vName) ?? {
      venue: vName,
      blockOrType: roomMeta ? `${roomMeta.block} · ${roomMeta.room_type}` : (r.lab_details ? String(r.lab_details) : 'Academic Venue'),
      periodsCount: 0,
      regularCount: 0,
      labCount: 0,
      eventExamCount: 0,
    };
    vCurr.periodsCount += 1;
    if (String(r.category) === 'Laboratory') vCurr.labCount += 1;
    else if (String(r.category) === 'Regular Class') vCurr.regularCount += 1;
    else vCurr.eventExamCount += 1;
    venueMap.set(vName, vCurr);

    for (let j = i + 1; j < filtered.length; j++) {
      const o = filtered[j];
      if (String(r.event_date) !== String(o.event_date)) continue;
      if (!(String(r.start_time) < String(o.end_time) && String(r.end_time) > String(o.start_time))) continue;
      if (String(r.venue).toLowerCase() === String(o.venue).toLowerCase()) {
        conflicts.push({ date: String(r.event_date), reason: `Venue overlap at ${r.venue} (${r.start_time}–${r.end_time})`, recordA: String(r.title), recordB: String(o.title) });
      } else if (r.faculty_id && o.faculty_id && r.faculty_id === o.faculty_id) {
        conflicts.push({ date: String(r.event_date), reason: `Faculty overlap for ${r.faculty_name} (${r.start_time}–${r.end_time})`, recordA: String(r.title), recordB: String(o.title) });
      } else if (
        r.activity_type === 'Class' &&
        o.activity_type === 'Class' &&
        r.class_section === o.class_section &&
        String(r.academic_year) === String(o.academic_year) &&
        String(r.semester ?? '') === String(o.semester ?? '')
      ) {
        conflicts.push({ date: String(r.event_date), reason: `Class overlap for ${r.class_section} (${r.academic_year}${r.semester ? ` · Sem ${r.semester}` : ''}, ${r.start_time}–${r.end_time})`, recordA: String(r.title), recordB: String(o.title) });
      }
    }
  }

  const batchSummary: Array<{
    academicCategory: string;
    programme: string;
    academicYear: string;
    semesterLabel: string;
    totalPeriods: number;
    regularPeriods: number;
    labPeriods: number;
    examAndEventPeriods: number;
  }> = [];

  for (const cat of ACADEMIC_CATEGORIES) {
    if (academicCategory !== 'ALL' && cat !== academicCategory) continue;
    for (const prog of PROGRAMMES_BY_CATEGORY[cat]) {
      if (programme !== 'ALL' && !programmeMatches(prog, programme)) continue;
      const progRecs = filtered.filter((r) => programmeMatches(String(r.department), prog));
      const yearsToReport = academicYear === 'ALL' ? ACADEMIC_YEARS : ([academicYear] as const);
      for (const yr of yearsToReport) {
        const yrRecs = progRecs.filter((r) => String(r.academic_year) === yr);
        const yrSems = inferSemesterForYear(yr);
        const semLabel = semester !== 'ALL' ? `Sem ${semester}` : (yrSems.length > 0 ? `Sem ${yrSems.join(' / ')}` : 'All');
        if (yrRecs.length > 0 || programme !== 'ALL') {
          batchSummary.push({
            academicCategory: cat,
            programme: prog,
            academicYear: yr,
            semesterLabel: semLabel,
            totalPeriods: yrRecs.length,
            regularPeriods: yrRecs.filter((r) => String(r.category) === 'Regular Class').length,
            labPeriods: yrRecs.filter((r) => String(r.category) === 'Laboratory').length,
            examAndEventPeriods: yrRecs.filter((r) => !['Regular Class', 'Laboratory'].includes(String(r.category))).length,
          });
        }
      }
    }
  }

  const historyRows = db.prepare(`
    SELECT h.*, u.full_name as editor_name FROM timetable_history h
    LEFT JOIN users u ON u.id = h.changed_by
    ORDER BY h.id DESC LIMIT 25
  `).all() as Array<Record<string, unknown>>;

  res.json({
    filtersApplied: { academicCategory, programme, academicYear, semester, classSection, subject },
    availableSections,
    availableSubjects,
    totals: {
      totalPeriods: filtered.length,
      regularClasses: filtered.filter((r) => String(r.category) === 'Regular Class').length,
      laboratories: filtered.filter((r) => String(r.category) === 'Laboratory').length,
      examinations: filtered.filter((r) => String(r.category).includes('Examination')).length,
      events: filtered.filter((r) => String(r.category).includes('Event')).length,
      distinctFaculties: facultyMap.size,
      distinctVenues: venueMap.size,
      conflictsCount: conflicts.length,
    },
    batchSummary,
    facultyUtilisation: Array.from(facultyMap.values()).sort((a, b) => b.periodsCount - a.periodsCount),
    venueUtilisation: Array.from(venueMap.values()).sort((a, b) => b.periodsCount - a.periodsCount),
    conflicts,
    history: historyRows.map((h) => ({
      id: Number(h.id),
      timetableId: String(h.timetable_id),
      action: String(h.action),
      snapshot: String(h.snapshot),
      editorName: h.editor_name ? String(h.editor_name) : String(h.changed_by),
      changedAt: String(h.changed_at),
    })),
  });
});

academicsRouter.post('/timetable', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only oversight access in Timetable.' });
    return;
  }
  if (!canManageTimetable(user)) {
    res.status(403).json({ error: 'Only HOD, teaching Faculty Members, or Lab Incharge can manage teaching timetables.' });
    return;
  }
  const {
    academicCategory,
    programme,
    department,
    academicYear,
    semester,
    classSection,
    activityType,
    title,
    description,
    category,
    subjectId,
    facultyId,
    facultyName,
    eventDate,
    dayOrder,
    startTime,
    endTime,
    venue,
    labDetails,
  } = req.body ?? {};

  if (!department || !academicYear || !classSection || !activityType || !title || !category || !facultyName || !eventDate || !dayOrder || !startTime || !endTime || !venue) {
    res.status(400).json({ error: 'Please complete all required timetable fields.' });
    return;
  }

  const resolved = resolveCategoryAndProgramme(
    typeof programme === 'string' && programme.trim() ? programme.trim() : String(department),
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const cleanProg = resolved.programme || String(department).trim();
  const cleanCat = resolved.academicCategory;
  const cleanSem = semester ? String(semester).trim() : null;
  const shiftDef = getShiftForCategory(cleanCat);

  const cleanStartTime = normalizeTimeStr(startTime);
  const cleanEndTime = normalizeTimeStr(endTime);
  const ttDateErr = validateStartEndSchedule({
    startDate: eventDate,
    startTime,
    endDate: eventDate,
    endTime,
    label: 'Timetable entry',
    requireFutureStart: true,
    requireTimes: true,
  });
  if (ttDateErr) {
    res.status(400).json({ error: ttDateErr });
    return;
  }

  const shiftErr = validateTimetableShiftAndDuration({
    academicCategory: cleanCat,
    activityType: String(activityType),
    category: String(category),
    startTime: cleanStartTime,
    endTime: cleanEndTime,
  });
  if (shiftErr) {
    res.status(400).json({ error: shiftErr });
    return;
  }

  const configs = getProgrammeAcademicConfigs();
  const isClassRecord = String(activityType) === 'Class';
  const ttDeptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: cleanCat,
    programme: cleanProg,
    allowAdministration: !isClassRecord,
    configs,
  });
  if (ttDeptAccessErr) {
    res.status(403).json({ error: ttDeptAccessErr });
    return;
  }
  let resolvedSubjectId: string | null = subjectId ? String(subjectId).trim() : null;
  let curriculumSource = 'Configured';

  if (isClassRecord) {
    // Prefer semester-wise programme_subjects lookup first
    const matchedSubj = resolvedSubjectId
      ? (db.prepare(`SELECT id, subject_name, academic_category, programme, semester, curriculum_source FROM programme_subjects WHERE id = ?`).get(resolvedSubjectId) as Record<string, unknown> | undefined)
      : (cleanSem
          ? (db.prepare(`SELECT id, subject_name, academic_category, programme, semester, curriculum_source FROM programme_subjects WHERE academic_category = ? AND programme = ? AND semester = ? AND LOWER(subject_name) = LOWER(?)`).get(cleanCat, cleanProg, cleanSem, String(title).trim()) as Record<string, unknown> | undefined)
          : undefined);
    if (matchedSubj) {
      resolvedSubjectId = String(matchedSubj.id);
      curriculumSource = String(matchedSubj.curriculum_source ?? 'Demonstration');
    } else {
      const validationErr = validateAcademicSelection({
        academicCategory: cleanCat,
        programme: cleanProg,
        section: cleanProg === 'Administration' ? null : String(classSection),
        subject: String(title),
        requireSection: true,
        requireSubject: true,
        allowAdministration: false,
        configs,
      });
      if (validationErr) {
        res.status(400).json({ error: validationErr });
        return;
      }
    }
  } else {
    const validationErr = validateAcademicSelection({
      academicCategory: cleanCat,
      programme: cleanProg,
      section: cleanProg === 'Administration' ? null : String(classSection),
      requireSection: false,
      requireSubject: false,
      allowAdministration: true,
      configs,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }
  }

  // Validate lab/practical sessions use a Laboratory venue if chosen from campus_rooms
  const roomRow = db.prepare(`SELECT room_type FROM campus_rooms WHERE LOWER(room_name) = LOWER(?) AND is_active = 1`).get(String(venue).trim()) as { room_type: string } | undefined;
  if (isClassRecord && String(category) === 'Laboratory' && roomRow && roomRow.room_type !== 'Laboratory') {
    res.status(400).json({ error: `Laboratory sessions must use a Laboratory venue. "${venue}" is configured as a ${roomRow.room_type}.` });
    return;
  }

  const storedClassSection =
    cleanProg === 'Administration' ? String(classSection).trim() : formatStoredClassSection(cleanProg, String(classSection));

  const conflict = checkTimetableConflict(
    String(eventDate),
    String(dayOrder).trim(),
    String(academicYear),
    cleanSem,
    cleanStartTime,
    cleanEndTime,
    String(venue).trim(),
    facultyId ? String(facultyId) : null,
    storedClassSection,
    String(activityType)
  );
  if (conflict) {
    res.status(409).json({ error: conflict });
    return;
  }

  const id = `TT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO timetable_records (
      id, department, academic_category, programme, academic_year, semester, class_section, shift,
      activity_type, title, description, category, subject_id,
      faculty_id, faculty_name, event_date, day_order, start_time, end_time, venue, lab_details,
      is_demo, curriculum_source, created_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    cleanProg,
    cleanCat || null,
    cleanProg,
    String(academicYear),
    cleanSem,
    storedClassSection,
    shiftDef.shiftCode,
    String(activityType),
    String(title).trim(),
    description ? String(description).trim() : null,
    String(category),
    resolvedSubjectId,
    facultyId ? String(facultyId) : null,
    String(facultyName).trim(),
    String(eventDate).trim(),
    String(dayOrder).trim(),
    cleanStartTime,
    cleanEndTime,
    String(venue).trim(),
    labDetails ? String(labDetails).trim() : null,
    curriculumSource,
    user.id,
    now
  );

  db.prepare(`INSERT INTO timetable_history (timetable_id, action, snapshot, changed_by, changed_at) VALUES (?, 'Created', ?, ?, ?)`)
    .run(id, JSON.stringify({ title, eventDate: String(eventDate).trim(), dayOrder, startTime: cleanStartTime, endTime: cleanEndTime, venue, shift: shiftDef.shiftCode, semester: cleanSem, classSection: storedClassSection }), user.id, now);

  logAudit(user.id, user.fullName, 'CREATE_TIMETABLE_RECORD', 'timetable_records', id, null, { title, eventDate: String(eventDate).trim(), venue, semester: cleanSem, shift: shiftDef.shiftCode });
  res.status(201).json({ id });
});

academicsRouter.put('/timetable/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    res.status(403).json({ error: 'Super Admin and Campus Administrator have read-only oversight access in Timetable.' });
    return;
  }
  if (!canManageTimetable(user)) {
    res.status(403).json({ error: 'Only HOD, teaching Faculty Members, or Lab Incharge can edit timetable records.' });
    return;
  }
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM timetable_records WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Timetable record not found.' });
    return;
  }

  const {
    title,
    description,
    category,
    eventDate,
    dayOrder,
    startTime,
    endTime,
    venue,
    labDetails,
    substitutionFacultyId,
    substitutionFacultyName,
    substitutionNote,
  } = req.body ?? {};

  const nextDate = eventDate ? String(eventDate).trim() : String(existing.event_date);
  const rawNextStart = startTime ? String(startTime) : String(existing.start_time);
  const rawNextEnd = endTime ? String(endTime) : String(existing.end_time);
  const nextStart = normalizeTimeStr(rawNextStart);
  const nextEnd = normalizeTimeStr(rawNextEnd);
  const nextVenue = venue ? String(venue).trim() : String(existing.venue);

  const nextDayOrder = dayOrder ? String(dayOrder).trim() : String(existing.day_order);
  const nextCategory = category ? String(category) : String(existing.category);
  const existingCat = existing.academic_category ? String(existing.academic_category) : inferCategoryForProgramme(String(existing.department));
  const existingSem = existing.semester ? String(existing.semester) : null;
  const ttEditDeptErr = validateStaffDepartmentAccess({
    user,
    academicCategory: existingCat,
    programme: String(existing.programme || existing.department || ''),
    allowAdministration: String(existing.activity_type) !== 'Class',
  });
  if (ttEditDeptErr) {
    res.status(403).json({ error: ttEditDeptErr });
    return;
  }

  const dateOrTimeChanged =
    nextDate !== String(existing.event_date) ||
    nextStart !== String(existing.start_time) ||
    nextEnd !== String(existing.end_time);
  const existingIsPast = String(existing.event_date) < getNowKolkata().date;
  const canCorrectHistory = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);
  const allowHistoricalEdit = canCorrectHistory && existingIsPast && nextDate === String(existing.event_date);
  const ttEditDateErr = validateStartEndSchedule({
    startDate: nextDate,
    startTime: rawNextStart,
    endDate: nextDate,
    endTime: rawNextEnd,
    label: 'Timetable entry',
    requireFutureStart: dateOrTimeChanged && !allowHistoricalEdit,
    requireTimes: true,
  });
  if (ttEditDateErr) {
    res.status(400).json({ error: ttEditDateErr });
    return;
  }

  const shiftErr = validateTimetableShiftAndDuration({
    academicCategory: existingCat,
    activityType: String(existing.activity_type),
    category: nextCategory,
    startTime: nextStart,
    endTime: nextEnd,
  });
  if (shiftErr) {
    res.status(400).json({ error: shiftErr });
    return;
  }

  const effectiveFacultyId = substitutionFacultyId
    ? String(substitutionFacultyId)
    : existing.faculty_id
      ? String(existing.faculty_id)
      : null;

  const conflict = checkTimetableConflict(
    nextDate,
    nextDayOrder,
    existing.academic_year ? String(existing.academic_year) : null,
    existingSem,
    nextStart,
    nextEnd,
    nextVenue,
    effectiveFacultyId,
    String(existing.class_section),
    String(existing.activity_type),
    id
  );
  if (conflict) {
    res.status(409).json({ error: conflict });
    return;
  }

  const nextTitle = title ? String(title).trim() : String(existing.title);
  if (String(existing.activity_type) === 'Class' && title) {
    const resolvedExisting = resolveCategoryAndProgramme(String(existing.department));
    if (resolvedExisting.academicCategory && isValidAcademicCategory(resolvedExisting.academicCategory) && isProgrammeInCategory(resolvedExisting.academicCategory, resolvedExisting.programme)) {
      const configs = getProgrammeAcademicConfigs();
      if (!isSubjectConfiguredForProgramme(resolvedExisting.academicCategory, resolvedExisting.programme, nextTitle, configs)) {
        res.status(400).json({ error: `Subject "${nextTitle}" is not configured for ${resolvedExisting.programme}.` });
        return;
      }
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE timetable_records
    SET title = ?, description = ?, category = ?, event_date = ?, day_order = ?, start_time = ?, end_time = ?,
        venue = ?, lab_details = ?, substitution_faculty_id = ?, substitution_faculty_name = ?, substitution_note = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextTitle,
    description !== undefined ? (description ? String(description).trim() : null) : (existing.description ? String(existing.description) : null),
    category ? String(category) : String(existing.category),
    nextDate,
    dayOrder ? String(dayOrder).trim() : String(existing.day_order),
    nextStart,
    nextEnd,
    nextVenue,
    labDetails !== undefined ? (labDetails ? String(labDetails).trim() : null) : (existing.lab_details ? String(existing.lab_details) : null),
    substitutionFacultyId !== undefined ? (substitutionFacultyId ? String(substitutionFacultyId) : null) : (existing.substitution_faculty_id ? String(existing.substitution_faculty_id) : null),
    substitutionFacultyName !== undefined ? (substitutionFacultyName ? String(substitutionFacultyName) : null) : (existing.substitution_faculty_name ? String(existing.substitution_faculty_name) : null),
    substitutionNote !== undefined ? (substitutionNote ? String(substitutionNote) : null) : (existing.substitution_note ? String(existing.substitution_note) : null),
    now,
    id
  );

  const actionLabel = substitutionFacultyName ? 'Substitution / Last-Minute Update' : 'Updated';
  db.prepare(`INSERT INTO timetable_history (timetable_id, action, snapshot, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)`)
    .run(id, actionLabel, JSON.stringify({ eventDate: nextDate, startTime: nextStart, endTime: nextEnd, venue: nextVenue, substitutionFacultyName }), user.id, now);

  // Notify affected students in that class
  const affectedStudents = getApprovedRosterWithDesignations().filter(
    (st) => st.linkedUserId && sectionMatches(st.classSection, String(existing.class_section), String(existing.department))
  );
  for (const st of affectedStudents) {
    createNotification(
      st.linkedUserId!,
      'Timetable Updated',
      `${nextTitle} on ${nextDate} (${nextStart}–${nextEnd}) in ${nextVenue}.`,
      'timetable',
      id
    );
  }

  logAudit(user.id, user.fullName, 'UPDATE_TIMETABLE_RECORD', 'timetable_records', id, existing, { nextDate, nextStart, nextEnd, nextVenue, substitutionFacultyName });
  res.json({ ok: true });
});

// ==========================================
// 3. DEPARTMENT UPDATES (3 INTERNAL SECTIONS)
// ==========================================

academicsRouter.get('/department-updates/general', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'department-updates')) {
    res.status(403).json({ error: 'Not authorised to access Department Updates.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM department_updates ORDER BY update_date DESC, created_at DESC').all() as Array<Record<string, unknown>>;
  const filtered = rows.filter((r) => {
    if (user.baseRole !== 'Student') return true;
    const classes: string[] = JSON.parse(String(r.target_classes || '[]'));
    return (
      classes.length === 0 ||
      classes.includes('All') ||
      (user.classSection && classes.some((c) => sectionMatches(user.classSection, c, String(r.department))))
    );
  });

  const histories = db.prepare('SELECT * FROM department_update_history ORDER BY id DESC LIMIT 50').all() as Array<Record<string, unknown>>;
  res.json({
    updates: filtered.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      description: String(r.description),
      department: String(r.department),
      academicYear: r.academic_year ? String(r.academic_year) : null,
      targetClasses: JSON.parse(String(r.target_classes || '[]')),
      updateDate: String(r.update_date),
      startTime: r.start_time ? String(r.start_time) : null,
      endTime: r.end_time ? String(r.end_time) : null,
      attachments: JSON.parse(String(r.attachments || '[]')),
      links: JSON.parse(String(r.links || '[]')),
      publisherId: String(r.publisher_id),
      publisherName: String(r.publisher_name),
      publisherRole: String(r.publisher_role),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      editHistory: histories.filter((h) => h.update_id === r.id).map((h) => ({
        id: Number(h.id),
        editorName: String(h.editor_name),
        editedAt: String(h.edited_at),
      })),
    })),
  });
});

academicsRouter.post('/department-updates/general', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const canPublish =
    ['Super Admin', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    hasPermission(user, 'updates.publish');

  if (!canPublish) {
    res.status(403).json({ error: 'Not authorised to publish general department updates.' });
    return;
  }

  const { title, description, academicCategory, programme, department, academicYear, targetClasses, updateDate, startTime, endTime, attachments, links } = req.body ?? {};
  const rawDeptOrProg = typeof programme === 'string' && programme.trim() ? programme.trim() : String(department ?? '').trim();
  if (!title || !description || !rawDeptOrProg || !updateDate) {
    res.status(400).json({ error: 'Title, description, department/programme, and date are required.' });
    return;
  }

  const cleanStartTime = startTime ? normalizeTimeStr(String(startTime)) : null;
  const cleanEndTime = endTime ? normalizeTimeStr(String(endTime)) : null;
  const updDateErr = validateStartEndSchedule({
    startDate: updateDate,
    startTime: startTime || undefined,
    endDate: updateDate,
    endTime: endTime || undefined,
    label: 'Department update',
    requireFutureStart: true,
    requireTimes: false,
  });
  if (updDateErr) {
    res.status(400).json({ error: updDateErr });
    return;
  }

  const resolved = resolveCategoryAndProgramme(
    rawDeptOrProg,
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const cleanProg = resolved.programme || rawDeptOrProg;
  const isAdminDept = cleanProg === 'Administration';
  const reqTargets = Array.isArray(targetClasses) ? targetClasses.map(String).filter(Boolean) : [];
  if (!isAdminDept && reqTargets.length === 0) {
    res.status(400).json({ error: 'Select at least one target section for programme updates.' });
    return;
  }

  const configs = getProgrammeAcademicConfigs();
  const updDeptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    allowAdministration: true,
    configs,
  });
  if (updDeptAccessErr) {
    res.status(403).json({ error: updDeptAccessErr });
    return;
  }
  const validationErr = validateAcademicSelection({
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    sections: isAdminDept ? [] : reqTargets,
    requireSection: !isAdminDept,
    allowAdministration: true,
    configs,
  });
  if (validationErr) {
    res.status(400).json({ error: validationErr });
    return;
  }

  const formattedTargets = isAdminDept
    ? (reqTargets.length > 0 ? reqTargets : ['All'])
    : reqTargets.map((c) => formatStoredClassSection(cleanProg, c));

  const id = `UPD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO department_updates (
      id, title, description, department, academic_year, target_classes, update_date,
      start_time, end_time, attachments, links, publisher_id, publisher_name, publisher_role, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(title).trim(),
    String(description).trim(),
    cleanProg,
    academicYear ? String(academicYear) : null,
    JSON.stringify(formattedTargets),
    String(updateDate).trim(),
    cleanStartTime,
    cleanEndTime,
    JSON.stringify(Array.isArray(attachments) ? attachments : []),
    JSON.stringify(Array.isArray(links) ? links : []),
    user.id,
    user.fullName,
    user.baseRole,
    now,
    now
  );

  logAudit(user.id, user.fullName, 'PUBLISH_DEPARTMENT_UPDATE', 'department_updates', id, null, { title, targetClasses: formattedTargets });
  res.status(201).json({ id });
});

academicsRouter.put('/department-updates/general/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const canPublish =
    ['Super Admin', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    hasPermission(user, 'updates.publish');
  if (!canPublish) {
    res.status(403).json({ error: 'Not authorised to edit department updates.' });
    return;
  }

  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM department_updates WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Update not found.' });
    return;
  }
  const { title, description, targetClasses, updateDate, startTime, endTime, links } = req.body ?? {};
  const nextDate = updateDate ? String(updateDate).trim() : String(existing.update_date);
  const rawNextStart = startTime !== undefined ? (startTime ? String(startTime) : '') : (existing.start_time ? String(existing.start_time) : '');
  const rawNextEnd = endTime !== undefined ? (endTime ? String(endTime) : '') : (existing.end_time ? String(existing.end_time) : '');
  const normNextStart = rawNextStart ? normalizeTimeStr(rawNextStart) : null;
  const normNextEnd = rawNextEnd ? normalizeTimeStr(rawNextEnd) : null;

  const existingResolved = resolveCategoryAndProgramme(String(existing.department ?? ''), null);
  const updEditDeptErr = validateStaffDepartmentAccess({
    user,
    academicCategory: existingResolved.academicCategory,
    programme: existingResolved.programme || String(existing.department ?? ''),
    allowAdministration: true,
  });
  if (updEditDeptErr) {
    res.status(403).json({ error: updEditDeptErr });
    return;
  }
  const scheduleChanged =
    nextDate !== String(existing.update_date) ||
    (normNextStart ?? '') !== (existing.start_time ? normalizeTimeStr(String(existing.start_time)) : '') ||
    (normNextEnd ?? '') !== (existing.end_time ? normalizeTimeStr(String(existing.end_time)) : '');
  const existingIsPast = String(existing.update_date) < getNowKolkata().date;
  const canCorrectHistory = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);
  const allowHistoricalEdit = canCorrectHistory && existingIsPast && nextDate === String(existing.update_date);

  const updEditErr = validateStartEndSchedule({
    startDate: nextDate,
    startTime: rawNextStart || undefined,
    endDate: nextDate,
    endTime: rawNextEnd || undefined,
    label: 'Department update',
    requireFutureStart: scheduleChanged && !allowHistoricalEdit,
    requireTimes: false,
  });
  if (updEditErr) {
    res.status(400).json({ error: updEditErr });
    return;
  }

  const now = new Date().toISOString();

  db.prepare(`INSERT INTO department_update_history (update_id, editor_id, editor_name, previous_snapshot, edited_at) VALUES (?, ?, ?, ?, ?)`)
    .run(id, user.id, user.fullName, JSON.stringify({ title: existing.title, description: existing.description, updateDate: existing.update_date, startTime: existing.start_time, endTime: existing.end_time }), now);

  db.prepare(`
    UPDATE department_updates
    SET title = ?, description = ?, target_classes = ?, update_date = ?, start_time = ?, end_time = ?, links = ?, updated_at = ?
    WHERE id = ?
  `).run(
    title ? String(title).trim() : String(existing.title),
    description ? String(description).trim() : String(existing.description),
    Array.isArray(targetClasses) && targetClasses.length > 0 ? JSON.stringify(targetClasses) : String(existing.target_classes),
    nextDate,
    normNextStart,
    normNextEnd,
    Array.isArray(links) ? JSON.stringify(links) : String(existing.links),
    now,
    id
  );
  res.json({ ok: true });
});

// Assignments
academicsRouter.get('/department-updates/assignments', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'department-updates')) {
    res.status(403).json({ error: 'Not authorised to access Department Updates.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM assignments ORDER BY due_date ASC, created_at DESC').all() as Array<Record<string, unknown>>;
  const filtered = rows.filter((r) => {
    if (user.baseRole !== 'Student') return true;
    const classes: string[] = JSON.parse(String(r.target_classes || '[]'));
    return (
      classes.length === 0 ||
      (user.classSection && classes.some((c) => sectionMatches(user.classSection, c, String(r.department))))
    );
  });

  const subs = db.prepare('SELECT * FROM assignment_submissions ORDER BY submitted_at DESC').all() as Array<Record<string, unknown>>;
  const versions = db.prepare('SELECT * FROM assignment_submission_versions ORDER BY version_number DESC').all() as Array<Record<string, unknown>>;

  res.json({
    assignments: filtered.map((a) => {
      const targetClasses: string[] = JSON.parse(String(a.target_classes || '[]'));
      const asgSubs = subs.filter((s) => s.assignment_id === a.id);
      const visibleSubs = user.baseRole === 'Student'
        ? asgSubs.filter((s) => s.student_user_id === user.id)
        : asgSubs;

      // Teacher tracking summary across approved roster in target classes
      let trackingSummary: Array<Record<string, unknown>> = [];
      if (user.baseRole !== 'Student') {
        const targetStudents = getApprovedRosterWithDesignations().filter(
          (st) => st.classSection && targetClasses.some((c) => sectionMatches(st.classSection, c, String(a.department)))
        );
        trackingSummary = targetStudents.map((st) => {
          const match = asgSubs.find((s) => s.student_user_id === st.linkedUserId);
          return {
            rosterId: st.id,
            studentName: st.fullName,
            rollNumber: st.rollNumber ?? 'Not stored',
            classSection: st.classSection,
            status: match ? String(match.status) : 'Not submitted',
            submittedAt: match ? String(match.submitted_at) : null,
            latestLink: match?.latest_link ? String(match.latest_link) : null,
            latestAttachments: match ? JSON.parse(String(match.latest_attachments || '[]')) : [],
            versions: match
              ? versions.filter((v) => v.submission_id === match.id).map((v) => ({
                  versionNumber: Number(v.version_number),
                  note: v.note ? String(v.note) : null,
                  link: v.link ? String(v.link) : null,
                  attachments: JSON.parse(String(v.attachments || '[]')),
                  submittedAt: String(v.submitted_at),
                }))
              : [],
          };
        });
      }

      return {
        id: String(a.id),
        title: String(a.title),
        subject: String(a.subject),
        description: String(a.description),
        department: String(a.department),
        academicYear: String(a.academic_year),
        targetClasses,
        dueDate: String(a.due_date),
        dueTime: String(a.due_time),
        attachments: JSON.parse(String(a.attachments || '[]')),
        links: JSON.parse(String(a.links || '[]')),
        creatorId: String(a.creator_id),
        creatorName: String(a.creator_name),
        createdAt: String(a.created_at),
        mySubmission: user.baseRole === 'Student' && visibleSubs[0]
          ? {
              id: String(visibleSubs[0].id),
              status: String(visibleSubs[0].status),
              latestNote: visibleSubs[0].latest_note ? String(visibleSubs[0].latest_note) : null,
              latestLink: visibleSubs[0].latest_link ? String(visibleSubs[0].latest_link) : null,
              latestAttachments: JSON.parse(String(visibleSubs[0].latest_attachments || '[]')),
              submittedAt: String(visibleSubs[0].submitted_at),
              versions: versions.filter((v) => v.submission_id === visibleSubs[0].id).map((v) => ({
                versionNumber: Number(v.version_number),
                note: v.note ? String(v.note) : null,
                link: v.link ? String(v.link) : null,
                attachments: JSON.parse(String(v.attachments || '[]')),
                submittedAt: String(v.submitted_at),
              })),
            }
          : null,
        trackingSummary,
      };
    }),
  });
});

academicsRouter.post('/department-updates/assignments', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const canCreate = ['Super Admin', 'HOD'].includes(user.baseRole) || (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member');
  if (!canCreate) {
    res.status(403).json({ error: 'Only authorised Faculty or HOD can create assignments.' });
    return;
  }

  const { title, subject, description, academicCategory, programme, department, academicYear, targetClasses, dueDate, dueTime, attachments, links } = req.body ?? {};
  const rawDeptOrProg = typeof programme === 'string' && programme.trim() ? programme.trim() : String(department ?? '').trim();
  if (!title || !subject || !description || !rawDeptOrProg || !academicYear || !Array.isArray(targetClasses) || targetClasses.length === 0 || !dueDate || !dueTime) {
    res.status(400).json({ error: 'Please complete all required assignment fields.' });
    return;
  }

  const cleanDueTime = normalizeTimeStr(String(dueTime));
  const deadlineErr = validateAssignmentDeadline({ dueDate, dueTime });
  if (deadlineErr) {
    res.status(400).json({ error: deadlineErr });
    return;
  }

  const resolved = resolveCategoryAndProgramme(
    rawDeptOrProg,
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const cleanProg = resolved.programme || rawDeptOrProg;
  const configs = getProgrammeAcademicConfigs();
  const asgDeptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    configs,
  });
  if (asgDeptAccessErr) {
    res.status(403).json({ error: asgDeptAccessErr });
    return;
  }
  const reqTargets = targetClasses.map(String).filter(Boolean);
  const validationErr = validateAcademicSelection({
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    sections: reqTargets,
    subject: String(subject),
    requireSection: true,
    requireSubject: true,
    configs,
  });
  if (validationErr) {
    res.status(400).json({ error: validationErr });
    return;
  }

  const formattedTargets = reqTargets.map((c) => formatStoredClassSection(cleanProg, c));
  const id = `ASG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO assignments (
      id, title, subject, description, department, academic_year, target_classes, due_date, due_time,
      attachments, links, creator_id, creator_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(title).trim(),
    String(subject).trim(),
    String(description).trim(),
    cleanProg,
    String(academicYear),
    JSON.stringify(formattedTargets),
    String(dueDate).trim(),
    cleanDueTime,
    JSON.stringify(Array.isArray(attachments) ? attachments : []),
    JSON.stringify(Array.isArray(links) ? links : []),
    user.id,
    user.fullName,
    now
  );

  // Notify students in target classes
  const students = getApprovedRosterWithDesignations().filter(
    (s) => s.linkedUserId && s.classSection && formattedTargets.some((c) => sectionMatches(s.classSection, c, cleanProg))
  );
  for (const s of students) {
    createNotification(s.linkedUserId!, 'New Assignment Published', `${title} (${subject}) due ${dueDate} at ${dueTime}.`, 'department-updates', id);
  }

  logAudit(user.id, user.fullName, 'CREATE_ASSIGNMENT', 'assignments', id, null, { title, subject, targetClasses: formattedTargets, dueDate });
  res.status(201).json({ id });
});

academicsRouter.post('/department-updates/assignments/:id/submit', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole !== 'Student') {
    res.status(403).json({ error: 'Only students can submit assignment work.' });
    return;
  }
  const assignmentId = String(req.params.id);
  const asg = db.prepare('SELECT * FROM assignments WHERE id = ?').get(assignmentId) as Record<string, unknown> | undefined;
  if (!asg) {
    res.status(404).json({ error: 'Assignment not found.' });
    return;
  }

  const { note, link, attachments } = req.body ?? {};
  const attList = Array.isArray(attachments) ? attachments : [];
  if (!link && attList.length === 0 && !note) {
    res.status(400).json({ error: 'Attach a file, provide a submission link, or add a submission note.' });
    return;
  }

  const now = new Date().toISOString();
  const dueIso = `${asg.due_date}T${asg.due_time}:00`;
  const isLate = new Date(now) > new Date(dueIso);
  const status = isLate ? 'Late' : 'On time';

  const existingSub = db.prepare('SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_user_id = ?')
    .get(assignmentId, user.id) as Record<string, unknown> | undefined;

  if (existingSub) {
    const subId = String(existingSub.id);
    const vCount = (db.prepare('SELECT COUNT(*) as c FROM assignment_submission_versions WHERE submission_id = ?').get(subId) as { c: number }).c;
    db.prepare(`
      UPDATE assignment_submissions
      SET status = ?, latest_note = ?, latest_link = ?, latest_attachments = ?, submitted_at = ?
      WHERE id = ?
    `).run(status, note ? String(note).trim() : null, link ? String(link).trim() : null, JSON.stringify(attList), now, subId);

    db.prepare(`
      INSERT INTO assignment_submission_versions (submission_id, version_number, note, link, attachments, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(subId, vCount + 1, note ? String(note).trim() : null, link ? String(link).trim() : null, JSON.stringify(attList), now);
    res.json({ submissionId: subId, version: vCount + 1, status });
  } else {
    const subId = `SUB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(`
      INSERT INTO assignment_submissions (
        id, assignment_id, student_user_id, student_name, roll_number, class_section,
        status, latest_note, latest_link, latest_attachments, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      subId,
      assignmentId,
      user.id,
      user.fullName,
      user.rollNumber ?? 'Not stored',
      user.classSection ?? 'Not assigned',
      status,
      note ? String(note).trim() : null,
      link ? String(link).trim() : null,
      JSON.stringify(attList),
      now
    );
    db.prepare(`
      INSERT INTO assignment_submission_versions (submission_id, version_number, note, link, attachments, submitted_at)
      VALUES (?, 1, ?, ?, ?, ?)
    `).run(subId, note ? String(note).trim() : null, link ? String(link).trim() : null, JSON.stringify(attList), now);
    res.status(201).json({ submissionId: subId, version: 1, status });
  }
});

// Study Materials
academicsRouter.get('/department-updates/materials', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!canAccessModule(user, 'department-updates')) {
    res.status(403).json({ error: 'Not authorised to access Department Updates.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM study_materials ORDER BY upload_date DESC, created_at DESC').all() as Array<Record<string, unknown>>;
  const filtered = rows.filter((r) => {
    if (user.baseRole !== 'Student') return true;
    const classes: string[] = JSON.parse(String(r.target_classes || '[]'));
    return (
      classes.length === 0 ||
      (user.classSection && classes.some((c) => sectionMatches(user.classSection, c, String(r.department))))
    );
  });

  res.json({
    materials: filtered.map((m) => ({
      id: String(m.id),
      title: String(m.title),
      subject: String(m.subject),
      unit: String(m.unit),
      description: m.description ? String(m.description) : null,
      department: String(m.department),
      academicYear: String(m.academic_year),
      targetClasses: JSON.parse(String(m.target_classes || '[]')),
      attachments: JSON.parse(String(m.attachments || '[]')),
      links: JSON.parse(String(m.links || '[]')),
      uploaderId: String(m.uploader_id),
      uploaderName: String(m.uploader_name),
      uploadDate: String(m.upload_date),
      createdAt: String(m.created_at),
    })),
  });
});

academicsRouter.post('/department-updates/materials', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const canUpload = ['Super Admin', 'HOD'].includes(user.baseRole) || (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member');
  if (!canUpload) {
    res.status(403).json({ error: 'Students cannot upload study materials. Only authorised Faculty or HOD can upload.' });
    return;
  }

  const { title, subject, unit, description, academicCategory, programme, department, academicYear, targetClasses, attachments, links } = req.body ?? {};
  const rawDeptOrProg = typeof programme === 'string' && programme.trim() ? programme.trim() : String(department ?? '').trim();
  if (!title || !subject || !unit || !rawDeptOrProg || !academicYear || !Array.isArray(targetClasses) || targetClasses.length === 0) {
    res.status(400).json({ error: 'Title, subject, unit, department/programme, academic year, and target classes are required.' });
    return;
  }

  const resolved = resolveCategoryAndProgramme(
    rawDeptOrProg,
    typeof academicCategory === 'string' && academicCategory.trim() ? academicCategory.trim() : null
  );
  const cleanProg = resolved.programme || rawDeptOrProg;
  const configs = getProgrammeAcademicConfigs();
  const matDeptAccessErr = validateStaffDepartmentAccess({
    user,
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    configs,
  });
  if (matDeptAccessErr) {
    res.status(403).json({ error: matDeptAccessErr });
    return;
  }
  const reqTargets = targetClasses.map(String).filter(Boolean);
  const validationErr = validateAcademicSelection({
    academicCategory: resolved.academicCategory,
    programme: cleanProg,
    sections: reqTargets,
    subject: String(subject),
    requireSection: true,
    requireSubject: true,
    configs,
  });
  if (validationErr) {
    res.status(400).json({ error: validationErr });
    return;
  }

  const formattedTargets = reqTargets.map((c) => formatStoredClassSection(cleanProg, c));
  const id = `MAT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const uploadDate = now.slice(0, 10);

  db.prepare(`
    INSERT INTO study_materials (
      id, title, subject, unit, description, department, academic_year, target_classes,
      attachments, links, uploader_id, uploader_name, upload_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(title).trim(),
    String(subject).trim(),
    String(unit).trim(),
    description ? String(description).trim() : null,
    cleanProg,
    String(academicYear),
    JSON.stringify(formattedTargets),
    JSON.stringify(Array.isArray(attachments) ? attachments : []),
    JSON.stringify(Array.isArray(links) ? links : []),
    user.id,
    user.fullName,
    uploadDate,
    now
  );

  const students = getApprovedRosterWithDesignations().filter(
    (s) => s.linkedUserId && s.classSection && formattedTargets.some((c) => sectionMatches(s.classSection, c, cleanProg))
  );
  for (const s of students) {
    createNotification(s.linkedUserId!, 'New Study Material Uploaded', `${title} (${subject} · ${unit}) uploaded by ${user.fullName}.`, 'department-updates', id);
  }

  logAudit(user.id, user.fullName, 'UPLOAD_STUDY_MATERIAL', 'study_materials', id, null, { title, subject, unit, targetClasses: formattedTargets });
  res.status(201).json({ id });
});
