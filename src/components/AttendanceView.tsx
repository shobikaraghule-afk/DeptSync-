import React, { useEffect, useState } from 'react';
import { AlertTriangle, ClipboardCheck, Plus, Award, FileWarning, Users, UserCheck, Upload, BarChart3, Search } from 'lucide-react';
import { apiFetch, uploadFiles } from '../lib/api';
import {
  ACADEMIC_YEARS,
  SEMESTERS,
  programmeMatches,
  type AttendanceEligibilityResult,
  type AuthUser,
  type RosterStudent,
} from '../shared/types';
import {
  normalizeSectionCode,
  resolveCategoryAndProgramme,
  sectionMatches,
  validateAcademicSelection,
} from '../shared/academicConfig';
import {
  AcademicCategorySelect,
  ProgrammeSelect,
  SectionSelect,
  SubjectSelect,
  useAcademicConfigs,
  useStaffDepartmentScope,
} from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata } from '../shared/dateTimeValidation';
import { getSemestersForYear } from '../shared/timetableRules';

interface AttendanceSession {
  id: string;
  department: string;
  academicYear: string;
  semester?: string;
  classSection: string;
  subject: string;
  sessionDate: string;
  sessionType: string;
  paperType: string;
  periodInfo: string;
  creatorName: string;
  totalMarked: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  leaveCount: number;
}

interface SessionDetailEntry {
  id: string;
  rosterId: string;
  userId: string | null;
  fullName: string;
  displayName?: string;
  rollNumber: string | null;
  status: string;
  leaveRequestId: string | null;
}

interface IndividualReportData {
  student: {
    rosterId: string;
    fullName: string;
    displayName?: string;
    rollNumber: string;
    programme?: string;
    department?: string;
    academicCategory?: string;
    semester?: string;
    classSection: string;
    section?: string;
    academicYear: string;
    academicStatus?: string;
    isDemoExpansion?: boolean;
    recordOrigin?: string;
  } | null;
  belowThresholdWarning?: boolean;
  shortageMessages?: string[];
  overallSummary?: {
    present: number;
    od: number;
    attended: number;
    absent: number;
    leave: number;
    countableTotal: number;
    totalSessions: number;
    eligibility: AttendanceEligibilityResult;
  };
  theorySummary: {
    present: number;
    od: number;
    attended: number;
    absent: number;
    leave: number;
    countableTotal: number;
    totalSessions: number;
    eligibility: AttendanceEligibilityResult;
  };
  practicalSummary: {
    present: number;
    od: number;
    attended: number;
    absent: number;
    leave: number;
    countableTotal: number;
    totalSessions: number;
    eligibility: AttendanceEligibilityResult;
  };
  eventCount: number;
  subjects: Array<{
    subject: string;
    subjectCode?: string | null;
    paperType: 'Theory' | 'Practical';
    conducted?: number;
    present: number;
    od?: number;
    attended?: number;
    absent: number;
    leave: number;
    eligibility: AttendanceEligibilityResult;
  }>;
  history: Array<{
    entryId: string;
    sessionId: string;
    subject: string;
    paperType: string;
    sessionType: string;
    sessionDate: string;
    periodInfo: string;
    status: string;
    leaveRequestId: string | null;
  }>;
  legacyAttendanceRowsPreserved: number;
}

