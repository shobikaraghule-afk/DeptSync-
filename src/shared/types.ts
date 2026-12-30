import { toKolkataEpochMs } from './dateTimeValidation.ts';

export const BASE_ROLES = [
  'Super Admin',
  'Campus Administrator',
  'HOD',
  'Faculty/Staff',
  'Lab Incharge',
  'Student',
  'Security Personnel',
  'Maintenance Staff',
  'Hostel Warden',
  'Librarian',
] as const;

export type BaseRole = (typeof BASE_ROLES)[number];

export const STAFF_CLASSIFICATIONS = ['Faculty Member', 'Regular Staff'] as const;
export type StaffClassification = (typeof STAFF_CLASSIFICATIONS)[number];

export const ADDITIONAL_DESIGNATIONS = [
  'Union',
  'Fine Arts Group',
  'Association Secretary',
  'Class Representative',
  'Assistant Representative',
  'Event Coordinator',
] as const;

export type AdditionalDesignation = (typeof ADDITIONAL_DESIGNATIONS)[number];

export const STUDENT_ONLY_DESIGNATIONS: AdditionalDesignation[] = [
  'Association Secretary',
  'Class Representative',
  'Assistant Representative',
];

export const CAMPUS_BLOCKS = [
  'IT Block',
  'Smart Block',
  'Day Block',
  'Evening Block',
  'Golden Jubilee Block',
  'Autonomous Block',
  'Garden Block',
  'Media Block',
] as const;

export type CampusBlock = (typeof CAMPUS_BLOCKS)[number];

export const SEPARATE_VENUE_BLOCK = 'Separate Area / Not part of a listed block' as const;

export const CONFIRMED_HALLS = [
  'Main Auditorium',
  'IT Conference Room',
  'Golden Jubilee Multi Purpose Hall',
  'Golden Jubilee GB Seminar Hall 1',
  'Golden Jubilee GB Seminar Hall 2',
  'Garden GN Seminar Hall 1',
  'Garden GN Seminar Hall 2',
  'Media Preview Theatre',
  'Media Mini Auditorium',
] as const;

export type ConfirmedHallName = (typeof CONFIRMED_HALLS)[number];

export const CLASS_SECTIONS = ['BCA/A', 'BCA/B'] as const;
export const ACADEMIC_YEARS = ['First Year', 'Second Year', 'Third Year'] as const;
export const SEMESTERS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;
export const ACADEMIC_CATEGORIES = [
  'UG Aided',
  'UG Self-Finance',
  'PG Self-Finance',
  'M.Phil.',
  'Ph.D.',
] as const;

export type AcademicCategory = (typeof ACADEMIC_CATEGORIES)[number];

