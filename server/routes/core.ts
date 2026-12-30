import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import {
  buildAuthUser,
  createNotification,
  db,
  ensureStudentIdQrToken,
  getApprovedRosterWithDesignations,
  getProgrammeAcademicConfigs,
  getUserDesignations,
  logActivity,
  logAudit,
  UPLOADS_DIR,
} from '../db.ts';
import {
  canAccessModule,
  extractTokenFromRequest,
  hashPassword,
  hasPermission,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type AuthedRequest,
} from '../auth.ts';
import {
  ADDITIONAL_DESIGNATIONS,
  BASE_ROLES,
  DEPARTMENTS,
  formatDisplayNameInitial,
  inferProgrammeCategory,
  MUTUALLY_EXCLUSIVE_DESIGNATIONS,
  normalizeProgrammeKey,
  PROGRAMMES_BY_CATEGORY,
  programmeMatches,
  STUDENT_ONLY_DESIGNATIONS,
  type AdditionalDesignation,
  type BaseRole,
} from '../../src/shared/types.ts';
import {
  formatStoredClassSection,
  isProgrammeInCategory,
  isValidAcademicCategory,
  listUnconfiguredProgrammes,
  makeProgrammeConfigKey,
  resolveCategoryAndProgramme,
  validateAcademicSelection,
} from '../../src/shared/academicConfig.ts';
import { getNowKolkata } from '../../src/shared/dateTimeValidation.ts';

export const coreRouter = express.Router();

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'text/plain',
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    cb(null, safeName);
  },
});

export const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: { fileSize: 15 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

export function requireAuth(req: AuthedRequest, res: Response, next: express.NextFunction): void {
  const { token } = extractTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }
  const user = buildAuthUser(payload.uid, { includeStudentQr: true });
  if (!user || !user.isActive) {
    res.status(401).json({ error: 'Account unavailable or deactivated.' });
    return;
  }
  req.authUser = user;
  next();
}

// Login
coreRouter.post('/auth/login', (req: Request, res: Response) => {
  const { loginId, password, rememberMe } = req.body ?? {};
  const cleanId = typeof loginId === 'string' ? loginId.trim() : '';
  const cleanPass = typeof password === 'string' ? password : '';

  if (!cleanId || !cleanPass) {
    res.status(400).json({ error: 'Please enter both Login ID and Password.' });
    return;
  }

  const row = db
    .prepare('SELECT id, password_hash, is_active FROM users WHERE UPPER(login_id) = UPPER(?)')
    .get(cleanId) as { id: string; password_hash: string; is_active: number } | undefined;

  if (!row || !verifyPassword(cleanPass, row.password_hash)) {
    res.status(401).json({ error: 'Invalid Login ID or Password.' });
    return;
  }

  if (!row.is_active) {
    res.status(403).json({ error: 'This account is deactivated. Contact Super Admin.' });
    return;
  }

  const user = buildAuthUser(row.id, { includeStudentQr: true });
  if (!user) {
    res.status(500).json({ error: 'Failed to load user profile.' });
    return;
  }

  const ttlMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const token = signSessionToken(user.id, ttlMs);

  if (rememberMe) {
    res.cookie('deptsync_session', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      maxAge: ttlMs,
      path: '/',
    } as express.CookieOptions);
  }

  logAudit(user.id, user.fullName, 'USER_LOGIN', 'auth', user.id, null, { rememberMe: Boolean(rememberMe) }, user.baseRole, 'Authentication', user.department);
  logActivity(user.id, user.fullName, user.baseRole, 'User Login', 'Authentication', user.id, { rememberMe: Boolean(rememberMe) }, user.department);
  res.json({ token, user });
});

coreRouter.post('/auth/logout', (req: AuthedRequest, res: Response) => {
  res.clearCookie('deptsync_session', {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  } as express.CookieOptions);
  res.json({ ok: true });
});

coreRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.authUser });
});

// Documented Demo Credentials list (IDs & roles only — never returns hashes or real institutional secrets)
coreRouter.get('/auth/demo-directory', (_req: Request, res: Response) => {
  const rows = db.prepare(`
    SELECT u.id, u.login_id, u.full_name, u.base_role, u.staff_classification, u.job_title, u.official_designation,
           u.department, u.programme, u.academic_category, u.semester, u.is_phd_verified, u.is_fictional_legacy,
           r.full_name as roster_name, r.roll_number, r.class_section, r.academic_year
    FROM users u
    LEFT JOIN approved_student_roster r ON r.linked_user_id = u.id
    WHERE u.is_active = 1 AND u.is_fictional_legacy = 0
    ORDER BY
      CASE u.base_role
        WHEN 'Super Admin' THEN 1
        WHEN 'Campus Administrator' THEN 2
        WHEN 'HOD' THEN 3
        WHEN 'Faculty/Staff' THEN 4
        WHEN 'Lab Incharge' THEN 5
        WHEN 'Security Personnel' THEN 6
        WHEN 'Maintenance Staff' THEN 7
        WHEN 'Hostel Warden' THEN 8
        WHEN 'Librarian' THEN 9
        WHEN 'Student' THEN 10
        ELSE 11
      END, u.login_id ASC
  `).all() as Array<Record<string, unknown>>;

  const nowMs = Date.now();
  res.json({
    note: 'Isolated demonstration accounts only. Not institutional credentials.',
    demoPasswordHint: 'DeptSync@2026',
    accounts: rows.map((r) => {
      const fullName = r.roster_name ? String(r.roster_name) : String(r.full_name);
      const isPhdVerified = Boolean(r.is_phd_verified);
      const activeDesigs = getUserDesignations(String(r.id))
        .filter((d) => d.isActive && (!d.expiresAt || new Date(d.expiresAt).getTime() >= nowMs))
        .map((d) => d.designation);
      return {
        loginId: String(r.login_id),
        fullName,
        displayName: formatDisplayNameInitial(fullName, isPhdVerified),
        baseRole: String(r.base_role),
        classification: r.staff_classification ? String(r.staff_classification) : null,
        officialDesignation: r.official_designation
          ? String(r.official_designation)
          : r.job_title
            ? String(r.job_title)
            : null,
        department: r.department ? String(r.department) : null,
        programme: r.programme ? String(r.programme) : null,
        academicCategory: r.academic_category ? String(r.academic_category) : null,
        academicYear: r.academic_year ? String(r.academic_year) : null,
        semester: r.semester ? String(r.semester) : null,
        rollNumber: r.roll_number ? String(r.roll_number) : null,
        classSection: r.class_section ? String(r.class_section) : null,
        designations: activeDesigs,
      };
    }),
  });
});

