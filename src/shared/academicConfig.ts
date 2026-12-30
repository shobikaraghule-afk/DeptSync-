import {
  ACADEMIC_CATEGORIES,
  PROGRAMMES_BY_CATEGORY,
  inferProgrammeCategory,
  normalizeProgrammeKey,
  programmeMatches,
  type AcademicCategory,
} from './types.ts';

export interface ProgrammeAcademicConfig {
  academicCategory: AcademicCategory;
  programme: string;
  sections: string[];
  subjects: string[];
}

export type AcademicConfigMap = Record<string, { sections: string[]; subjects: string[] }>;

export function makeProgrammeConfigKey(academicCategory: string, programme: string): string {
  return `${academicCategory.trim()}::${normalizeProgrammeKey(programme)}`;
}

// Only B.C.A (UG Self-Finance) is pre-configured here with its confirmed sections (A, B, C, D)
// and its confirmed subjects (plus existing persisted BCA demo subjects).
// All other 62 programmes start unconfigured (empty arrays) until configured by Super Admin.
export const DEFAULT_BCA_SECTIONS = ['A', 'B', 'C', 'D'] as const;
export const DEFAULT_BCA_SUBJECTS = [
  'RDBMS',
  'Python',
  'Cloud Computing',
  'Machine Learning',
  'Java',
  'Cybersecurity',
  'Software Engineering',
  'Data Structures',
  'Database Management Systems',
  'Web Technology Lab',
  'DBMS Lab',
] as const;

export const DEFAULT_PROGRAMME_CONFIGS: AcademicConfigMap = {
  [makeProgrammeConfigKey('UG Self-Finance', 'B.C.A')]: {
    sections: [...DEFAULT_BCA_SECTIONS],
    subjects: [...DEFAULT_BCA_SUBJECTS],
  },
};

export function isValidAcademicCategory(cat: string | null | undefined): cat is AcademicCategory {
  return Boolean(cat && (ACADEMIC_CATEGORIES as readonly string[]).includes(cat));
}

export function getProgrammesForCategory(academicCategory: string | null | undefined): readonly string[] {
  if (!isValidAcademicCategory(academicCategory)) return [];
  return PROGRAMMES_BY_CATEGORY[academicCategory];
}

export function isProgrammeInCategory(
  academicCategory: string | null | undefined,
  programme: string | null | undefined
): boolean {
  if (!isValidAcademicCategory(academicCategory) || !programme) return false;
  const norm = normalizeProgrammeKey(programme);
  return (PROGRAMMES_BY_CATEGORY[academicCategory] as readonly string[]).some(
    (p) => normalizeProgrammeKey(p) === norm
  );
}

export function resolveCategoryAndProgramme(
  rawDeptOrProg: string | null | undefined,
  explicitCategory?: string | null | undefined
): { academicCategory: string; programme: string } {
  const raw = (rawDeptOrProg ?? '').trim();
  if (!raw || raw === 'ALL') {
    return {
      academicCategory: isValidAcademicCategory(explicitCategory) ? explicitCategory : '',
      programme: '',
    };
  }
  if (raw === 'Administration') {
    return { academicCategory: 'Administration', programme: 'Administration' };
  }
  if (raw.includes('::')) {
    const [catPart, ...progParts] = raw.split('::');
    const progPart = normalizeProgrammeKey(progParts.join('::'));
    const cat = isValidAcademicCategory(catPart)
      ? catPart
      : (inferProgrammeCategory(progPart) ?? '');
    return { academicCategory: cat, programme: progPart };
  }
  const normProg = normalizeProgrammeKey(raw);
  const cleanExplicit = (explicitCategory ?? '').trim();
  if (cleanExplicit) {
    return {
      academicCategory: cleanExplicit,
      programme: normProg,
    };
  }
  const inferred = inferProgrammeCategory(normProg);
  return {
    academicCategory: inferred ?? '',
    programme: inferred ? normProg : raw,
  };
}

