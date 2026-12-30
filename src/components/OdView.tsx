import React, { useEffect, useState } from 'react';
import { Plus, History, BarChart3, ClipboardList } from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import { ACADEMIC_YEARS, type AuthUser } from '../shared/types';
import { AcademicCategorySelect, ProgrammeSelect } from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, validateStartEndSchedule } from '../shared/dateTimeValidation';

interface OdRequest {
  id: string;
  applicantId: string;
  applicantType: string;
  applicantName: string;
  applicantCode: string;
  department: string;
  academicYear: string | null;
  classSection: string | null;
  eventName: string;
  eventDescription: string | null;
  reason: string;
  startDate: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  overallStatus: string;
  createdAt: string;
  recipients: Array<{
    id: number;
    recipientId: string;
    recipientName: string;
    recipientRole: string;
    decision: string;
    note: string | null;
    decidedAt: string | null;
  }>;
  history: Array<{
    id: number;
    recipientName: string;
    previousDecision: string;
    newDecision: string;
    note: string | null;
    changedAt: string;
  }>;
}

interface RecipientOption {
  id: string;
  fullName: string;
  displayName?: string;
  baseRole: string;
  staffClassification: string | null;
  officialDesignation?: string | null;
  department: string | null;
  assignedSubjects: string[];
}