// Dashboard overview endpoint
coreRouter.get('/dashboard', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const approvedStudents = (db.prepare('SELECT COUNT(*) as c FROM approved_student_roster WHERE COALESCE(is_fictional_sample, 0) = 0').get() as { c: number }).c;
  const activeStaff = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_active = 1 AND base_role != 'Student'`).get() as { c: number }).c;
  const activeLatecomers = (db.prepare(`SELECT COUNT(*) as c FROM latecomer_records WHERE overall_status = 'Active'`).get() as { c: number }).c;

  let pendingRequests = 0;
  if (user.baseRole === 'Student') {
    const od = (db.prepare(`SELECT COUNT(*) as c FROM od_requests WHERE applicant_id = ? AND overall_status = 'Pending'`).get(user.id) as { c: number }).c;
    const lv = (db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE applicant_id = ? AND overall_status = 'Pending'`).get(user.id) as { c: number }).c;
    const gp = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE student_user_id = ? AND status = 'Pending'`).get(user.id) as { c: number }).c;
    pendingRequests = od + lv + gp;
  } else if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') {
    const od = (db.prepare(`SELECT COUNT(*) as c FROM od_requests WHERE applicant_type != 'Student' AND overall_status = 'Pending'`).get() as { c: number }).c;
    const lv = (db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE applicant_type != 'Student' AND overall_status = 'Pending'`).get() as { c: number }).c;
    const bk = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE status = 'Pending'`).get() as { c: number }).c;
    pendingRequests = od + lv + bk;
  } else {
    const od = (db.prepare(`SELECT COUNT(*) as c FROM od_recipients WHERE recipient_id = ? AND decision = 'Pending'`).get(user.id) as { c: number }).c;
    const lv = (db.prepare(`SELECT COUNT(*) as c FROM leave_recipients WHERE recipient_id = ? AND decision = 'Pending'`).get(user.id) as { c: number }).c;
    const gp = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE recipient_id = ? AND status = 'Pending'`).get(user.id) as { c: number }).c;
    pendingRequests = od + lv + gp;
  }

  const totalSessions = (db.prepare('SELECT COUNT(*) as c FROM attendance_sessions').get() as { c: number }).c;
  const todayStr = getNowKolkata().date;

  // Role-specific dashboard payloads for Super Admin, Campus Administrator, and HOD
  // (All other 7 roles retain the exact existing dashboard payload untouched)
  if (user.baseRole === 'Super Admin') {
    const allUsers = db.prepare(`
      SELECT id, full_name, base_role, staff_classification, department, is_fictional_legacy, is_active
      FROM users
    `).all() as Array<Record<string, unknown>>;
    const allRoster = db.prepare(`
      SELECT id, department, academic_year, class_section, roll_number, linked_user_id, is_hostel_resident
      FROM approved_student_roster
      WHERE COALESCE(is_fictional_sample, 0) = 0
    `).all() as Array<Record<string, unknown>>;

    const activeUsers = allUsers.filter((u) => Number(u.is_active) === 1).length;
    const inactiveUsers = allUsers.filter((u) => Number(u.is_active) === 0).length;
    const realUsers = allUsers.filter((u) => Number(u.is_fictional_legacy) === 0);
    const legacyUsersCount = allUsers.filter((u) => Number(u.is_fictional_legacy) === 1).length;
    const facultyMembers = realUsers.filter((u) => u.base_role === 'Faculty/Staff' && u.staff_classification === 'Faculty Member').length;
    const regularStaff = realUsers.filter((u) => u.base_role === 'Faculty/Staff' && u.staff_classification === 'Regular Staff').length;

    const roleCounts = BASE_ROLES.map((r) => ({
      role: r,
      activeCount: allUsers.filter((u) => u.base_role === r && Number(u.is_active) === 1).length,
      totalCount: allUsers.filter((u) => u.base_role === r).length,
    }));

    const deptSet = new Set<string>();
    for (const u of allUsers) {
      if (u.department) deptSet.add(String(u.department));
    }
    for (const r of allRoster) {
      if (r.department) deptSet.add(String(r.department));
    }
    const departmentBreakdown = Array.from(deptSet).sort().map((dept) => ({
      department: dept,
      usersCount: allUsers.filter((u) => u.department === dept && Number(u.is_active) === 1).length,
      rosterStudentsCount: allRoster.filter((r) => r.department === dept).length,
    }));

    const classMap = new Map<string, { department: string; academicYear: string; classSection: string; count: number }>();
    for (const r of allRoster) {
      const dept = r.department ? String(r.department) : 'Unassigned';
      const yr = r.academic_year ? String(r.academic_year) : 'Unassigned';
      const cls = r.class_section ? String(r.class_section) : 'Unassigned';
      const key = `${dept}|${yr}|${cls}`;
      const existing = classMap.get(key);
      if (existing) existing.count += 1;
      else classMap.set(key, { department: dept, academicYear: yr, classSection: cls, count: 1 });
    }

    const incompleteRosterCount = allRoster.filter((r) => !r.roll_number || !r.academic_year || !r.class_section).length;
    const activeDesignationsCount = (db.prepare(`SELECT COUNT(*) as c FROM designations WHERE is_active = 1`).get() as { c: number }).c;
    const pendingCorrectionsCount = (db.prepare(`SELECT COUNT(*) as c FROM attendance_correction_requests WHERE status = 'Pending'`).get() as { c: number }).c;
    const pendingOdCount = (db.prepare(`SELECT COUNT(*) as c FROM od_requests WHERE applicant_type != 'Student' AND overall_status = 'Pending'`).get() as { c: number }).c;
    const pendingLeaveCount = (db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE applicant_type != 'Student' AND overall_status = 'Pending'`).get() as { c: number }).c;
    const pendingBookingsCount = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE status = 'Pending'`).get() as { c: number }).c;
    const pendingGatePassesCount = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE status = 'Pending'`).get() as { c: number }).c;
    const openComplaintsCount = (db.prepare(`SELECT COUNT(*) as c FROM complaints_feedback WHERE status IN ('Submitted', 'Under Review', 'In Progress')`).get() as { c: number }).c;
    const totalAuditLogs = (db.prepare(`SELECT COUNT(*) as c FROM audit_logs`).get() as { c: number }).c;
    const totalActivityLogs = (db.prepare(`SELECT COUNT(*) as c FROM activity_logs`).get() as { c: number }).c;

    const moduleOversight = [
      { module: 'attendance', label: 'Attendance Sessions', count: totalSessions },
      { module: 'timetable', label: 'Timetable Records', count: (db.prepare(`SELECT COUNT(*) as c FROM timetable_records`).get() as { c: number }).c },
      { module: 'latecomer', label: 'Active Latecomers', count: activeLatecomers },
      { module: 'od', label: 'OD Requests', count: (db.prepare(`SELECT COUNT(*) as c FROM od_requests`).get() as { c: number }).c },
      { module: 'leave', label: 'Leave Requests', count: (db.prepare(`SELECT COUNT(*) as c FROM leave_requests`).get() as { c: number }).c },
      { module: 'department-updates', label: 'Dept Updates', count: (db.prepare(`SELECT COUNT(*) as c FROM department_updates`).get() as { c: number }).c },
      { module: 'classroom-lab', label: 'Rooms & Labs', count: (db.prepare(`SELECT COUNT(*) as c FROM campus_rooms WHERE is_active = 1`).get() as { c: number }).c },
      { module: 'hall-booking', label: 'Halls Configured', count: (db.prepare(`SELECT COUNT(*) as c FROM campus_halls`).get() as { c: number }).c },
      { module: 'gate-pass', label: 'Gate Passes', count: (db.prepare(`SELECT COUNT(*) as c FROM gate_passes`).get() as { c: number }).c },
      { module: 'events-info', label: 'Events & Info', count: (db.prepare(`SELECT COUNT(*) as c FROM campus_events_info`).get() as { c: number }).c },
      { module: 'complaints-feedback', label: 'Complaints & Feedback', count: (db.prepare(`SELECT COUNT(*) as c FROM complaints_feedback`).get() as { c: number }).c },
      { module: 'lost-found', label: 'Lost & Found', count: (db.prepare(`SELECT COUNT(*) as c FROM lost_found_items`).get() as { c: number }).c },
      { module: 'library', label: 'Library Books', count: (db.prepare(`SELECT COUNT(*) as c FROM library_books`).get() as { c: number }).c },
      { module: 'hostel', label: 'Hostel Rooms', count: (db.prepare(`SELECT COUNT(*) as c FROM hostel_rooms`).get() as { c: number }).c },
    ];

    const pendingAdminActions = [
      { id: 'roster-incomplete', label: 'Incomplete Approved Roster Profiles', count: incompleteRosterCount, targetModule: 'roster-users', detail: 'Missing roll number, year, or section' },
      { id: 'att-corr', label: 'Pending Attendance Corrections', count: pendingCorrectionsCount, targetModule: 'attendance', detail: 'Awaiting faculty/HOD review' },
      { id: 'fac-book', label: 'Pending Room, Lab & Hall Bookings', count: pendingBookingsCount, targetModule: 'hall-booking', detail: 'Facility schedule requests awaiting review' },
      { id: 'od-leave', label: 'Pending Staff OD & Leave Requests', count: pendingOdCount + pendingLeaveCount, targetModule: 'od', detail: `${pendingOdCount} Staff OD · ${pendingLeaveCount} Staff Leave` },
      { id: 'gate-pass', label: 'Pending Gate Pass Approvals', count: pendingGatePassesCount, targetModule: 'gate-pass', detail: 'Student exit requests awaiting approval' },
      { id: 'complaints', label: 'Open Complaints & Feedback', count: openComplaintsCount, targetModule: 'complaints-feedback', detail: 'Submitted or under review' },
    ];

    const recentAuditLogs = db.prepare(`
      SELECT id, user_name, user_role, action, module, entity_type, entity_id, created_at
      FROM audit_logs ORDER BY id DESC LIMIT 6
    `).all() as Array<Record<string, unknown>>;

    const recentNotifications = db.prepare(`
      SELECT id, title, message, target_module, is_read, created_at
      FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5
    `).all(user.id) as Array<Record<string, unknown>>;

    const settingsRows = db.prepare(`SELECT key, value FROM app_settings`).all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const s of settingsRows) settings[s.key] = s.value;

    const upcomingEvents = db.prepare(`
      SELECT id, title, department, academic_year, class_section, category, event_date, start_time, end_time, venue, faculty_name
      FROM timetable_records
      WHERE activity_type = 'Event' AND event_date >= ?
      ORDER BY event_date ASC, start_time ASC
      LIMIT 6
    `).all(todayStr) as Array<Record<string, unknown>>;

    res.json({
      metrics: {
        approvedStudents,
        activeStaff,
        pendingRequests,
        upcomingEventsCount: upcomingEvents.length,
        activeLatecomers,
        totalAttendanceSessions: totalSessions,
      },
      upcomingEvents: upcomingEvents.map((e) => ({
        id: String(e.id),
        title: String(e.title),
        department: String(e.department),
        academicYear: String(e.academic_year),
        classSection: String(e.class_section),
        category: String(e.category),
        eventDate: String(e.event_date),
        startTime: String(e.start_time),
        endTime: String(e.end_time),
        venue: String(e.venue),
        facultyName: String(e.faculty_name),
      })),
      studentAttendanceSummary: null,
      roleDashboard: {
        kind: 'super-admin',
        systemOverview: {
          totalUsers: allUsers.length,
          activeUsers,
          inactiveUsers,
          legacyUsersCount,
          approvedStudents,
          facultyMembers,
          regularStaff,
          departmentsCount: departmentBreakdown.length,
          activeDesignationsCount,
          totalAuditLogs,
          totalActivityLogs,
        },
        roleBreakdown: roleCounts,
        departmentBreakdown,
        classBreakdown: Array.from(classMap.values()),
        moduleOversight,
        pendingAdminActions,
        recentAuditLogs: recentAuditLogs.map((l) => ({
          id: Number(l.id),
          userName: String(l.user_name),
          userRole: l.user_role ? String(l.user_role) : 'User',
          action: String(l.action),
          module: l.module ? String(l.module) : String(l.entity_type),
          entityId: String(l.entity_id),
          createdAt: String(l.created_at),
        })),
        recentNotifications: recentNotifications.map((n) => ({
          id: String(n.id),
          title: String(n.title),
          message: String(n.message),
          targetModule: String(n.target_module),
          isRead: Boolean(n.is_read),
          createdAt: String(n.created_at),
        })),
        settings,
      },
    });
    return;
  }

  if (user.baseRole === 'Campus Administrator') {
    const totalRoomsAndLabs = (db.prepare(`SELECT COUNT(*) as c FROM campus_rooms WHERE is_active = 1`).get() as { c: number }).c;
    const availableRoomsAndLabs = (db.prepare(`SELECT COUNT(*) as c FROM campus_rooms WHERE is_active = 1 AND is_available = 1`).get() as { c: number }).c;
    const roomBookingsPending = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Room' AND status = 'Pending'`).get() as { c: number }).c;
    const roomBookingsApproved = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Room' AND status = 'Approved'`).get() as { c: number }).c;
    const totalHalls = (db.prepare(`SELECT COUNT(*) as c FROM campus_halls`).get() as { c: number }).c;
    const hallBookingsPending = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Hall' AND status = 'Pending'`).get() as { c: number }).c;
    const hallBookingsApproved = (db.prepare(`SELECT COUNT(*) as c FROM facility_bookings WHERE facility_kind = 'Hall' AND status = 'Approved'`).get() as { c: number }).c;

    const gatePassesTotal = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes`).get() as { c: number }).c;
    const gatePassesPending = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE status = 'Pending'`).get() as { c: number }).c;
    const gatePassesApproved = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE status = 'Approved'`).get() as { c: number }).c;
    const gatePassesDeparted = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE actual_departure_time IS NOT NULL`).get() as { c: number }).c;
    const gatePassesReturned = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE actual_return_time IS NOT NULL`).get() as { c: number }).c;

    const eventsCount = (db.prepare(`SELECT COUNT(*) as c FROM campus_events_info WHERE category = 'Events'`).get() as { c: number }).c;
    const generalInfoCount = (db.prepare(`SELECT COUNT(*) as c FROM campus_events_info WHERE category = 'General Information'`).get() as { c: number }).c;
    const recentEventsInfo = db.prepare(`
      SELECT id, category, announcement_type, title, event_name, start_date, target_audience, publisher_name, created_at
      FROM campus_events_info ORDER BY created_at DESC LIMIT 5
    `).all() as Array<Record<string, unknown>>;

    const complaintsTotal = (db.prepare(`SELECT COUNT(*) as c FROM complaints_feedback`).get() as { c: number }).c;
    const complaintsOpen = (db.prepare(`SELECT COUNT(*) as c FROM complaints_feedback WHERE status IN ('Submitted', 'Under Review', 'In Progress')`).get() as { c: number }).c;
    const complaintsResolved = (db.prepare(`SELECT COUNT(*) as c FROM complaints_feedback WHERE status IN ('Resolved', 'Closed')`).get() as { c: number }).c;

    const lostFoundTotal = (db.prepare(`SELECT COUNT(*) as c FROM lost_found_items`).get() as { c: number }).c;
    const lostFoundOpen = (db.prepare(`SELECT COUNT(*) as c FROM lost_found_items WHERE status = 'Open'`).get() as { c: number }).c;
    const lostFoundRecovered = (db.prepare(`SELECT COUNT(*) as c FROM lost_found_items WHERE status IN ('Claimed', 'Recovered', 'Closed')`).get() as { c: number }).c;

    const libraryBooksTotal = (db.prepare(`SELECT COUNT(*) as c FROM library_books`).get() as { c: number }).c;
    const libraryCopiesAvailable = (db.prepare(`SELECT COALESCE(SUM(available_copies), 0) as c FROM library_books`).get() as { c: number }).c;
    const libraryCurrentlyIssued = (db.prepare(`SELECT COUNT(*) as c FROM library_transactions WHERE status = 'Issued'`).get() as { c: number }).c;
    const libraryOverdue = (db.prepare(`SELECT COUNT(*) as c FROM library_transactions WHERE status = 'Issued' AND due_date < ?`).get(todayStr) as { c: number }).c;

    const hostelRoomsTotal = (db.prepare(`SELECT COUNT(*) as c FROM hostel_rooms`).get() as { c: number }).c;
    const hostelResidentsCount = (db.prepare(`SELECT COUNT(*) as c FROM approved_student_roster WHERE is_hostel_resident = 1 AND COALESCE(is_fictional_sample, 0) = 0`).get() as { c: number }).c;
    const hostelOutingsActive = (db.prepare(`SELECT COUNT(*) as c FROM hostel_entry_exit WHERE status IN ('Pending', 'Out')`).get() as { c: number }).c;

    const pendingOperationalTasks = [
      { id: 'hall-bookings', label: 'Pending Hall Bookings', count: hallBookingsPending, targetModule: 'hall-booking', detail: 'Auditoriums & seminar halls awaiting approval' },
      { id: 'room-bookings', label: 'Pending Classroom & Lab Bookings', count: roomBookingsPending, targetModule: 'classroom-lab', detail: 'Campus block slot requests awaiting review' },
      { id: 'gate-passes', label: 'Pending Gate Pass Approvals', count: gatePassesPending, targetModule: 'gate-pass', detail: `${gatePassesDeparted} departed · ${gatePassesReturned} returned` },
      { id: 'complaints', label: 'Open Complaints & Maintenance/Feedback', count: complaintsOpen, targetModule: 'complaints-feedback', detail: `${complaintsResolved} resolved or closed` },
      { id: 'lost-found', label: 'Open Lost & Found Reports', count: lostFoundOpen, targetModule: 'lost-found', detail: `${lostFoundRecovered} claimed or recovered` },
      { id: 'hostel-outings', label: 'Active / Pending Hostel Outings', count: hostelOutingsActive, targetModule: 'hostel', detail: `${hostelResidentsCount} registered hostel residents` },
    ];

    const recentCampusActivity = db.prepare(`
      SELECT id, user_name, user_role, action, module, created_at
      FROM activity_logs ORDER BY id DESC LIMIT 6
    `).all() as Array<Record<string, unknown>>;

    const recentNotifications = db.prepare(`
      SELECT id, title, message, target_module, is_read, created_at
      FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5
    `).all(user.id) as Array<Record<string, unknown>>;

    const upcomingEvents = db.prepare(`
      SELECT id, title, department, academic_year, class_section, category, event_date, start_time, end_time, venue, faculty_name
      FROM timetable_records
      WHERE activity_type = 'Event' AND event_date >= ?
      ORDER BY event_date ASC, start_time ASC
      LIMIT 6
    `).all(todayStr) as Array<Record<string, unknown>>;

    res.json({
      metrics: {
        approvedStudents,
        activeStaff,
        pendingRequests,
        upcomingEventsCount: upcomingEvents.length,
        activeLatecomers,
        totalAttendanceSessions: totalSessions,
      },
      upcomingEvents: upcomingEvents.map((e) => ({
        id: String(e.id),
        title: String(e.title),
        department: String(e.department),
        academicYear: String(e.academic_year),
        classSection: String(e.class_section),
        category: String(e.category),
        eventDate: String(e.event_date),
        startTime: String(e.start_time),
        endTime: String(e.end_time),
        venue: String(e.venue),
        facultyName: String(e.faculty_name),
      })),
      studentAttendanceSummary: null,
      roleDashboard: {
        kind: 'campus-admin',
        campusOverview: {
          totalRoomsAndLabs,
          availableRoomsAndLabs,
          roomBookingsPending,
          roomBookingsApproved,
          totalHalls,
          hallBookingsPending,
          hallBookingsApproved,
          gatePassesTotal,
          gatePassesPending,
          gatePassesApproved,
          gatePassesDeparted,
          gatePassesReturned,
          eventsCount,
          generalInfoCount,
          complaintsTotal,
          complaintsOpen,
          complaintsResolved,
          lostFoundTotal,
          lostFoundOpen,
          lostFoundRecovered,
          libraryBooksTotal,
          libraryCopiesAvailable,
          libraryCurrentlyIssued,
          libraryOverdue,
          hostelRoomsTotal,
          hostelResidentsCount,
          hostelOutingsActive,
        },
        pendingOperationalTasks,
        recentEventsInfo: recentEventsInfo.map((ev) => ({
          id: String(ev.id),
          category: String(ev.category),
          announcementType: String(ev.announcement_type),
          title: String(ev.title),
          eventName: ev.event_name ? String(ev.event_name) : null,
          startDate: ev.start_date ? String(ev.start_date) : null,
          targetAudience: ev.target_audience ? String(ev.target_audience) : null,
          publisherName: String(ev.publisher_name),
          createdAt: String(ev.created_at),
        })),
        recentCampusActivity: recentCampusActivity.map((a) => ({
          id: Number(a.id),
          userName: String(a.user_name),
          userRole: String(a.user_role),
          action: String(a.action),
          module: String(a.module),
          createdAt: String(a.created_at),
        })),
        recentNotifications: recentNotifications.map((n) => ({
          id: String(n.id),
          title: String(n.title),
          message: String(n.message),
          targetModule: String(n.target_module),
          isRead: Boolean(n.is_read),
          createdAt: String(n.created_at),
        })),
      },
    });
    return;
  }

  if (user.baseRole === 'HOD') {
    const dept = user.department ?? '__NONE__';
    const deptRoster = db.prepare(`
      SELECT id, academic_year, class_section, roll_number
      FROM approved_student_roster WHERE department = ? AND COALESCE(is_fictional_sample, 0) = 0
    `).all(dept) as Array<Record<string, unknown>>;

    const deptUsers = db.prepare(`
      SELECT id, full_name, base_role, staff_classification, job_title
      FROM users WHERE department = ? AND is_active = 1 AND is_fictional_legacy = 0
    `).all(dept) as Array<Record<string, unknown>>;

    const deptStudentsCount = deptRoster.length;
    const deptRosterIncomplete = deptRoster.filter((r) => !r.roll_number || !r.academic_year || !r.class_section).length;
    const deptFacultyCount = deptUsers.filter((u) => u.base_role === 'Faculty/Staff' && u.staff_classification === 'Faculty Member').length;
    const deptRegularStaffCount = deptUsers.filter((u) => u.base_role !== 'Student' && !(u.base_role === 'Faculty/Staff' && u.staff_classification === 'Faculty Member')).length;

    const classMap = new Map<string, { academicYear: string; classSection: string; count: number }>();
    for (const r of deptRoster) {
      const yr = r.academic_year ? String(r.academic_year) : 'Not assigned';
      const cls = r.class_section ? String(r.class_section) : 'Not assigned';
      const k = `${yr}|${cls}`;
      const cur = classMap.get(k);
      if (cur) cur.count += 1;
      else classMap.set(k, { academicYear: yr, classSection: cls, count: 1 });
    }

    const deptAttendanceSessions = (db.prepare(`SELECT COUNT(*) as c FROM attendance_sessions WHERE department = ?`).get(dept) as { c: number }).c;
    const deptTheorySessions = (db.prepare(`SELECT COUNT(*) as c FROM attendance_sessions WHERE department = ? AND paper_type = 'Theory'`).get(dept) as { c: number }).c;
    const deptPracticalSessions = (db.prepare(`SELECT COUNT(*) as c FROM attendance_sessions WHERE department = ? AND paper_type = 'Practical'`).get(dept) as { c: number }).c;
    const deptAttendanceEntries = (db.prepare(`
      SELECT COUNT(*) as c FROM attendance_entries e
      JOIN attendance_sessions s ON s.id = e.session_id WHERE s.department = ?
    `).get(dept) as { c: number }).c;
    const deptPresentEntries = (db.prepare(`
      SELECT COUNT(*) as c FROM attendance_entries e
      JOIN attendance_sessions s ON s.id = e.session_id WHERE s.department = ? AND e.status IN ('Present', 'OD')
    `).get(dept) as { c: number }).c;
    const deptPendingCorrections = (db.prepare(`
      SELECT COUNT(*) as c FROM attendance_correction_requests c
      JOIN attendance_sessions s ON s.id = c.session_id WHERE s.department = ? AND c.status = 'Pending'
    `).get(dept) as { c: number }).c;

    const deptTimetableCount = (db.prepare(`SELECT COUNT(*) as c FROM timetable_records WHERE department = ?`).get(dept) as { c: number }).c;
    const deptTimetablePreview = db.prepare(`
      SELECT id, title, academic_year, class_section, category, activity_type, day_order, event_date, start_time, end_time, venue, faculty_name
      FROM timetable_records
      WHERE department = ? AND (event_date IS NULL OR event_date >= ?)
      ORDER BY CASE WHEN event_date IS NULL THEN 1 ELSE 0 END, event_date ASC, start_time ASC
      LIMIT 6
    `).all(dept, todayStr) as Array<Record<string, unknown>>;

    const deptActiveLatecomers = (db.prepare(`SELECT COUNT(*) as c FROM latecomer_records WHERE department = ? AND overall_status = 'Active'`).get(dept) as { c: number }).c;
    const deptPendingOd = (db.prepare(`
      SELECT COUNT(*) as c FROM od_recipients rec
      JOIN od_requests req ON req.id = rec.od_id
      WHERE rec.recipient_id = ? AND rec.decision = 'Pending'
    `).get(user.id) as { c: number }).c;
    const deptTotalOpenOd = (db.prepare(`SELECT COUNT(*) as c FROM od_requests WHERE department = ? AND overall_status = 'Pending'`).get(dept) as { c: number }).c;
    const deptPendingLeave = (db.prepare(`
      SELECT COUNT(*) as c FROM leave_recipients rec
      JOIN leave_requests req ON req.id = rec.leave_id
      WHERE rec.recipient_id = ? AND rec.decision = 'Pending'
    `).get(user.id) as { c: number }).c;
    const deptTotalOpenLeave = (db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE department = ? AND overall_status = 'Pending'`).get(dept) as { c: number }).c;
    const deptPendingGatePass = (db.prepare(`SELECT COUNT(*) as c FROM gate_passes WHERE department = ? AND status = 'Pending'`).get(dept) as { c: number }).c;

    const deptUpdatesCount = (db.prepare(`SELECT COUNT(*) as c FROM department_updates WHERE department = ?`).get(dept) as { c: number }).c;
    const deptAssignmentsCount = (db.prepare(`SELECT COUNT(*) as c FROM assignments WHERE department = ?`).get(dept) as { c: number }).c;
    const deptMaterialsCount = (db.prepare(`SELECT COUNT(*) as c FROM study_materials WHERE department = ?`).get(dept) as { c: number }).c;
    const recentDeptUpdates = db.prepare(`
      SELECT id, title, academic_year, target_classes, publisher_name, created_at
      FROM department_updates WHERE department = ? ORDER BY created_at DESC LIMIT 4
    `).all(dept) as Array<Record<string, unknown>>;

    const deptPendingItems = [
      { id: 'hod-od', label: 'Pending OD Requests', count: deptTotalOpenOd, targetModule: 'od', detail: `${deptPendingOd} assigned directly to you` },
      { id: 'hod-leave', label: 'Pending Leave Requests', count: deptTotalOpenLeave, targetModule: 'leave', detail: `${deptPendingLeave} assigned directly to you` },
      { id: 'hod-gp', label: 'Pending Department Gate Passes', count: deptPendingGatePass, targetModule: 'gate-pass', detail: `${dept} student exit requests` },
      { id: 'hod-corr', label: 'Pending Attendance Corrections', count: deptPendingCorrections, targetModule: 'attendance', detail: `${dept} attendance revision requests` },
      { id: 'hod-late', label: 'Active Department Latecomers', count: deptActiveLatecomers, targetModule: 'latecomer', detail: `Currently open in ${dept}` },
    ];

    const deptRecentAudit = db.prepare(`
      SELECT id, user_name, action, module, entity_type, created_at
      FROM audit_logs WHERE department = ? OR user_id = ? ORDER BY id DESC LIMIT 5
    `).all(dept, user.id) as Array<Record<string, unknown>>;

    const recentNotifications = db.prepare(`
      SELECT id, title, message, target_module, is_read, created_at
      FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5
    `).all(user.id) as Array<Record<string, unknown>>;

    const deptUpcomingEvents = db.prepare(`
      SELECT id, title, department, academic_year, class_section, category, event_date, start_time, end_time, venue, faculty_name
      FROM timetable_records
      WHERE activity_type = 'Event' AND department = ? AND event_date >= ?
      ORDER BY event_date ASC, start_time ASC
      LIMIT 6
    `).all(dept, todayStr) as Array<Record<string, unknown>>;

    res.json({
      metrics: {
        approvedStudents: deptStudentsCount,
        activeStaff: deptUsers.filter((u) => u.base_role !== 'Student').length,
        pendingRequests: deptPendingOd + deptPendingLeave + deptPendingGatePass,
        upcomingEventsCount: deptUpcomingEvents.length,
        activeLatecomers: deptActiveLatecomers,
        totalAttendanceSessions: deptAttendanceSessions,
      },
      upcomingEvents: deptUpcomingEvents.map((e) => ({
        id: String(e.id),
        title: String(e.title),
        department: String(e.department),
        academicYear: String(e.academic_year),
        classSection: String(e.class_section),
        category: String(e.category),
        eventDate: String(e.event_date),
        startTime: String(e.start_time),
        endTime: String(e.end_time),
        venue: String(e.venue),
        facultyName: String(e.faculty_name),
      })),
      studentAttendanceSummary: null,
      roleDashboard: {
        kind: 'hod',
        department: user.department ?? 'Not assigned',
        deptOverview: {
          deptStudentsCount,
          deptRosterIncomplete,
          deptFacultyCount,
          deptRegularStaffCount,
          deptAttendanceSessions,
          deptTheorySessions,
          deptPracticalSessions,
          deptAttendanceEntries,
          deptPresentEntries,
          deptPendingCorrections,
          deptTimetableCount,
          deptActiveLatecomers,
          deptPendingOd: deptTotalOpenOd,
          deptPendingLeave: deptTotalOpenLeave,
          deptPendingGatePass,
          deptUpdatesCount,
          deptAssignmentsCount,
          deptMaterialsCount,
        },
        deptClasses: Array.from(classMap.values()),
        deptPendingItems,
        deptTimetablePreview: deptTimetablePreview.map((t) => ({
          id: String(t.id),
          title: String(t.title),
          academicYear: String(t.academic_year),
          classSection: String(t.class_section),
          category: String(t.category),
          activityType: String(t.activity_type),
          dayOfWeek: t.day_order ? String(t.day_order) : null,
          eventDate: t.event_date ? String(t.event_date) : null,
          startTime: String(t.start_time),
          endTime: String(t.end_time),
          venue: String(t.venue),
          facultyName: String(t.faculty_name),
        })),
        recentDeptUpdates: recentDeptUpdates.map((u) => {
          let clsList: string[] = [];
          try {
            clsList = JSON.parse(String(u.target_classes || '[]'));
          } catch {
            clsList = [];
          }
          return {
            id: String(u.id),
            title: String(u.title),
            targetYear: u.academic_year ? String(u.academic_year) : 'All Years',
            targetClass: clsList.length > 0 ? clsList.join(', ') : 'All Classes',
            authorName: String(u.publisher_name),
            createdAt: String(u.created_at),
          };
        }),
        deptRecentAudit: deptRecentAudit.map((l) => ({
          id: Number(l.id),
          userName: String(l.user_name),
          action: String(l.action),
          module: l.module ? String(l.module) : String(l.entity_type),
          createdAt: String(l.created_at),
        })),
        recentNotifications: recentNotifications.map((n) => ({
          id: String(n.id),
          title: String(n.title),
          message: String(n.message),
          targetModule: String(n.target_module),
          isRead: Boolean(n.is_read),
          createdAt: String(n.created_at),
        })),
      },
    });
    return;
  }

  const upcomingEvents = db.prepare(`
    SELECT id, title, department, academic_year, class_section, category, event_date, start_time, end_time, venue, faculty_name
    FROM timetable_records
    WHERE activity_type = 'Event' AND event_date >= ?
    ORDER BY event_date ASC, start_time ASC
    LIMIT 6
  `).all(todayStr) as Array<Record<string, unknown>>;

  // Student personal attendance snapshot (from attendance_entries only — zero fabricated metrics)
  let studentAttendanceSummary = null;
  if (user.baseRole === 'Student') {
    const entries = db.prepare(`
      SELECT s.paper_type, e.status
      FROM attendance_entries e
      JOIN attendance_sessions s ON s.id = e.session_id
      WHERE e.user_id = ?
    `).all(user.id) as Array<{ paper_type: string; status: string }>;
    const tEntries = entries.filter((x) => x.paper_type === 'Theory');
    const pEntries = entries.filter((x) => x.paper_type === 'Practical');
    studentAttendanceSummary = {
      recordedSessions: entries.length,
      theoryTotal: tEntries.filter((x) => ['Present', 'OD', 'Absent'].includes(x.status)).length,
      theoryPresent: tEntries.filter((x) => x.status === 'Present' || x.status === 'OD').length,
      practicalTotal: pEntries.filter((x) => ['Present', 'OD', 'Absent'].includes(x.status)).length,
      practicalPresent: pEntries.filter((x) => x.status === 'Present' || x.status === 'OD').length,
    };
  }

  res.json({
    metrics: {
      approvedStudents,
      activeStaff,
      pendingRequests,
      upcomingEventsCount: upcomingEvents.length,
      activeLatecomers,
      totalAttendanceSessions: totalSessions,
    },
    upcomingEvents: upcomingEvents.map((e) => ({
      id: String(e.id),
      title: String(e.title),
      department: String(e.department),
      academicYear: String(e.academic_year),
      classSection: String(e.class_section),
      category: String(e.category),
      eventDate: String(e.event_date),
      startTime: String(e.start_time),
      endTime: String(e.end_time),
      venue: String(e.venue),
      facultyName: String(e.faculty_name),
    })),
    studentAttendanceSummary,
  });
});

