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
import {
  CheckCircle2,
  Clock,
  CopyCheck,
  CreditCard,
  GitCommitHorizontal,
  LogIn,
  Pause,
  Play,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  ShieldX,
  UserPlus,
  XCircle,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatCard } from "../components/StatCard";
import { useTheme } from "../components/ThemeContext";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui";
import { formatTimestamp } from "../utils/format";

const STATUS_COLORS = {
  COMMITTED: "#0d9488",
  REJECTED: "#e11d48",
  RECEIVED: "#d97706",
  VALIDATED: "#0284c7",
  PROCESSING: "#1e3a8a",
};

const ACTIVITY_META = {
  REGISTRATION: {
    label: "Registration",
    tone: "teal",
    icon: UserPlus,
    iconCls: "bg-teal-50 text-teal-700 ring-teal-100",
  },
  LOGIN_SUCCESS: {
    label: "Login OK",
    tone: "success",
    icon: LogIn,
    iconCls: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  LOGIN_FAILED: {
    label: "Login Failed",
    tone: "danger",
    icon: ShieldX,
    iconCls: "bg-rose-50 text-rose-700 ring-rose-200",
  },
  PAYMENT: {
    label: "Fee Payment",
    tone: "navy",
    icon: CreditCard,
    iconCls: "bg-navy-50 text-navy-900 ring-navy-100",
  },
  DUPLICATE: {
    label: "Duplicate",
    tone: "warning",
    icon: CopyCheck,
    iconCls: "bg-amber-50 text-amber-700 ring-amber-200",
  },
  ANOMALY: {
    label: "Alert",
    tone: "critical",
    icon: ShieldAlert,
    iconCls: "bg-rose-100 text-rose-800 ring-rose-300",
  },
  LEDGER_EVENT: {
    label: "Ledger",
    tone: "neutral",
    icon: GitCommitHorizontal,
    iconCls: "bg-slate-100 text-slate-700 ring-slate-200",
  },
};

const ACTIVITY_REFRESH_MS = 10_000;

function ChartTooltip({ active, payload, label, suffix = "" }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const valueText = item?.payload?.amountLabel
    ? `${item.payload.amountLabel}${suffix}`
    : `${item.value}${suffix}`;
  return (
    <div className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-ink">{label}</p>
      <p className="mt-0.5 font-mono-tabular text-ink-muted">{valueText}</p>
    </div>
  );
}

function AdminDashboardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading admin overview">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="skeleton-shimmer h-7 w-48 rounded-lg" />
          <div className="skeleton-shimmer h-4 w-96 max-w-full rounded-md" />
        </div>
        <div className="skeleton-shimmer h-10 w-24 rounded-[var(--radius-control)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)]"
          >
            <div className="flex justify-between">
              <div className="skeleton-shimmer h-3 w-28 rounded-full" />
              <div className="skeleton-shimmer h-9 w-9 rounded-lg" />
            </div>
            <div className="skeleton-shimmer mt-7 h-7 w-16 rounded-md" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="h-80 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="skeleton-shimmer h-5 w-44 rounded-md" />
          <div className="skeleton-shimmer mt-6 h-56 w-full rounded-xl" />
        </div>
        <div className="h-80 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="skeleton-shimmer h-5 w-48 rounded-md" />
          <div className="skeleton-shimmer mt-6 h-56 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#1e3352" : "#e2e8f0";
  const axisTickFill = isDark ? "#8397b3" : "#64748b";
  const cursorFill = isDark ? "rgba(45, 212, 191, 0.08)" : "#f2f6fb";
  const volumeBarFill = isDark ? "#14b8a6" : "#0f294a";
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

  if (loading) return <AdminDashboardSkeleton />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!summary) return null;

  const cards = [
    {
      label: "All Payments",
      value: summary.cards.total,
      subtitle: "Total recorded requests",
      to: "/admin/payments",
      icon: ReceiptText,
      tone: "navy",
    },
    {
      label: "Successful",
      value: summary.cards.committed,
      subtitle: "Committed to ledger",
      to: "/admin/payments",
      icon: CheckCircle2,
      tone: "success",
    },
    {
      label: "Rejected",
      value: summary.cards.rejected,
      subtitle: "Business rule rejections",
      to: "/admin/payments",
      icon: XCircle,
      tone: "danger",
    },
    {
      label: "Pending",
      value: summary.cards.pending,
      subtitle: "Awaiting release/processing",
      to: "/admin/users",
      icon: Clock,
      tone: "warning",
    },
    {
      label: "Duplicate Attempts",
      value: summary.cards.duplicate_attempts,
      subtitle: "Replays & conflicts blocked",
      to: "/admin/duplicates",
      icon: CopyCheck,
      tone: "indigo",
    },
    {
      label: "Open Alerts",
      value: summary.cards.open_anomalies,
      subtitle: "Unreviewed anomaly flags",
      to: "/admin/anomalies",
      icon: ShieldAlert,
      tone: "danger",
    },
  ];

  const currencies = summary.totals_by_currency || [];

  return (
    <div className="page-fade space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Admin Overview</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Live college fee payment totals computed directly from PostgreSQL. Amounts are never combined across currencies.
          </p>
        </div>
        <Button
          variant="secondary"
          size="md"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          onClick={() => {
            load();
            loadActivity();
          }}
        >
          Refresh
        </Button>
      </div>

      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card, idx) => (
          <StatCard key={card.label} index={idx} {...card} />
        ))}
      </div>

      {/* Per-currency exact totals */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Collected Totals by Currency</CardTitle>
            <CardDescription>Exact decimal strings — never summed across currencies</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {currencies.length === 0 ? (
            <p className="text-sm text-ink-subtle">No successful fee payments yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {currencies.map((row) => (
                <div
                  key={row.currency}
                  className="rounded-xl border border-border-subtle bg-surface-muted px-4 py-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="navy">{row.currency}</Badge>
                    <span className="text-xs font-medium text-ink-subtle">
                      {row.count} payments
                    </span>
                  </div>
                  <p className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                    {row.committed_amount}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recharts charts */}
      {summary.cards.total === 0 ? (
        <EmptyState
          title="No fee payments recorded yet"
          description="Once students submit simulated fee payments, status and volume charts will appear here."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Payments by Status</CardTitle>
                <CardDescription>All student fee payments grouped by ledger state</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="status"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickFill, fontWeight: 500 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickFill }}
                    />
                    <Tooltip
                      cursor={{ fill: cursorFill }}
                      content={<ChartTooltip suffix=" payments" />}
                    />
                    <Bar dataKey="count" radius={[7, 7, 0, 0]} maxBarSize={52}>
                      {statusChartData.map((entry) => (
                        <Cell key={entry.status} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Collection Volume Over Time</CardTitle>
                <CardDescription>Daily successful fee payments for a single currency</CardDescription>
              </div>
              {currencies.length > 0 ? (
                <select
                  aria-label="Chart currency"
                  value={selectedCurrency}
                  onChange={(e) => setSelectedCurrency(e.target.value)}
                  className="h-8 rounded-[var(--radius-control)] border border-slate-300 bg-surface px-2.5 text-xs font-semibold text-ink focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                >
                  {currencies.map((c) => (
                    <option key={c.currency} value={c.currency}>
                      {c.currency}
                    </option>
                  ))}
                </select>
              ) : null}
            </CardHeader>
            <CardContent>
              {volumeChartData.length === 0 ? (
                <div className="flex h-64 items-center justify-center">
                  <p className="text-sm text-ink-subtle">
                    No successful volume yet for {selectedCurrency || "any currency"}.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={volumeChartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                      <XAxis
                        dataKey="date"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: axisTickFill, fontWeight: 500 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: axisTickFill }}
                      />
                      <Tooltip
                        cursor={{ fill: cursorFill }}
                        content={<ChartTooltip suffix={` ${selectedCurrency}`} />}
                      />
                      <Bar
                        dataKey="amountNumeric"
                        fill={volumeBarFill}
                        radius={[7, 7, 0, 0]}
                        maxBarSize={52}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Auto-refreshing Recent Activity feed */}
      <Card>
        <CardHeader>
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Recent Activity</CardTitle>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${
                  autoRefresh
                    ? "bg-teal-50 text-teal-700 ring-teal-100"
                    : "bg-slate-100 text-slate-600 ring-slate-200"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    autoRefresh ? "bg-teal-500 animate-pulse" : "bg-slate-400"
                  }`}
                />
                {autoRefresh ? "Live · 10s" : "Paused"}
              </span>
            </div>
            <CardDescription>
              Newest first — registrations, sign-ins, payments, duplicates, alerts, and ledger events.
              {activityUpdatedAt ? ` Updated ${formatTimestamp(activityUpdatedAt)}.` : ""}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={autoRefresh ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              onClick={() => setAutoRefresh((prev) => !prev)}
            >
              {autoRefresh ? "Pause" : "Resume"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => loadActivity()}
            >
              Refresh feed
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {activityLoading ? (
            <div className="space-y-3" aria-label="Loading recent activity">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-2">
                  <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton-shimmer h-3.5 w-48 rounded-full" />
                    <div className="skeleton-shimmer h-3 w-72 max-w-full rounded-full" />
                  </div>
                </div>
              ))}
            </div>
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
                  tone: "neutral",
                  icon: GitCommitHorizontal,
                  iconCls: "bg-slate-100 text-slate-700 ring-slate-200",
                };
                const Icon = meta.icon;
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-navy-50/45"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${meta.iconCls}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={meta.tone} className="px-2 py-0 text-[10px]">
                            {meta.label}
                          </Badge>
                          <span className="text-xs font-semibold text-ink">{item.title}</span>
                        </div>
                        <p className="break-words text-xs text-ink-muted">{item.detail}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 pl-11 sm:pl-0">
                      <span className="text-[11px] text-ink-subtle">
                        {formatTimestamp(item.created_at)}
                      </span>
                      {item.transaction_id ? (
                        <Link
                          to={`/admin/payments/${item.transaction_id}`}
                          className="text-xs font-semibold text-teal-700 hover:underline"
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
        </CardContent>
      </Card>
    </div>
  );
}
