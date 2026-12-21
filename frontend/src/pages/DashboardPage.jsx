import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";

const STATUS_COLORS = {
  COMMITTED: "#059669",
  REJECTED: "#e11d48",
  RECEIVED: "#d97706",
  VALIDATED: "#0284c7",
  PROCESSING: "#1d4ed8",
};

export function DashboardPage() {
  const [summary, setSummary] = useState(null);
  const [selectedCurrency, setSelectedCurrency] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get("/dashboard/summary");
      const data = res.data?.data;
      setSummary(data);
      const currencies = (data?.totals_by_currency || []).map((c) => c.currency);
      setSelectedCurrency((prev) => (prev && currencies.includes(prev) ? prev : currencies[0] || ""));
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const statusChartData = useMemo(() => {
    if (!summary?.status_breakdown) return [];
    return Object.entries(summary.status_breakdown).map(([status, count]) => ({
      status,
      count,
      fill: STATUS_COLORS[status] || "#1d4ed8",
    }));
  }, [summary]);

  // Keep daily volume strictly filtered to ONE currency so amounts are never summed across currencies.
  const volumeChartData = useMemo(() => {
    if (!summary?.volume_over_time || !selectedCurrency) return [];
    return summary.volume_over_time
      .filter((row) => row.currency === selectedCurrency)
      .map((row) => ({
        date: row.date,
        count: row.count,
        amountLabel: row.amount,
        amountNumeric: Number(row.amount), // Recharts bar height only; exact string shown in tooltip & table.
      }));
  }, [summary, selectedCurrency]);

  if (loading) return <LoadingState label="Loading dashboard summary…" />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!summary) return null;

  const cards = [
    { label: "Total Transactions", value: summary.cards.total, to: "/transactions" },
    { label: "Committed", value: summary.cards.committed, to: "/transactions" },
    { label: "Rejected", value: summary.cards.rejected, to: "/transactions" },
    { label: "Duplicate Attempts", value: summary.cards.duplicate_attempts, to: "/duplicates" },
    { label: "Pending", value: summary.cards.pending, to: "/transactions" },
    { label: "Open Suspicious Activities", value: summary.cards.open_anomalies, to: "/anomalies" },
  ];

  const currencies = summary.totals_by_currency || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live metrics computed directly from PostgreSQL. Amounts are never summed across currencies.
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

      {/* 6 summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <Link
            key={card.label}
            to={card.to}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-blue-300"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {card.label}
            </p>
            <p className="mt-2 font-mono-tabular text-3xl font-bold text-slate-900">
              {card.value}
            </p>
          </Link>
        ))}
      </div>

      {/* Committed totals strictly per currency */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Committed Totals by Currency</h2>
          <span className="text-xs text-slate-500">Exact decimal strings — never combined</span>
        </div>
        {currencies.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No committed transactions yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {currencies.map((row) => (
              <div
                key={row.currency}
                className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>{row.currency}</span>
                  <span>{row.count} tx</span>
                </div>
                <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
                  {row.committed_amount}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {summary.cards.total === 0 ? (
        <EmptyState
          title="No transaction activity yet"
          description="Submit your first simulated transaction or run the simulation panel to populate charts."
          action={
            <Link
              to="/submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Submit Transaction
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Status breakdown chart */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Status Breakdown</h2>
            <p className="mt-0.5 text-xs text-slate-500">Transaction counts by ledger state</p>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="status" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {statusChartData.map((entry) => (
                      <Cell key={entry.status} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Volume over time chart (single currency at a time) */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Volume Over Time</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Daily committed volume for a single currency
                </p>
              </div>
              {currencies.length > 0 ? (
                <select
                  aria-label="Chart currency"
                  value={selectedCurrency}
                  onChange={(e) => setSelectedCurrency(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {currencies.map((c) => (
                    <option key={c.currency} value={c.currency}>
                      {c.currency}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {volumeChartData.length === 0 ? (
              <p className="mt-10 text-center text-sm text-slate-500">
                No committed volume yet for {selectedCurrency || "any currency"}.
              </p>
            ) : (
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={volumeChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#475569" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#475569" }} />
                    <Tooltip
                      formatter={(_value, _name, item) => [
                        `${item?.payload?.amountLabel || "0.00"} ${selectedCurrency}`,
                        "Committed Volume",
                      ]}
                    />
                    <Bar dataKey="amountNumeric" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
