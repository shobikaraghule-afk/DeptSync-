import React, { useEffect, useState } from 'react';
import { Megaphone, FileText, BookOpen, Plus, Upload, Paperclip, ExternalLink } from 'lucide-react';
import { apiFetch, formatDateTime, uploadFiles, useKolkataNow } from '../lib/api';
import { ACADEMIC_YEARS, type AttachmentItem, type AuthUser } from '../shared/types';
import { getSectionsForProgramme, isValidAcademicCategory } from '../shared/academicConfig';
import {
  AcademicCategorySelect,
  ProgrammeSelect,
  SubjectSelect,
  useAcademicConfigs,
  useStaffDepartmentScope,
} from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, validateAssignmentDeadline, validateStartEndSchedule } from '../shared/dateTimeValidation';

interface GeneralUpdate {
  id: string;
  title: string;
  description: string;
  department: string;
  academicYear: string | null;
  targetClasses: string[];
  updateDate: string;
  startTime: string | null;
  endTime: string | null;
  attachments: AttachmentItem[];
  links: string[];
  publisherName: string;
  publisherRole: string;
  createdAt: string;
  editHistory: Array<{ id: number; editorName: string; editedAt: string }>;
}

interface AssignmentItem {
  id: string;
  title: string;
  subject: string;
  description: string;
  department: string;
  academicYear: string;
  targetClasses: string[];
  dueDate: string;
  dueTime: string;
  attachments: AttachmentItem[];
  links: string[];
  creatorName: string;
  mySubmission: {
    id: string;
    status: string;
    latestNote: string | null;
    latestLink: string | null;
    latestAttachments: AttachmentItem[];
    submittedAt: string;
    versions: Array<{ versionNumber: number; note: string | null; link: string | null; attachments: AttachmentItem[]; submittedAt: string }>;
  } | null;
  trackingSummary: Array<{
    rosterId: string;
    studentName: string;
    rollNumber: string;
    classSection: string;
    status: string;
    submittedAt: string | null;
    latestLink: string | null;
    latestAttachments: AttachmentItem[];
    versions: Array<{ versionNumber: number; submittedAt: string }>;
  }>;
}

interface StudyMaterialItem {
  id: string;
  title: string;
  subject: string;
  unit: string;
  description: string | null;
  department: string;
  academicYear: string;
  targetClasses: string[];
  attachments: AttachmentItem[];
  links: string[];
  uploaderName: string;
  uploadDate: string;
}