// Safe File Upload & Authorized File Download
coreRouter.post('/uploads', requireAuth, uploadMiddleware.array('files', 5), (req: AuthedRequest, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const uploaded = files.map((f) => ({
    name: f.originalname,
    url: `/api/files/${f.filename}`,
    mimeType: f.mimetype,
    size: f.size,
  }));
  res.json({ files: uploaded });
});

coreRouter.get('/files/:filename', requireAuth, (req: AuthedRequest, res: Response) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!filename) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.sendFile(resolved);
});

// Notifications
coreRouter.get('/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  const rows = db.prepare(`
    SELECT id, user_id, title, message, target_module, target_record_id, is_read, created_at
    FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60
  `).all(req.authUser!.id) as Array<Record<string, unknown>>;
  res.json({
    notifications: rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      message: String(r.message),
      targetModule: String(r.target_module),
      targetRecordId: r.target_record_id ? String(r.target_record_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    })),
  });
});

coreRouter.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.authUser!.id);
  res.json({ ok: true });
});

coreRouter.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ ok: true });
});

// Approved Student Roster (Authorised Staff / Admin; HOD scoped strictly to their department)
coreRouter.get('/roster', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole === 'Student' && !hasPermission(user, 'attendance.take') && !hasPermission(user, 'latecomer.record')) {
    res.status(403).json({ error: 'Not authorised to view full student roster.' });
    return;
  }

  const qCat = typeof req.query.academicCategory === 'string' && req.query.academicCategory.trim() && req.query.academicCategory !== 'ALL'
    ? req.query.academicCategory.trim()
    : '';
  const qProg = typeof req.query.programme === 'string' && req.query.programme.trim() && req.query.programme !== 'ALL'
    ? req.query.programme.trim()
    : '';
  const qYear = typeof req.query.academicYear === 'string' && req.query.academicYear.trim() && req.query.academicYear !== 'ALL'
    ? req.query.academicYear.trim()
    : '';
  const qSem = typeof req.query.semester === 'string' && req.query.semester.trim() && req.query.semester !== 'ALL'
    ? req.query.semester.trim()
    : '';
  const qSec = typeof req.query.classSection === 'string' && req.query.classSection.trim() && req.query.classSection !== 'ALL'
    ? req.query.classSection.trim()
    : '';
  const qSearch = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const qOrigin = typeof req.query.origin === 'string' && req.query.origin.trim() ? req.query.origin.trim() : '';
  const pageRaw = Number(req.query.page ?? 0);
  const limitRaw = Number(req.query.limit ?? 0);

  const clauses: string[] = ['COALESCE(is_fictional_sample, 0) = 0'];
  const params: Array<string | number> = [];

  if (user.baseRole === 'HOD' && user.department) {
    const norm = normalizeProgrammeKey(user.department);
    const aliases = norm === 'B.C.A' ? ['B.C.A', 'BCA'] : [norm, user.department];
    clauses.push('(department IN (?, ?) OR programme IN (?, ?))');
    params.push(aliases[0], aliases[1], aliases[0], aliases[1]);
  }
  if (qCat) {
    clauses.push('academic_category = ?');
    params.push(qCat);
  }
  if (qProg) {
    const norm = normalizeProgrammeKey(qProg);
    const aliases = norm === 'B.C.A' ? ['B.C.A', 'BCA'] : [norm, qProg];
    clauses.push('(programme IN (?, ?) OR department IN (?, ?))');
    params.push(aliases[0], aliases[1], aliases[0], aliases[1]);
  }
  if (qYear) {
    clauses.push('academic_year = ?');
    params.push(qYear);
  }
  if (qSem) {
    clauses.push('semester = ?');
    params.push(qSem);
  }
  if (qSec) {
    const stored = qProg ? formatStoredClassSection(qProg, qSec) : qSec;
    clauses.push('(class_section = ? OR class_section = ?)');
    params.push(qSec, stored);
  }
  if (qOrigin === 'demo_expansion') {
    clauses.push('COALESCE(is_demo_expansion, 0) = 1');
  } else if (qOrigin === 'configured_demo') {
    clauses.push('COALESCE(is_demo_expansion, 0) = 0');
  }
  if (qSearch) {
    clauses.push('(LOWER(full_name) LIKE ? OR LOWER(COALESCE(roll_number, \'\')) LIKE ? OR LOWER(COALESCE(programme, department, \'\')) LIKE ?)');
    const pat = `%${qSearch}%`;
    params.push(pat, pat, pat);
  }

  const whereSql = `WHERE ${clauses.join(' AND ')}`;
  const totalCount = Number(
    (db.prepare(`SELECT COUNT(*) as c FROM approved_student_roster ${whereSql}`).get(...params) as { c: number })?.c ?? 0
  );

  // Use explicit limit when provided; otherwise cap at 500 to keep browser responsive while exposing totalCount
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 2000) : 500;
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const offset = (page - 1) * limit;

  const rows = db.prepare(`
    SELECT * FROM approved_student_roster
    ${whereSql}
    ORDER BY full_name ASC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as Array<Record<string, unknown>>;

  const linkedIds = Array.from(new Set(rows.map((r) => (r.linked_user_id ? String(r.linked_user_id) : '')).filter(Boolean)));
  const desigMap = new Map<string, ReturnType<typeof getUserDesignations>>();
  for (const lid of linkedIds) desigMap.set(lid, getUserDesignations(lid));

  const roster = rows.map((r) => {
    const fullName = String(r.full_name);
    const lid = r.linked_user_id ? String(r.linked_user_id) : null;
    return {
      id: String(r.id),
      fullName,
      displayName: formatDisplayNameInitial(fullName),
      linkedUserId: lid,
      rollNumber: r.roll_number ? String(r.roll_number) : null,
      department: r.department ? String(r.department) : null,
      programme: r.programme ? String(r.programme) : null,
      academicCategory: r.academic_category ? String(r.academic_category) : null,
      academicYear: r.academic_year ? String(r.academic_year) : null,
      semester: r.semester ? String(r.semester) : null,
      classSection: r.class_section ? String(r.class_section) : null,
      academicStatus: r.academic_status ? String(r.academic_status) : 'Active',
      isDemoExpansion: Boolean(r.is_demo_expansion),
      recordOrigin: r.record_origin ? String(r.record_origin) : 'configured_demo',
      isHostelResident: Boolean(r.is_hostel_resident),
      isFictionalSample: Boolean(r.is_fictional_sample),
      leaderboardEligible: Boolean(r.leaderboard_eligible),
      designations: lid ? (desigMap.get(lid) ?? []) : [],
      isDemo: Boolean(r.is_demo),
      updatedAt: String(r.updated_at),
    };
  });

  res.json({ roster, totalCount, page, limit });
});

