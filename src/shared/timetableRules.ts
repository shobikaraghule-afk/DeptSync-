import {
  ACADEMIC_CATEGORIES,
  PROGRAMMES_BY_CATEGORY,
  type AcademicCategory,
} from './types.ts';

export type ShiftCode =
  | 'Shift 1 (Morning)'
  | 'Shift 2 (Afternoon)'
  | 'Flexible (PG / Research)';

export interface ShiftPeriodSlot {
  periodNumber: number;
  label: string;
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
  durationMinutes: number;
  isBreak?: boolean;
}

export interface ShiftDefinition {
  shiftCode: ShiftCode;
  shortLabel: string;
  windowStart: string;
  windowEnd: string;
  regularPeriodMinutes: number;
  breakMinMinutes: number;
  breakMaxMinutes: number;
  breakSlot: ShiftPeriodSlot;
  periods: ShiftPeriodSlot[];
  labDoubleSlots: Array<{ label: string; startTime: string; endTime: string; durationMinutes: number }>;
  description: string;
}

export interface ProgrammeStructure {
  academicCategory: AcademicCategory;
  durationYears: number;
  years: string[];
  semestersByYear: Record<string, string[]>;
  allSemesters: string[];
  shift: ShiftDefinition;
}

export const DAY_ORDERS = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'] as const;
export type DayOrder = (typeof DAY_ORDERS)[number];

/**
 * Shift 1 / Morning Shift — UG Aided (08:00 to 12:50)
 * 5 regular periods × 50 min + 30 min non-overlapping break (10:30–11:00).
 * All sessions finish by 12:40 (strictly inside 08:00–12:50).
 */
export const SHIFT_UG_AIDED: ShiftDefinition = {
  shiftCode: 'Shift 1 (Morning)',
  shortLabel: 'Shift 1 · 08:00–12:50',
  windowStart: '08:00',
  windowEnd: '12:50',
  regularPeriodMinutes: 50,
  breakMinMinutes: 20,
  breakMaxMinutes: 30,
  breakSlot: {
    periodNumber: 0,
    label: 'Morning Break',
    startTime: '10:30',
    endTime: '11:00',
    durationMinutes: 30,
    isBreak: true,
  },
  periods: [
    { periodNumber: 1, label: 'Period 1', startTime: '08:00', endTime: '08:50', durationMinutes: 50 },
    { periodNumber: 2, label: 'Period 2', startTime: '08:50', endTime: '09:40', durationMinutes: 50 },
    { periodNumber: 3, label: 'Period 3', startTime: '09:40', endTime: '10:30', durationMinutes: 50 },
    { periodNumber: 4, label: 'Period 4', startTime: '11:00', endTime: '11:50', durationMinutes: 50 },
    { periodNumber: 5, label: 'Period 5', startTime: '11:50', endTime: '12:40', durationMinutes: 50 },
  ],
  labDoubleSlots: [
    { label: 'Lab Block A (P1–P2)', startTime: '08:00', endTime: '09:40', durationMinutes: 100 },
    { label: 'Lab Block B (P4–P5)', startTime: '11:00', endTime: '12:40', durationMinutes: 100 },
  ],
  description: 'UG Aided Morning Shift (08:00–12:50) · 50-minute regular periods with 30-minute break (10:30–11:00).',
};

/**
 * Shift 2 / Afternoon Shift — UG Self-Finance (13:00 to 17:30)
 * 5 regular periods × 50 min + 20 min non-overlapping break (15:30–15:50).
 * Exact 270-minute fit inside 13:00–17:30.
 */
export const SHIFT_UG_SELF_FINANCE: ShiftDefinition = {
  shiftCode: 'Shift 2 (Afternoon)',
  shortLabel: 'Shift 2 · 13:00–17:30',
  windowStart: '13:00',
  windowEnd: '17:30',
  regularPeriodMinutes: 50,
  breakMinMinutes: 20,
  breakMaxMinutes: 30,
  breakSlot: {
    periodNumber: 0,
    label: 'Afternoon Break',
    startTime: '15:30',
    endTime: '15:50',
    durationMinutes: 20,
    isBreak: true,
  },
  periods: [
    { periodNumber: 1, label: 'Period 1', startTime: '13:00', endTime: '13:50', durationMinutes: 50 },
    { periodNumber: 2, label: 'Period 2', startTime: '13:50', endTime: '14:40', durationMinutes: 50 },
    { periodNumber: 3, label: 'Period 3', startTime: '14:40', endTime: '15:30', durationMinutes: 50 },
    { periodNumber: 4, label: 'Period 4', startTime: '15:50', endTime: '16:40', durationMinutes: 50 },
    { periodNumber: 5, label: 'Period 5', startTime: '16:40', endTime: '17:30', durationMinutes: 50 },
  ],
  labDoubleSlots: [
    { label: 'Lab Block A (P1–P2)', startTime: '13:00', endTime: '14:40', durationMinutes: 100 },
    { label: 'Lab Block B (P4–P5)', startTime: '15:50', endTime: '17:30', durationMinutes: 100 },
  ],
  description: 'UG Self-Finance Afternoon Shift (13:00–17:30) · 50-minute regular periods with 20-minute break (15:30–15:50).',
};

