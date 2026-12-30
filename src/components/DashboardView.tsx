import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  ClipboardCheck,
  ClockAlert,
  FileCheck2,
  CalendarOff,
  Megaphone,
  DoorOpen,
  Building2,
  Landmark,
  ArrowRight,
  Users,
  CalendarClock,
  CalendarPlus,
  MessageSquareWarning,
  PackageSearch,
  BookOpen,
  BedDouble,
  BarChart3,
  ShieldCheck,
  Bot,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser } from '../shared/types';
import { ErrorBanner, LoadingState } from './StatusBadge';
import {
  CampusAdminDashboard,
  HodDashboard,
  SuperAdminDashboard,
  type RoleDashboardPayload,
} from './RoleAdminDashboards';

interface DashboardData {
  metrics: {
    approvedStudents: number;
    activeStaff: number;
    pendingRequests: number;
    upcomingEventsCount: number;
    activeLatecomers: number;
    totalAttendanceSessions: number;
  };
  upcomingEvents: Array<{
    id: string;
    title: string;
    department: string;
    academicYear: string;
    classSection: string;
    category: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    venue: string;
    facultyName: string;
  }>;
  studentAttendanceSummary: {
    recordedSessions: number;
    theoryTotal: number;
    theoryPresent: number;
    practicalTotal: number;
    practicalPresent: number;
  } | null;
  roleDashboard?: RoleDashboardPayload;
}

