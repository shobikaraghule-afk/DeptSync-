import React, { useState } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  CalendarDays,
  ClockAlert,
  FileCheck2,
  CalendarOff,
  Megaphone,
  DoorOpen,
  Building2,
  Landmark,
  UserCircle,
  Users,
  ShieldCheck,
  Bell,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Search,
  CalendarPlus,
  MessageSquareWarning,
  PackageSearch,
  BookOpen,
  BedDouble,
  BarChart3,
  Bot,
  Settings,
} from 'lucide-react';
import { getActiveAccountDesignations, type AuthUser, type NotificationItem } from '../shared/types';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'overview' | 'academics' | 'campus' | 'student-services' | 'library' | 'hostel' | 'administration' | 'universal';
}

export const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'overview' },

  // A. ACADEMICS
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, group: 'academics' },
  { id: 'timetable', label: 'Timetable', icon: CalendarDays, group: 'academics' },
  { id: 'latecomer', label: 'Latecomer Management', icon: ClockAlert, group: 'academics' },
  { id: 'od', label: 'OD Management', icon: FileCheck2, group: 'academics' },
  { id: 'leave', label: 'Leave Management', icon: CalendarOff, group: 'academics' },
  { id: 'department-updates', label: 'Department Updates', icon: Megaphone, group: 'academics' },

  // B. CAMPUS
  { id: 'classroom-lab', label: 'Classroom & Lab Management', icon: Building2, group: 'campus' },
  { id: 'hall-booking', label: 'Hall Booking', icon: Landmark, group: 'campus' },
  { id: 'gate-pass', label: 'Gate Pass', icon: DoorOpen, group: 'campus' },
  { id: 'events-info', label: 'Events & Info', icon: CalendarPlus, group: 'campus' },

  // C. STUDENT SERVICES
  { id: 'complaints-feedback', label: 'Complaints & Feedback', icon: MessageSquareWarning, group: 'student-services' },
  { id: 'lost-found', label: 'Lost & Found', icon: PackageSearch, group: 'student-services' },

  // D. LIBRARY
  { id: 'library', label: 'Library Management', icon: BookOpen, group: 'library' },

  // E. HOSTEL
  { id: 'hostel', label: 'Hostel Management', icon: BedDouble, group: 'hostel' },

  // F. ADMINISTRATION
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3, group: 'administration' },
  { id: 'audit', label: 'Audit & Activity Logs', icon: ShieldCheck, group: 'administration' },
  { id: 'roster-users', label: 'Roster & Users', icon: Users, group: 'administration' },

  // UNIVERSAL (Accessible to all 10 roles, single placement)
  { id: 'profile', label: 'Profile', icon: UserCircle, group: 'universal' },
  { id: 'assistant', label: 'DeptSync AI Assistant', icon: Bot, group: 'universal' },
  { id: 'notifications', label: 'Notification Center', icon: Bell, group: 'universal' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'universal' },
];

export function getAllowedModules(user: AuthUser): string[] {
  const role = user.baseRole;
  const hasPerm = (p: string) => role === 'Super Admin' || user.permissions.includes(p);

  if (role === 'Super Admin') {
    return ALL_NAV_ITEMS.map((i) => i.id);
  }

  const allowed = ['dashboard', 'profile', 'assistant', 'notifications', 'settings'];

  if (
    ['Campus Administrator', 'HOD', 'Student'].includes(role) ||
    (role === 'Faculty/Staff' && (user.staffClassification === 'Faculty Member' || hasPerm('attendance.take')))
  ) {
    allowed.push('attendance');
  }

  if (['Campus Administrator', 'HOD', 'Faculty/Staff', 'Student'].includes(role)) {
    allowed.push('latecomer', 'department-updates', 'classroom-lab', 'hall-booking');
  }

  if (['Campus Administrator', 'HOD', 'Faculty/Staff', 'Lab Incharge', 'Student'].includes(role)) {
    allowed.push('timetable');
  }

  if (
    [
      'Campus Administrator',
      'HOD',
      'Faculty/Staff',
      'Lab Incharge',
      'Student',
      'Security Personnel',
      'Maintenance Staff',
      'Hostel Warden',
      'Librarian',
    ].includes(role)
  ) {
    allowed.push('od', 'leave');
  }

  if (
    ['Campus Administrator', 'HOD', 'Faculty/Staff', 'Student', 'Security Personnel'].includes(role) ||
    hasPerm('gatepass.record_departure')
  ) {
    allowed.push('gate-pass');
  }

  if (
    [
      'Campus Administrator',
      'HOD',
      'Faculty/Staff',
      'Lab Incharge',
      'Student',
      'Security Personnel',
      'Maintenance Staff',
      'Hostel Warden',
      'Librarian',
    ].includes(role)
  ) {
    allowed.push('events-info');
  }

  if (
    [
      'Campus Administrator',
      'HOD',
      'Faculty/Staff',
      'Lab Incharge',
      'Student',
      'Maintenance Staff',
      'Hostel Warden',
      'Librarian',
    ].includes(role)
  ) {
    allowed.push('complaints-feedback', 'lost-found');
  }

  if (['Campus Administrator', 'HOD', 'Faculty/Staff', 'Lab Incharge', 'Student', 'Librarian'].includes(role)) {
    allowed.push('library');
  }

  if (
    role === 'Campus Administrator' ||
    role === 'Hostel Warden' ||
    (role === 'Student' && user.isHostelResident) ||
    (role === 'Faculty/Staff' && hasPerm('hostel.manage'))
  ) {
    allowed.push('hostel');
  }

  if (['Campus Administrator', 'HOD', 'Faculty/Staff'].includes(role)) {
    allowed.push('reports', 'audit');
  }

  if (['Campus Administrator', 'HOD'].includes(role)) {
    allowed.push('roster-users');
  }

  return Array.from(new Set(allowed));
}

