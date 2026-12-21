import { createContext, useCallback, useContext, useState } from "react";

const ToastContext = createContext(null);

const VARIANT_STYLES = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  info: "border-teal-200 bg-teal-50 text-teal-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  pending: "border-sky-200 bg-sky-50 text-sky-900",
  error: "border-rose-200 bg-rose-50 text-rose-900",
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
      setToasts((prev) => [{ id, variant, title, message, code }, ...prev].slice(0, 4));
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
        className="pointer-events-none fixed right-4 top-16 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5 sm:right-6"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.variant === "error" ? "alert" : "status"}
            className={`toast-slide pointer-events-auto rounded-xl border p-4 shadow-lg ${
              VARIANT_STYLES[toast.variant] || VARIANT_STYLES.info
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{toast.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed opacity-90">{toast.message}</p>
                {toast.code ? (
                  <p className="mt-1 font-mono-tabular text-[11px] font-semibold opacity-80">
                    Code: {toast.code}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismiss(toast.id)}
                className="rounded-md px-1.5 py-0.5 text-xs font-semibold opacity-70 hover:opacity-100"
              >
                ×
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