interface CorrectionItem {
  id: string;
  studentUserId: string;
  studentName: string;
  rollNumber: string;
  entryId: string;
  subject: string;
  sessionDate: string;
  paperType: string;
  classSection: string;
  originalStatus: string;
  requestedStatus: string;
  reason: string;
  evidenceUrl: string | null;
  evidenceName: string | null;
  status: string;
  reviewerName: string | null;
  reviewerNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface LeaderboardResponse {
  isAdminCombined: boolean;
  filtersApplied: {
    academicCategory: string;
    programme: string;
    academicYear: string;
    semester: string;
    classSection: string | null;
  };
  entries: Array<{
    rank: number;
    rosterId: string;
    fullName: string;
    displayName: string;
    rollNumber: string;
    programme: string;
    academicYear: string;
    semester: string;
    classSection: string | null;
    scopeBadge: string;
    isFictionalSample: boolean;
    isDemoExpansion?: boolean;
    recordOrigin?: string;
    present: number;
    od: number;
    attended: number;
    totalCountable: number;
    percentage: number | null;
    theoryPercentage: number | null;
    practicalPercentage: number | null;
    theoryStatus: string;
    practicalStatus: string;
    hasShortage: boolean;
  }>;
  shortages: Array<{
    rosterId: string;
    displayName: string;
    rollNumber: string;
    classSection: string | null;
    percentage?: number | null;
    theoryPercentage: number | null;
    practicalPercentage: number | null;
    theoryStatus: string;
    practicalStatus: string;
  }>;
  totalClassStudents?: number;
  eligibleCount?: number;
  excludedBelowThresholdCount?: number;
  unrecordedCount?: number;
  totalEvaluated: number;
}

interface AdminAttendanceOverview {
  filtersApplied: {
    academicCategory: string;
    programme: string;
    academicYear: string;
    semester: string;
    classSection: string;
    subject: string;
  };
  availableSections: string[];
  availableSubjects: string[];
  overview: {
    totalStudentsInScope: number;
    totalSessions: number;
    theorySessionsCount: number;
    practicalSessionsCount: number;
    eventSessionsCount: number;
    overallAttendancePct: number | null;
    theoryPct: number | null;
    practicalPct: number | null;
    presentCount: number;
    odCount: number;
    absentCount: number;
    leaveCount: number;
    shortageStudentsCount: number;
  };
  theoryBands: { eligible: number; condonation: number; restricted: number; detained: number; noSessions: number };
  practicalBands: { eligible: number; condonation: number; restricted: number; detained: number; noSessions: number };
  programmeSummaries: Array<{
    academicCategory: string;
    programme: string;
    studentsCount: number;
    sessionsCount: number;
    theoryPct: number | null;
    practicalPct: number | null;
    overallPct: number | null;
    shortageCount: number;
  }>;
  subjectSummaries: Array<{
    subject: string;
    paperType: string;
    sessionsCount: number;
    attended: number;
    total: number;
    attendancePct: number | null;
  }>;
  recentTrends: Array<{
    date: string;
    sessionsCount: number;
    attended: number;
    total: number;
    attendancePct: number | null;
  }>;
}

export function AttendanceView({ user }: { user: AuthUser }) {
  const isReadOnlyAdmin = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const canTake =
    !isReadOnlyAdmin &&
    (user.baseRole === 'HOD' ||
      (user.baseRole === 'Faculty/Staff' &&
        (user.staffClassification === 'Faculty Member' || user.permissions.includes('attendance.take'))) ||
      (user.baseRole === 'Student' && user.permissions.includes('attendance.take')));

  const isStaffViewer =
    !isReadOnlyAdmin &&
    (user.baseRole === 'HOD' ||
      (user.baseRole === 'Faculty/Staff' &&
        (user.staffClassification === 'Faculty Member' || user.permissions.includes('attendance.take'))));
  const canEditEntriesAndReview = isStaffViewer;

  const [tab, setTab] = useState<'overview' | 'sessions' | 'individual' | 'class' | 'leaderboard' | 'corrections'>(
    isReadOnlyAdmin ? 'overview' : user.baseRole === 'Student' && !canTake ? 'individual' : 'sessions'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { configs } = useAcademicConfigs();
  const staffScope = useStaffDepartmentScope(user);
  const userScope = resolveCategoryAndProgramme(user.programme ?? user.department, user.academicCategory);
  const firstPermittedCat = staffScope.allowedCategories[0] ?? '';
  const firstPermittedProg = firstPermittedCat ? (staffScope.allowedProgrammesByCategory[firstPermittedCat]?.[0] ?? '') : '';
  const initialUserCat =
    staffScope.isRestricted
      ? (userScope.academicCategory && staffScope.allowedCategories.includes(userScope.academicCategory as typeof staffScope.allowedCategories[number])
          ? userScope.academicCategory
          : firstPermittedCat)
      : (userScope.academicCategory && userScope.academicCategory !== 'Administration' ? userScope.academicCategory : 'UG Self-Finance');
  const initialUserProg =
    staffScope.isRestricted
      ? (initialUserCat && userScope.programme && (staffScope.allowedProgrammesByCategory[initialUserCat] ?? []).includes(userScope.programme)
          ? userScope.programme
          : (initialUserCat ? (staffScope.allowedProgrammesByCategory[initialUserCat]?.[0] ?? '') : firstPermittedProg))
      : (userScope.programme && userScope.programme !== 'Administration' ? userScope.programme : 'B.C.A');
  const initialUserSec = normalizeSectionCode(user.classSection ?? user.assignedClasses?.[0]) || (staffScope.isRestricted ? '' : 'B');

  // SA & CA Overall & Programme Aggregate Overview
  const [ovCategory, setOvCategory] = useState<string>('ALL');
  const [ovProgramme, setOvProgramme] = useState<string>('ALL');
  const [ovYear, setOvYear] = useState<string>('ALL');
  const [ovSemester, setOvSemester] = useState<string>('ALL');
  const [ovSection, setOvSection] = useState<string>('ALL');
  const [ovSubject, setOvSubject] = useState<string>('ALL');
  const [adminOverview, setAdminOverview] = useState<AdminAttendanceOverview | null>(null);

  // Sessions & Taking Attendance
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [sessionEntries, setSessionEntries] = useState<SessionDetailEntry[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [formCategory, setFormCategory] = useState<string>(
    staffScope.isRestricted && staffScope.allowedCategories.length === 1 ? staffScope.allowedCategories[0] : ''
  );
  const [formProgramme, setFormProgramme] = useState<string>(
    staffScope.isRestricted &&
      staffScope.allowedCategories.length === 1 &&
      (staffScope.allowedProgrammesByCategory[staffScope.allowedCategories[0]] ?? []).length === 1
      ? staffScope.allowedProgrammesByCategory[staffScope.allowedCategories[0]][0]
      : ''
  );
  const [formYear, setFormYear] = useState('Second Year');
  const [formSemester, setFormSemester] = useState('III');
  const [formClass, setFormClass] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formDate, setFormDate] = useState(() => getNowKolkata().date);
  const [formSessionType, setFormSessionType] = useState<'Regular Class' | 'Laboratory' | 'Event'>('Regular Class');
  const [formPaperType, setFormPaperType] = useState<'Theory' | 'Practical' | 'Event'>('Theory');
  const [formPeriod, setFormPeriod] = useState('Period 1 (09:00–09:50)');
  const [eventTargetScope, setEventTargetScope] = useState<'All Approved Roster' | 'Selected Class' | 'Selected Year'>('All Approved Roster');
  const [marksMap, setMarksMap] = useState<Record<string, 'Present' | 'Absent' | 'OD'>>({});

  // Individual Report (roll-number search for staff, self-view for students)
  const [rollSearchInput, setRollSearchInput] = useState('');
  const [searchedRoll, setSearchedRoll] = useState<string>('');
  const [indivSearchError, setIndivSearchError] = useState<string | null>(null);
  const [indivReport, setIndivReport] = useState<IndividualReportData | null>(null);

  // Class Report
  const [reportCategory, setReportCategory] = useState<string>(initialUserCat);
  const [reportProgramme, setReportProgramme] = useState<string>(initialUserProg);
  const [reportClass, setReportClass] = useState<string>(initialUserSec);
  const [reportSubject, setReportSubject] = useState<string>('ALL');
  const [reportStart, setReportStart] = useState('');
  const [reportEnd, setReportEnd] = useState('');
  const [classReport, setClassReport] = useState<{
    classSection: string;
    sessionsCount: number;
    shortageCount?: number;
    rows: Array<{
      rosterId: string;
      fullName: string;
      displayName?: string;
      rollNumber: string;
      academicYear: string;
      hasShortage?: boolean;
      theory: { present: number; od?: number; attended?: number; absent: number; leave: number; eligibility: AttendanceEligibilityResult };
      practical: { present: number; od?: number; attended?: number; absent: number; leave: number; eligibility: AttendanceEligibilityResult };
    }>;
  } | null>(null);

  // Role-Based Leaderboard
  const [lbCategory, setLbCategory] = useState<string>(isReadOnlyAdmin ? 'UG Self-Finance' : initialUserCat);
  const [lbProgramme, setLbProgramme] = useState<string>(isReadOnlyAdmin ? 'B.C.A' : initialUserProg);
  const [lbYear, setLbYear] = useState(user.academicYear ?? 'Second Year');
  const [lbSemester, setLbSemester] = useState(user.semester ?? 'III');
  const [lbClass, setLbClass] = useState<string>(initialUserSec);
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);

  // Corrections
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [corrEntryId, setCorrEntryId] = useState('');
  const [corrStatus, setCorrStatus] = useState<'Present' | 'OD' | 'Leave'>('Present');
  const [corrReason, setCorrReason] = useState('');
  const [corrEvidence, setCorrEvidence] = useState<{ url: string; name: string } | null>(null);
  const [corrReviewNotes, setCorrReviewNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (canTake || isStaffViewer) {
      const params = new URLSearchParams({ limit: '500' });
      if (formCategory) params.set('academicCategory', formCategory);
      if (formProgramme) params.set('programme', formProgramme);
      if (formYear) params.set('academicYear', formYear);
      if (formSessionType !== 'Event' && formClass) {
        params.set('classSection', formClass);
      } else if (formSessionType === 'Event' && eventTargetScope === 'Selected Class' && formClass) {
        params.set('classSection', formClass);
      }
      apiFetch<{ roster: RosterStudent[] }>(`/api/roster?${params.toString()}`)
        .then((r) => setRoster(r.roster))
        .catch(() => {});
    }
  }, [canTake, isStaffViewer, formCategory, formProgramme, formYear, formClass, formSessionType, eventTargetScope]);

