import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp } from "../utils/format";

export function AdminPanelPage() {
  const { user: currentAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [held, setHeld] = useState([]);
  const [verifyReport, setVerifyReport] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionBusy, setActionBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, hRes] = await Promise.all([
        apiClient.get("/admin/users", { params: { page: 1, page_size: 50 } }),
        apiClient.get("/transactions", { params: { status: "RECEIVED", page: 1, page_size: 50 } }),
      ]);
      setUsers(uRes.data?.data?.items || []);
      setHeld(hRes.data?.data?.items || []);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runVerify = async () => {
    setVerifying(true);
    setError(null);
    try {
      const res = await apiClient.get("/admin/ledger/verify");
      setVerifyReport(res.data?.data || null);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setVerifying(false);
    }
  };

  const toggleActive = async (targetUser) => {
    setActionBusy(targetUser.id);
    setError(null);
    try {
      await apiClient.patch(`/admin/users/${targetUser.id}`, {
        is_active: !targetUser.is_active,
      });
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setActionBusy(null);
    }
  };

  const releaseHold = async (txId) => {
    setActionBusy(txId);
    setError(null);
    try {
      await apiClient.post(`/admin/transactions/${txId}/process`);
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setActionBusy(null);
    }
  };

  if (loading) return <LoadingState label="Loading admin controls…" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Users & Pending Reviews</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage Student & Admin accounts, release held fee payments, and run ledger integrity checks.
        </p>
      </div>

      {error ? <ErrorState code={error.code} message={error.message} onRetry={load} /> : null}

      {/* Ledger integrity verifier */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Ledger Integrity Verification</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Recomputes every per-transaction SHA-256 chain. Tamper-evident, not tamper-proof.
            </p>
          </div>
          <button
            type="button"
            disabled={verifying}
            onClick={runVerify}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {verifying ? "Verifying…" : "Verify All Chains"}
          </button>
        </div>

        {verifyReport ? (
          <div
            className={`mt-4 rounded-lg border p-4 text-sm ${
              verifyReport.valid
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <p className="font-semibold">
              {verifyReport.valid ? "ALL CHAINS VALID" : "TAMPER DETECTED"}
            </p>
            <p className="mt-1 text-xs">
              Checked {verifyReport.transactions_checked} transactions and{" "}
              {verifyReport.events_checked} ledger events.
            </p>
            <p className="mt-1 text-xs opacity-80">{verifyReport.tamper_model}</p>
            {verifyReport.first_broken_event ? (
              <pre className="mt-2 overflow-x-auto rounded bg-white p-2 font-mono-tabular text-[11px] text-rose-800">
                {JSON.stringify(verifyReport.first_broken_event, null, 2)}
              </pre>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Held transactions queue */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Pending / Held Transactions ({held.length})
        </h2>
        {held.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No pending HOLD transactions"
              description="Submit a transaction with simulation_mode=HOLD to test admin release."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Client Txn ID</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {held.map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-3 py-2 font-mono-tabular">
                      <Link to={`/admin/payments/${tx.id}`} className="text-blue-900 hover:text-teal-700 hover:underline">
                        {tx.client_txn_id}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono-tabular">
                      {tx.amount} {tx.currency}
                    </td>
                    <td className="px-3 py-2">{tx.simulation_mode}</td>
                    <td className="px-3 py-2 text-slate-500">{formatTimestamp(tx.created_at)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={actionBusy === tx.id}
                        onClick={() => releaseHold(tx.id)}
                        className="rounded-md bg-blue-700 px-3 py-1 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        {actionBusy === tx.id ? "Releasing…" : "Release"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Users management */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Users ({users.length})</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Created</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === currentAdmin?.id;
                return (
                  <tr key={u.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{u.email}</td>
                    <td className="px-3 py-2">
                      <StatusBadge value={u.role} />
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge value={u.is_active ? "ACTIVE" : "INACTIVE"} />
                    </td>
                    <td className="px-3 py-2 text-slate-500">{formatTimestamp(u.created_at)}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/admin/payments?user_id=${u.id}`}
                          className="rounded-md border border-teal-200 bg-teal-50 px-3 py-1 font-medium text-teal-800 hover:bg-teal-100"
                        >
                          View Payments
                        </Link>
                        <button
                          type="button"
                          disabled={isSelf || actionBusy === u.id}
                          title={isSelf ? "Cannot deactivate your own admin account" : ""}
                          onClick={() => toggleActive(u)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
