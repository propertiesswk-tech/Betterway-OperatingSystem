import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { extractErrorMessage } from './http-messages';

export type ToastKind = 'success' | 'error' | 'warn' | 'info';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title?: string;
  message: string;
  durationMs?: number;
}

type ToastListener = (item: Omit<ToastItem, 'id'>) => void;
const listeners = new Set<ToastListener>();

export function pushToast(item: Omit<ToastItem, 'id'>): void {
  listeners.forEach((fn) => fn(item));
}

export interface ToastApi {
  success: (message: string, title?: string) => void;
  error: (err: unknown, title?: string) => void;
  warn: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const add = useCallback(
    (entry: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = entry.durationMs ?? (entry.kind === 'error' ? 5600 : 3800);
      setItems((prev) => [...prev.slice(-4), { ...entry, id }]);
      if (durationMs > 0) {
        window.setTimeout(() => dismiss(id), durationMs);
      }
    },
    [dismiss],
  );

  useEffect(() => {
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, [add]);

  const apiValue = useMemo<ToastApi>(
    () => ({
      success: (message, title) => add({ kind: 'success', title, message }),
      error: (err, title) => add({ kind: 'error', title: title || 'Action required', message: extractErrorMessage(err) }),
      warn: (message, title) => add({ kind: 'warn', title, message }),
      info: (message, title) => add({ kind: 'info', title, message }),
      dismiss,
    }),
    [add, dismiss],
  );

  return (
    <ToastContext.Provider value={apiValue}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {items.map((item) => {
          const Icon =
            item.kind === 'success'
              ? CheckCircle2
              : item.kind === 'error'
                ? XCircle
                : item.kind === 'warn'
                  ? AlertTriangle
                  : Info;
          return (
            <div key={item.id} className={`toast ${item.kind === 'error' ? 'error' : item.kind}`}>
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                {item.title && <div className="font-semibold text-xs leading-tight mb-0.5">{item.title}</div>}
                <div className="text-xs leading-snug break-words">{item.message}</div>
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="opacity-65 hover:opacity-100 p-0.5 rounded"
                aria-label="Close notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      success: (message, title) => pushToast({ kind: 'success', message, title }),
      error: (err, title) => pushToast({ kind: 'error', message: extractErrorMessage(err), title }),
      warn: (message, title) => pushToast({ kind: 'warn', message, title }),
      info: (message, title) => pushToast({ kind: 'info', message, title }),
      dismiss: () => undefined,
    };
  }
  return ctx;
}
