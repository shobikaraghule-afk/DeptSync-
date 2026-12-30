import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, UserCheck, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../shared/types';
import { ErrorBanner } from './StatusBadge';

interface DemoDirectoryAccount {
  loginId: string;
  fullName: string;
  displayName?: string;
  baseRole: string;
  classification: string | null;
  officialDesignation?: string | null;
  department: string | null;
  programme?: string | null;
  semester?: string | null;
  rollNumber: string | null;
  classSection: string | null;
  designations?: string[];
}

export function LoginPage({ onLoginSuccess }: { onLoginSuccess: (user: AuthUser) => void }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDirectory, setShowDirectory] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoDirectoryAccount[]>([]);
  const [demoPasswordHint, setDemoPasswordHint] = useState('');

  useEffect(() => {
    const savedId = localStorage.getItem('deptsync_remember_id');
    if (savedId) {
      setLoginId(savedId);
      setRememberMe(true);
    }
    apiFetch<{ accounts: DemoDirectoryAccount[]; demoPasswordHint: string }>('/api/auth/demo-directory')
      .then((res) => {
        setDemoAccounts(res.accounts);
        setDemoPasswordHint(res.demoPasswordHint);
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!loginId.trim() || !password) {
      setError('Please enter both your Login ID and Password.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ loginId: loginId.trim(), password, rememberMe }),
      });
      if (rememberMe) {
        localStorage.setItem('deptsync_remember_id', loginId.trim());
      } else {
        localStorage.removeItem('deptsync_remember_id');
      }
      setAuthToken(res.token);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950">
      {/* Left Section (~42% width on desktop, dark navy) */}
      <div className="lg:w-[42%] bg-gradient-to-br from-[#071429] via-[#0B1F3F] to-[#0D3B4C] text-white p-8 sm:p-10 lg:p-12 flex flex-col justify-between relative overflow-hidden">
        {/* Subtle decorative geometric accents */}
        <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-teal-500/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-sky-500/10 blur-2xl" />

        <div className="relative z-10 space-y-8">
          {/* DeptSync Original Square Logo with CSS rounded corners directly on img — NO white box */}
          <div className="flex items-center gap-4">
            <img
              src="/assets/aistudio/deptsync-logo_4226f795.png"
              alt="DeptSync Logo"
              className="w-16 h-16 rounded-2xl object-cover shadow-lg shrink-0"
              referrerPolicy="no-referrer"
            />
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">DeptSync</h1>
              <p className="text-xs sm:text-sm text-teal-300 font-medium">Developed by Team Pangoverse</p>
            </div>
          </div>

          {/* SDNB Vaishnav College Emblem (circular crop removes white corner margins without distorting artwork) */}
          <div className="pt-4 border-t border-white/10 flex items-center gap-4">
            <img
              src="/assets/aistudio/sdnb-emblem-logo_f9c495f5.png"
              alt="SDNB Vaishnav College for Women Emblem"
              className="w-16 h-16 rounded-full object-cover shrink-0 shadow-md"
              style={{ clipPath: 'circle(48% at 50% 50%)' }}
              referrerPolicy="no-referrer"
            />
            <div>
              <p className="text-base sm:text-lg font-semibold leading-snug text-white">
                SDNB Vaishnav College for Women
              </p>
              <p className="text-xs sm:text-sm text-slate-300">
                Chromepet, Chennai, Tamil Nadu, India
              </p>
            </div>
          </div>

          <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-md">
            An integrated campus management platform connecting students, faculty, staff and administration.
          </p>
        </div>

        <div className="relative z-10 mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span>DeptSync · Team Pangoverse</span>
          <span>Isolated Demonstration Database</span>
        </div>
      </div>

      {/* Right Section (~58% width on desktop, clean light/dark surface) */}
      <div className="lg:w-[58%] flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white dark:bg-slate-950">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Welcome back
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Sign in with your DeptSync Login ID and password to open your role workspace.
            </p>
          </div>

          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="loginId" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Login ID
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="loginId"
                  type="text"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="e.g. DEMO-STU-001 or DEMO-HOD-001"
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-11 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>Remember me</span>
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400">Role verified on server</span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-[#0B1F3F] to-[#0E7490] hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign in to DeptSync'}
            </button>
          </form>

          {/* Documented Demonstration Accounts Drawer */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-900/60">
            <button
              type="button"
              onClick={() => setShowDirectory((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Documented Demonstration Credentials (10 Roles)</span>
              </span>
              {showDirectory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showDirectory && (
              <div className="px-4 pb-4 pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Demo password for all isolated demonstration accounts:{' '}
                  <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">{demoPasswordHint || 'DeptSync@2026'}</code>.
                  These are demonstration records only, not verified college credentials.
                </p>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950">
                  {demoAccounts.map((acc) => (
                    <button
                      key={acc.loginId}
                      type="button"
                      onClick={() => {
                        setLoginId(acc.loginId);
                        setPassword(demoPasswordHint || 'DeptSync@2026');
                        setError(null);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-900 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {acc.displayName || acc.fullName}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 truncate">
                          {acc.officialDesignation || acc.baseRole}
                          {acc.designations && acc.designations.length > 0 ? ` · ${acc.designations.join(', ')}` : ''}
                          {acc.classSection ? ` · ${acc.classSection}` : acc.department ? ` · ${acc.department}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400 shrink-0">
                        {acc.loginId}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
