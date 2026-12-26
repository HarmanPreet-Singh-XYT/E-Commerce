"use client"
import React from 'react'

// The admin and seller screens are the store's own accounting: always in the store's currency, whatever a shopper chose.
export { baseMoney as money, when } from './format'

const STATUS_STYLES: Record<string, string> = {
  Pending: 'bg-gray-100 text-gray-700', Confirmed: 'bg-blue-100 text-blue-700', Processing: 'bg-primary-100 text-primary-700',
  Shipped: 'bg-amber-100 text-amber-800', Delivered: 'bg-green-100 text-green-700', Cancelled: 'bg-red-100 text-red-700',
  Failed: 'bg-red-100 text-red-700', Refunded: 'bg-purple-100 text-purple-700', 'Partially Refunded': 'bg-purple-100 text-purple-700',
  Requested: 'bg-blue-100 text-blue-700', Approved: 'bg-primary-100 text-primary-700', Rejected: 'bg-red-100 text-red-700', Received: 'bg-amber-100 text-amber-800',
};
/** `value` picks the colour; `label` (when different) is the wording, so "Confirmed" green can read "Active" or "Paid". */
export const Badge = ({ value, label }: { value: string; label?: string }) => (
  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[value] ?? 'bg-gray-100 text-gray-700'}`}>{label ?? value}</span>
);

export const Card = ({ title, children, action }: { title?: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-xs">
    {(title || action) && <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-gray-900">{title}</h2>{action}</div>}
    {children}
  </section>
);

export const Stat = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
  <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-xs">
    <div className="text-xs uppercase tracking-wide text-gray-500">{label}</div>
    <div className="mt-1 text-2xl font-semibold text-gray-900">{value}</div>
    {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
  </div>
);

export const Button = ({ variant = 'primary', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'dangerGhost' }) => {
  const styles = { primary: 'bg-primary-600 text-white hover:bg-primary-500', ghost: 'border border-gray-300 text-gray-700 hover:bg-gray-50', danger: 'bg-red-600 text-white hover:bg-red-500', dangerGhost: 'border border-red-200 text-red-700 hover:bg-red-50' }[variant];
  return <button {...p} className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${p.className ?? ''}`} />;
};

export const inputCls = 'rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600';

export const Notice = ({ kind, children }: { kind: 'error' | 'ok'; children: React.ReactNode }) => (
  <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-md px-3 py-2 text-sm ${kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{children}</div>
);

export const Empty = ({ children }: { children: React.ReactNode }) => <div className="py-10 text-center text-sm text-gray-500">{children}</div>;

export const Pager = ({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) => {
  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.min(Math.max(1, page), pages);
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-gray-600">
      <span>{total} result{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <Button variant="ghost" disabled={current <= 1} onClick={() => onPage(current - 1)}>Previous</Button>
        <span>Page {current} of {pages}</span>
        <Button variant="ghost" disabled={current >= pages} onClick={() => onPage(current + 1)}>Next</Button>
      </div>
    </div>
  );
};

/** Runs an admin action and reports the backend's own error message when it fails. */
export async function run(setMsg: (m: { kind: 'error' | 'ok'; text: string } | null) => void, fn: () => Promise<{ status: number; error?: string }>, okText: string) {
  setMsg(null);
  const r = await fn();
  if (r.status >= 200 && r.status < 300) { setMsg({ kind: 'ok', text: okText }); return true; }
  setMsg({ kind: 'error', text: r.error ?? `Request failed (${r.status})` });
  return false;
}
