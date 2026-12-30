import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Link2,
  MessageSquare,
  Printer,
  QrCode,
  Search,
  Settings2,
  Star,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { getNowKolkata } from '../shared/dateTimeValidation';
import type {
  AttachmentItem,
  AuthUser,
  CampusEventInfoItem,
  EventFeedbackItem,
  EventRegistrationItem,
  RegistrationFormQuestion,
} from '../shared/types';
import { formatRegistrationAnswerDisplay } from './DynamicRegistrationForm';
import { QrCodeDisplay, QrScannerPanel } from './QrTools';
import { ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';

export interface CertificatePayload {
  certificateCode: string;
  issuedAt: string;
  institutionName: string;
  institutionLocation: string;
  participantName: string;
  participantCode: string | null;
  department: string | null;
  registrationType: string;
  teamName: string | null;
  eventTitle: string;
  eventName: string;
  startDate: string | null;
  endDate: string | null;
  hallName: string | null;
  attendedAt: string;
  verifiedByName: string;
}

export function EventCertificateModal({
  certificate,
  onClose,
}: {
  certificate: CertificatePayload;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pngUrl, setPngUrl] = useState<string>('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 1120;
    canvas.height = 760;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Outer & inner navy/gold borders
    ctx.strokeStyle = '#0B1F3F';
    ctx.lineWidth = 14;
    ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

    ctx.strokeStyle = '#0D9488';
    ctx.lineWidth = 3;
    ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);

    // Header band
    ctx.fillStyle = '#0B1F3F';
    ctx.fillRect(44, 44, canvas.width - 88, 128);

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(certificate.institutionName.toUpperCase(), canvas.width / 2, 100);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#99F6E4';
    ctx.fillText(certificate.institutionLocation, canvas.width / 2, 134);

    // Title
    ctx.fillStyle = '#0B1F3F';
    ctx.font = 'bold 34px serif';
    ctx.fillText('CERTIFICATE OF PARTICIPATION', canvas.width / 2, 232);

    ctx.fillStyle = '#475569';
    ctx.font = '18px sans-serif';
    ctx.fillText('This is to certify that', canvas.width / 2, 282);

    // Recipient
    ctx.fillStyle = '#0F766E';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(certificate.participantName, canvas.width / 2, 336);

    const metaParts = [
      certificate.participantCode ? `ID: ${certificate.participantCode}` : null,
      certificate.department ? `Department: ${certificate.department}` : null,
      certificate.teamName ? `Team: ${certificate.teamName}` : null,
    ].filter(Boolean);
    if (metaParts.length > 0) {
      ctx.fillStyle = '#334155';
      ctx.font = '16px sans-serif';
      ctx.fillText(metaParts.join('   ·   '), canvas.width / 2, 372);
    }

    ctx.fillStyle = '#475569';
    ctx.font = '18px sans-serif';
    ctx.fillText('actively participated with verified attendance in the college event', canvas.width / 2, 422);

    ctx.fillStyle = '#0B1F3F';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(certificate.eventTitle, canvas.width / 2, 468);

    const scheduleParts = [
      certificate.startDate ? `Date: ${certificate.startDate}${certificate.endDate && certificate.endDate !== certificate.startDate ? ` to ${certificate.endDate}` : ''}` : null,
      certificate.hallName ? `Venue: ${certificate.hallName}` : null,
    ].filter(Boolean);
    if (scheduleParts.length > 0) {
      ctx.fillStyle = '#475569';
      ctx.font = '16px sans-serif';
      ctx.fillText(scheduleParts.join('   ·   '), canvas.width / 2, 506);
    }

    // Footer verification metadata
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(110, 622);
    ctx.lineTo(390, 622);
    ctx.moveTo(730, 622);
    ctx.lineTo(1010, 622);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(certificate.verifiedByName, 250, 646);
    ctx.fillText(certificate.certificateCode, 870, 646);

    ctx.fillStyle = '#64748B';
    ctx.font = '13px sans-serif';
    ctx.fillText('Verified Attendance Coordinator / Organiser', 250, 670);
    ctx.fillText(`Issued: ${certificate.issuedAt.slice(0, 10)}`, 870, 670);

    setPngUrl(canvas.toDataURL('image/png'));
  }, [certificate]);

  function handleDownloadPng() {
    if (!pngUrl) return;
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `${certificate.certificateCode}-${certificate.participantName.replace(/[^a-z0-9]+/gi, '_')}.png`;
    a.click();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto print:bg-white print:p-0">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full p-5 space-y-4 shadow-xl print:border-0 print:shadow-none">
        <div className="flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-teal-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Verified Participation Certificate · {certificate.certificateCode}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close certificate preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <canvas ref={canvasRef} className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-700" />
      </div>
    </div>
  );
}

