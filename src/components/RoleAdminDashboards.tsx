import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BedDouble,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  ClockAlert,
  DoorOpen,
  FileCheck2,
  Landmark,
  Layers,
  Megaphone,
  MessageSquareWarning,
  PackageSearch,
  Settings,
  Shield,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import type { AuthUser } from '../shared/types';
import { AcademicCategorySelect, ProgrammeSelect } from './ProgrammeOptions';

export interface SuperAdminDashboardPayload {
  kind: 'super-admin';
  systemOverview: {
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    legacyUsersCount: number;
    approvedStudents: number;
    facultyMembers: number;
    regularStaff: number;
    departmentsCount: number;
    activeDesignationsCount: number;
    totalAuditLogs: number;
    totalActivityLogs: number;
  };
  roleBreakdown: Array<{ role: string; activeCount: number; totalCount: number }>;
  departmentBreakdown: Array<{ department: string; usersCount: number; rosterStudentsCount: number }>;
  classBreakdown: Array<{ department: string; academicYear: string; classSection: string; count: number }>;
  moduleOversight: Array<{ module: string; label: string; count: number }>;
  pendingAdminActions: Array<{ id: string; label: string; count: number; targetModule: string; detail: string }>;
  recentAuditLogs: Array<{
    id: number;
    userName: string;
    userRole: string;
    action: string;
    module: string;
    entityId: string;
    createdAt: string;
  }>;
  recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    targetModule: string;
    isRead: boolean;
    createdAt: string;
  }>;
  settings: Record<string, string>;
}

