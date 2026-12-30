import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Lock,
  Plus,
  Send,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, uploadFiles } from '../lib/api';
import type {
  AttachmentItem,
  CampusEventInfoItem,
  EventRegistrationFormConfig,
  EventRegistrationItem,
  RegistrationFormQuestion,
  RegistrationQuestionType,
} from '../shared/types';
import { QrCodeDisplay } from './QrTools';
import { ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';

export const QUESTION_TYPE_OPTIONS: Array<{ value: RegistrationQuestionType; label: string }> = [
  { value: 'short_answer', label: 'Short answer' },
  { value: 'long_answer', label: 'Long answer (Paragraph)' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'multiple_choice', label: 'Multiple choice (Single select)' },
  { value: 'checkboxes', label: 'Checkboxes (Multi select)' },
  { value: 'file_upload', label: 'File upload' },
  { value: 'image_upload', label: 'Image upload' },
  { value: 'url', label: 'Link / URL' },
  { value: 'date', label: 'Date' },
  { value: 'number', label: 'Number' },
];

const CHOICE_TYPES = new Set<RegistrationQuestionType>(['dropdown', 'multiple_choice', 'checkboxes']);

function createEmptyQuestion(type: RegistrationQuestionType = 'short_answer'): RegistrationFormQuestion {
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    title: '',
    description: '',
    type,
    required: false,
    options: CHOICE_TYPES.has(type) ? ['Option 1'] : undefined,
    validation: type === 'image_upload'
      ? { allowedFileTypes: ['.png', '.jpg', '.jpeg', '.webp'], maxFileSizeMb: 5 }
      : type === 'file_upload'
        ? { maxFileSizeMb: 10 }
        : undefined,
  };
}

export function formatRegistrationAnswerDisplay(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
  if (typeof val === 'object' && 'name' in val) {
    return String((val as AttachmentItem).name || 'Uploaded file');
  }
  return String(val);
}