export const PROGRAMMES_BY_CATEGORY: Record<AcademicCategory, readonly string[]> = {
  'UG Aided': [
    'B.A. (History And Tourism)',
    'B.A. (Economics)',
    'B.A. (English)',
    'B.Sc. (Mathematics)',
    'B.Sc. (Statistics)',
    'B.Sc. (Physics)',
    'B.Sc. (Chemistry)',
    'B.Sc. (Plant Biology & Plant Bio-Technology)',
    'B.Sc. (Computer Science)',
    'B.Com. (General)',
  ],
  'UG Self-Finance': [
    'B. Voc. Travel and Tourism',
    'B.C.A',
    'B.Sc Computer Science with Cognitive Systems',
    'B.Com Computer Applications',
    'B.B.A',
    'B.Sc (Mathematics)',
    'B.Sc (Computer Science)',
    'B.Sc. (Visual Communication)',
    'B.Sc (Home Science : Clinical Nutrition & Dietetics)',
    'B.Com (Honours)',
    'B.Com (Accounting & Finance)',
    'B.Com. (General)',
    'B.Com. (Corporate Secretaryship)',
    'B.Com. (Information Systems Management)',
    'B.Sc. (Nutrition, Food Service Management and Dietetics)',
    'B.Com. (Banking and Insurance Management)',
    'B.Com. (Professional Accounting)',
    'B.Sc (Psychology)',
    'B.A English',
    'B.Sc Computer Science With Artificial Intelligence',
    'B.Sc Computer Science With Data Science',
  ],
  'PG Self-Finance': [
    'M.Com',
    'M.Sc. (Computer Science)',
    'Master of Social Work',
    'M.Sc. (Applicable Mathematics)',
    'M.Sc. (Plant Biology and Plant Bio-technology)',
    'M.Sc. (Bio-Statistics)',
    'M.Sc. (Physics)',
    'M.A. (Human Resource and Management)',
    'M.A. (English)',
    'M.A. (Journalism and Communication)',
    'M.Sc. (Chemistry)',
    'M.Sc. (Home Science – Food Science, Nutrition and Dietetics)',
    'M.Com. (Accounting and Finance)',
    'M.Com. (Corporate Secretaryship)',
    'M.A Tamil',
    'M.Sc Counselling Psychology',
    'M.A ECONOMICS',
  ],
  'M.Phil.': [
    'M.Phil. (Plant Biology and Plant Biotechnology)',
    'M.Phil. (Physics)',
    'M.Phil. (Commerce)',
    'M.Phil. (Statistics)',
    'M.Phil. Computer Science',
  ],
  'Ph.D.': [
    'History and Tourism (Full Time and Part Time)',
    'Statistics (Full Time and Part Time)',
    'Physics (Full Time and Part Time)',
    'Plant Biology & Plant Biotechnology (Full Time and Part Time)',
    'Computer Science (Full Time and Part Time)',
    'Commerce (Full Time and Part Time)',
    'Economics (Part Time)',
    'Tamil (Part Time)',
    'Mathematics (Part Time)',
    'English (Part Time)',
  ],
};

export interface ProgrammeMasterEntry {
  academicCategory: AcademicCategory;
  programme: string;
}

export const PROGRAMME_MASTER_LIST: readonly ProgrammeMasterEntry[] = ACADEMIC_CATEGORIES.flatMap((academicCategory) =>
  PROGRAMMES_BY_CATEGORY[academicCategory].map((programme) => ({
    academicCategory,
    programme,
  }))
);

export const ALL_ACADEMIC_PROGRAMMES: readonly string[] = PROGRAMME_MASTER_LIST.map((entry) => entry.programme);

export const DEPARTMENTS: readonly string[] = Array.from(new Set([...ALL_ACADEMIC_PROGRAMMES, 'Administration']));

export function normalizeProgrammeKey(value: string | null | undefined): string {
  const clean = (value ?? '').trim();
  if (!clean) return '';
  if (clean.toUpperCase() === 'BCA' || clean.toUpperCase() === 'B.C.A') {
    return 'B.C.A';
  }
  return clean;
}

export function programmeMatches(
  storedValue: string | null | undefined,
  selectedProgramme: string | null | undefined
): boolean {
  const a = normalizeProgrammeKey(storedValue);
  const b = normalizeProgrammeKey(selectedProgramme);
  if (!a || !b) return false;
  return a === b;
}

export function inferProgrammeCategory(value: string | null | undefined): AcademicCategory | null {
  const clean = (value ?? '').trim();
  if (!clean) return null;
  if (clean.toUpperCase() === 'BCA' || clean.toUpperCase() === 'B.C.A') {
    return 'UG Self-Finance';
  }
  for (const cat of ACADEMIC_CATEGORIES) {
    if ((PROGRAMMES_BY_CATEGORY[cat] as readonly string[]).includes(clean)) {
      return cat;
    }
  }
  return null;
}

export const MUTUALLY_EXCLUSIVE_DESIGNATIONS = ['Union', 'Fine Arts Group'] as const;