coreRouter.patch('/roster/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'HOD', 'Campus Administrator'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Only authorised administrators or HOD can complete roster records.' });
    return;
  }
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM approved_student_roster WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing || Number(existing.is_fictional_sample) === 1) {
    res.status(404).json({ error: 'Roster entry not found.' });
    return;
  }
  if (user.baseRole === 'HOD' && existing.department !== user.department) {
    res.status(403).json({ error: 'HOD can only manage student roster records within their assigned department.' });
    return;
  }
  const { rollNumber, academicYear, classSection, department, programme, academicCategory, isHostelResident } = req.body ?? {};
  const cleanRoll = typeof rollNumber === 'string' && rollNumber.trim() ? rollNumber.trim() : null;
  const cleanYear = typeof academicYear === 'string' && academicYear.trim() ? academicYear.trim() : null;
  const cleanClassRaw = typeof classSection === 'string' && classSection.trim() ? classSection.trim() : null;
  const rawDeptOrProg =
    typeof programme === 'string' && programme.trim()
      ? programme.trim()
      : typeof department === 'string' && department.trim()
        ? department.trim()
        : String(existing.programme || existing.department || 'B.C.A');
  const resolved = resolveCategoryAndProgramme(
    rawDeptOrProg,
    typeof academicCategory === 'string' && academicCategory.trim()
      ? academicCategory.trim()
      : (existing.academic_category ? String(existing.academic_category) : null)
  );
  const cleanProg = resolved.programme || rawDeptOrProg;
  const cleanCat = resolved.academicCategory || (inferProgrammeCategory(cleanProg) ?? (existing.academic_category ? String(existing.academic_category) : null));
  const cleanDept = cleanProg;

  const configs = getProgrammeAcademicConfigs();
  const isMasterProg = Boolean(cleanCat && isValidAcademicCategory(cleanCat) && isProgrammeInCategory(cleanCat, cleanProg));
  if (isMasterProg || typeof academicCategory === 'string' || typeof programme === 'string') {
    const validationErr = validateAcademicSelection({
      academicCategory: cleanCat,
      programme: cleanProg,
      section: cleanClassRaw,
      requireSection: Boolean(cleanClassRaw),
      configs,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }
  }

  const cleanClass = cleanClassRaw ? formatStoredClassSection(cleanProg, cleanClassRaw) : null;
  const hostelVal = isHostelResident ? 1 : 0;
  const now = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE approved_student_roster
      SET roll_number = ?, academic_year = ?, class_section = ?, department = ?, programme = ?, academic_category = ?, is_hostel_resident = ?, updated_at = ?
      WHERE id = ?
    `).run(cleanRoll, cleanYear, cleanClass, cleanDept, cleanProg, cleanCat, hostelVal, now, id);
  } catch {
    res.status(400).json({ error: 'Roll number must be unique across approved roster entries.' });
    return;
  }

  logAudit(user.id, user.fullName, 'UPDATE_ROSTER_ENTRY', 'approved_student_roster', id, existing, {
    rollNumber: cleanRoll,
    academicYear: cleanYear,
    classSection: cleanClass,
    department: cleanDept,
    academicCategory: cleanCat,
    isHostelResident: Boolean(hostelVal),
  });
  res.json({ roster: getApprovedRosterWithDesignations() });
});

// Programme Sections & Subjects Configuration (Dependent Academic Master Config)
coreRouter.get('/academic-config', requireAuth, (_req: AuthedRequest, res: Response) => {
  const configs = getProgrammeAcademicConfigs();
  const unconfigured = listUnconfiguredProgrammes(configs);
  res.json({
    configs,
    unconfiguredCount: unconfigured.length,
    unconfiguredProgrammes: unconfigured,
  });
});

coreRouter.put('/academic-config', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can configure programme sections and subjects.' });
    return;
  }
  const { academicCategory, programme, sections, subjects } = req.body ?? {};
  const cleanCat = typeof academicCategory === 'string' ? academicCategory.trim() : '';
  const cleanProg = typeof programme === 'string' ? normalizeProgrammeKey(programme) : '';

  if (!isValidAcademicCategory(cleanCat) || !isProgrammeInCategory(cleanCat, cleanProg)) {
    res.status(400).json({ error: 'Select a valid Programme Category and matching Programme from the 63-programme master list.' });
    return;
  }

  const cleanSections = Array.isArray(sections)
    ? Array.from(new Set(sections.map((s) => String(s).trim()).filter(Boolean)))
    : [];
  const cleanSubjects = Array.isArray(subjects)
    ? Array.from(new Set(subjects.map((s) => String(s).trim()).filter(Boolean)))
    : [];

  const configKey = makeProgrammeConfigKey(cleanCat, cleanProg);
  const prev = getProgrammeAcademicConfigs()[configKey] ?? { sections: [], subjects: [] };
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO programme_academic_configs (config_key, academic_category, programme, sections, subjects, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(config_key) DO UPDATE SET
      sections = excluded.sections,
      subjects = excluded.subjects,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(configKey, cleanCat, cleanProg, JSON.stringify(cleanSections), JSON.stringify(cleanSubjects), actor.id, now);

  const updatedConfigs = getProgrammeAcademicConfigs();
  const unconfigured = listUnconfiguredProgrammes(updatedConfigs);
  logAudit(actor.id, actor.fullName, 'UPDATE_ACADEMIC_CONFIG', 'programme_academic_configs', configKey, prev, {
    academicCategory: cleanCat,
    programme: cleanProg,
    sections: cleanSections,
    subjects: cleanSubjects,
  });
  logActivity(actor.id, actor.fullName, actor.baseRole, `Configured sections & subjects for ${cleanProg}`, 'Academic Config', configKey);

  res.json({
    configs: updatedConfigs,
    unconfiguredCount: unconfigured.length,
    unconfiguredProgrammes: unconfigured,
  });
});

// Users & Recipients directory (filtered by safe fields; full user management for Super Admin / Campus Admin / HOD)
coreRouter.get('/recipients', requireAuth, (_req: AuthedRequest, res: Response) => {
  const rows = db.prepare(`
    SELECT id, login_id, full_name, base_role, staff_classification, job_title, official_designation, is_phd_verified, department, assigned_classes, assigned_subjects
    FROM users WHERE is_active = 1 AND base_role != 'Student'
    ORDER BY full_name ASC
  `).all() as Array<Record<string, unknown>>;

  res.json({
    recipients: rows.map((r) => {
      const fullName = String(r.full_name);
      return {
        id: String(r.id),
        loginId: String(r.login_id),
        fullName,
        displayName: formatDisplayNameInitial(fullName, Boolean(r.is_phd_verified)),
        baseRole: String(r.base_role),
        staffClassification: r.staff_classification ? String(r.staff_classification) : null,
        jobTitle: r.job_title ? String(r.job_title) : null,
        officialDesignation: r.official_designation ? String(r.official_designation) : (r.job_title ? String(r.job_title) : null),
        department: r.department ? String(r.department) : null,
        assignedClasses: JSON.parse(String(r.assigned_classes || '[]')),
        assignedSubjects: JSON.parse(String(r.assigned_subjects || '[]')),
      };
    }),
  });
});

// Self-service Profile update (strictly basic contact fields ONLY — protected fields rejected with 403)
coreRouter.patch('/profile/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const protectedKeys = [
    'id', 'loginId', 'fullName', 'displayName', 'baseRole', 'role', 'staffClassification',
    'jobTitle', 'officialDesignation', 'institutionalId', 'rollNumber', 'department', 'programme',
    'academicCategory', 'academicYear', 'semester', 'classSection', 'qualification', 'isPhdVerified',
    'isHostelResident', 'isActive', 'permissions', 'assignedClasses', 'assignedSubjects', 'designations',
    'password', 'passwordHash', 'email', 'studentQrToken', 'studentQrIssuedAt',
  ];
  const attemptedProtected = protectedKeys.filter((k) => k in body);
  if (attemptedProtected.length > 0) {
    res.status(403).json({
      error: `Protected institutional, role, academic, and security fields cannot be edited (${attemptedProtected.join(', ')}).`,
    });
    return;
  }

  const nextPhone = 'phone' in body ? (typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim().slice(0, 32) : null) : user.phone;
  const nextAddress = 'address' in body ? (typeof body.address === 'string' && body.address.trim() ? body.address.trim().slice(0, 300) : null) : user.address;
  const nextEmergency = 'emergencyContact' in body ? (typeof body.emergencyContact === 'string' && body.emergencyContact.trim() ? body.emergencyContact.trim().slice(0, 120) : null) : user.emergencyContact;
  const nextPhoto = 'profilePhoto' in body ? (typeof body.profilePhoto === 'string' && body.profilePhoto.trim() ? body.profilePhoto.trim().slice(0, 500) : null) : user.profilePhoto;

  db.prepare(`
    UPDATE users
    SET phone = ?, address = ?, emergency_contact = ?, profile_photo = ?
    WHERE id = ?
  `).run(nextPhone, nextAddress, nextEmergency, nextPhoto, user.id);

  logAudit(user.id, user.fullName, 'UPDATE_OWN_PROFILE', 'users', user.id, {
    phone: user.phone,
    address: user.address,
    emergencyContact: user.emergencyContact,
    profilePhoto: user.profilePhoto,
  }, {
    phone: nextPhone,
    address: nextAddress,
    emergencyContact: nextEmergency,
    profilePhoto: nextPhoto,
  }, user.baseRole, 'Profile', user.department);
  logActivity(user.id, user.fullName, user.baseRole, 'Updated Profile Contact Details', 'Profile', user.id, null, user.department);

  res.json({ user: buildAuthUser(user.id, { includeStudentQr: true }) });
});

// Department-Wise Institutional Overview for Super Admin & Campus Administrator
coreRouter.get('/admin/department-overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(actor.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin or Campus Administrator can view institution-wide department overview.' });
    return;
  }

  const requestedDept = typeof req.query.department === 'string' && req.query.department.trim()
    ? req.query.department.trim()
    : 'ALL';

  const allProgrammes = Object.values(PROGRAMMES_BY_CATEGORY).flat();
  const dbUserDepts = db.prepare(`SELECT DISTINCT department FROM users WHERE department IS NOT NULL AND is_fictional_legacy = 0`).all() as Array<{ department: string }>;
  const dbRosterDepts = db.prepare(`SELECT DISTINCT department FROM approved_student_roster WHERE department IS NOT NULL AND COALESCE(is_fictional_sample, 0) = 0`).all() as Array<{ department: string }>;

  const deptSet = new Set<string>([...DEPARTMENTS, ...allProgrammes]);
  for (const d of dbUserDepts) deptSet.add(d.department);
  for (const d of dbRosterDepts) deptSet.add(d.department);
  const departments = Array.from(deptSet).sort();

  const allUsers = db.prepare(`
    SELECT id, login_id, full_name, base_role, staff_classification, official_designation, job_title, department, programme, is_phd_verified, is_active
    FROM users WHERE is_fictional_legacy = 0
  `).all() as Array<Record<string, unknown>>;

  const allRoster = db.prepare(`
    SELECT id, full_name, roll_number, department, programme, academic_category, academic_year, semester, class_section, is_hostel_resident
    FROM approved_student_roster WHERE COALESCE(is_fictional_sample, 0) = 0
  `).all() as Array<Record<string, unknown>>;

  const filterDept = requestedDept === 'ALL' ? null : requestedDept;
  const scopedUsers = filterDept
    ? allUsers.filter((u) => programmeMatches(String(u.department ?? ''), filterDept) || programmeMatches(String(u.programme ?? ''), filterDept))
    : allUsers;
  const scopedRoster = filterDept
    ? allRoster.filter((r) => programmeMatches(String(r.department ?? ''), filterDept) || programmeMatches(String(r.programme ?? ''), filterDept))
    : allRoster;

  const deptMatchValues = (deptName: string): [string, string] =>
    normalizeProgrammeKey(deptName) === 'B.C.A' ? ['B.C.A', 'BCA'] : [deptName, deptName];

  const countScoped = (table: string, extraWhere = '') => {
    if (!filterDept) {
      const cond = extraWhere ? `WHERE ${extraWhere}` : '';
      const row = db.prepare(`SELECT COUNT(*) as c FROM ${table} ${cond}`).get() as { c: number };
      return Number(row?.c ?? 0);
    }
    const [v1, v2] = deptMatchValues(filterDept);
    const cond = `WHERE (department IN (?, ?) ${extraWhere ? `AND ${extraWhere}` : ''})`;
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${table} ${cond}`).get(v1, v2) as { c: number };
    return Number(row?.c ?? 0);
  };

  const activeUsers = scopedUsers.filter((u) => Number(u.is_active) === 1);
  const staffMembers = activeUsers.filter((u) => u.base_role !== 'Student');
  const hodCount = staffMembers.filter((u) => u.base_role === 'HOD').length;
  const facultyCount = staffMembers.filter((u) => u.base_role === 'Faculty/Staff' && u.staff_classification === 'Faculty Member').length;
  const otherStaffCount = staffMembers.length - hodCount - facultyCount;

  const sectionMap = new Map<string, { academicYear: string; semester: string; classSection: string; studentCount: number }>();
  for (const r of scopedRoster) {
    const yr = r.academic_year ? String(r.academic_year) : 'Unassigned';
    const sem = r.semester ? String(r.semester) : 'Unassigned';
    const sec = r.class_section ? String(r.class_section) : 'Unassigned';
    const key = `${yr}|${sem}|${sec}`;
    const curr = sectionMap.get(key);
    if (curr) curr.studentCount += 1;
    else sectionMap.set(key, { academicYear: yr, semester: sem, classSection: sec, studentCount: 1 });
  }

  const departmentSummaries = departments.map((deptName) => {
    const [d1, d2] = deptMatchValues(deptName);
    const uCount = allUsers.filter(
      (u) =>
        Number(u.is_active) === 1 &&
        u.base_role !== 'Student' &&
        (programmeMatches(String(u.department ?? ''), deptName) || programmeMatches(String(u.programme ?? ''), deptName))
    ).length;
    const sCount = allRoster.filter(
      (r) => programmeMatches(String(r.department ?? ''), deptName) || programmeMatches(String(r.programme ?? ''), deptName)
    ).length;
    const sessCount = (db.prepare(`SELECT COUNT(*) as c FROM attendance_sessions WHERE department IN (?, ?) OR programme IN (?, ?)`).get(d1, d2, d1, d2) as { c: number }).c;
    const ttCount = (db.prepare(`SELECT COUNT(*) as c FROM timetable_records WHERE department IN (?, ?)`).get(d1, d2) as { c: number }).c;
    return {
      department: deptName,
      activeStaffCount: uCount,
      approvedStudentsCount: sCount,
      attendanceSessionsCount: sessCount,
      timetableRecordsCount: ttCount,
    };
  });

  res.json({
    selectedDepartment: requestedDept,
    departments,
    departmentSummaries,
    overview: {
      activeStaffCount: staffMembers.length,
      hodCount,
      facultyCount,
      otherStaffCount,
      approvedStudentsCount: scopedRoster.length,
      hostelResidentsCount: scopedRoster.filter((r) => Number(r.is_hostel_resident) === 1).length,
      attendanceSessionsCount: countScoped('attendance_sessions'),
      timetableRecordsCount: countScoped('timetable_records'),
      pendingOdCount: countScoped('od_requests', `overall_status = 'Pending'`),
      pendingLeaveCount: countScoped('leave_requests', `overall_status = 'Pending'`),
      activeLatecomersCount: countScoped('latecomer_records', `overall_status = 'Active'`),
      pendingGatePassesCount: countScoped('gate_passes', `status = 'Pending'`),
      departmentUpdatesCount: countScoped('department_updates'),
      assignmentsCount: countScoped('assignments'),
      studyMaterialsCount: countScoped('study_materials'),
    },
    staffList: staffMembers.map((u) => ({
      id: String(u.id),
      loginId: String(u.login_id),
      displayName: formatDisplayNameInitial(String(u.full_name), Boolean(u.is_phd_verified)),
      baseRole: String(u.base_role),
      officialDesignation: u.official_designation ? String(u.official_designation) : (u.job_title ? String(u.job_title) : String(u.base_role)),
      department: u.department ? String(u.department) : 'Campus-Wide',
    })),
    sections: Array.from(sectionMap.values()),
  });
});

