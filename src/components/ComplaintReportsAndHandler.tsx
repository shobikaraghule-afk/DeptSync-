import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, ClipboardList, Flag, UserCheck, Wrench } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import type {
  ComplaintFeedbackItem,
  ComplaintPriority,
  ComplaintReportResponse,
} from '../shared/types';
import { ErrorBanner, LoadingState } from './StatusBadge';
import { getNowKolkata } from '../shared/dateTimeValidation';

export interface AssignableUserOption {
  id: string;
  fullName: string;
  baseRole: string;
  department: string | null;
  jobTitle: string | null;
}

const PRIORITY_BADGE: Record<ComplaintPriority, string> = {
  Low: 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700',
  Medium: 'text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-300 dark:bg-sky-950/50 dark:border-sky-800',
  High: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800',
  Urgent: 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-950/50 dark:border-rose-800',
};

const LIFECYCLE_STATUSES = [
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
  'Closed',
  'Rejected',
];

export function PriorityBadge({ priority }: { priority: ComplaintPriority }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border ${PRIORITY_BADGE[priority] ?? PRIORITY_BADGE.Medium}`}>
      <Flag className="w-3 h-3" />
      <span>{priority}</span>
    </span>
  );
}

export function ComplaintHandlerPanel({
  complaint,
  canAssign,
  assignableUsers,
  assignableDepartments,
  onUpdated,
  onError,
  onSuccess,
}: {
  complaint: ComplaintFeedbackItem;
  canAssign: boolean;
  assignableUsers: AssignableUserOption[];
  assignableDepartments: string[];
  onUpdated: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const [assignedDept, setAssignedDept] = useState(complaint.assignedDepartment ?? '');
  const [assignedTo, setAssignedTo] = useState(complaint.assignedTo ?? '');
  const [assignNote, setAssignNote] = useState('');

  const [priority, setPriority] = useState<ComplaintPriority>(complaint.priority ?? 'Medium');
  const [statusVal, setStatusVal] = useState(complaint.status === 'In Review' ? 'Under Review' : complaint.status);
  const [statusNote, setStatusNote] = useState('');

  const [actionTaken, setActionTaken] = useState('');
  const [resolutionDesc, setResolutionDesc] = useState('');
  const [resolutionDate, setResolutionDate] = useState(() => getNowKolkata().date);
  const [targetStatus, setTargetStatus] = useState<'In Progress' | 'Resolved' | 'Closed'>('Resolved');

  const [saving, setSaving] = useState(false);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/complaints/${complaint.id}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({
          assignedDepartment: assignedDept || null,
          assignedTo: assignedTo || null,
          note: assignNote.trim() || null,
        }),
      });
      setAssignNote('');
      onSuccess(`Complaint ${complaint.referenceId} assigned successfully.`);
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to assign complaint.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdatePriorityAndStatus(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (priority !== complaint.priority) {
        await apiFetch(`/api/complaints/${complaint.id}/priority`, {
          method: 'PATCH',
          body: JSON.stringify({ priority }),
        });
      }
      if (statusVal !== complaint.status || statusNote.trim()) {
        await apiFetch(`/api/complaints/${complaint.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: statusVal, note: statusNote.trim() || undefined }),
        });
      }
      setStatusNote('');
      onSuccess(`Updated ${complaint.referenceId} (${priority} priority · ${statusVal}).`);
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update priority/status.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordResolution(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/complaints/${complaint.id}/resolution`, {
        method: 'POST',
        body: JSON.stringify({
          actionTaken,
          description: resolutionDesc,
          resolutionDate,
          targetStatus,
        }),
      });
      setActionTaken('');
      setResolutionDesc('');
      onSuccess(`Resolution update recorded for ${complaint.referenceId}.`);
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record resolution update.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
          <span>
            Assigned Dept:{' '}
            <strong className="text-slate-900 dark:text-white">{complaint.assignedDepartment ?? 'Unassigned'}</strong>
          </span>
          <span>
            Handler:{' '}
            <strong className="text-slate-900 dark:text-white">{complaint.assignedToName ?? 'Unassigned'}</strong>
          </span>
          {complaint.resolvedAt && (
            <span className="text-emerald-700 dark:text-emerald-400">
              Resolved: {formatDateTime(complaint.resolvedAt)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Wrench className="w-3.5 h-3.5 text-teal-600" />
          <span>{open ? 'Hide Handler Controls' : 'Manage / Assign / Resolve'}</span>
        </button>
      </div>

      {open && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          {canAssign && (
            <form onSubmit={handleAssign} className="space-y-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                <span>Assign Department & Handler</span>
              </h4>
              <select
                value={assignedDept}
                onChange={(e) => setAssignedDept(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select Operational Department</option>
                {assignableDepartments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select Responsible Handler</option>
                {assignableUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.baseRole}{u.department ? ` · ${u.department}` : ''})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                placeholder="Assignment instructions (optional)"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={saving || (!assignedDept && !assignedTo)}
                className="w-full py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                Save Assignment
              </button>
            </form>
          )}

          <form onSubmit={handleUpdatePriorityAndStatus} className="space-y-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <ClipboardList className="w-3.5 h-3.5 text-teal-600" />
              <span>Priority & Lifecycle Status</span>
            </h4>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Priority Level</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {(['Low', 'Medium', 'High', 'Urgent'] as const).map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Lifecycle Status</label>
              <select
                value={statusVal}
                onChange={(e) => setStatusVal(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {LIFECYCLE_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              placeholder="Status update note"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              Update Priority / Status
            </button>
          </form>

          <form onSubmit={handleRecordResolution} className="space-y-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Record Resolution Update</span>
            </h4>
            <input
              type="text"
              required
              value={actionTaken}
              onChange={(e) => setActionTaken(e.target.value)}
              placeholder="Action taken (e.g. Replaced projector bulb)"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <textarea
              required
              rows={2}
              value={resolutionDesc}
              onChange={(e) => setResolutionDesc(e.target.value)}
              placeholder="Resolution details and verification notes"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={resolutionDate}
                onChange={(e) => setResolutionDate(e.target.value)}
                className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value as 'In Progress' | 'Resolved' | 'Closed')}
                className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              Save Resolution Update
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function ComplaintReportsPanel() {
  const [report, setReport] = useState<ComplaintReportResponse | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadReports(sDate = startDate, eDate = endDate) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (sDate) params.set('startDate', sDate);
      if (eDate) params.set('endDate', eDate);
      const q = params.toString();
      const res = await apiFetch<ComplaintReportResponse>(`/api/complaints/reports${q ? `?${q}` : ''}`);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaint reports.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReports('', '');
  }, []);

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-teal-600" />
            <span>Complaint Analytics & Resolution Reports</span>
          </h2>
          <p className="text-xs text-slate-500">
            Privacy-safe aggregate statistics across categories, assigned departments, priorities, and resolution trends (Anonymous identities are never exposed).
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">From Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">To Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="button"
            onClick={() => loadReports(startDate, endDate)}
            className="px-3.5 py-1.5 font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer"
          >
            Apply Range
          </button>
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                loadReports('', '');
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {loading || !report ? (
        <LoadingState label="Generating complaint report..." />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total Complaints / Feedback</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{report.total}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Pending / Open</p>
              <p className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">{report.pendingCount}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Resolved / Closed</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{report.resolvedCount}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">By Category</h3>
              {report.byCategory.length === 0 ? (
                <p className="text-xs text-slate-500">No records in range.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.byCategory.map((c) => (
                    <div key={c.category} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{c.category}</span>
                      <span className="tabular-nums text-slate-600 dark:text-slate-400">
                        Total: <strong className="text-slate-900 dark:text-white">{c.count}</strong> · Resolved: <strong className="text-emerald-600">{c.resolved}</strong> · Pending: <strong className="text-amber-600">{c.pending}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">By Assigned Department</h3>
              {report.byDepartment.length === 0 ? (
                <p className="text-xs text-slate-500">No records in range.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.byDepartment.map((d) => (
                    <div key={d.department} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{d.department}</span>
                      <span className="tabular-nums text-slate-600 dark:text-slate-400">
                        Total: <strong className="text-slate-900 dark:text-white">{d.count}</strong> · Resolved: <strong className="text-emerald-600">{d.resolved}</strong> · Pending: <strong className="text-amber-600">{d.pending}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">By Priority & Status</h3>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">Priority</p>
                  {report.byPriority.map((p) => (
                    <div key={p.priority} className="flex items-center justify-between py-0.5">
                      <span>{p.priority}</span>
                      <strong className="tabular-nums">{p.count}</strong>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">Lifecycle Status</p>
                  {report.byStatus.map((s) => (
                    <div key={s.status} className="flex items-center justify-between py-0.5">
                      <span>{s.status}</span>
                      <strong className="tabular-nums">{s.count}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">Resolution Trends (Monthly)</h3>
              {report.resolutionTrends.length === 0 ? (
                <p className="text-xs text-slate-500">No trend data available.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.resolutionTrends.map((t) => (
                    <div key={t.period} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{t.period}</span>
                      <span className="tabular-nums text-slate-600 dark:text-slate-400">
                        Submitted: <strong className="text-slate-900 dark:text-white">{t.submitted}</strong> · Resolved: <strong className="text-emerald-600">{t.resolved}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