export function getSectionsForProgramme(
  academicCategory: string | null | undefined,
  programme: string | null | undefined,
  configs: AcademicConfigMap = DEFAULT_PROGRAMME_CONFIGS
): string[] {
  if (!isValidAcademicCategory(academicCategory) || !programme || !isProgrammeInCategory(academicCategory, programme)) {
    return [];
  }
  const key = makeProgrammeConfigKey(academicCategory, programme);
  const entry = configs[key] ?? DEFAULT_PROGRAMME_CONFIGS[key];
  return entry ? [...entry.sections] : [];
}

export function getSubjectsForProgramme(
  academicCategory: string | null | undefined,
  programme: string | null | undefined,
  configs: AcademicConfigMap = DEFAULT_PROGRAMME_CONFIGS
): string[] {
  if (!isValidAcademicCategory(academicCategory) || !programme || !isProgrammeInCategory(academicCategory, programme)) {
    return [];
  }
  const key = makeProgrammeConfigKey(academicCategory, programme);
  const entry = configs[key] ?? DEFAULT_PROGRAMME_CONFIGS[key];
  return entry ? [...entry.subjects] : [];
}

export function normalizeSectionCode(sectionValue: string | null | undefined): string {
  const clean = (sectionValue ?? '').trim();
  if (!clean) return '';
  if (clean.includes('/')) {
    const parts = clean.split('/');
    return parts[parts.length - 1].trim();
  }
  return clean;
}

export function formatStoredClassSection(
  programme: string | null | undefined,
  section: string | null | undefined
): string {
  const sec = normalizeSectionCode(section);
  if (!sec) return '';
  const normProg = normalizeProgrammeKey(programme);
  if (!normProg || normProg === 'Administration') return sec;
  const prefix = normProg === 'B.C.A' ? 'BCA' : normProg;
  return `${prefix}/${sec}`;
}

export function sectionMatches(
  storedSection: string | null | undefined,
  selectedSection: string | null | undefined,
  programme?: string | null | undefined
): boolean {
  const storedRaw = (storedSection ?? '').trim();
  const selectedRaw = (selectedSection ?? '').trim();
  if (!storedRaw || !selectedRaw) return false;
  if (storedRaw.toLowerCase() === selectedRaw.toLowerCase()) return true;

  const storedCode = normalizeSectionCode(storedRaw);
  const selectedCode = normalizeSectionCode(selectedRaw);
  if (!storedCode || !selectedCode || storedCode.toLowerCase() !== selectedCode.toLowerCase()) {
    return false;
  }

  if (programme && storedRaw.includes('/')) {
    const storedProgPrefix = storedRaw.split('/')[0].trim();
    return programmeMatches(storedProgPrefix, programme);
  }
  return true;
}

export function isSectionConfiguredForProgramme(
  academicCategory: string | null | undefined,
  programme: string | null | undefined,
  sectionValue: string | null | undefined,
  configs: AcademicConfigMap = DEFAULT_PROGRAMME_CONFIGS
): boolean {
  const configured = getSectionsForProgramme(academicCategory, programme, configs);
  if (configured.length === 0) return false;
  const code = normalizeSectionCode(sectionValue);
  return configured.some((sec) => normalizeSectionCode(sec).toLowerCase() === code.toLowerCase());
}

export function isSubjectConfiguredForProgramme(
  academicCategory: string | null | undefined,
  programme: string | null | undefined,
  subjectValue: string | null | undefined,
  configs: AcademicConfigMap = DEFAULT_PROGRAMME_CONFIGS
): boolean {
  const configured = getSubjectsForProgramme(academicCategory, programme, configs);
  if (configured.length === 0) return false;
  const clean = (subjectValue ?? '').trim().toLowerCase();
  if (!clean) return false;
  return configured.some((subj) => subj.trim().toLowerCase() === clean);
}

