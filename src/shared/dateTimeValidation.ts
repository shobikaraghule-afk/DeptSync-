/**
 * Centralized Asia/Kolkata (IST, UTC+05:30) date and time validation utilities.
 * Shared across both frontend (React) and backend (Express / SQLite).
 */

export const CAMPUS_TIMEZONE = 'Asia/Kolkata';
const KOLKATA_OFFSET = '+05:30';

export interface KolkataNow {
  date: string;         // YYYY-MM-DD
  time: string;         // HH:MM (24-hour)
  minutesOfDay: number; // 0..1439
  dateTimeKey: string;  // YYYY-MM-DD HH:MM
  epochMs: number;      // Exact UTC epoch ms corresponding to date + time in Asia/Kolkata
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_24_RE = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const TIME_12_RE = /^(\d{1,2})(?::(\d{1,2})(?::(\d{2}))?)?\s*([ap])\.?\s*m\.?$/i;

/**
 * Returns the current date and 24-hour time in Asia/Kolkata regardless of server or browser timezone.
 * Always call dynamically at validation time — never cache at page load.
 */
export function getNowKolkata(reference: Date = new Date()): KolkataNow {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMPUS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(reference);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = pick('hour');
  if (hour === '24') hour = '00';
  const minute = pick('minute');

  const date = `${year}-${month}-${day}`;
  const time = `${hour}:${minute}`;
  const epochMs = Date.parse(`${date}T${time}:00${KOLKATA_OFFSET}`);
  return {
    date,
    time,
    minutesOfDay: Number(hour) * 60 + Number(minute),
    dateTimeKey: `${date} ${time}`,
    epochMs,
  };
}

/**
 * Computes a dynamic upcoming Asia/Kolkata date/time slot relative to "now" (never hardcoded).
 */
export function getSuggestedNextKolkataSlot(
  offsetMinutes: number = 30,
  durationMinutes: number = 60,
  reference: Date = new Date()
): { startDate: string; startTime: string; endDate: string; endTime: string } {
  const now = getNowKolkata(reference);
  const startMs = now.epochMs + Math.max(0, offsetMinutes) * 60 * 1000;
  // Round up to nearest 5-minute mark for clean UX while remaining strictly in the future
  const roundedStartMs = Math.ceil(startMs / (5 * 60 * 1000)) * (5 * 60 * 1000);
  const endMs = roundedStartMs + Math.max(5, durationMinutes) * 60 * 1000;
  const startSlot = getNowKolkata(new Date(roundedStartMs));
  const endSlot = getNowKolkata(new Date(endMs));
  return {
    startDate: startSlot.date,
    startTime: startSlot.time,
    endDate: endSlot.date,
    endTime: endSlot.time,
  };
}

export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!DATE_RE.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Parses 24-hour ("9:05", "09:05", "14:30:00") and 12-hour AM/PM ("2:30 PM", "12:00 AM", "9:05 p.m.")
 * time strings into canonical 24-hour "HH:MM". Returns '' if the input is invalid.
 */
export function normalizeTimeStr(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  const m12 = trimmed.match(TIME_12_RE);
  if (m12) {
    let hh = Number(m12[1]);
    const mm = m12[2] !== undefined ? Number(m12[2]) : 0;
    const ss = m12[3] !== undefined ? Number(m12[3]) : 0;
    const period = m12[4].toLowerCase();
    if (hh < 1 || hh > 12 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return '';
    if (period === 'a') {
      if (hh === 12) hh = 0;
    } else if (hh !== 12) {
      hh += 12;
    }
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  const m24 = trimmed.match(TIME_24_RE);
  if (m24) {
    const hh = Number(m24[1]);
    const mm = Number(m24[2]);
    const ss = m24[3] !== undefined ? Number(m24[3]) : 0;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return '';
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  return '';
}

export function isValidTimeStr(value: unknown): value is string {
  return normalizeTimeStr(value) !== '';
}

/**
 * Converts a YYYY-MM-DD date and optional time (24h or 12h AM/PM) in Asia/Kolkata to UTC epoch ms.
 * Returns NaN if either component is invalid.
 */
export function toKolkataEpochMs(date: unknown, time: unknown = '00:00'): number {
  if (!isValidDateStr(date)) return Number.NaN;
  const cleanTime = time === undefined || time === null || String(time).trim() === ''
    ? '00:00'
    : normalizeTimeStr(time);
  if (!cleanTime) return Number.NaN;
  return Date.parse(`${date.trim()}T${cleanTime}:00${KOLKATA_OFFSET}`);
}

export function toDateTimeKey(date: string, time: string = '00:00'): string {
  return `${date.trim()} ${normalizeTimeStr(time) || '00:00'}`;
}

/**
 * Compares two (date, time) pairs chronologically in Asia/Kolkata using epoch ms.
 * Returns -1 if A < B, 0 if equal, 1 if A > B.
 */
export function compareDateTimes(
  dateA: string,
  timeA: string | null | undefined,
  dateB: string,
  timeB: string | null | undefined
): -1 | 0 | 1 {
  const msA = toKolkataEpochMs(dateA, timeA ?? '00:00');
  const msB = toKolkataEpochMs(dateB, timeB ?? '00:00');
  if (!Number.isNaN(msA) && !Number.isNaN(msB)) {
    if (msA < msB) return -1;
    if (msA > msB) return 1;
    return 0;
  }
  const keyA = toDateTimeKey(dateA, timeA ?? '00:00');
  const keyB = toDateTimeKey(dateB, timeB ?? '00:00');
  if (keyA < keyB) return -1;
  if (keyA > keyB) return 1;
  return 0;
}

/**
 * Adds days to a YYYY-MM-DD calendar date safely without timezone drift.
 */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Signed calendar day difference (dateB - dateA) in whole days without timezone drift.
 */
export function daysBetweenDateStr(dateA: string, dateB: string): number {
  if (!isValidDateStr(dateA) || !isValidDateStr(dateB)) return 0;
  const [y1, m1, d1] = dateA.trim().split('-').map(Number);
  const [y2, m2, d2] = dateB.trim().split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / (24 * 60 * 60 * 1000));
}

/**
 * Formats a canonical HH:MM string (or AM/PM string) to human-readable 12-hour format with AM/PM.
 */
export function formatTime12h(value: unknown): string {
  const clean = normalizeTimeStr(value);
  if (!clean) return String(value ?? '');
  const [hh, mm] = clean.split(':').map(Number);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
}

/**
 * Rules 1–3: Ensures a complete (date, time) value in Asia/Kolkata is not in the past.
 * Rejects past dates, and for today rejects any time strictly earlier than the live current IST minute.
 * Exact current minute and future times are allowed.
 */
export function validateNotInPast(params: {
  date: unknown;
  time?: unknown;
  label?: string;
  requireTimeIfToday?: boolean;
  now?: KolkataNow;
}): string | null {
  const { date, time, label = 'Selected date', requireTimeIfToday = false, now = getNowKolkata() } = params;
  if (!isValidDateStr(date)) {
    return `${label} must be a valid date (YYYY-MM-DD).`;
  }
  const cleanDate = date.trim();
  const hasTimeInput = time !== undefined && time !== null && String(time).trim() !== '';

  if (cleanDate < now.date) {
    return `${label} cannot be in the past (${cleanDate} is before today, ${now.date} IST).`;
  }

  if (hasTimeInput) {
    const cleanTime = normalizeTimeStr(time);
    if (!cleanTime) {
      return `${label} time must use valid 24-hour HH:MM or 12-hour AM/PM format.`;
    }
    const targetMs = toKolkataEpochMs(cleanDate, cleanTime);
    if (Number.isNaN(targetMs)) {
      return `${label} date/time could not be parsed.`;
    }
    if (targetMs < now.epochMs) {
      return `${label} time (${cleanTime} / ${formatTime12h(cleanTime)}) cannot be in the past for today (${now.date}, current time ${now.time} IST).`;
    }
    return null;
  }

  if (cleanDate === now.date && requireTimeIfToday) {
    return `Please provide a time for today (${now.date} IST).`;
  }
  return null;
}

/**
 * Rules 1–4: Validates start/end date & time ordering and optional future-only enforcement in Asia/Kolkata.
 */
export function validateStartEndSchedule(params: {
  startDate: unknown;
  startTime?: unknown;
  endDate?: unknown;
  endTime?: unknown;
  label?: string;
  requireFutureStart?: boolean;
  requireTimes?: boolean;
  allowSameDayEndWithoutTime?: boolean;
  now?: KolkataNow;
}): string | null {
  const {
    startDate,
    startTime,
    endDate,
    endTime,
    label = 'Schedule',
    requireFutureStart = true,
    requireTimes = false,
    allowSameDayEndWithoutTime = true,
    now = getNowKolkata(),
  } = params;

  if (!isValidDateStr(startDate)) {
    return `${label} start date must be a valid date (YYYY-MM-DD).`;
  }
  const sDate = startDate.trim();
  const hasStartTime = startTime !== undefined && startTime !== null && String(startTime).trim() !== '';
  const hasEndTime = endTime !== undefined && endTime !== null && String(endTime).trim() !== '';
  const sTime = hasStartTime ? normalizeTimeStr(startTime) : '';
  const eDate = endDate !== undefined && endDate !== null && String(endDate).trim() !== '' ? String(endDate).trim() : sDate;
  const eTime = hasEndTime ? normalizeTimeStr(endTime) : '';

  if (requireTimes && (!hasStartTime || !hasEndTime)) {
    return `${label} start time and end time are required.`;
  }
  if (hasStartTime && !sTime) {
    return `${label} start time must use valid 24-hour HH:MM or 12-hour AM/PM format.`;
  }
  if (hasEndTime && !eTime) {
    return `${label} end time must use valid 24-hour HH:MM or 12-hour AM/PM format.`;
  }
  if (!isValidDateStr(eDate)) {
    return `${label} end date must be a valid date (YYYY-MM-DD).`;
  }

  if (requireFutureStart) {
    const pastErr = validateNotInPast({
      date: sDate,
      time: hasStartTime ? sTime : undefined,
      label: `${label} start`,
      now,
    });
    if (pastErr) return pastErr;
  }

  if (eDate < sDate) {
    return `${label} end date cannot be earlier than start date.`;
  }

  if (sTime && eTime) {
    if (compareDateTimes(eDate, eTime, sDate, sTime) <= 0) {
      return `${label} end date/time must be later than start date/time.`;
    }
  } else if (!allowSameDayEndWithoutTime && eDate === sDate) {
    return `${label} end date/time must be later than start date/time.`;
  }

  return null;
}

/**
 * Hostel departure & expected return validation (Asia/Kolkata).
 */
export function validateHostelSchedule(params: {
  leavingDate: unknown;
  leavingTime: unknown;
  expectedReturnDate: unknown;
  expectedReturnTime: unknown;
  requireFuture?: boolean;
  now?: KolkataNow;
}): string | null {
  return validateStartEndSchedule({
    startDate: params.leavingDate,
    startTime: params.leavingTime,
    endDate: params.expectedReturnDate,
    endTime: params.expectedReturnTime,
    label: 'Hostel outing',
    requireFutureStart: params.requireFuture ?? true,
    requireTimes: true,
    now: params.now,
  });
}

export function validateActualHostelReturn(params: {
  leavingDate: unknown;
  leavingTime: unknown;
  actualReturnDate: unknown;
  actualReturnTime: unknown;
  now?: KolkataNow;
}): string | null {
  const { leavingDate, leavingTime, actualReturnDate, actualReturnTime, now = getNowKolkata() } = params;
  if (!isValidDateStr(actualReturnDate) || !isValidTimeStr(actualReturnTime)) {
    return 'Actual return date and time must be valid (YYYY-MM-DD and HH:MM or AM/PM).';
  }
  const rDate = actualReturnDate.trim();
  const rTime = normalizeTimeStr(actualReturnTime);
  if (isValidDateStr(leavingDate) && isValidTimeStr(leavingTime)) {
    if (compareDateTimes(rDate, rTime, leavingDate.trim(), normalizeTimeStr(leavingTime)) <= 0) {
      return 'Hostel return date/time must be later than the departure date/time.';
    }
  }
  const returnMs = toKolkataEpochMs(rDate, rTime);
  const maxAllowedMs = now.epochMs + 5 * 60 * 1000;
  if (returnMs > maxAllowedMs) {
    return `Actual return date/time cannot be in the future (current time ${now.date} ${now.time} IST).`;
  }
  return null;
}

/**
 * Validates actual (already-occurred) event timestamps such as Gate Pass exit/return or Hostel return in Asia/Kolkata.
 * Rejects future timestamps (beyond a small clock skew tolerance) and enforces chronological ordering after reference.
 */
export function validateActualDateTime(params: {
  date: unknown;
  time: unknown;
  label?: string;
  referenceDate?: unknown;
  referenceTime?: unknown;
  referenceLabel?: string;
  maxFutureSkewMinutes?: number;
  now?: KolkataNow;
}): string | null {
  const {
    date,
    time,
    label = 'Actual time',
    referenceDate,
    referenceTime,
    referenceLabel = 'departure',
    maxFutureSkewMinutes = 5,
    now = getNowKolkata(),
  } = params;
  if (!isValidDateStr(date) || !isValidTimeStr(time)) {
    return `${label} date and time must be valid (YYYY-MM-DD and HH:MM or AM/PM).`;
  }
  const cleanDate = date.trim();
  const cleanTime = normalizeTimeStr(time);
  if (isValidDateStr(referenceDate) && isValidTimeStr(referenceTime)) {
    if (compareDateTimes(cleanDate, cleanTime, referenceDate.trim(), normalizeTimeStr(referenceTime)) <= 0) {
      return `${label} must be later than the ${referenceLabel} date/time.`;
    }
  }
  const actualMs = toKolkataEpochMs(cleanDate, cleanTime);
  const maxAllowedMs = now.epochMs + Math.max(0, maxFutureSkewMinutes) * 60 * 1000;
  if (actualMs > maxAllowedMs) {
    return `${label} cannot be in the future (current time ${now.date} ${now.time} / ${formatTime12h(now.time)} IST).`;
  }
  return null;
}

/**
 * Library issue, due, and return date validation (Asia/Kolkata).
 */
export function validateLibraryDates(params: {
  issueDate: unknown;
  dueDate?: unknown;
  returnDate?: unknown;
  requireDueNotPast?: boolean;
  now?: KolkataNow;
}): string | null {
  const { issueDate, dueDate, returnDate, requireDueNotPast = true, now = getNowKolkata() } = params;
  if (!isValidDateStr(issueDate)) {
    return 'Issue date must be a valid date (YYYY-MM-DD).';
  }
  const iDate = issueDate.trim();

  if (dueDate !== undefined && dueDate !== null && String(dueDate).trim() !== '') {
    if (!isValidDateStr(dueDate)) {
      return 'Due date must be a valid date (YYYY-MM-DD).';
    }
    const dDate = String(dueDate).trim();
    if (dDate < iDate) {
      return 'Library due date cannot precede the issue date.';
    }
    if (requireDueNotPast && dDate < now.date) {
      return `Library due date cannot be in the past (today is ${now.date} IST).`;
    }
  }

  if (returnDate !== undefined && returnDate !== null && String(returnDate).trim() !== '') {
    if (!isValidDateStr(returnDate)) {
      return 'Return date must be a valid date (YYYY-MM-DD).';
    }
    const rDate = String(returnDate).trim();
    if (rDate < iDate) {
      return 'Library return date cannot precede the issue date.';
    }
  }

  return null;
}

/**
 * Assignment deadline validation (Asia/Kolkata): cannot be in the past.
 */
export function validateAssignmentDeadline(params: {
  dueDate: unknown;
  dueTime: unknown;
  now?: KolkataNow;
}): string | null {
  const { dueDate, dueTime, now = getNowKolkata() } = params;
  if (!isValidDateStr(dueDate)) {
    return 'Assignment due date must be a valid date (YYYY-MM-DD).';
  }
  const cleanTime = normalizeTimeStr(dueTime);
  if (!cleanTime) {
    return 'Assignment due time must use valid 24-hour HH:MM or 12-hour AM/PM format.';
  }
  return validateNotInPast({
    date: dueDate,
    time: cleanTime,
    label: 'Assignment deadline',
    requireTimeIfToday: true,
    now,
  });
}

/**
 * Event & registration deadline validation (Asia/Kolkata).
 */
export function validateEventSchedule(params: {
  startDate?: unknown;
  endDate?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  registrationDeadline?: unknown;
  requireFuture?: boolean;
  now?: KolkataNow;
}): string | null {
  const {
    startDate,
    endDate,
    startTime,
    endTime,
    registrationDeadline,
    requireFuture = true,
    now = getNowKolkata(),
  } = params;

  const hasStart = startDate !== undefined && startDate !== null && String(startDate).trim() !== '';
  if (hasStart) {
    const err = validateStartEndSchedule({
      startDate,
      startTime,
      endDate,
      endTime,
      label: 'Event',
      requireFutureStart: requireFuture,
      requireTimes: false,
      allowSameDayEndWithoutTime: true,
      now,
    });
    if (err) return err;
  }

  if (registrationDeadline !== undefined && registrationDeadline !== null && String(registrationDeadline).trim() !== '') {
    const dlRaw = String(registrationDeadline).trim();
    const hasTzSuffix = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(dlRaw);
    let dlDate = '';
    let dlTime: string | undefined;

    if (hasTzSuffix) {
      const parsedMs = Date.parse(dlRaw);
      if (Number.isNaN(parsedMs)) {
        return 'Registration deadline must be a valid date/time.';
      }
      const istDl = getNowKolkata(new Date(parsedMs));
      dlDate = istDl.date;
      dlTime = istDl.time;
    } else {
      const match = dlRaw.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]+(.+))?$/);
      if (!match || !isValidDateStr(match[1])) {
        return 'Registration deadline must be a valid date.';
      }
      dlDate = match[1];
      const dlTimeRaw = match[2] ? match[2].trim() : undefined;
      dlTime = dlTimeRaw ? normalizeTimeStr(dlTimeRaw) : undefined;
      if (dlTimeRaw && !dlTime) {
        return 'Registration deadline time must use valid 24-hour HH:MM or 12-hour AM/PM format.';
      }
    }
    if (requireFuture) {
      const err = validateNotInPast({
        date: dlDate,
        time: dlTime,
        label: 'Registration deadline',
        now,
      });
      if (err) return err;
    }
    if (hasStart && isValidDateStr(startDate)) {
      const effectiveEnd =
        endDate !== undefined && endDate !== null && String(endDate).trim() !== '' && isValidDateStr(endDate)
          ? String(endDate).trim()
          : startDate.trim();
      if (dlDate > effectiveEnd) {
        return 'Registration deadline cannot be after the event end date.';
      }
      if (dlTime && endTime && isValidTimeStr(endTime) && dlDate === effectiveEnd) {
        if (compareDateTimes(dlDate, dlTime, effectiveEnd, endTime) > 0) {
          return 'Registration deadline cannot be after the event end time.';
        }
      }
    }
  }

  return null;
}
