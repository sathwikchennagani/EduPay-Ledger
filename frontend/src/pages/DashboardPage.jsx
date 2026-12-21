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
import { useCountUp } from "../hooks/useCountUp";
import { formatTimestamp } from "../utils/format";

const ACTIVITY_META = {
  REGISTRATION: { label: "Registration", cls: "bg-teal-50 text-teal-800 ring-teal-200" },
  LOGIN_SUCCESS: { label: "Login OK", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  LOGIN_FAILED: { label: "Login Failed", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
  PAYMENT: { label: "Fee Payment", cls: "bg-blue-50 text-blue-800 ring-blue-200" },
  DUPLICATE: { label: "Duplicate", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  ANOMALY: { label: "Alert", cls: "bg-rose-100 text-rose-800 ring-rose-300" },
  LEDGER_EVENT: { label: "Ledger", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
};

const ACTIVITY_REFRESH_MS = 10_000;

const STATUS_COLORS = {
  COMMITTED: "#0d9488",
  REJECTED: "#e11d48",
  RECEIVED: "#d97706",
  VALIDATED: "#0284c7",
  PROCESSING: "#1e3a8a",
};

function CountUpCard({ label, value, to }) {
  const animated = useCountUp(value);
  return (
    <Link
      to={to}
      className="card-lift rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-300"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 font-mono-tabular text-3xl font-bold text-slate-900">{animated}</p>
    </Link>
  );
}

export function DashboardPage() {
  const [summary, setSummary] = useState(null);
  const [selectedCurrency, setSelectedCurrency] = useState("INR");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(null);
  const [activityUpdatedAt, setActivityUpdatedAt] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loadActivity = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setActivityLoading(true);
    setActivityError(null);
    try {
      const res = await apiClient.get("/admin/activity", { params: { limit: 30 } });
      const data = res.data?.data;
      setActivity(data?.items || []);
      setActivityUpdatedAt(data?.generated_at || new Date().toISOString());
    } catch (err) {
      setActivityError(normalizeApiError(err).error);
    } finally {
      if (!silent) setActivityLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get("/dashboard/summary");
      const data = res.data?.data;
      setSummary(data);
      const currencies = (data?.totals_by_currency || []).map((c) => c.currency);
      setSelectedCurrency((prev) =>
        currencies.includes(prev) ? prev : currencies.includes("INR") ? "INR" : currencies[0] || ""
      );
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadActivity();
  }, [load, loadActivity]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => {
      loadActivity({ silent: true });
    }, ACTIVITY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadActivity]);

  const statusChartData = useMemo(() => {
    if (!summary?.status_breakdown) return [];
    return Object.entries(summary.status_breakdown).map(([status, count]) => ({
      status,
      count,
      fill: STATUS_COLORS[status] || "#0f294a",
    }));
  }, [summary]);

  const volumeChartData = useMemo(() => {
    if (!summary?.volume_over_time || !selectedCurrency) return [];
    return summary.volume_over_time
      .filter((row) => row.currency === selectedCurrency)
      .map((row) => ({
        date: row.date,
        count: row.count,
        amountLabel: row.amount,
        amountNumeric: Number(row.amount),
      }));
  }, [summary, selectedCurrency]);

  if (loading) return <LoadingState label="Loading admin overview…" />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!summary) return null;

  const cards = [
    { label: "All Payments", value: summary.cards.total, to: "/admin/payments" },
    { label: "Successful", value: summary.cards.committed, to: "/admin/payments" },
    { label: "Rejected", value: summary.cards.rejected, to: "/admin/payments" },
    { label: "Pending", value: summary.cards.pending, to: "/admin/users" },
    { label: "Duplicate Attempts", value: summary.cards.duplicate_attempts, to: "/admin/duplicates" },
    { label: "Open Alerts", value: summary.cards.open_anomalies, to: "/admin/anomalies" },
  ];

  const currencies = summary.totals_by_currency || [];

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Admin Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live college fee payment totals computed directly from PostgreSQL. Amounts are never combined across currencies.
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <CountUpCard key={card.label} label={card.label} value={card.value} to={card.to} />
        ))}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Collected Totals by Currency</h2>
          <span className="text-xs text-slate-500">Exact decimal strings — never summed across currencies</span>
        </div>
        {currencies.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No successful fee payments yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {currencies.map((row) => (
              <div
                key={row.currency}
                className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>{row.currency}</span>
                  <span>{row.count} payments</span>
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
          title="No fee payments recorded yet"
          description="Once students submit simulated fee payments, status and volume charts will appear here."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Payments by Status</h2>
            <p className="mt-0.5 text-xs text-slate-500">All student fee payments grouped by ledger state</p>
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

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Collection Volume Over Time</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Daily successful fee payments for a single currency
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
                No successful volume yet for {selectedCurrency || "any currency"}.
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
                        "Total Collected",
                      ]}
                    />
                    <Bar dataKey="amountNumeric" fill="#0f294a" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Newest first — registrations, sign-ins, payments, duplicates, alerts, and ledger events.
              {activityUpdatedAt ? ` Updated ${formatTimestamp(activityUpdatedAt)}.` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                autoRefresh
                  ? "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Auto-refresh: {autoRefresh ? "ON (10s)" : "Paused"}
            </button>
            <button
              type="button"
              onClick={() => loadActivity()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Refresh feed
            </button>
          </div>
        </div>

        <div className="mt-4">
          {activityLoading ? (
            <LoadingState label="Loading recent activity…" />
          ) : activityError ? (
            <ErrorState
              code={activityError.code}
              message={activityError.message}
              onRetry={() => loadActivity()}
            />
          ) : activity.length === 0 ? (
            <EmptyState
              title="No activity yet"
              description="Registrations, sign-ins, fee payments, duplicates, alerts, and ledger events will appear here."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {activity.map((item) => {
                const meta = ACTIVITY_META[item.event_type] || {
                  label: item.event_type,
                  cls: "bg-slate-100 text-slate-700 ring-slate-200",
                };
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${meta.cls}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-semibold text-slate-900">{item.title}</span>
                      </div>
                      <p className="break-words text-slate-600">{item.detail}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[11px] text-slate-500">
                        {formatTimestamp(item.created_at)}
                      </span>
                      {item.transaction_id ? (
                        <Link
                          to={`/admin/payments/${item.transaction_id}`}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          View payment
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
