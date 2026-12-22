import { AlertCircle, Inbox, Loader2, RefreshCw } from "lucide-react";
import { Button } from "./ui";

export function LoadingState({ label = "Loading data…" }) {
  return (
    <div className="flex items-center justify-center rounded-[var(--radius-card)] border border-border-subtle bg-surface py-14 text-sm text-ink-muted shadow-[var(--shadow-card)]">
      <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-teal-600" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, description, action, icon: Icon = Inbox }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-slate-300 bg-surface-muted/60 px-6 py-14 text-center">
      <span
        aria-hidden="true"
        className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-navy-50 text-navy-900 ring-1 ring-inset ring-navy-100"
      >
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description ? (
        <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-subtle">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, code, onRetry }) {
  return (
    <div
      role="alert"
      className="rounded-[var(--radius-card)] border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {code ? `${code}: ` : ""}Request failed
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-rose-700">
              {message || "Unable to load data from the API."}
            </p>
          </div>
        </div>
        {onRetry ? (
          <Button
            variant="softDanger"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onRetry}
          >
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}