export function DynamicQuestionsRenderer({
  questions,
  answers,
  onChangeAnswer,
  previewOnly = false,
  onUploadError,
}: {
  questions: RegistrationFormQuestion[];
  answers: Record<string, unknown>;
  onChangeAnswer: (questionId: string, value: unknown) => void;
  previewOnly?: boolean;
  onUploadError?: (msg: string) => void;
}) {
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  async function handleFileSelect(q: RegistrationFormQuestion, fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    const v = q.validation ?? {};

    if (q.type === 'image_upload' && !file.type.startsWith('image/')) {
      onUploadError?.(`"${q.title}" requires an image file.`);
      return;
    }
    if (v.allowedFileTypes && v.allowedFileTypes.length > 0) {
      const lower = file.name.toLowerCase();
      const matches = v.allowedFileTypes.some((ext) => lower.endsWith(ext.toLowerCase()));
      if (!matches) {
        onUploadError?.(`"${q.title}" only allows: ${v.allowedFileTypes.join(', ')}`);
        return;
      }
    }
    if (v.maxFileSizeMb && file.size > v.maxFileSizeMb * 1024 * 1024) {
      onUploadError?.(`"${q.title}" file exceeds the ${v.maxFileSizeMb} MB size limit.`);
      return;
    }

    if (previewOnly) {
      onChangeAnswer(q.id, {
        name: file.name,
        url: '',
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
      });
      return;
    }

    setUploadingId(q.id);
    try {
      const uploaded = await uploadFiles([file]);
      if (uploaded[0]) {
        onChangeAnswer(q.id, uploaded[0]);
      }
    } catch (err) {
      onUploadError?.(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingId(null);
    }
  }

  if (questions.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 text-center">
        No additional custom questions have been added to this registration form.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {questions.map((q, idx) => {
        const val = answers[q.id];
        const v = q.validation ?? {};
        const attached =
          val && typeof val === 'object' && !Array.isArray(val) ? (val as AttachmentItem) : null;

        return (
          <div
            key={q.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <label className="text-sm font-semibold text-slate-900 dark:text-white">
                <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                  {idx + 1}.
                </span>
                {q.title || 'Untitled Question'}
                {q.required && <span className="text-rose-600 ml-1">*</span>}
              </label>
            </div>
            {q.description && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{q.description}</p>
            )}

            {q.type === 'short_answer' && (
              <input
                type="text"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                minLength={v.minLength ?? undefined}
                maxLength={v.maxLength ?? undefined}
                placeholder="Your short answer"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            )}

            {q.type === 'long_answer' && (
              <textarea
                rows={3}
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                minLength={v.minLength ?? undefined}
                maxLength={v.maxLength ?? undefined}
                placeholder="Your detailed answer"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            )}

            {q.type === 'dropdown' && (
              <select
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="">Select an option</option>
                {(q.options ?? []).map((opt, oIdx) => (
                  <option key={oIdx} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            )}

            {q.type === 'multiple_choice' && (
              <div className="space-y-1.5 pt-1">
                {(q.options ?? []).map((opt, oIdx) => (
                  <label
                    key={oIdx}
                    className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <input
                      type="radio"
                      name={`q-${q.id}`}
                      checked={val === opt}
                      onChange={() => onChangeAnswer(q.id, opt)}
                      className="text-teal-600"
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            )}

            {q.type === 'checkboxes' && (
              <div className="space-y-1.5 pt-1">
                {(q.options ?? []).map((opt, oIdx) => {
                  const selected = Array.isArray(val) ? (val as string[]) : [];
                  const checked = selected.includes(opt);
                  return (
                    <label
                      key={oIdx}
                      className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            onChangeAnswer(q.id, [...selected, opt]);
                          } else {
                            onChangeAnswer(
                              q.id,
                              selected.filter((x) => x !== opt)
                            );
                          }
                        }}
                        className="rounded text-teal-600"
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {q.type === 'url' && (
              <input
                type="url"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                placeholder="https://example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            )}

            {q.type === 'date' && (
              <input
                type="date"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                className="w-full sm:w-64 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            )}

            {q.type === 'number' && (
              <input
                type="number"
                step="any"
                min={v.min ?? undefined}
                max={v.max ?? undefined}
                value={val !== undefined && val !== null ? String(val) : ''}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                required={q.required && !previewOnly}
                placeholder="Enter a number"
                className="w-full sm:w-64 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
              />
            )}

            {(q.type === 'file_upload' || q.type === 'image_upload') && (
              <div className="space-y-2 pt-1">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  {q.type === 'image_upload' ? (
                    <ImageIcon className="w-4 h-4 text-teal-600" />
                  ) : (
                    <Upload className="w-4 h-4 text-teal-600" />
                  )}
                  <span>
                    {uploadingId === q.id
                      ? 'Uploading...'
                      : attached
                        ? 'Replace File'
                        : q.type === 'image_upload'
                          ? 'Upload Image'
                          : 'Upload File'}
                  </span>
                  <input
                    type="file"
                    accept={
                      v.allowedFileTypes && v.allowedFileTypes.length > 0
                        ? v.allowedFileTypes.join(',')
                        : q.type === 'image_upload'
                          ? 'image/*'
                          : undefined
                    }
                    onChange={(e) => handleFileSelect(q, e.target.files)}
                    className="hidden"
                  />
                </label>
                <p className="text-[11px] text-slate-500">
                  {v.allowedFileTypes && v.allowedFileTypes.length > 0
                    ? `Allowed: ${v.allowedFileTypes.join(', ')}`
                    : q.type === 'image_upload'
                      ? 'Allowed: Image files'
                      : 'Allowed: PDF, Docs, Images, Spreadsheets, Text'}
                  {v.maxFileSizeMb ? ` · Max ${v.maxFileSizeMb} MB` : ' · Max 15 MB'}
                </p>
                {attached && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-teal-600 shrink-0" />
                      <span className="truncate font-medium">{attached.name}</span>
                      {attached.size > 0 && (
                        <span className="text-slate-400 tabular-nums shrink-0">
                          ({Math.max(1, Math.round(attached.size / 1024))} KB)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeAnswer(q.id, null)}
                      className="text-rose-600 hover:underline shrink-0 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
                {attached && q.type === 'image_upload' && attached.url && (
                  <img
                    src={attached.url}
                    alt={attached.name}
                    className="max-h-40 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                  />
                )}
              </div>
            )}

            {(v.minLength !== undefined ||
              v.maxLength !== undefined ||
              v.min !== undefined ||
              v.max !== undefined) && (
              <p className="text-[11px] text-slate-400 tabular-nums">
                {v.minLength !== undefined && v.minLength !== null ? `Min ${v.minLength} chars` : ''}
                {v.minLength !== undefined && v.maxLength !== undefined ? ' · ' : ''}
                {v.maxLength !== undefined && v.maxLength !== null ? `Max ${v.maxLength} chars` : ''}
                {v.min !== undefined && v.min !== null ? `Min ${v.min}` : ''}
                {v.min !== undefined && v.max !== undefined ? ' · ' : ''}
                {v.max !== undefined && v.max !== null ? `Max ${v.max}` : ''}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function RegistrationFormBuilderModal({
  event,
  onClose,
  onSaved,
}: {
  event: CampusEventInfoItem;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'builder' | 'preview'>('builder');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState(`${event.title} — Registration Form`);
  const [formDescription, setFormDescription] = useState('');
  const [formInstructions, setFormInstructions] = useState('');
  const [formStatus, setFormStatus] = useState<'Draft' | 'Published' | 'Closed'>('Draft');
  const [openDate, setOpenDate] = useState('');
  const [closeDate, setCloseDate] = useState(event.registrationDeadline ?? '');
  const [registrationMode, setRegistrationMode] = useState<'Individual' | 'Team' | 'Both'>(
    event.registrationMode ?? 'Both'
  );
  const [maxTeamSize, setMaxTeamSize] = useState(event.maxTeamSize ?? 4);
  const [questions, setQuestions] = useState<RegistrationFormQuestion[]>([]);
  const [newQuestionType, setNewQuestionType] = useState<RegistrationQuestionType>('short_answer');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiFetch<{ form: EventRegistrationFormConfig | null }>(
      `/api/events-info/${event.id}/registration-form`
    )
      .then((res) => {
        if (res.form) {
          setFormTitle(res.form.formTitle);
          setFormDescription(res.form.formDescription);
          setFormInstructions(res.form.formInstructions);
          setFormStatus(res.form.formStatus);
          setOpenDate(res.form.openDate ?? '');
          setCloseDate(res.form.closeDate ?? '');
          setRegistrationMode(res.form.registrationMode);
          setMaxTeamSize(res.form.maxTeamSize);
          setQuestions(res.form.questions);
        } else {
          setQuestions([]);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load registration form builder.');
      })
      .finally(() => setLoading(false));
  }, [event.id]);

  function addQuestion(type: RegistrationQuestionType) {
    setQuestions((prev) => [...prev, createEmptyQuestion(type)]);
  }

  function updateQuestion(idx: number, patch: Partial<RegistrationFormQuestion>) {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        const next = { ...q, ...patch };
        if (patch.type && patch.type !== q.type) {
          if (CHOICE_TYPES.has(patch.type) && (!next.options || next.options.length === 0)) {
            next.options = ['Option 1'];
          }
          if (!CHOICE_TYPES.has(patch.type)) {
            next.options = undefined;
          }
          if (patch.type === 'image_upload') {
            next.validation = { allowedFileTypes: ['.png', '.jpg', '.jpeg', '.webp'], maxFileSizeMb: 5 };
          } else if (patch.type === 'file_upload') {
            next.validation = { maxFileSizeMb: 10 };
          } else {
            next.validation = undefined;
          }
        }
        return next;
      })
    );
  }

  function moveQuestion(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function duplicateQuestion(idx: number) {
    const src = questions[idx];
    if (!src) return;
    const copy: RegistrationFormQuestion = {
      ...src,
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      options: src.options ? [...src.options] : undefined,
      validation: src.validation ? { ...src.validation } : undefined,
    };
    setQuestions((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }

  function deleteQuestion(idx: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  }

  async function saveForm(targetStatus: 'Draft' | 'Published' | 'Closed') {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ form: EventRegistrationFormConfig }>(
        `/api/events-info/${event.id}/registration-form`,
        {
          method: 'PUT',
          body: JSON.stringify({
            formTitle,
            formDescription,
            formInstructions,
            formStatus: targetStatus,
            openDate: openDate || null,
            closeDate: closeDate || null,
            registrationMode,
            maxTeamSize,
            questions,
          }),
        }
      );
      setFormStatus(res.form.formStatus);
      setQuestions(res.form.questions);
      setSuccess(
        targetStatus === 'Published'
          ? 'Registration form published and linked to this event.'
          : targetStatus === 'Closed'
            ? 'Registration form closed. Existing responses remain preserved.'
            : 'Registration form saved as Draft.'
      );
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save registration form.');
    } finally {
      setSaving(false);
    }
  }

  const isEventCancelled = event.eventStatus === 'Cancelled';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Dynamic Registration Form Builder
              </h2>
              <StatusIndicator status={formStatus === 'Published' ? 'Approved' : formStatus === 'Closed' ? 'Closed' : 'Pending Approval'} />
              <span className="text-xs text-slate-500 font-medium">({formStatus})</span>
            </div>
            <p className="text-xs text-slate-500 truncate">Event: {event.title}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setMode('builder')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  mode === 'builder'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Builder</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  mode === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close form builder"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Configure custom questions independently — zero mandatory or hardcoded fields are added automatically.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => saveForm('Draft')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Save Draft
            </button>
            {formStatus === 'Published' && (
              <button
                type="button"
                disabled={saving || loading}
                onClick={() => saveForm('Closed')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Close Registration</span>
              </button>
            )}
            <button
              type="button"
              disabled={saving || loading || isEventCancelled}
              onClick={() => saveForm('Published')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {formStatus === 'Closed'
                  ? 'Reopen Registration'
                  : formStatus === 'Published'
                    ? 'Save & Update Published Form'
                    : 'Publish Form'}
              </span>
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
          <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />
          {isEventCancelled && (
            <ErrorBanner message="This event is Cancelled. Registration cannot be published or reopened, though draft/closed records remain preserved." />
          )}

          {loading ? (
            <LoadingState label="Loading form configuration..." />
          ) : mode === 'preview' ? (
            <div className="max-w-2xl mx-auto space-y-5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-5 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
                  Participant Form Preview
                </p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{formTitle || 'Untitled Registration Form'}</h3>
                {formDescription && <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{formDescription}</p>}
                {formInstructions && (
                  <div className="mt-2 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    <strong className="block text-slate-800 dark:text-slate-100 mb-0.5">Instructions:</strong>
                    {formInstructions}
                  </div>
                )}
                <div className="flex flex-wrap gap-3 pt-1 text-xs text-slate-500 tabular-nums">
                  <span>Mode: <strong className="text-slate-800 dark:text-slate-200">{registrationMode}</strong></span>
                  {openDate && <span>Opens: <strong>{openDate}</strong></span>}
                  {closeDate && <span>Closes: <strong>{closeDate}</strong></span>}
                </div>
              </div>

              <DynamicQuestionsRenderer
                questions={questions}
                answers={previewAnswers}
                onChangeAnswer={(qId, val) => setPreviewAnswers((prev) => ({ ...prev, [qId]: val }))}
                previewOnly
                onUploadError={(msg) => setError(msg)}
              />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Form Settings & Registration Window
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Form Title *</label>
                    <input
                      type="text"
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder="Enter registration form title"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Opening Date (Optional)</label>
                    <input
                      type="date"
                      value={openDate}
                      onChange={(e) => setOpenDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Closing Date (Optional)</label>
                    <input
                      type="date"
                      value={closeDate}
                      onChange={(e) => setCloseDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Participation Mode</label>
                      <select
                        value={registrationMode}
                        onChange={(e) => setRegistrationMode(e.target.value as 'Individual' | 'Team' | 'Both')}
                        className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="Both">Individual & Team</option>
                        <option value="Individual">Individual Only</option>
                        <option value="Team">Team Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Max Team Size</label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        disabled={registrationMode === 'Individual'}
                        value={maxTeamSize}
                        onChange={(e) => setMaxTeamSize(Number(e.target.value) || 4)}
                        className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums disabled:opacity-50"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Form Description</label>
                      <textarea
                        rows={2}
                        value={formDescription}
                        onChange={(e) => setFormDescription(e.target.value)}
                        placeholder="Describe what this registration form collects"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Participant Instructions</label>
                      <textarea
                        rows={2}
                        value={formInstructions}
                        onChange={(e) => setFormInstructions(e.target.value)}
                        placeholder="Guidelines for participants before submitting"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Custom Questions ({questions.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    <select
                      value={newQuestionType}
                      onChange={(e) => setNewQuestionType(e.target.value as RegistrationQuestionType)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {QUESTION_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => addQuestion(newQuestionType)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Question</span>
                    </button>
                  </div>
                </div>

                {questions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2 bg-slate-50/50 dark:bg-slate-950/40">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      No custom questions configured yet
                    </p>
                    <p className="text-xs text-slate-500 max-w-lg mx-auto">
                      This builder starts completely clean with zero predefined questions. Choose any answer type above and click &ldquo;Add Question&rdquo; to build your form.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {questions.map((q, idx) => (
                      <div
                        key={q.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 text-xs font-mono font-semibold rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                              Q{idx + 1}
                            </span>
                            <select
                              value={q.type}
                              onChange={(e) => updateQuestion(idx, { type: e.target.value as RegistrationQuestionType })}
                              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                            >
                              {QUESTION_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer ml-2">
                              <input
                                type="checkbox"
                                checked={q.required}
                                onChange={(e) => updateQuestion(idx, { required: e.target.checked })}
                                className="rounded text-teal-600"
                              />
                              <span>Required</span>
                            </label>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveQuestion(idx, -1)}
                              title="Move up"
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === questions.length - 1}
                              onClick={() => moveQuestion(idx, 1)}
                              title="Move down"
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateQuestion(idx)}
                              title="Duplicate question"
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteQuestion(idx)}
                              title="Delete question"
                              className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Question Title *</label>
                            <input
                              type="text"
                              value={q.title}
                              onChange={(e) => updateQuestion(idx, { title: e.target.value })}
                              placeholder="Enter question label"
                              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Help Text / Hint (Optional)</label>
                            <input
                              type="text"
                              value={q.description ?? ''}
                              onChange={(e) => updateQuestion(idx, { description: e.target.value })}
                              placeholder="Optional instructions for this question"
                              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                        </div>

                        {CHOICE_TYPES.has(q.type) && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-medium text-slate-500">Choice Options</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuestion(idx, {
                                    options: [...(q.options ?? []), `Option ${(q.options?.length ?? 0) + 1}`],
                                  })
                                }
                                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Option</span>
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {(q.options ?? []).map((opt, oIdx) => (
                                <div key={oIdx} className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => {
                                      const nextOpts = [...(q.options ?? [])];
                                      nextOpts[oIdx] = e.target.value;
                                      updateQuestion(idx, { options: nextOpts });
                                    }}
                                    placeholder={`Option ${oIdx + 1}`}
                                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                  />
                                  <button
                                    type="button"
                                    disabled={(q.options?.length ?? 0) <= 1}
                                    onClick={() =>
                                      updateQuestion(idx, {
                                        options: (q.options ?? []).filter((_, i) => i !== oIdx),
                                      })
                                    }
                                    className="p-1 text-rose-600 disabled:opacity-30 cursor-pointer"
                                    title="Remove option"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {(q.type === 'short_answer' || q.type === 'long_answer') && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-1">Min Characters</label>
                              <input
                                type="number"
                                min={0}
                                value={q.validation?.minLength ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      minLength: e.target.value ? Number(e.target.value) : null,
                                    },
                                  })
                                }
                                placeholder="Optional"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-1">Max Characters</label>
                              <input
                                type="number"
                                min={1}
                                value={q.validation?.maxLength ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      maxLength: e.target.value ? Number(e.target.value) : null,
                                    },
                                  })
                                }
                                placeholder="Optional"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        {q.type === 'number' && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-1">Min Value</label>
                              <input
                                type="number"
                                step="any"
                                value={q.validation?.min ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      min: e.target.value !== '' ? Number(e.target.value) : null,
                                    },
                                  })
                                }
                                placeholder="Optional"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-1">Max Value</label>
                              <input
                                type="number"
                                step="any"
                                value={q.validation?.max ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      max: e.target.value !== '' ? Number(e.target.value) : null,
                                    },
                                  })
                                }
                                placeholder="Optional"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        {(q.type === 'file_upload' || q.type === 'image_upload') && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-500 mb-1">
                                Allowed Extensions (comma-separated, optional)
                              </label>
                              <input
                                type="text"
                                value={(q.validation?.allowedFileTypes ?? []).join(', ')}
                                onChange={(e) => {
                                  const parts = e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      allowedFileTypes: parts,
                                    },
                                  });
                                }}
                                placeholder={
                                  q.type === 'image_upload' ? '.png, .jpg, .jpeg, .webp' : '.pdf, .docx, .pptx'
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-1">Max Size (MB, 1–15)</label>
                              <input
                                type="number"
                                min={1}
                                max={15}
                                value={q.validation?.maxFileSizeMb ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    validation: {
                                      ...q.validation,
                                      maxFileSizeMb: e.target.value ? Number(e.target.value) : null,
                                    },
                                  })
                                }
                                placeholder="10"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface LoadedFormPayload {
  canManage: boolean;
  event: {
    id: string;
    title: string;
    eventName: string | null;
    description: string;
    startDate: string | null;
    endDate: string | null;
    startTime: string | null;
    endTime: string | null;
    hallName: string | null;
    eligibility: string | null;
    targetAudience: string | null;
    approvalStatus: string;
    publicationStatus: string;
    eventStatus: string;
    cancelReason: string | null;
    registrationMode: 'Individual' | 'Team' | 'Both';
    maxTeamSize: number;
    registrationDeadline: string | null;
  };
  form: EventRegistrationFormConfig | null;
  availability: { canSubmit: boolean; reason: string | null };
  eligibility: { eligible: boolean; reason: string | null };
  myRegistration: EventRegistrationItem | null;
}

export function ParticipantRegistrationFormModal({
  eventId,
  onClose,
  onRegistered,
}: {
  eventId: string;
  onClose: () => void;
  onRegistered: () => Promise<void>;
}) {
  const [data, setData] = useState<LoadedFormPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [regType, setRegType] = useState<'Individual' | 'Team'>('Individual');
  const [teamName, setTeamName] = useState('');
  const [teamMembers, setTeamMembers] = useState<Array<{ name: string; rollNumber: string; department: string }>>([
    { name: '', rollNumber: '', department: '' },
  ]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});

  async function loadForm() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<LoadedFormPayload>(`/api/events-info/${eventId}/registration-form`);
      setData(res);
      const mode = res.form?.registrationMode ?? res.event.registrationMode ?? 'Both';
      setRegType(mode === 'Team' ? 'Team' : 'Individual');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load registration form.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadForm();
  }, [eventId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const cleanedMembers = regType === 'Team' ? teamMembers.filter((m) => m.name.trim()) : [];
      await apiFetch(`/api/events-info/${eventId}/registrations`, {
        method: 'POST',
        body: JSON.stringify({
          registrationType: regType,
          teamName: regType === 'Team' ? teamName.trim() : null,
          teamMembers: cleanedMembers,
          responses: answers,
        }),
      });
      setSuccess(`Registration confirmed for "${data.event.title}". Your Attendance QR Pass is ready below.`);
      await loadForm();
      await onRegistered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const allowedMode = data?.form?.registrationMode ?? data?.event.registrationMode ?? 'Both';
  const maxExtraMembers = Math.max(1, ((data?.form?.maxTeamSize ?? data?.event.maxTeamSize ?? 4) - 1));

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
              Event Online Registration
            </p>
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {data?.form?.formTitle || data?.event.title || 'Loading Registration Form...'}
            </h2>
            {data && (
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {data.event.title}
                {data.event.startDate ? ` · ${data.event.startDate}` : ''}
                {data.event.hallName ? ` · ${data.event.hallName}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close registration form"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
          <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

          {loading ? (
            <LoadingState label="Loading registration form..." />
          ) : !data ? (
            <p className="text-xs text-slate-500 text-center py-6">Registration form is unavailable.</p>
          ) : data.myRegistration ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    You are registered for {data.event.title}
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300">
                    Type: <strong>{data.myRegistration.registrationType}</strong>
                    {data.myRegistration.teamName ? ` · Team: ${data.myRegistration.teamName}` : ''}
                    {' · '}Submitted: {formatDateTime(data.myRegistration.createdAt)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20 p-4 flex flex-col sm:flex-row items-center gap-4">
                <QrCodeDisplay
                  value={data.myRegistration.qrToken}
                  label={`${data.event.title} · ${data.myRegistration.participantName}`}
                  size={150}
                />
                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-900 dark:text-white">Event Attendance QR Pass</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Present this QR pass to the coordinator or faculty organiser at the venue for check-in.
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 select-all">{data.myRegistration.qrToken}</p>
                </div>
              </div>

              {data.myRegistration.responses && data.myRegistration.responses.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Your Submitted Form Responses
                  </h4>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {data.myRegistration.responses.map((resp, i) => {
                      const fileVal =
                        resp.value && typeof resp.value === 'object' && !Array.isArray(resp.value)
                          ? (resp.value as AttachmentItem)
                          : null;
                      return (
                        <div key={i} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="font-medium text-slate-700 dark:text-slate-300">{resp.questionTitle}</span>
                          {fileVal && fileVal.url ? (
                            <a
                              href={fileVal.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline font-medium"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>{fileVal.name}</span>
                            </a>
                          ) : (
                            <span className="text-slate-900 dark:text-white font-semibold">
                              {formatRegistrationAnswerDisplay(resp.value)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : !data.eligibility.eligible ? (
            <ErrorBanner message={data.eligibility.reason || 'Your account is not eligible to register for this event.'} />
          ) : !data.availability.canSubmit ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-5 space-y-2 text-xs">
              <p className="font-bold text-amber-900 dark:text-amber-200">Registration Unavailable</p>
              <p className="text-amber-800 dark:text-amber-300">{data.availability.reason}</p>
              {data.event.eventStatus === 'Cancelled' && data.event.cancelReason && (
                <p className="text-rose-700 dark:text-rose-300 font-medium">
                  Cancellation Reason: {data.event.cancelReason}
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {data.form && (data.form.formDescription || data.form.formInstructions || data.form.closeDate) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 space-y-2 text-xs">
                  {data.form.formDescription && (
                    <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{data.form.formDescription}</p>
                  )}
                  {data.form.formInstructions && (
                    <p className="text-slate-600 dark:text-slate-400">
                      <strong className="text-slate-800 dark:text-slate-200">Instructions: </strong>
                      {data.form.formInstructions}
                    </p>
                  )}
                  {(data.form.openDate || data.form.closeDate) && (
                    <p className="text-slate-500 tabular-nums">
                      {data.form.openDate ? `Opens: ${data.form.openDate}` : ''}
                      {data.form.openDate && data.form.closeDate ? ' · ' : ''}
                      {data.form.closeDate ? `Closes: ${data.form.closeDate}` : ''}
                    </p>
                  )}
                </div>
              )}

              {allowedMode === 'Both' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Participation Type</span>
                  <div className="flex gap-2">
                    {(['Individual', 'Team'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRegType(m)}
                        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          regType === m
                            ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {regType === 'Team' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Team Name * (Max total size: {data.form?.maxTeamSize ?? data.event.maxTeamSize ?? 4} including you as Team Lead)
                    </label>
                    <input
                      type="text"
                      required
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder="Enter your team name"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Additional Team Members</span>
                      {teamMembers.length < maxExtraMembers && (
                        <button
                          type="button"
                          onClick={() => setTeamMembers((p) => [...p, { name: '', rollNumber: '', department: '' }])}
                          className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Member</span>
                        </button>
                      )}
                    </div>
                    {teamMembers.map((m, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                        <input
                          type="text"
                          placeholder="Member Full Name"
                          value={m.name}
                          onChange={(e) =>
                            setTeamMembers((p) => p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          type="text"
                          placeholder="Roll / ID (optional)"
                          value={m.rollNumber}
                          onChange={(e) =>
                            setTeamMembers((p) => p.map((x, i) => (i === idx ? { ...x, rollNumber: e.target.value } : x)))
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          type="text"
                          placeholder="Department (optional)"
                          value={m.department}
                          onChange={(e) =>
                            setTeamMembers((p) => p.map((x, i) => (i === idx ? { ...x, department: e.target.value } : x)))
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => setTeamMembers((p) => p.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DynamicQuestionsRenderer
                questions={data.form?.questions ?? []}
                answers={answers}
                onChangeAnswer={(qId, val) => setAnswers((prev) => ({ ...prev, [qId]: val }))}
                onUploadError={(msg) => setError(msg)}
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Submitting Registration...' : 'Submit Registration'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