/**
 * Mixed / Flexible Schedule — PG Self-Finance, M.Phil., Ph.D.
 * Not restricted to UG Aided or UG Self-Finance shift bounds.
 * Still enforces 50-min regular periods and a 20–30 min non-overlapping break.
 */
export const SHIFT_FLEXIBLE_PG_RESEARCH: ShiftDefinition = {
  shiftCode: 'Flexible (PG / Research)',
  shortLabel: 'Flexible · 09:30–16:20',
  windowStart: '08:00',
  windowEnd: '18:00',
  regularPeriodMinutes: 50,
  breakMinMinutes: 20,
  breakMaxMinutes: 30,
  breakSlot: {
    periodNumber: 0,
    label: 'Mid-Session Break',
    startTime: '11:10',
    endTime: '11:30',
    durationMinutes: 20,
    isBreak: true,
  },
  periods: [
    { periodNumber: 1, label: 'Period 1', startTime: '09:30', endTime: '10:20', durationMinutes: 50 },
    { periodNumber: 2, label: 'Period 2', startTime: '10:20', endTime: '11:10', durationMinutes: 50 },
    { periodNumber: 3, label: 'Period 3', startTime: '11:30', endTime: '12:20', durationMinutes: 50 },
    { periodNumber: 4, label: 'Period 4', startTime: '13:30', endTime: '14:20', durationMinutes: 50 },
    { periodNumber: 5, label: 'Period 5', startTime: '14:20', endTime: '15:10', durationMinutes: 50 },
  ],
  labDoubleSlots: [
    { label: 'Research / Lab Block A', startTime: '09:30', endTime: '11:10', durationMinutes: 100 },
    { label: 'Research / Lab Block B', startTime: '13:30', endTime: '15:10', durationMinutes: 100 },
  ],
  description: 'Mixed / flexible PG & research schedule · 50-minute regular periods with 20-minute non-overlapping break (11:10–11:30).',
};

export function getShiftForCategory(academicCategory: string | null | undefined): ShiftDefinition {
  if (academicCategory === 'UG Aided') return SHIFT_UG_AIDED;
  if (academicCategory === 'UG Self-Finance') return SHIFT_UG_SELF_FINANCE;
  return SHIFT_FLEXIBLE_PG_RESEARCH;
}

export function getProgrammeStructure(academicCategory: string | null | undefined): ProgrammeStructure {
  const cat = (academicCategory ?? '') as AcademicCategory;
  if (cat === 'UG Aided' || cat === 'UG Self-Finance') {
    return {
      academicCategory: cat,
      durationYears: 3,
      years: ['First Year', 'Second Year', 'Third Year'],
      semestersByYear: {
        'First Year': ['I', 'II'],
        'Second Year': ['III', 'IV'],
        'Third Year': ['V', 'VI'],
      },
      allSemesters: ['I', 'II', 'III', 'IV', 'V', 'VI'],
      shift: getShiftForCategory(cat),
    };
  }
  if (cat === 'PG Self-Finance') {
    return {
      academicCategory: cat,
      durationYears: 2,
      years: ['First Year', 'Second Year'],
      semestersByYear: {
        'First Year': ['I', 'II'],
        'Second Year': ['III', 'IV'],
      },
      allSemesters: ['I', 'II', 'III', 'IV'],
      shift: SHIFT_FLEXIBLE_PG_RESEARCH,
    };
  }
  if (cat === 'M.Phil.' || cat === 'Ph.D.') {
    return {
      academicCategory: cat,
      durationYears: 1,
      years: ['First Year'],
      semestersByYear: {
        'First Year': ['I', 'II'],
      },
      allSemesters: ['I', 'II'],
      shift: SHIFT_FLEXIBLE_PG_RESEARCH,
    };
  }
  return {
    academicCategory: 'UG Self-Finance',
    durationYears: 3,
    years: ['First Year', 'Second Year', 'Third Year'],
    semestersByYear: {
      'First Year': ['I', 'II'],
      'Second Year': ['III', 'IV'],
      'Third Year': ['V', 'VI'],
    },
    allSemesters: ['I', 'II', 'III', 'IV', 'V', 'VI'],
    shift: SHIFT_FLEXIBLE_PG_RESEARCH,
  };
}

