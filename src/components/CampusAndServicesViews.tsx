import React, { useEffect, useState } from 'react';
import { Plus, Upload, Camera, ExternalLink, FileText, ShieldAlert, Search, MapPin, Edit3, EyeOff, RotateCcw, Ban } from 'lucide-react';
import { apiFetch, formatDateTime, uploadFiles } from '../lib/api';
import type {
  AttachmentItem,
  AuthUser,
  CampusEventInfoItem,
  ComplaintFeedbackItem,
  LostFoundItem,
} from '../shared/types';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, normalizeTimeStr, validateEventSchedule } from '../shared/dateTimeValidation';
import {
  EventApprovalBar,
  OrganiserEventManagerModal,
  ParticipantEventActions,
} from './EventManagementExtensions';
import {
  ParticipantRegistrationFormModal,
  RegistrationFormBuilderModal,
} from './DynamicRegistrationForm';
import {
  ComplaintHandlerPanel,
  ComplaintReportsPanel,
  PriorityBadge,
  type AssignableUserOption,
} from './ComplaintReportsAndHandler';

// ==========================================
// 1. EVENTS & INFO (CAMPUS MODULE)
// ==========================================

const EVENT_TYPES = ['Presentation', 'Competition', 'Workshop', 'Conference', 'Cultural Programme', 'College Event', 'Other Activity'];
const INFO_TYPES = ['College Holiday', 'Festival Holiday Notice', 'College Closure Notice', 'Institutional Announcement', 'Schedule Change', 'General Campus Information'];

