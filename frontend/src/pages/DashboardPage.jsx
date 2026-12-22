import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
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
  Percent,
  Play,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  UserCheck,
  UserPlus,
  XCircle,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { DetailGrid } from "../components/DetailGrid";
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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../components/ui";
import {
  buildDailyCountSparkline,
  buildDailyMoneySeries,
  buildDuplicateSeries,
  buildFeeTypeSeries,
  buildHourlySeries,
  buildRuleSeries,
  buildStatusSplit,
  buildTopStudents,
  fetchAllPages,
  getAvailableCurrencies,
  getDateFromForRange,
  sumCommittedByCurrency,
} from "../utils/analytics";
import { formatTimestamp } from "../utils/format";

const STATUS_COLORS = {
  COMMITTED: "#10b981",
  REJECTED: "#f43f5e",
  RECEIVED: "#f59e0b",
  VALIDATED: "#0ea5e9",
  PROCESSING: "#6366f1",
};

const DATE_RANGES = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All" },
];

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

function ChartTooltip({ active, payload, label, currency = "", mode = "count" }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs shadow-lg dark:shadow-none">
      {label ? <p className="mb-1 font-semibold text-ink">{label}</p> : null}
      {payload.map((entry) => (
        <p key={entry.dataKey || entry.name} className="font-mono-tabular text-ink-muted">
          {mode === "money"
            ? `${entry?.payload?.amountLabel || entry.value} ${currency} (${entry?.payload?.count ?? 0} payments)`
            : `${entry.name}: ${entry.value}`}
        </p>
      ))}
    </div>
  );
}

function AdminDashboardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading admin analytics">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="skeleton-shimmer h-7 w-52 rounded-lg" />
          <div className="skeleton-shimmer h-4 w-80 max-w-full rounded-md" />
        </div>
        <div className="skeleton-shimmer h-10 w-56 rounded-[var(--radius-control)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5"
          >
            <div className="skeleton-shimmer h-3 w-24 rounded-full" />
            <div className="skeleton-shimmer mt-7 h-7 w-20 rounded-md" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-72 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6"
          >
            <div className="skeleton-shimmer h-5 w-44 rounded-md" />
            <div className="skeleton-shimmer mt-5 h-52 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#1f1f1f" : "#e2e8f0";
  const tickColor = isDark ? "#8a8a8a" : "#64748b";
  const cursorFill = isDark ? "rgba(45, 212, 191, 0.08)" : "#f2f6fb";
  const barNavy = isDark ? "#3b82f6" : "#0f294a";

  const [range, setRange] = useState("30d");
  const [selectedCurrency, setSelectedCurrency] = useState("INR");

  const [txRows, setTxRows] = useState([]);
  const [dupRows, setDupRows] = useState([]);
  const [alertRows, setAlertRows] = useState([]);
  const [userRows, setUserRows] = useState([]);
  const [truncatedNotice, setTruncatedNotice] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(null);
  const [activityUpdatedAt, setActivityUpdatedAt] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [integrity, setIntegrity] = useState(null);
  const [integrityLoading, setIntegrityLoading] = useState(true);
  const [integrityError, setIntegrityError] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [txRes, dupRes, alertRes, userRes] = await Promise.all([
        fetchAllPages("/transactions", {}, { maxPages: 5, pageSize: 100 }),
        fetchAllPages("/duplicates", {}, { maxPages: 5, pageSize: 100 }),
        fetchAllPages("/anomalies", {}, { maxPages: 5, pageSize: 100 }),
        fetchAllPages("/admin/users", {}, { maxPages: 5, pageSize: 100 }),
      ]);
      setTxRows(txRes.items);
      setDupRows(dupRes.items);
      setAlertRows(alertRes.items);
      setUserRows(userRes.items);
      setTruncatedNotice(txRes.truncated || dupRes.truncated || alertRes.truncated || userRes.truncated);

      const avail = getAvailableCurrencies(txRes.items);
      setSelectedCurrency((prev) =>
        avail.includes(prev) ? prev : avail[0] || "INR"
      );
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadActivity = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setActivityLoading(true);
    setActivityError(null);
    try {
      const res = await apiClient.get("/admin/activity", { params: { limit: 25 } });
      const data = res.data?.data;
      setActivity(data?.items || []);
      setActivityUpdatedAt(data?.generated_at || new Date().toISOString());
    } catch (err) {
      setActivityError(normalizeApiError(err).error);
    } finally {
      if (!silent) setActivityLoading(false);
    }
  }, []);

  const loadIntegrity = useCallback(async () => {
    setIntegrityLoading(true);
    setIntegrityError(null);
    try {
      const res = await apiClient.get("/admin/ledger/verify");
      setIntegrity(res.data?.data || null);
    } catch (err) {
      setIntegrityError(normalizeApiError(err).error);
    } finally {
      setIntegrityLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
    loadActivity();
    loadIntegrity();
  }, [loadAnalytics, loadActivity, loadIntegrity]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => {
      loadActivity({ silent: true });
    }, ACTIVITY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadActivity]);

  // Apply selected date range uniformly across ALL charts and filtered metrics
  const cutoffIso = useMemo(() => getDateFromForRange(range), [range]);
  const inRange = useCallback(
    (iso) => {
      if (!cutoffIso) return true;
      return iso && iso >= cutoffIso;
    },
    [cutoffIso]
  );

  const fTx = useMemo(() => txRows.filter((r) => inRange(r.created_at)), [txRows, inRange]);
  const fDup = useMemo(() => dupRows.filter((r) => inRange(r.created_at)), [dupRows, inRange]);
  const fAlerts = useMemo(() => alertRows.filter((r) => inRange(r.created_at)), [alertRows, inRange]);

  const currencies = useMemo(() => getAvailableCurrencies(fTx.length ? fTx : txRows), [fTx, txRows]);
  const totalsByCurrency = useMemo(() => sumCommittedByCurrency(fTx), [fTx]);

  const committedCount = useMemo(() => fTx.filter((r) => r.status === "COMMITTED").length, [fTx]);
  const rejectedCount = useMemo(() => fTx.filter((r) => r.status === "REJECTED").length, [fTx]);
  const pendingCount = useMemo(
    () =>
      fTx.filter(
        (r) =>
          r.status === "RECEIVED" ||
          r.status === "VALIDATED" ||
          r.status === "PROCESSING"
      ).length,
    [fTx]
  );
  const successRate = fTx.length > 0 ? Math.round((committedCount / fTx.length) * 100) : 0;
  const openAlertsCount = useMemo(() => fAlerts.filter((a) => a.status === "OPEN").length, [fAlerts]);
  const activeStudentsCount = useMemo(
    () => userRows.filter((u) => u.role === "USER" && u.is_active).length,
    [userRows]
  );

  // Sparklines (real 7-day daily counts from loaded records)
  const sparkDays = range === "30d" ? 14 : 7;
  const totalSpark = useMemo(() => buildDailyCountSparkline(fTx, () => true, sparkDays), [fTx, sparkDays]);
  const successSpark = useMemo(() => buildDailyCountSparkline(fTx, (r) => r.status === "COMMITTED", sparkDays), [fTx, sparkDays]);
  const rejectedSpark = useMemo(() => buildDailyCountSparkline(fTx, (r) => r.status === "REJECTED", sparkDays), [fTx, sparkDays]);
  const pendingSpark = useMemo(
    () =>
      buildDailyCountSparkline(
        fTx,
        (r) => r.status === "RECEIVED" || r.status === "VALIDATED" || r.status === "PROCESSING",
        sparkDays
      ),
    [fTx, sparkDays]
  );
  const dupSpark = useMemo(() => buildDailyCountSparkline(fDup, () => true, sparkDays), [fDup, sparkDays]);
  const alertSpark = useMemo(() => buildDailyCountSparkline(fAlerts, (a) => a.status === "OPEN", sparkDays), [fAlerts, sparkDays]);
  const studentSpark = useMemo(
    () => buildDailyCountSparkline(userRows, (u) => u.role === "USER" && u.is_active, sparkDays),
    [userRows, sparkDays]
  );

  // 6 Charts data
  const volumeOverTime = useMemo(
    () => buildDailyMoneySeries(fTx, selectedCurrency, "COMMITTED"),
    [fTx, selectedCurrency]
  );
  const statusSplit = useMemo(() => buildStatusSplit(fTx), [fTx]);
  const feeTypeData = useMemo(() => buildFeeTypeSeries(fTx, selectedCurrency), [fTx, selectedCurrency]);
  const hourlyData = useMemo(() => buildHourlySeries(fTx), [fTx]);
  const ruleData = useMemo(() => buildRuleSeries(fAlerts), [fAlerts]);
  const dupSeries = useMemo(() => buildDuplicateSeries(fDup), [fDup]);
  const topStudents = useMemo(() => buildTopStudents(fTx, selectedCurrency, 6), [fTx, selectedCurrency]);

  if (loading) return <AdminDashboardSkeleton />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={loadAnalytics} />;

  return (
    <div className="page-fade space-y-6">
      {/* Header + Date Range + Currency Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Admin Overview</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Real-time analytics computed from PostgreSQL records. Amounts are never combined across currencies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date range segmented filter */}
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex rounded-[var(--radius-control)] border border-border-subtle bg-surface p-1"
          >
            {DATE_RANGES.map((opt) => {
              const active = range === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRange(opt.key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-teal-600 text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {currencies.length > 0 ? (
            <select
              aria-label="Chart currency"
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="h-9 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink focus:border-teal-500 focus:outline-none"
            >
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => {
              loadAnalytics();
              loadActivity();
              loadIntegrity();
            }}
          >
            Refresh
          </Button>
        </div>
      </div>

      {truncatedNotice ? (
        <div className="rounded-[var(--radius-control)] border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Analytics are computed from the latest 500 records per resource (pagination cap).
        </div>
      ) : null}

      {/* 7 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          index={0}
          label="Total Payments"
          value={fTx.length}
          subtitle={`In ${range === "all" ? "all time" : `last ${range}`}`}
          icon={ReceiptText}
          tone="navy"
          sparkline={totalSpark}
          to="/admin/payments"
        />
        <StatCard
          index={1}
          label="Success Rate"
          value={successRate}
          suffix="%"
          subtitle={`${committedCount} committed`}
          icon={Percent}
          tone="success"
          sparkline={successSpark}
          to="/admin/payments"
        />
        <StatCard
          index={2}
          label="Rejected"
          value={rejectedCount}
          subtitle="Business rule rejections"
          icon={XCircle}
          tone="danger"
          sparkline={rejectedSpark}
          to="/admin/payments"
        />
        <StatCard
          index={3}
          label="Pending"
          value={pendingCount}
          subtitle="Awaiting completion"
          icon={Clock}
          tone="warning"
          sparkline={pendingSpark}
          to="/admin/users"
        />
        <StatCard
          index={4}
          label="Duplicates Blocked"
          value={fDup.length}
          subtitle="Replays & conflicts"
          icon={CopyCheck}
          tone="indigo"
          sparkline={dupSpark}
          to="/admin/duplicates"
        />
        <StatCard
          index={5}
          label="Open Alerts"
          value={openAlertsCount}
          subtitle="Needs review"
          icon={ShieldAlert}
          tone="danger"
          sparkline={alertSpark}
          to="/admin/anomalies"
        />
        <StatCard
          index={6}
          label="Active Students"
          value={activeStudentsCount}
          subtitle="Registered & active"
          icon={UserCheck}
          tone="teal"
          sparkline={studentSpark}
          to="/admin/users"
        />

        {/* Ledger Integrity Status Card (8th grid slot balances 4x2 neatly!) */}
        <Card
          padded
          className={`flex h-full flex-col justify-between gap-3 ${
            integrity?.valid === false
              ? "border-rose-300 dark:border-rose-800"
              : integrity?.valid === true
                ? "border-emerald-200 dark:border-emerald-900"
                : ""
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Ledger Integrity
            </p>
            {integrity?.valid === false ? (
              <ShieldAlert className="h-5 w-5 text-rose-500" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-5 w-5 text-emerald-500" aria-hidden="true" />
            )}
          </div>
          {integrityLoading ? (
            <div className="skeleton-shimmer h-6 w-32 rounded-md" />
          ) : integrityError ? (
            <p className="text-xs text-rose-600">{integrityError.message}</p>
          ) : (
            <div>
              <p
                className={`text-lg font-bold ${
                  integrity?.valid
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-700 dark:text-rose-400"
                }`}
              >
                {integrity?.valid ? "All Chains Valid" : "Tamper Detected"}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle">
                {integrity?.transactions_checked ?? 0} payments · {integrity?.events_checked ?? 0} events
              </p>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/admin/ledger"
              className="text-[11px] font-semibold text-teal-600 hover:underline dark:text-teal-400"
            >
              Open ledger
            </Link>
            <Button
              variant="secondary"
              size="sm"
              loading={integrityLoading}
              onClick={loadIntegrity}
            >
              Verify
            </Button>
          </div>
        </Card>
      </div>

      {integrity?.first_broken_event ? (
        <Card padded className="border-rose-300 bg-rose-50">
          <p className="mb-2 text-sm font-semibold text-rose-800">First Broken Ledger Event</p>
          <DetailGrid data={integrity.first_broken_event} surface="white" />
        </Card>
      ) : null}

      {/* Per-currency exact totals strip */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Collected Totals by Currency</CardTitle>
            <CardDescription>
              Exact decimal sums for {range === "all" ? "all time" : `the last ${range}`} — never combined across currencies
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {totalsByCurrency.length === 0 ? (
            <p className="text-sm text-ink-subtle">No confirmed fee payments in this date range.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {totalsByCurrency.map((row) => (
                <div
                  key={row.currency}
                  className="rounded-xl border border-border-subtle bg-surface-muted px-4 py-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="navy">{row.currency}</Badge>
                    <span className="text-xs text-ink-subtle">{row.count} payments</span>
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

      {/* Row 1 of Charts: Volume Over Time + Status Split */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Volume Over Time ({selectedCurrency})</CardTitle>
              <CardDescription>Daily confirmed fee payment totals</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {volumeOverTime.length === 0 ? (
              <EmptyState
                title={`No ${selectedCurrency} volume in this range`}
                description="Switch the date range or currency selector to inspect other confirmed totals."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={volumeOverTime} margin={{ top: 8, right: 12, left: -4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="adminVolFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <Tooltip content={<ChartTooltip currency={selectedCurrency} mode="money" />} />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Area
                      type="monotone"
                      name={`Volume (${selectedCurrency})`}
                      dataKey="amountPlot"
                      stroke="#14b8a6"
                      strokeWidth={2.5}
                      fill="url(#adminVolFill)"
                      animationDuration={550}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Status Split</CardTitle>
              <CardDescription>Outcomes across all requests</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {statusSplit.length === 0 ? (
              <EmptyState
                title="No payments in range"
                description="Status counts will appear once payments exist in the selected period."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusSplit}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="46%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                      animationDuration={550}
                    >
                      {statusSplit.map((entry) => (
                        <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || "#64748b"} stroke="transparent" />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip mode="count" />} />
                    <Legend wrapperStyle={{ fontSize: "11px", color: tickColor }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2 of Charts: Payments by Fee Type + Activity by Hour */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Payments by Fee Type ({selectedCurrency})</CardTitle>
              <CardDescription>Confirmed fee totals grouped by category</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {feeTypeData.length === 0 ? (
              <EmptyState
                title="No fee type data"
                description={`No confirmed ${selectedCurrency} payments found in this date range.`}
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={feeTypeData} margin={{ top: 8, right: 12, left: -4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="feeType" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <Tooltip cursor={{ fill: cursorFill }} content={<ChartTooltip currency={selectedCurrency} mode="money" />} />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Bar name={`Total (${selectedCurrency})`} dataKey="amountPlot" fill={barNavy} radius={[7, 7, 0, 0]} maxBarSize={52} animationDuration={550} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Activity by Hour of Day</CardTitle>
              <CardDescription>Local hour distribution of payment submissions</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {fTx.length === 0 ? (
              <EmptyState
                title="No activity in range"
                description="Hourly distribution appears when payments exist in the selected period."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hourlyData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="hour" interval={3} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: tickColor }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <Tooltip cursor={{ fill: cursorFill }} content={<ChartTooltip mode="count" />} />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Bar name="Payments" dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} animationDuration={550} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3 of Charts: Alerts by Rule Type + Duplicate Attempts Over Time */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Alerts by Rule Type</CardTitle>
              <CardDescription>Anomaly alerts triggered in this date range</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {ruleData.length === 0 ? (
              <EmptyState
                title="No anomaly alerts in range"
                description="Triggered rules will break down cleanly here."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ruleData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <Tooltip cursor={{ fill: cursorFill }} content={<ChartTooltip mode="count" />} />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Bar name="Alerts" dataKey="count" fill="#f43f5e" radius={[7, 7, 0, 0]} maxBarSize={52} animationDuration={550} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Duplicate Attempts Over Time</CardTitle>
              <CardDescription>Daily replays vs. changed-payload conflicts</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {dupSeries.length === 0 ? (
              <EmptyState
                title="No duplicates blocked in range"
                description="Blocked replays and conflicts will track daily here."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dupSeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: tickColor }} />
                    <Tooltip cursor={{ fill: cursorFill }} content={<ChartTooltip mode="count" />} />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Bar name="Replays" dataKey="replay" stackId="a" fill="#14b8a6" radius={[0, 0, 0, 0]} maxBarSize={44} animationDuration={550} />
                    <Bar name="Conflicts" dataKey="conflict" stackId="a" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={44} animationDuration={550} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top Students Table + Live Activity Feed */}
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Top Students ({selectedCurrency})</CardTitle>
              <CardDescription>Highest confirmed totals in this range</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {topStudents.length === 0 ? (
              <EmptyState
                title="No student totals yet"
                description={`No confirmed ${selectedCurrency} payments in this range.`}
              />
            ) : (
              <TableContainer>
                <Table className="text-xs">
                  <TableHead sticky={false}>
                    <tr>
                      <TableHeaderCell>Student</TableHeaderCell>
                      <TableHeaderCell align="right">Paid</TableHeaderCell>
                      <TableHeaderCell align="right">Total</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <TableBody>
                    {topStudents.map((stu) => (
                      <TableRow key={stu.userId}>
                        <TableCell>
                          <Link
                            to={`/admin/payments?user_id=${stu.userId}`}
                            className="block max-w-[180px] truncate font-semibold text-navy-900 hover:text-teal-600 hover:underline"
                          >
                            {stu.email}
                          </Link>
                        </TableCell>
                        <TableCell align="right" className="font-mono-tabular text-ink-muted">
                          {stu.count}
                        </TableCell>
                        <TableCell align="right" className="whitespace-nowrap font-mono-tabular font-semibold text-ink">
                          {stu.amountLabel} {selectedCurrency}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <div>
              <div className="flex items-center gap-2">
                <CardTitle>Live Activity Feed</CardTitle>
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
                Newest first — registrations, logins, payments, duplicates, alerts & ledger.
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
                Refresh
              </Button>
            </div>
          </CardHeader>

          <CardContent>
            {activityLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="skeleton-shimmer h-12 w-full rounded-lg" />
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
                description="Registrations, logins, payments, duplicates, alerts, and ledger events will appear here."
              />
            ) : (
              <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto pr-1">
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
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg px-2 py-2.5 transition-colors hover:bg-navy-50/45"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${meta.iconCls}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={meta.tone} className="px-2 py-0 text-[10px]">
                              {meta.label}
                            </Badge>
                            <span className="text-xs font-semibold text-ink">{item.title}</span>
                          </div>
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">{item.detail}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="text-[10px] text-ink-subtle">
                          {formatTimestamp(item.created_at)}
                        </span>
                        {item.transaction_id ? (
                          <Link
                            to={`/admin/payments/${item.transaction_id}`}
                            className="text-[11px] font-semibold text-teal-600 hover:underline dark:text-teal-400"
                          >
                            View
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
    </div>
  );
}
