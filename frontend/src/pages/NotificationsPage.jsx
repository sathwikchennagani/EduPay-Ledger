import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { formatTimestamp } from "../utils/format";

const KIND_STYLES = {
  success: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
  error: "border-rose-200 bg-rose-50/70 text-rose-900",
  warning: "border-amber-200 bg-amber-50/70 text-amber-900",
  pending: "border-sky-200 bg-sky-50/70 text-sky-900",
  info: "border-teal-200 bg-teal-50/70 text-teal-900",
};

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
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            Messages about your own fee payment submissions, retries, and status updates ({total}).
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <LoadingState label="Loading your notifications…" />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No notifications yet"
          description="Submit a fee payment and updates about approvals, rejections, or blocked duplicate retries will appear here."
          action={
            <Link
              to="/pay"
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Pay Fee
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((note) => (
            <div
              key={note.id}
              className={`rounded-xl border p-4 shadow-sm ${
                KIND_STYLES[note.kind] || KIND_STYLES.info
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{note.title}</p>
                  <p className="mt-1 text-xs leading-relaxed opacity-90">{note.message}</p>
                </div>
                <span className="text-xs opacity-75">{formatTimestamp(note.created_at)}</span>
              </div>
              {note.transaction_id ? (
                <div className="mt-2">
                  <Link
                    to={`/payments/${note.transaction_id}`}
                    className="text-xs font-semibold underline-offset-2 hover:underline"
                  >
                    View payment status timeline →
                  </Link>
                </div>
              ) : null}
            </div>
          ))}

          <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
