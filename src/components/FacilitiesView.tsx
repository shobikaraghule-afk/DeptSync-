import React, { useEffect, useMemo, useState } from 'react';
import { Building2, FlaskConical, Landmark, Plus, Calendar, Clock, Edit3 } from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import { CAMPUS_BLOCKS, SEPARATE_VENUE_BLOCK, type AuthUser } from '../shared/types';
import { resolveCategoryAndProgramme } from '../shared/academicConfig';
import { FLOOR_ORDER } from '../shared/venues';
import { AcademicCategorySelect, ProgrammeSelect, useStaffDepartmentScope } from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { addDaysToDateStr, getNowKolkata, getSuggestedNextKolkataSlot, validateStartEndSchedule } from '../shared/dateTimeValidation';

type RoomBookingCategory = 'Classroom' | 'Laboratory';

interface RoomFacilitiesMeta {
  wifi: string;
  projector: string;
  smartBoard: string;
}

interface RoomItem {
  id: string;
  roomName: string;
  displayName?: string;
  originalName?: string;
  roomType: string;
  block: string;
  floor: string | null;
  location?: string | null;
  capacity: number | null;
  capacityVerified?: boolean;
  isProvisionalCapacity?: boolean;
  facilities?: RoomFacilitiesMeta;
  description: string | null;
  isAvailable: boolean;
  isActive: boolean;
  slotAvailable: boolean;
  conflictNote: string | null;
}

interface HallItem {
  id: string;
  hallName: string;
  displayName?: string;
  originalName?: string;
  hallType: string;
  block: string | null;
  floor: string | null;
  location?: string | null;
  capacity: number | null;
  capacityLabel?: string | null;
  capacityMin?: number | null;
  capacityMax?: number | null;
  capacityVerified?: boolean;
  description: string | null;
  isAvailable: boolean;
  slotAvailable: boolean;
  conflictNote: string | null;
}

interface BookableRoomItem {
  id: string;
  facilityKind: 'Room';
  category: RoomBookingCategory;
  displayName: string;
  originalName: string;
  block: string;
  floor: string;
  location: string;
  capacity: number | null;
  capacityVerified: boolean;
  isProvisionalCapacity: boolean;
  facilities: RoomFacilitiesMeta;
  description: string | null;
  isAvailable: boolean;
  isActive: boolean;
  slotAvailable: boolean;
  conflictNote: string | null;
}

interface BookingItem {
  id: string;
  facilityKind: string;
  roomType?: string | null;
  facilityId: string;
  facilityName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  shift: string | null;
  purpose: string;
  department: string;
  status: string;
  requestedBy: string;
  requestedByName: string;
  approvedByName: string | null;
  history: Array<{ id: number; action: string; details: string; actorName: string; createdAt: string }>;
}

const ALL_BLOCKS_ORDER: readonly string[] = [...CAMPUS_BLOCKS, SEPARATE_VENUE_BLOCK];

