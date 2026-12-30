import React, { useEffect, useState } from 'react';
import { Plus, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import { ACADEMIC_YEARS, type AuthUser, type RosterStudent } from '../shared/types';
import { AcademicCategorySelect, ProgrammeSelect } from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, validateActualDateTime } from '../shared/dateTimeValidation';

interface LatecomerRecord {
  id: string;
  studentUserId: string | null;
  studentName: string;
  rollNumber: string;
  recordDate: string;
  entryTime: string;
  shift: string;
  department: string;
  classSection: string;
  reason: string | null;
  recorderId: string;
  recorderName: string;
  recorderRoleLabel: string;
  idConfiscated: boolean;
  punishmentType: string | null;
  punishmentCompleted: boolean;
  completedByName: string | null;
  completedAt: string | null;
  idReturned: boolean;
  returnedByName: string | null;
  returnedAt: string | null;
  overallStatus: string;
  createdAt: string;
}

interface AggregateLatecomerReport {
  filtersApplied: {
    department: string;
    academicYear: string;
    period: string;
    date: string;
  };
  totals: {
    totalIncidents: number;
    activeCount: number;
    completedCount: number;
    idConfiscatedCount: number;
    idReturnedCount: number;
    punishmentCompletedCount: number;
  };
  departmentBreakdown: Array<{
    department: string;
    totalIncidents: number;
    activeCount: number;
    completedCount: number;
    firstShiftCount: number;
    secondShiftCount: number;
  }>;
  academicYearBreakdown: Array<{
    academicYear: string;
    totalIncidents: number;
    activeCount: number;
    completedCount: number;
  }>;
  periodTrends: Array<{
    periodLabel: string;
    totalIncidents: number;
    activeCount: number;
    completedCount: number;
  }>;
}

