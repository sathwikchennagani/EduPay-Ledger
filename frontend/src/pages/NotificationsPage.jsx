import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Info,
  RefreshCw,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState } from "../components/StateViews";
import { Button, Card } from "../components/ui";
import { formatTimestamp } from "../utils/format";

const KIND_META = {
  success: {
    border: "border-l-emerald-500 border-emerald-200",
    iconBg: "bg-emerald-50 text-emerald-600",
    icon: CheckCircle2,
  },
  error: {
    border: "border-l-rose-500 border-rose-200",
    iconBg: "bg-rose-50 text-rose-600",
    icon: AlertCircle,
  },
  warning: {
    border: "border-l-amber-500 border-amber-200",
    iconBg: "bg-amber-50 text-amber-600",
    icon: AlertTriangle,
  },
  pending: {
    border: "border-l-sky-500 border-sky-200",
    iconBg: "bg-sky-50 text-sky-600",
    icon: Clock,
  },
  info: {
    border: "border-l-teal-500 border-teal-200",
    iconBg: "bg-teal-50 text-teal-600",
    icon: Info,
  },
};

function NotificationsSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading notifications">
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i} padded>
          <div className="flex items-start gap-3">
            <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <div className="skeleton-shimmer h-4 w-52 rounded-full" />
              <div className="skeleton-shimmer h-3.5 w-full max-w-md rounded-full" />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function NotificationsPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get("/notifications", {
        params: { page, page_size: pageSize },
      });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Notifications</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Messages about your own fee payment submissions, retries, and status updates ({total}).
          </p>
        </div>
        <Button
          variant="secondary"
          size="md"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          onClick={load}
        >
          Refresh
        </Button>
      </div>

      {loading ? (
        <NotificationsSkeleton />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications yet"
          description="Submit a fee payment and updates about approvals, rejections, or blocked duplicate retries will appear here."
          action={
            <Link to="/pay">
              <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
                Pay Fee
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((note, idx) => {
            const meta = KIND_META[note.kind] || KIND_META.info;
            const Icon = meta.icon;
            return (
              <motion.div
                key={note.id}
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  type: "spring",
                  stiffness: 360,
                  damping: 28,
                  delay: Math.min(idx * 0.04, 0.25),
                }}
                className={`card-lift rounded-[var(--radius-card)] border border-l-4 bg-surface p-4 shadow-[var(--shadow-card)] ${meta.border}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.iconBg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{note.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">{note.message}</p>
                      {note.transaction_id ? (
                        <Link
                          to={`/payments/${note.transaction_id}`}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                        >
                          View payment status timeline
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-ink-subtle">
                    {formatTimestamp(note.created_at)}
                  </span>
                </div>
              </motion.div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-ink-muted">
            <span>
              Page <strong className="text-ink">{page}</strong> of{" "}
              <strong className="text-ink">{totalPages}</strong>
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
