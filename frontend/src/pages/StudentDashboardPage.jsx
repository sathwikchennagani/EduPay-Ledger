import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  IndianRupee,
  ReceiptText,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui";
import { formatTimestamp } from "../utils/format";

function StudentDashboardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading dashboard">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="skeleton-shimmer h-7 w-52 rounded-lg" />
          <div className="skeleton-shimmer h-4 w-80 max-w-full rounded-md" />
        </div>
        <div className="skeleton-shimmer h-10 w-28 rounded-[var(--radius-control)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)]"
          >
            <div className="flex justify-between">
              <div className="skeleton-shimmer h-3 w-24 rounded-full" />
              <div className="skeleton-shimmer h-9 w-9 rounded-lg" />
            </div>
            <div className="skeleton-shimmer mt-7 h-7 w-28 rounded-md" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="skeleton-shimmer h-5 w-36 rounded-md" />
        <div className="mt-6 space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-10 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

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

  if (loading) return <StudentDashboardSkeleton />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!summary) return null;

  const currencies = summary.totals_by_currency || [];
  const inrTotal = currencies.find((c) => c.currency === "INR")?.committed_amount || "0.00";
  const otherCurrencies = currencies.filter((c) => c.currency !== "INR");

  return (
    <div className="page-fade space-y-6">
      {/* Header banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Student Dashboard</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Track your college fee payments, receipts, and status updates. Simulation only, no real money.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={load}
          >
            Refresh
          </Button>
          <Link to="/pay">
            <Button variant="accent" size="md" leftIcon={<CreditCard className="h-4 w-4" />}>
              Pay Fee
            </Button>
          </Link>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          index={0}
          label="Total Paid (INR)"
          exactValue={`₹${inrTotal}`}
          subtitle="Confirmed INR fee payments"
          icon={IndianRupee}
          tone="teal"
        />
        <StatCard
          index={1}
          label="Successful Payments"
          value={summary.cards.committed}
          subtitle="Committed to ledger"
          icon={CheckCircle2}
          tone="success"
          to="/payments"
        />
        <StatCard
          index={2}
          label="Rejected Payments"
          value={summary.cards.rejected}
          subtitle="Review & resubmit"
          icon={XCircle}
          tone="danger"
          to="/payments"
        />
        <StatCard
          index={3}
          label="Pending Payments"
          value={summary.cards.pending}
          subtitle="Still processing"
          icon={Clock}
          tone="warning"
          to="/payments"
        />
      </div>

      {/* Other currencies */}
      {otherCurrencies.length > 0 ? (
        <Card padded>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
            Other Currencies (kept separate — never summed across currencies)
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {otherCurrencies.map((c) => (
              <div
                key={c.currency}
                className="rounded-lg border border-border-subtle bg-surface-muted px-3.5 py-2 text-sm"
              >
                <span className="font-semibold text-ink-muted">{c.currency}:</span>{" "}
                <span className="font-mono-tabular font-bold text-ink">
                  {c.committed_amount}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Recent Activity */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Your latest simulated fee payment submissions</CardDescription>
          </div>
          <Link
            to="/payments"
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-600 hover:underline"
          >
            View all payments
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyState
              title="No fee payments yet"
              description="Submit your first simulated college fee payment to see receipts and timeline updates here."
              action={
                <Link to="/pay">
                  <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
                    Pay Fee
                  </Button>
                </Link>
              }
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((tx) => (
                <li
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3.5 transition-colors hover:bg-navy-50/50"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-900 ring-1 ring-inset ring-navy-100"
                    >
                      <ReceiptText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <Link
                        to={`/payments/${tx.id}`}
                        className="block truncate text-sm font-semibold text-ink hover:text-teal-700 hover:underline"
                      >
                        {tx.description || "College fee payment"}
                      </Link>
                      <p className="mt-0.5 font-mono-tabular text-xs text-ink-subtle">
                        Ref: {tx.client_txn_id} · {formatTimestamp(tx.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tabular text-sm font-semibold text-ink">
                      {tx.amount} <span className="text-xs font-medium text-ink-subtle">{tx.currency}</span>
                    </span>
                    <StatusBadge value={tx.status} dot />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