interface StudentOdAnalytics {
  filtersApplied: { department: string; academicYear: string; period: string; date: string };
  totals: { totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number };
  departmentSummary: Array<{ department: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  academicYearSummary: Array<{ academicYear: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  periodSummary: Array<{ periodLabel: string; totalRequests: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  reasonCategories: Array<{ category: string; totalRequests: number; approvedCount: number; pendingCount: number }>;
}

export function OdView({ user }: { user: AuthUser }) {
  const isAdminRole = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const [adminTab, setAdminTab] = useState<'staff' | 'analytics'>('staff');

  const [requests, setRequests] = useState<OdRequest[]>([]);
  const [recipients, setRecipients] = useState<RecipientOption[]>([]);
  const [analytics, setAnalytics] = useState<StudentOdAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Admin Student Analytics Filters
  const [anCategory, setAnCategory] = useState('ALL');
  const [anDept, setAnDept] = useState('ALL');
  const [anYear, setAnYear] = useState('ALL');
  const [anPeriod, setAnPeriod] = useState<'all' | 'weekly' | 'monthly'>('all');
  const nowIst = useKolkataNow();
  const todayIst = nowIst.date;
  const [anDate, setAnDate] = useState(todayIst);

  // Inline reviewer remarks
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  const [eventName, setEventName] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState(todayIst);
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const requestsPromise = apiFetch<{ requests: OdRequest[] }>('/api/od');
      const recipientsPromise =
        user.baseRole === 'Student'
          ? apiFetch<{ recipients: RecipientOption[] }>('/api/recipients')
          : Promise.resolve({ recipients: [] as RecipientOption[] });
      const analyticsPromise = isAdminRole
        ? apiFetch<StudentOdAnalytics>(
            `/api/od/student-analytics?academicCategory=${encodeURIComponent(anCategory)}&department=${encodeURIComponent(anDept)}&academicYear=${encodeURIComponent(anYear)}&period=${encodeURIComponent(anPeriod)}&date=${encodeURIComponent(anDate)}`
          )
        : Promise.resolve(null);

      const [odRes, recRes, anRes] = await Promise.all([requestsPromise, recipientsPromise, analyticsPromise]);
      setRequests(odRes.requests);
      if (anRes) setAnalytics(anRes);

      const filteredRecs = recRes.recipients.filter((r) => {
        if (r.id === user.id) return false;
        return r.baseRole === 'HOD' || (r.baseRole === 'Faculty/Staff' && r.staffClassification === 'Faculty Member');
      });
      setRecipients(filteredRecs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load OD requests.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [user.id, isAdminRole, anCategory, anDept, anYear, anPeriod, anDate]);

  function toggleRecipient(id: string) {
    setSelectedRecipients((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (selectedRecipients.length === 0) {
      setError('Select at least one authorised recipient.');
      return;
    }
    const scheduleError = validateStartEndSchedule({
      startDate,
      startTime: startTime || undefined,
      endDate: endDate || startDate,
      endTime: endTime || undefined,
      label: 'OD request',
      requireFutureStart: true,
      requireTimes: false,
      allowSameDayEndWithoutTime: true,
    });
    if (scheduleError) {
      setError(scheduleError);
      return;
    }
    try {
      await apiFetch('/api/od', {
        method: 'POST',
        body: JSON.stringify({
          eventName,
          eventDescription: eventDescription || null,
          reason,
          startDate,
          endDate: endDate || null,
          startTime: startTime || null,
          endTime: endTime || null,
          recipientIds: selectedRecipients,
        }),
      });
      setSuccess('OD request submitted and recipients notified.');
      setShowForm(false);
      setEventName('');
      setEventDescription('');
      setReason('');
      setSelectedRecipients([]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit OD request.');
    }
  }

  async function handleDecide(odId: string, decision: 'Approved' | 'Rejected') {
    const note = (decisionNotes[odId] ?? '').trim();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ overallStatus: string }>(`/api/od/${odId}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, note }),
      });
      setSuccess(`Decision recorded (${decision}). Overall OD status: ${res.overallStatus}.`);
      setDecisionNotes((prev) => ({ ...prev, [odId]: '' }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record decision.');
    }
  }

  const canApplyOd = user.baseRole === 'Student';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">OD Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isAdminRole
              ? 'Historical non-student OD records (read-only) · Separate aggregate-only student OD analytics'
              : 'Student on-duty requests · Independent recipient decisions (any one authorised approval approves the OD)'}
          </p>
        </div>
        {canApplyOd && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Close Form' : 'New OD Request'}</span>
          </button>
        )}
      </div>

      {!canApplyOd && (
        <div className="px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
          <strong>Student-Only OD Policy:</strong> Staff members (teaching faculty, HODs, lab staff, administrators, and operations personnel) cannot apply for or obtain On-Duty (OD) through DeptSync. Authorised reviewers may continue approving or rejecting Student OD requests below.
        </div>
      )}

      {isAdminRole && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setAdminTab('staff')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              adminTab === 'staff' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Historical Staff Records ({requests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('analytics')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              adminTab === 'analytics' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Student Analytics (Aggregate)</span>
          </button>
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showForm && canApplyOd && (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Submit Student OD Request
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs bg-slate-50 dark:bg-slate-950 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <div><span className="text-slate-500">Applicant:</span> <strong className="text-slate-900 dark:text-white">{user.displayName || user.fullName}</strong></div>
            <div><span className="text-slate-500">{user.baseRole === 'Student' ? 'Roll Number (Student ID)' : 'Staff / Login ID'}:</span> <strong className="font-mono">{user.rollNumber ?? user.institutionalId ?? user.loginId}</strong></div>
            <div><span className="text-slate-500">Department:</span> <strong>{user.department ?? 'Campus Operations'}</strong></div>
            {user.baseRole === 'Student' && (
              <div><span className="text-slate-500">Class / Year:</span> <strong>{user.classSection ?? 'Not assigned'} ({user.academicYear ?? 'Not assigned'})</strong></div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Event Name</label>
              <input type="text" value={eventName} onChange={(e) => setEventName(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason</label>
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Event Description</label>
              <textarea value={eventDescription} onChange={(e) => setEventDescription(e.target.value)} rows={2} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Start Date</label>
              <input
                type="date"
                min={todayIst}
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  if (endDate && endDate < next) setEndDate(next);
                }}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Date (Optional for single-day)</label>
              <input type="date" min={startDate || todayIst} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Start Time (Optional) <span className="font-normal text-slate-400">(IST: {nowIst.time})</span>
              </label>
              <input
                type="time"
                min={startDate === nowIst.date ? nowIst.time : undefined}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Time (Optional)</label>
              <input
                type="time"
                min={(!endDate || endDate === startDate) && startTime ? startTime : undefined}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Select Authorised Recipients (HOD, Class Incharge, Teaching Faculty)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {recipients.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => toggleRecipient(r.id)}
                  className={`p-2.5 rounded-lg border text-left text-xs cursor-pointer transition-colors ${
                    selectedRecipients.includes(r.id)
                      ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                      : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <p className="font-semibold">{r.displayName || r.fullName}</p>
                  <p className={selectedRecipients.includes(r.id) ? 'text-slate-200' : 'text-slate-500'}>
                    {r.officialDesignation ?? r.staffClassification ?? r.baseRole} {r.assignedSubjects.length > 0 ? `· ${r.assignedSubjects.join(', ')}` : ''}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              Submit OD Request
            </button>
          </div>
        </form>
      )}

      {isAdminRole && adminTab === 'analytics' ? (
        <div className="space-y-6">
          <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-white">Student OD Workflow Separation:</strong>{' '}
            Individual student OD applications are handled strictly by Class Incharge, Subject Faculty, and HOD. Only aggregate student analytics appear here without individual student identities.
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
              <AcademicCategorySelect
                mode="filter"
                value={anCategory}
                onChange={(nextCat) => {
                  setAnCategory(nextCat);
                  setAnDept('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
              <ProgrammeSelect
                mode="filter"
                category={anCategory}
                value={anDept}
                onChange={setAnDept}
                includeLegacyValue={anDept}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select value={anYear} onChange={(e) => setAnYear(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="ALL">All Academic Years</option>
                {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Period</label>
              <select value={anPeriod} onChange={(e) => setAnPeriod(e.target.value as typeof anPeriod)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="all">All Recorded Periods</option>
                <option value="weekly">Weekly (7 days)</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reference Date</label>
              <input type="date" value={anDate} onChange={(e) => setAnDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>

          {loading ? (
            <LoadingState />
          ) : analytics ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Total Student OD Requests</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{analytics.totals.totalRequests}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Approved</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-emerald-600">{analytics.totals.approvedCount}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Pending Review</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-amber-600">{analytics.totals.pendingCount}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Rejected</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-rose-600">{analytics.totals.rejectedCount}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Department & Year Summary</h2>
                  </div>
                  <div className="p-4 space-y-4">
                    {analytics.departmentSummary.length === 0 ? (
                      <p className="text-xs text-slate-500">No student OD requests recorded for this selection.</p>
                    ) : (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Department</th>
                            <th className="px-3 py-2 text-right">Total</th>
                            <th className="px-3 py-2 text-right">Approved / Pending / Rejected</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.departmentSummary.map((d) => (
                            <tr key={d.department}>
                              <td className="px-3 py-2 font-medium">{d.department}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{d.totalRequests}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {d.approvedCount} / {d.pendingCount} / {d.rejectedCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {analytics.academicYearSummary.length > 0 && (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Academic Year</th>
                            <th className="px-3 py-2 text-right">Total</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.academicYearSummary.map((y) => (
                            <tr key={y.academicYear}>
                              <td className="px-3 py-2 font-medium">{y.academicYear}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{y.totalRequests}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{y.approvedCount} / {y.pendingCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Event / Reason Categories & Monthly Totals</h2>
                  </div>
                  <div className="p-4 space-y-4">
                    {analytics.reasonCategories.length === 0 ? (
                      <p className="text-xs text-slate-500">No OD category data recorded for this selection.</p>
                    ) : (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Event / OD Category</th>
                            <th className="px-3 py-2 text-right">Requests</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.reasonCategories.map((c) => (
                            <tr key={c.category}>
                              <td className="px-3 py-2 font-medium">{c.category}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{c.totalRequests}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{c.approvedCount} / {c.pendingCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {analytics.periodSummary.length > 0 && (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Month</th>
                            <th className="px-3 py-2 text-right">Requests</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.periodSummary.map((p) => (
                            <tr key={p.periodLabel}>
                              <td className="px-3 py-2 font-mono tabular-nums">{p.periodLabel}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{p.totalRequests}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{p.approvedCount} / {p.pendingCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : loading ? (
        <LoadingState />
      ) : requests.length === 0 ? (
        <EmptyState
          title={isAdminRole ? 'No historical staff OD records found' : 'No student OD requests found'}
          description={
            isAdminRole
              ? 'New staff OD applications are disabled by policy. Historical records (if any) remain visible here for audit.'
              : 'Submitted student OD requests and independent recipient approvals will appear here.'
          }
        />
      ) : (
        <div className="space-y-4">
          {requests.map((od) => {
            const myRecSlot = od.recipients.find((r) => r.recipientId === user.id);
            return (
              <div key={od.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{od.eventName}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {od.applicantName} ({od.applicantType} · <span className="font-mono">{od.applicantCode}</span>) · {od.department}
                      {od.classSection ? ` · ${od.classSection}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      Date: {od.startDate}{od.endDate ? ` to ${od.endDate}` : ''}
                      {od.startTime && od.endTime ? ` · ${od.startTime}–${od.endTime}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">Overall:</span>
                    <StatusIndicator status={od.overallStatus} />
                  </div>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300">
                  <strong>Reason:</strong> {od.reason}
                  {od.eventDescription ? ` — ${od.eventDescription}` : ''}
                </p>

                {/* Independent Recipient Decisions */}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Recipient Decisions (Independent — Any 1 Approved = Overall Approved)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {od.recipients.map((rec) => (
                      <div key={rec.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">{rec.recipientName}</p>
                          <p className="text-slate-500">{rec.recipientRole}</p>
                          {rec.decidedAt && <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{formatDateTime(rec.decidedAt)}</p>}
                        </div>
                        <StatusIndicator status={rec.decision} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Reviewer Controls */}
                {myRecSlot && od.applicantId !== user.id && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      Your decision: <strong>{myRecSlot.decision}</strong> (revisions preserve full history)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={decisionNotes[od.id] ?? ''}
                        onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [od.id]: e.target.value }))}
                        placeholder="Optional remark"
                        className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleDecide(od.id, 'Approved')}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        {myRecSlot.decision === 'Approved' ? 'Approved' : myRecSlot.decision === 'Rejected' ? 'Revise to Approved' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecide(od.id, 'Rejected')}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                      >
                        {myRecSlot.decision === 'Rejected' ? 'Rejected' : myRecSlot.decision === 'Approved' ? 'Revise to Rejected' : 'Reject'}
                      </button>
                    </div>
                  </div>
                )}

                {od.history.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-1">
                    <p className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                      <History className="w-3.5 h-3.5" /> Decision History
                    </p>
                    {od.history.map((h) => (
                      <p key={h.id} className="tabular-nums">
                        {h.recipientName}: {h.previousDecision} → <strong>{h.newDecision}</strong> ({formatDateTime(h.changedAt)})
                        {h.note ? ` · "${h.note}"` : ''}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
