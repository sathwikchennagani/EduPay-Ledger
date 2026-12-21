import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp, shortHash } from "../utils/format";

export function DuplicatesPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [attemptType, setAttemptType] = useState("");
  const [keySearch, setKeySearch] = useState("");
  const [applied, setApplied] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize, ...applied };
      const res = await apiClient.get("/duplicates", { params });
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

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Duplicate Detection</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every identical replay and mismatched payload conflict (`ERR_005`) recorded by PostgreSQL ({total} attempts).
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = {};
          if (attemptType) next.attempt_type = attemptType;
          if (keySearch.trim()) next.idempotency_key = keySearch.trim();
          setPage(1);
          setApplied(next);
        }}
        className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <input
          type="text"
          placeholder="Search idempotency key"
          value={keySearch}
          onChange={(e) => setKeySearch(e.target.value)}
          className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          value={attemptType}
          onChange={(e) => setAttemptType(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All types</option>
          <option value="REPLAY">REPLAY</option>
          <option value="PAYLOAD_CONFLICT">PAYLOAD_CONFLICT</option>
        </select>
        <button
          type="submit"
          className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Filter
        </button>
      </form>

      {loading ? (
        <LoadingState label="Loading duplicate attempts…" />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No duplicate attempts detected"
          description="Use the simulation panel on Submit Transaction to trigger replays or payload conflicts."
          action={
            <Link
              to="/submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Open Simulation Panel
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Idempotency Key</th>
                  <th className="px-4 py-3">Original Txn</th>
                  <th className="px-4 py-3">Request Hash</th>
                  <th className="px-4 py-3">Detected At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((dup) => (
                  <tr key={dup.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <StatusBadge value={dup.attempt_type} />
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-800">
                      {dup.idempotency_key}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular">
                      <Link
                        to={`/transactions/${dup.transaction_id}`}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        {dup.client_txn_id || shortHash(dup.transaction_id)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-500" title={dup.request_hash}>
                      {shortHash(dup.request_hash)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                      {formatTimestamp(dup.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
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