interface EventHallOption {
  id: string;
  hallName: string;
  capacityLabel: string | null;
  slotAvailable: boolean;
  conflictNote: string | null;
}

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function EventsInfoView({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<CampusEventInfoItem[]>([]);
  const [canPublish, setCanPublish] = useState(false);
  const [canApproveEvents, setCanApproveEvents] = useState(false);
  const [scopedEvents, setScopedEvents] = useState<string[] | null>(null);
  const [filterCat, setFilterCat] = useState<'All' | 'Events' | 'General Information'>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<'Events' | 'General Information'>('Events');
  const [announcementType, setAnnouncementType] = useState(EVENT_TYPES[0]);
  const [title, setTitle] = useState('');
  const [eventName, setEventName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [eligibility, setEligibility] = useState('');
  const [targetAudience, setTargetAudience] = useState('All Students & Staff');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [linkInput, setLinkInput] = useState('');
  const [links, setLinks] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const [hallId, setHallId] = useState('');
  const [halls, setHalls] = useState<EventHallOption[]>([]);
  const [registrationMode, setRegistrationMode] = useState<'Both' | 'Individual' | 'Team'>('Both');
  const [maxTeamSize, setMaxTeamSize] = useState(4);
  const [registrationDeadline, setRegistrationDeadline] = useState('');
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [managingEvent, setManagingEvent] = useState<CampusEventInfoItem | null>(null);
  const [buildingFormFor, setBuildingFormFor] = useState<CampusEventInfoItem | null>(null);
  const [registeringEventId, setRegisteringEventId] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#event-reg=')) {
      return window.location.hash.slice('#event-reg='.length).trim() || null;
    }
    return null;
  });
  const [viewFeed, setViewFeed] = useState<'Published' | 'Unpublished'>('Published');
  const [pendingUnpublishId, setPendingUnpublishId] = useState<string | null>(null);
  const [cancellingEventId, setCancellingEventId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [lifecycleBusy, setLifecycleBusy] = useState(false);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        canPublish: boolean;
        canApproveEvents?: boolean;
        scopedEventNames: string[] | null;
        items: CampusEventInfoItem[];
      }>('/api/events-info');
      setItems(res.items);
      setCanPublish(res.canPublish);
      setCanApproveEvents(Boolean(res.canApproveEvents));
      setScopedEvents(res.scopedEventNames);
      if (res.scopedEventNames && res.scopedEventNames[0] && !eventName) {
        setEventName(res.scopedEventNames[0]);
      }
      if (managingEvent) {
        const refreshed = res.items.find((x) => x.id === managingEvent.id) ?? null;
        setManagingEvent(refreshed);
      }
      if (buildingFormFor) {
        const refreshed = res.items.find((x) => x.id === buildingFormFor.id) ?? null;
        setBuildingFormFor(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Events & Info.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    function handleHashChange() {
      if (window.location.hash.startsWith('#event-reg=')) {
        const id = window.location.hash.slice('#event-reg='.length).trim();
        if (id) setRegisteringEventId(id);
      }
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    if (!showForm || category !== 'Events') return;
    const params = new URLSearchParams();
    if (startDate && startTime && endTime && startTime < endTime) {
      params.set('date', startDate);
      params.set('startTime', startTime);
      params.set('endTime', endTime);
    }
    const q = params.toString();
    apiFetch<{ halls: EventHallOption[] }>(`/api/halls${q ? `?${q}` : ''}`)
      .then((res) => setHalls(res.halls))
      .catch(() => setHalls([]));
  }, [showForm, category, startDate, startTime, endTime]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadFiles(e.target.files);
      setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  }

  function addLink() {
    const clean = linkInput.trim();
    if (!clean) return;
    if (!isSafeExternalUrl(clean)) {
      setError('External links must start with http:// or https://.');
      return;
    }
    setLinks((prev) => [...prev, clean]);
    setLinkInput('');
  }

  function resetComposer() {
    setEditingId(null);
    setCategory('Events');
    setAnnouncementType(EVENT_TYPES[0]);
    setTitle('');
    setEventName(scopedEvents && scopedEvents[0] ? scopedEvents[0] : '');
    setDescription('');
    setStartDate('');
    setEndDate('');
    setStartTime('');
    setEndTime('');
    setEligibility('');
    setTargetAudience('All Students & Staff');
    setAttachments([]);
    setLinks([]);
    setLinkInput('');
    setHallId('');
    setRegistrationMode('Both');
    setMaxTeamSize(4);
    setRegistrationDeadline('');
    setScheduleNotes('');
    setShowForm(false);
  }

  function startEdit(item: CampusEventInfoItem) {
    setEditingId(item.id);
    setCategory(item.category);
    setAnnouncementType(item.announcementType);
    setTitle(item.title);
    setEventName(item.eventName ?? '');
    setDescription(item.description);
    setStartDate(item.startDate ?? '');
    setEndDate(item.endDate ?? '');
    setStartTime(item.startTime ?? '');
    setEndTime(item.endTime ?? '');
    setEligibility(item.eligibility ?? '');
    setTargetAudience(item.targetAudience ?? 'All Students & Staff');
    setAttachments(item.attachments ?? []);
    setLinks(item.links ?? []);
    setHallId(item.hallId ?? '');
    setRegistrationMode(item.registrationMode ?? 'Both');
    setMaxTeamSize(item.maxTeamSize ?? 4);
    setRegistrationDeadline(item.registrationDeadline ?? '');
    setScheduleNotes(item.scheduleNotes ?? '');
    setShowForm(true);
  }

  function canEditAnnouncement(item: CampusEventInfoItem): boolean {
    if (!canPublish) return false;
    if (scopedEvents !== null) {
      if (item.publisherId !== user.id || item.category !== 'Events' || !item.eventName) return false;
      return scopedEvents.some((n) => n.trim().toLowerCase() === item.eventName!.trim().toLowerCase());
    }
    if (user.baseRole === 'Student') {
      return item.publisherId === user.id;
    }
    return true;
  }

  function canManageEventItem(item: CampusEventInfoItem): boolean {
    if (item.category !== 'Events') return false;
    if (['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) return true;
    if (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') return true;
    if (item.publisherId === user.id) return true;
    if (scopedEvents && item.eventName) {
      return scopedEvents.some((n) => n.trim().toLowerCase() === item.eventName!.trim().toLowerCase());
    }
    return false;
  }

  function canManageLifecycle(item: CampusEventInfoItem): boolean {
    if (['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) return true;
    if (scopedEvents !== null) {
      if (item.category !== 'Events' || !item.eventName) return false;
      return scopedEvents.some((n) => n.trim().toLowerCase() === item.eventName!.trim().toLowerCase());
    }
    if (item.publisherId === user.id && canPublish) return true;
    if (item.category === 'Events' && user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member' && item.publisherId === user.id) {
      return true;
    }
    return false;
  }

  async function handlePublicationAction(item: CampusEventInfoItem, action: 'Unpublish' | 'Republish') {
    setLifecycleBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/events-info/${item.id}/publication`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setPendingUnpublishId(null);
      setSuccess(
        action === 'Unpublish'
          ? `"${item.title}" has been unpublished and hidden from the campus feed. Records remain preserved in Unpublished / Drafts.`
          : `"${item.title}" has been republished to the campus feed.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action.toLowerCase()} announcement.`);
    } finally {
      setLifecycleBusy(false);
    }
  }

  async function handleCancelEvent(e: React.FormEvent, item: CampusEventInfoItem) {
    e.preventDefault();
    setLifecycleBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ notifiedCount?: number }>(`/api/events-info/${item.id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      setCancellingEventId(null);
      setCancelReason('');
      setSuccess(
        `Event "${item.title}" cancelled. ${res.notifiedCount ? `${res.notifiedCount} registered participant(s) notified.` : 'Existing records remain preserved.'}`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel event.');
    } finally {
      setLifecycleBusy(false);
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const editingItem = editingId ? items.find((it) => it.id === editingId) : undefined;
    if (category === 'Events' || startDate || registrationDeadline) {
      const origStartDate = editingItem?.startDate ?? '';
      const origEndDate = editingItem?.endDate ?? '';
      const origStartTime = normalizeTimeStr(editingItem?.startTime ?? '') ?? '';
      const origEndTime = normalizeTimeStr(editingItem?.endTime ?? '') ?? '';
      const origDl = editingItem?.registrationDeadline ?? '';
      const normStart = normalizeTimeStr(startTime) ?? '';
      const normEnd = normalizeTimeStr(endTime) ?? '';
      const scheduleChanged =
        origStartDate !== startDate || origEndDate !== endDate || origStartTime !== normStart || origEndTime !== normEnd;
      const dlChanged = origDl !== registrationDeadline;
      const isExistingHistorical = Boolean(origStartDate && origStartDate < getNowKolkata().date);
      const requireFuture =
        !editingId || (!isExistingHistorical && (scheduleChanged || dlChanged)) || (isExistingHistorical && startDate !== origStartDate);
      const evtErr = validateEventSchedule({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        registrationDeadline: registrationDeadline || undefined,
        requireFuture,
      });
      if (evtErr) {
        setError(evtErr);
        return;
      }
    }
    const payload = {
      category,
      announcementType,
      title,
      eventName: eventName.trim() || null,
      description,
      startDate: startDate || null,
      endDate: endDate || null,
      startTime: startTime || null,
      endTime: endTime || null,
      eligibility: eligibility.trim() || null,
      targetAudience: targetAudience.trim() || null,
      attachments,
      links,
      hallId: category === 'Events' ? (hallId || null) : null,
      registrationMode: category === 'Events' ? registrationMode : 'Both',
      maxTeamSize: category === 'Events' ? maxTeamSize : 4,
      registrationDeadline: category === 'Events' ? (registrationDeadline || null) : null,
      scheduleNotes: category === 'Events' ? (scheduleNotes.trim() || null) : null,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/events-info/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess('Campus announcement updated.');
      } else {
        const res = await apiFetch<{ approvalStatus?: string }>('/api/events-info', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(
          res.approvalStatus === 'Pending Approval'
            ? 'Event submitted for approval by HOD / Administration.'
            : 'Campus announcement published.'
        );
      }
      resetComposer();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save announcement.');
    }
  }

  const unpublishedCount = items.filter((it) => it.publicationStatus === 'Unpublished').length;
  const showUnpublishedTab = canPublish || canApproveEvents || unpublishedCount > 0;
  const visibleItems = items.filter((it) => {
    const isUnpub = it.publicationStatus === 'Unpublished';
    if (viewFeed === 'Published' && isUnpub) return false;
    if (viewFeed === 'Unpublished' && !isUnpub) return false;
    return filterCat === 'All' ? true : it.category === filterCat;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Events & Info</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            College Event Management (Approval, Hall Booking, Online Registration, QR Attendance, Feedback & Certificates) and General Information
          </p>
        </div>
        {canPublish && (
          <button
            type="button"
            onClick={() => {
              if (showForm) resetComposer();
              else setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Close Form' : 'Publish Event / Info'}</span>
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showForm && canPublish && (
        <form onSubmit={handlePublish} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {editingId ? 'Edit Campus Announcement' : 'Publish Campus-Wide Announcement'}
            </h2>
            {scopedEvents && (
              <span className="text-xs text-teal-700 dark:text-teal-400 font-medium">
                Event Coordinator scope: {scopedEvents.join(', ')}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category *</label>
              <select
                value={category}
                disabled={Boolean(scopedEvents)}
                onChange={(e) => {
                  const val = e.target.value as 'Events' | 'General Information';
                  setCategory(val);
                  setAnnouncementType(val === 'Events' ? EVENT_TYPES[0] : INFO_TYPES[0]);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Events">Events</option>
                <option value="General Information">General Information</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Announcement Type *</label>
              <select
                value={announcementType}
                onChange={(e) => setAnnouncementType(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {(category === 'Events' ? EVENT_TYPES : INFO_TYPES).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Event Name {scopedEvents ? '*' : '(Optional for Info)'}
              </label>
              <input
                type="text"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder="e.g. TechNova Symposium 2026"
                required={Boolean(scopedEvents)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Full announcement headline"
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Start Date (Optional)</label>
              <input type="date" min={!editingId ? getNowKolkata().date : undefined} value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Date (Optional)</label>
              <input type="date" min={startDate || (!editingId ? getNowKolkata().date : undefined)} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start Time <span className="font-normal text-slate-400">(IST: {getNowKolkata().time})</span>
                </label>
                <input
                  type="time"
                  min={startDate === getNowKolkata().date ? getNowKolkata().time : undefined}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Time</label>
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
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Participation Eligibility</label>
              <input type="text" value={eligibility} onChange={(e) => setEligibility(e.target.value)} placeholder="Who can participate" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Target Audience</label>
              <input type="text" value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} placeholder="e.g. All UG & PG Students, Faculty" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>

            {category === 'Events' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Book Campus Hall Venue (Optional)
                  </label>
                  <select
                    value={hallId}
                    onChange={(e) => setHallId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">No hall booking linked</option>
                    {halls.map((h) => (
                      <option key={h.id} value={h.id} disabled={!h.slotAvailable && h.id !== hallId}>
                        {h.hallName}
                        {h.capacityLabel ? ` (${h.capacityLabel} seats)` : ''}
                        {!h.slotAvailable ? ` — ${h.conflictNote ?? 'Unavailable'}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Online Registration Mode</label>
                  <select
                    value={registrationMode}
                    onChange={(e) => setRegistrationMode(e.target.value as 'Both' | 'Individual' | 'Team')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="Both">Individual & Team</option>
                    <option value="Individual">Individual Only</option>
                    <option value="Team">Team Only</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Max Team Size</label>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={maxTeamSize}
                      onChange={(e) => setMaxTeamSize(Number(e.target.value) || 4)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reg. Deadline</label>
                    <input
                      type="date"
                      min={!editingId ? getNowKolkata().date : undefined}
                      max={endDate || startDate || undefined}
                      value={registrationDeadline}
                      onChange={(e) => setRegistrationDeadline(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Event Schedule / Logistics Notes</label>
                  <input
                    type="text"
                    value={scheduleNotes}
                    onChange={(e) => setScheduleNotes(e.target.value)}
                    placeholder="e.g. Reporting time 09:00 AM, AV check at 09:15 AM"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Full Description * (No word limit)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Images / Posters / PDFs / Documents</label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>{uploading ? 'Uploading...' : 'Attach Posters, PDFs or Docs'}</span>
                <input type="file" multiple accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt" onChange={handleFileUpload} className="hidden" />
              </label>
              {attachments.length > 0 && (
                <div className="space-y-2">
                  {attachments.map((a, idx) => (
                    <div key={idx} className="text-xs border border-slate-200 dark:border-slate-800 rounded-lg p-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium truncate">{a.name}</p>
                        <button type="button" onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 hover:underline cursor-pointer shrink-0">
                          Remove
                        </button>
                      </div>
                      {a.mimeType.startsWith('image/') && (
                        <img src={a.url} alt={a.name} className="mt-1.5 max-h-36 rounded object-contain border border-slate-200 dark:border-slate-700" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">External URL Links (Multiple supported)</label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="button" onClick={addLink} className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Add URL
                </button>
              </div>
              {links.length > 0 && (
                <ul className="space-y-1 text-xs">
                  {links.map((lk, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2 text-teal-700 dark:text-teal-400">
                      <span className="truncate">{lk}</span>
                      <button type="button" onClick={() => setLinks((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 hover:underline cursor-pointer">
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={resetComposer} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              {editingId ? 'Save Changes' : 'Publish Announcement'}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
          {(['All', 'Events', 'General Information'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                filterCat === cat ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {showUnpublishedTab && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setViewFeed('Published')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewFeed === 'Published' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Campus Published ({items.filter((it) => it.publicationStatus !== 'Unpublished').length})
            </button>
            <button
              type="button"
              onClick={() => setViewFeed('Unpublished')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewFeed === 'Unpublished' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Unpublished / Hidden ({unpublishedCount})
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <LoadingState />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title={viewFeed === 'Unpublished' ? 'No unpublished announcements' : 'No campus announcements published'}
          description={
            viewFeed === 'Unpublished'
              ? 'Unpublished Events and General Information announcements appear here for creators and administrators to edit and republish.'
              : 'Published campus-wide Events and General Information notices will appear here.'
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleItems.map((it) => {
            const isCancelled = it.eventStatus === 'Cancelled';
            const isUnpublished = it.publicationStatus === 'Unpublished';
            const canLifecycle = canManageLifecycle(it);

            return (
            <article key={it.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-teal-700 dark:text-teal-400 font-semibold">
                    <span>{it.category}</span>
                    <span>·</span>
                    <span>{it.announcementType}</span>
                    {it.eventName && (
                      <>
                        <span>·</span>
                        <span>{it.eventName}</span>
                      </>
                    )}
                    {isUnpublished && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                        <EyeOff className="w-3 h-3" />
                        <span>Unpublished</span>
                      </span>
                    )}
                    {isCancelled && <StatusIndicator status="Cancelled" />}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">{it.title}</h3>
                </div>
                <div className="text-right text-xs text-slate-500 flex flex-col items-end gap-1">
                  <p className="font-medium text-slate-700 dark:text-slate-300">{it.publisherName} ({it.publisherRole})</p>
                  <p className="tabular-nums">{formatDateTime(it.createdAt)}</p>
                  <div className="flex flex-wrap items-center justify-end gap-2 mt-0.5">
                    {canEditAnnouncement(it) && (
                      <button
                        type="button"
                        onClick={() => startEdit(it)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                    {canLifecycle && !isUnpublished && (
                      <button
                        type="button"
                        onClick={() => setPendingUnpublishId(pendingUnpublishId === it.id ? null : it.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Unpublish</span>
                      </button>
                    )}
                    {canLifecycle && isUnpublished && (
                      <button
                        type="button"
                        disabled={lifecycleBusy}
                        onClick={() => handlePublicationAction(it, 'Republish')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Republish</span>
                      </button>
                    )}
                    {canLifecycle && it.category === 'Events' && !isCancelled && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingEventId(cancellingEventId === it.id ? null : it.id);
                          setCancelReason('');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Cancel Event</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {pendingUnpublishId === it.id && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <p className="text-amber-900 dark:text-amber-200">
                    Unpublishing hides this announcement from the campus feed while preserving all records, attachments, and registrations. You can edit and republish it later.
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPendingUnpublishId(null)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                    >
                      Keep Published
                    </button>
                    <button
                      type="button"
                      disabled={lifecycleBusy}
                      onClick={() => handlePublicationAction(it, 'Unpublish')}
                      className="px-3 py-1 rounded font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                    >
                      Confirm Unpublish
                    </button>
                  </div>
                </div>
              )}

              {cancellingEventId === it.id && (
                <form
                  onSubmit={(e) => handleCancelEvent(e, it)}
                  className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-3 space-y-2 text-xs"
                >
                  <p className="font-semibold text-rose-900 dark:text-rose-200">
                    Cancel Event Confirmation — All active registered participants will be notified, registrations and attendance will be locked, and linked hall reservations released.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Enter reason for cancelling this event (required)"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-950"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingEventId(null);
                          setCancelReason('');
                        }}
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                      >
                        Keep Event
                      </button>
                      <button
                        type="submit"
                        disabled={lifecycleBusy}
                        className="px-3 py-1.5 rounded font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                      >
                        Confirm Cancel Event
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {isCancelled && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/25 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <strong>Event Cancelled</strong>
                  {it.cancelledByName ? ` by ${it.cancelledByName}` : ''}
                  {it.cancelledAt ? ` on ${formatDateTime(it.cancelledAt)}` : ''}
                  {it.cancelReason ? ` · Reason: ${it.cancelReason}` : ''}
                </div>
              )}

              <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{it.description}</p>

              {(it.startDate || it.endDate || it.startTime || it.eligibility || it.targetAudience || it.scheduleNotes) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  {(it.startDate || it.endDate) && (
                    <div>
                      <span className="text-slate-500 block">Dates</span>
                      <span className="font-medium tabular-nums">{it.startDate ?? '—'} {it.endDate ? `to ${it.endDate}` : ''}</span>
                    </div>
                  )}
                  {(it.startTime || it.endTime) && (
                    <div>
                      <span className="text-slate-500 block">Timings</span>
                      <span className="font-medium tabular-nums">{it.startTime ?? '—'} {it.endTime ? `– ${it.endTime}` : ''}</span>
                    </div>
                  )}
                  {it.eligibility && (
                    <div>
                      <span className="text-slate-500 block">Eligibility</span>
                      <span className="font-medium">{it.eligibility}</span>
                    </div>
                  )}
                  {it.targetAudience && (
                    <div>
                      <span className="text-slate-500 block">Target Audience</span>
                      <span className="font-medium">{it.targetAudience}</span>
                    </div>
                  )}
                  {it.scheduleNotes && (
                    <div className="sm:col-span-2 lg:col-span-4">
                      <span className="text-slate-500 block">Schedule Notes</span>
                      <span className="font-medium">{it.scheduleNotes}</span>
                    </div>
                  )}
                </div>
              )}

              {it.attachments.length > 0 && (
                <div className="space-y-2 pt-2">
                  {it.attachments.filter((a) => a.mimeType.startsWith('image/')).map((img, i) => (
                    <img key={i} src={img.url} alt={img.name} className="max-h-72 rounded-lg border border-slate-200 dark:border-slate-700 object-contain" />
                  ))}
                  <div className="flex flex-wrap gap-2">
                    {it.attachments.map((att, i) => (
                      <a key={i} href={att.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">
                        <FileText className="w-3.5 h-3.5 text-teal-600" />
                        <span>{att.name}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {it.links.length > 0 && (
                <div className="flex flex-wrap gap-3 pt-1 text-xs">
                  {it.links.filter(isSafeExternalUrl).map((lk, i) => (
                    <a key={i} href={lk} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline">
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{lk}</span>
                    </a>
                  ))}
                </div>
              )}

              <EventApprovalBar
                item={it}
                canApprove={canApproveEvents}
                currentUserId={user.id}
                currentUserRole={user.baseRole}
                onUpdated={loadData}
                onError={(msg) => setError(msg)}
                onSuccess={(msg) => setSuccess(msg)}
              />

              <ParticipantEventActions
                item={it}
                canManage={canManageEventItem(it)}
                onOpenManage={() => setManagingEvent(it)}
                onOpenRegistrationForm={() => setRegisteringEventId(it.id)}
                onOpenFormBuilder={() => setBuildingFormFor(it)}
                onUpdated={loadData}
                onError={(msg) => setError(msg)}
                onSuccess={(msg) => setSuccess(msg)}
              />
            </article>
            );
          })}
        </div>
      )}

      {managingEvent && (
        <OrganiserEventManagerModal
          event={managingEvent}
          user={user}
          onClose={() => setManagingEvent(null)}
          onOpenFormBuilder={() => {
            setBuildingFormFor(managingEvent);
            setManagingEvent(null);
          }}
          onParentUpdated={loadData}
        />
      )}

      {buildingFormFor && (
        <RegistrationFormBuilderModal
          event={buildingFormFor}
          onClose={() => setBuildingFormFor(null)}
          onSaved={loadData}
        />
      )}

      {registeringEventId && (
        <ParticipantRegistrationFormModal
          eventId={registeringEventId}
          onClose={() => {
            setRegisteringEventId(null);
            if (window.location.hash.startsWith('#event-reg=')) {
              history.replaceState(null, '', window.location.pathname + window.location.search);
            }
          }}
          onRegistered={loadData}
        />
      )}
    </div>
  );
}

// ==========================================
// 2. COMPLAINTS & FEEDBACK (STUDENT SERVICES)
// ==========================================

const COMPLAINT_CATEGORIES = ['Classroom & Equipment', 'Laboratory & IT', 'Campus Facilities & Maintenance', 'Hostel & Mess', 'Library Services', 'Academic Support', 'General Feedback'];

export function ComplaintsFeedbackView({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<ComplaintFeedbackItem[]>([]);
  const [canHandle, setCanHandle] = useState(false);
  const [canAssign, setCanAssign] = useState(false);
  const [canViewReports, setCanViewReports] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUserOption[]>([]);
  const [assignableDepartments, setAssignableDepartments] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'list' | 'reports'>('list');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [submissionType, setSubmissionType] = useState<'Complaint' | 'Feedback'>('Complaint');
  const [category, setCategory] = useState(COMPLAINT_CATEGORIES[0]);
  const [privacy, setPrivacy] = useState<'Anonymous' | 'Confidential' | 'Standard'>('Confidential');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<AttachmentItem | null>(null);
  const [uploading, setUploading] = useState(false);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        canHandle: boolean;
        canAssign?: boolean;
        canViewReports?: boolean;
        assignableUsers?: AssignableUserOption[];
        assignableDepartments?: string[];
        items: ComplaintFeedbackItem[];
      }>('/api/complaints');
      setItems(res.items);
      setCanHandle(res.canHandle);
      setCanAssign(Boolean(res.canAssign));
      setCanViewReports(Boolean(res.canViewReports));
      setAssignableUsers(res.assignableUsers ?? []);
      setAssignableDepartments(res.assignableDepartments ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaints and feedback.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadFiles([e.target.files[0]]);
      if (uploaded[0]) setPhoto(uploaded[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ referenceId: string }>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          submissionType,
          category,
          description,
          privacy,
          photoUrl: photo?.url ?? null,
          photoName: photo?.name ?? null,
        }),
      });
      setSuccess(`${submissionType} submitted with Reference ID ${res.referenceId}.`);
      setShowForm(false);
      setDescription('');
      setPhoto(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Complaints & Feedback</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Submit issues or feedback with photo capture · Priority, department assignment, resolution tracking & privacy-safe reports
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{showForm ? 'Close Form' : 'Submit Complaint / Feedback'}</span>
        </button>
      </div>

      {canViewReports && (
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              activeTab === 'list' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Submissions & Tracking
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              activeTab === 'reports' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Complaint Reports
          </button>
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">New Submission</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Submission Type *</label>
              <select value={submissionType} onChange={(e) => setSubmissionType(e.target.value as 'Complaint' | 'Feedback')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="Complaint">Complaint</option>
                <option value="Feedback">Feedback</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category *</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {COMPLAINT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Privacy Mode *</label>
              <select value={privacy} onChange={(e) => setPrivacy(e.target.value as 'Anonymous' | 'Confidential' | 'Standard')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="Anonymous">Anonymous (Identity never shown to handlers)</option>
                <option value="Confidential">Confidential (Identity restricted to authorised heads)</option>
                <option value="Standard">Standard (Named submission)</option>
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
            <ShieldAlert className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
            <span>
              <strong>Anonymous</strong> removes your name and account ID from handlers completely. <strong>Confidential</strong> retains your identity securely for authorised oversight personnel only.
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Full Description * (No word limit)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} required placeholder="Describe the issue or feedback in complete detail..." className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Attach Photograph (Upload or Camera Capture)</label>
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>{uploading ? 'Uploading...' : 'Upload from Device'}</span>
                <input type="file" accept="image/*" onChange={handlePhotoSelected} className="hidden" />
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Camera className="w-4 h-4 text-teal-600" />
                <span>Capture with Camera</span>
                <input type="file" accept="image/*" capture="environment" onChange={handlePhotoSelected} className="hidden" />
              </label>
            </div>
            {photo && (
              <div className="mt-2 inline-block border border-slate-200 dark:border-slate-700 rounded-lg p-2">
                <img src={photo.url} alt={photo.name} className="max-h-40 rounded object-contain" />
                <div className="flex items-center justify-between gap-4 mt-1 text-xs">
                  <span className="text-slate-500 truncate max-w-[200px]">{photo.name}</span>
                  <button type="button" onClick={() => setPhoto(null)} className="text-rose-600 hover:underline cursor-pointer">Remove</button>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">Submit</button>
          </div>
        </form>
      )}

      {activeTab === 'reports' && canViewReports ? (
        <ComplaintReportsPanel />
      ) : loading ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState
          title="No complaints or feedback recorded"
          description={user.baseRole === 'Student' ? 'Your submitted complaints and feedback records will appear here.' : 'Submitted complaints and feedback will appear here.'}
        />
      ) : (
        <div className="space-y-4">
          {items.map((c) => (
            <div key={c.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">{c.referenceId}</span>
                    <span>·</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{c.submissionType}</span>
                    <span>·</span>
                    <span className="text-slate-500">{c.category}</span>
                    <span>·</span>
                    <span className="text-slate-500">Privacy: {c.privacy}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Submitted by: {c.submitterName ?? 'Anonymous Submitter'} · {formatDateTime(c.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <PriorityBadge priority={c.priority ?? 'Medium'} />
                  <StatusIndicator status={c.status} />
                </div>
              </div>

              <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{c.description}</p>

              {c.photoUrl && (
                <div>
                  <img src={c.photoUrl} alt={c.photoName ?? 'Attachment'} className="max-h-56 rounded-lg border border-slate-200 dark:border-slate-700 object-contain" />
                </div>
              )}

              {(c.assignedDepartment || c.assignedToName || c.resolutionSummary) && !canHandle && (
                <div className="text-xs bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
                  {(c.assignedDepartment || c.assignedToName) && (
                    <p className="text-slate-600 dark:text-slate-300">
                      Assigned: <strong>{c.assignedDepartment ?? 'Department pending'}</strong>
                      {c.assignedToName ? ` · Handler: ${c.assignedToName}` : ''}
                    </p>
                  )}
                  {c.resolutionSummary && (
                    <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Latest Resolution: {c.resolutionSummary}
                    </p>
                  )}
                </div>
              )}

              {c.resolutionUpdates && c.resolutionUpdates.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Resolution Updates</p>
                  {c.resolutionUpdates.map((r, i) => (
                    <p key={i} className="text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{r.actionTaken}</span> ({r.resolutionDate}) — {r.description} ·{' '}
                      <span className="text-slate-500">{r.actorName}</span>
                    </p>
                  ))}
                </div>
              )}

              {c.history.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">Action History</p>
                  {c.history.map((h, i) => (
                    <p key={i} className="text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{h.status}</span> · {h.note} ({h.actorName} · {formatDateTime(h.changedAt)})
                    </p>
                  ))}
                </div>
              )}

              {canHandle && (
                <ComplaintHandlerPanel
                  complaint={c}
                  canAssign={canAssign}
                  assignableUsers={assignableUsers}
                  assignableDepartments={assignableDepartments}
                  onUpdated={loadData}
                  onError={(msg) => setError(msg)}
                  onSuccess={(msg) => setSuccess(msg)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ==========================================
// 3. LOST & FOUND (STUDENT SERVICES)
// ==========================================

export function LostFoundView({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<LostFoundItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState<'All' | 'Lost' | 'Found'>('All');

  const [classification, setClassification] = useState<'Lost' | 'Found'>('Lost');
  const [itemName, setItemName] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [eventDate, setEventDate] = useState(() => getNowKolkata().date);
  const [approxTime, setApproxTime] = useState('');
  const [location, setLocation] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [photo, setPhoto] = useState<AttachmentItem | null>(null);
  const [uploading, setUploading] = useState(false);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: LostFoundItem[] }>('/api/lost-found');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Lost & Found items.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    setUploading(true);
    try {
      const uploaded = await uploadFiles([e.target.files[0]]);
      if (uploaded[0]) setPhoto(uploaded[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ recordCode: string }>('/api/lost-found', {
        method: 'POST',
        body: JSON.stringify({
          itemName,
          itemDescription,
          classification,
          photoUrl: photo?.url ?? null,
          photoName: photo?.name ?? null,
          eventDate,
          approxTime: approxTime || null,
          location,
          contactInfo,
        }),
      });
      setSuccess(`Lost & Found item logged (${res.recordCode}).`);
      setShowForm(false);
      setItemName('');
      setItemDescription('');
      setLocation('');
      setContactInfo('');
      setPhoto(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit Lost & Found item.');
    }
  }

  async function handleStatusUpdate(id: string, status: string) {
    const note = window.prompt(`Note for marking item as ${status}:`) ?? '';
    try {
      await apiFetch(`/api/lost-found/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      });
      setSuccess(`Item status updated to ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  }

  const isStaffHandler = ['Super Admin', 'Campus Administrator', 'HOD', 'Maintenance Staff', 'Hostel Warden', 'Librarian'].includes(user.baseRole);

  const visible = items.filter((it) => {
    if (filterClass !== 'All' && it.classification !== filterClass) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        it.itemName.toLowerCase().includes(q) ||
        it.itemDescription.toLowerCase().includes(q) ||
        it.location.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Lost & Found</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Report lost or found items with photographs, location, and claim details · Historical records are preserved
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{showForm ? 'Close Form' : 'Report Lost / Found Item'}</span>
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Report Item</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Classification *</label>
              <select value={classification} onChange={(e) => setClassification(e.target.value as 'Lost' | 'Found')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="Lost">Lost</option>
                <option value="Found">Found</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Item Name *</label>
              <input type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} required placeholder="e.g. Scientific Calculator, ID Card" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Last-Seen Location *</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} required placeholder="e.g. IT Block Lab 1, Main Auditorium" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date Lost / Found *</label>
              <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Approximate Time</label>
              <input type="time" value={approxTime} onChange={(e) => setApproxTime(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Contact / Claim Info *</label>
              <input type="text" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} required placeholder="e.g. Submit to BCA Dept Office / Contact name" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Item Description * (No word limit)</label>
            <textarea value={itemDescription} onChange={(e) => setItemDescription(e.target.value)} rows={3} required placeholder="Describe distinguishing marks, colour, brand, or contents..." className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Item Photograph (Upload or Camera Capture)</label>
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>{uploading ? 'Uploading...' : 'Upload Photograph'}</span>
                <input type="file" accept="image/*" onChange={handlePhotoSelected} className="hidden" />
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Camera className="w-4 h-4 text-teal-600" />
                <span>Capture with Camera</span>
                <input type="file" accept="image/*" capture="environment" onChange={handlePhotoSelected} className="hidden" />
              </label>
            </div>
            {photo && (
              <div className="mt-2 inline-block border border-slate-200 dark:border-slate-700 rounded-lg p-2">
                <img src={photo.url} alt={photo.name} className="max-h-40 rounded object-contain" />
                <div className="flex items-center justify-between gap-4 mt-1 text-xs">
                  <span className="text-slate-500">{photo.name}</span>
                  <button type="button" onClick={() => setPhoto(null)} className="text-rose-600 hover:underline cursor-pointer">Remove</button>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">Post Record</button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {(['All', 'Lost', 'Found'] as const).map((cl) => (
            <button
              key={cl}
              type="button"
              onClick={() => setFilterClass(cl)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                filterClass === cl ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {cl}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items or location..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : visible.length === 0 ? (
        <EmptyState title="No Lost & Found records" description="Reported lost or found items will appear here with claim details and history." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((it) => (
            <div key={it.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">{it.recordCode}</span>
                    <span>·</span>
                    <span className="font-semibold">{it.classification}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{it.itemName}</h3>
                </div>
                <StatusIndicator status={it.status === 'Recovered' || it.status === 'Claimed' ? 'Completed' : it.status} />
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{it.itemDescription}</p>

              {it.photoUrl && (
                <img src={it.photoUrl} alt={it.itemName} className="max-h-52 w-full rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-slate-50 dark:bg-slate-950" />
              )}

              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-teal-600" /> {it.location}</p>
                <p className="tabular-nums">Date: {it.eventDate}{it.approxTime ? ` · ${it.approxTime}` : ''}</p>
                <p className="col-span-2">Contact / Claim: <strong className="text-slate-800 dark:text-slate-200">{it.contactInfo}</strong></p>
                <p className="col-span-2 text-[11px] text-slate-500">Submitted by {it.submitterName} · {formatDateTime(it.createdAt)}</p>
              </div>

              {(isStaffHandler || it.submitterId === user.id) && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500">Update Status</span>
                  <select
                    value={it.status}
                    onChange={(e) => handleStatusUpdate(it.id, e.target.value)}
                    className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {['Open', 'Claimed', 'Recovered', 'Closed'].map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
              )}

              {it.history.length > 0 && (
                <div className="text-[11px] text-slate-500 space-y-0.5">
                  {it.history.slice(0, 3).map((h, i) => (
                    <p key={i}>{h.status}: {h.note} ({h.actorName} · {formatDateTime(h.changedAt)})</p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
