import React, { useEffect, useState } from 'react';
import { Shield, Users, Bell, FileClock, Plus, UserCog, Check, Lock, Save, Upload, QrCode } from 'lucide-react';
import { apiFetch, formatDateTime, uploadFiles } from '../lib/api';
import { QrCodeDisplay } from './QrTools';
import {
  ACADEMIC_YEARS,
  ADDITIONAL_DESIGNATIONS,
  BASE_ROLES,
  MUTUALLY_EXCLUSIVE_DESIGNATIONS,
  type AuditLogItem,
  type AuthUser,
  type NotificationItem,
  type RosterStudent,
} from '../shared/types';
import {
  getSectionsForProgramme,
  getSubjectsForProgramme,
  isValidAcademicCategory,
  listUnconfiguredProgrammes,
  normalizeSectionCode,
  resolveCategoryAndProgramme,
  sectionMatches,
  type AcademicConfigMap,
} from '../shared/academicConfig';
import {
  AcademicCategorySelect,
  ProgrammeSelect,
  SectionSelect,
  notifyAcademicConfigUpdated,
  useAcademicConfigs,
} from './ProgrammeOptions';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';

// ==========================================
// 1. DEDICATED PROFILE VIEW
// ==========================================

export function ProfileView({
  user,
  onUserUpdated,
}: {
  user: AuthUser;
  onUserUpdated?: (updated: AuthUser) => void;
}) {
  const isStudent = user.baseRole === 'Student';
  const isTeachingStaff =
    user.baseRole === 'HOD' ||
    user.baseRole === 'Lab Incharge' ||
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member');
  const activeDesigs = user.designations.filter(
    (d) => d.isActive && (!d.expiresAt || new Date(d.expiresAt).getTime() >= Date.now())
  );

  const [phone, setPhone] = useState(user.phone ?? '');
  const [address, setAddress] = useState(user.address ?? '');
  const [emergencyContact, setEmergencyContact] = useState(user.emergencyContact ?? '');
  const [profilePhoto, setProfilePhoto] = useState(user.profilePhoto ?? '');
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setPhone(user.phone ?? '');
    setAddress(user.address ?? '');
    setEmergencyContact(user.emergencyContact ?? '');
    setProfilePhoto(user.profilePhoto ?? '');
  }, [user.id, user.phone, user.address, user.emergencyContact, user.profilePhoto]);

  const profileCategoryLabel = isStudent
    ? 'Student Profile'
    : isTeachingStaff
      ? 'Teaching Staff Profile'
      : 'Non-Teaching Staff & Administration Profile';

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const uploaded = await uploadFiles([file]);
      if (uploaded[0]?.url) {
        setProfilePhoto(uploaded[0].url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveBasicProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/profile/me', {
        method: 'PATCH',
        body: JSON.stringify({
          phone: phone.trim() || null,
          address: address.trim() || null,
          emergencyContact: emergencyContact.trim() || null,
          profilePhoto: profilePhoto.trim() || null,
        }),
      });
      if (onUserUpdated) onUserUpdated(res.user);
      setSuccess('Basic contact information updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{profileCategoryLabel}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Institutional identity, academic scope, and editable personal contact details
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 w-fit">
          Login ID: {user.loginId}
        </span>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Protected Institutional Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-4">
            {profilePhoto ? (
              <img
                src={profilePhoto}
                alt={user.displayName}
                className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-[#0B1F3F] text-white flex items-center justify-center text-lg font-bold shrink-0">
                {(user.displayName || user.fullName).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {user.displayName || user.fullName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Official record: {user.fullName}</p>
              <p className="text-sm text-teal-700 dark:text-teal-400 font-medium mt-0.5">
                {user.officialDesignation ?? user.baseRole}
                {user.staffClassification && user.officialDesignation !== user.staffClassification ? ` · ${user.staffClassification}` : ''}
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 w-fit">
            <Lock className="w-3 h-3" />
            <span>Protected institutional fields locked</span>
          </div>
        </div>

        {isStudent ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Roll Number (Student ID)</p>
              <p className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">{user.rollNumber ?? 'Not stored'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Academic Category</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.academicCategory ?? 'UG Self-Finance'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Programme / Department</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.programme ?? user.department ?? 'Not assigned'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Academic Year & Semester</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                {user.academicYear ?? 'Not assigned'}{user.semester ? ` · Semester ${user.semester}` : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Class / Section</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.classSection ?? 'Not assigned'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Hostel Status</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.isHostelResident ? 'Hostel Resident' : 'Day Scholar'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Institutional Email</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5 break-all">{user.email ?? 'Not stored'}</p>
            </div>
          </div>
        ) : isTeachingStaff ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Staff ID</p>
              <p className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">{user.institutionalId ?? 'Not stored'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Base Role & Designation</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                {user.baseRole}{user.officialDesignation ? ` · ${user.officialDesignation}` : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Department / Programme</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.department ?? 'Not assigned'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Academic Qualification</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                {user.qualification ?? 'Not stored'}
                {user.isPhdVerified ? ' (Verified Doctorate)' : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Assigned Classes & Subjects</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                {user.assignedClasses.length > 0 || user.assignedSubjects.length > 0
                  ? `${user.assignedClasses.join(', ')}${user.assignedSubjects.length ? ` · ${user.assignedSubjects.join(', ')}` : ''}`
                  : 'Department-wide academic oversight'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Institutional Email</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5 break-all">{user.email ?? 'Not stored'}</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Staff / Admin ID</p>
              <p className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">{user.institutionalId ?? 'Not stored'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Base Role</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.baseRole}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Official Designation</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                {user.officialDesignation ?? user.staffClassification ?? user.baseRole}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Operational Scope / Department</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5">{user.department ?? 'Campus-Wide'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Institutional Email</p>
              <p className="font-medium text-slate-900 dark:text-white mt-0.5 break-all">{user.email ?? 'Not stored'}</p>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 mb-2">Additional Designations (Read-Only · Admin Managed)</p>
          {activeDesigs.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">None assigned</p>
          ) : (
            <div className="space-y-1.5 text-sm">
              {activeDesigs.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span className="font-medium text-slate-900 dark:text-white">
                    {d.designation}{d.eventName ? ` — ${d.eventName}` : ''}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {d.expiresAt ? `Expires ${formatDateTime(d.expiresAt)}` : 'Standing designation'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Persistent Student ID QR Card (Normal Campus Entry Verification) */}
      {isStudent && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3 flex-1">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-teal-600" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Digital Student ID & Campus Entry QR
                </h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Present this permanent Student ID QR code to campus Security Personnel when entering campus normally. It is uniquely bound to your student account and does not require a Gate Pass.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-xs">
                <div>
                  <p className="text-slate-500">Student Name</p>
                  <p className="font-semibold text-slate-900 dark:text-white">{user.fullName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Roll Number (Student ID)</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-white">{user.rollNumber ?? user.institutionalId ?? user.loginId}</p>
                </div>
                <div>
                  <p className="text-slate-500">Programme & Section</p>
                  <p className="font-medium text-slate-900 dark:text-white">
                    {user.programme ?? user.department ?? 'Not assigned'}{user.classSection ? ` · ${user.classSection}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Identity Status</p>
                  <p className="font-medium text-emerald-700 dark:text-emerald-400">
                    {user.isActive ? 'Active Student Account' : 'Inactive'}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Security note: No personal details are embedded inside the QR code; Campus Security retrieves your verified profile from DeptSync upon scan. Leaving campus still requires an approved Gate Pass QR.
              </p>
            </div>
            <div className="flex justify-center md:justify-end shrink-0">
              {user.studentQrToken ? (
                <QrCodeDisplay
                  value={user.studentQrToken}
                  label={`${user.rollNumber ?? user.loginId} · Student ID QR`}
                  size={180}
                  allowDownload
                  downloadName={`student-id-qr-${user.rollNumber ?? user.loginId}.png`}
                />
              ) : (
                <p className="text-xs text-slate-500">Student ID QR not yet issued.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Editable Basic Contact Information ONLY */}
      <form onSubmit={handleSaveBasicProfile} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Editable Contact Information</h2>
            <p className="text-xs text-slate-500">
              You can update your phone number, residential address, emergency contact, and profile photo. Roles, department, roll/staff ID, and credentials remain protected.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Phone Number</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98XXXXXXXX"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Emergency Contact</label>
            <input
              type="text"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              placeholder="Parent / Guardian / Relative Phone"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Residential Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Door No, Street, Locality, Chennai"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Profile Photo</label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoUpload} className="hidden" />
              </label>
              {profilePhoto && (
                <button
                  type="button"
                  onClick={() => setProfilePhoto('')}
                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                >
                  Remove Photo
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Contact Details'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

// ==========================================
// 2. ROSTER & USER MANAGEMENT (ADMIN / HOD)
// ==========================================

export function RosterAndUsersView({ user }: { user: AuthUser }) {
  const isSuperAdmin = user.baseRole === 'Super Admin';
  const canEditRoster = ['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole);

  const [tab, setTab] = useState<'roster' | 'users'>('roster');
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [rosterTotalCount, setRosterTotalCount] = useState<number>(0);
  const [rosterPage, setRosterPage] = useState<number>(1);
  const ROSTER_PAGE_SIZE = 50;
  const [rFilterCategory, setRFilterCategory] = useState<string>('ALL');
  const [rFilterProgramme, setRFilterProgramme] = useState<string>('ALL');
  const [rFilterYear, setRFilterYear] = useState<string>('ALL');
  const [rFilterSemester, setRFilterSemester] = useState<string>('ALL');
  const [rFilterSection, setRFilterSection] = useState<string>('ALL');
  const [rFilterOrigin, setRFilterOrigin] = useState<string>('ALL');
  const [rSearch, setRSearch] = useState<string>('');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { configs } = useAcademicConfigs();

  // Super Admin New User Form
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newLoginId, setNewLoginId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<string>('Faculty/Staff');
  const [newClassif, setNewClassif] = useState<'Faculty Member' | 'Regular Staff'>('Faculty Member');
  const [newCategory, setNewCategory] = useState('');
  const [newDept, setNewDept] = useState('');

  // Roster Inline Edit State
  const [editingRoster, setEditingRoster] = useState<RosterStudent | null>(null);
  const [rosterRoll, setRosterRoll] = useState('');
  const [rosterYear, setRosterYear] = useState('First Year');
  const [rosterClass, setRosterClass] = useState('');
  const [rosterCategory, setRosterCategory] = useState('');
  const [rosterDept, setRosterDept] = useState('');

  // Super Admin Edit Role & Permissions Panel
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editRole, setEditRole] = useState<string>('Faculty/Staff');
  const [editClassif, setEditClassif] = useState<'Faculty Member' | 'Regular Staff'>('Faculty Member');
  const [editCategory, setEditCategory] = useState<string>('');
  const [editDept, setEditDept] = useState<string>('');
  const [editOfficialDesignation, setEditOfficialDesignation] = useState<string>('');
  const [editAssignedClasses, setEditAssignedClasses] = useState<string[]>([]);
  const [editAssignedSubjects, setEditAssignedSubjects] = useState<string[]>([]);
  const [editPermissions, setEditPermissions] = useState<string[]>([]);

  // Super Admin Programme Sections & Subjects Config State
  const [showProgrammeConfig, setShowProgrammeConfig] = useState(false);
  const [cfgCategory, setCfgCategory] = useState('');
  const [cfgProgramme, setCfgProgramme] = useState('');
  const [cfgSectionsInput, setCfgSectionsInput] = useState('');
  const [cfgSubjectsInput, setCfgSubjectsInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Designation Modal/Panel
  const [desigUserId, setDesigUserId] = useState('');
  const [desigName, setDesigName] = useState<string>(ADDITIONAL_DESIGNATIONS[0]);
  const [desigEvent, setDesigEvent] = useState('');
  const [desigExpires, setDesigExpires] = useState('');

  const GRANTABLE_PERMISSIONS = [
    { key: 'attendance.take', label: 'Take Attendance' },
    { key: 'latecomer.record', label: 'Record Latecomers' },
    { key: 'updates.publish', label: 'Publish Updates & Events' },
    { key: 'booking.create', label: 'Create Facility Bookings' },
    { key: 'gatepass.record_departure', label: 'Record Gate Departure/Return' },
    { key: 'hostel.manage', label: 'Manage Hostel Records' },
  ];

  async function loadRoster(targetPage = rosterPage) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(ROSTER_PAGE_SIZE),
      });
      if (rFilterCategory !== 'ALL') params.set('academicCategory', rFilterCategory);
      if (rFilterProgramme !== 'ALL') params.set('programme', rFilterProgramme);
      if (rFilterYear !== 'ALL') params.set('academicYear', rFilterYear);
      if (rFilterSemester !== 'ALL') params.set('semester', rFilterSemester);
      if (rFilterSection !== 'ALL') params.set('classSection', rFilterSection);
      if (rFilterOrigin !== 'ALL') params.set('origin', rFilterOrigin);
      if (rSearch.trim()) params.set('search', rSearch.trim());

      const rRes = await apiFetch<{ roster: RosterStudent[]; totalCount?: number }>(`/api/roster?${params.toString()}`);
      setRoster(rRes.roster);
      setRosterTotalCount(rRes.totalCount ?? rRes.roster.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student roster.');
    } finally {
      setLoading(false);
    }
  }

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [rRes, uRes] = await Promise.all([
        apiFetch<{ roster: RosterStudent[]; totalCount?: number }>(`/api/roster?page=${rosterPage}&limit=${ROSTER_PAGE_SIZE}`),
        apiFetch<{ users: AuthUser[] }>('/api/users'),
      ]);
      setRoster(rRes.roster);
      setRosterTotalCount(rRes.totalCount ?? rRes.roster.length);
      setUsers(uRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load roster and accounts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    apiFetch<{ users: AuthUser[] }>('/api/users')
      .then((uRes) => setUsers(uRes.users))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load accounts.'));
  }, []);

  useEffect(() => {
    loadRoster(rosterPage);
  }, [rosterPage, rFilterCategory, rFilterProgramme, rFilterYear, rFilterSemester, rFilterSection, rFilterOrigin, rSearch]);

  function startEditRoster(s: RosterStudent) {
    const resolved = resolveCategoryAndProgramme(s.department ?? user.department);
    setEditingRoster(s);
    setRosterRoll(s.rollNumber ?? '');
    setRosterYear(s.academicYear ?? 'First Year');
    setRosterCategory(resolved.academicCategory);
    setRosterDept(resolved.programme || s.department || '');
    setRosterClass(normalizeSectionCode(s.classSection));
  }

  async function handleSaveRosterEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRoster) return;
    setError(null);
    setSuccess(null);
    const effectiveProg =
      user.baseRole === 'HOD' ? (editingRoster.department ?? user.department ?? 'B.C.A') : rosterDept;
    const effectiveCat =
      user.baseRole === 'HOD'
        ? resolveCategoryAndProgramme(effectiveProg).academicCategory
        : rosterCategory;
    try {
      await apiFetch(`/api/roster/${editingRoster.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          rollNumber: rosterRoll,
          academicYear: rosterYear,
          classSection: rosterClass,
          academicCategory: effectiveCat,
          programme: effectiveProg,
          department: effectiveProg,
          isHostelResident: editingRoster.isHostelResident,
        }),
      });
      setSuccess(`Updated approved roster record for ${editingRoster.fullName}.`);
      setEditingRoster(null);
      await loadRoster(rosterPage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update roster.');
    }
  }

  function startEditUser(target: AuthUser) {
    const resolved = resolveCategoryAndProgramme(target.department);
    setEditingUser(target);
    setEditRole(target.baseRole);
    setEditClassif(target.staffClassification ?? 'Faculty Member');
    setEditCategory(resolved.academicCategory);
    setEditDept(resolved.programme || target.department || '');
    setEditOfficialDesignation(target.officialDesignation ?? '');
    setEditAssignedClasses(target.assignedClasses.map((c) => normalizeSectionCode(c) || c));
    setEditAssignedSubjects(target.assignedSubjects);
    setEditPermissions(target.permissions);
  }

  async function handleSaveUserRolePerms(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          baseRole: editRole,
          staffClassification: editRole === 'Faculty/Staff' ? editClassif : null,
          academicCategory: editCategory || null,
          programme: editDept || null,
          department: editDept || null,
          officialDesignation: editOfficialDesignation.trim() || null,
          assignedClasses: editAssignedClasses,
          assignedSubjects: editAssignedSubjects,
          permissions: editPermissions,
        }),
      });
      setSuccess(`Updated role, scope, subjects, and permissions for ${editingUser.fullName}.`);
      setEditingUser(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user permissions.');
    }
  }

  async function handleSaveProgrammeConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidAcademicCategory(cfgCategory) || !cfgProgramme) {
      setError('Select both a programme category and programme to configure.');
      return;
    }
    setSavingConfig(true);
    setError(null);
    setSuccess(null);
    const sections = Array.from(
      new Set(
        cfgSectionsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    const subjects = Array.from(
      new Set(
        cfgSubjectsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    try {
      const res = await apiFetch<{ configs: AcademicConfigMap }>('/api/academic-config', {
        method: 'PUT',
        body: JSON.stringify({
          academicCategory: cfgCategory,
          programme: cfgProgramme,
          sections,
          subjects,
        }),
      });
      notifyAcademicConfigUpdated(res.configs);
      setSuccess(`Saved section and subject configuration for ${cfgProgramme} (${cfgCategory}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save programme configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          loginId: newLoginId,
          password: newPassword,
          fullName: newName,
          baseRole: newRole,
          staffClassification: newRole === 'Faculty/Staff' ? newClassif : null,
          academicCategory: newCategory || null,
          programme: newDept || null,
          department: newDept || null,
        }),
      });
      setSuccess(`Created account ${newLoginId}.`);
      setShowCreateUser(false);
      setNewLoginId('');
      setNewPassword('');
      setNewName('');
      setNewCategory('');
      setNewDept('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    }
  }

  async function toggleUserActive(target: AuthUser) {
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      setSuccess(`${target.fullName} ${!target.isActive ? 'restored' : 'deactivated'}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status.');
    }
  }

  async function handleAssignDesignation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/designations', {
        method: 'POST',
        body: JSON.stringify({
          userId: desigUserId,
          designation: desigName,
          eventName: desigName === 'Event Coordinator' ? desigEvent : null,
          expiresAt: desigName === 'Event Coordinator' ? desigExpires : null,
        }),
      });
      setSuccess('Designation assigned.');
      setDesigUserId('');
      setDesigEvent('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign designation.');
    }
  }

  async function revokeDesignation(desigId: number) {
    try {
      await apiFetch(`/api/designations/${desigId}/revoke`, { method: 'PATCH' });
      setSuccess('Designation revoked without affecting other roles or designations.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke designation.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Roster & User Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {user.baseRole === 'HOD'
              ? `Department-scoped (${user.department ?? 'Assigned'}) approved student roster and department user directory`
              : 'Approved student roster kept strictly separate from legacy fictional accounts · Base roles and permissions'}
          </p>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => {
              setTab('users');
              setShowCreateUser((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreateUser ? 'Close Form' : 'Create User Account'}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button type="button" onClick={() => setTab('roster')} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'roster' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          <Users className="w-3.5 h-3.5" /> Approved Student Roster ({rosterTotalCount.toLocaleString()})
        </button>
        <button type="button" onClick={() => setTab('users')} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'users' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          <UserCog className="w-3.5 h-3.5" /> User Accounts & Designations ({users.length})
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingState />
      ) : tab === 'roster' ? (
        <div className="space-y-4">
          {editingRoster && canEditRoster && (
            <form onSubmit={handleSaveRosterEdit} className="bg-slate-50 dark:bg-slate-900/90 border border-teal-500/40 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Edit Roster Entry — {editingRoster.displayName || editingRoster.fullName}
                </h3>
                <button type="button" onClick={() => setEditingRoster(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Roll Number (Student ID)</label>
                  <input type="text" value={rosterRoll} onChange={(e) => setRosterRoll(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
                  <select value={rosterYear} onChange={(e) => setRosterYear(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                {user.baseRole !== 'HOD' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
                      <AcademicCategorySelect
                        value={rosterCategory}
                        onChange={(nextCat) => {
                          setRosterCategory(nextCat);
                          setRosterDept('');
                          setRosterClass('');
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                      <ProgrammeSelect
                        category={rosterCategory}
                        value={rosterDept}
                        onChange={(nextProg) => {
                          setRosterDept(nextProg);
                          setRosterClass('');
                        }}
                        includeLegacyValue={rosterDept}
                        required
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
                  <SectionSelect
                    category={user.baseRole === 'HOD' ? resolveCategoryAndProgramme(user.department).academicCategory : rosterCategory}
                    programme={user.baseRole === 'HOD' ? (resolveCategoryAndProgramme(user.department).programme || user.department || '') : rosterDept}
                    value={rosterClass}
                    onChange={setRosterClass}
                    configs={configs}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingRoster(null)} className="px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white cursor-pointer">Save Roster Details</button>
              </div>
            </form>
          )}
        {/* Server-side Roster Directory Filters */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          {user.baseRole !== 'HOD' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Category</label>
                <AcademicCategorySelect
                  mode="filter"
                  value={rFilterCategory}
                  onChange={(v) => {
                    setRFilterCategory(v);
                    setRFilterProgramme('ALL');
                    setRFilterSection('ALL');
                    setRosterPage(1);
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                <ProgrammeSelect
                  mode="filter"
                  category={rFilterCategory}
                  value={rFilterProgramme}
                  onChange={(v) => {
                    setRFilterProgramme(v);
                    setRFilterSection('ALL');
                    setRosterPage(1);
                  }}
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Academic Year</label>
            <select
              value={rFilterYear}
              onChange={(e) => { setRFilterYear(e.target.value); setRosterPage(1); }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Years</option>
              {ACADEMIC_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Semester</label>
            <select
              value={rFilterSemester}
              onChange={(e) => { setRFilterSemester(e.target.value); setRosterPage(1); }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Semesters</option>
              {['I', 'II', 'III', 'IV', 'V', 'VI'].map((s) => <option key={s} value={s}>Sem {s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Section</label>
            <SectionSelect
              mode="filter"
              category={user.baseRole === 'HOD' ? resolveCategoryAndProgramme(user.department).academicCategory : rFilterCategory}
              programme={user.baseRole === 'HOD' ? (resolveCategoryAndProgramme(user.department).programme || user.department || '') : rFilterProgramme}
              value={rFilterSection}
              onChange={(v) => { setRFilterSection(v); setRosterPage(1); }}
              configs={configs}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Record Type</label>
            <select
              value={rFilterOrigin}
              onChange={(e) => { setRFilterOrigin(e.target.value); setRosterPage(1); }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Records</option>
              <option value="configured">Configured Accounts</option>
              <option value="demo_expansion">Demo Expansion</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Search Name / Roll ID</label>
            <input
              type="text"
              value={rSearch}
              onChange={(e) => { setRSearch(e.target.value); setRosterPage(1); }}
              placeholder="Search..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span>
              Showing <strong className="text-slate-900 dark:text-white">{roster.length}</strong> of{' '}
              <strong className="text-slate-900 dark:text-white">{rosterTotalCount.toLocaleString()}</strong> student records
              (Page {rosterPage} of {Math.max(1, Math.ceil(rosterTotalCount / ROSTER_PAGE_SIZE))})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={rosterPage <= 1}
                onClick={() => setRosterPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={rosterPage >= Math.ceil(rosterTotalCount / ROSTER_PAGE_SIZE)}
                onClick={() => setRosterPage((p) => p + 1)}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Student Name</th>
                  <th className="px-4 py-3">Roll Number (Student ID)</th>
                  <th className="px-4 py-3">Programme / Category</th>
                  <th className="px-4 py-3">Year, Sem & Section</th>
                  <th className="px-4 py-3">Status & Origin</th>
                  {canEditRoster && <th className="px-4 py-3 text-right">Admin</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {roster.length === 0 ? (
                  <tr>
                    <td colSpan={canEditRoster ? 6 : 5} className="px-4 py-8 text-center text-xs text-slate-500">
                      No student records match the current filters.
                    </td>
                  </tr>
                ) : (
                  roster.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                        {s.displayName || s.fullName}
                        {s.displayName && s.displayName !== s.fullName && (
                          <span className="block text-[11px] font-normal text-slate-500">{s.fullName}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{s.rollNumber ?? 'Not stored'}</td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{s.programme ?? s.department ?? 'Not assigned'}</p>
                        <p className="text-[11px] text-slate-500">{s.academicCategory ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {s.academicYear ?? 'Not assigned'} · Sem {s.semester ?? '—'} · {s.classSection ?? 'Not assigned'}
                      </td>
                      <td className="px-4 py-3 text-xs space-y-0.5">
                        <div>
                          <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            {s.academicStatus ?? 'Active'}
                          </span>
                          {s.isDemoExpansion ? (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              Demo Record
                            </span>
                          ) : s.linkedUserId ? (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-500">
                              {s.linkedUserId}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {s.designations.filter((d) => d.isActive).map((d) => d.designation).join(', ') || (s.isHostelResident ? 'Hostel resident' : '')}
                          {s.isHostelResident && s.designations.some((d) => d.isActive) ? ' · Hostel resident' : ''}
                        </p>
                      </td>
                      {canEditRoster && (
                        <td className="px-4 py-3 text-right">
                          <button type="button" onClick={() => startEditRoster(s)} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                            Complete / Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      ) : (
        <div className="space-y-6">
          {showCreateUser && isSuperAdmin && (
            <form onSubmit={handleCreateUser} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold">Create New User Account</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <input type="text" value={newLoginId} onChange={(e) => setNewLoginId(e.target.value)} placeholder="Login ID (e.g. DEMO-FAC-005)" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Initial Password" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full Name" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {BASE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                {newRole === 'Faculty/Staff' && (
                  <select value={newClassif} onChange={(e) => setNewClassif(e.target.value as 'Faculty Member' | 'Regular Staff')} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="Faculty Member">Faculty Member</option>
                    <option value="Regular Staff">Regular Staff</option>
                  </select>
                )}
                <AcademicCategorySelect
                  value={newCategory}
                  onChange={(nextCat) => {
                    setNewCategory(nextCat);
                    setNewDept(nextCat === 'Administration' ? 'Administration' : '');
                  }}
                  includeAdministration
                />
                <ProgrammeSelect
                  category={newCategory}
                  value={newDept}
                  onChange={setNewDept}
                  includeLegacyValue={newDept}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreateUser(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg bg-teal-600 text-white cursor-pointer">Create Account</button>
              </div>
            </form>
          )}

          {isSuperAdmin && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Programme Sections & Subjects Configuration
                  </h2>
                  <p className="text-xs text-slate-500">
                    Configure valid sections and subjects per programme ({listUnconfiguredProgrammes(configs).length} programmes still unconfigured)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowProgrammeConfig((v) => !v)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  {showProgrammeConfig ? 'Hide Config' : 'Configure Programme'}
                </button>
              </div>

              {showProgrammeConfig && (
                <form onSubmit={handleSaveProgrammeConfig} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
                      <AcademicCategorySelect
                        value={cfgCategory}
                        onChange={(nextCat) => {
                          setCfgCategory(nextCat);
                          setCfgProgramme('');
                          setCfgSectionsInput('');
                          setCfgSubjectsInput('');
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme</label>
                      <ProgrammeSelect
                        category={cfgCategory}
                        value={cfgProgramme}
                        onChange={(nextProg) => {
                          setCfgProgramme(nextProg);
                          setCfgSectionsInput(getSectionsForProgramme(cfgCategory, nextProg, configs).join(', '));
                          setCfgSubjectsInput(getSubjectsForProgramme(cfgCategory, nextProg, configs).join(', '));
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Sections (Comma-separated)</label>
                      <input
                        type="text"
                        value={cfgSectionsInput}
                        onChange={(e) => setCfgSectionsInput(e.target.value)}
                        placeholder={cfgProgramme ? 'e.g. A, B, C, D' : 'Select a programme first'}
                        disabled={!cfgProgramme}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subjects (Comma-separated)</label>
                      <input
                        type="text"
                        value={cfgSubjectsInput}
                        onChange={(e) => setCfgSubjectsInput(e.target.value)}
                        placeholder={cfgProgramme ? 'e.g. Subject 1, Subject 2' : 'Select a programme first'}
                        disabled={!cfgProgramme}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingConfig || !cfgProgramme}
                      className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 disabled:opacity-50 cursor-pointer"
                    >
                      {savingConfig ? 'Saving...' : 'Save Programme Configuration'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {desigUserId && (() => {
            const targetUser = users.find((u) => u.id === desigUserId);
            const activeTargetDesigs = targetUser?.designations.filter((d) => d.isActive).map((d) => d.designation) ?? [];
            const oppositeConflict = (MUTUALLY_EXCLUSIVE_DESIGNATIONS as readonly string[]).includes(desigName)
              ? activeTargetDesigs.find((d) => (MUTUALLY_EXCLUSIVE_DESIGNATIONS as readonly string[]).includes(d) && d !== desigName)
              : undefined;
            return (
            <form onSubmit={handleAssignDesignation} className="bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Assign Additional Designation to {targetUser ? `${targetUser.displayName} (${targetUser.loginId})` : desigUserId}
                </h3>
                <button type="button" onClick={() => setDesigUserId('')} className="text-xs text-slate-500 hover:underline cursor-pointer">Close</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={desigName} onChange={(e) => setDesigName(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {ADDITIONAL_DESIGNATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                {desigName === 'Event Coordinator' && (
                  <>
                    <input type="text" value={desigEvent} onChange={(e) => setDesigEvent(e.target.value)} placeholder="Event Name" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
                    <input type="datetime-local" value={desigExpires} onChange={(e) => setDesigExpires(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
                  </>
                )}
              </div>
              {oppositeConflict && (
                <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  Union and Fine Arts Group are mutually exclusive. This account already holds an active {oppositeConflict} designation.
                </p>
              )}
              <button
                type="submit"
                disabled={Boolean(oppositeConflict)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white disabled:opacity-50 cursor-pointer"
              >
                Assign Designation
              </button>
            </form>
            );
          })()}

          {editingUser && isSuperAdmin && (
            <form onSubmit={handleSaveUserRolePerms} className="bg-slate-50 dark:bg-slate-900/90 border border-teal-500/40 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Manage Role & Permissions — {editingUser.displayName || editingUser.fullName} ({editingUser.loginId})
                  </h3>
                  <p className="text-xs text-slate-500">Super Admin base-role assignment, department scope, and delegated permissions</p>
                </div>
                <button type="button" onClick={() => setEditingUser(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Base Role</label>
                  <select value={editRole} onChange={(e) => setEditRole(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {BASE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                {editRole === 'Faculty/Staff' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Staff Classification</label>
                    <select value={editClassif} onChange={(e) => setEditClassif(e.target.value as 'Faculty Member' | 'Regular Staff')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="Faculty Member">Faculty Member</option>
                      <option value="Regular Staff">Regular Staff</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme Category</label>
                  <AcademicCategorySelect
                    value={editCategory}
                    onChange={(nextCat) => {
                      setEditCategory(nextCat);
                      setEditDept(nextCat === 'Administration' ? 'Administration' : '');
                      setEditAssignedClasses([]);
                      setEditAssignedSubjects([]);
                    }}
                    includeAdministration
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Programme / Department</label>
                  <ProgrammeSelect
                    category={editCategory}
                    value={editDept}
                    onChange={(nextProg) => {
                      setEditDept(nextProg);
                      setEditAssignedClasses([]);
                      setEditAssignedSubjects([]);
                    }}
                    includeLegacyValue={editDept}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Official Designation</label>
                  <input
                    type="text"
                    value={editOfficialDesignation}
                    onChange={(e) => setEditOfficialDesignation(e.target.value)}
                    placeholder="e.g. Assistant Professor"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {(() => {
                const availSections =
                  isValidAcademicCategory(editCategory) && editDept && editDept !== 'Administration'
                    ? getSectionsForProgramme(editCategory, editDept, configs)
                    : [];
                const availSubjects =
                  isValidAcademicCategory(editCategory) && editDept && editDept !== 'Administration'
                    ? getSubjectsForProgramme(editCategory, editDept, configs)
                    : [];
                return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Assigned Sections</p>
                    {!editDept ? (
                      <p className="text-xs text-slate-500">Select a programme first</p>
                    ) : editCategory === 'Administration' ? (
                      <p className="text-xs text-slate-500">Not applicable for Administration scope.</p>
                    ) : availSections.length === 0 ? (
                      <p className="text-xs text-amber-700 dark:text-amber-400">No sections configured for this programme.</p>
                    ) : (
                      <div className="flex flex-wrap gap-3">
                        {availSections.map((cls) => {
                          const isChecked = editAssignedClasses.some((c) => sectionMatches(c, cls, editDept));
                          return (
                            <label key={cls} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) =>
                                  setEditAssignedClasses((prev) => {
                                    const filtered = prev.filter((c) => !sectionMatches(c, cls, editDept));
                                    return e.target.checked ? [...filtered, cls] : filtered;
                                  })
                                }
                              />
                              <span>Section {cls}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Assigned Subjects</p>
                    {!editDept ? (
                      <p className="text-xs text-slate-500">Select a programme first</p>
                    ) : editCategory === 'Administration' ? (
                      <p className="text-xs text-slate-500">Not applicable for Administration scope.</p>
                    ) : availSubjects.length === 0 ? (
                      <p className="text-xs text-amber-700 dark:text-amber-400">No subjects configured for this programme.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2.5 max-h-32 overflow-y-auto p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                        {availSubjects.map((subj) => {
                          const checked = editAssignedSubjects.includes(subj);
                          return (
                            <label key={subj} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setEditAssignedSubjects((prev) =>
                                    e.target.checked ? [...prev, subj] : prev.filter((x) => x !== subj)
                                  )
                                }
                              />
                              <span>{subj}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Granular Role Permissions</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {GRANTABLE_PERMISSIONS.map((perm) => (
                      <label key={perm.key} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editPermissions.includes(perm.key)}
                          onChange={(e) =>
                            setEditPermissions((prev) =>
                              e.target.checked ? [...prev, perm.key] : prev.filter((p) => p !== perm.key)
                            )
                          }
                        />
                        <span>{perm.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
                );
              })()}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
                  Save Role & Permissions
                </button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Account ID & Name</th>
                    <th className="px-4 py-3">Base Role</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Active Designations</th>
                    <th className="px-4 py-3">Status</th>
                    {(isSuperAdmin || user.baseRole === 'HOD') && <th className="px-4 py-3 text-right">Manage</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {users.map((u) => (
                    <tr key={u.id} className={u.isFictionalLegacy ? 'bg-slate-50/70 dark:bg-slate-950/60' : ''}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {u.displayName || u.fullName} {u.isFictionalLegacy ? '(Legacy Fictional)' : ''}
                        </p>
                        <p className="text-xs font-mono text-slate-500">{u.loginId}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p>{u.baseRole}</p>
                        {(u.officialDesignation || u.staffClassification) && (
                          <p className="text-slate-500">{u.officialDesignation ?? u.staffClassification}</p>
                        )}
                        {u.permissions.length > 0 && (
                          <p className="text-[11px] text-teal-700 dark:text-teal-400 mt-0.5">
                            {u.permissions.join(', ')}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p>{u.department ?? 'Not assigned'}</p>
                        {u.assignedClasses.length > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Classes: {u.assignedClasses.join(', ')}</p>
                        )}
                        {u.assignedSubjects.length > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Subjects: {u.assignedSubjects.join(', ')}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs space-y-1">
                        {u.designations.filter((d) => d.isActive).map((d) => (
                          <div key={d.id} className="flex items-center gap-2">
                            <span>{d.designation}{d.eventName ? ` (${d.eventName})` : ''}</span>
                            {(isSuperAdmin || user.baseRole === 'HOD') && (
                              <button type="button" onClick={() => revokeDesignation(d.id)} className="text-[11px] text-rose-600 hover:underline cursor-pointer">
                                Revoke
                              </button>
                            )}
                          </div>
                        ))}
                        {u.designations.filter((d) => d.isActive).length === 0 && <span className="text-slate-400">None</span>}
                      </td>
                      <td className="px-4 py-3"><StatusIndicator status={u.isActive ? 'Active' : 'Cancelled'} /></td>
                      {(isSuperAdmin || user.baseRole === 'HOD') && (
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {!u.isFictionalLegacy && (
                            <button type="button" onClick={() => setDesigUserId(u.id)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                              + Designation
                            </button>
                          )}
                          {isSuperAdmin && !u.isFictionalLegacy && (
                            <button type="button" onClick={() => startEditUser(u)} className="text-xs text-[#0B1F3F] dark:text-teal-300 font-medium hover:underline cursor-pointer">
                              Role & Perms
                            </button>
                          )}
                          {isSuperAdmin && u.id !== user.id && (
                            <button type="button" onClick={() => toggleUserActive(u)} className="text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer">
                              {u.isActive ? 'Deactivate' : 'Restore'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 3. AUDIT LOGS & SYSTEM SETTINGS
// ==========================================

export function AuditAndSystemView({ user }: { user: AuthUser }) {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ logs: AuditLogItem[] }>('/api/audit-logs')
      .then((res) => setLogs(res.logs))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load audit logs.'))
      .finally(() => setLoading(false));
  }, []);

  async function saveSetting() {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: { institutionName: 'SDNB Vaishnav College for Women', demoMode: 'isolated' } }),
      });
      setSuccess('Application configuration verified and logged.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Audit History & System Oversight</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Immutable administrative, approval, booking, and academic audit trail
          </p>
        </div>
        {user.baseRole === 'Super Admin' && (
          <button type="button" onClick={saveSetting} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer shrink-0">
            <Shield className="w-3.5 h-3.5" /> Verify System Settings
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingState />
      ) : logs.length === 0 ? (
        <EmptyState title="No audit logs yet" description="Audit entries appear automatically on system actions." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Record</th>
                  <th className="px-4 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-500">{formatDateTime(l.createdAt)}</td>
                    <td className="px-4 py-2.5 font-medium">{l.userName}</td>
                    <td className="px-4 py-2.5 font-mono text-teal-700 dark:text-teal-400">{l.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{l.entityType}:{l.entityId}</td>
                    <td className="px-4 py-2.5 max-w-md truncate text-slate-600 dark:text-slate-400">
                      {l.newValue ?? l.previousValue ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 4. NOTIFICATIONS VIEW
// ==========================================

export function NotificationsView({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: {
  notifications: NotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (mod: string) => void;
}) {
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Notifications</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Click any notification to open the linked module</p>
        </div>
        {notifications.some((n) => !n.isRead) && (
          <button type="button" onClick={onMarkAllRead} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            <Check className="w-3.5 h-3.5" /> Mark All Read
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <EmptyState title="All caught up" description="New OD, Leave, Timetable, Assignment, Latecomer, and Booking alerts appear here." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.isRead) onMarkRead(n.id);
                onNavigate(n.targetModule);
              }}
              className={`w-full p-4 text-left flex items-start justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                !n.isRead ? 'bg-teal-50/40 dark:bg-teal-950/20' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Bell className={`w-4 h-4 mt-0.5 shrink-0 ${!n.isRead ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}`} />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{n.message}</p>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">{formatDateTime(n.createdAt)}</p>
                </div>
              </div>
              {!n.isRead && <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 shrink-0">Unread</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

void ACADEMIC_YEARS;
void FileClock;
