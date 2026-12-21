import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp } from "../utils/format";

export function AnomaliesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [status, setStatus] = useState("");
  const [ruleCode, setRuleCode] = useState("");
  const [applied, setApplied] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize, ...applied };
      const res = await apiClient.get("/anomalies", { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page, applied]);

  useEffect(() => {
    load();
  }, [load]);

  const setAlertStatus = async (alertId, nextStatus) => {
    setUpdatingId(alertId);
    try {
      await apiClient.patch(`/admin/anomalies/${alertId}`, { status: nextStatus });
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setUpdatingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Anomaly Alerts</h1>
        <p className="mt-1 text-sm text-slate-600">
          Post-commit rule alerts (`DUPLICATE_BURST`, `EXCESSIVE_FAILURES`, `LARGE_AMOUNT`, `HIGH_FREQUENCY`) ({total} total).
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = {};
          if (status) next.status = status;
          if (ruleCode) next.rule_code = ruleCode;
          setPage(1);
          setApplied(next);
        }}
        className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <select
          value={ruleCode}
          onChange={(e) => setRuleCode(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All rules</option>
          <option value="DUPLICATE_BURST">DUPLICATE_BURST</option>
          <option value="EXCESSIVE_FAILURES">EXCESSIVE_FAILURES</option>
          <option value="LARGE_AMOUNT">LARGE_AMOUNT</option>
          <option value="HIGH_FREQUENCY">HIGH_FREQUENCY</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="REVIEWED">REVIEWED</option>
          <option value="DISMISSED">DISMISSED</option>
        </select>
        <button
          type="submit"
          className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Filter
        </button>
      </form>

      {loading ? (
        <LoadingState label="Loading anomaly alerts…" />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No anomaly alerts found"
          description="Try firing 10 parallel copies or submitting a large transaction (≥ 80% of currency limit)."
        />
      ) : (
        <div className="space-y-4">
          {items.map((alert) => (
            <div
              key={alert.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-slate-900">
                    {alert.rule_code}
                  </span>
                  <StatusBadge value={alert.severity} />
                  <StatusBadge value={alert.status} />
                </div>
                <span className="text-xs text-slate-500">
                  Window: {formatTimestamp(alert.window_start)}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                {alert.transaction_id ? (
                  <Link
                    to={`/admin/payments/${alert.transaction_id}`}
                    className="font-medium text-blue-900 hover:text-teal-700 hover:underline"
                  >
                    Payment Reference: {alert.client_txn_id || alert.transaction_id}
                  </Link>
                ) : null}
                <span>Created: {formatTimestamp(alert.created_at)}</span>
              </div>

              <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-50 p-3 font-mono-tabular text-[11px] text-slate-700 ring-1 ring-slate-200">
                {JSON.stringify(alert.details, null, 2)}
              </pre>

              {user?.role === "ADMIN" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {["OPEN", "REVIEWED", "DISMISSED"].map((next) =>
                    alert.status !== next ? (
                      <button
                        key={next}
                        type="button"
                        disabled={updatingId === alert.id}
                        onClick={() => setAlertStatus(alert.id, next)}
                        className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Mark {next}
                      </button>
                    ) : null
                  )}
                </div>
              ) : null}
            </div>
          ))}

          <div className="flex items-center justify-between text-xs text-slate-600">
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
