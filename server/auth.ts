import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthUser, BaseRole, UserDesignation } from '../src/shared/types.ts';
import { sectionMatches } from '../src/shared/academicConfig.ts';

const SECRET_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, key] = parts;
  const keyBuf = Buffer.from(key, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

interface TokenPayload {
  uid: string;
  exp: number;
}

export function signSessionToken(userId: string, ttlMs: number): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SECRET_KEY).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

export function extractTokenFromRequest(req: Request): { token: string | null; viaCookie: boolean } {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return { token: auth.slice(7).trim(), viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.deptsync_session) {
    return { token: cookies.deptsync_session, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

export function hasDesignation(user: AuthUser, designation: string): boolean {
  const now = Date.now();
  return user.designations.some((d: UserDesignation) => {
    if (!d.isActive || d.designation !== designation) return false;
    if (d.expiresAt && new Date(d.expiresAt).getTime() < now) return false;
    return true;
  });
}

export function hasPermission(user: AuthUser, perm: string): boolean {
  if (user.baseRole === 'Super Admin') return true;
  return user.permissions.includes(perm);
}

export function getActiveEventCoordinatorNames(user: AuthUser): string[] {
  const now = Date.now();
  return user.designations
    .filter((d) => {
      if (!d.isActive || d.designation !== 'Event Coordinator') return false;
      if (d.expiresAt && new Date(d.expiresAt).getTime() < now) return false;
      return true;
    })
    .map((d) => d.eventName ?? '')
    .filter(Boolean);
}

export function canAccessModule(user: AuthUser, mod: string): boolean {
  const role: BaseRole = user.baseRole;
  if (role === 'Super Admin') return true;

  switch (mod) {
    case 'dashboard':
    case 'profile':
    case 'assistant':
    case 'notifications':
    case 'settings':
      return true;
    case 'attendance':
      return (
        ['Campus Administrator', 'HOD', 'Student'].includes(role) ||
        (role === 'Faculty/Staff' && (user.staffClassification === 'Faculty Member' || hasPermission(user, 'attendance.take')))
      );
    case 'latecomer':
    case 'department-updates':
    case 'classroom-lab':
    case 'hall-booking':
      return ['Campus Administrator', 'HOD', 'Faculty/Staff', 'Student'].includes(role);
    case 'timetable':
      return ['Campus Administrator', 'HOD', 'Faculty/Staff', 'Lab Incharge', 'Student'].includes(role);
    case 'od':
    case 'leave':
      return [
        'Campus Administrator',
        'HOD',
        'Faculty/Staff',
        'Lab Incharge',
        'Student',
        'Security Personnel',
        'Maintenance Staff',
        'Hostel Warden',
        'Librarian',
      ].includes(role);
    case 'gate-pass':
      return (
        ['Campus Administrator', 'HOD', 'Faculty/Staff', 'Student', 'Security Personnel'].includes(role) ||
        hasPermission(user, 'gatepass.record_departure')
      );
    case 'events-info':
      return [
        'Campus Administrator',
        'HOD',
        'Faculty/Staff',
        'Lab Incharge',
        'Student',
        'Security Personnel',
        'Maintenance Staff',
        'Hostel Warden',
        'Librarian',
      ].includes(role);
    case 'complaints-feedback':
    case 'lost-found':
      return [
        'Campus Administrator',
        'HOD',
        'Faculty/Staff',
        'Lab Incharge',
        'Student',
        'Maintenance Staff',
        'Hostel Warden',
        'Librarian',
      ].includes(role);
    case 'library':
      return [
        'Campus Administrator',
        'HOD',
        'Faculty/Staff',
        'Lab Incharge',
        'Student',
        'Librarian',
      ].includes(role);
    case 'hostel':
      return (
        role === 'Campus Administrator' ||
        role === 'Hostel Warden' ||
        (role === 'Student' && user.isHostelResident) ||
        (role === 'Faculty/Staff' && hasPermission(user, 'hostel.manage'))
      );
    case 'reports':
    case 'audit':
      return ['Campus Administrator', 'HOD', 'Faculty/Staff'].includes(role);
    case 'roster-users':
      return ['Campus Administrator', 'HOD'].includes(role);
    default:
      return false;
  }
}

export function canTakeAttendance(user: AuthUser, classSection?: string): boolean {
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') return false;
  if (user.baseRole === 'HOD') return true;
  if (user.baseRole === 'Faculty/Staff') {
    const isAuthorisedTeacher = user.staffClassification === 'Faculty Member' || hasPermission(user, 'attendance.take');
    if (!isAuthorisedTeacher) return false;
    if (!classSection) return true;
    return (
      user.assignedClasses.length === 0 ||
      user.assignedClasses.some((c) => sectionMatches(c, classSection, user.programme ?? user.department))
    );
  }
  if (user.baseRole === 'Student' && hasPermission(user, 'attendance.take')) {
    if (!classSection) return true;
    return (
      user.assignedClasses.some((c) => sectionMatches(c, classSection, user.programme ?? user.department)) ||
      sectionMatches(user.classSection, classSection, user.programme ?? user.department)
    );
  }
  return false;
}

export function canManageTimetable(user: AuthUser): boolean {
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') return false;
  if (user.baseRole === 'HOD' || user.baseRole === 'Lab Incharge') return true;
  if (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') return true;
  return false;
}

export function canRecordLatecomer(user: AuthUser): boolean {
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Campus Administrator') return false;
  if (user.baseRole === 'HOD') return true;
  if (hasPermission(user, 'latecomer.record')) return true;
  return false;
}

export function canRecordGateTimes(user: AuthUser): boolean {
  if (user.baseRole === 'Super Admin' || user.baseRole === 'Security Personnel') return true;
  return hasPermission(user, 'gatepass.record_departure');
}

export function canPublishCampusEvent(user: AuthUser): {
  allowed: boolean;
  scopedEventNames: string[] | null;
} {
  if (['Super Admin', 'Campus Administrator', 'HOD'].includes(user.baseRole)) {
    return { allowed: true, scopedEventNames: null };
  }
  if (
    (user.baseRole === 'Faculty/Staff' && user.staffClassification === 'Faculty Member') ||
    hasPermission(user, 'updates.publish') ||
    hasDesignation(user, 'Union') ||
    hasDesignation(user, 'Fine Arts Group')
  ) {
    return { allowed: true, scopedEventNames: null };
  }
  const eventNames = getActiveEventCoordinatorNames(user);
  if (eventNames.length > 0) {
    return { allowed: true, scopedEventNames: eventNames };
  }
  return { allowed: false, scopedEventNames: null };
}

export function requireCsrfProtectionIfCookie(req: Request, res: Response, next: NextFunction): void {
  const { viaCookie } = extractTokenFromRequest(req);
  if (viaCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const xrw = req.headers['x-requested-with'];
    if (xrw !== 'DeptSyncClient') {
      res.status(403).json({ error: 'Missing required CSRF protection header.' });
      return;
    }
  }
  next();
}
