import { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api';
import type { AuthUser, NotificationItem } from './shared/types';
import { LoginPage } from './components/LoginPage';
import { AppShell, getAllowedModules } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { AttendanceView } from './components/AttendanceView';
import { TimetableView } from './components/TimetableView';
import { DepartmentUpdatesView } from './components/DepartmentUpdatesView';
import { LatecomerView } from './components/LatecomerView';
import { OdView } from './components/OdView';
import { LeaveView } from './components/LeaveView';
import { GatePassView } from './components/GatePassView';
import { ClassroomLabView, HallBookingView } from './components/FacilitiesView';
import {
  NotificationsView,
  ProfileView,
  RosterAndUsersView,
} from './components/AdminAndProfileViews';
import {
  EventsInfoView,
  ComplaintsFeedbackView,
  LostFoundView,
} from './components/CampusAndServicesViews';
import { LibraryView, HostelView } from './components/LibraryAndHostelViews';
import {
  ReportsAnalyticsView,
  AuditActivityLogsView,
  DeptSyncAssistantView,
  SettingsView,
} from './components/ReportsAuditUniversalViews';
import { LoadingState } from './components/StatusBadge';
import { StaffScopeProvider } from './components/ProgrammeOptions';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeModule, setActiveModule] = useState('dashboard');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('deptsync_theme') === 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('deptsync_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('deptsync_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingSession(false));
  }, []);

  async function refreshNotifications() {
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setNotifications(res.notifications);
    } catch {
      // Ignore transient errors
    }
  }

  useEffect(() => {
    if (user) {
      refreshNotifications();
      if (window.location.hash.startsWith('#event-reg=') && getAllowedModules(user).includes('events-info')) {
        setActiveModule('events-info');
      }
    } else {
      setNotifications([]);
    }
  }, [user?.id, activeModule]);

  useEffect(() => {
    function onHashChange() {
      if (user && window.location.hash.startsWith('#event-reg=') && getAllowedModules(user).includes('events-info')) {
        setActiveModule('events-info');
      }
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActiveModule('dashboard');
  }

  async function handleMarkRead(id: string) {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  }

  async function handleMarkAllRead() {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <LoadingState label="Restoring DeptSync session..." />
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLoginSuccess={(u) => {
          setUser(u);
          setActiveModule('dashboard');
        }}
      />
    );
  }

  const allowedModules = getAllowedModules(user);
  const currentModule = allowedModules.includes(activeModule) ? activeModule : 'dashboard';

  return (
    <StaffScopeProvider user={user}>
      <AppShell
        user={user}
        activeModule={currentModule}
        allowedModules={allowedModules}
        notifications={notifications}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onNavigate={(mod) => setActiveModule(allowedModules.includes(mod) ? mod : 'dashboard')}
        onLogout={handleLogout}
      >
        {currentModule === 'dashboard' && (
          <DashboardView user={user} allowedModules={allowedModules} onNavigate={setActiveModule} />
        )}
        {currentModule === 'attendance' && <AttendanceView user={user} />}
        {currentModule === 'timetable' && <TimetableView user={user} />}
        {currentModule === 'latecomer' && <LatecomerView user={user} />}
        {currentModule === 'od' && <OdView user={user} />}
        {currentModule === 'leave' && <LeaveView user={user} />}
        {currentModule === 'department-updates' && <DepartmentUpdatesView user={user} />}
        {currentModule === 'classroom-lab' && <ClassroomLabView user={user} />}
        {currentModule === 'hall-booking' && <HallBookingView user={user} />}
        {currentModule === 'gate-pass' && <GatePassView user={user} />}
        {currentModule === 'events-info' && <EventsInfoView user={user} />}
        {currentModule === 'complaints-feedback' && <ComplaintsFeedbackView user={user} />}
        {currentModule === 'lost-found' && <LostFoundView user={user} />}
        {currentModule === 'library' && <LibraryView user={user} />}
        {currentModule === 'hostel' && <HostelView user={user} />}
        {currentModule === 'reports' && <ReportsAnalyticsView user={user} />}
        {currentModule === 'audit' && <AuditActivityLogsView user={user} />}
        {currentModule === 'roster-users' && <RosterAndUsersView user={user} />}
        {currentModule === 'profile' && (
          <ProfileView user={user} onUserUpdated={(updated) => setUser(updated)} />
        )}
        {currentModule === 'assistant' && (
          <DeptSyncAssistantView user={user} allowedModules={allowedModules} />
        )}
        {currentModule === 'notifications' && (
          <NotificationsView
            notifications={notifications}
            onMarkRead={handleMarkRead}
            onMarkAllRead={handleMarkAllRead}
            onNavigate={setActiveModule}
          />
        )}
        {currentModule === 'settings' && (
          <SettingsView
            user={user}
            darkMode={darkMode}
            onToggleTheme={() => setDarkMode((d) => !d)}
          />
        )}
      </AppShell>
    </StaffScopeProvider>
  );
}