export function formatDisplayNameInitial(fullName: string, isPhdVerified = false): string {
  const clean = (fullName || '').trim();
  if (!clean) return '';
  if (clean === 'Super Admin' || clean === 'Campus Administrator') return clean;
  if (clean.startsWith('Legacy Demo Student')) return clean;
  if (/^[A-Z]{2,4}$/.test(clean)) return clean; // Sample codes like AAA, BBB, CCC
  const stripped = !isPhdVerified ? clean.replace(/^Dr\.?\s+/i, '') : clean;
  const parts = stripped.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return stripped;
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? '';
  return lastInitial ? `${first} ${lastInitial}` : first;
}

export const LEADERBOARD_ELIGIBLE_NAMES = [
  'Aisha Rahman',
  'Diya Reddy',
  'Hailey Sinclair',
  'Hannah Whitmore',
  'Hina Qureshi',
  'Pooja Menon',
  'Shreya Iyer',
  'Kavya Raman',
  'Shruthi Nair',
  'Neha Sharma',
  'Resha Kapoor',
] as const;

export const LEADERBOARD_EXCLUDED_NAMES = [
  'Ananya Krishnan',
  'Lily Anderson',
  'Sarah Bennett',
  'Roshini Varma',
] as const;

export interface UserDesignation {
  id: number;
  userId: string;
  designation: AdditionalDesignation;
  eventName: string | null;
  expiresAt: string | null;
  isActive: boolean;
  assignedBy: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export function getActiveAccountDesignations(
  user: Pick<AuthUser, 'designations'> | null | undefined,
  nowMs: number = Date.now()
): string[] {
  if (!user || !Array.isArray(user.designations)) return [];
  const activeEntries = user.designations.filter((entry) => {
    if (!entry || !entry.isActive) return false;
    if (entry.expiresAt) {
      const expiryMs = new Date(entry.expiresAt).getTime();
      if (!Number.isNaN(expiryMs) && expiryMs < nowMs) return false;
    }
    return Boolean(String(entry.designation ?? '').trim());
  });

  // Keep standing designations before temporary Event Coordinator entries
  activeEntries.sort((a, b) => {
    const aTemp = a.designation === 'Event Coordinator' ? 1 : 0;
    const bTemp = b.designation === 'Event Coordinator' ? 1 : 0;
    return aTemp - bTemp;
  });

  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of activeEntries) {
    const label = String(entry.designation).trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    result.push(label);
  }
  return result;
}

export interface AuthUser {
  id: string;
  loginId: string;
  fullName: string;
  displayName: string;
  baseRole: BaseRole;
  staffClassification: StaffClassification | null;
  jobTitle: string | null;
  officialDesignation: string | null;
  institutionalId: string | null;
  rollNumber: string | null;
  department: string | null;
  programme: string | null;
  academicCategory: string | null;
  academicYear: string | null;
  semester: string | null;
  classSection: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  emergencyContact: string | null;
  profilePhoto: string | null;
  qualification: string | null;
  isPhdVerified: boolean;
  isHostelResident: boolean;
  isFictionalLegacy: boolean;
  isDemo: boolean;
  isActive: boolean;
  assignedClasses: string[];
  assignedSubjects: string[];
  permissions: string[];
  designations: UserDesignation[];
  studentQrToken?: string | null;
  studentQrIssuedAt?: string | null;
}

export interface RosterStudent {
  id: string;
  fullName: string;
  displayName: string;
  linkedUserId: string | null;
  rollNumber: string | null;
  department: string | null;
  programme: string | null;
  academicCategory: string | null;
  academicYear: string | null;
  semester: string | null;
  classSection: string | null;
  academicStatus?: string;
  isDemoExpansion?: boolean;
  recordOrigin?: string;
  isHostelResident: boolean;
  isFictionalSample: boolean;
  leaderboardEligible: boolean;
  designations: UserDesignation[];
  isDemo: boolean;
  updatedAt: string;
}