export function AppShell({
  user,
  activeModule,
  allowedModules,
  notifications,
  darkMode,
  onToggleTheme,
  onNavigate,
  onLogout,
  children,
}: {
  user: AuthUser;
  activeModule: string;
  allowedModules: string[];
  notifications: NotificationItem[];
  darkMode: boolean;
  onToggleTheme: () => void;
  onNavigate: (mod: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const navItems = ALL_NAV_ITEMS.filter((item) => allowedModules.includes(item.id));
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeItem = ALL_NAV_ITEMS.find((i) => i.id === activeModule);
  const pageTitle = activeItem?.label ?? 'Dashboard';
  const activeDesignations = getActiveAccountDesignations(user);

  const searchMatches = searchQuery.trim()
    ? navItems.filter((i) => i.label.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : [];

  const groups: Array<{ key: NavItem['group']; label: string }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'academics', label: 'Academics' },
    { key: 'campus', label: 'Campus' },
    { key: 'student-services', label: 'Student Services' },
    { key: 'library', label: 'Library' },
    { key: 'hostel', label: 'Hostel' },
    { key: 'administration', label: 'Administration' },
    { key: 'universal', label: 'Account & Tools' },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#081730] text-slate-100 select-none">
      {/* Brand Lockup — Original Square Logo with direct CSS border-radius, NO white box */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/assets/aistudio/deptsync-logo_4226f795.png"
            alt="DeptSync Logo"
            className="w-10 h-10 rounded-xl object-cover shrink-0"
            referrerPolicy="no-referrer"
          />
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight text-white truncate">DeptSync</p>
            <p className="text-[11px] text-teal-300 truncate">Team Pangoverse</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => {
          const items = navItems.filter((i) => i.group === grp.key);
          if (items.length === 0) return null;
          return (
            <div key={grp.key} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold text-slate-400 tracking-wide">
                {grp.label}
              </p>
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-gradient-to-r from-teal-600/90 to-teal-700/80 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Footer Attribution */}
      <div className="px-4 py-4 border-t border-white/10 flex items-center gap-3">
        <img
          src="/assets/aistudio/sdnb-emblem-logo_f9c495f5.png"
          alt="SDNB Emblem"
          className="w-8 h-8 rounded-full object-cover shrink-0"
          style={{ clipPath: 'circle(48% at 50% 50%)' }}
          referrerPolicy="no-referrer"
        />
        <div className="min-w-0 text-[11px] leading-snug text-slate-300">
          <p className="font-medium text-white">SDNB Vaishnav College For Women</p>
          <p className="truncate text-slate-400">Chromepet, Chennai</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 min-h-16 py-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                {pageTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Search Field (Quick Module Navigation) */}
            <div className="relative hidden md:block w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatches[0]) {
                    onNavigate(searchMatches[0].id);
                    setSearchQuery('');
                  }
                }}
                placeholder="Jump to module..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              {searchMatches.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1 z-30">
                  {searchMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onNavigate(m.id);
                        setSearchQuery('');
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Notification Control */}
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label="Open notifications"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Compact Profile Button (No internal account ID) */}
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-[200px] leading-tight">
                  {user.displayName || user.fullName}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[200px] leading-tight">
                  {user.baseRole}
                </p>
                {activeDesignations.map((designation) => (
                  <p
                    key={designation}
                    className="text-[10px] font-medium text-teal-700 dark:text-teal-400 truncate max-w-[200px] leading-tight"
                  >
                    {designation}
                  </p>
                ))}
              </div>
            </button>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200 dark:border-slate-800 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