  async function loadTab() {
    setError(null);
    setLoading(true);
    try {
      if (tab === 'overview' && isReadOnlyAdmin) {
        const [resolvedCat, resolvedProg] = ovProgramme.includes('::')
          ? ovProgramme.split('::')
          : [ovCategory, ovProgramme];
        const params = new URLSearchParams({
          academicCategory: resolvedCat,
          programme: resolvedProg,
          academicYear: ovYear,
          semester: ovSemester,
          classSection: ovSection,
          subject: ovSubject,
        });
        const res = await apiFetch<AdminAttendanceOverview>(`/api/attendance/admin-overview?${params.toString()}`);
        setAdminOverview(res);
      } else if (tab === 'sessions') {
        const res = await apiFetch<{ sessions: AttendanceSession[] }>('/api/attendance/sessions');
        setSessions(res.sessions);
      } else if (tab === 'individual') {
        setIndivSearchError(null);
        if (user.baseRole === 'Student') {
          const res = await apiFetch<IndividualReportData>(`/api/attendance/individual?userId=${encodeURIComponent(user.id)}`);
          setIndivReport(res);
        } else if (searchedRoll) {
          try {
            const res = await apiFetch<IndividualReportData>(`/api/attendance/individual?rollNumber=${encodeURIComponent(searchedRoll)}`);
            setIndivReport(res);
          } catch (searchErr) {
            setIndivReport(null);
            setIndivSearchError(searchErr instanceof Error ? searchErr.message : 'Student not found');
          }
        } else {
          setIndivReport(null);
        }
      } else if (tab === 'class') {
        if (!reportCategory || !reportProgramme || !reportClass) {
          setClassReport(null);
          setLoading(false);
          return;
        }
        const params = new URLSearchParams({
          academicCategory: reportCategory,
          programme: reportProgramme,
          classSection: reportClass,
        });
        if (reportSubject && reportSubject !== 'ALL') params.set('subject', reportSubject);
        if (reportStart) params.set('startDate', reportStart);
        if (reportEnd) params.set('endDate', reportEnd);
        const res = await apiFetch<typeof classReport>(`/api/attendance/class-report?${params.toString()}`);
        setClassReport(res);
      } else if (tab === 'leaderboard' && !isReadOnlyAdmin) {
        if (!lbCategory || !lbProgramme || !lbClass) {
          setLeaderboard(null);
          setLoading(false);
          return;
        }
        const params = new URLSearchParams({
          academicYear: lbYear,
          semester: lbSemester,
          academicCategory: lbCategory,
          programme: lbProgramme,
          classSection: lbClass,
        });
        const res = await apiFetch<LeaderboardResponse>(`/api/attendance/leaderboard?${params.toString()}`);
        setLeaderboard(res);
      } else if (tab === 'corrections') {
        const res = await apiFetch<{ corrections: CorrectionItem[] }>('/api/attendance/corrections');
        setCorrections(res.corrections);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTab();
  }, [tab, searchedRoll, reportCategory, reportProgramme, reportClass, reportSubject, lbClass, lbCategory, lbProgramme, lbYear, lbSemester, ovCategory, ovProgramme, ovYear, ovSemester, ovSection, ovSubject]);

  async function handleIndividualSearch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = rollSearchInput.trim();
    if (!cleaned) {
      setIndivSearchError('Please enter a student roll number.');
      setIndivReport(null);
      setSearchedRoll('');
      return;
    }
    setIndivSearchError(null);
    if (cleaned === searchedRoll) {
      await loadTab();
    } else {
      setSearchedRoll(cleaned);
    }
  }

  const targetRosterForSession = roster.filter((s) => {
    const sProg = s.programme ?? s.department ?? '';
    if (formProgramme && !programmeMatches(sProg, formProgramme) && !programmeMatches(s.department, formProgramme)) {
      return false;
    }
    if (formSessionType === 'Event') {
      if (eventTargetScope === 'All Approved Roster') return true;
      if (eventTargetScope === 'Selected Class') return Boolean(formClass) && sectionMatches(s.classSection, formClass, formProgramme);
      return s.academicYear === formYear;
    }
    if (!formClass) return false;
    return sectionMatches(s.classSection, formClass, formProgramme);
  });

  useEffect(() => {
    const init: Record<string, 'Present' | 'Absent' | 'OD'> = {};
    for (const s of targetRosterForSession) {
      init[s.id] = marksMap[s.id] ?? 'Present';
    }
    setMarksMap(init);
  }, [formProgramme, formClass, formYear, formSessionType, eventTargetScope, roster.length]);

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const isEventAllScope = formSessionType === 'Event' && eventTargetScope !== 'Selected Class';
    const validationErr = validateAcademicSelection({
      academicCategory: formCategory,
      programme: formProgramme,
      section: isEventAllScope ? null : formClass,
      subject: formSessionType === 'Event' ? null : formSubject,
      requireSection: !isEventAllScope,
      requireSubject: formSessionType !== 'Event',
      configs,
    });
    if (validationErr) {
      setError(validationErr);
      return;
    }
    if (formSessionType === 'Event' && !formSubject.trim()) {
      setError('Please enter an event name.');
      return;
    }

