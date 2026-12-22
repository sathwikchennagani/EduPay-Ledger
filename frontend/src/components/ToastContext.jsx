import { createContext, useCallback, useContext, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  X,
} from "lucide-react";

const ToastContext = createContext(null);

const VARIANT_META = {
  success: {
    icon: CheckCircle2,
    border: "border-l-emerald-500 border-emerald-200",
    glow: "shadow-[var(--shadow-glow-success)]",
    bar: "bg-emerald-500",
    iconCls: "bg-emerald-50 text-emerald-600",
    codeCls: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  },
  info: {
    icon: Info,
    border: "border-l-teal-500 border-teal-200",
    glow: "shadow-[var(--shadow-glow-teal)]",
    bar: "bg-teal-500",
    iconCls: "bg-teal-50 text-teal-600",
    codeCls: "bg-teal-50 text-teal-800 ring-teal-200",
  },
  warning: {
    icon: AlertTriangle,
    border: "border-l-amber-500 border-amber-200",
    glow: "shadow-[var(--shadow-glow-warning)]",
    bar: "bg-amber-500",
    iconCls: "bg-amber-50 text-amber-600",
    codeCls: "bg-amber-50 text-amber-800 ring-amber-200",
  },
  pending: {
    icon: Clock,
    border: "border-l-sky-500 border-sky-200",
    glow: "shadow-[var(--shadow-glow-navy)]",
    bar: "bg-sky-500",
    iconCls: "bg-sky-50 text-sky-600",
    codeCls: "bg-sky-50 text-sky-800 ring-sky-200",
  },
  error: {
    icon: AlertCircle,
    border: "border-l-rose-500 border-rose-200",
    glow: "shadow-[var(--shadow-glow-danger)]",
    bar: "bg-rose-500",
    iconCls: "bg-rose-50 text-rose-600",
    codeCls: "bg-rose-50 text-rose-800 ring-rose-200",
  },
};

let toastSeq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    ({ variant = "info", title, message, code, durationMs = 6000 }) => {
      const id = ++toastSeq;
      setToasts((prev) => [{ id, variant, title, message, code, durationMs }, ...prev].slice(0, 4));
      if (durationMs > 0) {
        window.setTimeout(() => dismiss(id), durationMs);
      }
      return id;
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast, dismiss }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="perspective-1000 pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5 sm:right-6"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const meta = VARIANT_META[toast.variant] || VARIANT_META.info;
            const Icon = meta.icon;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, x: 64, scale: 0.88, rotateY: -14 }}
                animate={{ opacity: 1, x: 0, scale: 1, rotateY: 0 }}
                exit={{ opacity: 0, x: 48, scale: 0.9, rotateY: 10 }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}
                role={toast.variant === "error" ? "alert" : "status"}
                className={`pointer-events-auto relative overflow-hidden rounded-[var(--radius-card)] border border-l-4 bg-surface p-4 shadow-lg dark:shadow-none ${meta.border} ${meta.glow}`}
              >
                <div className="flex items-start gap-3">
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.5, rotate: -18 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18, delay: 0.05 }}
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconCls}`}
                  >
                    <Icon className="h-4 w-4" />
                  </motion.span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{toast.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      {toast.message}
                    </p>
                    {toast.code ? (
                      <span
                        className={`mt-2 inline-block rounded px-2 py-0.5 font-mono-tabular text-[11px] font-semibold ring-1 ring-inset ${meta.codeCls}`}
                      >
                        Code: {toast.code}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => dismiss(toast.id)}
                    className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Animated auto-dismiss progress bar */}
                {toast.durationMs > 0 ? (
                  <motion.div
                    aria-hidden="true"
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: toast.durationMs / 1000, ease: "linear" }}
                    style={{ transformOrigin: "left" }}
                    className={`absolute bottom-0 left-0 right-0 h-0.5 opacity-60 ${meta.bar}`}
                  />
                ) : null}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
