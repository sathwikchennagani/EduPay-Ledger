import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp, shortHash } from "../utils/format";

export function TransactionDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [tx, setTx] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [txRes, ledRes] = await Promise.all([
        apiClient.get(`/transactions/${id}`),
        apiClient.get(`/transactions/${id}/ledger`),
      ]);
      setTx(txRes.data?.data || null);
      setLedger(ledRes.data?.data?.events || []);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRelease = async () => {
    setReleasing(true);
    try {
      await apiClient.post(`/admin/transactions/${id}/process`);
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setReleasing(false);
    }
  };

  if (loading) return <LoadingState label="Loading transaction details…" />;
  if (error && !tx) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!tx) return null;

  const backPath = user?.role === "ADMIN" ? "/admin/payments" : "/payments";
  const backLabel = user?.role === "ADMIN" ? "← Back to All Payments" : "← Back to My Payments";
  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={backPath} className="text-xs font-medium text-teal-700 hover:underline">
            {backLabel}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="font-mono-tabular text-2xl font-bold text-slate-900">
              {tx.client_txn_id}
            </h1>
            <StatusBadge value={tx.status} />
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Payment reference · {tx.description || "College fee payment"}
          </p>
        </div>
        {user?.role === "ADMIN" && tx.status === "RECEIVED" && tx.simulation_mode === "HOLD" ? (
          <button
            type="button"
            disabled={releasing}
            onClick={handleRelease}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {releasing ? "Releasing…" : "Release HOLD Transaction"}
          </button>
        ) : null}
      </div>

      {error ? <ErrorState code={error.code} message={error.message} onRetry={load} /> : null}

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Amount</p>
          <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
            {tx.amount} {tx.currency}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Simulation Mode</p>
          <p className="mt-1 text-sm font-medium text-slate-900">{tx.simulation_mode}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Event Count</p>
          <p className="mt-1 font-mono-tabular text-sm font-medium text-slate-900">
            {tx.event_count}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Created At</p>
          <p className="mt-1 text-sm text-slate-700">{formatTimestamp(tx.created_at)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Updated At</p>
          <p className="mt-1 text-sm text-slate-700">{formatTimestamp(tx.updated_at)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Description</p>
          <p className="mt-1 text-sm text-slate-700">{tx.description || "—"}</p>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <p className="text-xs font-semibold uppercase text-slate-500">Last Event Hash (SHA-256)</p>
          <p className="mt-1 break-all font-mono-tabular text-xs text-slate-700">
            {tx.last_event_hash}
          </p>
        </div>
        {tx.rejection_code ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 sm:col-span-2 lg:col-span-3">
            <span className="font-semibold">{tx.rejection_code}:</span> {tx.rejection_reason}
          </div>
        ) : null}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Payment Status Timeline</h2>
          <span className="text-xs text-slate-500">Tamper-evident (not tamper-proof)</span>
        </div>

        <ol className="mt-5 space-y-4">
          {ledger.map((ev) => (
            <li
              key={ev.event_id}
              className="relative rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono-tabular text-xs font-semibold text-white">
                    #{ev.sequence_no}
                  </span>
                  <span className="text-xs text-slate-500">
                    {ev.previous_state || "null"} →
                  </span>
                  <StatusBadge value={ev.new_state} />
                  {ev.reason_code ? (
                    <span className="rounded bg-white px-2 py-0.5 font-mono-tabular text-xs text-slate-700 ring-1 ring-slate-200">
                      {ev.reason_code}
                    </span>
                  ) : null}
                </div>
                <span className="text-xs text-slate-500">{formatTimestamp(ev.created_at)}</span>
              </div>

              <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
                <p title={ev.previous_hash || "null"}>
                  <span className="font-semibold text-slate-700">prev:</span>{" "}
                  <span className="font-mono-tabular">{shortHash(ev.previous_hash)}</span>
                </p>
                <p title={ev.event_hash}>
                  <span className="font-semibold text-slate-700">hash:</span>{" "}
                  <span className="font-mono-tabular">{shortHash(ev.event_hash)}</span>
                </p>
              </div>
              {ev.metadata && Object.keys(ev.metadata).length > 0 ? (
                <pre className="mt-2 overflow-x-auto rounded bg-white p-2 font-mono-tabular text-[11px] text-slate-700 ring-1 ring-slate-200">
                  {JSON.stringify(ev.metadata, null, 2)}
                </pre>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
