import React, { useEffect, useState } from 'react';
import { BarChart3, Bot, Send, Settings, Shield, Moon, Sun, Activity, FileClock } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { type ActivityLogItem, type AuditLogItem, type AuthUser } from '../shared/types';
import {
  AcademicCategorySelect,
  ProgrammeSelect,
  SectionSelect,
  SubjectSelect,
  useAcademicConfigs,
} from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, SuccessBanner } from './StatusBadge';

// ==========================================
// 1. REPORTS & ANALYTICS (DEDICATED MODULE)
// ==========================================

interface ReportsResponse {
  scopeLabel: string;
  sections: {
    attendance: { sessions: number; theorySessions: number; practicalSessions: number; markedEntries: number; pendingCorrections: number };
    timetable: { totalRecords: number; laboratorySchedules: number; recordedChanges: number };
    latecomer: { active: number; completed: number; total: number };
    odLeave: {
      od: { pending: number; approved: number; rejected: number; total: number };
      leave: { pending: number; approved: number; rejected: number; total: number };
    };
    departmentUpdates: { announcements: number; assignments: number; assignmentSubmissions: number; studyMaterials: number };
    gatePass: { total: number; approved: number; actualDepartures: number; actualReturns: number };
    eventsInfo: { events: number; generalInfo: number; total: number };
    classroomLab: { totalClassrooms?: number; totalLaboratories?: number; totalRoomsAndLabs: number; roomBookings: number };
    hallBooking: { totalHalls: number; bookings: number; cancellations: number };
    studentServices: { complaintsAndFeedback: number; resolvedComplaints: number; lostFoundItems: number; recoveredItems: number };
    library: { booksCatalogued: number; currentlyIssued: number; returned: number; overdue: number };
    hostel: { roomsConfigured: number | null; registeredResidents: number | null; entryExitRecords: number | null } | null;
  };
}