export function DepartmentUpdatesView({ user }: { user: AuthUser }) {
  const canPublishGeneral =
    ['Super Admin', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    user.permissions.includes('updates.publish');

  const canCreateAcademics =
    ['Super Admin', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member');

  const [section, setSection] = useState<'general' | 'assignments' | 'materials'>('general');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [updates, setUpdates] = useState<GeneralUpdate[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [materials, setMaterials] = useState<StudyMaterialItem[]>([]);

  const { configs } = useAcademicConfigs();
  const staffScope = useStaffDepartmentScope(user);
  const nowIst = useKolkataNow();

  const defaultCat =
    staffScope.isRestricted && staffScope.allowedCategories.length === 1
      ? staffScope.allowedCategories[0]
      : staffScope.isRestricted && staffScope.allowedCategories.length === 0 && staffScope.allowAdministration
        ? 'Administration'
        : '';
  const defaultProg =
    defaultCat === 'Administration'
      ? 'Administration'
      : defaultCat && staffScope.isRestricted && (staffScope.allowedProgrammesByCategory[defaultCat] ?? []).length === 1
        ? staffScope.allowedProgrammesByCategory[defaultCat][0]
        : '';

  // Composer State (strictly dependent Category -> Programme -> Sections & Subject)
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [unit, setUnit] = useState('Unit I');
  const [description, setDescription] = useState('');
  const [academicCategory, setAcademicCategory] = useState(defaultCat);
  const [department, setDepartment] = useState(defaultProg);
  const [academicYear, setAcademicYear] = useState('Second Year');
  const [targetClasses, setTargetClasses] = useState<string[]>([]);
  const [dateVal, setDateVal] = useState(getNowKolkata().date);
  const [timeVal, setTimeVal] = useState('17:00');
  const [linkInput, setLinkInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);

  // Student assignment submission state
  const [submittingAsgId, setSubmittingAsgId] = useState<string | null>(null);
  const [subNote, setSubNote] = useState('');
  const [subLink, setSubLink] = useState('');
  const [subFiles, setSubFiles] = useState<AttachmentItem[]>([]);
  const [trackingAsgId, setTrackingAsgId] = useState<string | null>(null);

  async function loadSection() {
    setLoading(true);
    setError(null);
    try {
      if (section === 'general') {
        const res = await apiFetch<{ updates: GeneralUpdate[] }>('/api/department-updates/general');
        setUpdates(res.updates);
      } else if (section === 'assignments') {
        const res = await apiFetch<{ assignments: AssignmentItem[] }>('/api/department-updates/assignments');
        setAssignments(res.assignments);
      } else {
        const res = await apiFetch<{ materials: StudyMaterialItem[] }>('/api/department-updates/materials');
        setMaterials(res.materials);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setShowComposer(false);
    if (section !== 'general' && academicCategory === 'Administration') {
      setAcademicCategory('');
      setDepartment('');
      setTargetClasses([]);
    }
    setSubject('');
    loadSection();
  }, [section]);

  const availableComposerSections =
    isValidAcademicCategory(academicCategory) && department && department !== 'Administration'
      ? getSectionsForProgramme(academicCategory, department, configs)
      : [];

  function toggleTargetClass(cls: string) {
    setTargetClasses((prev) => (prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]));
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!academicCategory || !department) {
      setError('Select a programme category and programme first.');
      return;
    }
    if (academicCategory !== 'Administration' && availableComposerSections.length > 0 && targetClasses.length === 0) {
      setError('Select at least one target section.');
      return;
    }
    const links = linkInput.trim() ? [linkInput.trim()] : [];
    try {
      if (section === 'general') {
        const genErr = validateStartEndSchedule({
          startDate: dateVal,
          label: 'Department update',
          requireFutureStart: true,
          requireTimes: false,
        });
        if (genErr) {
          setError(genErr);
          return;
        }
        await apiFetch('/api/department-updates/general', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description,
            academicCategory,
            programme: department,
            department,
            academicYear,
            targetClasses,
            updateDate: dateVal,
            attachments,
            links,
          }),
        });
        setSuccess('General department update published.');
      } else if (section === 'assignments') {
        const dlErr = validateAssignmentDeadline({ dueDate: dateVal, dueTime: timeVal });
        if (dlErr) {
          setError(dlErr);
          return;
        }
        await apiFetch('/api/department-updates/assignments', {
          method: 'POST',
          body: JSON.stringify({
            title,
            subject,
            description,
            academicCategory,
            programme: department,
            department,
            academicYear,
            targetClasses,
            dueDate: dateVal,
            dueTime: timeVal,
            attachments,
            links,
          }),
        });
        setSuccess('Assignment created and target students notified.');
      } else {
        await apiFetch('/api/department-updates/materials', {
          method: 'POST',
          body: JSON.stringify({
            title,
            subject,
            unit,
            description,
            academicCategory,
            programme: department,
            department,
            academicYear,
            targetClasses,
            attachments,
            links,
          }),
        });
        setSuccess('Study material uploaded and students notified.');
      }
      setShowComposer(false);
      setTitle('');
      setDescription('');
      setLinkInput('');
      setAttachments([]);
      await loadSection();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish.');
    }
  }

  async function handleStudentSubmit(e: React.FormEvent, asgId: string) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ version: number; status: string }>(`/api/department-updates/assignments/${asgId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ note: subNote, link: subLink, attachments: subFiles }),
      });
      setSuccess(`Assignment submitted (Version ${res.version} · ${res.status}).`);
      setSubmittingAsgId(null);
      setSubNote('');
      setSubLink('');
      setSubFiles([]);
      await loadSection();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    }
  }

  const canComposeCurrent = section === 'general' ? canPublishGeneral : canCreateAcademics;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Department Updates</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Official announcements, multi-class assignments, and unit study materials
          </p>
        </div>
        {canComposeCurrent && (
          <button
            type="button"
            onClick={() => setShowComposer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>
              {showComposer
                ? 'Close Composer'
                : section === 'general'
                  ? 'Publish Update'
                  : section === 'assignments'
                    ? 'Create Assignment'
                    : 'Upload Study Material'}
            </span>
          </button>
        )}
      </div>

      {/* Exactly 3 Internal Sections */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {[
          { id: 'general', label: 'General Department Updates', icon: Megaphone },
          { id: 'assignments', label: 'Assignments', icon: FileText },
          { id: 'materials', label: 'Study Materials', icon: BookOpen },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id as typeof section)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === item.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showComposer && canComposeCurrent && (
        <form onSubmit={handlePublish} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {section === 'general' ? 'New General Department Update' : section === 'assignments' ? 'Create Assignment' : 'Upload Study Material'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Title</label>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
              <AcademicCategorySelect
                value={academicCategory}
                onChange={(nextCat) => {
                  setAcademicCategory(nextCat);
                  setDepartment(nextCat === 'Administration' ? 'Administration' : '');
                  setTargetClasses([]);
                  setSubject('');
                }}
                includeAdministration={section === 'general'}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme / Department</label>
              <ProgrammeSelect
                category={academicCategory}
                value={department}
                onChange={(nextProg) => {
                  setDepartment(nextProg);
                  setTargetClasses([]);
                  setSubject('');
                }}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>

            {section !== 'general' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
                <SubjectSelect
                  category={academicCategory}
                  programme={department}
                  value={subject}
                  onChange={setSubject}
                  configs={configs}
                  required
                />
              </div>
            )}
            {section === 'materials' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Unit</label>
                <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
            )}
            {section !== 'materials' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {section === 'assignments' ? 'Due Date' : 'Date'}
                </label>
                <input type="date" min={nowIst.date} value={dateVal} onChange={(e) => setDateVal(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
            )}
            {section === 'assignments' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Due Time <span className="font-normal text-slate-400">(IST now: {nowIst.time})</span>
                </label>
                <input
                  type="time"
                  min={dateVal === nowIst.date ? nowIst.time : undefined}
                  value={timeVal}
                  onChange={(e) => setTimeVal(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Target Sections (Select one or more configured sections)
            </label>
            {!department ? (
              <p className="text-xs text-slate-500">Select a programme first</p>
            ) : academicCategory === 'Administration' ? (
              <p className="text-xs text-slate-500">Institution-wide administrative notice</p>
            ) : availableComposerSections.length === 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">No sections configured for this programme.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {availableComposerSections.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleTargetClass(cls)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      targetClasses.includes(cls)
                        ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                        : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Section {cls}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description / Instructions</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} required={section !== 'materials'} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">External Reference Link (Optional)</label>
              <input type="url" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Attach Files (PDF, Word, Image, Video) — {attachments.length} attached</span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    if (e.target.files?.length) {
                      const uploaded = await uploadFiles(e.target.files);
                      setAttachments((prev) => [...prev, ...uploaded]);
                    }
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowComposer(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              Publish
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingState />
      ) : section === 'general' ? (
        updates.length === 0 ? (
          <EmptyState title="No general department updates" description="Announcements published for your department and class will appear here." />
        ) : (
          <div className="space-y-4">
            {updates.map((u) => (
              <article key={u.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">{u.title}</h3>
                  <span className="text-xs text-slate-500 tabular-nums">{u.updateDate}</span>
                </div>
                <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">
                  {u.department} · {u.academicYear ?? 'All Years'} · Classes: {u.targetClasses.join(', ')}
                </p>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{u.description}</p>
                {(u.attachments.length > 0 || u.links.length > 0) && (
                  <div className="flex flex-wrap gap-3 pt-1 text-xs">
                    {u.attachments.map((att, idx) => (
                      <a key={idx} href={att.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 underline">
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{att.name}</span>
                      </a>
                    ))}
                    {u.links.map((lk, idx) => (
                      <a key={idx} href={lk} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 underline">
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{lk}</span>
                      </a>
                    ))}
                  </div>
                )}
                <p className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                  Published by {u.publisherName} ({u.publisherRole}) · {formatDateTime(u.createdAt)}
                </p>
              </article>
            ))}
          </div>
        )
      ) : section === 'assignments' ? (
        assignments.length === 0 ? (
          <EmptyState title="No assignments published" description="Assignments targeted to your class will appear here." />
        ) : (
          <div className="space-y-4">
            {assignments.map((a) => (
              <div key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{a.title}</h3>
                    <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">
                      {a.subject} · {a.department} ({a.academicYear}) · Target: {a.targetClasses.join(', ')}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    Due {a.dueDate} at {a.dueTime}
                  </span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">{a.description}</p>

                {(a.attachments.length > 0 || a.links.length > 0) && (
                  <div className="flex flex-wrap gap-3 text-xs">
                    {a.attachments.map((att, idx) => (
                      <a key={idx} href={att.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 underline">
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{att.name}</span>
                      </a>
                    ))}
                    {a.links.map((lk, idx) => (
                      <a key={idx} href={lk} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 underline">
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{lk}</span>
                      </a>
                    ))}
                  </div>
                )}

                {user.baseRole === 'Student' && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span>Submission Status:</span>
                        <StatusIndicator status={a.mySubmission ? a.mySubmission.status : 'Not submitted'} />
                        {a.mySubmission && (
                          <span className="text-slate-500 tabular-nums">
                            ({a.mySubmission.versions.length} version{a.mySubmission.versions.length === 1 ? '' : 's'})
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSubmittingAsgId(submittingAsgId === a.id ? null : a.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                      >
                        {a.mySubmission ? 'Resubmit / Replace Work' : 'Submit Assignment'}
                      </button>
                    </div>

                    {submittingAsgId === a.id && (
                      <form onSubmit={(e) => handleStudentSubmit(e, a.id)} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                        <input
                          type="url"
                          value={subLink}
                          onChange={(e) => setSubLink(e.target.value)}
                          placeholder="Submission URL (optional if uploading file)"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <textarea
                          value={subNote}
                          onChange={(e) => setSubNote(e.target.value)}
                          rows={2}
                          placeholder="Submission note..."
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Work ({subFiles.length})</span>
                            <input
                              type="file"
                              multiple
                              className="hidden"
                              onChange={async (e) => {
                                if (e.target.files?.length) {
                                  const uploaded = await uploadFiles(e.target.files);
                                  setSubFiles((prev) => [...prev, ...uploaded]);
                                }
                              }}
                            />
                          </label>
                          <button type="submit" className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white cursor-pointer">
                            Confirm Submission
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {user.baseRole !== 'Student' && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setTrackingAsgId(trackingAsgId === a.id ? null : a.id)}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {trackingAsgId === a.id ? 'Hide Submission Tracking' : `Inspect Student Submissions (${a.trackingSummary.length})`}
                    </button>

                    {trackingAsgId === a.id && (
                      <div className="mt-3 overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 dark:bg-slate-800/70">
                            <tr>
                              <th className="px-3 py-2">Student</th>
                              <th className="px-3 py-2">Class</th>
                              <th className="px-3 py-2">Status</th>
                              <th className="px-3 py-2">Latest Work</th>
                              <th className="px-3 py-2 text-right">Versions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {a.trackingSummary.map((t) => (
                              <tr key={t.rosterId}>
                                <td className="px-3 py-2 font-medium">{t.studentName} ({t.rollNumber})</td>
                                <td className="px-3 py-2">{t.classSection}</td>
                                <td className="px-3 py-2"><StatusIndicator status={t.status} /></td>
                                <td className="px-3 py-2">
                                  {t.latestAttachments.map((att, idx) => (
                                    <a key={idx} href={att.url} target="_blank" rel="noreferrer" className="text-teal-700 dark:text-teal-400 underline mr-2">
                                      {att.name}
                                    </a>
                                  ))}
                                  {t.latestLink && (
                                    <a href={t.latestLink} target="_blank" rel="noreferrer" className="text-sky-700 dark:text-sky-400 underline">
                                      Link
                                    </a>
                                  )}
                                  {!t.latestLink && t.latestAttachments.length === 0 && '—'}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{t.versions.length}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : materials.length === 0 ? (
        <EmptyState title="No study materials uploaded yet" description="Notes, PDFs, videos, and unit links uploaded by faculty will appear here." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {materials.map((m) => (
            <div key={m.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{m.title}</h3>
                  <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">
                    {m.subject} · {m.unit} · {m.targetClasses.join(', ')}
                  </p>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">{m.uploadDate}</span>
              </div>
              {m.description && <p className="text-xs text-slate-600 dark:text-slate-300">{m.description}</p>}
              <div className="flex flex-wrap gap-3 pt-1 text-xs">
                {m.attachments.map((att, idx) => (
                  <a key={idx} href={att.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 underline">
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>{att.name}</span>
                  </a>
                ))}
                {m.links.map((lk, idx) => (
                  <a key={idx} href={lk} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 underline">
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Resource</span>
                  </a>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                Uploaded by {m.uploaderName}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