export function getYearsForCategory(academicCategory: string | null | undefined): string[] {
  if (!academicCategory || !(ACADEMIC_CATEGORIES as readonly string[]).includes(academicCategory)) {
    return [];
  }
  return getProgrammeStructure(academicCategory).years;
}

export function getSemestersForYear(
  academicCategory: string | null | undefined,
  academicYear: string | null | undefined
): string[] {
  if (!academicCategory || !(ACADEMIC_CATEGORIES as readonly string[]).includes(academicCategory)) {
    return [];
  }
  const struct = getProgrammeStructure(academicCategory);
  if (!academicYear) return struct.allSemesters;
  return struct.semestersByYear[academicYear] ?? [];
}

export function isOddSemester(semester: string | null | undefined): boolean {
  return semester === 'I' || semester === 'III' || semester === 'V';
}

export function getSemesterCycle(semester: string | null | undefined): 'Odd' | 'Even' {
  return isOddSemester(semester) ? 'Odd' : 'Even';
}

export function parseTimeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const s1 = parseTimeToMinutes(aStart);
  const e1 = parseTimeToMinutes(aEnd);
  const s2 = parseTimeToMinutes(bStart);
  const e2 = parseTimeToMinutes(bEnd);
  if (s1 === null || e1 === null || s2 === null || e2 === null) return false;
  return s1 < e2 && e1 > s2;
}

/**
 * Validates shift bounds, period duration (50 min for Regular Class),
 * non-overlapping break slot, and lab session durations.
 */
export function validateTimetableShiftAndDuration(params: {
  academicCategory?: string | null;
  activityType: string;
  category: string;
  startTime: string;
  endTime: string;
}): string | null {
  const { academicCategory, activityType, category, startTime, endTime } = params;
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (startMin === null || endMin === null) {
    return 'Start time and end time must use valid HH:MM format.';
  }
  if (startMin >= endMin) {
    return 'End time must be after start time.';
  }
  const duration = endMin - startMin;

  // Events / CAT Examinations can span custom windows
  if (activityType !== 'Class') {
    return null;
  }

  const shift = getShiftForCategory(academicCategory);
  const winStart = parseTimeToMinutes(shift.windowStart)!;
  const winEnd = parseTimeToMinutes(shift.windowEnd)!;

  if (academicCategory === 'UG Aided' || academicCategory === 'UG Self-Finance') {
    if (startMin < winStart || endMin > winEnd) {
      return `${academicCategory} (${shift.shiftCode}) classes must fall within ${shift.windowStart}–${shift.windowEnd}.`;
    }
    if (timesOverlap(startTime, endTime, shift.breakSlot.startTime, shift.breakSlot.endTime)) {
      return `Schedule overlaps the ${shift.breakSlot.label} (${shift.breakSlot.startTime}–${shift.breakSlot.endTime}).`;
    }
  }

  const isLab = category === 'Laboratory' || category === 'Practical';
  if (isLab) {
    if (duration < 50 || duration > 180) {
      return 'Laboratory / practical sessions must be between 50 and 180 minutes.';
    }
  } else {
    if (duration !== 50) {
      return `Regular classes must be 50 minutes long (selected duration: ${duration} minutes).`;
    }
  }

  return null;
}

export function getAllProgrammesWithStructure() {
  return ACADEMIC_CATEGORIES.flatMap((academicCategory) => {
    const structure = getProgrammeStructure(academicCategory);
    return PROGRAMMES_BY_CATEGORY[academicCategory].map((programme) => ({
      academicCategory,
      programme,
      durationYears: structure.durationYears,
      years: structure.years,
      semestersByYear: structure.semestersByYear,
      allSemesters: structure.allSemesters,
      shiftCode: structure.shift.shiftCode,
      windowStart: structure.shift.windowStart,
      windowEnd: structure.shift.windowEnd,
    }));
  });
}

export const SUBJECT_TYPES = ['Theory', 'Practical', 'Laboratory', 'Language', 'Elective', 'Research'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
