import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  DEFAULT_PROGRAMME_CONFIGS,
  getProgrammesForCategory,
  getSectionsForProgramme,
  getStaffDepartmentScope,
  getSubjectsForProgramme,
  isValidAcademicCategory,
  type AcademicConfigMap,
  type DepartmentScope,
  type DepartmentScopeUser,
} from '../shared/academicConfig';
import { ACADEMIC_CATEGORIES, PROGRAMMES_BY_CATEGORY, type AcademicCategory } from '../shared/types';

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

const StaffScopeContext = createContext<DepartmentScopeUser | null>(null);

export function StaffScopeProvider({
  user,
  children,
}: {
  user: DepartmentScopeUser | null;
  children: React.ReactNode;
}) {
  return <StaffScopeContext.Provider value={user}>{children}</StaffScopeContext.Provider>;
}

export function useStaffDepartmentScope(overrideUser?: DepartmentScopeUser | null): DepartmentScope {
  const ctxUser = useContext(StaffScopeContext);
  const { configs } = useAcademicConfigs();
  const effectiveUser = overrideUser !== undefined ? overrideUser : ctxUser;
  return useMemo(() => getStaffDepartmentScope(effectiveUser, configs), [
    effectiveUser?.baseRole,
    effectiveUser?.department,
    effectiveUser?.programme,
    effectiveUser?.academicCategory,
    configs,
  ]);
}

interface ProgrammeOptionsProps {
  includeAdministration?: boolean;
  categoryFilter?: string;
  encodeCategoryValue?: boolean;
  includeLegacyValue?: string | null;
  ignoreStaffScope?: boolean;
}

/**
 * Renders ONLY programmes for the explicitly selected categoryFilter and the
 * authenticated staff member's authorised department scope.
 */
export function ProgrammeOptions({
  includeAdministration = false,
  categoryFilter = '',
  encodeCategoryValue = false,
  includeLegacyValue = null,
  ignoreStaffScope = false,
}: ProgrammeOptionsProps) {
  const scope = useStaffDepartmentScope();
  const allMasterNames = new Set(ACADEMIC_CATEGORIES.flatMap((cat) => PROGRAMMES_BY_CATEGORY[cat]));
  const validCategory = isValidAcademicCategory(categoryFilter) ? categoryFilter : null;

  const allowedForCategory = validCategory
    ? (ignoreStaffScope || !scope.isRestricted
        ? PROGRAMMES_BY_CATEGORY[validCategory]
        : (scope.allowedProgrammesByCategory[validCategory] ?? []))
    : [];

  const allowAdminOption =
    includeAdministration &&
    categoryFilter === 'Administration' &&
    (ignoreStaffScope || !scope.isRestricted || scope.allowAdministration);

  const showLegacy =
    (ignoreStaffScope || !scope.isRestricted) &&
    Boolean(includeLegacyValue) &&
    includeLegacyValue !== 'ALL' &&
    includeLegacyValue !== 'Administration' &&
    !allMasterNames.has(includeLegacyValue!) &&
    !includeLegacyValue!.includes('::');

  return (
    <>
      {showLegacy && (
        <option value={includeLegacyValue!}>{includeLegacyValue} (Existing Record)</option>
      )}
      {validCategory &&
        allowedForCategory.map((prog) => {
          const val = encodeCategoryValue ? `${validCategory}::${prog}` : prog;
          return (
            <option key={`${validCategory}::${prog}`} value={val}>
              {prog}
            </option>
          );
        })}
      {allowAdminOption && <option value="Administration">Administration</option>}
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
  ignoreStaffScope = false,
  ariaLabel = 'Programme Category',
  className = BASE_SELECT_CLASS,
}: {
  value: string;
  onChange: (nextCategory: string) => void;
  mode?: 'form' | 'filter';
  includeAdministration?: boolean;
  disabled?: boolean;
  required?: boolean;
  ignoreStaffScope?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const scope = useStaffDepartmentScope();
  const isRestricted = !ignoreStaffScope && scope.isRestricted;
  const visibleCategories: readonly AcademicCategory[] = isRestricted
    ? scope.allowedCategories
    : ACADEMIC_CATEGORIES;
  const showAdminOption = includeAdministration && (!isRestricted || scope.allowAdministration);
  const totalOptions = visibleCategories.length + (showAdminOption ? 1 : 0);
  const hasNoOptions = isRestricted && totalOptions === 0;
  const showPlaceholder = mode === 'filter' ? totalOptions > 1 : totalOptions !== 1;

  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled || hasNoOptions}
      required={required}
      className={className}
    >
      {hasNoOptions ? (
        <option value="">No academic categories authorised for {scope.assignedDepartment}</option>
      ) : (
        <>
          {showPlaceholder &&
            (mode === 'filter' ? (
              <option value="ALL">
                {isRestricted ? `All Authorised Categories (${scope.assignedDepartment})` : 'All Academic Categories'}
              </option>
            ) : (
              <option value="">Select programme category</option>
            ))}
          {visibleCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
          {showAdminOption && <option value="Administration">Administration (Non-Academic)</option>}
        </>
      )}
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
  ignoreStaffScope = false,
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
  ignoreStaffScope?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const scope = useStaffDepartmentScope();
  const isRestricted = !ignoreStaffScope && scope.isRestricted;
  const isAdminScope = category === 'Administration' && (!isRestricted || scope.allowAdministration);
  const hasCategory = isValidAcademicCategory(category);
  const programmes = hasCategory
    ? (isRestricted
        ? (scope.allowedProgrammesByCategory[category] ?? [])
        : getProgrammesForCategory(category))
    : [];
  const allMasterNames = new Set(ACADEMIC_CATEGORIES.flatMap((c) => PROGRAMMES_BY_CATEGORY[c]));
  const isLegacy =
    !isRestricted &&
    Boolean(includeLegacyValue) &&
    includeLegacyValue !== 'ALL' &&
    includeLegacyValue !== 'Administration' &&
    !allMasterNames.has(includeLegacyValue!) &&
    !includeLegacyValue!.includes('::');

  const isDisabled = disabled || isAdminScope || (!hasCategory && !isLegacy) || (isRestricted && hasCategory && programmes.length === 0);
  const showPlaceholder = mode === 'filter' ? programmes.length > 1 : programmes.length !== 1;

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
          <option value={mode === 'filter' ? 'ALL' : ''}>
            {isRestricted && scope.allowedCategories.length === 0
              ? `Restricted to ${scope.assignedDepartment}`
              : 'Select a programme category first'}
          </option>
          {isLegacy && (
            <option value={includeLegacyValue!}>{includeLegacyValue} (Existing Record)</option>
          )}
        </>
      ) : programmes.length === 0 ? (
        <option value={mode === 'filter' ? 'ALL' : ''}>
          No programmes authorised in {category}
        </option>
      ) : (
        <>
          {showPlaceholder &&
            (mode === 'filter' ? (
              <option value="ALL">All Programmes in {category}</option>
            ) : (
              <option value="">Select programme</option>
            ))}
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
