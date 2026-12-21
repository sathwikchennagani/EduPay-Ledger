import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp, shortHash } from "../utils/format";

export function LedgerPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [newState, setNewState] = useState("");
  const [appliedState, setAppliedState] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize };
      if (appliedState) params.new_state = appliedState;
      const res = await apiClient.get("/ledger", { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page, appliedState]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transaction Ledger</h1>
          <p className="mt-1 text-sm text-slate-600">
            Append-only SHA-256 hash-chained state transitions ({total} events). Tamper-evident, not tamper-proof.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedState(newState);
          }}
          className="flex gap-2"
        >
          <select
            value={newState}
            onChange={(e) => setNewState(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All states</option>
            <option value="RECEIVED">RECEIVED</option>
            <option value="VALIDATED">VALIDATED</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="COMMITTED">COMMITTED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Filter
          </button>
        </form>
      </div>

      {loading ? (
        <LoadingState label="Loading ledger events…" />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No ledger events recorded"
          description="Submit a simulated transaction to generate hash-chained ledger events."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Transaction</th>
                  <th className="px-4 py-3">Seq</th>
                  <th className="px-4 py-3">Transition</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Hash Link</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((ev) => (
                  <tr key={ev.event_id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono-tabular">
                      <Link
                        to={`/transactions/${ev.transaction_id}`}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        {ev.client_txn_id || shortHash(ev.transaction_id)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-700">#{ev.sequence_no}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="text-slate-500">{ev.previous_state || "null"} → </span>
                      <StatusBadge value={ev.new_state} />
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-600">
                      {ev.reason_code || "—"}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-500" title={ev.event_hash}>
                      {shortHash(ev.event_hash)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                      {formatTimestamp(ev.created_at)}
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
