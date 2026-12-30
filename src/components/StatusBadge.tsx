import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, XCircle, Ban, PlayCircle } from 'lucide-react';

export function StatusIndicator({ status }: { status: string }) {
  const s = status.trim();
  let icon: React.ReactNode = <Clock className="w-3.5 h-3.5 shrink-0" />;
  let tone = 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800/70';

  if (['Approved', 'Completed', 'Present', 'On time', 'Available', 'Eligible for examination', 'Resolved', 'Closed', 'Checked In', 'Fulfilled'].includes(s)) {
    icon = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    tone = 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800/70';
  } else if (['OD', 'Assigned'].includes(s)) {
    icon = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    tone = 'text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-950/50 dark:border-indigo-800/70';
  } else if (['Rejected', 'Absent', 'Cancelled', 'Expired', 'Detained / Semester Repeat', 'Unavailable'].includes(s)) {
    icon = s === 'Cancelled' ? <Ban className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />;
    tone = 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-950/50 dark:border-rose-800/70';
  } else if (['Ongoing', 'Active', 'Leave', 'In Progress', 'Under Review', 'In Review'].includes(s)) {
    icon = <PlayCircle className="w-3.5 h-3.5 shrink-0" />;
    tone = 'text-teal-700 bg-teal-50 border-teal-200 dark:text-teal-300 dark:bg-teal-950/50 dark:border-teal-800/70';
  } else if (['Upcoming', 'Not submitted', 'No sessions recorded', 'Registered'].includes(s)) {
    icon = <Clock className="w-3.5 h-3.5 shrink-0" />;
    tone = 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${tone}`}>
      {icon}
      <span>{s}</span>
    </span>
  );
}

export function LoadingState({ label = 'Loading records...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-slate-500 dark:text-slate-400">
      <Loader2 className="w-4 h-4 animate-spin text-teal-600 dark:text-teal-400" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200 text-sm">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className="text-xs font-medium underline hover:no-underline shrink-0">
          Dismiss
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200 text-sm">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className="text-xs font-medium underline hover:no-underline shrink-0">
          Dismiss
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center bg-slate-50/60 dark:bg-slate-900/40">
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