export function validateAcademicSelection(params: {
  academicCategory?: string | null;
  programme?: string | null;
  section?: string | null;
  sections?: string[] | null;
  subject?: string | null;
  subjects?: string[] | null;
  requireSection?: boolean;
  requireSubject?: boolean;
  allowAdministration?: boolean;
  configs?: AcademicConfigMap;
}): string | null {
  const {
    academicCategory,
    programme,
    section,
    sections,
    subject,
    subjects,
    requireSection = false,
    requireSubject = false,
    allowAdministration = false,
    configs = DEFAULT_PROGRAMME_CONFIGS,
  } = params;

  const cleanProg = (programme ?? '').trim();
  const cleanCat = (academicCategory ?? '').trim();

  if (allowAdministration && cleanProg === 'Administration') {
    return null;
  }

  if (!cleanCat) {
    return 'Please select an academic programme category first.';
  }
  if (!isValidAcademicCategory(cleanCat)) {
    return `Invalid programme category "${cleanCat}".`;
  }
  if (!cleanProg) {
    return 'Please select a programme within the chosen category.';
  }
  if (!isProgrammeInCategory(cleanCat, cleanProg)) {
    return `Programme "${cleanProg}" does not belong to category "${cleanCat}".`;
  }

  const configuredSections = getSectionsForProgramme(cleanCat, cleanProg, configs);
  const configuredSubjects = getSubjectsForProgramme(cleanCat, cleanProg, configs);

  const checkSections = sections ?? (section ? [section] : []);
  if (requireSection && checkSections.length === 0) {
    return configuredSections.length === 0
      ? `No sections are configured for ${cleanProg}.`
      : `Please select a valid section for ${cleanProg}.`;
  }
  for (const sec of checkSections) {
    if (!sec || !sec.trim()) continue;
    if (configuredSections.length === 0) {
      return `No sections configured for ${cleanProg}. Section "${sec}" cannot be assigned.`;
    }
    if (!isSectionConfiguredForProgramme(cleanCat, cleanProg, sec, configs)) {
      return `Section "${sec}" is not valid for ${cleanProg}. Available sections: ${configuredSections.join(', ')}.`;
    }
  }

  const checkSubjects = subjects ?? (subject ? [subject] : []);
  if (requireSubject && checkSubjects.length === 0) {
    return configuredSubjects.length === 0
      ? `No subjects configured for ${cleanProg}.`
      : `Please select a valid subject for ${cleanProg}.`;
  }
  for (const subj of checkSubjects) {
    if (!subj || !subj.trim()) continue;
    if (configuredSubjects.length === 0) {
      return `No subjects configured for ${cleanProg}. Subject "${subj}" cannot be assigned.`;
    }
    if (!isSubjectConfiguredForProgramme(cleanCat, cleanProg, subj, configs)) {
      return `Subject "${subj}" is not configured for ${cleanProg}.`;
    }
  }

  return null;
}

export function listUnconfiguredProgrammes(configs: AcademicConfigMap = DEFAULT_PROGRAMME_CONFIGS): Array<{
  academicCategory: AcademicCategory;
  programme: string;
  missingSections: boolean;
  missingSubjects: boolean;
}> {
  const result: Array<{
    academicCategory: AcademicCategory;
    programme: string;
    missingSections: boolean;
    missingSubjects: boolean;
  }> = [];
  for (const cat of ACADEMIC_CATEGORIES) {
    for (const prog of PROGRAMMES_BY_CATEGORY[cat]) {
      const secs = getSectionsForProgramme(cat, prog, configs);
      const subjs = getSubjectsForProgramme(cat, prog, configs);
      if (secs.length === 0 || subjs.length === 0) {
        result.push({
          academicCategory: cat,
          programme: prog,
          missingSections: secs.length === 0,
          missingSubjects: subjs.length === 0,
        });
      }
    }
  }
  return result;
}

export interface DepartmentScopeUser {
  baseRole: string;
  department?: string | null;
  programme?: string | null;
  academicCategory?: string | null;
}

export interface DepartmentScope {
  isRestricted: boolean;
  assignedDepartment: string | null;
  allowedCategories: AcademicCategory[];
  allowedProgrammesByCategory: Record<string, string[]>;
  allowAdministration: boolean;
}

const GLOBAL_UNRESTRICTED_ROLES = new Set([
  'Super Admin',
  'Campus Administrator',
]);

