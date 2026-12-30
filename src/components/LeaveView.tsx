import React, { useEffect, useState } from 'react';
import { Plus, History, BarChart3, ClipboardList } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { ACADEMIC_YEARS, type AuthUser } from '../shared/types';
import { AcademicCategorySelect, ProgrammeSelect } from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, validateStartEndSchedule } from '../shared/dateTimeValidation';

interface LeaveRequest {
  id: string;
  applicantId: string;
  applicantType: string;
  applicantName: string;
  applicantCode: string;
  department: string;
  academicYear: string | null;
  classSection: string | null;
  categoryName: string;
  startDate: string;
  endDate: string;
  numDays: number;
  reason: string;
  overallStatus: string;
  recipients: Array<{
    id: number;
    recipientId: string;
    recipientName: string;
    recipientRole: string;
    decision: string;
    note?: string | null;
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

interface StudentLeaveAnalytics {
  filtersApplied: { department: string; academicYear: string; period: string; date: string };
  totals: { totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number };
  departmentSummary: Array<{ department: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  academicYearSummary: Array<{ academicYear: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  periodSummary: Array<{ periodLabel: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number; rejectedCount: number }>;
  categorySummary: Array<{ category: string; totalRequests: number; totalDays: number; approvedCount: number; pendingCount: number }>;
}

export function LeaveView({ user }: { user: AuthUser }) {
  const isAdminRole = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const [adminTab, setAdminTab] = useState<'staff' | 'analytics'>('staff');

  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [recipients, setRecipients] = useState<Array<{ id: string; fullName: string; displayName?: string; baseRole: string; staffClassification: string | null; officialDesignation?: string | null }>>([]);
  const [analytics, setAnalytics] = useState<StudentLeaveAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Admin Student Analytics Filters
  const [anCategory, setAnCategory] = useState('ALL');
  const [anDept, setAnDept] = useState('ALL');
  const [anYear, setAnYear] = useState('ALL');
  const [anPeriod, setAnPeriod] = useState<'all' | 'weekly' | 'monthly'>('all');
  const todayIst = getNowKolkata().date;
  const [anDate, setAnDate] = useState(todayIst);

  // Inline reviewer remarks
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  const [categoryName, setCategoryName] = useState('Medical Leave');
  const [startDate, setStartDate] = useState(todayIst);
  const [endDate, setEndDate] = useState(todayIst);
  const [reason, setReason] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);

  const computedDays =
    startDate && endDate && endDate >= startDate
      ? Math.max(1, Math.round((new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) / 86400000) + 1)
      : 0;

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const lvPromise = apiFetch<{ categories: Array<{ id: number; name: string }>; requests: LeaveRequest[] }>('/api/leave');
      const recPromise = apiFetch<{ recipients: Array<{ id: string; fullName: string; displayName?: string; baseRole: string; staffClassification: string | null; officialDesignation?: string | null }> }>('/api/recipients');
      const anPromise = isAdminRole
        ? apiFetch<StudentLeaveAnalytics>(
            `/api/leave/student-analytics?academicCategory=${encodeURIComponent(anCategory)}&department=${encodeURIComponent(anDept)}&academicYear=${encodeURIComponent(anYear)}&period=${encodeURIComponent(anPeriod)}&date=${encodeURIComponent(anDate)}`
          )
        : Promise.resolve(null);

      const [lvRes, recRes, anRes] = await Promise.all([lvPromise, recPromise, anPromise]);
      setCategories(lvRes.categories);
      if (lvRes.categories[0]) setCategoryName(lvRes.categories[0].name);
      setRequests(lvRes.requests);
      if (anRes) setAnalytics(anRes);

      const allowedRecs = recRes.recipients.filter((r) => {
        if (r.id === user.id) return false;
        if (user.baseRole === 'Student') {
          return r.baseRole === 'HOD' || (r.baseRole === 'Faculty/Staff' && r.staffClassification === 'Faculty Member');
        }
        return ['Campus Administrator', 'Super Admin'].includes(r.baseRole);
      });
      setRecipients(allowedRecs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leave requests.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [user.id, isAdminRole, anCategory, anDept, anYear, anPeriod, anDate]);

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
      endDate,
      label: 'Leave request',
      requireFutureStart: true,
      requireTimes: false,
      allowSameDayEndWithoutTime: true,
    });
    if (scheduleError) {
      setError(scheduleError);
      return;
    }
    try {
      await apiFetch('/api/leave', {
        method: 'POST',
        body: JSON.stringify({ categoryName, startDate, endDate, reason, recipientIds: selectedRecipients }),
      });
      setSuccess('Full-day leave request submitted.');
      setShowForm(false);
      setReason('');
      setSelectedRecipients([]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit leave request.');
    }
  }

  async function handleDecide(leaveId: string, decision: 'Approved' | 'Rejected') {
    const note = (decisionNotes[leaveId] ?? '').trim();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ overallStatus: string }>(`/api/leave/${leaveId}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, note }),
      });
      setSuccess(`Leave decision recorded (${res.overallStatus}).`);
      setDecisionNotes((prev) => ({ ...prev, [leaveId]: '' }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decide on leave request.');
    }
  }

  const canApplyLeave = user.baseRole !== 'Super Admin';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Leave Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isAdminRole
              ? 'Non-student staff leave approvals & history · Separate aggregate-only student leave analytics'
              : 'Full-day student and staff leave · Approved student leave reflects explicitly as Leave in Attendance'}
          </p>
        </div>
        {canApplyLeave && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Close Form' : 'Apply for Leave'}</span>
          </button>
        )}
      </div>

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
            <span>Non-Student Staff Requests ({requests.length})</span>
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

      {showForm && canApplyLeave && (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Full-Day {user.baseRole === 'Student' ? 'Student' : 'Staff'} Leave Application
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Leave Category</label>
              <select value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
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
                  if (endDate < next) setEndDate(next);
                }}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Date</label>
              <input type="date" min={startDate || todayIst} value={endDate} onChange={(e) => setEndDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Number of Days</label>
              <input type="text" readOnly value={`${computedDays} full day(s)`} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 tabular-nums" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Authorised Recipients {user.baseRole === 'Student' ? '(Class Incharge / Teaching Faculty / HOD)' : '(Campus Administrator / Super Admin)'}
            </label>
            <div className="flex flex-wrap gap-2">
              {recipients.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRecipients((prev) => prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id])}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    selectedRecipients.includes(r.id)
                      ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                      : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {r.displayName || r.fullName} ({r.officialDesignation ?? r.staffClassification ?? r.baseRole})
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              Submit Leave Request
            </button>
          </div>
        </form>
      )}

      {isAdminRole && adminTab === 'analytics' ? (
        <div className="space-y-6">
          <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-white">Student Leave Workflow Separation:</strong>{' '}
            Student leave applications are reviewed exclusively by Class Incharge, Teaching Faculty, and HOD. Only aggregate student analytics are visible here with zero student names.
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
                  <p className="text-xs text-slate-500">Total Student Leave Requests</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{analytics.totals.totalRequests}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Total Leave Days</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{analytics.totals.totalDays}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Approved</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-emerald-600">{analytics.totals.approvedCount}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Pending / Rejected</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">
                    <span className="text-amber-600">{analytics.totals.pendingCount}</span> /{' '}
                    <span className="text-rose-600">{analytics.totals.rejectedCount}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Department & Year Summary</h2>
                  </div>
                  <div className="p-4 space-y-4">
                    {analytics.departmentSummary.length === 0 ? (
                      <p className="text-xs text-slate-500">No student leave requests recorded for this selection.</p>
                    ) : (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Department</th>
                            <th className="px-3 py-2 text-right">Requests (Days)</th>
                            <th className="px-3 py-2 text-right">Approved / Pending / Rejected</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.departmentSummary.map((d) => (
                            <tr key={d.department}>
                              <td className="px-3 py-2 font-medium">{d.department}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{d.totalRequests} ({d.totalDays}d)</td>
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
                            <th className="px-3 py-2 text-right">Requests (Days)</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.academicYearSummary.map((y) => (
                            <tr key={y.academicYear}>
                              <td className="px-3 py-2 font-medium">{y.academicYear}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{y.totalRequests} ({y.totalDays}d)</td>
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
                    <h2 className="text-sm font-semibold">Leave Categories & Monthly Totals</h2>
                  </div>
                  <div className="p-4 space-y-4">
                    {analytics.categorySummary.length === 0 ? (
                      <p className="text-xs text-slate-500">No leave category data recorded for this selection.</p>
                    ) : (
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Leave Category</th>
                            <th className="px-3 py-2 text-right">Requests (Days)</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.categorySummary.map((c) => (
                            <tr key={c.category}>
                              <td className="px-3 py-2 font-medium">{c.category}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{c.totalRequests} ({c.totalDays}d)</td>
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
                            <th className="px-3 py-2 text-right">Requests (Days)</th>
                            <th className="px-3 py-2 text-right">Approved / Pending</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {analytics.periodSummary.map((p) => (
                            <tr key={p.periodLabel}>
                              <td className="px-3 py-2 font-mono tabular-nums">{p.periodLabel}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{p.totalRequests} ({p.totalDays}d)</td>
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
          title={isAdminRole ? 'No non-student staff leave requests submitted' : 'No leave requests submitted'}
          description={
            isAdminRole
              ? 'Submitted faculty and non-teaching staff leave applications appear here with approval controls and decision history.'
              : 'Full-day leave applications and approval decisions appear here.'
          }
        />
      ) : (
        <div className="space-y-4">
          {requests.map((lv) => {
            const myRec = lv.recipients.find((r) => r.recipientId === user.id);
            return (
              <div key={lv.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{lv.categoryName}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {lv.applicantName} ({lv.applicantType} · <span className="font-mono">{lv.applicantCode}</span>) · {lv.department}
                      {lv.classSection ? ` · ${lv.classSection}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {lv.startDate} to {lv.endDate} · <strong>{lv.numDays} day(s)</strong> (Full-day leave)
                    </p>
                  </div>
                  <StatusIndicator status={lv.overallStatus} />
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">{lv.reason}</p>

                {myRec && lv.applicantId !== user.id && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-xs text-slate-500">Your decision: <strong>{myRec.decision}</strong></span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={decisionNotes[lv.id] ?? ''}
                        onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [lv.id]: e.target.value }))}
                        placeholder="Optional remark"
                        className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button type="button" onClick={() => handleDecide(lv.id, 'Approved')} className="px-3 py-1 text-xs font-semibold rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer">
                        {myRec.decision === 'Approved' ? 'Approved' : myRec.decision === 'Rejected' ? 'Revise to Approved' : 'Approve'}
                      </button>
                      <button type="button" onClick={() => handleDecide(lv.id, 'Rejected')} className="px-3 py-1 text-xs font-semibold rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer">
                        {myRec.decision === 'Rejected' ? 'Rejected' : myRec.decision === 'Approved' ? 'Revise to Rejected' : 'Reject'}
                      </button>
                    </div>
                  </div>
                )}

                {lv.history.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-1">
                    <p className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                      <History className="w-3.5 h-3.5" /> Decision History
                    </p>
                    {lv.history.map((h) => (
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
