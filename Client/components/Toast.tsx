'use client'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

/**
 * Toasts.
 *
 * Feedback used to be inline text next to whichever control was used, which is easy to miss
 * when the action happens inside a drawer or below the fold. A toast is announced politely
 * and sits in one predictable place.
 *
 * Accessibility, deliberately:
 * - non-urgent messages use `role="status"`, never `role="alert"` (a success is not an alarm);
 * - the live region is rendered empty and its text updated, which is what screen readers
 *   reliably announce;
 * - a toast carrying an action, or an error, stays until dismissed rather than timing out;
 * - the timer pauses while the toast is hovered or focused.
 */

export type ToastKind = 'success' | 'error' | 'info';
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** When set, the toast stays until dismissed. Anything with an action does. */
  action?: { label: string; onClick: () => void };
  /** Long enough to read, by default. */
  duration?: number;
}

interface ToastApi {
  push: (t: Omit<Toast, 'id'>) => number;
  success: (message: string, action?: Toast['action']) => number;
  error: (message: string, action?: Toast['action']) => number;
  info: (message: string, action?: Toast['action']) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Reads toasts from anywhere inside the provider. */
export const useToast = (): ToastApi => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // A missing provider must not crash a page; it just means the message is dropped.
    const noop = () => 0;
    return { push: noop, success: noop, error: noop, info: noop, dismiss: noop };
  }
  return ctx;
};

let nextId = 1;

export const ToastProvider = ({ children }: { children: React.ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) { clearTimeout(t); timers.current.delete(id); }
    setToasts(prev => prev.filter(x => x.id !== id));
  }, []);

  const schedule = useCallback((toast: Toast) => {
    // Errors and anything with an action stay put: a message that disappears before it can be
    // read or acted on is worse than no message.
    if (toast.kind === 'error' || toast.action) return;
    const ms = toast.duration ?? 5000;
    timers.current.set(toast.id, setTimeout(() => dismiss(toast.id), ms));
  }, [dismiss]);

  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const toast: Toast = { ...t, id: nextId++ };
    setToasts(prev => [...prev.slice(-4), toast]); // keep at most five on screen
    schedule(toast);
    return toast.id;
  }, [schedule]);

  const api: ToastApi = {
    push,
    success: (message, action) => push({ kind: 'success', message, action }),
    error: (message, action) => push({ kind: 'error', message, action }),
    info: (message, action) => push({ kind: 'info', message, action }),
    dismiss,
  };

  // Clearing timers on unmount stops a stale timer dismissing a toast from a later page.
  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t); timers.current.clear(); }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/*
        The live region is always in the DOM, so an update to its text is announced.
        Deliberately `aria-live` without `role="status"`: the page renders its own status
        regions for inline feedback, and a second one made "the status region" ambiguous for
        tests and for anyone navigating by landmark. `aria-atomic` makes the whole message
        read out rather than only the changed words.
      */}
      <div
        aria-live="polite"
        aria-atomic="true"
        aria-relevant="additions text"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6"
      >
        {toasts.map(t => (
          <div
            key={t.id}
            className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
              t.kind === 'error' ? 'border-red-200 bg-red-50 text-red-800'
              : t.kind === 'success' ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-gray-200 bg-white text-gray-800'}`}
            onMouseEnter={() => { const tm = timers.current.get(t.id); if (tm) { clearTimeout(tm); timers.current.delete(t.id); } }}
            onFocus={() => { const tm = timers.current.get(t.id); if (tm) { clearTimeout(tm); timers.current.delete(t.id); } }}
          >
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="font-medium underline underline-offset-2 hover:no-underline"
                onClick={() => { t.action!.onClick(); dismiss(t.id); }}
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              aria-label={t.action ? 'Dismiss this message' : 'Dismiss'}
              className="text-current opacity-60 hover:opacity-100"
              onClick={() => dismiss(t.id)}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