coreRouter.get('/users', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) {
    res.status(403).json({ error: 'Not authorised to view user accounts directory.' });
    return;
  }
  const rows =
    user.baseRole === 'HOD'
      ? (db.prepare('SELECT id FROM users WHERE department = ? OR id = ? ORDER BY is_fictional_legacy ASC, base_role ASC, id ASC')
          .all(user.department ?? '__NONE__', user.id) as Array<{ id: string }>)
      : (db.prepare('SELECT id FROM users ORDER BY is_fictional_legacy ASC, base_role ASC, id ASC').all() as Array<{ id: string }>);
  const users = rows.map((r) => buildAuthUser(r.id)).filter(Boolean);
  res.json({ users });
});

coreRouter.post('/users', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (user.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can create new user accounts.' });
    return;
  }
  const {
    loginId,
    password,
    fullName,
    baseRole,
    staffClassification,
    jobTitle,
    institutionalId,
    department,
    programme,
    academicCategory,
    academicYear,
    classSection,
    permissions,
    assignedClasses,
    assignedSubjects,
  } = req.body ?? {};

  if (!loginId || !password || !fullName || !baseRole) {
    res.status(400).json({ error: 'Login ID, password, full name, and base role are required.' });
    return;
  }
  if (!(BASE_ROLES as readonly string[]).includes(baseRole)) {
    res.status(400).json({ error: 'Invalid base role.' });
    return;
  }
  if (baseRole === 'Faculty/Staff' && !['Faculty Member', 'Regular Staff'].includes(staffClassification)) {
    res.status(400).json({ error: 'Faculty/Staff accounts require a valid classification (Faculty Member or Regular Staff).' });
    return;
  }

  const cleanId = String(loginId).trim();
  const exists = db.prepare('SELECT id FROM users WHERE UPPER(login_id) = UPPER(?)').get(cleanId);
  if (exists) {
    res.status(409).json({ error: 'Login ID already exists.' });
    return;
  }

  const rawDept = department ? String(department).trim() : null;
  const resolved = rawDept
    ? resolveCategoryAndProgramme(programme ? String(programme).trim() : rawDept, academicCategory ? String(academicCategory).trim() : null)
    : { academicCategory: '', programme: '' };
  const cleanDept = resolved.programme || rawDept;
  const cleanProg = cleanDept && cleanDept !== 'Administration' ? cleanDept : null;
  const cleanCat = cleanProg ? (resolved.academicCategory || inferProgrammeCategory(cleanProg) || null) : null;
  const reqClasses = Array.isArray(assignedClasses) ? assignedClasses.map(String).filter(Boolean) : [];
  const reqSubjects = Array.isArray(assignedSubjects) ? assignedSubjects.map((s) => String(s).trim()).filter(Boolean) : [];
  const cleanSection = classSection ? String(classSection).trim() : null;

  if (cleanProg) {
    const configs = getProgrammeAcademicConfigs();
    const validationErr = validateAcademicSelection({
      academicCategory: cleanCat,
      programme: cleanProg,
      sections: cleanSection ? [...reqClasses, cleanSection] : reqClasses,
      subjects: reqSubjects,
      configs,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }
  }

  const formattedClasses = cleanProg
    ? reqClasses.map((c) => formatStoredClassSection(cleanProg, c))
    : reqClasses;
  const formattedSection = cleanSection && cleanProg ? formatStoredClassSection(cleanProg, cleanSection) : cleanSection;

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (
      id, login_id, password_hash, full_name, base_role, staff_classification, job_title,
      institutional_id, department, programme, academic_category, academic_year, class_section, is_hostel_resident,
      is_fictional_legacy, is_demo, is_active, assigned_classes, assigned_subjects, permissions, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 1, ?, ?, ?, ?)
  `).run(
    cleanId,
    cleanId,
    hashPassword(String(password)),
    String(fullName).trim(),
    baseRole,
    baseRole === 'Faculty/Staff' ? staffClassification : null,
    jobTitle ? String(jobTitle).trim() : null,
    institutionalId ? String(institutionalId).trim() : null,
    cleanDept,
    cleanProg,
    cleanCat,
    academicYear ? String(academicYear).trim() : null,
    formattedSection,
    JSON.stringify(formattedClasses),
    JSON.stringify(reqSubjects),
    JSON.stringify(Array.isArray(permissions) ? permissions : []),
    now
  );

  if (baseRole === 'Student') {
    ensureStudentIdQrToken(cleanId);
  }

  const created = buildAuthUser(cleanId);
  logAudit(user.id, user.fullName, 'CREATE_USER', 'users', cleanId, null, { fullName, baseRole, department: cleanDept });
  res.status(201).json({ user: created });
});

coreRouter.patch('/users/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can modify user accounts, roles, or permissions.' });
    return;
  }
  const targetId = String(req.params.id);
  const prev = buildAuthUser(targetId);
  if (!prev) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const {
    fullName,
    baseRole,
    staffClassification,
    jobTitle,
    officialDesignation,
    department,
    programme,
    academicCategory,
    academicYear,
    classSection,
    institutionalId,
    isActive,
    permissions,
    assignedClasses,
    assignedSubjects,
  } = req.body ?? {};

  const nextRole: BaseRole = baseRole && (BASE_ROLES as readonly string[]).includes(baseRole) ? baseRole : prev.baseRole;
  const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : prev.isActive ? 1 : 0;
  const nextPerms = Array.isArray(permissions) ? permissions.map(String) : prev.permissions;
  const rawNextClasses = Array.isArray(assignedClasses) ? assignedClasses.map(String).filter(Boolean) : prev.assignedClasses;
  const nextSubjects = Array.isArray(assignedSubjects) ? assignedSubjects.map((s) => String(s).trim()).filter(Boolean) : prev.assignedSubjects;
  const nextName = typeof fullName === 'string' && fullName.trim() ? fullName.trim() : prev.fullName;
  const rawDeptInput = department !== undefined ? (department || null) : prev.department;
  const rawProgInput = programme !== undefined ? (programme || null) : (rawDeptInput && rawDeptInput !== 'Administration' ? rawDeptInput : prev.programme);
  const resolved = rawProgInput
    ? resolveCategoryAndProgramme(
        rawProgInput,
        academicCategory !== undefined ? (academicCategory || null) : prev.academicCategory
      )
    : { academicCategory: '', programme: '' };
  const nextDept = rawDeptInput === 'Administration' ? 'Administration' : (resolved.programme || rawDeptInput);
  const nextProg = nextDept === 'Administration' ? null : (resolved.programme || rawProgInput);
  const nextCat =
    nextDept === 'Administration'
      ? null
      : academicCategory !== undefined
        ? (academicCategory || null)
        : (resolved.academicCategory || (nextProg ? inferProgrammeCategory(nextProg) : null) || prev.academicCategory);

  const configs = getProgrammeAcademicConfigs();
  const isMasterProg = Boolean(nextCat && nextProg && isValidAcademicCategory(nextCat) && isProgrammeInCategory(nextCat, nextProg));
  const academicFieldsSubmitted =
    department !== undefined ||
    programme !== undefined ||
    academicCategory !== undefined ||
    assignedClasses !== undefined ||
    assignedSubjects !== undefined ||
    classSection !== undefined;

  if (academicFieldsSubmitted && nextDept && nextDept !== 'Administration' && (isMasterProg || academicCategory !== undefined || programme !== undefined)) {
    const validationErr = validateAcademicSelection({
      academicCategory: nextCat,
      programme: nextProg,
      sections: classSection ? [...rawNextClasses, String(classSection)] : rawNextClasses,
      subjects: nextSubjects,
      configs,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }
  }

  const nextClasses = nextProg && isMasterProg
    ? rawNextClasses.map((c) => formatStoredClassSection(nextProg, c))
    : rawNextClasses;
  const nextSectionRaw = classSection !== undefined ? (classSection || null) : prev.classSection;
  const nextSection = nextSectionRaw && nextProg && isMasterProg ? formatStoredClassSection(nextProg, nextSectionRaw) : nextSectionRaw;

  db.prepare(`
    UPDATE users
    SET full_name = ?, base_role = ?, staff_classification = ?, job_title = ?, official_designation = ?,
        department = ?, programme = ?, academic_category = ?, academic_year = ?, class_section = ?, institutional_id = ?,
        is_active = ?, permissions = ?, assigned_classes = ?, assigned_subjects = ?
    WHERE id = ?
  `).run(
    nextName,
    nextRole,
    nextRole === 'Faculty/Staff' ? (staffClassification ?? prev.staffClassification ?? 'Faculty Member') : null,
    jobTitle !== undefined ? (jobTitle || null) : prev.jobTitle,
    officialDesignation !== undefined ? (officialDesignation || null) : prev.officialDesignation,
    nextDept,
    nextProg,
    nextCat,
    academicYear !== undefined ? (academicYear || null) : prev.academicYear,
    nextSection,
    institutionalId !== undefined ? (institutionalId || null) : prev.institutionalId,
    nextActive,
    JSON.stringify(nextPerms),
    JSON.stringify(nextClasses),
    JSON.stringify(nextSubjects),
    targetId
  );

  const updated = buildAuthUser(targetId);
  logAudit(actor.id, actor.fullName, 'UPDATE_USER_ACCOUNT', 'users', targetId, {
    baseRole: prev.baseRole,
    department: prev.department,
    isActive: prev.isActive,
    permissions: prev.permissions,
    assignedClasses: prev.assignedClasses,
    assignedSubjects: prev.assignedSubjects,
  }, {
    baseRole: updated?.baseRole,
    department: updated?.department,
    isActive: updated?.isActive,
    permissions: updated?.permissions,
    assignedClasses: updated?.assignedClasses,
    assignedSubjects: updated?.assignedSubjects,
  }, actor.baseRole, 'Roster & Users', updated?.department ?? actor.department);
  logActivity(actor.id, actor.fullName, actor.baseRole, `Updated user account ${updated?.fullName ?? targetId}`, 'Roster & Users', targetId, {
    baseRole: updated?.baseRole,
    isActive: updated?.isActive,
  }, updated?.department ?? actor.department);
  res.json({ user: updated });
});

// Designations management (including revocable, time-limited Event Coordinator)
coreRouter.post('/designations', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!['Super Admin', 'HOD'].includes(actor.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin or HOD can assign designations.' });
    return;
  }
  const { userId, designation, eventName, expiresAt } = req.body ?? {};
  if (!userId || !designation || !(ADDITIONAL_DESIGNATIONS as readonly string[]).includes(designation)) {
    res.status(400).json({ error: 'Valid userId and designation are required.' });
    return;
  }

  const target = buildAuthUser(String(userId));
  if (!target) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }

  if (STUDENT_ONLY_DESIGNATIONS.includes(designation as AdditionalDesignation) && target.baseRole !== 'Student') {
    res.status(400).json({ error: `${designation} is a student-only designation.` });
    return;
  }

  if (designation === 'Event Coordinator' && (!eventName || !expiresAt)) {
    res.status(400).json({ error: 'Event Coordinator requires both an event name and an expiration date/time.' });
    return;
  }

  const nowMs = Date.now();
  const activeDesignations = target.designations.filter(
    (d) => d.isActive && (!d.expiresAt || new Date(d.expiresAt).getTime() >= nowMs)
  );

  // Enforce strict mutual exclusivity between Union and Fine Arts Group
  if ((MUTUALLY_EXCLUSIVE_DESIGNATIONS as readonly string[]).includes(designation)) {
    const conflictDesig = activeDesignations.find(
      (d) => (MUTUALLY_EXCLUSIVE_DESIGNATIONS as readonly string[]).includes(d.designation) && d.designation !== designation
    );
    if (conflictDesig) {
      res.status(400).json({
        error: `Union and Fine Arts Group are mutually exclusive designations. This account already holds an active ${conflictDesig.designation} designation.`,
      });
      return;
    }
  }

  const alreadyExists = activeDesignations.some(
    (d) =>
      d.designation === designation &&
      (designation !== 'Event Coordinator' || (d.eventName ?? '').trim().toLowerCase() === String(eventName || '').trim().toLowerCase())
  );
  if (alreadyExists) {
    res.status(409).json({ error: `User already holds an active ${designation} designation.` });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO designations (user_id, designation, event_name, expires_at, is_active, assigned_by, created_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `).run(
    target.id,
    designation,
    eventName ? String(eventName).trim() : null,
    expiresAt ? String(expiresAt) : null,
    actor.id,
    now
  );

  logAudit(actor.id, actor.fullName, 'ASSIGN_DESIGNATION', 'designations', target.id, null, {
    designation,
    eventName,
    expiresAt,
  });
  createNotification(
    target.id,
    'Designation Assigned',
    `You were assigned the ${designation}${eventName ? ` (${eventName})` : ''} designation.`,
    'profile',
    target.id
  );
  res.status(201).json({ user: buildAuthUser(target.id) });
});