export function ReportsAnalyticsView({ user }: { user: AuthUser }) {
  const isGlobal = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const { configs } = useAcademicConfigs();
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [repCategory, setRepCategory] = useState<string>('ALL');
  const [repProgramme, setRepProgramme] = useState<string>('ALL');
  const [repSection, setRepSection] = useState<string>('ALL');
  const [repSubject, setRepSubject] = useState<string>('ALL');

  useEffect(() => {
    setLoading(true);
    const [resolvedCat, resolvedProg] = repProgramme.includes('::')
      ? repProgramme.split('::')
      : [repCategory, repProgramme];
    const params = isGlobal
      ? `?academicCategory=${encodeURIComponent(resolvedCat)}&programme=${encodeURIComponent(resolvedProg)}&classSection=${encodeURIComponent(repSection)}&subject=${encodeURIComponent(repSubject)}`
      : '';
    apiFetch<ReportsResponse>(`/api/reports${params}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load reports.'))
      .finally(() => setLoading(false));
  }, [isGlobal, repCategory, repProgramme, repSection, repSubject]);

  if (loading) return <LoadingState label="Generating live analytics from stored records..." />;
  if (error) return <ErrorBanner message={error} />;
  if (!data) return null;

  const s = data.sections;
  const cards: Array<{ key: string; title: string; items: Array<{ label: string; value: number }> }> = [
    {
      key: 'Attendance',
      title: 'Attendance Reports',
      items: [
        { label: 'Total Sessions', value: s.attendance.sessions },
        { label: 'Theory Sessions', value: s.attendance.theorySessions },
        { label: 'Practical Sessions', value: s.attendance.practicalSessions },
        { label: 'Marked Entries', value: s.attendance.markedEntries },
        { label: 'Pending Corrections', value: s.attendance.pendingCorrections },
      ],
    },
    {
      key: 'Timetable',
      title: 'Timetable & Labs',
      items: [
        { label: 'Scheduled Records', value: s.timetable.totalRecords },
        { label: 'Laboratory Sessions', value: s.timetable.laboratorySchedules },
        { label: 'Recorded Changes', value: s.timetable.recordedChanges },
      ],
    },
    {
      key: 'Latecomer',
      title: 'Latecomer Management',
      items: [
        { label: 'Total Records', value: s.latecomer.total },
        { label: 'Active', value: s.latecomer.active },
        { label: 'Completed', value: s.latecomer.completed },
      ],
    },
    {
      key: 'OD & Leave',
      title: 'OD & Leave Summary',
      items: [
        { label: 'OD Pending / Approved / Rejected', value: s.odLeave.od.total },
        { label: 'OD Approved', value: s.odLeave.od.approved },
        { label: 'Leave Total', value: s.odLeave.leave.total },
        { label: 'Leave Approved', value: s.odLeave.leave.approved },
      ],
    },
    {
      key: 'Department Updates',
      title: 'Department Updates',
      items: [
        { label: 'Announcements', value: s.departmentUpdates.announcements },
        { label: 'Assignments', value: s.departmentUpdates.assignments },
        { label: 'Submissions', value: s.departmentUpdates.assignmentSubmissions },
        { label: 'Study Materials', value: s.departmentUpdates.studyMaterials },
      ],
    },
    {
      key: 'Gate Pass',
      title: 'Gate Pass',
      items: [
        { label: 'Total Requests', value: s.gatePass.total },
        { label: 'Approved', value: s.gatePass.approved },
        { label: 'Actual Departures Logged', value: s.gatePass.actualDepartures },
        { label: 'Actual Returns Logged', value: s.gatePass.actualReturns },
      ],
    },
    {
      key: 'Events & Info',
      title: 'Events & Info',
      items: [
        { label: 'Published Events', value: s.eventsInfo.events },
        { label: 'General Information', value: s.eventsInfo.generalInfo },
      ],
    },
    {
      key: 'Facilities',
      title: 'Classroom, Lab & Hall Bookings',
      items: [
        { label: 'Configured Classrooms', value: s.classroomLab.totalClassrooms ?? s.classroomLab.totalRoomsAndLabs },
        { label: 'Configured Laboratories', value: s.classroomLab.totalLaboratories ?? 0 },
        { label: 'Room/Lab Bookings', value: s.classroomLab.roomBookings },
        { label: 'Confirmed Campus Halls', value: s.hallBooking.totalHalls },
        { label: 'Hall Bookings', value: s.hallBooking.bookings },
        { label: 'Hall Cancellations', value: s.hallBooking.cancellations },
      ],
    },
    {
      key: 'Student Services',
      title: 'Student Services',
      items: [
        { label: 'Complaints & Feedback', value: s.studentServices.complaintsAndFeedback },
        { label: 'Resolved Complaints', value: s.studentServices.resolvedComplaints },
        { label: 'Lost & Found Items', value: s.studentServices.lostFoundItems },
        { label: 'Recovered / Claimed', value: s.studentServices.recoveredItems },
      ],
    },
    {
      key: 'Library',
      title: 'Library Summary',
      items: [
        { label: 'Catalogued Titles', value: s.library.booksCatalogued },
        { label: 'Currently Issued', value: s.library.currentlyIssued },
        { label: 'Returned', value: s.library.returned },
        { label: 'Overdue', value: s.library.overdue },
      ],
    },
  ];

  if (s.hostel) {
    cards.push({
      key: 'Hostel',
      title: 'Hostel Summary',
      items: [
        { label: 'Configured Rooms', value: s.hostel.roomsConfigured ?? 0 },
        { label: 'Registered Residents', value: s.hostel.registeredResidents ?? 0 },
        { label: 'Entry / Exit Records', value: s.hostel.entryExitRecords ?? 0 },
      ],
    });
  }

  const visibleCards = activeCategory === 'All' ? cards : cards.filter((c) => c.key === activeCategory);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Reports & Analytics</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {data.scopeLabel} · Live figures computed exclusively from recorded database entries
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
          <BarChart3 className="w-4 h-4" /> Dedicated Reporting Module
        </span>
      </div>

      {isGlobal && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
            <AcademicCategorySelect
              mode="filter"
              value={repCategory}
              onChange={(nextCat) => {
                setRepCategory(nextCat);
                setRepProgramme('ALL');
                setRepSection('ALL');
                setRepSubject('ALL');
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
            <ProgrammeSelect
              mode="filter"
              category={repCategory}
              value={repProgramme}
              onChange={(nextProg) => {
                setRepProgramme(nextProg);
                setRepSection('ALL');
                setRepSubject('ALL');
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
            <SectionSelect
              mode="filter"
              category={repCategory}
              programme={repProgramme}
              value={repSection}
              onChange={setRepSection}
              configs={configs}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
            <SubjectSelect
              mode="filter"
              category={repCategory}
              programme={repProgramme}
              value={repSubject}
              onChange={setRepSubject}
              configs={configs}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {['All', ...cards.map((c) => c.key)].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setActiveCategory(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              activeCategory === cat
                ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibleCards.map((card) => {
          const allZero = card.items.every((it) => it.value === 0);
          return (
            <div key={card.key} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</h2>
              {allZero ? (
                <p className="text-xs text-slate-500 py-3">
                  No records stored yet for {card.key}. Statistics will populate automatically as records are created.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {card.items.map((it) => (
                    <div key={it.label} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">{it.label}</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">{it.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ==========================================
// 2. AUDIT & ACTIVITY LOGS (DEDICATED MODULE)
// ==========================================

export function AuditActivityLogsView({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<'activity' | 'audit'>('activity');
  const [activities, setActivities] = useState<ActivityLogItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<{ activities: ActivityLogItem[] }>('/api/activity-logs'),
      apiFetch<{ logs: AuditLogItem[] }>('/api/audit-logs'),
    ])
      .then(([actRes, audRes]) => {
        setActivities(actRes.activities);
        setAuditLogs(audRes.logs);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load logs.'))
      .finally(() => setLoading(false));
  }, []);

  const scopeNote =
    user.baseRole === 'Super Admin'
      ? 'Global immutable logs'
      : user.baseRole === 'Campus Administrator'
        ? 'Campus-wide operational logs'
        : user.baseRole === 'HOD'
          ? `Departmental logs (${user.department ?? 'Assigned'})`
          : 'Authorised scope logs';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Audit & Activity Logs</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {scopeNote} · Read-only immutable history
        </p>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button type="button" onClick={() => setTab('activity')} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'activity' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          <Activity className="w-3.5 h-3.5" /> Activity Logs ({activities.length})
        </button>
        <button type="button" onClick={() => setTab('audit')} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'audit' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          <FileClock className="w-3.5 h-3.5" /> Audit Logs ({auditLogs.length})
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {loading ? (
        <LoadingState />
      ) : tab === 'activity' ? (
        activities.length === 0 ? (
          <EmptyState title="No activity logs recorded yet" description="Application actions (logins, submissions, verifications, updates) will appear here as they happen." />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">User & Role</th>
                    <th className="px-4 py-2.5">Module</th>
                    <th className="px-4 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {activities.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-500">{formatDateTime(a.createdAt)}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900 dark:text-white">{a.userName}</p>
                        <p className="text-[11px] text-slate-500">{a.userRole}</p>
                      </td>
                      <td className="px-4 py-2.5 font-medium">{a.module}</td>
                      <td className="px-4 py-2.5 text-teal-700 dark:text-teal-400 font-medium">{a.action}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 max-w-sm truncate">{a.recordId ? `${a.recordId} · ` : ''}{a.details ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : auditLogs.length === 0 ? (
        <EmptyState title="No audit logs recorded yet" description="Record-level audit changes appear here automatically." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">User & Role</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Module / Record ID</th>
                  <th className="px-4 py-2.5">Previous / New Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-500">{formatDateTime(l.createdAt)}</td>
                    <td className="px-4 py-2.5 font-medium">{l.userName}</td>
                    <td className="px-4 py-2.5 font-mono text-teal-700 dark:text-teal-400">{l.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{l.entityType}:{l.entityId}</td>
                    <td className="px-4 py-2.5 max-w-md truncate text-slate-600 dark:text-slate-400">
                      {l.previousValue ? `Prev: ${l.previousValue} → ` : ''}{l.newValue ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 3. DEPSYNC AI ASSISTANT (SPECIALISED GUIDE)
// ==========================================

export function DeptSyncAssistantView({ user, allowedModules }: { user: AuthUser; allowedModules: string[] }) {
  const [messages, setMessages] = useState<Array<{ role: 'assistant' | 'user'; text: string }>>([
    {
      role: 'assistant',
      text: `Hello ${user.fullName}. I am the DeptSync AI Assistant — a specialised guide exclusively for DeptSync features available to your ${user.baseRole} account. Ask me how to navigate modules, submit requests, or check records.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const samplePrompts = [
    allowedModules.includes('od') ? 'How do I apply for OD?' : null,
    allowedModules.includes('gate-pass') ? 'How does Gate Pass verification work?' : null,
    allowedModules.includes('complaints-feedback') ? 'What is the difference between Anonymous and Confidential complaints?' : null,
    allowedModules.includes('library') ? 'How do I search and reserve a library book?' : null,
  ].filter(Boolean) as string[];

  async function sendQuestion(questionText: string) {
    const clean = questionText.trim();
    if (!clean || sending) return;
    setError(null);
    setMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setInput('');
    setSending(true);
    try {
      const res = await apiFetch<{ reply: string }>('/api/assistant', {
        method: 'POST',
        body: JSON.stringify({ message: clean }),
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">DeptSync AI Assistant</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Specialised in-app guide scoped to your {user.baseRole} permissions · DeptSync questions only
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {samplePrompts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {samplePrompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => sendQuestion(p)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-500 cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col h-[480px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#0B1F3F] text-white dark:bg-teal-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                {m.role === 'assistant' && (
                  <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 mb-1 flex items-center gap-1">
                    <Bot className="w-3.5 h-3.5" /> DeptSync Guide
                  </p>
                )}
                {m.text}
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about using DeptSync..."
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{sending ? 'Sending...' : 'Ask'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

// ==========================================
// 4. UNIVERSAL SETTINGS VIEW
// ==========================================

export function SettingsView({
  user,
  darkMode,
  onToggleTheme,
}: {
  user: AuthUser;
  darkMode: boolean;
  onToggleTheme: () => void;
}) {
  const isSuperAdmin = user.baseRole === 'Super Admin';
  const canConfigureGeofence = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const [institutionName, setInstitutionName] = useState('SDNB Vaishnav College for Women');
  const [campusLocation, setCampusLocation] = useState('Chromepet, Chennai');
  const [academicYearLabel, setAcademicYearLabel] = useState('2026–2027');

  const [geoEnabled, setGeoEnabled] = useState(false);
  const [geoStrict, setGeoStrict] = useState(false);
  const [geoLabel, setGeoLabel] = useState('SDNB Vaishnav College Campus Boundary');
  const [geoLat, setGeoLat] = useState('');
  const [geoLng, setGeoLng] = useState('');
  const [geoRadius, setGeoRadius] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ settings: Record<string, string> }>('/api/settings')
      .then((res) => {
        if (res.settings.institutionName) setInstitutionName(res.settings.institutionName);
        if (res.settings.campusLocation) setCampusLocation(res.settings.campusLocation);
        if (res.settings.academicYearLabel) setAcademicYearLabel(res.settings.academicYearLabel);
        if (res.settings.geofence_enabled) setGeoEnabled(res.settings.geofence_enabled === '1');
        if (res.settings.geofence_strict) setGeoStrict(res.settings.geofence_strict === '1');
        if (res.settings.geofence_label) setGeoLabel(res.settings.geofence_label);
        if (res.settings.geofence_lat) setGeoLat(res.settings.geofence_lat);
        if (res.settings.geofence_lng) setGeoLng(res.settings.geofence_lng);
        if (res.settings.geofence_radius_m) setGeoRadius(res.settings.geofence_radius_m);
      })
      .catch(() => {
        // ignore if empty
      });
  }, []);

  async function saveSystemConfig(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: { institutionName, campusLocation, academicYearLabel, demoMode: 'isolated' },
        }),
      });
      setSuccess('System-wide configuration saved and logged.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration.');
    }
  }

  async function saveGeofenceConfig(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (geoEnabled && (!geoLat.trim() || !geoLng.trim() || !geoRadius.trim())) {
      setError('Campus latitude, longitude, and radius in metres are required when geo-fencing is enabled.');
      return;
    }
    try {
      await apiFetch('/api/settings/geofence', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: geoEnabled,
          strictMode: geoStrict,
          label: geoLabel,
          latitude: geoLat,
          longitude: geoLng,
          radiusMeters: geoRadius,
        }),
      });
      setSuccess('Campus GPS geo-fencing configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save geo-fence settings.');
    }
  }

  function fillCurrentLocation() {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLat(String(Number(pos.coords.latitude.toFixed(6))));
        setGeoLng(String(Number(pos.coords.longitude.toFixed(6))));
        if (!geoRadius) setGeoRadius('250');
        setSuccess('Captured current browser GPS coordinates. Review and save to activate.');
      },
      (err) => {
        const msg = err.message || 'Location unavailable';
        if (/policy/i.test(msg)) {
          setError('GPS is disabled by the document permissions policy (outer embedded frame restricts geolocation). Enter verified campus coordinates manually or open the app in a standalone tab.');
        } else {
          setError(`Could not read GPS location: ${msg}`);
        }
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Settings</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Display preferences and role-appropriate configuration controls
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Universal Display Preferences */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-teal-600" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Display & Workspace Preferences</h2>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">Appearance Theme</p>
            <p className="text-xs text-slate-500">Current theme: {darkMode ? 'Dark Mode' : 'Light Mode'}</p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-slate-700" />}
            <span>Switch to {darkMode ? 'Light' : 'Dark'} Mode</span>
          </button>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Active Role</p>
            <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.baseRole}</p>
          </div>
          <div>
            <p className="text-slate-500">Department Scope</p>
            <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.department ?? 'Institutional / Role-Scoped'}</p>
          </div>
        </div>
      </section>

      {/* Campus Geo-Fence Configuration — Super Admin & Campus Administrator */}
      {canConfigureGeofence && (
        <form onSubmit={saveGeofenceConfig} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-600" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Gate Pass Campus Geo-Fencing Boundary</h2>
            </div>
            <button
              type="button"
              onClick={fillCurrentLocation}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Use Current GPS Coordinates
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Configure the verified college campus GPS coordinates and boundary radius in meters. Leaves boundary unconfigured until real coordinates are saved.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Campus Boundary Label</label>
              <input type="text" value={geoLabel} onChange={(e) => setGeoLabel(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Center Latitude (-90 to 90)</label>
              <input type="text" value={geoLat} onChange={(e) => setGeoLat(e.target.value)} placeholder="Unconfigured (enter verified lat)" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Center Longitude (-180 to 180)</label>
              <input type="text" value={geoLng} onChange={(e) => setGeoLng(e.target.value)} placeholder="Unconfigured (enter verified lng)" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Boundary Radius (meters)</label>
              <input type="number" min={20} max={10000} value={geoRadius} onChange={(e) => setGeoRadius(e.target.value)} placeholder="e.g. 250" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div className="flex flex-col justify-end gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={geoEnabled} onChange={(e) => setGeoEnabled(e.target.checked)} className="rounded text-teal-600" />
                <span>Enable Geo-Fence Boundary Check at Gate</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={geoStrict} onChange={(e) => setGeoStrict(e.target.checked)} className="rounded text-teal-600" />
                <span>Strict Mode (block QR scan only if GPS confirms outside boundary)</span>
              </label>
            </div>
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Save Geo-Fence Boundary
          </button>
        </form>
      )}

      {/* System Configuration — Strictly Restricted to Super Admin */}
      {isSuperAdmin && (
        <form onSubmit={saveSystemConfig} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-teal-600" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Super Admin System Configuration</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Institution Name</label>
              <input type="text" value={institutionName} onChange={(e) => setInstitutionName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Campus Location</label>
              <input type="text" value={campusLocation} onChange={(e) => setCampusLocation(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <input type="text" value={academicYearLabel} onChange={(e) => setAcademicYearLabel(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Save System Configuration
          </button>
        </form>
      )}
    </div>
  );
}