export function LatecomerView({ user }: { user: AuthUser }) {
  const isAdminAggregateRole = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const [canRecord, setCanRecord] = useState(false);
  const [myRecords, setMyRecords] = useState<LatecomerRecord[]>([]);
  const [recordedByMe, setRecordedByMe] = useState<LatecomerRecord[]>([]);
  const [records, setRecords] = useState<LatecomerRecord[]>([]);
  const [aggregateReport, setAggregateReport] = useState<AggregateLatecomerReport | null>(null);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Admin Aggregate Filters
  const [aggCategory, setAggCategory] = useState('ALL');
  const [aggDept, setAggDept] = useState('ALL');
  const [aggYear, setAggYear] = useState('ALL');
  const [aggPeriod, setAggPeriod] = useState<'all' | 'daily' | 'weekly' | 'monthly'>('all');
  const [aggDate, setAggDate] = useState(() => getNowKolkata().date);

  const [viewMode, setViewMode] = useState<'active' | 'completed'>('active');
  const [showCreate, setShowCreate] = useState(false);

  const nowIst = useKolkataNow();
  const [rosterId, setRosterId] = useState('');
  const [recordDate, setRecordDate] = useState(() => getNowKolkata().date);
  const [entryTime, setEntryTime] = useState('08:45');
  const [shift, setShift] = useState<'First Shift' | 'Second Shift'>('First Shift');
  const [reason, setReason] = useState('');
  const [idConfiscated, setIdConfiscated] = useState(true);
  const [punishmentType, setPunishmentType] = useState('Thirukkural writing');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const url = isAdminAggregateRole
        ? `/api/latecomers?academicCategory=${encodeURIComponent(aggCategory)}&department=${encodeURIComponent(aggDept)}&academicYear=${encodeURIComponent(aggYear)}&period=${encodeURIComponent(aggPeriod)}&date=${encodeURIComponent(aggDate)}`
        : '/api/latecomers';

      const res = await apiFetch<{
        isAdminAggregate?: boolean;
        canRecord: boolean;
        myRecords: LatecomerRecord[];
        recordedByMe: LatecomerRecord[];
        records: LatecomerRecord[];
        aggregateReport?: AggregateLatecomerReport;
      }>(url);

      if (res.isAdminAggregate && res.aggregateReport) {
        setAggregateReport(res.aggregateReport);
        setCanRecord(false);
        setRecords([]);
      } else {
        setCanRecord(res.canRecord);
        setMyRecords(res.myRecords);
        setRecordedByMe(res.recordedByMe);
        setRecords(res.records);

        if (res.canRecord) {
          const rRes = await apiFetch<{ roster: RosterStudent[] }>('/api/roster');
          const assignable = rRes.roster.filter((s) => s.linkedUserId !== user.id && s.rollNumber);
          setRoster(assignable);
          if (assignable[0] && !rosterId) setRosterId(assignable[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load latecomer records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [isAdminAggregateRole, aggCategory, aggDept, aggYear, aggPeriod, aggDate]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const timeErr = validateActualDateTime({
      date: recordDate,
      time: entryTime,
      label: 'Latecomer entry',
      maxFutureSkewMinutes: 0,
    });
    if (timeErr) {
      setError(timeErr);
      return;
    }
    try {
      await apiFetch('/api/latecomers', {
        method: 'POST',
        body: JSON.stringify({ rosterId, recordDate, entryTime, shift, reason, idConfiscated, punishmentType }),
      });
      setSuccess('Latecomer record created in Active Records.');
      setShowCreate(false);
      setReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create record.');
    }
  }

  async function handleUpdate(id: string, payload: Record<string, unknown>) {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ overallStatus: string }>(`/api/latecomers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSuccess(
        res.overallStatus === 'Completed'
          ? 'Record completed and archived into Completed History.'
          : 'Latecomer record updated.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update latecomer record.');
    }
  }

  function renderTable(list: LatecomerRecord[], allowActions: boolean) {
    const filtered = list.filter((r) => (viewMode === 'active' ? r.overallStatus === 'Active' : r.overallStatus === 'Completed'));
    if (filtered.length === 0) {
      return (
        <EmptyState
          title={`No ${viewMode} latecomer records`}
          description={viewMode === 'active' ? 'No active latecomer items pending completion.' : 'Completed latecomer history is permanently preserved here.'}
        />
      );
    }
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3">Student & Roll Number</th>
                <th className="px-4 py-3">Date & Entry Time</th>
                <th className="px-4 py-3">Shift & Class</th>
                <th className="px-4 py-3">Recorded By</th>
                <th className="px-4 py-3">ID & Punishment</th>
                <th className="px-4 py-3">Status</th>
                {allowActions && <th className="px-4 py-3 text-right">Workflow Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900 dark:text-white">{r.studentName}</p>
                    <p className="text-xs font-mono text-slate-500">{r.rollNumber}</p>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums">
                    <p className="font-medium">{r.recordDate}</p>
                    <p className="text-slate-500">Entry: {r.entryTime}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p>{r.shift}</p>
                    <p className="text-slate-500">{r.department} · {r.classSection}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p>{r.recorderName}</p>
                    <p className="text-slate-500">{r.recorderRoleLabel}</p>
                  </td>
                  <td className="px-4 py-3 text-xs space-y-1">
                    <p>ID Confiscated: <strong>{r.idConfiscated ? 'Yes' : 'No'}</strong></p>
                    <p>Punishment: <strong>{r.punishmentType ?? 'Not assigned'}</strong> ({r.punishmentCompleted ? 'Done' : 'Pending'})</p>
                    {r.idConfiscated && (
                      <p>ID Returned: <strong>{r.idReturned ? `Yes (${r.returnedByName})` : 'Pending'}</strong></p>
                    )}
                    {r.completedAt && <p className="text-[11px] text-slate-500">Completed {formatDateTime(r.completedAt)}</p>}
                  </td>
                  <td className="px-4 py-3"><StatusIndicator status={r.overallStatus} /></td>
                  {allowActions && (
                    <td className="px-4 py-3 text-right space-y-1.5">
                      {r.overallStatus === 'Active' && r.studentUserId !== user.id ? (
                        <div className="flex flex-col items-end gap-1.5">
                          {!r.punishmentCompleted && (
                            <button
                              type="button"
                              onClick={() => handleUpdate(r.id, { punishmentCompleted: true })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Punishment Done</span>
                            </button>
                          )}
                          {r.idConfiscated && !r.idReturned && (
                            <button
                              type="button"
                              onClick={() => handleUpdate(r.id, { idReturned: true })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-[#0B1F3F] text-white hover:bg-[#133262] cursor-pointer"
                            >
                              <span>Record ID Returned</span>
                            </button>
                          )}
                        </div>
                      ) : r.studentUserId === user.id ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <ShieldAlert className="w-3 h-3" /> Cannot edit own entry
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Archived</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {isAdminAggregateRole ? 'Latecomer Aggregate Reports' : 'Latecomer Management'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isAdminAggregateRole
              ? 'Department & programme-level aggregate latecomer trends across daily, weekly, and monthly views'
              : 'Active latecomer tracking, ID confiscation & return, punishment completion, and permanent history'}
          </p>
        </div>
        {!isAdminAggregateRole && canRecord && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreate ? 'Close Form' : 'Record Latecomer'}</span>
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {isAdminAggregateRole ? (
        <div className="space-y-6">
          <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-white">Aggregate Administrative Reporting:</strong>{' '}
            Individual student names, roll numbers, and case-level entries are withheld at the {user.baseRole} oversight tier; only department/year/period summaries are shown.
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
              <AcademicCategorySelect
                mode="filter"
                value={aggCategory}
                onChange={(nextCat) => {
                  setAggCategory(nextCat);
                  setAggDept('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
              <ProgrammeSelect
                mode="filter"
                category={aggCategory}
                value={aggDept}
                onChange={setAggDept}
                includeLegacyValue={aggDept}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select value={aggYear} onChange={(e) => setAggYear(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="ALL">All Academic Years</option>
                {ACADEMIC_YEARS.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reporting Period</label>
              <select value={aggPeriod} onChange={(e) => setAggPeriod(e.target.value as typeof aggPeriod)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="all">All Recorded Dates</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly (7 days)</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reference Date</label>
              <input type="date" value={aggDate} onChange={(e) => setAggDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>

          {loading ? (
            <LoadingState />
          ) : aggregateReport ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Total Latecomer Incidents</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{aggregateReport.totals.totalIncidents}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Active Pending Follow-Up</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-amber-600">{aggregateReport.totals.activeCount}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Completed & Resolved</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-emerald-600">{aggregateReport.totals.completedCount}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">ID Returned / Confiscated</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">
                    {aggregateReport.totals.idReturnedCount} / {aggregateReport.totals.idConfiscatedCount}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Punishments done: {aggregateReport.totals.punishmentCompletedCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Department / Programme Breakdown</h2>
                  </div>
                  {aggregateReport.departmentBreakdown.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No latecomer incidents recorded for the selected filters.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-4 py-2.5">Department</th>
                            <th className="px-4 py-2.5 text-right">Total</th>
                            <th className="px-4 py-2.5 text-right">Active / Done</th>
                            <th className="px-4 py-2.5 text-right">Shift I / II</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {aggregateReport.departmentBreakdown.map((d) => (
                            <tr key={d.department}>
                              <td className="px-4 py-2.5 font-medium text-xs">{d.department}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{d.totalIncidents}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{d.activeCount} / {d.completedCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{d.firstShiftCount} / {d.secondShiftCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold">Academic Year & Period Trends</h2>
                  </div>
                  {aggregateReport.academicYearBreakdown.length === 0 && aggregateReport.periodTrends.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No trend data for the selected filters.</div>
                  ) : (
                    <div className="p-4 space-y-4">
                      {aggregateReport.academicYearBreakdown.length > 0 && (
                        <table className="w-full text-sm text-left">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                            <tr>
                              <th className="px-3 py-2">Academic Year</th>
                              <th className="px-3 py-2 text-right">Total</th>
                              <th className="px-3 py-2 text-right">Active / Done</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                            {aggregateReport.academicYearBreakdown.map((y) => (
                              <tr key={y.academicYear}>
                                <td className="px-3 py-2 font-medium">{y.academicYear}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">{y.totalIncidents}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">{y.activeCount} / {y.completedCount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {aggregateReport.periodTrends.length > 0 && (
                        <table className="w-full text-sm text-left">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                            <tr>
                              <th className="px-3 py-2">Date / Month</th>
                              <th className="px-3 py-2 text-right">Incidents</th>
                              <th className="px-3 py-2 text-right">Active / Done</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                            {aggregateReport.periodTrends.map((t) => (
                              <tr key={t.periodLabel}>
                                <td className="px-3 py-2 font-mono tabular-nums">{t.periodLabel}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">{t.totalIncidents}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">{t.activeCount} / {t.completedCount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'active' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Active Records
            </button>
            <button
              type="button"
              onClick={() => setViewMode('completed')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'completed' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Completed History
            </button>
          </div>

          {showCreate && canRecord && (
            <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">New Latecomer Entry</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Student</label>
                  <select value={rosterId} onChange={(e) => setRosterId(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {roster.map((s) => (
                      <option key={s.id} value={s.id}>{s.fullName} ({s.rollNumber} · {s.classSection})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date</label>
                  <input type="date" max={nowIst.date} value={recordDate} onChange={(e) => setRecordDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Actual College Entry Time <span className="font-normal text-slate-400">(IST now: {nowIst.time})</span>
                  </label>
                  <input type="time" max={recordDate === nowIst.date ? nowIst.time : undefined} value={entryTime} onChange={(e) => setEntryTime(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Shift</label>
                  <select value={shift} onChange={(e) => setShift(e.target.value as 'First Shift' | 'Second Shift')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="First Shift">First Shift</option>
                    <option value="Second Shift">Second Shift</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Punishment Activity</label>
                  <select value={punishmentType} onChange={(e) => setPunishmentType(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="Thirukkural writing">Thirukkural writing</option>
                    <option value="Paper bag making">Paper bag making</option>
                    <option value="Library / Campus reflection">Library / Campus reflection</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason (Optional)</label>
                  <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional reason" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={idConfiscated} onChange={(e) => setIdConfiscated(e.target.checked)} className="rounded text-teal-600" />
                <span>ID card confiscated at entry</span>
              </label>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
                  Save Record
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <LoadingState />
          ) : user.baseRole === 'Student' ? (
            <div className="space-y-8">
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">My Latecomer Records (As Student)</h2>
                {renderTable(myRecords, false)}
              </section>

              {canRecord && (
                <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Records Created by Me (As Authorised Recorder)
                  </h2>
                  {renderTable(recordedByMe, true)}
                </section>
              )}
            </div>
          ) : (
            renderTable(records, canRecord)
          )}
        </>
      )}
    </div>
  );
}