    try {
      const marks = targetRosterForSession.map((s) => ({
        rosterId: s.id,
        status: marksMap[s.id] ?? 'Present',
      }));
      await apiFetch('/api/attendance/sessions', {
        method: 'POST',
        body: JSON.stringify({
          department: formProgramme,
          academicCategory: formCategory,
          programme: formProgramme,
          academicYear: formYear,
          semester: formSemester,
          classSection: isEventAllScope ? 'All Sections' : formClass,
          subject: formSubject.trim(),
          sessionDate: formDate,
          sessionType: formSessionType,
          paperType: formSessionType === 'Event' ? 'Event' : formPaperType,
          periodInfo: formPeriod,
          targetAudience: formSessionType === 'Event' ? { scope: eventTargetScope, department: formProgramme, year: formYear, classSection: formClass || null } : null,
          marks,
        }),
      });
      setSuccess('Attendance session saved. Approved student leave was automatically preserved as Leave status.');
      setShowCreateForm(false);
      await loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save attendance session.');
    }
  }

  async function inspectSession(sessionId: string) {
    setSelectedSessionId(sessionId);
    try {
      const res = await apiFetch<{ entries: SessionDetailEntry[] }>(`/api/attendance/sessions/${sessionId}`);
      setSessionEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load session entries.');
    }
  }

  async function updateSavedEntry(entryId: string, newStatus: 'Present' | 'OD' | 'Absent' | 'Leave') {
    try {
      await apiFetch(`/api/attendance/entries/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus, reason: 'Authorised faculty/HOD update' }),
      });
      if (selectedSessionId) await inspectSession(selectedSessionId);
      setSuccess('Attendance entry updated and logged to history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update entry.');
    }
  }

  async function handleCorrectionSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!corrEntryId || !corrReason.trim()) {
      setError('Select an attendance entry and provide your reason.');
      return;
    }
    try {
      await apiFetch('/api/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({
          entryId: corrEntryId,
          requestedStatus: corrStatus,
          reason: corrReason.trim(),
          evidenceUrl: corrEvidence?.url ?? null,
          evidenceName: corrEvidence?.name ?? null,
        }),
      });
      setSuccess('Attendance correction request submitted for Faculty/HOD review.');
      setCorrReason('');
      setCorrEntryId('');
      setCorrEvidence(null);
      setTab('corrections');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit correction request.');
    }
  }

  async function handleReviewCorrection(id: string, decision: 'Approved' | 'Rejected') {
    const note = (corrReviewNotes[id] ?? '').trim();
    try {
      await apiFetch(`/api/attendance/corrections/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewerNote: note }),
      });
      setSuccess(`Correction request ${decision.toLowerCase()}.`);
      await loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review correction.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {isReadOnlyAdmin ? 'Attendance Oversight & Aggregate Reports' : 'Attendance Management'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isReadOnlyAdmin
              ? 'Institution & programme-level aggregate attendance reports, Theory/Practical bands, and read-only corrections'
              : 'Theory and Practical eligibility calculated separately · Approved leave integrated explicitly'}
          </p>
        </div>
        {canTake && (
          <button
            type="button"
            onClick={() => {
              setTab('sessions');
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreateForm ? 'Close Session Form' : 'Create Attendance Session'}</span>
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {(isReadOnlyAdmin
          ? [
              { id: 'overview', label: 'Overall & Programme Report', show: true, icon: BarChart3 },
              { id: 'corrections', label: 'Correction Requests', show: true, icon: FileWarning },
            ]
          : [
              { id: 'sessions', label: 'Sessions', show: true, icon: ClipboardCheck },
              { id: 'individual', label: 'Individual Report', show: true, icon: UserCheck },
              { id: 'class', label: 'Class Report', show: isStaffViewer, icon: Users },
              { id: 'leaderboard', label: 'Section Leaderboard', show: true, icon: Award },
              { id: 'corrections', label: 'Correction Requests', show: true, icon: FileWarning },
            ]
        )
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === t.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
      </div>

      {isReadOnlyAdmin && (
        <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-300">
          <strong className="text-slate-800 dark:text-white">Read-Only Aggregate Oversight:</strong>{' '}
          {user.baseRole} accounts view institution-wide and programme-level aggregate attendance reports and read-only correction history. Individual attendance session marking and student-wise entry rosters are handled by teaching faculty and HODs.
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* SA & CA TAB: OVERALL & PROGRAMME AGGREGATE REPORT */}
      {tab === 'overview' && isReadOnlyAdmin && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Category</label>
              <AcademicCategorySelect
                mode="filter"
                ariaLabel="Overview Academic Category"
                value={ovCategory}
                onChange={(nextCat) => {
                  setOvCategory(nextCat);
                  setOvProgramme('ALL');
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
              <ProgrammeSelect
                mode="filter"
                ariaLabel="Overview Programme"
                category={ovCategory}
                value={ovProgramme}
                onChange={(nextProg) => {
                  setOvProgramme(nextProg);
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select
                value={ovYear}
                onChange={(e) => {
                  setOvYear(e.target.value);
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Years</option>
                {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
              <select
                value={ovSemester}
                onChange={(e) => {
                  setOvSemester(e.target.value);
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Semesters</option>
                {SEMESTERS.map((s) => <option key={s} value={s}>Semester {s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section (Optional)</label>
              <SectionSelect
                mode="filter"
                ariaLabel="Overview Section"
                category={ovCategory}
                programme={ovProgramme}
                value={ovSection}
                onChange={setOvSection}
                configs={configs}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject (Optional)</label>
              <SubjectSelect
                mode="filter"
                ariaLabel="Overview Subject"
                category={ovCategory}
                programme={ovProgramme}
                value={ovSubject}
                onChange={setOvSubject}
                configs={configs}
              />
            </div>
          </div>

          {loading ? (
            <LoadingState />
          ) : adminOverview ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Overall Attendance</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {adminOverview.overview.overallAttendancePct !== null ? `${adminOverview.overview.overallAttendancePct}%` : 'No sessions'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Theory: {adminOverview.overview.theoryPct !== null ? `${adminOverview.overview.theoryPct}%` : '—'} · Practical: {adminOverview.overview.practicalPct !== null ? `${adminOverview.overview.practicalPct}%` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Students in Filtered Scope</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{adminOverview.overview.totalStudentsInScope}</p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
                    Below 75% shortage count: {adminOverview.overview.shortageStudentsCount}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Sessions Conducted</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{adminOverview.overview.totalSessions}</p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Theory: {adminOverview.overview.theorySessionsCount} · Lab: {adminOverview.overview.practicalSessionsCount} · Event: {adminOverview.overview.eventSessionsCount}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Aggregate Mark Totals</p>
                  <p className="text-sm font-semibold tabular-nums mt-2">
                    <span className="text-emerald-600">{adminOverview.overview.presentCount} P</span> ·{' '}
                    <span className="text-indigo-600">{adminOverview.overview.odCount} OD</span> ·{' '}
                    <span className="text-rose-600">{adminOverview.overview.absentCount} A</span> ·{' '}
                    <span className="text-teal-600">{adminOverview.overview.leaveCount} L</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { title: 'Theory Eligibility Distribution', bands: adminOverview.theoryBands },
                  { title: 'Practical Eligibility Distribution', bands: adminOverview.practicalBands },
                ].map((box) => (
                  <div key={box.title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{box.title}</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
                      <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                        <p className="text-slate-500">Eligible ≥75%</p>
                        <p className="text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{box.bands.eligible}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                        <p className="text-slate-500">Condonation</p>
                        <p className="text-base font-bold tabular-nums text-amber-700 dark:text-amber-400">{box.bands.condonation}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800">
                        <p className="text-slate-500">Restricted</p>
                        <p className="text-base font-bold tabular-nums text-orange-700 dark:text-orange-400">{box.bands.restricted}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                        <p className="text-slate-500">Detained</p>
                        <p className="text-base font-bold tabular-nums text-rose-700 dark:text-rose-400">{box.bands.detained}</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <p className="text-slate-500">No Sessions</p>
                        <p className="text-base font-bold tabular-nums">{box.bands.noSessions}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Programme-wise Aggregate Summary (Verified SDNB Programmes)</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Programme</th>
                        <th className="px-4 py-2.5 text-right">Students</th>
                        <th className="px-4 py-2.5 text-right">Sessions</th>
                        <th className="px-4 py-2.5 text-right">Theory %</th>
                        <th className="px-4 py-2.5 text-right">Practical %</th>
                        <th className="px-4 py-2.5 text-right">Overall %</th>
                        <th className="px-4 py-2.5 text-right">&lt;75% Shortages</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {adminOverview.programmeSummaries.map((p) => (
                        <tr key={`${p.academicCategory}-${p.programme}`}>
                          <td className="px-4 py-2.5 text-xs text-slate-500">{p.academicCategory}</td>
                          <td className="px-4 py-2.5 font-medium">{p.programme}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{p.studentsCount}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{p.sessionsCount}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{p.theoryPct !== null ? `${p.theoryPct}%` : '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{p.practicalPct !== null ? `${p.practicalPct}%` : '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{p.overallPct !== null ? `${p.overallPct}%` : '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{p.shortageCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Subject-wise Aggregate Attendance</h2>
                  </div>
                  {adminOverview.subjectSummaries.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No subjects recorded in the selected scope.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-4 py-2.5">Subject</th>
                            <th className="px-4 py-2.5">Paper</th>
                            <th className="px-4 py-2.5 text-right">Sessions</th>
                            <th className="px-4 py-2.5 text-right">Aggregate %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {adminOverview.subjectSummaries.map((s) => (
                            <tr key={`${s.subject}-${s.paperType}`}>
                              <td className="px-4 py-2.5 font-medium text-xs">{s.subject}</td>
                              <td className="px-4 py-2.5 text-xs text-slate-500">{s.paperType}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{s.sessionsCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                                {s.attendancePct !== null ? `${s.attendancePct}%` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Recent Date-wise Aggregate Trends</h2>
                  </div>
                  {adminOverview.recentTrends.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No session trend dates recorded in this filter.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-4 py-2.5">Date</th>
                            <th className="px-4 py-2.5 text-right">Sessions</th>
                            <th className="px-4 py-2.5 text-right">Attended / Total</th>
                            <th className="px-4 py-2.5 text-right">Aggregate %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {adminOverview.recentTrends.map((t) => (
                            <tr key={t.date}>
                              <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{t.date}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{t.sessionsCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{t.attended} / {t.total}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                                {t.attendancePct !== null ? `${t.attendancePct}%` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 1: SESSIONS & TAKING ATTENDANCE */}
      {tab === 'sessions' && !isReadOnlyAdmin && (
        <div className="space-y-6">
          {showCreateForm && canTake && (
            <form onSubmit={handleCreateSession} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">New Attendance Session</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
                  <AcademicCategorySelect
                    ariaLabel="Session Programme Category"
                    value={formCategory}
                    required
                    onChange={(nextCat) => {
                      setFormCategory(nextCat);
                      setFormProgramme('');
                      setFormClass('');
                      setFormSubject('');
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                  <ProgrammeSelect
                    ariaLabel="Session Programme"
                    category={formCategory}
                    value={formProgramme}
                    required
                    onChange={(nextProg) => {
                      setFormProgramme(nextProg);
                      setFormClass('');
                      setFormSubject('');
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
                  <select value={formYear} onChange={(e) => setFormYear(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
                  <select value={formSemester} onChange={(e) => setFormSemester(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {SEMESTERS.map((s) => <option key={s} value={s}>Semester {s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
                  <SectionSelect
                    ariaLabel="Session Section"
                    category={formCategory}
                    programme={formProgramme}
                    value={formClass}
                    onChange={setFormClass}
                    configs={configs}
                    disabled={formSessionType === 'Event' && eventTargetScope !== 'Selected Class'}
                    required={formSessionType !== 'Event' || eventTargetScope === 'Selected Class'}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date</label>
                  <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Session Type</label>
                  <select
                    value={formSessionType}
                    onChange={(e) => {
                      const val = e.target.value as typeof formSessionType;
                      setFormSessionType(val);
                      if (val === 'Laboratory') setFormPaperType('Practical');
                      else if (val === 'Regular Class') setFormPaperType('Theory');
                      setFormSubject('');
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="Regular Class">Regular Class</option>
                    <option value="Laboratory">Laboratory</option>
                    <option value="Event">Event</option>
                  </select>
                </div>
                {formSessionType !== 'Event' ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Paper Type</label>
                    <select value={formPaperType} onChange={(e) => setFormPaperType(e.target.value as 'Theory' | 'Practical')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="Theory">Theory</option>
                      <option value="Practical">Practical</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Event Target Audience</label>
                    <select value={eventTargetScope} onChange={(e) => setEventTargetScope(e.target.value as typeof eventTargetScope)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="All Approved Roster">All Approved Roster</option>
                      <option value="Selected Class">Selected Class/Section</option>
                      <option value="Selected Year">Selected Academic Year</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {formSessionType === 'Event' ? 'Event Name' : 'Subject'}
                  </label>
                  {formSessionType === 'Event' ? (
                    <input
                      type="text"
                      value={formSubject}
                      onChange={(e) => setFormSubject(e.target.value)}
                      placeholder="Enter event name"
                      required
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  ) : (
                    <SubjectSelect
                      ariaLabel="Session Subject"
                      category={formCategory}
                      programme={formProgramme}
                      value={formSubject}
                      onChange={setFormSubject}
                      configs={configs}
                      required
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Period / Time Info</label>
                  <input type="text" value={formPeriod} onChange={(e) => setFormPeriod(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Approved Roster ({targetRosterForSession.length} student{targetRosterForSession.length === 1 ? '' : 's'}) · OD counts toward attended classes only when marked OD
                  </p>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, 'Present' | 'Absent' | 'OD'> = {};
                        targetRosterForSession.forEach((s) => (next[s.id] = 'Present'));
                        setMarksMap(next);
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Mark All Present
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5">Student Name</th>
                        <th className="px-4 py-2.5">Roll Number (Student ID)</th>
                        <th className="px-4 py-2.5">Class / Year</th>
                        <th className="px-4 py-2.5 text-right">Mark Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {targetRosterForSession.map((st) => (
                        <tr key={st.id}>
                          <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">{st.displayName || st.fullName}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">{st.rollNumber ?? 'Not stored'}</td>
                          <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                            {st.classSection ?? 'Not assigned'} · {st.academicYear ?? 'Not assigned'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                              {(['Present', 'OD', 'Absent'] as const).map((choice) => (
                                <button
                                  key={choice}
                                  type="button"
                                  onClick={() => setMarksMap((prev) => ({ ...prev, [st.id]: choice }))}
                                  className={`px-3 py-1 text-xs font-medium cursor-pointer ${
                                    (marksMap[st.id] ?? 'Present') === choice
                                      ? choice === 'Present'
                                        ? 'bg-emerald-600 text-white'
                                        : choice === 'OD'
                                          ? 'bg-indigo-600 text-white'
                                          : 'bg-rose-600 text-white'
                                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {choice}
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowCreateForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
                  Save Attendance Session
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <LoadingState />
          ) : sessions.length === 0 ? (
            <EmptyState
              title="No attendance sessions recorded yet"
              description="Authorised Faculty, HOD, or permitted representatives can create attendance sessions here."
            />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Date & Period</th>
                      <th className="px-4 py-3">Subject / Event</th>
                      <th className="px-4 py-3">Class & Sem</th>
                      <th className="px-4 py-3">Paper Type</th>
                      <th className="px-4 py-3 text-right">P / OD / A / L</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {sessions.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 tabular-nums">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{s.sessionDate}</p>
                          <p className="text-xs text-slate-500">{s.periodInfo}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{s.subject}</p>
                          <p className="text-xs text-slate-500">{s.sessionType} · {s.creatorName}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                          {s.classSection} ({s.academicYear}{s.semester ? ` · Sem ${s.semester}` : ''})
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">{s.paperType}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="text-emerald-600 dark:text-emerald-400">{s.presentCount}</span> /{' '}
                          <span className="text-indigo-600 dark:text-indigo-400">{s.odCount ?? 0}</span> /{' '}
                          <span className="text-rose-600 dark:text-rose-400">{s.absentCount}</span> /{' '}
                          <span className="text-teal-600 dark:text-teal-400">{s.leaveCount}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => inspectSession(s.id)}
                            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            Review List
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedSessionId && sessionEntries.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Saved Attendance List</h3>
                <button type="button" onClick={() => setSelectedSessionId(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">
                  Close
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2">Student</th>
                      <th className="px-4 py-2">Roll Number (Student ID)</th>
                      <th className="px-4 py-2">Status</th>
                      {canEditEntriesAndReview && <th className="px-4 py-2 text-right">Authorised Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {sessionEntries.map((ent) => (
                      <tr key={ent.id}>
                        <td className="px-4 py-2 font-medium">{ent.displayName || ent.fullName}</td>
                        <td className="px-4 py-2 font-mono text-xs">{ent.rollNumber ?? 'Not stored'}</td>
                        <td className="px-4 py-2"><StatusIndicator status={ent.status} /></td>
                        {canEditEntriesAndReview && (
                          <td className="px-4 py-2 text-right space-x-1.5 whitespace-nowrap">
                            {(['Present', 'OD', 'Absent', 'Leave'] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={ent.status === st}
                                onClick={() => updateSavedEntry(ent.id, st)}
                                className="text-xs px-2 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {st}
                              </button>
                            ))}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: INDIVIDUAL REPORT */}
      {tab === 'individual' && !isReadOnlyAdmin && (
        <div className="space-y-6">
          {isStaffViewer && (
            <form
              onSubmit={handleIndividualSearch}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Individual Attendance Report</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enter an exact student roll number to inspect academic attendance across your authorised department.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 max-w-xl">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Enter Student Roll Number"
                    value={rollSearchInput}
                    onChange={(e) => setRollSearchInput(e.target.value)}
                    placeholder="Enter student roll number (e.g. BCA-002)"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-teal-600 text-white hover:bg-teal-700 transition cursor-pointer shrink-0"
                >
                  <Search className="w-4 h-4" />
                  Search
                </button>
              </div>
              {indivSearchError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {indivSearchError}
                </p>
              )}
            </form>
          )}

          {loading ? (
            <LoadingState />
          ) : !indivReport ? (
            isStaffViewer && !indivSearchError ? (
              <EmptyState
                title="Search by student roll number"
                description="Enter a student's exact roll number above and click Search to view their attendance report."
              />
            ) : null
          ) : (
            <>
              {indivReport.student && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        {indivReport.student.fullName}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                        Roll Number: {indivReport.student.rollNumber}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {indivReport.student.isDemoExpansion && (
                        <span className="text-[11px] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          Demo Roster Record
                        </span>
                      )}
                      <StatusIndicator status={indivReport.student.academicStatus ?? 'Active'} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Programme</span>
                      <span className="font-medium text-slate-900 dark:text-white">{indivReport.student.programme ?? '—'}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Department</span>
                      <span className="font-medium text-slate-900 dark:text-white">{indivReport.student.department ?? indivReport.student.programme ?? '—'}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Class</span>
                      <span className="font-medium text-slate-900 dark:text-white">{indivReport.student.classSection}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Section</span>
                      <span className="font-medium text-slate-900 dark:text-white">{indivReport.student.section ?? indivReport.student.classSection}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Academic Year</span>
                      <span className="font-medium text-slate-900 dark:text-white">{indivReport.student.academicYear}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400">Semester</span>
                      <span className="font-medium text-slate-900 dark:text-white">Semester {indivReport.student.semester ?? '—'}</span>
                    </div>
                  </div>
                </div>
              )}

              {indivReport.belowThresholdWarning && indivReport.shortageMessages && indivReport.shortageMessages.length > 0 && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Attendance Shortage Warning (Below 75% Requirement)</span>
                  </div>
                  <ul className="list-disc pl-6 text-xs space-y-0.5">
                    {indivReport.shortageMessages.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  ...(indivReport.overallSummary ? [{ title: 'Overall Attendance', summary: indivReport.overallSummary }] : []),
                  { title: 'Theory Papers (Separate)', summary: indivReport.theorySummary },
                  { title: 'Practical Papers (Separate)', summary: indivReport.practicalSummary },
                ].map((box) => (
                  <div key={box.title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{box.title}</h3>
                      <StatusIndicator status={box.summary.eligibility.status} />
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {box.summary.eligibility.percentage !== null ? `${box.summary.eligibility.percentage}%` : 'No sessions recorded'}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      Conducted: <strong>{box.summary.countableTotal}</strong> · Attended (P+OD): <strong>{box.summary.attended ?? box.summary.present}</strong> · Absent: <strong>{box.summary.absent}</strong> · Leave: {box.summary.leave}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{box.summary.eligibility.detail}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Subject-wise Attendance Breakdown</h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Event sessions attended: {indivReport.eventCount} · Preserved legacy rows: {indivReport.legacyAttendanceRowsPreserved}
                  </span>
                </div>
                {indivReport.subjects.length === 0 ? (
                  <EmptyState
                    title="No attendance records available"
                    description="No subject-wise attendance sessions have been recorded for this student yet."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5">Subject Name</th>
                          <th className="px-4 py-2.5">Subject Code</th>
                          <th className="px-4 py-2.5">Paper Type</th>
                          <th className="px-4 py-2.5 text-right">Conducted</th>
                          <th className="px-4 py-2.5 text-right">Attended</th>
                          <th className="px-4 py-2.5 text-right">Absent</th>
                          <th className="px-4 py-2.5 text-right">Percentage</th>
                          <th className="px-4 py-2.5">Eligibility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {indivReport.subjects.map((sub) => {
                          const attended = sub.attended ?? (sub.present + (sub.od ?? 0));
                          const conducted = sub.conducted ?? (attended + sub.absent);
                          return (
                            <tr key={`${sub.subject}-${sub.paperType}`}>
                              <td className="px-4 py-2.5 font-medium">{sub.subject}</td>
                              <td className="px-4 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400">{sub.subjectCode ?? '—'}</td>
                              <td className="px-4 py-2.5 text-xs">{sub.paperType}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{conducted}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{attended}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{sub.absent}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums font-semibold">
                                {sub.eligibility.percentage !== null ? `${sub.eligibility.percentage}%` : '—'}
                              </td>
                              <td className="px-4 py-2.5"><StatusIndicator status={sub.eligibility.status} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Date-wise Attendance History</h3>
                {indivReport.history.length === 0 ? (
                  <p className="text-sm text-slate-500">No session history recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Subject</th>
                          <th className="px-4 py-2.5">Paper / Period</th>
                          <th className="px-4 py-2.5">Status</th>
                          {user.baseRole === 'Student' && <th className="px-4 py-2.5 text-right">Correction</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {indivReport.history.map((h) => (
                          <tr key={h.entryId}>
                            <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{h.sessionDate}</td>
                            <td className="px-4 py-2.5 font-medium">{h.subject}</td>
                            <td className="px-4 py-2.5 text-xs text-slate-500">{h.paperType} · {h.periodInfo}</td>
                            <td className="px-4 py-2.5"><StatusIndicator status={h.status} /></td>
                            {user.baseRole === 'Student' && (
                              <td className="px-4 py-2.5 text-right">
                                {h.status === 'Absent' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCorrEntryId(h.entryId);
                                      setTab('corrections');
                                    }}
                                    className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                  >
                                    Request Correction
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: CLASS ATTENDANCE REPORT (SINGLE CLASS AT A TIME) */}
      {tab === 'class' && isStaffViewer && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
              <AcademicCategorySelect
                ariaLabel="Class Report Category"
                value={reportCategory}
                onChange={(nextCat) => {
                  setReportCategory(nextCat);
                  setReportProgramme('');
                  setReportClass('');
                  setReportSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
              <ProgrammeSelect
                ariaLabel="Class Report Programme"
                category={reportCategory}
                value={reportProgramme}
                onChange={(nextProg) => {
                  setReportProgramme(nextProg);
                  setReportClass('');
                  setReportSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section (One class)</label>
              <SectionSelect
                ariaLabel="Class Report Section"
                category={reportCategory}
                programme={reportProgramme}
                value={reportClass}
                onChange={setReportClass}
                configs={configs}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject (Optional)</label>
              <SubjectSelect
                mode="filter"
                ariaLabel="Class Report Subject"
                category={reportCategory}
                programme={reportProgramme}
                value={reportSubject}
                onChange={setReportSubject}
                configs={configs}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">From Date</label>
              <input type="date" value={reportStart} onChange={(e) => setReportStart(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">To Date</label>
              <input type="date" value={reportEnd} onChange={(e) => setReportEnd(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <button type="button" onClick={loadTab} className="px-4 py-2 text-sm font-medium rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
              Apply Filter
            </button>
          </div>

          {!reportClass && !loading && (
            <EmptyState
              title="Select a programme and section"
              description="Choose a programme category, programme, and section to view the class attendance report."
            />
          )}

          {loading ? (
            <LoadingState />
          ) : classReport ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Class Report: <strong className="text-slate-900 dark:text-white">{classReport.classSection}</strong>
                  {typeof classReport.shortageCount === 'number' && classReport.shortageCount > 0 && (
                    <span className="ml-2 px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-semibold">
                      {classReport.shortageCount} student(s) below 75%
                    </span>
                  )}
                </span>
                <span className="tabular-nums">{classReport.sessionsCount} session(s) matching filters</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Roll Number (Student ID)</th>
                      <th className="px-4 py-2.5">Theory % & Eligibility</th>
                      <th className="px-4 py-2.5">Practical % & Eligibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {classReport.rows.map((r) => (
                      <tr key={r.rosterId} className={r.hasShortage ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''}>
                        <td className="px-4 py-2.5 font-medium">
                          <span>{r.displayName || r.fullName}</span>
                          {r.hasShortage && (
                            <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300 font-semibold">
                              &lt; 75% Shortage
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs">{r.rollNumber}</td>
                        <td className="px-4 py-2.5 text-xs tabular-nums">
                          <span className="font-semibold mr-2">
                            {r.theory.eligibility.percentage !== null ? `${r.theory.eligibility.percentage}%` : 'No sessions'}
                          </span>
                          <StatusIndicator status={r.theory.eligibility.status} />
                        </td>
                        <td className="px-4 py-2.5 text-xs tabular-nums">
                          <span className="font-semibold mr-2">
                            {r.practical.eligibility.percentage !== null ? `${r.practical.eligibility.percentage}%` : 'No sessions'}
                          </span>
                          <StatusIndicator status={r.practical.eligibility.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* TAB 4: ROLE-BASED TOP 10 ATTENDANCE LEADERBOARD & SHORTAGE MONITORING */}
      {tab === 'leaderboard' && !isReadOnlyAdmin && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isReadOnlyAdmin
                  ? 'Programme-Level Top 10 Attendance Leaderboard'
                  : 'Section Attendance Top 10 Leaderboard & Shortage Monitor'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isReadOnlyAdmin
                  ? 'Combined programme-wide Top 10 ranking (Present + OD divided by Present + OD + Absent). Filtered by Category, Programme, Year, and Semester.'
                  : 'Section-scoped Top 10 ranking and < 75% attendance shortage alerts. Attended = Present + OD.'}
              </p>
            </div>

            {isReadOnlyAdmin ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Category</label>
                  <AcademicCategorySelect
                    ariaLabel="Leaderboard Academic Category"
                    value={lbCategory}
                    onChange={(nextCat) => {
                      setLbCategory(nextCat);
                      setLbProgramme('');
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                  <ProgrammeSelect
                    ariaLabel="Leaderboard Programme"
                    category={lbCategory}
                    value={lbProgramme}
                    onChange={setLbProgramme}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
                  <select
                    value={lbYear}
                    onChange={(e) => setLbYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
                  <select
                    value={lbSemester}
                    onChange={(e) => setLbSemester(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {SEMESTERS.map((s) => <option key={s} value={s}>Semester {s}</option>)}
                  </select>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
                  <AcademicCategorySelect
                    ariaLabel="Leaderboard Category"
                    value={lbCategory}
                    onChange={(nextCat) => {
                      setLbCategory(nextCat);
                      setLbProgramme('');
                      setLbClass('');
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                  <ProgrammeSelect
                    ariaLabel="Leaderboard Programme"
                    category={lbCategory}
                    value={lbProgramme}
                    onChange={(nextProg) => {
                      setLbProgramme(nextProg);
                      setLbClass('');
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
                  <SectionSelect
                    ariaLabel="Leaderboard Section"
                    category={lbCategory}
                    programme={lbProgramme}
                    value={lbClass}
                    onChange={setLbClass}
                    configs={configs}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
                  <select
                    aria-label="Leaderboard Academic Year"
                    value={lbYear}
                    onChange={(e) => {
                      const nextYear = e.target.value;
                      setLbYear(nextYear);
                      const validSems = getSemestersForYear(lbCategory || 'UG Self-Finance', nextYear);
                      if (validSems.length > 0 && !validSems.includes(lbSemester)) {
                        setLbSemester(validSems[0]);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
                  <select
                    aria-label="Leaderboard Semester"
                    value={lbSemester}
                    onChange={(e) => setLbSemester(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(getSemestersForYear(lbCategory || 'UG Self-Finance', lbYear).length > 0
                      ? getSemestersForYear(lbCategory || 'UG Self-Finance', lbYear)
                      : [...SEMESTERS]
                    ).map((s: string) => <option key={s} value={s}>Semester {s}</option>)}
                  </select>
                </div>
              </div>
            )}
          </div>

          {!loading && !leaderboard && (
            <EmptyState
              title="Select programme criteria"
              description="Choose a valid programme category, programme, and section to view the attendance leaderboard."
            />
          )}

          {loading ? (
            <LoadingState />
          ) : leaderboard ? (
            <div className="space-y-4">
              {typeof leaderboard.totalClassStudents === 'number' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                    <span className="block text-slate-500 dark:text-slate-400">Class Roster</span>
                    <span className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white">{leaderboard.totalClassStudents}</span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                    <span className="block text-slate-500 dark:text-slate-400">Eligible (≥ 75%)</span>
                    <span className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{leaderboard.eligibleCount ?? leaderboard.totalEvaluated}</span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                    <span className="block text-slate-500 dark:text-slate-400">Excluded (&lt; 75%)</span>
                    <span className="text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-400">{leaderboard.excludedBelowThresholdCount ?? 0}</span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                    <span className="block text-slate-500 dark:text-slate-400">Top Qualifying Shown</span>
                    <span className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white">{leaderboard.entries.length}</span>
                  </div>
                </div>
              )}

              {!isReadOnlyAdmin && leaderboard.shortages && leaderboard.shortages.length > 0 && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/30 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Attendance Shortage Alerts (&lt; 75% in Overall, Theory, or Practical)</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    {leaderboard.shortages.map((sh) => (
                      <div key={sh.rosterId} className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {sh.displayName} <span className="font-mono text-slate-500">({sh.rollNumber})</span>
                          </p>
                          <p className="text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                            Overall: <strong>{sh.percentage !== null && sh.percentage !== undefined ? `${sh.percentage}%` : '—'}</strong> · Theory: <strong>{sh.theoryPercentage !== null ? `${sh.theoryPercentage}%` : '—'}</strong> · Practical: <strong>{sh.practicalPercentage !== null ? `${sh.practicalPercentage}%` : '—'}</strong>
                          </p>
                        </div>
                        <StatusIndicator status={sh.theoryPercentage !== null && sh.theoryPercentage < 75 ? sh.theoryStatus : sh.practicalStatus} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {leaderboard.entries.length === 0 ? (
                  <EmptyState
                    title="No qualifying leaderboard records"
                    description="No eligible students meet the 75% minimum attendance requirement for this academic group."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5">Rank</th>
                          <th className="px-4 py-2.5">Student Name</th>
                          <th className="px-4 py-2.5">Roll Number</th>
                          <th className="px-4 py-2.5">{isReadOnlyAdmin ? 'Scope / Record Type' : 'Section'}</th>
                          <th className="px-4 py-2.5 text-right">Theory %</th>
                          <th className="px-4 py-2.5 text-right">Practical %</th>
                          <th className="px-4 py-2.5 text-right">Attended (P+OD) / Total</th>
                          <th className="px-4 py-2.5 text-right">Overall %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {leaderboard.entries.map((entry) => (
                          <tr key={entry.rosterId} className={entry.hasShortage ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''}>
                            <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                              {entry.percentage !== null ? `#${entry.rank}` : 'Pending'}
                            </td>
                            <td className="px-4 py-2.5 font-medium">
                              <span>{entry.displayName}</span>
                              {entry.hasShortage && (
                                <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300 font-semibold">
                                  &lt; 75%
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs">{entry.rollNumber}</td>
                            <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                              {entry.classSection ?? entry.scopeBadge}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                              {entry.theoryPercentage !== null ? `${entry.theoryPercentage}%` : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                              {entry.practicalPercentage !== null ? `${entry.practicalPercentage}%` : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                              {entry.attended} / {entry.totalCountable}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                              {entry.percentage !== null ? `${entry.percentage}%` : 'No sessions'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* TAB 5: CORRECTION REQUESTS */}
      {tab === 'corrections' && (
        <div className="space-y-6">
          {user.baseRole === 'Student' && (
            <form onSubmit={handleCorrectionSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Submit Attendance Correction Request</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Attendance Entry ID (or select from Individual Report)</label>
                  <input
                    type="text"
                    value={corrEntryId}
                    onChange={(e) => setCorrEntryId(e.target.value)}
                    placeholder="Select from Individual Report history"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Requested Status</label>
                  <select value={corrStatus} onChange={(e) => setCorrStatus(e.target.value as 'Present' | 'OD' | 'Leave')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="Present">Present</option>
                    <option value="OD">OD</option>
                    <option value="Leave">Leave</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason for Correction</label>
                <textarea value={corrReason} onChange={(e) => setCorrReason(e.target.value)} rows={2} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" placeholder="Explain why this attendance mark should be corrected..." />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{corrEvidence ? `Attached: ${corrEvidence.name}` : 'Upload Supporting Evidence (Optional)'}</span>
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      if (e.target.files?.length) {
                        const uploaded = await uploadFiles(e.target.files);
                        if (uploaded[0]) setCorrEvidence({ url: uploaded[0].url, name: uploaded[0].name });
                      }
                    }}
                  />
                </label>
                <button type="submit" className="px-4 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
                  Submit Correction Request
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <LoadingState />
          ) : corrections.length === 0 ? (
            <EmptyState
              title="No attendance correction requests"
              description="Submitted student correction requests and their review decisions will appear here with full audit history."
            />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Session</th>
                      <th className="px-4 py-2.5">Change Requested</th>
                      <th className="px-4 py-2.5">Reason & Evidence</th>
                      <th className="px-4 py-2.5">Status</th>
                      {canEditEntriesAndReview && <th className="px-4 py-2.5 text-right">Review</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {corrections.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium">{c.studentName}</p>
                          <p className="text-xs font-mono text-slate-500">{c.rollNumber}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{c.subject} ({c.paperType})</p>
                          <p className="text-slate-500 tabular-nums">{c.sessionDate} · {c.classSection}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">{c.originalStatus} → <strong>{c.requestedStatus}</strong></td>
                        <td className="px-4 py-3 text-xs max-w-xs">
                          <p>{c.reason}</p>
                          {c.evidenceUrl && (
                            <a href={c.evidenceUrl} target="_blank" rel="noreferrer" className="text-teal-700 dark:text-teal-400 underline">
                              {c.evidenceName ?? 'View Evidence'}
                            </a>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusIndicator status={c.status} />
                          {c.reviewerName && <p className="text-[11px] text-slate-500 mt-1">By {c.reviewerName}</p>}
                        </td>
                        {canEditEntriesAndReview && (
                          <td className="px-4 py-3 text-right space-y-1.5">
                            {c.status === 'Pending' && c.studentUserId !== user.id && (
                              <div className="flex flex-col items-end gap-1.5">
                                <input
                                  type="text"
                                  value={corrReviewNotes[c.id] ?? ''}
                                  onChange={(e) => setCorrReviewNotes((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                  placeholder="Optional reviewer note"
                                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-44"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleReviewCorrection(c.id, 'Approved')}
                                    className="px-2.5 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReviewCorrection(c.id, 'Rejected')}
                                    className="px-2.5 py-1 text-xs rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </div>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