export interface CampusAdminDashboardPayload {
  kind: 'campus-admin';
  campusOverview: {
    totalRoomsAndLabs: number;
    availableRoomsAndLabs: number;
    roomBookingsPending: number;
    roomBookingsApproved: number;
    totalHalls: number;
    hallBookingsPending: number;
    hallBookingsApproved: number;
    gatePassesTotal: number;
    gatePassesPending: number;
    gatePassesApproved: number;
    gatePassesDeparted: number;
    gatePassesReturned: number;
    eventsCount: number;
    generalInfoCount: number;
    complaintsTotal: number;
    complaintsOpen: number;
    complaintsResolved: number;
    lostFoundTotal: number;
    lostFoundOpen: number;
    lostFoundRecovered: number;
    libraryBooksTotal: number;
    libraryCopiesAvailable: number;
    libraryCurrentlyIssued: number;
    libraryOverdue: number;
    hostelRoomsTotal: number;
    hostelResidentsCount: number;
    hostelOutingsActive: number;
  };
  pendingOperationalTasks: Array<{ id: string; label: string; count: number; targetModule: string; detail: string }>;
  recentEventsInfo: Array<{
    id: string;
    category: string;
    announcementType: string;
    title: string;
    eventName: string | null;
    startDate: string | null;
    targetAudience: string | null;
    publisherName: string;
    createdAt: string;
  }>;
  recentCampusActivity: Array<{
    id: number;
    userName: string;
    userRole: string;
    action: string;
    module: string;
    createdAt: string;
  }>;
  recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    targetModule: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

export interface HodDashboardPayload {
  kind: 'hod';
  department: string;
  deptOverview: {
    deptStudentsCount: number;
    deptRosterIncomplete: number;
    deptFacultyCount: number;
    deptRegularStaffCount: number;
    deptAttendanceSessions: number;
    deptTheorySessions: number;
    deptPracticalSessions: number;
    deptAttendanceEntries: number;
    deptPresentEntries: number;
    deptPendingCorrections: number;
    deptTimetableCount: number;
    deptActiveLatecomers: number;
    deptPendingOd: number;
    deptPendingLeave: number;
    deptPendingGatePass: number;
    deptUpdatesCount: number;
    deptAssignmentsCount: number;
    deptMaterialsCount: number;
  };
  deptClasses: Array<{ academicYear: string; classSection: string; count: number }>;
  deptPendingItems: Array<{ id: string; label: string; count: number; targetModule: string; detail: string }>;
  deptTimetablePreview: Array<{
    id: string;
    title: string;
    academicYear: string;
    classSection: string;
    category: string;
    activityType: string;
    dayOfWeek: string | null;
    eventDate: string | null;
    startTime: string;
    endTime: string;
    venue: string;
    facultyName: string;
  }>;
  recentDeptUpdates: Array<{
    id: string;
    title: string;
    targetYear: string;
    targetClass: string;
    authorName: string;
    createdAt: string;
  }>;
  deptRecentAudit: Array<{
    id: number;
    userName: string;
    action: string;
    module: string;
    createdAt: string;
  }>;
  recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    targetModule: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

export type RoleDashboardPayload =
  | SuperAdminDashboardPayload
  | CampusAdminDashboardPayload
  | HodDashboardPayload;

interface DepartmentOverviewPayload {
  selectedDepartment: string;
  departments: string[];
  departmentSummaries: Array<{
    department: string;
    activeStaffCount: number;
    approvedStudentsCount: number;
    attendanceSessionsCount: number;
    timetableRecordsCount: number;
  }>;
  overview: {
    activeStaffCount: number;
    hodCount: number;
    facultyCount: number;
    otherStaffCount: number;
    approvedStudentsCount: number;
    hostelResidentsCount: number;
    attendanceSessionsCount: number;
    timetableRecordsCount: number;
    pendingOdCount: number;
    pendingLeaveCount: number;
    activeLatecomersCount: number;
    pendingGatePassesCount: number;
    departmentUpdatesCount: number;
    assignmentsCount: number;
    studyMaterialsCount: number;
  };
  staffList: Array<{
    id: string;
    loginId: string;
    displayName: string;
    baseRole: string;
    officialDesignation: string;
    department: string;
  }>;
  sections: Array<{
    academicYear: string;
    semester: string;
    classSection: string;
    studentCount: number;
  }>;
}

function DepartmentOverviewPanel({ onNavigate }: { onNavigate: (mod: string) => void }) {
  const [selectedCategory, setSelectedCategory] = useState('UG Self-Finance');
  const [selectedDept, setSelectedDept] = useState('B.C.A');
  const [overviewData, setOverviewData] = useState<DepartmentOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DepartmentOverviewPayload>(`/api/admin/department-overview?department=${encodeURIComponent(selectedDept)}`)
      .then((res) => {
        if (active) setOverviewData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDept]);

  const ov = overviewData?.overview;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Department-Wise Institutional Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live database oversight across academic departments and programmes (read-only academic supervision)
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <AcademicCategorySelect
            mode="filter"
            ariaLabel="Select Programme Category Overview"
            value={selectedCategory}
            onChange={(nextCat) => {
              setSelectedCategory(nextCat);
              setSelectedDept(nextCat === 'Administration' ? 'Administration' : 'ALL');
            }}
            includeAdministration
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 min-w-[190px]"
          />
          <ProgrammeSelect
            mode="filter"
            ariaLabel="Select Department or Programme Overview"
            category={selectedCategory}
            value={selectedDept}
            onChange={setSelectedDept}
            includeLegacyValue={selectedDept}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 min-w-[230px] disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      {loading && !ov ? (
        <p className="text-xs text-slate-500 py-4">Loading department overview...</p>
      ) : ov && overviewData ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Active Staff</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">{ov.activeStaffCount}</p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {ov.hodCount} HOD · {ov.facultyCount} Faculty
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Approved Students</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">{ov.approvedStudentsCount}</p>
              <p className="text-[11px] text-slate-500 tabular-nums">{ov.hostelResidentsCount} hostel resident(s)</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Attendance Sessions</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">{ov.attendanceSessionsCount}</p>
              <button type="button" onClick={() => onNavigate('attendance')} className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                Inspect (Read-Only)
              </button>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Timetable Records</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">{ov.timetableRecordsCount}</p>
              <button type="button" onClick={() => onNavigate('timetable')} className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                View Schedule
              </button>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Pending OD / Leave</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {ov.pendingOdCount + ov.pendingLeaveCount}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {ov.pendingOdCount} OD · {ov.pendingLeaveCount} Leave
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Latecomers & Passes</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                {ov.activeLatecomersCount + ov.pendingGatePassesCount}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {ov.activeLatecomersCount} late · {ov.pendingGatePassesCount} pass
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Staff in Scope ({overviewData.staffList.length})
              </p>
              {overviewData.staffList.length === 0 ? (
                <p className="text-xs text-slate-500">No active staff assigned to this filter.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                  {overviewData.staffList.map((st) => (
                    <div key={st.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-white truncate">{st.displayName}</p>
                        <p className="text-slate-500 truncate">{st.officialDesignation} · {st.department}</p>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">{st.loginId}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Active Cohorts & Sections
              </p>
              {overviewData.sections.length === 0 ? (
                <p className="text-xs text-slate-500">No student cohorts enrolled in this selection yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {overviewData.sections.map((sec, idx) => (
                    <span
                      key={idx}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 tabular-nums"
                    >
                      {sec.academicYear} · Sem {sec.semester} · <strong>{sec.classSection}</strong> ({sec.studentCount})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

// ==========================================
// 1. SUPER ADMIN DASHBOARD (INSTITUTION-WIDE SYSTEM ADMINISTRATION)
// ==========================================

export function SuperAdminDashboard({
  user,
  data,
  onNavigate,
}: {
  user: AuthUser;
  data: SuperAdminDashboardPayload;
  onNavigate: (mod: string) => void;
}) {
  const s = data.systemOverview;
  const totalPendingAdmin = data.pendingAdminActions.reduce((acc, item) => acc + item.count, 0);

  const quickActions = [
    { id: 'roster-users', label: 'User Accounts & Roles', desc: 'Create, activate/deactivate, assign roles & permissions', icon: UserCog },
    { id: 'settings', label: 'Institutional Settings', desc: 'Configure institution name, campus & academic year', icon: Settings },
    { id: 'reports', label: 'Institution Reports', desc: 'Global analytics across all departments & modules', icon: BarChart3 },
    { id: 'audit', label: 'Global Audit & Activity Logs', desc: 'System-wide immutable audit & user activity trail', icon: ShieldCheck },
    { id: 'classroom-lab', label: 'Campus Infrastructure', desc: '8 campus blocks, classrooms, labs & hall oversight', icon: Building2 },
    { id: 'notifications', label: 'System Notifications', desc: 'Administrative alerts & priority action feed', icon: Bell },
  ];

  return (
    <div className="space-y-6">
      {/* Institution-Wide System Administration Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#091B3A] via-[#0D2E54] to-[#0D6E7A] text-white p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-teal-200">
              {data.settings.institutionName ?? 'SDNB Vaishnav College for Women'} · {data.settings.campusLocation ?? 'Chromepet, Chennai'} · Academic Year {data.settings.academicYearLabel ?? 'Not set'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Institution System Administration
            </h1>
            <p className="text-sm text-slate-200">
              Welcome, {user.displayName || user.fullName}. Full institutional governance across user accounts, base roles, permissions, departments, module oversight, and system-wide audit trails.
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl px-4 py-3.5 min-w-[240px] shrink-0">
            <p className="text-sm font-semibold text-white">{user.displayName || user.fullName}</p>
            <p className="text-xs text-teal-200 mt-0.5">Super Admin · Global Authority</p>
            <p className="text-xs text-slate-200 mt-1 border-t border-white/10 pt-1">
              {s.activeUsers} active accounts · {s.departmentsCount} departments
            </p>
          </div>
        </div>
      </section>

      {/* Four System-Level Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>System User Accounts</span>
            <UserCog className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{s.totalUsers}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {s.activeUsers} active · {s.inactiveUsers} deactivated · {s.legacyUsersCount} legacy
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Roster, Faculty & Staff</span>
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{s.approvedStudents}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {s.facultyMembers} faculty · {s.regularStaff} regular staff · {s.activeDesignationsCount} designations
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pending Admin Queue</span>
            <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{totalPendingAdmin}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Roster gaps, approvals, corrections & complaints
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Audit & Activity Trail</span>
            <Shield className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{s.totalAuditLogs}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Audit records · {s.totalActivityLogs} user activity events
          </p>
        </div>
      </section>

      {/* Administrative Controls & Pending Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">System Administration Controls</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Super Admin exclusive & global tools</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0B1F3F]/10 dark:bg-teal-500/15 text-[#0B1F3F] dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 shrink-0" />
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Pending Administrative Actions</h2>
            <span className="text-xs text-slate-500">Live counts</span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.pendingAdminActions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => onNavigate(act.targetModule)}
                className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{act.label}</p>
                  <p className="text-xs text-slate-500 truncate">{act.detail}</p>
                </div>
                <span className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded ${act.count > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                  {act.count}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Role Distribution, Departments & Class Structure */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Base Role Account Distribution (10 Roles)</h2>
            <button type="button" onClick={() => onNavigate('roster-users')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Manage Roles & Permissions
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {data.roleBreakdown.map((rb) => (
              <div key={rb.role} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{rb.role}</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {rb.activeCount} active / {rb.totalCount}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Departments & Class Structure</h2>
            <button type="button" onClick={() => onNavigate('settings')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Institutional Config
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {data.departmentBreakdown.map((d) => (
              <div key={d.department} className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">{d.department}</p>
                <p className="text-slate-500 mt-0.5 tabular-nums">
                  {d.usersCount} user accounts · {d.rosterStudentsCount} roster students
                </p>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Class & Academic Year Breakdown (Approved Roster)</p>
            <div className="flex flex-wrap gap-2">
              {data.classBreakdown.map((c, idx) => (
                <span key={idx} className="text-xs px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 tabular-nums">
                  {c.department} · {c.academicYear} · {c.classSection}: <strong>{c.count}</strong>
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Global Module Oversight + Recent System Audit & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Global Module Oversight</h2>
            <button type="button" onClick={() => onNavigate('reports')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Full Analytics
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {data.moduleOversight.map((m) => (
              <button
                key={m.module}
                type="button"
                onClick={() => onNavigate(m.module)}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 text-left transition-colors cursor-pointer"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{m.label}</p>
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">{m.count}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Recent System Audit Logs & Alerts</h2>
            <button type="button" onClick={() => onNavigate('audit')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              View All Logs
            </button>
          </div>
          {data.recentAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No system audit logs recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.recentAuditLogs.map((log) => (
                <div key={log.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      <span className="font-mono text-teal-700 dark:text-teal-400">{log.action}</span> · {log.userName}
                    </p>
                    <p className="text-slate-500 truncate">{log.module} ({log.userRole})</p>
                  </div>
                  <span className="font-mono text-slate-400 shrink-0">{formatDateTime(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}

          {data.recentNotifications.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">Important System Notifications</p>
              <div className="space-y-1.5">
                {data.recentNotifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onNavigate(n.targetModule || 'notifications')}
                    className="w-full text-left text-xs p-2 rounded border border-slate-200 dark:border-slate-800 hover:border-teal-500 cursor-pointer"
                  >
                    <p className="font-medium text-slate-900 dark:text-white">{n.title}</p>
                    <p className="text-slate-500 truncate">{n.message}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Department-Wise Institutional Overview Selector */}
      <DepartmentOverviewPanel onNavigate={onNavigate} />
    </div>
  );
}

// ==========================================
// 2. CAMPUS ADMINISTRATOR DASHBOARD (CAMPUS OPERATIONS ADMINISTRATION)
// ==========================================

export function CampusAdminDashboard({
  user,
  data,
  onNavigate,
}: {
  user: AuthUser;
  data: CampusAdminDashboardPayload;
  onNavigate: (mod: string) => void;
}) {
  const c = data.campusOverview;

  const operationalQuickActions = [
    { id: 'classroom-lab', label: 'Classroom & Lab Management', desc: '8 campus blocks, rooms & lab availability', icon: Building2 },
    { id: 'hall-booking', label: 'Hall Booking', desc: 'Main Auditorium, seminar halls, conference room & preview theatre', icon: Landmark },
    { id: 'gate-pass', label: 'Gate Pass Oversight', desc: 'Requests, approvals & exit/return records', icon: DoorOpen },
    { id: 'events-info', label: 'Events & Info', desc: 'Publish campus-wide events & general info', icon: CalendarPlus },
    { id: 'complaints-feedback', label: 'Complaints & Feedback', desc: 'Campus grievances, maintenance & feedback', icon: MessageSquareWarning },
    { id: 'lost-found', label: 'Lost & Found', desc: 'Missing & recovered campus property', icon: PackageSearch },
    { id: 'library', label: 'Library Management', desc: 'Catalog status & borrowing overview', icon: BookOpen },
    { id: 'hostel', label: 'Hostel Management', desc: 'Hostel rooms, residents & outing records', icon: BedDouble },
    { id: 'reports', label: 'Campus Reports & Analytics', desc: 'Operational analytics across campus modules', icon: BarChart3 },
    { id: 'audit', label: 'Campus Audit & Activity Logs', desc: 'Operational activity & audit trail', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-6">
      {/* Campus Operations Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#091B3A] via-[#0D2E54] to-[#0D6E7A] text-white p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-teal-200">
              SDNB Vaishnav College for Women · Chromepet, Chennai · Campus Operations Control
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Campus Operations Administration
            </h1>
            <p className="text-sm text-slate-200">
              Welcome, {user.displayName || user.fullName}. Operational command across campus facilities, hall bookings, gate movement, campus announcements, student services, library, and hostel operations.
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl px-4 py-3.5 min-w-[240px] shrink-0">
            <p className="text-sm font-semibold text-white">{user.displayName || user.fullName}</p>
            <p className="text-xs text-teal-200 mt-0.5">Campus Administrator · Operational Scope</p>
            <p className="text-xs text-slate-200 mt-1 border-t border-white/10 pt-1">
              {c.availableRoomsAndLabs}/{c.totalRoomsAndLabs} rooms available · {c.totalHalls} halls
            </p>
          </div>
        </div>
      </section>

      {/* Four Campus-Operational Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Rooms, Labs & Halls</span>
            <Building2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {c.availableRoomsAndLabs} / {c.totalRoomsAndLabs}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {c.totalHalls} halls · {c.roomBookingsPending + c.hallBookingsPending} pending bookings
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Gate Pass Movement</span>
            <DoorOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{c.gatePassesTotal}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {c.gatePassesPending} pending · {c.gatePassesDeparted} departed · {c.gatePassesReturned} returned
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Complaints & Lost/Found</span>
            <MessageSquareWarning className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {c.complaintsOpen + c.lostFoundOpen}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {c.complaintsOpen} open complaints · {c.lostFoundOpen} open lost & found
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Library & Hostel Operations</span>
            <BedDouble className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {c.libraryBooksTotal} / {c.hostelRoomsTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {c.libraryBooksTotal} books catalogued · {c.hostelRoomsTotal} hostel rooms
          </p>
        </div>
      </section>

      {/* Operational Quick Actions + Pending Operational Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Campus Operational Controls</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Operational modules</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {operationalQuickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0B1F3F]/10 dark:bg-teal-500/15 text-[#0B1F3F] dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 shrink-0" />
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Pending Operational Tasks</h2>
            <span className="text-xs text-slate-500">Live queue</span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.pendingOperationalTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onNavigate(task.targetModule)}
                className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{task.label}</p>
                  <p className="text-xs text-slate-500 truncate">{task.detail}</p>
                </div>
                <span className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded ${task.count > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                  {task.count}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Campus Facilities, Library, Hostel Summaries + Events & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Facilities, Library & Hostel Operational Summaries</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">Classroom & Lab Bookings</p>
              <p className="text-slate-600 dark:text-slate-400">Available Rooms/Labs: {c.availableRoomsAndLabs} of {c.totalRoomsAndLabs}</p>
              <p className="text-slate-600 dark:text-slate-400">Approved: {c.roomBookingsApproved} · Pending: {c.roomBookingsPending}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">Hall Booking Schedule</p>
              <p className="text-slate-600 dark:text-slate-400">Configured Halls: {c.totalHalls}</p>
              <p className="text-slate-600 dark:text-slate-400">Approved: {c.hallBookingsApproved} · Pending: {c.hallBookingsPending}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">Library Operations</p>
              {c.libraryBooksTotal === 0 ? (
                <p className="text-slate-500">No books added to catalog yet by Librarian.</p>
              ) : (
                <>
                  <p className="text-slate-600 dark:text-slate-400">Catalogued: {c.libraryBooksTotal} · Available Copies: {c.libraryCopiesAvailable}</p>
                  <p className="text-slate-600 dark:text-slate-400">Issued: {c.libraryCurrentlyIssued} · Overdue: {c.libraryOverdue}</p>
                </>
              )}
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">Hostel Operations</p>
              <p className="text-slate-600 dark:text-slate-400">Registered Residents: {c.hostelResidentsCount}</p>
              <p className="text-slate-600 dark:text-slate-400">
                {c.hostelRoomsTotal === 0 ? 'No hostel rooms configured yet.' : `Rooms: ${c.hostelRoomsTotal} · Active Outings: ${c.hostelOutingsActive}`}
              </p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Campus Events & Info ({c.eventsCount + c.generalInfoCount})</h2>
            <button type="button" onClick={() => onNavigate('events-info')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Open Events & Info
            </button>
          </div>
          {data.recentEventsInfo.length === 0 ? (
            <p className="text-xs text-slate-500">No campus events or general announcements published yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.recentEventsInfo.map((ev) => (
                <div key={ev.id} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-slate-900 dark:text-white truncate">{ev.title}</p>
                    <span className="text-[11px] text-teal-700 dark:text-teal-400 shrink-0">{ev.category}</span>
                  </div>
                  <p className="text-slate-500 mt-0.5">
                    {ev.announcementType} · By {ev.publisherName} {ev.startDate ? `· ${ev.startDate}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}

          {data.recentCampusActivity.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Recent Campus Activity</p>
                <button type="button" onClick={() => onNavigate('audit')} className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                  Activity Logs
                </button>
              </div>
              <div className="space-y-1 text-xs">
                {data.recentCampusActivity.slice(0, 4).map((a) => (
                  <p key={a.id} className="text-slate-600 dark:text-slate-400 truncate">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{a.userName}</span> · {a.action} ({a.module})
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Department-Wise Institutional Overview Selector */}
      <DepartmentOverviewPanel onNavigate={onNavigate} />
    </div>
  );
}

// ==========================================
// 3. HOD DASHBOARD (STRICTLY DEPARTMENT-SCOPED)
// ==========================================

export function HodDashboard({
  user,
  data,
  onNavigate,
}: {
  user: AuthUser;
  data: HodDashboardPayload;
  onNavigate: (mod: string) => void;
}) {
  const d = data.deptOverview;
  const dept = data.department;
  const attRate =
    d.deptAttendanceEntries > 0
      ? `${Math.round((d.deptPresentEntries / d.deptAttendanceEntries) * 1000) / 10}%`
      : 'No entries yet';

  const deptQuickActions = [
    { id: 'attendance', label: `${dept} Attendance`, desc: 'Department sessions, reports & corrections', icon: ClipboardCheck },
    { id: 'timetable', label: `${dept} Timetable`, desc: 'Class schedules, labs & department events', icon: CalendarDays },
    { id: 'latecomer', label: 'Latecomer Management', desc: `Track & resolve ${dept} latecomers`, icon: ClockAlert },
    { id: 'od', label: 'OD Management', desc: 'Review department On-Duty requests', icon: FileCheck2 },
    { id: 'leave', label: 'Leave Management', desc: 'Review department leave & attendance sync', icon: CalendarOff },
    { id: 'department-updates', label: 'Department Updates', desc: 'Notices, assignments & study materials', icon: Megaphone },
    { id: 'gate-pass', label: 'Gate Pass', desc: `Approve ${dept} student gate pass requests`, icon: DoorOpen },
    { id: 'roster-users', label: `${dept} Roster & Staff`, desc: `Manage ${dept} student roster & designations`, icon: Users },
    { id: 'reports', label: `${dept} Reports`, desc: 'Department-scoped analytics summary', icon: BarChart3 },
    { id: 'audit', label: `${dept} Audit Logs`, desc: 'Department-level audit & activity history', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-6">
      {/* Department-Focused Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#091B3A] via-[#0D2E54] to-[#0D6E7A] text-white p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-teal-200">
              SDNB Vaishnav College for Women · Department Scope: {dept}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {dept} Department Administration
            </h1>
            <p className="text-sm text-slate-200">
              Welcome, {user.fullName}. Academic oversight, timetable coordination, attendance monitoring, and student/faculty approvals scoped exclusively to the {dept} department.
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl px-4 py-3.5 min-w-[230px] shrink-0">
            <p className="text-sm font-semibold text-white">{user.fullName}</p>
            <p className="text-xs text-teal-200 mt-0.5">Head of Department · {dept}</p>
            <p className="text-xs text-slate-200 mt-1 border-t border-white/10 pt-1">
              {d.deptStudentsCount} {dept} students · {d.deptFacultyCount} faculty
            </p>
          </div>
        </div>
      </section>

      {/* Four Department-Scoped Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{dept} Approved Students</span>
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{d.deptStudentsCount}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Across {data.deptClasses.length} class group(s) · {d.deptRosterIncomplete} incomplete
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{dept} Faculty & Staff</span>
            <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {d.deptFacultyCount + d.deptRegularStaffCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {d.deptFacultyCount} faculty · {d.deptRegularStaffCount} supporting staff
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pending {dept} Approvals</span>
            <FileCheck2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {d.deptPendingOd + d.deptPendingLeave + d.deptPendingGatePass}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {d.deptPendingOd} OD · {d.deptPendingLeave} Leave · {d.deptPendingGatePass} Gate Pass
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{dept} Attendance & Latecomers</span>
            <ClipboardCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{attRate}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {d.deptAttendanceSessions} sessions · {d.deptActiveLatecomers} active latecomers
          </p>
        </div>
      </section>

      {/* Departmental Quick Actions + Pending Department Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{dept} Quick Actions</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Department-scoped modules</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {deptQuickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0B1F3F]/10 dark:bg-teal-500/15 text-[#0B1F3F] dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 shrink-0" />
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Pending {dept} Requests & Queue</h2>
            <span className="text-xs text-slate-500">{dept} scope</span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.deptPendingItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.targetModule)}
                className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.label}</p>
                  <p className="text-xs text-slate-500 truncate">{item.detail}</p>
                </div>
                <span className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded ${item.count > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                  {item.count}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Department Classes, Academic Summary + Timetable & Updates/Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{dept} Classes & Academic Summary</h2>
            <button type="button" onClick={() => onNavigate('department-updates')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Department Updates
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Theory / Practical</p>
              <p className="mt-1 font-bold text-slate-900 dark:text-white tabular-nums">
                {d.deptTheorySessions} / {d.deptPracticalSessions}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Updates & Materials</p>
              <p className="mt-1 font-bold text-slate-900 dark:text-white tabular-nums">
                {d.deptUpdatesCount} / {d.deptMaterialsCount}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Assignments</p>
              <p className="mt-1 font-bold text-slate-900 dark:text-white tabular-nums">{d.deptAssignmentsCount}</p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Class Breakdown ({dept})</p>
            <div className="flex flex-wrap gap-2">
              {data.deptClasses.map((c, idx) => (
                <span key={idx} className="text-xs px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 tabular-nums">
                  {c.academicYear} · {c.classSection}: <strong>{c.count}</strong>
                </span>
              ))}
            </div>
          </div>

          {data.recentDeptUpdates.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
              <p className="font-medium text-slate-600 dark:text-slate-400">Recent {dept} Updates</p>
              {data.recentDeptUpdates.map((u) => (
                <p key={u.id} className="text-slate-700 dark:text-slate-300 truncate">
                  <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 text-teal-600" />
                  {u.title} ({u.targetYear} · {u.targetClass})
                </p>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{dept} Timetable & Audit Preview</h2>
            <button type="button" onClick={() => onNavigate('timetable')} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
              Open Timetable
            </button>
          </div>
          {data.deptTimetablePreview.length === 0 ? (
            <p className="text-xs text-slate-500">No timetable records scheduled in {dept} yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.deptTimetablePreview.map((t) => (
                <div key={t.id} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-slate-900 dark:text-white truncate">{t.title}</p>
                    <span className="text-[11px] text-teal-700 dark:text-teal-400 shrink-0">{t.category}</span>
                  </div>
                  <p className="text-slate-500 mt-0.5 tabular-nums">
                    {t.eventDate ?? t.dayOfWeek ?? 'Scheduled'} · {t.startTime}–{t.endTime} · {t.venue} · {t.classSection}
                  </p>
                </div>
              ))}
            </div>
          )}

          {data.deptRecentAudit.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Recent {dept} Audit Trail</p>
                <button type="button" onClick={() => onNavigate('audit')} className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                  View Logs
                </button>
              </div>
              <div className="space-y-1 text-xs">
                {data.deptRecentAudit.map((l) => (
                  <p key={l.id} className="text-slate-600 dark:text-slate-400 truncate">
                    <span className="font-mono text-teal-700 dark:text-teal-400">{l.action}</span> · {l.userName} ({l.module})
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