export interface ProgrammeSubject {
  id: string;
  academicCategory: string;
  programme: string;
  academicYear: string;
  semester: string;
  subjectName: string;
  subjectCode: string | null;
  subjectType: 'Theory' | 'Practical' | 'Laboratory' | 'Language' | 'Elective' | 'Research';
  paperClassification: 'Theory' | 'Practical';
  credits: number;
  isDemoCurriculum: boolean;
  curriculumSource: 'Configured' | 'Demonstration';
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentItem {
  name: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  targetModule: string;
  targetRecordId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogItem {
  id: number;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue: string | null;
  newValue: string | null;
  createdAt: string;
}

export type AttendanceEligibilityResult = {
  percentage: number | null;
  status: string;
  condonationFee: number | null;
  detail: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
};

export function evaluatePaperEligibility(
  presentCount: number,
  totalCount: number,
  paperType: 'Theory' | 'Practical'
): AttendanceEligibilityResult {
  if (totalCount === 0) {
    return {
      percentage: null,
      status: 'No sessions recorded',
      condonationFee: null,
      detail: `No ${paperType.toLowerCase()} attendance sessions recorded yet.`,
      tone: 'neutral',
    };
  }
  const percentage = Math.round((presentCount / totalCount) * 1000) / 10;
  if (percentage >= 75) {
    return {
      percentage,
      status: 'Eligible for examination',
      condonationFee: null,
      detail: `${paperType} attendance meets the 75% threshold.`,
      tone: 'success',
    };
  }
  if (percentage >= 65) {
    return {
      percentage,
      status: 'Condonation required (₹250)',
      condonationFee: 250,
      detail: `₹250 condonation required separately for this ${paperType} paper (65–74%).`,
      tone: 'warning',
    };
  }
  if (percentage >= 50) {
    return {
      percentage,
      status: 'Restricted from current regular exam',
      condonationFee: null,
      detail: `50–64%: Cannot sit current regular examination; may progress and take missed papers in the next examination cycle subject to prescribed condonation.`,
      tone: 'warning',
    };
  }
  return {
    percentage,
    status: 'Detained / Semester Repeat',
    condonationFee: null,
    detail: `Below 50%: Detained and semester repeat subject to University permission.`,
    tone: 'danger',
  };
}

export function getTimetableStatus(eventDate: string, startTime: string, endTime: string): 'Upcoming' | 'Ongoing' | 'Completed' {
  const nowMs = Date.now();
  const startMs = toKolkataEpochMs(eventDate, startTime);
  const endMs = toKolkataEpochMs(eventDate, endTime);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'Upcoming';
  if (nowMs < startMs) return 'Upcoming';
  if (nowMs >= startMs && nowMs <= endMs) return 'Ongoing';
  return 'Completed';
}

export interface ActivityLogItem {
  id: number;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  module: string;
  recordId: string | null;
  details: string | null;
  createdAt: string;
}

export interface EventApprovalHistoryEntry {
  actorName: string;
  actorRole: string;
  status: string;
  note: string;
  changedAt: string;
}

export type RegistrationQuestionType =
  | 'short_answer'
  | 'long_answer'
  | 'dropdown'
  | 'multiple_choice'
  | 'checkboxes'
  | 'file_upload'
  | 'image_upload'
  | 'url'
  | 'date'
  | 'number';

export interface RegistrationQuestionValidation {
  minLength?: number | null;
  maxLength?: number | null;
  min?: number | null;
  max?: number | null;
  allowedFileTypes?: string[];
  maxFileSizeMb?: number | null;
}

export interface RegistrationFormQuestion {
  id: string;
  title: string;
  description?: string;
  type: RegistrationQuestionType;
  required: boolean;
  options?: string[];
  validation?: RegistrationQuestionValidation;
}

export interface EventRegistrationFormConfig {
  id: string;
  eventId: string;
  formTitle: string;
  formDescription: string;
  formInstructions: string;
  formStatus: 'Draft' | 'Published' | 'Closed';
  openDate: string | null;
  closeDate: string | null;
  registrationMode: 'Individual' | 'Team' | 'Both';
  maxTeamSize: number;
  questions: RegistrationFormQuestion[];
  updatedAt: string;
}

export interface EventRegistrationFormSummary {
  exists: boolean;
  formStatus: 'Draft' | 'Published' | 'Closed' | null;
  formTitle: string | null;
  openDate: string | null;
  closeDate: string | null;
  questionCount: number;
}

export interface RegistrationAnswerEntry {
  questionId: string;
  questionTitle: string;
  answerType: RegistrationQuestionType;
  value: string | string[] | AttachmentItem | null;
}

export interface EventRegistrationItem {
  id: string;
  eventId: string;
  formId?: string | null;
  registrationType: 'Individual' | 'Team';
  teamName: string | null;
  participantUserId: string | null;
  participantName: string;
  participantCode: string | null;
  department: string | null;
  classSection: string | null;
  teamMembers: Array<{ name: string; rollNumber?: string; department?: string }>;
  responses?: RegistrationAnswerEntry[];
  qrToken: string;
  status: 'Registered' | 'Checked In' | 'Cancelled';
  attendedAt: string | null;
  attendanceRecordedByName: string | null;
  certificateCode: string | null;
  certificateIssuedAt: string | null;
  createdAt: string;
}

export interface EventFeedbackItem {
  id: string;
  eventId: string;
  participantUserId: string;
  participantName: string;
  rating: number;
  comments: string;
  createdAt: string;
}

export interface CampusEventInfoItem {
  id: string;
  category: 'Events' | 'General Information';
  announcementType: string;
  title: string;
  eventName: string | null;
  description: string;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  eligibility: string | null;
  targetAudience: string | null;
  attachments: AttachmentItem[];
  links: string[];
  publisherId: string;
  publisherName: string;
  publisherRole: string;
  createdAt: string;
  publicationStatus?: 'Published' | 'Unpublished';
  publishedAt?: string | null;
  unpublishedAt?: string | null;
  unpublishedByName?: string | null;
  eventStatus?: 'Active' | 'Cancelled';
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string | null;
  approvalStatus: 'Pending Approval' | 'Approved' | 'Rejected';
  approvedByName?: string | null;
  approvedAt?: string | null;
  approvalNote?: string | null;
  approvalHistory?: EventApprovalHistoryEntry[];
  hallId?: string | null;
  hallName?: string | null;
  hallCapacityLabel?: string | null;
  hallBookingId?: string | null;
  hallBookingStatus?: string | null;
  registrationMode?: 'Individual' | 'Team' | 'Both';
  maxTeamSize?: number;
  registrationDeadline?: string | null;
  scheduleNotes?: string | null;
  registrationFormSummary?: EventRegistrationFormSummary;
  registrationCount?: number;
  attendedCount?: number;
  feedbackCount?: number;
  myRegistration?: EventRegistrationItem | null;
  myFeedbackSubmitted?: boolean;
}

export interface ComplaintActionHistory {
  actorName: string;
  actorRole: string;
  status: string;
  note: string;
  changedAt: string;
}

export interface ComplaintResolutionUpdate {
  actionTaken: string;
  description: string;
  resolutionDate: string;
  actorName: string;
  actorRole: string;
  recordedAt: string;
}

export type ComplaintPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export interface ComplaintFeedbackItem {
  id: string;
  referenceId: string;
  submissionType: 'Complaint' | 'Feedback';
  category: string;
  description: string;
  privacy: 'Anonymous' | 'Confidential' | 'Standard';
  submitterId: string | null;
  submitterName: string | null;
  submitterRole: string | null;
  department: string | null;
  photoUrl: string | null;
  photoName: string | null;
  status: string;
  priority: ComplaintPriority;
  assignedDepartment: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  assignedByName: string | null;
  assignedAt: string | null;
  resolutionSummary: string | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  resolutionUpdates: ComplaintResolutionUpdate[];
  history: ComplaintActionHistory[];
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintReportResponse {
  total: number;
  pendingCount: number;
  resolvedCount: number;
  byCategory: Array<{ category: string; count: number; resolved: number; pending: number }>;
  byDepartment: Array<{ department: string; count: number; resolved: number; pending: number }>;
  byPriority: Array<{ priority: string; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
  resolutionTrends: Array<{ period: string; submitted: number; resolved: number }>;
}

export interface LostFoundItem {
  id: string;
  recordCode: string;
  itemName: string;
  itemDescription: string;
  classification: 'Lost' | 'Found';
  photoUrl: string | null;
  photoName: string | null;
  eventDate: string;
  approxTime: string | null;
  location: string;
  contactInfo: string;
  submitterId: string;
  submitterName: string;
  status: string;
  history: Array<{ actorName: string; status: string; note: string; changedAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export type LibraryCopyStatus = 'Available' | 'Issued' | 'Damaged' | 'Lost';

export interface LibraryCopyItem {
  id: string;
  bookId: string;
  copyCode: string;
  status: LibraryCopyStatus;
  shelfLocation: string | null;
  conditionNotes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryBookItem {
  id: string;
  title: string;
  author: string;
  category: string;
  isbn: string | null;
  language: string;
  subject: string | null;
  department: string | null;
  programmeType: string;
  keywords: string | null;
  description: string | null;
  isDemo: boolean;
  totalCopies: number;
  issuedCopies: number;
  lostDamagedCopies: number;
  availableCopies: number;
  copyCodes: string[];
  copies?: LibraryCopyItem[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryTransactionItem {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookCategory?: string;
  bookLanguage?: string;
  copyId: string | null;
  copyCode: string | null;
  borrowerUserId: string;
  borrowerName: string;
  borrowerCode: string | null;
  issueDate: string;
  dueDate: string;
  returnDate: string | null;
  status: 'Issued' | 'Returned' | 'Overdue' | 'Lost' | 'Damaged';
  isOverdue?: boolean;
  overdueDays?: number;
  isDueSoon?: boolean;
  daysUntilDue?: number;
  renewCount?: number;
  lastRenewedAt?: string | null;
  returnCondition?: string | null;
  conditionNotes?: string | null;
  issuedByName: string;
  returnedToName: string | null;
}

export interface LibraryReservationItem {
  id: string;
  bookId: string;
  bookTitle: string;
  requesterUserId: string;
  requesterName: string;
  requesterCode?: string | null;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Fulfilled' | 'Cancelled';
  createdAt: string;
  updatedAt?: string;
}

export interface LibraryReportSummary {
  totalTitles: number;
  totalCopies: number;
  availableCopies: number;
  issuedCopies: number;
  lostDamagedCopies: number;
  activeTransactions: number;
  overdueCount: number;
  dueSoonCount: number;
  pendingReservations: number;
  byCategory: Array<{ category: string; titles: number; totalCopies: number; availableCopies: number }>;
  byLanguage: Array<{ language: string; titles: number; totalCopies: number; availableCopies: number }>;
  byDepartment: Array<{ department: string; titles: number; totalCopies: number }>;
}

export interface HostelRoomItem {
  id: string;
  roomNumber: string;
  blockOrWing: string | null;
  capacity: number | null;
  occupiedCount: number;
  isAvailable: boolean;
  notes: string | null;
  updatedAt: string;
}

export interface HostelStudentRecord {
  rosterId: string;
  userId: string | null;
  fullName: string;
  rollNumber: string | null;
  department: string | null;
  academicYear: string | null;
  classSection: string | null;
  roomNumber: string | null;
  isHostelResident: boolean;
}

export interface HostelEntryExitItem {
  id: string;
  studentUserId: string;
  studentName: string;
  rollNumber: string | null;
  leavingDate: string;
  leavingTime: string;
  purpose: string;
  goingWithFamily: boolean;
  expectedReturnDate: string;
  expectedReturnTime: string;
  actualReturnDate: string | null;
  actualReturnTime: string | null;
  status: 'Out' | 'Returned' | 'Pending';
  recordedByName: string;
  returnRecordedByName: string | null;
  createdAt: string;
}

