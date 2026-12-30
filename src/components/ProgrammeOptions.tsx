import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  DEFAULT_PROGRAMME_CONFIGS,
  getProgrammesForCategory,
  getSectionsForProgramme,
  getSubjectsForProgramme,
  isValidAcademicCategory,
  type AcademicConfigMap,
} from '../shared/academicConfig';
import { ACADEMIC_CATEGORIES, PROGRAMMES_BY_CATEGORY } from '../shared/types';

let cachedConfigs: AcademicConfigMap = { ...DEFAULT_PROGRAMME_CONFIGS };
let hasLoadedRemoteConfigs = false;
const listeners = new Set<(cfg: AcademicConfigMap) => void>();

export function notifyAcademicConfigUpdated(nextConfigs: AcademicConfigMap) {
  cachedConfigs = { ...DEFAULT_PROGRAMME_CONFIGS, ...nextConfigs };
  hasLoadedRemoteConfigs = true;
  listeners.forEach((fn) => fn(cachedConfigs));
}

export function useAcademicConfigs(): {
  configs: AcademicConfigMap;
  refreshConfigs: () => Promise<void>;
} {
  const [configs, setConfigs] = useState<AcademicConfigMap>(cachedConfigs);

  async function refreshConfigs() {
    try {
      const res = await apiFetch<{ configs: AcademicConfigMap }>('/api/academic-config');
      if (res?.configs) {
        notifyAcademicConfigUpdated(res.configs);
      }
    } catch {
      // Fallback safely to default pre-seeded BCA config
    }
  }

  useEffect(() => {
    const listener = (next: AcademicConfigMap) => setConfigs(next);
    listeners.add(listener);
    if (!hasLoadedRemoteConfigs) {
      refreshConfigs();
    }
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return { configs, refreshConfigs };
}

interface ProgrammeOptionsProps {
  includeAdministration?: boolean;
  categoryFilter?: string;
  encodeCategoryValue?: boolean;
  includeLegacyValue?: string | null;
}

/**
 * Renders ONLY programmes for the explicitly selected categoryFilter.
 * Never renders all 63 programmes unfiltered in one dropdown.
 */
export function ProgrammeOptions({
  includeAdministration = false,
  categoryFilter = '',
  encodeCategoryValue = false,
  includeLegacyValue = null,
}: ProgrammeOptionsProps) {
  const allMasterNames = new Set(ACADEMIC_CATEGORIES.flatMap((cat) => PROGRAMMES_BY_CATEGORY[cat]));
  const showLegacy =
    Boolean(includeLegacyValue) &&
    includeLegacyValue !== 'ALL' &&
    includeLegacyValue !== 'Administration' &&
    !allMasterNames.has(includeLegacyValue!) &&
    !includeLegacyValue!.includes('::');

  const validCategory = isValidAcademicCategory(categoryFilter) ? categoryFilter : null;

  return (
    <>
      {showLegacy && (
        <option value={includeLegacyValue!}>{includeLegacyValue} (Existing Record)</option>
      )}
      {validCategory &&
        PROGRAMMES_BY_CATEGORY[validCategory].map((prog) => {
          const val = encodeCategoryValue ? `${validCategory}::${prog}` : prog;
          return (
            <option key={`${validCategory}::${prog}`} value={val}>
              {prog}
            </option>
          );
        })}
      {includeAdministration && categoryFilter === 'Administration' && (
        <option value="Administration">Administration</option>
      )}
    </>
  );
}

const BASE_SELECT_CLASS =
  'w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60 disabled:cursor-not-allowed';

export function AcademicCategorySelect({
  value,
  onChange,
  mode = 'form',
  includeAdministration = false,
  disabled = false,
  required = false,
  ariaLabel = 'Programme Category',
  className = BASE_SELECT_CLASS,
}: {
  value: string;
  onChange: (nextCategory: string) => void;
  mode?: 'form' | 'filter';
  includeAdministration?: boolean;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      required={required}
      className={className}
    >
      {mode === 'filter' ? (
        <option value="ALL">All Academic Categories</option>
      ) : (
        <option value="">Select programme category</option>
      )}
      {ACADEMIC_CATEGORIES.map((cat) => (
        <option key={cat} value={cat}>
          {cat}
        </option>
      ))}
      {includeAdministration && <option value="Administration">Administration (Non-Academic)</option>}
    </select>
  );
}

export function ProgrammeSelect({
  category,
  value,
  onChange,
  mode = 'form',
  encodeCategoryValue = false,
  includeLegacyValue = null,
  disabled = false,
  required = false,
  ariaLabel = 'Programme',
  className = BASE_SELECT_CLASS,
}: {
  category: string;
  value: string;
  onChange: (nextProgramme: string) => void;
  mode?: 'form' | 'filter';
  encodeCategoryValue?: boolean;
  includeLegacyValue?: string | null;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const isAdminScope = category === 'Administration';
  const hasCategory = isValidAcademicCategory(category);
  const programmes = hasCategory ? getProgrammesForCategory(category) : [];
  const allMasterNames = new Set(ACADEMIC_CATEGORIES.flatMap((c) => PROGRAMMES_BY_CATEGORY[c]));
  const isLegacy =
    Boolean(includeLegacyValue) &&
    includeLegacyValue !== 'ALL' &&
    includeLegacyValue !== 'Administration' &&
    !allMasterNames.has(includeLegacyValue!) &&
    !includeLegacyValue!.includes('::');

  const isDisabled = disabled || isAdminScope || (!hasCategory && !isLegacy);

  return (
    <select
      aria-label={ariaLabel}
      value={isAdminScope ? 'Administration' : value}
      onChange={(e) => onChange(e.target.value)}
      disabled={isDisabled}
      required={required && !isAdminScope}
      className={className}
    >
      {isAdminScope ? (
        <option value="Administration">Administration</option>
      ) : !hasCategory ? (
        <>
          <option value={mode === 'filter' ? 'ALL' : ''}>Select a programme category first</option>
          {isLegacy && (
            <option value={includeLegacyValue!}>{includeLegacyValue} (Existing Record)</option>
          )}
        </>
      ) : (
        <>
          {mode === 'filter' ? (
            <option value="ALL">All Programmes in {category}</option>
          ) : (
            <option value="">Select programme</option>
          )}
          {programmes.map((prog) => {
            const val = encodeCategoryValue ? `${category}::${prog}` : prog;
            return (
              <option key={`${category}::${prog}`} value={val}>
                {prog}
              </option>
            );
          })}
          {isLegacy && (
            <option value={includeLegacyValue!}>{includeLegacyValue} (Existing Record)</option>
          )}
        </>
      )}
    </select>
  );
}

export function SectionSelect({
  category,
  programme,
  value,
  onChange,
  configs,
  mode = 'form',
  disabled = false,
  required = false,
  ariaLabel = 'Section',
  className = BASE_SELECT_CLASS,
}: {
  category: string;
  programme: string;
  value: string;
  onChange: (nextSection: string) => void;
  configs: AcademicConfigMap;
  mode?: 'form' | 'filter';
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const cleanProg = programme.includes('::') ? programme.split('::').slice(1).join('::') : programme;
  const hasProgramme =
    isValidAcademicCategory(category) && Boolean(cleanProg) && cleanProg !== 'ALL' && cleanProg !== 'Administration';
  const sections = hasProgramme ? getSectionsForProgramme(category, cleanProg, configs) : [];
  const isDisabled = disabled || !hasProgramme || sections.length === 0;

  return (
    <select
      aria-label={ariaLabel}
      value={hasProgramme && sections.length > 0 ? value : mode === 'filter' ? 'ALL' : ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={isDisabled}
      required={required && hasProgramme && sections.length > 0}
      className={className}
    >
      {!hasProgramme ? (
        <option value={mode === 'filter' ? 'ALL' : ''}>Select a programme first</option>
      ) : sections.length === 0 ? (
        <option value={mode === 'filter' ? 'ALL' : ''}>No sections configured for this programme.</option>
      ) : (
        <>
          {mode === 'filter' ? (
            <option value="ALL">All Sections</option>
          ) : (
            <option value="">Select section</option>
          )}
          {sections.map((sec) => (
            <option key={sec} value={sec}>
              {sec}
            </option>
          ))}
        </>
      )}
    </select>
  );
}

export function SubjectSelect({
  category,
  programme,
  value,
  onChange,
  configs,
  mode = 'form',
  disabled = false,
  required = false,
  ariaLabel = 'Subject',
  className = BASE_SELECT_CLASS,
}: {
  category: string;
  programme: string;
  value: string;
  onChange: (nextSubject: string) => void;
  configs: AcademicConfigMap;
  mode?: 'form' | 'filter';
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const cleanProg = programme.includes('::') ? programme.split('::').slice(1).join('::') : programme;
  const hasProgramme =
    isValidAcademicCategory(category) && Boolean(cleanProg) && cleanProg !== 'ALL' && cleanProg !== 'Administration';
  const subjects = hasProgramme ? getSubjectsForProgramme(category, cleanProg, configs) : [];
  const isDisabled = disabled || !hasProgramme || subjects.length === 0;

  return (
    <select
      aria-label={ariaLabel}
      value={hasProgramme && subjects.length > 0 ? value : mode === 'filter' ? 'ALL' : ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={isDisabled}
      required={required && hasProgramme && subjects.length > 0}
      className={className}
    >
      {!hasProgramme ? (
        <option value={mode === 'filter' ? 'ALL' : ''}>Select a programme first</option>
      ) : subjects.length === 0 ? (
        <option value={mode === 'filter' ? 'ALL' : ''}>No subjects configured for this programme.</option>
      ) : (
        <>
          {mode === 'filter' ? (
            <option value="ALL">All Subjects</option>
          ) : (
            <option value="">Select subject</option>
          )}
          {subjects.map((subj) => (
            <option key={subj} value={subj}>
              {subj}
            </option>
          ))}
        </>
      )}
    </select>
  );
}