function tokenizeAcademicText(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[().,/&:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function programmeMatchesDepartmentDynamic(deptRaw: string, progRaw: string): boolean {
  const normDept = normalizeProgrammeKey(deptRaw).toLowerCase();
  const normProg = normalizeProgrammeKey(progRaw).toLowerCase();
  if (!normDept || !normProg) return false;
  if (normDept === normProg) return true;

  const deptTokens = tokenizeAcademicText(deptRaw);
  const progTokens = tokenizeAcademicText(progRaw);
  if (deptTokens.length === 0 || progTokens.length === 0) return false;

  const deptPhrase = deptTokens.join(' ');
  const progPhrase = progTokens.join(' ');

  if (deptTokens.length >= 2) {
    const escaped = deptPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(progPhrase);
  }

  const singleWord = deptTokens[0];
  if (progTokens.includes(singleWord)) return true;

  // Match abbreviated degree stems like B.Com / M.Com against "Commerce"
  const stemMatches = progRaw.toLowerCase().matchAll(/\b[bm]\.?\s*([a-z]{3,})\b/g);
  for (const m of stemMatches) {
    const stem = m[1];
    if (stem.length >= 3 && singleWord.startsWith(stem)) {
      return true;
    }
  }
  return false;
}

/**
 * Dynamically derives the academic categories and programmes an authenticated staff member
 * is permitted to view/select/submit based strictly on their assigned department and the
 * configured master programme list. Zero hardcoded department names or programme lists.
 */
export function getStaffDepartmentScope(
  user: DepartmentScopeUser | null | undefined,
  configs?: AcademicConfigMap
): DepartmentScope {
  const allByCat: Record<string, string[]> = {};
  for (const cat of ACADEMIC_CATEGORIES) {
    allByCat[cat] = [...PROGRAMMES_BY_CATEGORY[cat]];
  }
  const unrestricted: DepartmentScope = {
    isRestricted: false,
    assignedDepartment: null,
    allowedCategories: [...ACADEMIC_CATEGORIES],
    allowedProgrammesByCategory: allByCat,
    allowAdministration: true,
  };

  if (!user) return unrestricted;
  if (GLOBAL_UNRESTRICTED_ROLES.has(user.baseRole)) return unrestricted;

  const rawDept = (user.department ?? '').trim();
  const rawProg = (user.programme ?? '').trim();
  const rawCat = (user.academicCategory ?? '').trim();

  // Campus-wide non-academic roles without an assigned department (e.g. Warden, Librarian, Security, Maintenance)
  if (!rawDept && !rawProg) return unrestricted;

  if (rawDept.toLowerCase() === 'administration' || rawProg.toLowerCase() === 'administration') {
    return {
      isRestricted: true,
      assignedDepartment: 'Administration',
      allowedCategories: [],
      allowedProgrammesByCategory: {},
      allowAdministration: true,
    };
  }

  // If both academicCategory and programme are explicitly assigned on the user profile, lock to that exact pair.
  if (rawCat && rawProg && isValidAcademicCategory(rawCat) && isProgrammeInCategory(rawCat, rawProg)) {
    const canonicalProg = (PROGRAMMES_BY_CATEGORY[rawCat] as readonly string[]).find(
      (p) => normalizeProgrammeKey(p) === normalizeProgrammeKey(rawProg)
    ) ?? normalizeProgrammeKey(rawProg);
    return {
      isRestricted: true,
      assignedDepartment: rawDept || canonicalProg,
      allowedCategories: [rawCat],
      allowedProgrammesByCategory: { [rawCat]: [canonicalProg] },
      allowAdministration: false,
    };
  }

  // Collect all candidate (category, programme) pairs from master list + any dynamic config entries
  const candidatesByCat = new Map<AcademicCategory, string[]>();
  const seenKey = new Set<string>();
  const addCandidate = (cat: AcademicCategory, prog: string) => {
    const key = `${cat}::${normalizeProgrammeKey(prog).toLowerCase()}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    const list = candidatesByCat.get(cat) ?? [];
    list.push(prog);
    candidatesByCat.set(cat, list);
  };

  for (const cat of ACADEMIC_CATEGORIES) {
    for (const prog of PROGRAMMES_BY_CATEGORY[cat]) {
      addCandidate(cat, prog);
    }
  }
  if (configs) {
    for (const key of Object.keys(configs)) {
      if (!key.includes('::')) continue;
      const [cPart, ...pParts] = key.split('::');
      if (isValidAcademicCategory(cPart)) {
        const pName = pParts.join('::').trim();
        if (pName) addCandidate(cPart, pName);
      }
    }
  }

  const targetDept = rawDept || rawProg;
  const allowedProgrammesByCategory: Record<string, string[]> = {};
  const allowedCategories: AcademicCategory[] = [];

  for (const cat of ACADEMIC_CATEGORIES) {
    const matched = (candidatesByCat.get(cat) ?? []).filter((prog) =>
      programmeMatchesDepartmentDynamic(targetDept, prog)
    );
    if (matched.length > 0) {
      allowedCategories.push(cat);
      allowedProgrammesByCategory[cat] = matched;
    }
  }

  return {
    isRestricted: true,
    assignedDepartment: targetDept,
    allowedCategories,
    allowedProgrammesByCategory,
    allowAdministration: false,
  };
}

/**
 * Checks whether a requested academic category / programme / department is permitted for the given user.
 * Returns null when allowed, or a clear error message when forbidden (use HTTP 403 on backend).
 */
export function validateStaffDepartmentAccess(params: {
  user: DepartmentScopeUser | null | undefined;
  academicCategory?: string | null;
  programme?: string | null;
  allowAdministration?: boolean;
  configs?: AcademicConfigMap;
}): string | null {
  const { user, academicCategory, programme, allowAdministration = false, configs } = params;
  const scope = getStaffDepartmentScope(user, configs);
  if (!scope.isRestricted) return null;

  const cleanCat = (academicCategory ?? '').trim();
  const cleanProg = (programme ?? '').trim();

  if (cleanCat === 'Administration' || cleanProg === 'Administration') {
    if (allowAdministration && scope.allowAdministration) return null;
    return `You are not authorised to select Administration records. Assigned department: ${scope.assignedDepartment}.`;
  }

  if (scope.allowedCategories.length === 0) {
    return scope.allowAdministration
      ? `Your account (${scope.assignedDepartment}) is restricted to Administration and cannot access academic programmes or categories.`
      : `No authorised programmes are configured for your assigned department (${scope.assignedDepartment}).`;
  }

  if (cleanCat && cleanCat !== 'ALL') {
    if (!scope.allowedCategories.includes(cleanCat as AcademicCategory)) {
      return `You are not authorised to access category "${cleanCat}". Permitted categories for ${scope.assignedDepartment}: ${scope.allowedCategories.join(', ')}.`;
    }
  }

  if (cleanProg && cleanProg !== 'ALL') {
    const resolvedProg = cleanProg.includes('::') ? cleanProg.split('::').slice(1).join('::').trim() : cleanProg;
    const normReq = normalizeProgrammeKey(resolvedProg).toLowerCase();

    // Direct match against the staff member's own assigned department alias (e.g. "BCA" <-> "B.C.A")
    if (scope.assignedDepartment && programmeMatchesDepartmentDynamic(scope.assignedDepartment, resolvedProg)) {
      if (cleanCat && cleanCat !== 'ALL') {
        const catProgs = scope.allowedProgrammesByCategory[cleanCat] ?? [];
        if (catProgs.some((p) => normalizeProgrammeKey(p).toLowerCase() === normReq)) {
          return null;
        }
        return `Programme "${resolvedProg}" is not authorised under category "${cleanCat}" for department ${scope.assignedDepartment}.`;
      }
      return null;
    }

    const categoriesToCheck = cleanCat && cleanCat !== 'ALL' ? [cleanCat] : scope.allowedCategories;
    const isPermitted = categoriesToCheck.some((cat) =>
      (scope.allowedProgrammesByCategory[cat] ?? []).some(
        (p) => normalizeProgrammeKey(p).toLowerCase() === normReq
      )
    );
    if (!isPermitted) {
      const permittedSummary = categoriesToCheck
        .flatMap((c) => scope.allowedProgrammesByCategory[c] ?? [])
        .join(', ');
      return `You are not authorised to access programme "${resolvedProg}". Permitted programmes for ${scope.assignedDepartment}: ${permittedSummary || 'None'}.`;
    }
  }

  return null;
}
