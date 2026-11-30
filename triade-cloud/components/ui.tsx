'use client';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { I } from './markdown';

export function Icon({ name, className }: { name: string; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[name] || '' }} />;
}

export const ROLE_META = {
  architect: { label: 'Architecte', icon: 'architect', color: 'var(--architect)', soft: 'var(--architect-soft)' },
  designer: { label: 'Designer', icon: 'designer', color: 'var(--designer)', soft: 'var(--designer-soft)' },
  coder: { label: 'Codeur', icon: 'coder', color: 'var(--coder)', soft: 'var(--coder-soft)' },
  system: { label: 'Triade', icon: 'system', color: 'var(--system)', soft: 'var(--surface-2)' },
} as const;
export type RoleKey = keyof typeof ROLE_META;
export const roleMeta = (r?: string | null) => ROLE_META[(r as RoleKey) in ROLE_META ? (r as RoleKey) : 'system'];
export const roleVars = (r?: string | null) => ({ '--c': roleMeta(r).color, '--soft': roleMeta(r).soft }) as React.CSSProperties;

type Toast = { id: number; message: string; kind: 'success' | 'error' };
const ToastCtx = createContext<(message: string, kind?: 'success' | 'error') => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'error' ? 'alert' : 'check'} />
            <div>{t.message}</div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Erreur ${res.status}`), { status: res.status, code: data.code });
  return data as T;
}

export function timeAgo(ts: string | number) {
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(ts).toLocaleDateString('fr-FR');
}

export function TriadeMark({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" style={{ width: size, height: size }}>
      <path d="M16 4 28 26H4Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" opacity=".35" />
      <circle cx="16" cy="5" r="3.2" fill="var(--architect)" stroke="none" />
      <circle cx="4.5" cy="25.5" r="3.2" fill="var(--designer)" stroke="none" />
      <circle cx="27.5" cy="25.5" r="3.2" fill="var(--coder)" stroke="none" />
    </svg>
  );
}

export const STATUS: Record<string, [string, string]> = {
  queued: ['En file', 'pill-running'],
  running: ['En cours', 'pill-running'],
  done: ['Terminé', 'pill-success'],
  warning: ['Vérifs en échec', 'pill-warning'],
  error: ['Erreur', 'pill-danger'],
  stopped: ['Arrêté', ''],
};
