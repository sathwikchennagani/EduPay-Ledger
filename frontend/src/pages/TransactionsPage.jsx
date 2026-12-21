import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp } from "../utils/format";

export function TransactionsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const detailPrefix = isAdmin ? "/admin/payments" : "/payments";
  const [searchParams, setSearchParams] = useSearchParams();
  const userIdFilter = isAdmin ? searchParams.get("user_id") || "" : "";
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [currency, setCurrency] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize, ...appliedFilters };
      if (userIdFilter) params.user_id = userIdFilter;
      const res = await apiClient.get("/transactions", { params });
      const payload = res.data?.data;
      setItems(payload?.items || []);
      setTotal(payload?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page, appliedFilters, userIdFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const applyFilters = (e) => {
    e.preventDefault();
    const next = {};
    if (search.trim()) next.search = search.trim();
    if (status) next.status = status;
    if (currency) next.currency = currency;
    if (minAmount.trim()) next.min_amount = minAmount.trim();
    if (maxAmount.trim()) next.max_amount = maxAmount.trim();
    setPage(1);
    setAppliedFilters(next);
  };

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setCurrency("");
    setMinAmount("");
    setMaxAmount("");
    setPage(1);
    setAppliedFilters({});
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isAdmin ? "All Payments" : "My Payments"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin
              ? `All student fee payments across EduPay Ledger (${total} matching).`
              : `Your fee payment history, receipts, and status timelines (${total} matching).`}
          </p>
        </div>
        {!isAdmin ? (
          <Link
            to="/pay"
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            Pay Fee
          </Link>
        ) : null}
      </div>

      {userIdFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
          <span>
            Showing payment history for student ID:{" "}
            <span className="font-mono-tabular font-semibold">{userIdFilter}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("user_id");
              setSearchParams(next);
              setPage(1);
            }}
            className="font-semibold underline hover:text-teal-700"
          >
            Show all students
          </button>
        </div>
      ) : null}

      <form
        onSubmit={applyFilters}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6"
      >
        <input
          type="text"
          placeholder="Search ID or description"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm lg:col-span-2"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          <option value="COMMITTED">COMMITTED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="RECEIVED">RECEIVED</option>
          <option value="VALIDATED">VALIDATED</option>
          <option value="PROCESSING">PROCESSING</option>
        </select>
        <select
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All currencies</option>
          <option value="USD">USD</option>
          <option value="INR">INR</option>
          <option value="EUR">EUR</option>
          <option value="GBP">GBP</option>
        </select>
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="decimal"
            placeholder="Min"
            value={minAmount}
            onChange={(e) => setMinAmount(e.target.value)}
            className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="text"
            inputMode="decimal"
            placeholder="Max"
            value={maxAmount}
            onChange={(e) => setMaxAmount(e.target.value)}
            className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            className="flex-1 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Filter
          </button>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Reset
          </button>
        </div>
      </form>

      {loading ? (
        <LoadingState label="Loading transactions…" />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No fee payments found"
          description="Try adjusting your filters or submit a simulated college fee payment."
          action={
            !isAdmin ? (
              <Link
                to="/pay"
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Pay Fee
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Payment Reference</th>
                  {isAdmin ? <th className="px-4 py-3">Student</th> : null}
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Steps</th>
                  <th className="px-4 py-3">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono-tabular">
                      <Link
                        to={`${detailPrefix}/${tx.id}`}
                        className="font-medium text-blue-900 hover:text-teal-700 hover:underline"
                      >
                        {tx.client_txn_id}
                      </Link>
                      {tx.description ? (
                        <p className="mt-0.5 max-w-xs truncate font-sans text-xs text-slate-500">
                          {tx.description}
                        </p>
                      ) : null}
                    </td>
                    {isAdmin ? (
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <Link
                          to={`/admin/payments?user_id=${tx.user_id}`}
                          className="hover:text-teal-700 hover:underline"
                        >
                          {tx.student_email || tx.user_id}
                        </Link>
                      </td>
                    ) : null}
                    <td className="px-4 py-3 font-mono-tabular font-medium text-slate-900">
                      {tx.amount} <span className="text-slate-500">{tx.currency}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={tx.status} />
                      {tx.rejection_code ? (
                        <span className="ml-2 font-mono-tabular text-xs text-rose-600">
                          {tx.rejection_code}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{tx.simulation_mode}</td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-700">{tx.event_count}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatTimestamp(tx.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Page {page} of {totalPages} ({total} total)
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
