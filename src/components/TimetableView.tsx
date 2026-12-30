import React, { useEffect, useMemo, useState } from 'react';
import { Plus, History, Edit3, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import {
  ACADEMIC_YEARS,
  SEMESTERS,
  type AuthUser,
  type ProgrammeSubject,
} from '../shared/types';
import {
  getSectionsForProgramme,
  normalizeSectionCode,
  resolveCategoryAndProgramme,
} from '../shared/academicConfig';
import {
  DAY_ORDERS,
  getSemestersForYear,
  getShiftForCategory,
  getYearsForCategory,
  type ShiftDefinition,
} from '../shared/timetableRules';
import {
  AcademicCategorySelect,
  ProgrammeSelect,
  SectionSelect,
  SubjectSelect,
  useAcademicConfigs,
  useStaffDepartmentScope,
} from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { getNowKolkata, validateStartEndSchedule } from '../shared/dateTimeValidation';

interface TimetableRecord {
  id: string;
  academicCategory?: string;
  programme?: string;
  department: string;
  academicYear: string;
  semester?: string | null;
  classSection: string;
  shift?: string;
  activityType: string;
  title: string;
  description: string | null;
  category: string;
  subjectId?: string | null;
  facultyId: string | null;
  facultyName: string;
  substitutionFacultyId: string | null;
  substitutionFacultyName: string | null;
  substitutionNote: string | null;
  eventDate: string;
  dayOrder: string;
  startTime: string;
  endTime: string;
  venue: string;
  labDetails: string | null;
  isDemo?: boolean;
  curriculumSource?: string;
  status: string;
}

interface TimetableHistoryItem {
  id: number;
  timetableId: string;
  action: string;
  snapshot: string;
  editorName: string;
  changedAt: string;
}

interface AdminTimetableOverview {
  filtersApplied: {
    academicCategory: string;
    programme: string;
    academicYear: string;
    semester: string;
  };
  totals: {
    totalPeriods: number;
    regularClasses: number;
    laboratories: number;
    examinations: number;
    events: number;
    distinctFaculties: number;
    distinctVenues: number;
    conflictsCount: number;
  };
  batchSummary: Array<{
    academicCategory: string;
    programme: string;
    academicYear: string;
    semesterLabel: string;
    totalPeriods: number;
    regularPeriods: number;
    labPeriods: number;
    examAndEventPeriods: number;
  }>;
  facultyUtilisation: Array<{
    facultyName: string;
    department: string;
    periodsCount: number;
    labCount: number;
    substitutionCount: number;
  }>;
  venueUtilisation: Array<{
    venue: string;
    blockOrType: string;
    periodsCount: number;
    regularCount: number;
    labCount: number;
    eventExamCount: number;
  }>;
  conflicts: Array<{
    date: string;
    reason: string;
    recordA: string;
    recordB: string;
  }>;
  history: TimetableHistoryItem[];
}

interface ResourceRoom {
  id: string;
  name: string;
  displayName: string;
  roomType: string;
  block: string;
  floor: string | null;
  capacity: number | null;
  isAvailable: boolean;
}

interface ResourceFaculty {
  id: string;
  loginId: string;
  fullName: string;
  displayName?: string;
  baseRole: string;
  staffClassification?: string | null;
  officialDesignation?: string | null;
  department: string | null;
  programme: string | null;
  academicCategory: string | null;
  isDemo?: boolean;
  matchesProgramme?: boolean;
}

export function TimetableView({ user }: { user: AuthUser }) {
  const isReadOnlyAdmin = user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator';
  const canManage =
    !isReadOnlyAdmin &&
    (user.baseRole === 'HOD' ||
      user.baseRole === 'Lab Incharge' ||
      (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member'));

  const [records, setRecords] = useState<TimetableRecord[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [history, setHistory] = useState<TimetableHistoryItem[]>([]);
  const [classrooms, setClassrooms] = useState<ResourceRoom[]>([]);
  const [laboratories, setLaboratories] = useState<ResourceRoom[]>([]);
  const [halls, setHalls] = useState<ResourceRoom[]>([]);
  const [facultyList, setFacultyList] = useState<ResourceFaculty[]>([]);
  const [shiftTemplates, setShiftTemplates] = useState<Record<string, ShiftDefinition>>({});
  const [subjects, setSubjects] = useState<ProgrammeSubject[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  const [adminOverview, setAdminOverview] = useState<AdminTimetableOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { configs } = useAcademicConfigs();
  const staffScope = useStaffDepartmentScope(user);
  const nowIst = useKolkataNow();

  const defaultTtCat =
    staffScope.isRestricted && staffScope.allowedCategories.length === 1
      ? staffScope.allowedCategories[0]
      : '';
  const defaultTtProg =
    defaultTtCat && staffScope.isRestricted && (staffScope.allowedProgrammesByCategory[defaultTtCat] ?? []).length === 1
      ? staffScope.allowedProgrammesByCategory[defaultTtCat][0]
      : '';

  // Admin Institutional Overview Filters
  const [ovCategory, setOvCategory] = useState<string>('ALL');
  const [ovProgramme, setOvProgramme] = useState<string>('ALL');
  const [ovSection, setOvSection] = useState<string>('ALL');
  const [ovSubject, setOvSubject] = useState<string>('ALL');
  const [ovYear, setOvYear] = useState<string>('ALL');
  const [ovSemester, setOvSemester] = useState<string>('ALL');

  // Non-Admin Cascading Filter Bar (Library-style)
  const [fCategory, setFCategory] = useState(defaultTtCat || 'ALL');
  const [fProgramme, setFProgramme] = useState(defaultTtProg || 'ALL');
  const [fYear, setFYear] = useState('ALL');
  const [fSemester, setFSemester] = useState('ALL');
  const [fSection, setFSection] = useState('ALL');
  const [fShift, setFShift] = useState('ALL');
  const [fDayOrder, setFDayOrder] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState('All');
  const [showHistory, setShowHistory] = useState(false);

  // Add / Edit Form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [academicCategory, setAcademicCategory] = useState(defaultTtCat);
  const [department, setDepartment] = useState(defaultTtProg);
  const [academicYear, setAcademicYear] = useState('');
  const [semester, setSemester] = useState('');
  const [classSection, setClassSection] = useState('');
  const [activityType, setActivityType] = useState<'Class' | 'Event'>('Class');
  const [category, setCategory] = useState('Regular Class');
  const [subjectId, setSubjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const todayIst = nowIst.date;
  const [eventDate, setEventDate] = useState(todayIst);
  const [dayOrder, setDayOrder] = useState<string>('Day 1');
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('13:50');
  const [venue, setVenue] = useState('');
  const [labDetails, setLabDetails] = useState('');
  const [subFacultyId, setSubFacultyId] = useState('');
  const [subNote, setSubNote] = useState('');

  // Load academic shift structure once
  useEffect(() => {
    apiFetch<{ shiftTemplates: Record<string, ShiftDefinition> }>('/api/academic-structure')
      .then((res) => setShiftTemplates(res.shiftTemplates ?? {}))
      .catch(() => {});
  }, []);

  // Load rooms/labs/halls + authorised faculty scoped to selected department/programme
  useEffect(() => {
    if (isReadOnlyAdmin) return;
    const params = new URLSearchParams();
    if (academicCategory && academicCategory !== 'Administration') params.set('academicCategory', academicCategory);
    if (department && department !== 'Administration') params.set('programme', department);
    apiFetch<{
      classrooms: ResourceRoom[];
      laboratories: ResourceRoom[];
      halls: ResourceRoom[];
      faculty: ResourceFaculty[];
    }>(`/api/timetable/resources?${params.toString()}`)
      .then((res) => {
        setClassrooms(res.classrooms ?? []);
        setLaboratories(res.laboratories ?? []);
        setHalls(res.halls ?? []);
        setFacultyList(res.faculty ?? []);
        if (!editingId && res.faculty.length > 0 && !res.faculty.some((f) => f.id === facultyId)) {
          setFacultyId(res.faculty[0].id);
        }
      })
      .catch(() => {});
  }, [isReadOnlyAdmin, academicCategory, department]);

  // Load semester-wise subjects when form cohort changes
  useEffect(() => {
    if (isReadOnlyAdmin || activityType !== 'Class' || !academicCategory || !department || !semester) {
      setSubjects([]);
      return;
    }
    setLoadingSubjects(true);
    const params = new URLSearchParams({
      academicCategory,
      programme: department,
      semester,
    });
    if (academicYear) params.set('academicYear', academicYear);
    apiFetch<{ subjects: ProgrammeSubject[] }>(`/api/subjects?${params.toString()}`)
      .then((res) => setSubjects(res.subjects ?? []))
      .catch(() => setSubjects([]))
      .finally(() => setLoadingSubjects(false));
  }, [isReadOnlyAdmin, activityType, academicCategory, department, academicYear, semester]);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      if (isReadOnlyAdmin) {
        const [resolvedCat, resolvedProg] = ovProgramme.includes('::')
          ? ovProgramme.split('::')
          : [ovCategory, ovProgramme];
        const params = new URLSearchParams({
          academicCategory: resolvedCat,
          programme: resolvedProg,
          classSection: ovSection,
          subject: ovSubject,
          academicYear: ovYear,
          semester: ovSemester,
        });
        const ov = await apiFetch<AdminTimetableOverview>(`/api/timetable/admin-overview?${params.toString()}`);
        setAdminOverview(ov);
        setHistory(ov.history);
      } else {
        const params = new URLSearchParams({ limit: '250' });
        if (fCategory !== 'ALL') params.set('academicCategory', fCategory);
        if (fProgramme !== 'ALL') params.set('programme', fProgramme);
        if (fYear !== 'ALL') params.set('academicYear', fYear);
        if (fSemester !== 'ALL') params.set('semester', fSemester);
        if (fSection !== 'ALL') params.set('classSection', fSection);
        if (fShift !== 'ALL') params.set('shift', fShift);
        if (fDayOrder !== 'ALL') params.set('dayOrder', fDayOrder);
        if (filterCategory !== 'All') params.set('category', filterCategory);

        const tt = await apiFetch<{ totalCount?: number; records: TimetableRecord[]; history: TimetableHistoryItem[] }>(
          `/api/timetable?${params.toString()}`
        );
        setRecords(tt.records);
        setTotalCount(tt.totalCount ?? tt.records.length);
        setHistory(tt.history);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load timetable.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [
    isReadOnlyAdmin,
    ovCategory,
    ovProgramme,
    ovSection,
    ovSubject,
    ovYear,
    ovSemester,
    fCategory,
    fProgramme,
    fYear,
    fSemester,
    fSection,
    fShift,
    fDayOrder,
    filterCategory,
  ]);

  const activeShift: ShiftDefinition | null = useMemo(() => {
    if (!academicCategory || academicCategory === 'Administration') return null;
    return shiftTemplates[academicCategory] ?? getShiftForCategory(academicCategory);
  }, [academicCategory, shiftTemplates]);

  const formAvailableYears = useMemo(() => {
    if (!academicCategory || academicCategory === 'Administration') return [...ACADEMIC_YEARS];
    return getYearsForCategory(academicCategory);
  }, [academicCategory]);

  const formAvailableSemesters = useMemo(() => {
    if (!academicCategory || academicCategory === 'Administration') return [...SEMESTERS];
    return getSemestersForYear(academicCategory, academicYear || null);
  }, [academicCategory, academicYear]);

  const filterAvailableYears = useMemo(() => {
    if (fCategory === 'ALL') return [...ACADEMIC_YEARS];
    return getYearsForCategory(fCategory);
  }, [fCategory]);

  const filterAvailableSemesters = useMemo(() => {
    if (fCategory === 'ALL') return [...SEMESTERS];
    return getSemestersForYear(fCategory, fYear === 'ALL' ? null : fYear);
  }, [fCategory, fYear]);

  const ovAvailableYears = useMemo(() => {
    if (ovCategory === 'ALL') return [...ACADEMIC_YEARS];
    return getYearsForCategory(ovCategory);
  }, [ovCategory]);

  const ovAvailableSemesters = useMemo(() => {
    if (ovCategory === 'ALL') return [...SEMESTERS];
    return getSemestersForYear(ovCategory, ovYear === 'ALL' ? null : ovYear);
  }, [ovCategory, ovYear]);

  const isLabCategory = category === 'Laboratory';
  const venueOptions = useMemo(() => {
    if (activityType === 'Event') return halls.length > 0 ? [...halls, ...classrooms] : classrooms;
    if (isLabCategory) return laboratories;
    return classrooms;
  }, [activityType, isLabCategory, classrooms, laboratories, halls]);

  const groupedVenues = useMemo(() => {
    const map = new Map<string, ResourceRoom[]>();
    for (const v of venueOptions) {
      const list = map.get(v.block) ?? [];
      list.push(v);
      map.set(v.block, list);
    }
    return Array.from(map.entries());
  }, [venueOptions]);

  function applyDefaultSlotForCategory(cat: string, nextClassCat: string) {
    const shift = shiftTemplates[cat] ?? getShiftForCategory(cat);
    if (nextClassCat === 'Laboratory' && shift.labDoubleSlots[0]) {
      setStartTime(shift.labDoubleSlots[0].startTime);
      setEndTime(shift.labDoubleSlots[0].endTime);
    } else if (shift.periods[0]) {
      setStartTime(shift.periods[0].startTime);
      setEndTime(shift.periods[0].endTime);
    }
  }

  function startEdit(r: TimetableRecord) {
    const resolved = resolveCategoryAndProgramme(r.programme || r.department, r.academicCategory);
    setEditingId(r.id);
    setAcademicCategory(resolved.academicCategory);
    setDepartment(resolved.programme || r.department);
    setAcademicYear(r.academicYear);
    setSemester(r.semester ?? '');
    setClassSection(normalizeSectionCode(r.classSection));
    setActivityType(r.activityType as 'Class' | 'Event');
    setCategory(r.category);
    setSubjectId(r.subjectId ?? '');
    setTitle(r.title);
    setDescription(r.description ?? '');
    setFacultyId(r.facultyId ?? '');
    setEventDate(r.eventDate);
    setDayOrder(r.dayOrder);
    setStartTime(r.startTime);
    setEndTime(r.endTime);
    setVenue(r.venue);
    setLabDetails(r.labDetails ?? '');
    setSubFacultyId(r.substitutionFacultyId ?? '');
    setSubNote(r.substitutionNote ?? '');
    setShowForm(true);
  }

  function resetForm() {
    setEditingId(null);
    setAcademicCategory('');
    setDepartment('');
    setAcademicYear('');
    setSemester('');
    setClassSection('');
    setActivityType('Class');
    setCategory('Regular Class');
    setSubjectId('');
    setTitle('');
    setDescription('');
    setVenue('');
    setLabDetails('');
    setSubFacultyId('');
    setSubNote('');
    setShowForm(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const existingRecord = editingId ? records.find((rec) => rec.id === editingId) : null;
    const isHistoricalUnchanged = Boolean(
      existingRecord && existingRecord.eventDate < getNowKolkata().date && existingRecord.eventDate === eventDate
    );
    const scheduleError = validateStartEndSchedule({
      startDate: eventDate,
      startTime,
      endDate: eventDate,
      endTime,
      label: 'Timetable entry',
      requireFutureStart: !isHistoricalUnchanged,
      requireTimes: true,
    });
    if (scheduleError) {
      setError(scheduleError);
      return;
    }

    const chosenFaculty = facultyList.find((f) => f.id === facultyId);
    const chosenSub = facultyList.find((f) => f.id === subFacultyId);

    try {
      if (editingId) {
        await apiFetch(`/api/timetable/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            title,
            description,
            category,
            semester: semester || null,
            subjectId: subjectId || null,
            eventDate,
            dayOrder,
            startTime,
            endTime,
            venue,
            labDetails,
            substitutionFacultyId: subFacultyId || null,
            substitutionFacultyName: chosenSub ? (chosenSub.displayName || chosenSub.fullName) : null,
            substitutionNote: subNote || null,
          }),
        });
        setSuccess('Timetable record updated and conflict/shift checks passed.');
      } else {
        await apiFetch('/api/timetable', {
          method: 'POST',
          body: JSON.stringify({
            academicCategory,
            programme: department,
            department,
            academicYear,
            semester: semester || null,
            classSection,
            activityType,
            title,
            description,
            category,
            subjectId: subjectId || null,
            facultyId: facultyId || null,
            facultyName: chosenFaculty ? (chosenFaculty.displayName || chosenFaculty.fullName) : (user.displayName || user.fullName),
            eventDate,
            dayOrder,
            startTime,
            endTime,
            venue,
            labDetails: labDetails || null,
          }),
        });
        setSuccess('Timetable record added and validated against shift & clash rules.');
      }
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save timetable record.');
    }
  }

  const sectionHintList = useMemo(() => {
    if (fCategory === 'ALL' || fProgramme === 'ALL') return [];
    return getSectionsForProgramme(fCategory, fProgramme, configs);
  }, [fCategory, fProgramme, configs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {isReadOnlyAdmin ? 'Institutional Timetable Overview' : 'Unified Timetable'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isReadOnlyAdmin
              ? 'Batch-level academic schedule summaries, faculty & room utilisation, and conflict oversight across all 63 programmes'
              : 'Department & category-wise schedules · UG Aided (Shift 1: 08:00–12:50), UG SF (Shift 2: 13:00–17:30), PG / Research (Flexible)'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>{showHistory ? 'Hide History' : 'View History'}</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                if (showForm) resetForm();
                else setShowForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Close Form' : 'Add Timetable Record'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Shift Rules Reference Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-[#0B1F3F] dark:text-teal-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">UG Aided · Shift 1 (Morning)</p>
            <p className="text-slate-500">08:00–12:50 · 50-min periods · Break 10:30–11:00 (30 min)</p>
          </div>
        </div>
        <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">UG Self-Finance · Shift 2 (Afternoon)</p>
            <p className="text-slate-500">13:00–17:30 · 50-min periods · Break 15:30–15:50 (20 min)</p>
          </div>
        </div>
        <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">PG / M.Phil. / Ph.D. · Flexible</p>
            <p className="text-slate-500">Flexible slots · 50-min periods · Break 11:10–11:30 (20 min)</p>
          </div>
        </div>
      </div>

      {isReadOnlyAdmin && (
        <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-300">
          <strong className="text-slate-800 dark:text-white">Read-Only Institutional Oversight:</strong>{' '}
          {user.baseRole} accounts view institution-wide batch summaries, faculty allocation, classroom/lab utilisation, and scheduling conflicts across all configured and demonstration timetable records.
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {isReadOnlyAdmin ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Category</label>
              <AcademicCategorySelect
                mode="filter"
                value={ovCategory}
                onChange={(nextCat) => {
                  setOvCategory(nextCat);
                  setOvProgramme('ALL');
                  setOvYear('ALL');
                  setOvSemester('ALL');
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
              <ProgrammeSelect
                mode="filter"
                category={ovCategory}
                value={ovProgramme}
                onChange={(nextProg) => {
                  setOvProgramme(nextProg);
                  setOvSection('ALL');
                  setOvSubject('ALL');
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
              <select
                value={ovYear}
                onChange={(e) => {
                  setOvYear(e.target.value);
                  setOvSemester('ALL');
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Years</option>
                {ovAvailableYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
              <select
                value={ovSemester}
                onChange={(e) => setOvSemester(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Semesters</option>
                {ovAvailableSemesters.map((s) => (
                  <option key={s} value={s}>Semester {s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
              <SectionSelect
                mode="filter"
                category={ovCategory}
                programme={ovProgramme}
                value={ovSection}
                onChange={setOvSection}
                configs={configs}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
              <SubjectSelect
                mode="filter"
                category={ovCategory}
                programme={ovProgramme}
                value={ovSubject}
                onChange={setOvSubject}
                configs={configs}
              />
            </div>
          </div>

          {loading ? (
            <LoadingState />
          ) : adminOverview ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Scheduled Periods</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">{adminOverview.totals.totalPeriods.toLocaleString()}</p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Exams: {adminOverview.totals.examinations} · Events: {adminOverview.totals.events}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Regular / Laboratory Split</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {adminOverview.totals.regularClasses.toLocaleString()} / {adminOverview.totals.laboratories.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Theory classes vs Lab periods</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Active Faculty & Venues</p>
                  <p className="text-2xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {adminOverview.totals.distinctFaculties} / {adminOverview.totals.distinctVenues}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Assigned faculty & rooms/labs</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Scheduling Conflicts</p>
                  <p className={`text-2xl font-bold tabular-nums mt-1 ${adminOverview.totals.conflictsCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {adminOverview.totals.conflictsCount}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Venue, faculty & batch overlap check</p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  {adminOverview.conflicts.length > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  )}
                  <span>Schedule Conflict Oversight</span>
                </h2>
                {adminOverview.conflicts.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    No venue, faculty, or batch timing overlaps detected for the selected institutional filters.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {adminOverview.conflicts.map((c, idx) => (
                      <div key={idx} className="py-2 flex flex-wrap justify-between gap-2">
                        <span className="font-medium text-amber-800 dark:text-amber-300">{c.reason}</span>
                        <span className="text-slate-500 tabular-nums">{c.date} · {c.recordA} vs {c.recordB}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Programme & Batch Timetable Summary</h2>
                </div>
                {adminOverview.batchSummary.length === 0 ? (
                  <div className="p-5 text-xs text-slate-500">No scheduled batches match the selected filters.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5">Category</th>
                          <th className="px-4 py-2.5">Programme</th>
                          <th className="px-4 py-2.5">Academic Year</th>
                          <th className="px-4 py-2.5">Semester</th>
                          <th className="px-4 py-2.5 text-right">Total Periods</th>
                          <th className="px-4 py-2.5 text-right">Regular</th>
                          <th className="px-4 py-2.5 text-right">Lab</th>
                          <th className="px-4 py-2.5 text-right">Exams / Events</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {adminOverview.batchSummary.map((b, i) => (
                          <tr key={`${b.programme}-${b.academicYear}-${i}`}>
                            <td className="px-4 py-2.5 text-xs text-slate-500">{b.academicCategory}</td>
                            <td className="px-4 py-2.5 font-medium">{b.programme}</td>
                            <td className="px-4 py-2.5 text-xs">{b.academicYear}</td>
                            <td className="px-4 py-2.5 text-xs">{b.semesterLabel}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{b.totalPeriods}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{b.regularPeriods}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{b.labPeriods}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{b.examAndEventPeriods}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Faculty Allocation Summary</h2>
                  </div>
                  {adminOverview.facultyUtilisation.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No faculty periods scheduled for this filter.</div>
                  ) : (
                    <div className="overflow-x-auto max-h-96">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5">Faculty Member</th>
                            <th className="px-4 py-2.5">Dept</th>
                            <th className="px-4 py-2.5 text-right">Periods</th>
                            <th className="px-4 py-2.5 text-right">Labs</th>
                            <th className="px-4 py-2.5 text-right">Subs</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {adminOverview.facultyUtilisation.map((f, idx) => (
                            <tr key={idx}>
                              <td className="px-4 py-2.5 font-medium text-xs">{f.facultyName}</td>
                              <td className="px-4 py-2.5 text-xs text-slate-500">{f.department}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{f.periodsCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{f.labCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{f.substitutionCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Classroom & Laboratory Utilisation</h2>
                  </div>
                  {adminOverview.venueUtilisation.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No venue periods scheduled for this filter.</div>
                  ) : (
                    <div className="overflow-x-auto max-h-96">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5">Venue / Lab</th>
                            <th className="px-4 py-2.5">Block / Type</th>
                            <th className="px-4 py-2.5 text-right">Total</th>
                            <th className="px-4 py-2.5 text-right">Reg / Lab</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {adminOverview.venueUtilisation.map((v, idx) => (
                            <tr key={idx}>
                              <td className="px-4 py-2.5 font-medium text-xs">{v.venue}</td>
                              <td className="px-4 py-2.5 text-xs text-slate-500">{v.blockOrType}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{v.periodsCount}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                                {v.regularCount} / {v.labCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <>
          {showForm && canManage && (
            <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {editingId ? 'Edit Timetable Record / Substitution' : 'Add Timetable Record'}
                </h2>
                {activeShift && (
                  <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                    {activeShift.shiftCode} · {activeShift.windowStart}–{activeShift.windowEnd} · Break {activeShift.breakSlot.startTime}–{activeShift.breakSlot.endTime}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Activity Type</label>
                  <select
                    value={activityType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'Class' | 'Event';
                      setActivityType(nextType);
                      if (nextType === 'Class' && academicCategory === 'Administration') {
                        setAcademicCategory('');
                        setDepartment('');
                        setAcademicYear('');
                        setSemester('');
                        setClassSection('');
                      }
                      setSubjectId('');
                      setTitle('');
                      setVenue('');
                    }}
                    disabled={Boolean(editingId)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="Class">Class</option>
                    <option value="Event">Event</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Category</label>
                  <AcademicCategorySelect
                    value={academicCategory}
                    onChange={(nextCat) => {
                      setAcademicCategory(nextCat);
                      const nextYears = nextCat && nextCat !== 'Administration' ? getYearsForCategory(nextCat) : [];
                      const defaultYear = nextYears[0] ?? '';
                      const nextSems = nextCat && defaultYear ? getSemestersForYear(nextCat, defaultYear) : [];
                      setDepartment(nextCat === 'Administration' ? 'Administration' : '');
                      setAcademicYear(defaultYear);
                      setSemester(nextSems[0] ?? '');
                      setClassSection('');
                      setSubjectId('');
                      setTitle('');
                      setVenue('');
                      if (nextCat && nextCat !== 'Administration') {
                        applyDefaultSlotForCategory(nextCat, category);
                      }
                    }}
                    includeAdministration={activityType === 'Event'}
                    disabled={Boolean(editingId)}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Department / Programme</label>
                  <ProgrammeSelect
                    category={academicCategory}
                    value={department}
                    onChange={(nextProg) => {
                      setDepartment(nextProg);
                      setClassSection('');
                      setSubjectId('');
                      if (activityType === 'Class') setTitle('');
                    }}
                    includeLegacyValue={department}
                    disabled={Boolean(editingId)}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
                  <select
                    value={academicYear}
                    onChange={(e) => {
                      const nextYear = e.target.value;
                      setAcademicYear(nextYear);
                      const nextSems = academicCategory ? getSemestersForYear(academicCategory, nextYear) : [];
                      setSemester(nextSems[0] ?? '');
                      setSubjectId('');
                      if (activityType === 'Class') setTitle('');
                    }}
                    disabled={Boolean(editingId) || !academicCategory}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="">Select year</option>
                    {formAvailableYears.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => {
                      setSemester(e.target.value);
                      setSubjectId('');
                      if (activityType === 'Class') setTitle('');
                    }}
                    disabled={Boolean(editingId) || !academicYear}
                    required={activityType === 'Class'}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="">Select semester</option>
                    {formAvailableSemesters.map((s) => <option key={s} value={s}>Semester {s}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
                  <SectionSelect
                    category={academicCategory}
                    programme={department}
                    value={classSection}
                    onChange={setClassSection}
                    configs={configs}
                    disabled={Boolean(editingId) || !department}
                    required={activityType === 'Class' && academicCategory !== 'Administration'}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category / Exam Type</label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCatType = e.target.value;
                      setCategory(nextCatType);
                      setVenue('');
                      if (academicCategory && academicCategory !== 'Administration') {
                        applyDefaultSlotForCategory(academicCategory, nextCatType);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="Regular Class">Regular Class (50 min)</option>
                    <option value="Laboratory">Laboratory (Lab block)</option>
                    <option value="Department Event">Department Event</option>
                    <option value="College Event">College Event</option>
                    <option value="CAT Examination">CAT Examination</option>
                    <option value="Semester Examination">Semester Examination</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {activityType === 'Event' ? 'Event Name' : `Subject ${loadingSubjects ? '(loading...)' : ''}`}
                  </label>
                  {activityType === 'Class' ? (
                    <select
                      value={subjectId || title}
                      onChange={(e) => {
                        const val = e.target.value;
                        const found = subjects.find((s) => s.id === val || s.subjectName === val);
                        if (found) {
                          setSubjectId(found.id);
                          setTitle(found.subjectName);
                          if (found.paperClassification === 'Practical' && category === 'Regular Class') {
                            setCategory('Laboratory');
                            setVenue('');
                            if (academicCategory) applyDefaultSlotForCategory(academicCategory, 'Laboratory');
                          }
                        } else {
                          setSubjectId('');
                          setTitle(val);
                        }
                      }}
                      disabled={!department || !semester || subjects.length === 0}
                      required
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                    >
                      <option value="">
                        {!department || !semester ? 'Select department & semester' : subjects.length === 0 ? 'No subjects configured' : 'Select subject'}
                      </option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.subjectName} · {s.subjectType} ({s.paperClassification}, {s.credits} cr) {s.isDemoCurriculum ? '[Demo]' : '[Configured]'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                      placeholder="Enter event title"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Authorised Faculty</label>
                  <select
                    value={facultyId}
                    onChange={(e) => setFacultyId(e.target.value)}
                    disabled={Boolean(editingId)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="">Select faculty</option>
                    {facultyList.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayName || f.fullName} {f.programme ? `· ${f.programme}` : ''} ({f.baseRole})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {isLabCategory ? 'Configured Laboratory' : activityType === 'Event' ? 'Venue / Hall' : 'Configured Classroom'}
                  </label>
                  <select
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select {isLabCategory ? 'laboratory' : 'venue'}</option>
                    {groupedVenues.map(([block, rooms]) => (
                      <optgroup key={block} label={block}>
                        {rooms.map((rm) => (
                          <option key={rm.id} value={rm.name}>
                            {rm.displayName} {rm.capacity ? `(Cap: ${rm.capacity})` : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date</label>
                  <input type="date" min={!editingId ? todayIst : undefined} value={eventDate} onChange={(e) => setEventDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Day Order</label>
                  <select value={dayOrder} onChange={(e) => setDayOrder(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {DAY_ORDERS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Start Time <span className="font-normal text-slate-400">(IST: {nowIst.time})</span>
                  </label>
                  <input
                    type="time"
                    min={!editingId && eventDate === nowIst.date ? nowIst.time : undefined}
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Time</label>
                  <input
                    type="time"
                    min={startTime || undefined}
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {activeShift && activityType === 'Class' && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-500">Quick Shift Slots ({activeShift.shiftCode}):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeShift.periods.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setStartTime(p.startTime);
                          setEndTime(p.endTime);
                        }}
                        className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer font-mono"
                      >
                        {p.label}: {p.startTime}–{p.endTime}
                      </button>
                    ))}
                    {isLabCategory && activeShift.labDoubleSlots.map((lb) => (
                      <button
                        key={lb.label}
                        type="button"
                        onClick={() => {
                          setStartTime(lb.startTime);
                          setEndTime(lb.endTime);
                        }}
                        className="px-2.5 py-1 text-[11px] rounded border border-teal-400/70 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer font-mono"
                      >
                        {lb.label}: {lb.startTime}–{lb.endTime}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description (Optional)</label>
                  <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Laboratory Details (Optional)</label>
                  <input type="text" value={labDetails} onChange={(e) => setLabDetails(e.target.value)} placeholder="e.g. Shift 2 · Practical Batch 1" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>

              {editingId && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Substitute Faculty (Optional)</label>
                    <select value={subFacultyId} onChange={(e) => setSubFacultyId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="">No substitution</option>
                      {facultyList.map((f) => <option key={f.id} value={f.id}>{f.displayName || f.fullName}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Substitution / Last-Minute Change Note</label>
                    <input type="text" value={subNote} onChange={(e) => setSubNote(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button type="button" onClick={resetForm} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
                  {editingId ? 'Save Changes' : 'Add Record'}
                </button>
              </div>
            </form>
          )}

          {/* Cascading Library-style Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5">
              <AcademicCategorySelect
                mode="filter"
                value={fCategory}
                onChange={(v) => {
                  setFCategory(v);
                  setFProgramme('ALL');
                  setFYear('ALL');
                  setFSemester('ALL');
                  setFSection('ALL');
                }}
              />
              <ProgrammeSelect
                mode="filter"
                category={fCategory}
                value={fProgramme}
                onChange={(v) => {
                  setFProgramme(v);
                  setFSection('ALL');
                }}
              />
              <select
                value={fYear}
                onChange={(e) => {
                  setFYear(e.target.value);
                  setFSemester('ALL');
                }}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Years</option>
                {filterAvailableYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <select
                value={fSemester}
                onChange={(e) => setFSemester(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Semesters</option>
                {filterAvailableSemesters.map((s) => <option key={s} value={s}>Sem {s}</option>)}
              </select>
              <select
                value={fSection}
                onChange={(e) => setFSection(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Sections</option>
                {(sectionHintList.length > 0 ? sectionHintList : ['A', 'B', 'C', 'D']).map((sec) => (
                  <option key={sec} value={sec}>Section {sec}</option>
                ))}
              </select>
              <select
                value={fShift}
                onChange={(e) => setFShift(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Shifts</option>
                <option value="Shift 1 (Morning)">Shift 1 (Morning)</option>
                <option value="Shift 2 (Afternoon)">Shift 2 (Afternoon)</option>
                <option value="Flexible (PG / Research)">Flexible (PG / Research)</option>
              </select>
              <select
                value={fDayOrder}
                onChange={(e) => setFDayOrder(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">All Day Orders</option>
                {DAY_ORDERS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="All">All Types</option>
                <option value="Regular Class">Regular Class</option>
                <option value="Laboratory">Laboratory</option>
                <option value="Department Event">Department Event</option>
                <option value="College Event">College Event</option>
                <option value="CAT Examination">CAT Examination</option>
                <option value="Semester Examination">Semester Examination</option>
              </select>
            </div>
            <p className="text-[11px] text-slate-500">
              Showing <strong className="text-slate-800 dark:text-slate-200">{records.length}</strong> of{' '}
              <strong className="text-slate-800 dark:text-slate-200">{totalCount.toLocaleString()}</strong> matching timetable entries. Narrow by category, programme, year, semester, or section to inspect an exact class schedule.
            </p>
          </div>

          {loading ? (
            <LoadingState />
          ) : records.length === 0 ? (
            <EmptyState title="No timetable entries match the selected filters" description="Adjust filters or add a new chronological timetable entry." />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Date & Day Order</th>
                      <th className="px-4 py-3">Time & Shift</th>
                      <th className="px-4 py-3">Class, Year & Sem</th>
                      <th className="px-4 py-3">Subject / Event</th>
                      <th className="px-4 py-3">Faculty</th>
                      <th className="px-4 py-3">Venue</th>
                      <th className="px-4 py-3">Status</th>
                      {canManage && <th className="px-4 py-3 text-right">Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {records.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 tabular-nums">
                          <p className="font-medium">{r.eventDate}</p>
                          <p className="text-xs text-slate-500">{r.dayOrder}</p>
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <p className="font-mono tabular-nums font-medium">{r.startTime}–{r.endTime}</p>
                          <p className="text-[11px] text-slate-500">{r.shift ?? '—'}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium text-slate-800 dark:text-slate-200">{r.programme || r.department} · {r.classSection}</p>
                          <p className="text-slate-500">
                            {r.academicYear}{r.semester ? ` · Sem ${r.semester}` : ''}
                          </p>
                          {r.academicCategory && <p className="text-[11px] text-slate-400">{r.academicCategory}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                            <span>{r.title}</span>
                            {r.isDemo && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                Demo
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">
                            {r.activityType} · {r.category}
                            {r.curriculumSource ? ` · ${r.curriculumSource}` : ''}
                          </p>
                          {r.description && <p className="text-xs text-slate-500 mt-0.5">{r.description}</p>}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p>{r.facultyName}</p>
                          {r.substitutionFacultyName && (
                            <p className="text-amber-700 dark:text-amber-400 font-medium mt-0.5">
                              Sub: {r.substitutionFacultyName}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium">{r.venue}</p>
                          {r.labDetails && <p className="text-slate-500">{r.labDetails}</p>}
                        </td>
                        <td className="px-4 py-3"><StatusIndicator status={r.status} /></td>
                        {canManage && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => startEdit(r)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit / Sub</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {showHistory && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Timetable Change History</h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {history.map((h) => (
              <div key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{h.action}</span>
                  <span className="text-slate-500"> · Record {h.timetableId} · By {h.editorName}</span>
                </div>
                <span className="text-slate-500 tabular-nums">{formatDateTime(h.changedAt)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