function sortFloors(floors: Iterable<string>): string[] {
  const rank = new Map<string, number>(FLOOR_ORDER.map((f, i) => [f, i]));
  return Array.from(new Set(floors)).sort((a, b) => {
    const ra = rank.get(a) ?? 99;
    const rb = rank.get(b) ?? 99;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

function sortBlocks(blocks: Iterable<string>): string[] {
  const rank = new Map<string, number>(ALL_BLOCKS_ORDER.map((b, i) => [b, i]));
  return Array.from(new Set(blocks)).sort((a, b) => {
    const ra = rank.get(a) ?? 99;
    const rb = rank.get(b) ?? 99;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

// ==========================================
// 1. STRICTLY SEPARATED CLASSROOM BOOKING & LAB BOOKING
// ==========================================

export function ClassroomLabView({ user }: { user: AuthUser }) {
  const canManageRooms = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const canBook =
    ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    user.permissions.includes('booking.create');
  const canApprove = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);

  const [bookingMode, setBookingMode] = useState<RoomBookingCategory>('Classroom');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters (cascading Block -> Floor -> Venue strictly within the selected venue category)
  const [filterBlock, setFilterBlock] = useState('All');
  const [filterFloor, setFilterFloor] = useState('All');
  const [filterVenueId, setFilterVenueId] = useState('All');
  const [filterMinCap, setFilterMinCap] = useState('');
  const initialSlot = getSuggestedNextKolkataSlot(30, 60);
  const [searchDate, setSearchDate] = useState(initialSlot.startDate);
  const [searchStart, setSearchStart] = useState(initialSlot.startTime);
  const [searchEnd, setSearchEnd] = useState(initialSlot.endDate === initialSlot.startDate ? initialSlot.endTime : '23:55');
  const [shift, setShift] = useState<'First Shift' | 'Second Shift'>('Second Shift');
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  // Add Room / Laboratory Form
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomType, setNewRoomType] = useState<RoomBookingCategory>('Classroom');
  const [newBlock, setNewBlock] = useState<string>(CAMPUS_BLOCKS[0]);
  const [newFloor, setNewFloor] = useState('');
  const [newCap, setNewCap] = useState('');
  const [newDesc, setNewDesc] = useState('');

  // Inline Venue Metadata Edit (Super Admin / Campus Admin)
  const [editingVenue, setEditingVenue] = useState<BookableRoomItem | null>(null);
  const [editFloor, setEditFloor] = useState('');
  const [editCap, setEditCap] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editAvailable, setEditAvailable] = useState(true);

  // Booking State
  const nowIst = useKolkataNow();
  const staffScope = useStaffDepartmentScope(user);
  const initialBookingScope = resolveCategoryAndProgramme(user.department);
  const defaultBookingCat =
    staffScope.isRestricted && staffScope.allowedCategories.length === 1
      ? staffScope.allowedCategories[0]
      : staffScope.isRestricted && staffScope.allowedCategories.length === 0 && staffScope.allowAdministration
        ? 'Administration'
        : initialBookingScope.academicCategory;
  const defaultBookingProg =
    defaultBookingCat === 'Administration'
      ? 'Administration'
      : defaultBookingCat && staffScope.isRestricted && (staffScope.allowedProgrammesByCategory[defaultBookingCat] ?? []).length === 1
        ? staffScope.allowedProgrammesByCategory[defaultBookingCat][0]
        : initialBookingScope.programme;
  const [bookingVenue, setBookingVenue] = useState<BookableRoomItem | null>(null);
  const [purpose, setPurpose] = useState('');
  const [deptCategory, setDeptCategory] = useState(defaultBookingCat);
  const [dept, setDept] = useState(defaultBookingProg);

  // Inline Reschedule State
  const [reschedulingBooking, setReschedulingBooking] = useState<BookingItem | null>(null);
  const [reschedDate, setReschedDate] = useState('');
  const [reschedStart, setReschedStart] = useState('');
  const [reschedEnd, setReschedEnd] = useState('');

  async function loadData(mode: RoomBookingCategory = bookingMode) {
    setLoading(true);
    setError(null);
    try {
      const rmQs = new URLSearchParams({
        date: searchDate,
        startTime: searchStart,
        endTime: searchEnd,
        roomType: mode,
      });
      const bkQs = new URLSearchParams({
        kind: 'Room',
        roomType: mode,
      });
      const [rmRes, bkRes] = await Promise.all([
        apiFetch<{ rooms: RoomItem[] }>(`/api/rooms?${rmQs.toString()}`),
        apiFetch<{ bookings: BookingItem[] }>(`/api/bookings?${bkQs.toString()}`),
      ]);
      setRooms(rmRes.rooms);
      setBookings(bkRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load classrooms and laboratories.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData(bookingMode);
  }, [bookingMode, searchDate, searchStart, searchEnd]);

  function handleModeSwitch(nextMode: RoomBookingCategory) {
    if (nextMode === bookingMode) return;
    setBookingMode(nextMode);
    setNewRoomType(nextMode);
    setFilterBlock('All');
    setFilterFloor('All');
    setFilterVenueId('All');
    setBookingVenue(null);
    setEditingVenue(null);
    setReschedulingBooking(null);
  }

  // Strictly scoped to the active venue category (Classroom ONLY or Laboratory ONLY — zero halls)
  const categoryVenues = useMemo<BookableRoomItem[]>(() => {
    return rooms
      .filter((r) => {
        if (!(r.isActive || canManageRooms)) return false;
        const normalizedType: RoomBookingCategory =
          r.roomType === 'Lab' || r.roomType === 'Laboratory' ? 'Laboratory' : 'Classroom';
        return normalizedType === bookingMode;
      })
      .map((r) => ({
        id: r.id,
        facilityKind: 'Room' as const,
        category: bookingMode,
        displayName: r.displayName || r.roomName,
        originalName: r.originalName || r.roomName,
        block: r.block,
        floor: r.floor || 'Not specified',
        location: r.location || r.block,
        capacity: r.capacity,
        capacityVerified: Boolean(r.capacityVerified),
        isProvisionalCapacity: Boolean(r.isProvisionalCapacity ?? !r.capacityVerified),
        facilities: r.facilities ?? {
          wifi: 'Available',
          projector: 'Available',
          smartBoard: 'Not Available',
        },
        description: r.description,
        isAvailable: r.isAvailable,
        isActive: r.isActive,
        slotAvailable: r.slotAvailable,
        conflictNote: r.conflictNote,
      }));
  }, [rooms, bookingMode, canManageRooms]);

  const availableBlocks = useMemo(
    () => sortBlocks(categoryVenues.map((v) => v.block)),
    [categoryVenues]
  );

  const blockFiltered = useMemo(
    () => (filterBlock === 'All' ? categoryVenues : categoryVenues.filter((v) => v.block === filterBlock)),
    [categoryVenues, filterBlock]
  );

  const availableFloors = useMemo(
    () => sortFloors(blockFiltered.map((v) => v.floor)),
    [blockFiltered]
  );

  const floorFiltered = useMemo(
    () => (filterFloor === 'All' ? blockFiltered : blockFiltered.filter((v) => v.floor === filterFloor)),
    [blockFiltered, filterFloor]
  );

  const availableVenuesForDropdown = useMemo(
    () => [...floorFiltered].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [floorFiltered]
  );

  // Reset child filters automatically if parent filter narrows them out
  useEffect(() => {
    if (filterBlock !== 'All' && !availableBlocks.includes(filterBlock)) {
      setFilterBlock('All');
    }
  }, [availableBlocks, filterBlock]);

  useEffect(() => {
    if (filterFloor !== 'All' && !availableFloors.includes(filterFloor)) {
      setFilterFloor('All');
    }
  }, [availableFloors, filterFloor]);

  useEffect(() => {
    if (filterVenueId !== 'All' && !availableVenuesForDropdown.some((v) => v.id === filterVenueId)) {
      setFilterVenueId('All');
    }
  }, [availableVenuesForDropdown, filterVenueId]);

  const visibleVenues = useMemo(() => {
    return floorFiltered.filter((v) => {
      if (filterVenueId !== 'All' && v.id !== filterVenueId) return false;
      if (filterMinCap && (v.capacity === null || v.capacity < Number(filterMinCap))) return false;
      if (onlyAvailable && !v.slotAvailable) return false;
      return true;
    });
  }, [floorFiltered, filterVenueId, filterMinCap, onlyAvailable]);

  async function handleAddRoom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomName: newRoomName,
          roomType: newRoomType,
          block: newBlock,
          floor: newFloor || null,
          capacity: newCap ? Number(newCap) : null,
          description: newDesc || null,
        }),
      });
      setSuccess(`Added ${newRoomName} (${newRoomType}) to ${newBlock}.`);
      setShowAddRoom(false);
      setNewRoomName('');
      setNewFloor('');
      setNewCap('');
      setNewDesc('');
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add venue.');
    }
  }

  function startEditVenue(v: BookableRoomItem) {
    setEditingVenue(v);
    setEditFloor(v.floor === 'Not specified' ? '' : v.floor);
    setEditCap(v.capacity !== null ? String(v.capacity) : '');
    setEditDesc(v.description ?? '');
    setEditAvailable(v.isAvailable);
  }

  async function handleSaveVenueMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVenue) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/rooms/${editingVenue.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          floor: editFloor.trim() || 'Not specified',
          capacity: editCap.trim() ? Number(editCap) : null,
          description: editDesc.trim() || null,
          isAvailable: editAvailable,
        }),
      });
      setSuccess(`Updated details for ${editingVenue.displayName}.`);
      setEditingVenue(null);
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update venue details.');
    }
  }

  async function handleBookVenue(e: React.FormEvent) {
    e.preventDefault();
    if (!bookingVenue) return;
    setError(null);
    setSuccess(null);
    const dateErr = validateStartEndSchedule({
      startDate: searchDate,
      startTime: searchStart,
      endDate: searchDate,
      endTime: searchEnd,
      label: `${bookingMode} booking`,
      requireFutureStart: true,
      requireTimes: true,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    try {
      const res = await apiFetch<{ status: string }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          facilityKind: 'Room',
          facilityId: bookingVenue.id,
          bookingDate: searchDate,
          startTime: searchStart,
          endTime: searchEnd,
          shift,
          purpose,
          academicCategory: deptCategory,
          department: dept,
        }),
      });
      setSuccess(`Booking for ${bookingVenue.displayName} submitted (${res.status}).`);
      setBookingVenue(null);
      setPurpose('');
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking conflict or error.');
    }
  }

  async function decideBooking(id: string, decision: 'Approved' | 'Rejected') {
    try {
      await apiFetch(`/api/bookings/${id}/decide`, { method: 'PATCH', body: JSON.stringify({ decision }) });
      setSuccess(`Booking ${decision.toLowerCase()}.`);
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  function startReschedule(b: BookingItem) {
    setReschedulingBooking(b);
    setReschedDate(b.bookingDate);
    setReschedStart(b.startTime);
    setReschedEnd(b.endTime);
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!reschedulingBooking) return;
    setError(null);
    setSuccess(null);
    const isHistoricalUnchanged =
      reschedulingBooking.bookingDate < getNowKolkata().date && reschedulingBooking.bookingDate === reschedDate;
    const dateErr = validateStartEndSchedule({
      startDate: reschedDate,
      startTime: reschedStart,
      endDate: reschedDate,
      endTime: reschedEnd,
      label: `${bookingMode} reschedule`,
      requireFutureStart: !isHistoricalUnchanged,
      requireTimes: true,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    try {
      await apiFetch(`/api/bookings/${reschedulingBooking.id}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({ bookingDate: reschedDate, startTime: reschedStart, endTime: reschedEnd }),
      });
      setSuccess('Booking rescheduled after overlap verification.');
      setReschedulingBooking(null);
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reschedule conflict.');
    }
  }

  async function cancelBooking(id: string) {
    try {
      await apiFetch(`/api/bookings/${id}/cancel`, { method: 'PATCH' });
      setSuccess('Booking cancelled.');
      await loadData(bookingMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed.');
    }
  }

  const displayedBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (b.facilityKind !== 'Room') return false;
      const bType = b.roomType === 'Lab' ? 'Laboratory' : b.roomType;
      return bType === bookingMode;
    });
  }, [bookings, bookingMode]);

  const isClassroomMode = bookingMode === 'Classroom';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {isClassroomMode ? 'Classroom Booking' : 'Lab Booking'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isClassroomMode
              ? 'Classrooms only · 8 campus blocks · Live slot availability & overlap protection'
              : 'Laboratories only · Campus computer, science & media labs · Live slot availability & overlap protection'}
          </p>
        </div>
        {canManageRooms && (
          <button
            type="button"
            onClick={() => {
              setNewRoomType(bookingMode);
              setShowAddRoom((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showAddRoom ? 'Close Form' : isClassroomMode ? 'Add Classroom' : 'Add Laboratory'}</span>
          </button>
        )}
      </div>

      {/* Strict Mode Switcher: Classroom Booking vs Lab Booking */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => handleModeSwitch('Classroom')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            bookingMode === 'Classroom'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Classroom Booking</span>
        </button>
        <button
          type="button"
          onClick={() => handleModeSwitch('Laboratory')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            bookingMode === 'Laboratory'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span>Lab Booking</span>
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {showAddRoom && canManageRooms && (
        <form onSubmit={handleAddRoom} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Add {newRoomType === 'Classroom' ? 'Classroom' : 'Laboratory'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Venue Name</label>
              <input type="text" value={newRoomName} onChange={(e) => setNewRoomName(e.target.value)} placeholder={newRoomType === 'Classroom' ? 'e.g. IT M32' : 'e.g. AI Research Lab'} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Venue Type</label>
              <select value={newRoomType} onChange={(e) => setNewRoomType(e.target.value as RoomBookingCategory)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="Classroom">Classroom</option>
                <option value="Laboratory">Laboratory</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Block</label>
              <select value={newBlock} onChange={(e) => setNewBlock(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {CAMPUS_BLOCKS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Floor (Optional)</label>
              <input type="text" value={newFloor} onChange={(e) => setNewFloor(e.target.value)} placeholder="e.g. 2nd Floor" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Capacity (Optional)</label>
              <input type="number" min={1} value={newCap} onChange={(e) => setNewCap(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description (Optional)</label>
              <input type="text" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowAddRoom(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              Add {newRoomType === 'Classroom' ? 'Classroom' : 'Laboratory'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Cascading Availability Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Block ({availableBlocks.length})</label>
          <select value={filterBlock} onChange={(e) => setFilterBlock(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Blocks</option>
            {availableBlocks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Floor</label>
          <select value={filterFloor} onChange={(e) => setFilterFloor(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Floors</option>
            {availableFloors.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">
            {isClassroomMode ? 'Classroom' : 'Laboratory'} ({availableVenuesForDropdown.length})
          </label>
          <select value={filterVenueId} onChange={(e) => setFilterVenueId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Matching {isClassroomMode ? 'Classrooms' : 'Laboratories'}</option>
            {availableVenuesForDropdown.map((v) => (
              <option key={v.id} value={v.id}>
                {v.displayName} ({v.floor})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Min Capacity (Est. 50–60)</label>
          <input type="number" min={1} value={filterMinCap} onChange={(e) => setFilterMinCap(e.target.value)} placeholder="e.g. 55" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Date</label>
          <input type="date" min={getNowKolkata().date} value={searchDate} onChange={(e) => setSearchDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Shift</label>
          <select value={shift} onChange={(e) => setShift(e.target.value as 'First Shift' | 'Second Shift')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="First Shift">First Shift</option>
            <option value="Second Shift">Second Shift</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">
            Start & End Time <span className="text-slate-400">(IST: {getNowKolkata().time})</span>
          </label>
          <div className="flex gap-2">
            <input
              type="time"
              min={searchDate === getNowKolkata().date ? getNowKolkata().time : undefined}
              value={searchStart}
              onChange={(e) => setSearchStart(e.target.value)}
              className="w-1/2 px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="time"
              min={searchStart || undefined}
              value={searchEnd}
              onChange={(e) => setSearchEnd(e.target.value)}
              className="w-1/2 px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
        <div className="flex items-end pb-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} className="rounded text-teal-600" />
            <span>Hide conflicting / unavailable {isClassroomMode ? 'classrooms' : 'labs'}</span>
          </label>
        </div>
      </div>

      {editingVenue && canManageRooms && (
        <form onSubmit={handleSaveVenueMeta} className="bg-slate-50 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Edit {editingVenue.category} Details · {editingVenue.displayName} ({editingVenue.block})
            </h3>
            <button type="button" onClick={() => setEditingVenue(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Floor</label>
              <input type="text" value={editFloor} onChange={(e) => setEditFloor(e.target.value)} placeholder="Not specified" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Capacity (leave blank if unverified)</label>
              <input type="number" min={1} value={editCap} onChange={(e) => setEditCap(e.target.value)} placeholder="Unverified / Not specified" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Description</label>
              <input type="text" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={editAvailable} onChange={(e) => setEditAvailable(e.target.checked)} className="rounded text-teal-600" />
              <span>Available for booking</span>
            </label>
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
              Save Details
            </button>
          </div>
        </form>
      )}

      {bookingVenue && (
        <form onSubmit={handleBookVenue} className="bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Book {bookingVenue.displayName} ({bookingVenue.block} · {bookingVenue.floor}) · {searchDate} {searchStart}–{searchEnd} ({shift})
            </h3>
            <button type="button" onClick={() => setBookingVenue(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} required placeholder="Purpose (e.g. B.C.A Second Year Practical Session)" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            </div>
            <AcademicCategorySelect
              value={deptCategory}
              onChange={(nextCat) => {
                setDeptCategory(nextCat);
                setDept(nextCat === 'Administration' ? 'Administration' : '');
              }}
              includeAdministration
              required
            />
            <ProgrammeSelect
              category={deptCategory}
              value={dept}
              onChange={setDept}
              includeLegacyValue={dept}
              required
            />
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Submit Booking Request
          </button>
        </form>
      )}

      {reschedulingBooking && (
        <form onSubmit={submitReschedule} className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Reschedule Booking · {reschedulingBooking.facilityName}
            </h3>
            <button type="button" onClick={() => setReschedulingBooking(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="date" min={nowIst.date} value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <input type="time" min={reschedDate === nowIst.date ? nowIst.time : undefined} value={reschedStart} onChange={(e) => setReschedStart(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <input type="time" min={reschedStart || undefined} value={reschedEnd} onChange={(e) => setReschedEnd(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Confirm Reschedule
          </button>
        </form>
      )}

      {loading ? (
        <LoadingState />
      ) : visibleVenues.length === 0 ? (
        <EmptyState
          title={`No ${isClassroomMode ? 'classrooms' : 'laboratories'} match your filters`}
          description="Adjust Block, Floor, Venue, or availability filters to view matching spaces."
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleVenues.map((v) => (
            <div key={v.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-24 bg-gradient-to-br from-[#0B1F3F] to-[#0E7490] p-4 flex items-end justify-between text-white">
                  <div className="min-w-0 pr-2">
                    <p className="text-xs text-teal-200 truncate">{v.block}</p>
                    <h3 className="text-base font-bold truncate" title={v.displayName}>{v.displayName}</h3>
                  </div>
                  {isClassroomMode ? (
                    <Building2 className="w-6 h-6 text-white/60 shrink-0" />
                  ) : (
                    <FlaskConical className="w-6 h-6 text-white/60 shrink-0" />
                  )}
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {v.category}{v.originalName !== v.displayName ? ` · ${v.originalName}` : ''}
                    </span>
                    <StatusIndicator status={v.slotAvailable ? 'Available' : 'Unavailable'} />
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">
                    Floor: {v.floor} · Capacity:{' '}
                    {v.capacity !== null ? (
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {v.isProvisionalCapacity ? `~${v.capacity} seats (Estimated / Provisional)` : `${v.capacity} seats`}
                      </span>
                    ) : (
                      'Unverified / Not specified'
                    )}
                  </p>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 px-2.5 py-2 space-y-1 text-[11px]">
                    <p className="font-semibold text-slate-700 dark:text-slate-300">Recorded Facilities (Provisional)</p>
                    <p className="text-slate-600 dark:text-slate-400">
                      Wi-Fi: <span className="font-medium text-emerald-700 dark:text-emerald-400">{v.facilities.wifi}</span> ·{' '}
                      Projector: <span className="font-medium text-emerald-700 dark:text-emerald-400">{v.facilities.projector}</span>
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      Interactive Smart Board: <span className="font-medium text-slate-700 dark:text-slate-300">{v.facilities.smartBoard}</span>
                    </p>
                  </div>
                  {v.description && <p className="text-slate-600 dark:text-slate-400">{v.description}</p>}
                  {v.conflictNote && <p className="text-rose-600 dark:text-rose-400 font-medium">{v.conflictNote}</p>}
                </div>
              </div>
              <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                {canManageRooms ? (
                  <button type="button" onClick={() => startEditVenue(v)} className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer">
                    <Edit3 className="w-3 h-3" /> Edit Details
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 tabular-nums">{searchDate} {searchStart}–{searchEnd}</span>
                )}
                {canBook && v.slotAvailable && (
                  <button type="button" onClick={() => setBookingVenue(v)} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer">
                    Book Slot
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bookings Table strictly scoped to active category (Classroom or Laboratory) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {isClassroomMode ? 'Classroom Reservations & History' : 'Laboratory Reservations & History'}
          </h2>
        </div>
        {displayedBookings.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={`No ${isClassroomMode ? 'classroom' : 'laboratory'} bookings yet`}
              description="Booked slots and approval history will appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{isClassroomMode ? 'Classroom' : 'Laboratory'}</th>
                  <th className="px-4 py-2.5">Date & Time</th>
                  <th className="px-4 py-2.5">Purpose</th>
                  <th className="px-4 py-2.5">Requested By</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {displayedBookings.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-medium">
                      <p>{b.facilityName}</p>
                      <p className="text-[11px] text-slate-500">{b.roomType ?? bookingMode}</p>
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      <p>{b.bookingDate}</p>
                      <p className="text-slate-500">{b.startTime}–{b.endTime} {b.shift ? `· ${b.shift}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">{b.purpose} ({b.department})</td>
                    <td className="px-4 py-3 text-xs">{b.requestedByName}</td>
                    <td className="px-4 py-3"><StatusIndicator status={b.status} /></td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {b.status === 'Pending' && canApprove && b.requestedBy !== user.id && (
                        <>
                          <button type="button" onClick={() => decideBooking(b.id, 'Approved')} className="px-2 py-1 text-xs rounded bg-emerald-600 text-white cursor-pointer">Approve</button>
                          <button type="button" onClick={() => decideBooking(b.id, 'Rejected')} className="px-2 py-1 text-xs rounded bg-rose-600 text-white cursor-pointer">Reject</button>
                        </>
                      )}
                      {b.status !== 'Cancelled' && (b.requestedBy === user.id || canApprove) && (
                        <>
                          <button type="button" onClick={() => startReschedule(b)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">Reschedule</button>
                          <button type="button" onClick={() => cancelBooking(b.id)} className="text-xs text-rose-600 hover:underline cursor-pointer">Cancel</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ==========================================
// 2. SEPARATE HALL BOOKING MODULE (9 REAL CAMPUS HALLS ONLY)
// ==========================================

export function HallBookingView({ user }: { user: AuthUser }) {
  const canEditHallMeta = ['Super Admin', 'Campus Administrator'].includes(user.baseRole);
  const canBook =
    ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole) ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    user.permissions.includes('booking.create');
  const canApprove = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);

  const [halls, setHalls] = useState<HallItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [filterBlock, setFilterBlock] = useState('All');
  const [filterFloor, setFilterFloor] = useState('All');
  const [filterHallId, setFilterHallId] = useState('All');
  const [filterMinCap, setFilterMinCap] = useState('');
  const [searchDate, setSearchDate] = useState(addDaysToDateStr(getNowKolkata().date, 1));
  const [searchStart, setSearchStart] = useState('10:00');
  const [searchEnd, setSearchEnd] = useState('13:00');

  const nowIst = useKolkataNow();
  const staffScope = useStaffDepartmentScope(user);
  const initialHallScope = resolveCategoryAndProgramme(user.department);
  const defaultHallCat =
    staffScope.isRestricted && staffScope.allowedCategories.length === 1
      ? staffScope.allowedCategories[0]
      : staffScope.isRestricted && staffScope.allowedCategories.length === 0 && staffScope.allowAdministration
        ? 'Administration'
        : initialHallScope.academicCategory;
  const defaultHallProg =
    defaultHallCat === 'Administration'
      ? 'Administration'
      : defaultHallCat && staffScope.isRestricted && (staffScope.allowedProgrammesByCategory[defaultHallCat] ?? []).length === 1
        ? staffScope.allowedProgrammesByCategory[defaultHallCat][0]
        : initialHallScope.programme;
  const [selectedHall, setSelectedHall] = useState<HallItem | null>(null);
  const [purpose, setPurpose] = useState('');
  const [deptCategory, setDeptCategory] = useState(defaultHallCat);
  const [dept, setDept] = useState(defaultHallProg);

  // Inline Edit Hall Metadata
  const [editingHall, setEditingHall] = useState<HallItem | null>(null);
  const [editHallBlock, setEditHallBlock] = useState('');
  const [editHallFloor, setEditHallFloor] = useState('');
  const [editHallCap, setEditHallCap] = useState('');
  const [editHallCapLabel, setEditHallCapLabel] = useState('');
  const [editHallDesc, setEditHallDesc] = useState('');

  // Inline Reschedule Hall Booking
  const [reschedulingBooking, setReschedulingBooking] = useState<BookingItem | null>(null);
  const [reschedDate, setReschedDate] = useState('');
  const [reschedStart, setReschedStart] = useState('');
  const [reschedEnd, setReschedEnd] = useState('');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ date: searchDate, startTime: searchStart, endTime: searchEnd });
      const [hRes, bRes] = await Promise.all([
        apiFetch<{ halls: HallItem[] }>(`/api/halls?${qs.toString()}`),
        apiFetch<{ bookings: BookingItem[] }>('/api/bookings?kind=Hall'),
      ]);
      setHalls(hRes.halls);
      setBookings(bRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load halls.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [searchDate, searchStart, searchEnd]);

  const availableHallBlocks = useMemo(
    () => sortBlocks(halls.map((h) => h.block || SEPARATE_VENUE_BLOCK)),
    [halls]
  );

  const blockFilteredHalls = useMemo(
    () => (filterBlock === 'All' ? halls : halls.filter((h) => (h.block || SEPARATE_VENUE_BLOCK) === filterBlock)),
    [halls, filterBlock]
  );

  const availableHallFloors = useMemo(
    () => sortFloors(blockFilteredHalls.map((h) => h.floor || 'Not specified')),
    [blockFilteredHalls]
  );

  const floorFilteredHalls = useMemo(
    () => (filterFloor === 'All' ? blockFilteredHalls : blockFilteredHalls.filter((h) => (h.floor || 'Not specified') === filterFloor)),
    [blockFilteredHalls, filterFloor]
  );

  useEffect(() => {
    if (filterFloor !== 'All' && !availableHallFloors.includes(filterFloor)) {
      setFilterFloor('All');
    }
  }, [availableHallFloors, filterFloor]);

  useEffect(() => {
    if (filterHallId !== 'All' && !floorFilteredHalls.some((h) => h.id === filterHallId)) {
      setFilterHallId('All');
    }
  }, [floorFilteredHalls, filterHallId]);

  const visibleHalls = useMemo(
    () =>
      floorFilteredHalls.filter((h) => {
        if (filterHallId !== 'All' && h.id !== filterHallId) return false;
        if (filterMinCap.trim()) {
          const minNeeded = Number(filterMinCap);
          const maxCap = h.capacityMax ?? h.capacity;
          if (maxCap === null || maxCap === undefined || maxCap < minNeeded) return false;
        }
        return true;
      }),
    [floorFilteredHalls, filterHallId, filterMinCap]
  );

  async function handleBookHall(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedHall) return;
    setError(null);
    setSuccess(null);
    const dateErr = validateStartEndSchedule({
      startDate: searchDate,
      startTime: searchStart,
      endDate: searchDate,
      endTime: searchEnd,
      label: 'Hall booking',
      requireFutureStart: true,
      requireTimes: true,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    try {
      const res = await apiFetch<{ status: string }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          facilityKind: 'Hall',
          facilityId: selectedHall.id,
          bookingDate: searchDate,
          startTime: searchStart,
          endTime: searchEnd,
          purpose,
          academicCategory: deptCategory,
          department: dept,
        }),
      });
      setSuccess(`Hall reservation for ${selectedHall.displayName || selectedHall.hallName} submitted (${res.status}).`);
      setSelectedHall(null);
      setPurpose('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hall booking conflict.');
    }
  }

  function startEditHall(h: HallItem) {
    setEditingHall(h);
    setEditHallBlock(h.block ?? '');
    setEditHallFloor(h.floor ?? 'Not specified');
    setEditHallCap(h.capacity !== null ? String(h.capacity) : '');
    setEditHallCapLabel(h.capacityLabel ?? '');
    setEditHallDesc(h.description ?? '');
  }

  async function submitEditHall(e: React.FormEvent) {
    e.preventDefault();
    if (!editingHall) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/halls/${editingHall.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          block: editHallBlock.trim() || null,
          floor: editHallFloor.trim() || 'Not specified',
          capacity: editHallCap.trim() ? Number(editHallCap) : null,
          capacityLabel: editHallCapLabel.trim() || null,
          description: editHallDesc.trim() || null,
        }),
      });
      setSuccess(`Updated metadata for ${editingHall.displayName || editingHall.hallName}.`);
      setEditingHall(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update hall.');
    }
  }

  async function decideBooking(id: string, decision: 'Approved' | 'Rejected') {
    try {
      await apiFetch(`/api/bookings/${id}/decide`, { method: 'PATCH', body: JSON.stringify({ decision }) });
      setSuccess(`Hall booking ${decision.toLowerCase()}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed.');
    }
  }

  function startReschedule(b: BookingItem) {
    setReschedulingBooking(b);
    setReschedDate(b.bookingDate);
    setReschedStart(b.startTime);
    setReschedEnd(b.endTime);
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!reschedulingBooking) return;
    setError(null);
    setSuccess(null);
    const isHistoricalUnchanged =
      reschedulingBooking.bookingDate < getNowKolkata().date && reschedulingBooking.bookingDate === reschedDate;
    const dateErr = validateStartEndSchedule({
      startDate: reschedDate,
      startTime: reschedStart,
      endDate: reschedDate,
      endTime: reschedEnd,
      label: 'Hall reschedule',
      requireFutureStart: !isHistoricalUnchanged,
      requireTimes: true,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    try {
      await apiFetch(`/api/bookings/${reschedulingBooking.id}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({ bookingDate: reschedDate, startTime: reschedStart, endTime: reschedEnd }),
      });
      setSuccess('Hall reservation rescheduled.');
      setReschedulingBooking(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reschedule failed.');
    }
  }

  async function cancelBooking(id: string) {
    try {
      await apiFetch(`/api/bookings/${id}/cancel`, { method: 'PATCH' });
      setSuccess('Hall reservation cancelled.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Hall Booking</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          9 confirmed campus halls & auditoriums · Main Auditorium & IT, Golden Jubilee, Garden, and Media Block halls
        </p>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Date, Time & Cascading Hall Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Block / Area</label>
          <select value={filterBlock} onChange={(e) => setFilterBlock(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Blocks & Separate Areas</option>
            {availableHallBlocks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Floor</label>
          <select value={filterFloor} onChange={(e) => setFilterFloor(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Floors</option>
            {availableHallFloors.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Hall Venue ({floorFilteredHalls.length})</label>
          <select value={filterHallId} onChange={(e) => setFilterHallId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="All">All Matching Halls</option>
            {floorFilteredHalls.map((h) => (
              <option key={h.id} value={h.id}>
                {h.displayName || h.hallName}{h.capacityLabel ? ` (Cap: ${h.capacityLabel})` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            <Calendar className="w-3.5 h-3.5" /> Event Date
          </label>
          <input type="date" min={getNowKolkata().date} value={searchDate} onChange={(e) => setSearchDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            <Clock className="w-3.5 h-3.5" /> Start & End Time <span className="font-normal text-slate-400">(IST: {getNowKolkata().time})</span>
          </label>
          <div className="flex gap-2">
            <input
              type="time"
              min={searchDate === getNowKolkata().date ? getNowKolkata().time : undefined}
              value={searchStart}
              onChange={(e) => setSearchStart(e.target.value)}
              className="w-1/2 px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="time"
              min={searchStart || undefined}
              value={searchEnd}
              onChange={(e) => setSearchEnd(e.target.value)}
              className="w-1/2 px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Minimum Seating Capacity</label>
          <input
            type="number"
            min={1}
            value={filterMinCap}
            onChange={(e) => setFilterMinCap(e.target.value)}
            placeholder="Any (e.g. 100, 250, 2000)"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
      </div>

      {editingHall && canEditHallMeta && (
        <form onSubmit={submitEditHall} className="bg-slate-50 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Edit Hall Details · {editingHall.displayName || editingHall.hallName}
            </h3>
            <button type="button" onClick={() => setEditingHall(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Block / Area</label>
              <input type="text" value={editHallBlock} onChange={(e) => setEditHallBlock(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Floor</label>
              <input type="text" value={editHallFloor} onChange={(e) => setEditHallFloor(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Capacity Label / Range</label>
              <input type="text" value={editHallCapLabel} onChange={(e) => setEditHallCapLabel(e.target.value)} placeholder="e.g. 200–300 or 250" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Exact Numeric (optional)</label>
              <input type="number" min={1} value={editHallCap} onChange={(e) => setEditHallCap(e.target.value)} placeholder="Blank for range" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Description</label>
              <input type="text" value={editHallDesc} onChange={(e) => setEditHallDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Save Hall Details
          </button>
        </form>
      )}

      {selectedHall && (
        <form onSubmit={handleBookHall} className="bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Reserve {selectedHall.displayName || selectedHall.hallName} · Capacity:{' '}
              {selectedHall.capacityLabel ?? (selectedHall.capacity !== null ? selectedHall.capacity : 'Not specified')} ·{' '}
              {searchDate} ({searchStart}–{searchEnd})
            </h3>
            <button type="button" onClick={() => setSelectedHall(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} required placeholder="Event / Seminar Purpose" className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <AcademicCategorySelect
              value={deptCategory}
              onChange={(nextCat) => {
                setDeptCategory(nextCat);
                setDept(nextCat === 'Administration' ? 'Administration' : '');
              }}
              includeAdministration
              required
            />
            <ProgrammeSelect
              category={deptCategory}
              value={dept}
              onChange={setDept}
              includeLegacyValue={dept}
              required
            />
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Submit Hall Booking
          </button>
        </form>
      )}

      {reschedulingBooking && (
        <form onSubmit={submitReschedule} className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Reschedule Hall Booking · {reschedulingBooking.facilityName}
            </h3>
            <button type="button" onClick={() => setReschedulingBooking(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="date" min={nowIst.date} value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <input type="time" min={reschedDate === nowIst.date ? nowIst.time : undefined} value={reschedStart} onChange={(e) => setReschedStart(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <input type="time" min={reschedStart || undefined} value={reschedEnd} onChange={(e) => setReschedEnd(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Confirm Reschedule
          </button>
        </form>
      )}

      {loading ? (
        <LoadingState />
      ) : visibleHalls.length === 0 ? (
        <EmptyState title="No halls match the selected filters" description="Adjust Block, Floor, Hall, or minimum capacity filters to view matching halls." />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleHalls.map((h) => {
            const capDisplay = h.capacityLabel ?? (h.capacity !== null ? String(h.capacity) : 'Unverified / Not specified');
            return (
            <div key={h.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-28 bg-gradient-to-br from-[#071429] via-[#0B1F3F] to-[#0D6E7A] p-4 flex items-end justify-between text-white">
                  <div className="min-w-0 pr-2">
                    <p className="text-xs text-teal-200 truncate">{h.location || h.block || 'Separate Area'}</p>
                    <h3 className="text-lg font-bold truncate" title={h.displayName || h.hallName}>{h.displayName || h.hallName}</h3>
                  </div>
                  <Landmark className="w-7 h-7 text-white/60 shrink-0" />
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">
                      {h.hallType}{h.originalName && h.originalName !== (h.displayName || h.hallName) ? ` · ${h.originalName}` : ''}
                    </span>
                    <StatusIndicator status={h.slotAvailable ? 'Available' : 'Unavailable'} />
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">
                    Block: {h.block ?? 'Separate Area / Not part of a listed block'} · Floor: {h.floor ?? 'Not specified'}
                  </p>
                  <p className="text-slate-700 dark:text-slate-300 font-medium">
                    Seating Capacity: <span className="text-teal-700 dark:text-teal-400 font-semibold">{capDisplay}</span>
                  </p>
                  {h.description && <p className="text-slate-500">{h.description}</p>}
                  {h.conflictNote && <p className="text-rose-600 dark:text-rose-400 font-medium">{h.conflictNote}</p>}
                </div>
              </div>
              <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                {canEditHallMeta ? (
                  <button type="button" onClick={() => startEditHall(h)} className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer">
                    <Edit3 className="w-3 h-3" /> Edit Details
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 tabular-nums">{searchDate}</span>
                )}
                {canBook && h.slotAvailable && (
                  <button type="button" onClick={() => setSelectedHall(h)} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer">
                    Book Hall
                  </button>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Hall Booking Requests & History</h2>
        </div>
        {bookings.length === 0 ? (
          <div className="p-6"><EmptyState title="No hall bookings recorded" description="Hall reservations, approvals, and rescheduling logs appear here." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Hall</th>
                  <th className="px-4 py-2.5">Date & Time</th>
                  <th className="px-4 py-2.5">Purpose</th>
                  <th className="px-4 py-2.5">Requested By</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-medium">{b.facilityName}</td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      <p>{b.bookingDate}</p>
                      <p className="text-slate-500">{b.startTime}–{b.endTime}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p>{b.purpose} ({b.department})</p>
                      {b.history[0] && <p className="text-[11px] text-slate-400">Latest: {b.history[0].action} · {formatDateTime(b.history[0].createdAt)}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs">{b.requestedByName}</td>
                    <td className="px-4 py-3"><StatusIndicator status={b.status} /></td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {b.status === 'Pending' && canApprove && b.requestedBy !== user.id && (
                        <>
                          <button type="button" onClick={() => decideBooking(b.id, 'Approved')} className="px-2 py-1 text-xs rounded bg-emerald-600 text-white cursor-pointer">Approve</button>
                          <button type="button" onClick={() => decideBooking(b.id, 'Rejected')} className="px-2 py-1 text-xs rounded bg-rose-600 text-white cursor-pointer">Reject</button>
                        </>
                      )}
                      {b.status !== 'Cancelled' && (b.requestedBy === user.id || canApprove) && (
                        <>
                          <button type="button" onClick={() => startReschedule(b)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">Reschedule</button>
                          <button type="button" onClick={() => cancelBooking(b.id)} className="text-xs text-rose-600 hover:underline cursor-pointer">Cancel</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
