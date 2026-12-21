import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp } from "../utils/format";

export function StudentDashboardPage() {
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, txRes] = await Promise.all([
        apiClient.get("/dashboard/summary"),
        apiClient.get("/transactions", { params: { page: 1, page_size: 5 } }),
      ]);
      setSummary(sumRes.data?.data || null);
      setRecent(txRes.data?.data?.items || []);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState label="Loading your fee dashboard…" />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!summary) return null;

  const currencies = summary.totals_by_currency || [];
  const inrTotal = currencies.find((c) => c.currency === "INR")?.committed_amount || "0.00";
  const otherCurrencies = currencies.filter((c) => c.currency !== "INR");

  const statCards = [
    { label: "Total Paid (INR)", value: `₹${inrTotal}`, sub: "Confirmed INR fee payments" },
    { label: "Successful Payments", value: summary.cards.committed, sub: "Committed to ledger" },
    { label: "Rejected Payments", value: summary.cards.rejected, sub: "Review & resubmit" },
    { label: "Pending Payments", value: summary.cards.pending, sub: "Still processing" },
  ];

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Student Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track your college fee payments, receipts, and status updates. Simulation only, no real money.
          </p>
        </div>
        <Link
          to="/pay"
          className="rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
        >
          Pay Fee
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="card-lift rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {card.label}
            </p>
            <p className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
          </div>
        ))}
      </div>

      {otherCurrencies.length > 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Other Currencies (kept separate — never summed across currencies)
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {otherCurrencies.map((c) => (
              <div
                key={c.currency}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm"
              >
                <span className="font-semibold text-slate-600">{c.currency}:</span>{" "}
                <span className="font-mono-tabular font-bold text-slate-900">
                  {c.committed_amount}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
          <Link to="/payments" className="text-xs font-semibold text-teal-700 hover:underline">
            View all payments →
          </Link>
        </div>

        {recent.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No fee payments yet"
              description="Submit your first simulated college fee payment to see receipts and timeline updates here."
              action={
                <Link
                  to="/pay"
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Pay Fee
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {recent.map((tx) => (
              <li key={tx.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link
                    to={`/payments/${tx.id}`}
                    className="font-medium text-slate-900 hover:text-teal-700 hover:underline"
                  >
                    {tx.description || "College fee payment"}
                  </Link>
                  <p className="mt-0.5 font-mono-tabular text-xs text-slate-500">
                    Reference: {tx.client_txn_id} · {formatTimestamp(tx.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-tabular text-sm font-semibold text-slate-900">
                    {tx.amount} {tx.currency}
                  </span>
                  <StatusBadge value={tx.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