coreRouter.patch('/designations/:id/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!['Super Admin', 'HOD'].includes(actor.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin or HOD can revoke designations.' });
    return;
  }
  const desigId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM designations WHERE id = ?').get(desigId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Designation record not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE designations SET is_active = 0, revoked_at = ?, revoked_by = ? WHERE id = ?')
    .run(now, actor.id, desigId);

  logAudit(actor.id, actor.fullName, 'REVOKE_DESIGNATION', 'designations', String(existing.user_id), existing, {
    revokedAt: now,
    revokedBy: actor.id,
  });
  res.json({ user: buildAuthUser(String(existing.user_id)) });
});

// Audit & Activity Logs (Super Admin, Campus Admin, HOD, Faculty/Staff — scoped strictly per Part 12C)
coreRouter.get('/audit-logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!canAccessModule(actor, 'audit')) {
    res.status(403).json({ error: 'Not authorised to view Audit Logs.' });
    return;
  }

  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params: string[] = [];

  if (actor.baseRole === 'Super Admin' || actor.baseRole === 'Campus Administrator') {
    // Global / campus-wide scope
  } else if (actor.baseRole === 'HOD') {
    sql += ' AND (department = ? OR user_id = ?)';
    params.push(actor.department ?? '__NONE__', actor.id);
  } else {
    // Faculty/Staff: own actions + assigned department academic/campus records
    sql += ` AND (user_id = ? OR (department = ? AND entity_type IN ('attendance_sessions', 'attendance_entries', 'attendance_correction_requests', 'timetable_records', 'department_updates', 'assignments', 'study_materials', 'od_requests', 'leave_requests', 'gate_passes', 'campus_events_info')))`;
    params.push(actor.id, actor.department ?? '__NONE__');
  }

  sql += ' ORDER BY id DESC LIMIT 150';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({
    logs: rows.map((r) => ({
      id: Number(r.id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userRole: r.user_role ? String(r.user_role) : 'User',
      module: r.module ? String(r.module) : String(r.entity_type),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      previousValue: r.previous_value ? String(r.previous_value) : null,
      newValue: r.new_value ? String(r.new_value) : null,
      createdAt: String(r.created_at),
    })),
  });
});