export function EventApprovalBar({
  item,
  canApprove,
  currentUserId,
  currentUserRole,
  onUpdated,
  onError,
  onSuccess,
}: {
  item: CampusEventInfoItem;
  canApprove: boolean;
  currentUserId: string;
  currentUserRole: string;
  onUpdated: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}) {
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (item.category !== 'Events') return null;

  const canActNow =
    canApprove &&
    item.approvalStatus === 'Pending Approval' &&
    (item.publisherId !== currentUserId || currentUserRole === 'Super Admin');

  async function decide(decision: 'Approved' | 'Rejected') {
    setSubmitting(true);
    try {
      await apiFetch(`/api/events-info/${item.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, note }),
      });
      setNote('');
      onSuccess(`Event "${item.title}" ${decision.toLowerCase()}.`);
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update event approval.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500">Approval Status:</span>
          <StatusIndicator status={item.approvalStatus} />
          {item.approvedByName && (
            <span className="text-slate-500">
              by {item.approvedByName} {item.approvedAt ? `· ${formatDateTime(item.approvedAt)}` : ''}
            </span>
          )}
        </div>
        {item.hallName && (
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <Building2 className="w-3.5 h-3.5 text-teal-600" />
            <span className="font-medium">{item.hallName}</span>
            {item.hallCapacityLabel && <span className="text-slate-400">({item.hallCapacityLabel} seats)</span>}
            {item.hallBookingStatus && <StatusIndicator status={item.hallBookingStatus} />}
          </div>
        )}
      </div>

      {item.approvalNote && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Approval Note: <span className="font-medium text-slate-800 dark:text-slate-200">{item.approvalNote}</span>
        </p>
      )}

      {canActNow && (
        <div className="flex flex-col sm:flex-row gap-2 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-lg p-3">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Approval or rejection remarks (optional)"
            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => decide('Approved')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Approve Event</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => decide('Rejected')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Reject</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ParticipantEventActions({
  item,
  canManage,
  onOpenManage,
  onOpenRegistrationForm,
  onOpenFormBuilder,
  onUpdated,
  onError,
  onSuccess,
}: {
  item: CampusEventInfoItem;
  canManage: boolean;
  onOpenManage: () => void;
  onOpenRegistrationForm: () => void;
  onOpenFormBuilder: () => void;
  onUpdated: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}) {
  const [showQrModal, setShowQrModal] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [certificate, setCertificate] = useState<CertificatePayload | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [rating, setRating] = useState(5);
  const [comments, setComments] = useState('');

  if (item.category !== 'Events') return null;

  const myReg = item.myRegistration;
  const hasActiveReg = Boolean(myReg && myReg.status !== 'Cancelled');
  const allowedMode = item.registrationMode ?? 'Both';
  const formSummary = item.registrationFormSummary;
  const todayDate = getNowKolkata().date;
  const isCancelled = item.eventStatus === 'Cancelled';
  const isUnpublished = item.publicationStatus === 'Unpublished';
  const formClosedByDate = Boolean(
    (formSummary?.openDate && todayDate < formSummary.openDate) ||
      (formSummary?.closeDate && todayDate > formSummary.closeDate) ||
      (!formSummary?.closeDate && item.registrationDeadline && todayDate > item.registrationDeadline)
  );
  const isFormOpen =
    item.approvalStatus === 'Approved' &&
    !isCancelled &&
    !isUnpublished &&
    formSummary?.exists &&
    formSummary.formStatus === 'Published' &&
    !formClosedByDate;

  async function handleCancelReg() {
    if (!myReg) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/events-info/${item.id}/registrations/${myReg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      onSuccess('Your event registration was cancelled.');
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to cancel registration.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch(`/api/events-info/${item.id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comments }),
      });
      setShowFeedbackForm(false);
      setComments('');
      onSuccess('Thank you! Your post-event feedback has been recorded.');
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenCertificate() {
    if (!myReg) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ certificate: CertificatePayload }>(`/api/events-info/${item.id}/certificates/${myReg.id}/issue`, {
        method: 'POST',
      });
      setCertificate(res.certificate);
      await onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Certificate unavailable.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyRegLink() {
    const url = `${window.location.origin}${window.location.pathname}#event-reg=${item.id}`;
    try {
      await navigator.clipboard.writeText(url);
      onSuccess('Registration form link copied to clipboard.');
    } catch {
      onSuccess(`Registration link: #event-reg=${item.id}`);
    }
  }

  return (
    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-teal-600" />
            <span>Registered: <strong className="text-slate-900 dark:text-white tabular-nums">{item.registrationCount ?? 0}</strong></span>
          </span>
          <span>Attended: <strong className="text-slate-900 dark:text-white tabular-nums">{item.attendedCount ?? 0}</strong></span>
          <span>Mode: <strong className="text-slate-900 dark:text-white">{allowedMode}</strong></span>
          {formSummary?.exists ? (
            <span className="tabular-nums">
              Form: <strong className="text-slate-900 dark:text-white">{formSummary.formStatus}</strong> ({formSummary.questionCount} questions)
            </span>
          ) : (
            <span>Form: <strong className="text-slate-700 dark:text-slate-300">Not configured</strong></span>
          )}
          {(formSummary?.closeDate || item.registrationDeadline) && (
            <span>Closes: <strong className="tabular-nums">{formSummary?.closeDate || item.registrationDeadline}</strong></span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {item.approvalStatus === 'Approved' && !hasActiveReg && (
            <button
              type="button"
              onClick={onOpenRegistrationForm}
              disabled={isCancelled || isUnpublished}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50 ${
                isFormOpen
                  ? 'bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700'
                  : 'border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>
                {isCancelled
                  ? 'Event Cancelled'
                  : isUnpublished
                    ? 'Unpublished'
                    : isFormOpen
                      ? 'Open Registration Form'
                      : formSummary?.formStatus === 'Closed' || formClosedByDate
                        ? 'Registration Closed'
                        : 'Registration Form (Not Open)'}
              </span>
            </button>
          )}

          {isFormOpen && (
            <button
              type="button"
              onClick={handleCopyRegLink}
              title="Copy direct link to registration form"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-teal-600" />
              <span>Copy Form Link</span>
            </button>
          )}

          {hasActiveReg && myReg && (
            <>
              <StatusIndicator status={myReg.status} />
              <button
                type="button"
                onClick={onOpenRegistrationForm}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                <span>My Submission</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQrModal((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{showQrModal ? 'Hide Attendance QR' : 'Event Attendance QR'}</span>
              </button>
              {myReg.status === 'Registered' && !isCancelled && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCancelReg}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 cursor-pointer"
                >
                  Cancel Reg
                </button>
              )}
              {myReg.status === 'Checked In' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleOpenCertificate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>{myReg.certificateCode ? 'View Certificate' : 'Generate Certificate'}</span>
                </button>
              )}
              {!isCancelled && !item.myFeedbackSubmitted && (
                <button
                  type="button"
                  onClick={() => setShowFeedbackForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
                  <span>Submit Feedback</span>
                </button>
              )}
              {item.myFeedbackSubmitted && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">Feedback submitted</span>
              )}
            </>
          )}

          {canManage && (
            <>
              <button
                type="button"
                onClick={onOpenFormBuilder}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-300 dark:border-teal-700 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/40 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{formSummary?.exists ? 'Registration Form Builder' : 'Create Registration Form'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenManage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-teal-600" />
                <span>Manage Event</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showQrModal && myReg && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20 p-4 flex flex-col sm:flex-row items-center gap-4">
          <QrCodeDisplay value={myReg.qrToken} label={`${item.title} · ${myReg.participantName}`} size={160} />
          <div className="space-y-1.5 text-xs">
            <p className="font-semibold text-slate-900 dark:text-white">Your Unique Event Attendance QR Pass</p>
            <p className="text-slate-600 dark:text-slate-300">
              Type: <strong>{myReg.registrationType}</strong>{myReg.teamName ? ` · Team: ${myReg.teamName}` : ''}
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Present this QR code to the event coordinator or faculty organiser at the venue for verified attendance check-in.
            </p>
            {myReg.attendedAt && (
              <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                Checked in at {formatDateTime(myReg.attendedAt)} ({myReg.attendanceRecordedByName ?? 'Organiser'})
              </p>
            )}
          </div>
        </div>
      )}

      {showFeedbackForm && (
        <form onSubmit={handleSubmitFeedback} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">Post-Event Feedback</h4>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-400">Rating:</span>
            {[1, 2, 3, 4, 5].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setRating(num)}
                className={`p-1 rounded cursor-pointer ${rating >= num ? 'text-amber-500' : 'text-slate-300 dark:text-slate-700'}`}
                aria-label={`Rate ${num} stars`}
              >
                <Star className="w-4 h-4 fill-current" />
              </button>
            ))}
          </div>
          <textarea
            required
            rows={2}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="Share your feedback on event organisation, sessions, and venue..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowFeedbackForm(false)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer">
              Submit Feedback
            </button>
          </div>
        </form>
      )}

      {certificate && <EventCertificateModal certificate={certificate} onClose={() => setCertificate(null)} />}
    </div>
  );
}

