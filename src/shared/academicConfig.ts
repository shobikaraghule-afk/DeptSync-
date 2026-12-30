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