coreRouter.get('/activity-logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!canAccessModule(actor, 'audit')) {
    res.status(403).json({ error: 'Not authorised to view Activity Logs.' });
    return;
  }

  let sql = 'SELECT * FROM activity_logs WHERE 1=1';
  const params: string[] = [];

  if (actor.baseRole === 'Super Admin' || actor.baseRole === 'Campus Administrator') {
    // Global / campus-wide scope
  } else if (actor.baseRole === 'HOD') {
    sql += ' AND (department = ? OR user_id = ?)';
    params.push(actor.department ?? '__NONE__', actor.id);
  } else {
    sql += ` AND (user_id = ? OR (department = ? AND module IN ('Attendance', 'Timetable', 'Department Updates', 'OD Management', 'Leave Management', 'Gate Pass', 'Events & Info')))`;
    params.push(actor.id, actor.department ?? '__NONE__');
  }

  sql += ' ORDER BY id DESC LIMIT 150';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({
    activities: rows.map((r) => ({
      id: Number(r.id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userRole: String(r.user_role),
      action: String(r.action),
      module: String(r.module),
      recordId: r.record_id ? String(r.record_id) : null,
      details: r.details ? String(r.details) : null,
      createdAt: String(r.created_at),
    })),
  });
});

coreRouter.get('/settings', requireAuth, (_req: AuthedRequest, res: Response) => {
  const rows = db.prepare('SELECT key, value, updated_at FROM app_settings').all() as Array<{
    key: string;
    value: string;
    updated_at: string;
  }>;
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json({ settings });
});

coreRouter.put('/settings', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.baseRole !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can configure application-wide settings.' });
    return;
  }
  const { settings } = req.body ?? {};
  if (!settings || typeof settings !== 'object') {
    res.status(400).json({ error: 'Invalid settings payload.' });
    return;
  }
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  for (const [k, v] of Object.entries(settings)) {
    upsert.run(String(k), String(v), now);
  }
  logAudit(actor.id, actor.fullName, 'UPDATE_SETTINGS', 'app_settings', 'global', null, settings, actor.baseRole, 'Settings', actor.department);
  logActivity(actor.id, actor.fullName, actor.baseRole, 'Updated System Configuration', 'Settings', 'global', settings, actor.department);
  res.json({ ok: true });
});