interface RosterOption {
  rosterId: string;
  userId: string | null;
  fullName: string;
  rollNumber: string | null;
  department: string | null;
  classSection: string | null;
}

function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function OrganiserEventManagerModal({
  event,
  onClose,
  onOpenFormBuilder,
  onParentUpdated,
}: {
  event: CampusEventInfoItem;
  user: AuthUser;
  onClose: () => void;
  onOpenFormBuilder?: () => void;
  onParentUpdated: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'participants' | 'qr' | 'feedback' | 'details'>('participants');
  const [registrations, setRegistrations] = useState<EventRegistrationItem[]>([]);
  const [formQuestions, setFormQuestions] = useState<RegistrationFormQuestion[]>([]);
  const [formStatus, setFormStatus] = useState<string | null>(null);
  const [rosterOptions, setRosterOptions] = useState<RosterOption[]>([]);
  const [feedbackList, setFeedbackList] = useState<EventFeedbackItem[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [certificate, setCertificate] = useState<CertificatePayload | null>(null);
  const [viewingResponse, setViewingResponse] = useState<EventRegistrationItem | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Registered' | 'Checked In' | 'Cancelled'>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | 'Individual' | 'Team'>('All');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'name'>('newest');

  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedRosterUserId, setSelectedRosterUserId] = useState('');
  const [addType, setAddType] = useState<'Individual' | 'Team'>('Individual');
  const [addName, setAddName] = useState('');
  const [addCode, setAddCode] = useState('');
  const [addDept, setAddDept] = useState('');
  const [addTeamName, setAddTeamName] = useState('');

  const isEventCancelled = event.eventStatus === 'Cancelled';

  async function loadDetails() {
    setLoading(true);
    setError(null);
    try {
      const [regRes, fbRes] = await Promise.all([
        apiFetch<{
          registrations: EventRegistrationItem[];
          rosterOptions: RosterOption[];
          formQuestions?: RegistrationFormQuestion[];
          formStatus?: string | null;
        }>(`/api/events-info/${event.id}/registrations`),
        apiFetch<{ averageRating: number | null; feedback: EventFeedbackItem[] }>(`/api/events-info/${event.id}/feedback`),
      ]);
      setRegistrations(regRes.registrations);
      setFormQuestions(regRes.formQuestions ?? []);
      setFormStatus(regRes.formStatus ?? null);
      setRosterOptions(regRes.rosterOptions);
      setFeedbackList(fbRes.feedback);
      setAvgRating(fbRes.averageRating);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load event management details.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetails();
  }, [event.id]);

  const filteredRegistrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = registrations.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (typeFilter !== 'All' && r.registrationType !== typeFilter) return false;
      if (!q) return true;
      const inMeta = [r.participantName, r.participantCode, r.teamName, r.department, r.qrToken]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
      const inMembers = r.teamMembers.some((m) => m.name.toLowerCase().includes(q));
      const inResponses = (r.responses ?? []).some((ans) =>
        formatRegistrationAnswerDisplay(ans.value).toLowerCase().includes(q)
      );
      return inMeta || inMembers || inResponses;
    });

    list.sort((a, b) => {
      if (sortOrder === 'name') return a.participantName.localeCompare(b.participantName);
      if (sortOrder === 'oldest') return a.createdAt.localeCompare(b.createdAt);
      return b.createdAt.localeCompare(a.createdAt);
    });
    return list;
  }, [registrations, searchQuery, statusFilter, typeFilter, sortOrder]);

  function handleExportCsv() {
    const questionHeaders = formQuestions.map((q) => q.title);
    const headers = [
      'Registration ID',
      'Participant Name',
      'Roll / Institutional ID',
      'Department / Programme',
      'Registration Type',
      'Team Name',
      'Team Members',
      'Status',
      'Submitted At',
      'Attended At',
      'Certificate Code',
      ...questionHeaders,
    ];

    const rows = filteredRegistrations.map((r) => {
      const answerByQId = new Map((r.responses ?? []).map((ans) => [ans.questionId, ans]));
      const dynamicCells = formQuestions.map((q) => {
        const entry = answerByQId.get(q.id);
        return entry ? formatRegistrationAnswerDisplay(entry.value) : '';
      });
      return [
        r.id,
        r.participantName,
        r.participantCode ?? '',
        r.department ?? '',
        r.registrationType,
        r.teamName ?? '',
        r.teamMembers.map((m) => `${m.name}${m.rollNumber ? ` (${m.rollNumber})` : ''}`).join('; '),
        r.status,
        r.createdAt,
        r.attendedAt ?? '',
        r.certificateCode ?? '',
        ...dynamicCells,
      ].map(sanitizeCsvCell).join(',');
    });

    const csv = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${event.title.replace(/[^a-z0-9]+/gi, '_')}-registrations.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleAddParticipant(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/events-info/${event.id}/registrations`, {
        method: 'POST',
        body: JSON.stringify({
          addedByOrganiser: true,
          registrationType: addType,
          teamName: addType === 'Team' ? addTeamName : null,
          participantUserId: selectedRosterUserId || null,
          participantName: addName.trim(),
          participantCode: addCode.trim() || null,
          department: addDept.trim() || null,
        }),
      });
      setShowAddForm(false);
      setSelectedRosterUserId('');
      setAddName('');
      setAddCode('');
      setAddDept('');
      setAddTeamName('');
      setSuccess('Participant / Team registered successfully.');
      await loadDetails();
      await onParentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add participant.');
    }
  }

  async function handleScanToken(qrToken: string) {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ registration: EventRegistrationItem }>(`/api/events-info/${event.id}/attendance/scan`, {
        method: 'POST',
        body: JSON.stringify({ qrToken }),
      });
      setSuccess(`Verified check-in for ${res.registration.participantName}${res.registration.teamName ? ` (Team: ${res.registration.teamName})` : ''}.`);
      await loadDetails();
      await onParentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR attendance scan failed.');
    }
  }

  async function handleManualCheckIn(regId: string, status: 'Checked In' | 'Cancelled' | 'Registered') {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/events-info/${event.id}/registrations/${regId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccess(`Participant status updated to ${status}.`);
      await loadDetails();
      await onParentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update registration status.');
    }
  }

  async function handleIssueCertificate(regId: string) {
    setError(null);
    try {
      const res = await apiFetch<{ certificate: CertificatePayload }>(`/api/events-info/${event.id}/certificates/${regId}/issue`, {
        method: 'POST',
      });
      setCertificate(res.certificate);
      await loadDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate certificate.');
    }
  }

  const totalActive = registrations.filter((r) => r.status !== 'Cancelled').length;
  const totalCheckedIn = registrations.filter((r) => r.status === 'Checked In').length;
  const totalCancelled = registrations.filter((r) => r.status === 'Cancelled').length;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{event.title}</h2>
              {isEventCancelled && <StatusIndicator status="Cancelled" />}
              {event.publicationStatus === 'Unpublished' && <StatusIndicator status="Pending Approval" />}
            </div>
            <p className="text-xs text-slate-500">
              Event Organiser Console · {event.approvalStatus}
              {formStatus ? ` · Form: ${formStatus}` : ''}
              {event.hallName ? ` · Venue: ${event.hallName} (${event.hallBookingStatus ?? 'Linked'})` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenFormBuilder && (
              <button
                type="button"
                onClick={onOpenFormBuilder}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Registration Form Builder</span>
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer" aria-label="Close modal">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
          {[
            { id: 'participants' as const, label: `Registrations & Responses (${totalActive})` },
            { id: 'qr' as const, label: 'QR Attendance Scanner' },
            { id: 'feedback' as const, label: `Feedback (${feedbackList.length})` },
            { id: 'details' as const, label: 'Approval, Venue & Lifecycle History' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 cursor-pointer ${
                tab === t.id
                  ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
          <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />
          {isEventCancelled && (
            <ErrorBanner
              message={`This event was cancelled${event.cancelledByName ? ` by ${event.cancelledByName}` : ''}${event.cancelReason ? `: ${event.cancelReason}` : '.'} Existing registration records are preserved; new registrations and attendance check-ins are locked.`}
            />
          )}

          {loading ? (
            <LoadingState />
          ) : tab === 'participants' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <span className="text-[11px] text-slate-500 block">Total Records</span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{registrations.length}</span>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <span className="text-[11px] text-slate-500 block">Active Registrations</span>
                  <span className="text-lg font-bold text-teal-700 dark:text-teal-400 tabular-nums">{totalActive}</span>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <span className="text-[11px] text-slate-500 block">Checked In</span>
                  <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{totalCheckedIn}</span>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <span className="text-[11px] text-slate-500 block">Cancelled</span>
                  <span className="text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums">{totalCancelled}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                  <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search participant, team, answer..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Registered">Registered</option>
                    <option value="Checked In">Checked In</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="All">All Types</option>
                    <option value="Individual">Individual</option>
                    <option value="Team">Team</option>
                  </select>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as typeof sortOrder)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                    <option value="name">Name (A–Z)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {registrations.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600" />
                      <span>Export CSV ({filteredRegistrations.length})</span>
                    </button>
                  )}
                  {event.approvalStatus === 'Approved' && !isEventCancelled && (
                    <button
                      type="button"
                      onClick={() => setShowAddForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{showAddForm ? 'Close Form' : 'Add Participant / Team'}</span>
                    </button>
                  )}
                </div>
              </div>

              {showAddForm && (
                <form onSubmit={handleAddParticipant} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Select From Approved Roster (Optional)</label>
                      <select
                        value={selectedRosterUserId}
                        onChange={(e) => {
                          const uid = e.target.value;
                          setSelectedRosterUserId(uid);
                          const match = rosterOptions.find((o) => o.userId === uid);
                          if (match) {
                            setAddName(match.fullName);
                            setAddCode(match.rollNumber ?? '');
                            setAddDept(match.department ?? '');
                          }
                        }}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="">Manual / External Entry</option>
                        {rosterOptions
                          .filter((o) => Boolean(o.userId))
                          .map((o) => (
                            <option key={o.rosterId} value={o.userId!}>
                              {o.fullName} ({o.rollNumber ?? 'No Roll'})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Registration Type</label>
                      <select
                        value={addType}
                        onChange={(e) => setAddType(e.target.value as 'Individual' | 'Team')}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="Individual">Individual</option>
                        <option value="Team">Team</option>
                      </select>
                    </div>
                    {addType === 'Team' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Team Name *</label>
                        <input
                          type="text"
                          required
                          value={addTeamName}
                          onChange={(e) => setAddTeamName(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Participant / Lead Name *</label>
                      <input
                        type="text"
                        required
                        value={addName}
                        onChange={(e) => setAddName(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Roll No / Institutional ID</label>
                      <input
                        type="text"
                        value={addCode}
                        onChange={(e) => setAddCode(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Department / Programme</label>
                      <input
                        type="text"
                        value={addDept}
                        onChange={(e) => setAddDept(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowAddForm(false)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                      Cancel
                    </button>
                    <button type="submit" className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer">
                      Save Registration
                    </button>
                  </div>
                </form>
              )}

              {filteredRegistrations.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  {registrations.length === 0 ? 'No participants registered yet.' : 'No registrations match your current search/filter.'}
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Participant</th>
                        <th className="py-2.5 px-3 font-semibold">Type / Team</th>
                        <th className="py-2.5 px-3 font-semibold">Form Responses</th>
                        <th className="py-2.5 px-3 font-semibold">QR Token</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredRegistrations.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-900 dark:text-white">{r.participantName}</p>
                            <p className="text-[11px] text-slate-500">
                              {r.participantCode ?? 'No ID'}{r.department ? ` · ${r.department}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-medium">{r.registrationType}{r.teamName ? ` · ${r.teamName}` : ''}</p>
                            {r.teamMembers.length > 0 && (
                              <p className="text-[11px] text-slate-500">
                                Members: {r.teamMembers.map((m) => m.name).join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {r.responses && r.responses.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setViewingResponse(r)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
                              >
                                <Eye className="w-3 h-3 text-teal-600" />
                                <span>View ({r.responses.length})</span>
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 select-all">
                            {r.qrToken}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusIndicator status={r.status} />
                            {r.attendedAt && (
                              <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{formatDateTime(r.attendedAt)}</p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                            {r.status === 'Registered' && !isEventCancelled && (
                              <button
                                type="button"
                                onClick={() => handleManualCheckIn(r.id, 'Checked In')}
                                className="px-2.5 py-1 rounded bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
                              >
                                Check In
                              </button>
                            )}
                            {r.status === 'Checked In' && (
                              <button
                                type="button"
                                onClick={() => handleIssueCertificate(r.id)}
                                className="px-2.5 py-1 rounded bg-emerald-600 text-white font-medium hover:bg-emerald-700 cursor-pointer"
                              >
                                {r.certificateCode ? 'View Certificate' : 'Issue Certificate'}
                              </button>
                            )}
                            {r.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => handleManualCheckIn(r.id, 'Cancelled')}
                                className="px-2 py-1 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {viewingResponse && (
                <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-slate-50 dark:bg-slate-950/70 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        Submitted Registration Response — {viewingResponse.participantName}
                      </h4>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {viewingResponse.participantCode ?? 'No ID'} · Submitted {formatDateTime(viewingResponse.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewingResponse(null)}
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {(viewingResponse.responses ?? []).map((ans, idx) => {
                      const fileObj =
                        ans.value && typeof ans.value === 'object' && !Array.isArray(ans.value)
                          ? (ans.value as AttachmentItem)
                          : null;
                      const isUrl = ans.answerType === 'url' && typeof ans.value === 'string' && /^https?:\/\//i.test(ans.value);
                      return (
                        <div key={idx} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-slate-500">{ans.questionTitle}</p>
                          {fileObj && fileObj.url ? (
                            <div className="space-y-1.5">
                              <a
                                href={fileObj.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-400 font-medium hover:underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>{fileObj.name}</span>
                              </a>
                              {fileObj.mimeType?.startsWith('image/') && (
                                <img
                                  src={fileObj.url}
                                  alt={fileObj.name}
                                  className="max-h-36 rounded border border-slate-200 dark:border-slate-700 object-contain"
                                />
                              )}
                            </div>
                          ) : isUrl ? (
                            <a
                              href={String(ans.value)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium hover:underline break-all"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span>{String(ans.value)}</span>
                            </a>
                          ) : (
                            <p className="text-slate-900 dark:text-white font-medium whitespace-pre-wrap">
                              {formatRegistrationAnswerDisplay(ans.value)}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : tab === 'qr' ? (
            <div className="space-y-4">
              {isEventCancelled ? (
                <ErrorBanner message="QR Attendance verification is disabled because this event has been cancelled." />
              ) : (
                <QrScannerPanel
                  title="Event Attendance QR Verification"
                  subtitle="Scan a registered participant's Event Attendance QR pass using camera, image upload, or token entry."
                  placeholder="Paste or scan DS-EVT:... token"
                  actionLabel="Verify Attendance"
                  onDetected={handleScanToken}
                />
              )}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Verified Check-In Log ({totalCheckedIn})
                </h4>
                {totalCheckedIn === 0 ? (
                  <p className="text-xs text-slate-500">No participants checked in yet.</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {registrations
                      .filter((r) => r.status === 'Checked In')
                      .map((r) => (
                        <div key={r.id} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {r.participantName}{r.teamName ? ` (${r.teamName})` : ''}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {r.attendedAt ? formatDateTime(r.attendedAt) : ''} · By {r.attendanceRecordedByName ?? 'Organiser'}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'feedback' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <span className="text-slate-500 block">Total Responses</span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{feedbackList.length}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Average Rating</span>
                  <span className="text-lg font-bold text-amber-600 tabular-nums">{avgRating !== null ? `${avgRating} / 5` : '—'}</span>
                </div>
              </div>
              {feedbackList.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No post-event feedback submitted yet.</p>
              ) : (
                <div className="space-y-3">
                  {feedbackList.map((fb) => (
                    <div key={fb.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">{fb.participantName}</span>
                        <span className="text-amber-600 font-semibold tabular-nums">{fb.rating} / 5 ★</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300">{fb.comments}</p>
                      <p className="text-[10px] text-slate-400 tabular-nums">{formatDateTime(fb.createdAt)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">Publication & Event Lifecycle Status</h4>
                <p className="text-slate-600 dark:text-slate-300">
                  Publication: <strong>{event.publicationStatus ?? 'Published'}</strong>
                  {' · '}Event Status: <strong>{event.eventStatus ?? 'Active'}</strong>
                  {' · '}Approval: <strong>{event.approvalStatus}</strong>
                </p>
                {event.eventStatus === 'Cancelled' && (
                  <p className="text-rose-700 dark:text-rose-300">
                    Cancelled by {event.cancelledByName ?? 'Organiser'} {event.cancelledAt ? `on ${formatDateTime(event.cancelledAt)}` : ''}
                    {event.cancelReason ? ` — Reason: ${event.cancelReason}` : ''}
                  </p>
                )}
                {event.publicationStatus === 'Unpublished' && event.unpublishedAt && (
                  <p className="text-amber-700 dark:text-amber-300">
                    Unpublished by {event.unpublishedByName ?? 'Creator'} on {formatDateTime(event.unpublishedAt)}
                  </p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">Hall Venue Integration</h4>
                {event.hallName ? (
                  <p className="text-slate-600 dark:text-slate-300">
                    Booked Hall: <strong>{event.hallName}</strong>{event.hallCapacityLabel ? ` (Capacity: ${event.hallCapacityLabel})` : ''} · Booking Status:{' '}
                    <strong>{event.hallBookingStatus ?? 'Linked'}</strong>
                  </p>
                ) : (
                  <p className="text-slate-500">No campus hall venue linked to this event. Edit the event to reserve an available hall.</p>
                )}
                {event.scheduleNotes && <p className="text-slate-600 dark:text-slate-400">Schedule Notes: {event.scheduleNotes}</p>}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">Approval & Lifecycle History</h4>
                {(!event.approvalHistory || event.approvalHistory.length === 0) ? (
                  <p className="text-slate-500">No approval log entries recorded.</p>
                ) : (
                  <div className="space-y-1.5">
                    {event.approvalHistory.map((h, i) => (
                      <p key={i} className="text-slate-600 dark:text-slate-400">
                        <strong className="text-slate-900 dark:text-white">{h.status}</strong> · {h.note} ({h.actorName} · {formatDateTime(h.changedAt)})
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {certificate && <EventCertificateModal certificate={certificate} onClose={() => setCertificate(null)} />}
    </div>
  );
}