export function DashboardView({
  user,
  allowedModules,
  onNavigate,
}: {
  user: AuthUser;
  allowedModules: string[];
  onNavigate: (mod: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<DashboardData>('/api/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, [user.id]);

  const activeDesignations = user.designations
    .filter((d) => d.isActive && (!d.expiresAt || new Date(d.expiresAt) > new Date()))
    .map((d) => (d.eventName ? `${d.designation} (${d.eventName})` : d.designation));

  const roleLabel = user.staffClassification ? `${user.baseRole} · ${user.staffClassification}` : user.baseRole;

  const quickAccessItems = [
    { id: 'attendance', label: 'Attendance', desc: 'Sessions, reports & corrections', icon: ClipboardCheck },
    { id: 'timetable', label: 'Timetable', desc: 'Unified classes, labs & events', icon: CalendarDays },
    { id: 'latecomer', label: 'Latecomer Management', desc: 'Active tracking & history', icon: ClockAlert },
    { id: 'od', label: 'OD Management', desc: 'On-duty requests & approvals', icon: FileCheck2 },
    { id: 'leave', label: 'Leave Management', desc: 'Full-day leave & attendance sync', icon: CalendarOff },
    { id: 'department-updates', label: 'Department Updates', desc: 'Updates, assignments & materials', icon: Megaphone },
    { id: 'gate-pass', label: 'Gate Pass', desc: 'Gate pass requests & gate verification', icon: DoorOpen },
    { id: 'classroom-lab', label: 'Classroom & Lab Management', desc: 'Campus blocks & lab bookings', icon: Building2 },
    { id: 'hall-booking', label: 'Hall Booking', desc: 'Auditoriums, seminar halls & theatre', icon: Landmark },
    { id: 'events-info', label: 'Events & Info', desc: 'Campus-wide events & general notices', icon: CalendarPlus },
    { id: 'complaints-feedback', label: 'Complaints & Feedback', desc: 'Anonymous & confidential submissions', icon: MessageSquareWarning },
    { id: 'lost-found', label: 'Lost & Found', desc: 'Missing & recovered campus items', icon: PackageSearch },
    { id: 'library', label: 'Library Management', desc: 'Book search, borrowing & reserves', icon: BookOpen },
    { id: 'hostel', label: 'Hostel Management', desc: 'Hostel records, rooms & entry/exit', icon: BedDouble },
    { id: 'reports', label: 'Reports & Analytics', desc: 'Scoped academic & campus analytics', icon: BarChart3 },
    { id: 'audit', label: 'Audit & Activity Logs', desc: 'Activity trail & audit history', icon: ShieldCheck },
    { id: 'assistant', label: 'DeptSync AI Assistant', desc: 'Permission-aware DeptSync guide', icon: Bot },
  ].filter((item) => allowedModules.includes(item.id));

  if (loading) return <LoadingState label="Loading campus dashboard..." />;
  if (error) return <ErrorBanner message={error} />;
  if (!data) return null;

  if (data.roleDashboard?.kind === 'super-admin') {
    return <SuperAdminDashboard user={user} data={data.roleDashboard} onNavigate={onNavigate} />;
  }
  if (data.roleDashboard?.kind === 'campus-admin') {
    return <CampusAdminDashboard user={user} data={data.roleDashboard} onNavigate={onNavigate} />;
  }
  if (data.roleDashboard?.kind === 'hod') {
    return <HodDashboard user={user} data={data.roleDashboard} onNavigate={onNavigate} />;
  }

  const metrics = data.metrics;
  const studentTheoryPct =
    data.studentAttendanceSummary && data.studentAttendanceSummary.theoryTotal > 0
      ? `${Math.round((data.studentAttendanceSummary.theoryPresent / data.studentAttendanceSummary.theoryTotal) * 1000) / 10}%`
      : 'No sessions recorded';

  return (
    <div className="space-y-6">
      {/* Navy-to-Teal Campus Overview Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#091B3A] via-[#0D2E54] to-[#0D6E7A] text-white p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-teal-200">
              SDNB Vaishnav College for Women · Chromepet, Chennai · Isolated Demo Environment
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Welcome, {user.displayName || user.fullName}
            </h1>
            <p className="text-sm text-slate-200">
              {user.officialDesignation ?? roleLabel}
              <span aria-hidden="true"> · </span>
              Department: {user.department ?? 'Not assigned'}
              {user.classSection ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{user.classSection} ({user.academicYear ?? 'Not assigned'})</span>
                </>
              ) : null}
            </p>
          </div>

          {/* Compact Dashboard Profile Card (NO internal account IDs) */}
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl px-4 py-3.5 min-w-[230px] shrink-0">
            <p className="text-sm font-semibold text-white">{user.displayName || user.fullName}</p>
            <p className="text-xs text-teal-200 mt-0.5">
              {user.officialDesignation ?? (user.baseRole === 'Faculty/Staff' && user.staffClassification ? user.staffClassification : user.baseRole)}
            </p>
            {activeDesignations.length > 0 && (
              <p className="text-xs text-slate-200 mt-1 border-t border-white/10 pt-1">
                {activeDesignations.join(' · ')}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Four Role-Appropriate Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Approved Student Roster</span>
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.approvedStudents}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Approved institutional student roster
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{user.baseRole === 'Student' ? 'Theory Attendance' : 'Active Faculty & Staff'}</span>
            <ClipboardCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {user.baseRole === 'Student' ? studentTheoryPct : metrics.activeStaff}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {user.baseRole === 'Student'
              ? `${data.studentAttendanceSummary?.recordedSessions ?? 0} new session(s) recorded`
              : `${metrics.totalAttendanceSessions} new attendance session(s)`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Pending Requests</span>
            <FileCheck2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.pendingRequests}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Authorised approvals & active queue
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Upcoming Scheduled Events</span>
            <CalendarClock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics.upcomingEventsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Active latecomers: {metrics.activeLatecomers}
          </p>
        </div>
      </section>

      {/* Main Content Split: Quick Access + Upcoming Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Access</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Authorised modules</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quickAccessItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 dark:hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer group"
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
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 dark:group-hover:text-teal-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Upcoming Events</h2>
            {allowedModules.includes('timetable') && (
              <button
                type="button"
                onClick={() => onNavigate('timetable')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Open Timetable
              </button>
            )}
          </div>
          {data.upcomingEvents.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              No upcoming events scheduled in the demonstration timetable.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.upcomingEvents.map((ev) => (
                <div key={ev.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{ev.title}</p>
                    <span className="text-xs text-teal-700 dark:text-teal-400 font-medium shrink-0">
                      {ev.category}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {ev.eventDate} · {ev.startTime}–{ev.endTime} · {ev.venue}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {ev.department} · {ev.classSection} ({ev.academicYear})
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