coreRouter.put('/settings/geofence', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!['Super Admin', 'Campus Administrator'].includes(actor.baseRole)) {
    res.status(403).json({ error: 'Only Super Admin or Campus Administrator can configure campus geo-fencing boundaries.' });
    return;
  }
  const { enabled, latitude, longitude, radiusMeters, label, strictMode } = req.body ?? {};
  const isEnabled = Boolean(enabled);
  const latStr = latitude !== undefined && latitude !== null && String(latitude).trim() !== '' ? String(latitude).trim() : '';
  const lngStr = longitude !== undefined && longitude !== null && String(longitude).trim() !== '' ? String(longitude).trim() : '';
  const radStr = radiusMeters !== undefined && radiusMeters !== null && String(radiusMeters).trim() !== '' ? String(radiusMeters).trim() : '';

  if (isEnabled && (!latStr || !lngStr || !radStr)) {
    res.status(400).json({ error: 'Campus latitude, longitude, and radius in metres are all required when geo-fencing is enabled.' });
    return;
  }

  if (latStr || lngStr || radStr) {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    const rad = Number(radStr);
    if (!latStr || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      res.status(400).json({ error: 'Latitude must be a valid coordinate between -90 and 90.' });
      return;
    }
    if (!lngStr || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Longitude must be a valid coordinate between -180 and 180.' });
      return;
    }
    if (!radStr || !Number.isFinite(rad) || rad < 20 || rad > 10000) {
      res.status(400).json({ error: 'Campus radius must be between 20 and 10,000 metres.' });
      return;
    }
  }

  const cleanLabel = typeof label === 'string' && label.trim() ? label.trim() : 'Campus Geo-Fence Boundary';
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  upsert.run('geofence_enabled', isEnabled ? '1' : '0', now);
  upsert.run('geofence_lat', latStr, now);
  upsert.run('geofence_lng', lngStr, now);
  upsert.run('geofence_radius_m', radStr, now);
  upsert.run('geofence_label', cleanLabel, now);
  upsert.run('geofence_strict', strictMode ? '1' : '0', now);

  logAudit(
    actor.id,
    actor.fullName,
    'UPDATE_GEOFENCE_SETTINGS',
    'app_settings',
    'geofence',
    null,
    { enabled: isEnabled, latitude: latStr, longitude: lngStr, radiusMeters: radStr, strictMode: Boolean(strictMode) },
    actor.baseRole,
    'Settings',
    actor.department
  );
  logActivity(actor.id, actor.fullName, actor.baseRole, 'Updated Campus Geo-Fencing Boundary', 'Settings', 'geofence', null, actor.department);
  const configured = Boolean(latStr && lngStr && radStr);
  res.json({
    ok: true,
    geofence: {
      configured,
      enabled: isEnabled && configured,
      latitude: configured ? Number(latStr) : null,
      longitude: configured ? Number(lngStr) : null,
      radiusMeters: configured ? Number(radStr) : null,
      label: cleanLabel,
      strictMode: Boolean(strictMode),
    },
  });
});

// DeptSync AI Assistant (Specialised In-App Guide ONLY — respects role permissions)
const MODULE_GUIDE: Array<{ id: string; label: string; section: string; help: string }> = [
  { id: 'attendance', label: 'Attendance', section: 'Academics', help: 'View Theory/Practical attendance, eligibility thresholds (75% eligible, 65-74% ₹250 condonation), or submit/review correction requests.' },
  { id: 'timetable', label: 'Timetable', section: 'Academics', help: 'Check class schedules, laboratory sessions, CAT exams, and substitution notices.' },
  { id: 'latecomer', label: 'Latecomer Management', section: 'Academics', help: 'View latecomer records, ID confiscation/return tracking, and completion status.' },
  { id: 'od', label: 'OD Management', section: 'Academics', help: 'Open Academics > OD Management, submit event details and dates, and choose authorised recipients (approval by any one selected recipient approves the OD).' },
  { id: 'leave', label: 'Leave Management', section: 'Academics', help: 'Open Academics > Leave Management, pick leave category and date range, and submit to authorised recipients.' },
  { id: 'department-updates', label: 'Department Updates', section: 'Academics', help: 'Read department notices, download study materials, and submit or review assignments.' },
  { id: 'classroom-lab', label: 'Classroom & Lab Management', section: 'Campus', help: 'Check availability across the 8 campus blocks and create/review room or lab bookings.' },
  { id: 'hall-booking', label: 'Hall Booking', section: 'Campus', help: 'Check availability and book Main Auditorium or block seminar/conference halls.' },
  { id: 'gate-pass', label: 'Gate Pass', section: 'Campus', help: 'Students submit Gate Pass requests with Date of Leaving, Requested Leaving Time, and Student Signature; Security Personnel verify approved passes and record departure and return times.' },
  { id: 'events-info', label: 'Events & Info', section: 'Campus', help: 'View campus-wide Events and General Information notices (published by authorised staff, Union/Fine Arts Group, or event-scoped Event Coordinators).' },
  { id: 'complaints-feedback', label: 'Complaints & Feedback', section: 'Student Services', help: 'Submit complaints or feedback (Anonymous or Confidential) with optional photo upload or camera capture and track status history.' },
  { id: 'lost-found', label: 'Lost & Found', section: 'Student Services', help: 'Report lost or found campus items with location, photo, approximate time, and claim contact details.' },
  { id: 'library', label: 'Library Management', section: 'Library', help: 'Search books by title, author, or category, view copy availability, reserve books, and track personal issued books and deadlines.' },
  { id: 'hostel', label: 'Hostel Management', section: 'Hostel', help: 'Available only to Hostel Warden, administrators, and registered hostel residents for hostel student records, room status, and entry/exit logs.' },
  { id: 'reports', label: 'Reports & Analytics', section: 'Administration', help: 'Dedicated administrative module (Super Admin, Campus Admin, HOD, Faculty/Staff) showing scoped summaries from live records.' },
  { id: 'audit', label: 'Audit & Activity Logs', section: 'Administration', help: 'View immutable Activity Logs and Audit Logs scoped to your role.' },
  { id: 'profile', label: 'Profile', section: 'Universal', help: 'Inspect your verified profile details, role, department, and active designations.' },
  { id: 'notifications', label: 'Notification Center', section: 'Universal', help: 'View role-filtered alerts and jump directly to linked records.' },
  { id: 'settings', label: 'Settings', section: 'Universal', help: 'Manage Light/Dark theme preferences (and system settings for Super Admin only).' },
];

function buildDeterministicGuideReply(message: string, user: NonNullable<AuthedRequest['authUser']>, allowedIds: string[]): string {
  const q = message.toLowerCase();
  const allowedGuide = MODULE_GUIDE.filter((m) => allowedIds.includes(m.id));

  // Check if user asks about a restricted module specifically
  const restrictedHit = MODULE_GUIDE.find((m) => !allowedIds.includes(m.id) && (q.includes(m.label.toLowerCase()) || q.includes(m.id.replace('-', ' '))));
  if (restrictedHit) {
    return `You do not currently have permission to access ${restrictedHit.label} under your ${user.baseRole} role${user.baseRole === 'Student' && restrictedHit.id === 'hostel' ? ' (Hostel Management is restricted to registered hostel residents)' : ''}. I can only guide you through modules available to your account: ${allowedGuide.map((g) => g.label).join(', ')}.`;
  }

  // Check for off-topic / non-DeptSync questions
  const deptSyncKeywords = [
    'deptsync', 'attendance', 'timetable', 'latecomer', 'od', 'on duty', 'leave', 'department', 'update',
    'assignment', 'material', 'classroom', 'lab', 'hall', 'booking', 'gate pass', 'gatepass', 'event',
    'info', 'complaint', 'feedback', 'lost', 'found', 'library', 'book', 'hostel', 'warden', 'report',
    'analytics', 'audit', 'activity', 'log', 'profile', 'notification', 'setting', 'theme', 'password',
    'role', 'permission', 'designation', 'navigate', 'module', 'submit', 'approve', 'verify', 'how do i',
    'how to', 'help', 'where is', 'sdnb', 'pangoverse', 'security', 'maintenance', 'librarian', 'hod',
  ];
  const isDeptSyncRelated = deptSyncKeywords.some((kw) => q.includes(kw));
  if (!isDeptSyncRelated) {
    return `I am the DeptSync AI Assistant — a specialised guide exclusively for the DeptSync college management system. I cannot answer general knowledge or off-topic questions. Please ask about navigating DeptSync modules, submitting requests, checking records, or understanding your role's permissions.`;
  }

  // Match relevant allowed modules
  const matched = allowedGuide.filter((m) => {
    const words = m.label.toLowerCase().split(/\s+/);
    return words.some((w) => w.length > 2 && q.includes(w)) || q.includes(m.id.replace('-', ' '));
  });

  if (matched.length > 0) {
    return matched.map((m) => `${m.label} (${m.section}): ${m.help}`).join('\n\n');
  }

  return `Welcome to the DeptSync Guide (${user.baseRole}). Based on your permissions, you can access: ${allowedGuide.map((g) => g.label).join(', ')}. Ask me how to use any of these modules (for example, "How do I apply for OD?" or "How do I reserve a book?").`;
}

coreRouter.post('/assistant', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const { message } = req.body ?? {};
  const cleanMsg = typeof message === 'string' ? message.trim() : '';
  if (!cleanMsg) {
    res.status(400).json({ error: 'Please enter a question about DeptSync.' });
    return;
  }

  const allowedIds = MODULE_GUIDE.map((m) => m.id).filter((id) => canAccessModule(user, id));
  const allowedListText = MODULE_GUIDE.filter((m) => allowedIds.includes(m.id))
    .map((m) => `- ${m.label} (${m.section}): ${m.help}`)
    .join('\n');
  const restrictedListText = MODULE_GUIDE.filter((m) => !allowedIds.includes(m.id))
    .map((m) => m.label)
    .join(', ');

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const systemInstruction = `You are the DeptSync AI Assistant, a specialised in-app guide ONLY for the DeptSync college management web application at SDNB Vaishnav College for Women.
STRICT RULES:
1. You are NOT a general-purpose chatbot. If the user asks anything unrelated to DeptSync (for example general trivia, geography, coding outside DeptSync, weather, capitals, etc.), politely refuse and state that you only assist with DeptSync modules, navigation, requests, and permissions.
2. Current user role: ${user.baseRole}${user.staffClassification ? ` (${user.staffClassification})` : ''}. Department: ${user.department ?? 'None'}. Hostel Resident: ${user.isHostelResident ? 'Yes' : 'No'}.
3. Modules THIS USER IS ALLOWED to access:
${allowedListText}
4. Modules RESTRICTED for this user (DO NOT instruct them how to open or perform actions in these modules; if asked, state it is restricted for their role): ${restrictedListText || 'None'}.
5. Keep answers concise, clear, accurate, and plain text.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: cleanMsg,
        config: { systemInstruction, temperature: 0.2 },
      });
      const reply = response.text?.trim();
      if (reply) {
        res.json({ reply, mode: 'gemini' });
        return;
      }
    } catch {
      // Fall through to deterministic permission-aware DeptSync guide if API unavailable
    }
  }

  const reply = buildDeterministicGuideReply(cleanMsg, user, allowedIds);
  res.json({ reply, mode: 'guide' });
});
