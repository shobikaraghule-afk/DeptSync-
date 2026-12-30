import { useEffect, useState } from 'react';
import { getNowKolkata, type KolkataNow } from '../shared/dateTimeValidation';
import type { AttachmentItem } from '../shared/types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

/**
 * Returns live Asia/Kolkata current date/time and refreshes every intervalMs (default 15s)
 * so open forms always display accurate min/max time constraints and IST hints.
 */
export function useKolkataNow(intervalMs = 15000): KolkataNow {
  const [now, setNow] = useState<KolkataNow>(() => getNowKolkata());
  useEffect(() => {
    const tick = () => setNow(getNowKolkata());
    tick();
    const id = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export async function apiFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'DeptSyncClient');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Unexpected response from server.' };
  }

  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
  }

  return data as T;
}

export async function uploadFiles(files: FileList | File[]): Promise<AttachmentItem[]> {
  const form = new FormData();
  const arr = Array.from(files);
  for (const f of arr) {
    form.append('files', f);
  }
  const result = await apiFetch<{ files: AttachmentItem[] }>('/api/uploads', {
    method: 'POST',
    body: form,
  });
  return result.files;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
