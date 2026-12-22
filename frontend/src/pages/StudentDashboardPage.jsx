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
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  IndianRupee,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { normalizeApiError } from "../api/client";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { useTheme } from "../components/ThemeContext";
import {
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
  buildDailyAmountSparkline,
  buildDailyCountSparkline,
  buildDailyMoneySeries,
  buildFeeTypeSeries,
  buildStatusSplit,
  fetchAllPages,
  formatDisplayMoney,
  getAvailableCurrencies,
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

function CustomTooltip({ active, payload, label, currency = "", mode = "money" }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs shadow-lg dark:shadow-none">
      {label ? <p className="font-semibold text-ink">{label}</p> : null}
      <p className="mt-0.5 font-mono-tabular text-ink-muted">
        {mode === "money"
          ? `${item?.payload?.amountLabel || item?.value} ${currency} (${item?.payload?.count ?? 0} payments)`
          : `${item?.name}: ${item?.value} payments`}
      </p>
    </div>
  );
}

function StudentDashboardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading student dashboard">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="skeleton-shimmer h-7 w-52 rounded-lg" />
          <div className="skeleton-shimmer h-4 w-72 max-w-full rounded-md" />
        </div>
        <div className="skeleton-shimmer h-10 w-28 rounded-[var(--radius-control)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5"
          >
            <div className="skeleton-shimmer h-3 w-24 rounded-full" />
            <div className="skeleton-shimmer mt-7 h-7 w-28 rounded-md" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="h-72 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 lg:col-span-2">
          <div className="skeleton-shimmer h-5 w-44 rounded-md" />
          <div className="skeleton-shimmer mt-5 h-52 w-full rounded-xl" />
        </div>
        <div className="h-72 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6">
          <div className="skeleton-shimmer h-5 w-32 rounded-md" />
          <div className="skeleton-shimmer mx-auto mt-6 h-44 w-44 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function StudentDashboardPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#1f1f1f" : "#e2e8f0";
  const tickColor = isDark ? "#8a8a8a" : "#64748b";
  const cursorFill = isDark ? "rgba(45, 212, 191, 0.08)" : "#f2f6fb";

  const [rows, setRows] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState("INR");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAllPages("/transactions", {}, { maxPages: 5, pageSize: 100 });
      setRows(res.items);
      setTruncated(res.truncated);
      const avail = getAvailableCurrencies(res.items);
      setSelectedCurrency((prev) =>
        avail.includes(prev) ? prev : avail[0] || "INR"
      );
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const currencies = useMemo(() => getAvailableCurrencies(rows), [rows]);
  const totalsByCurrency = useMemo(() => sumCommittedByCurrency(rows), [rows]);
  const activeCurrencyTotal =
    totalsByCurrency.find((c) => c.currency === selectedCurrency)?.committed_amount || "0.00";
  const otherCurrencies = totalsByCurrency.filter((c) => c.currency !== selectedCurrency);

  const committedCount = useMemo(
    () => rows.filter((r) => r.status === "COMMITTED").length,
    [rows]
  );
  const rejectedCount = useMemo(
    () => rows.filter((r) => r.status === "REJECTED").length,
    [rows]
  );
  const pendingCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.status === "RECEIVED" ||
          r.status === "VALIDATED" ||
          r.status === "PROCESSING"
      ).length,
    [rows]
  );

  const latestPayment = rows[0] || null;
  const lastWasRejected = latestPayment?.status === "REJECTED";
  const recentRows = rows.slice(0, 6);

  const amountSpark = useMemo(
    () => buildDailyAmountSparkline(rows, selectedCurrency, 7),
    [rows, selectedCurrency]
  );
  const successSpark = useMemo(
    () => buildDailyCountSparkline(rows, (r) => r.status === "COMMITTED", 7),
    [rows]
  );
  const rejectedSpark = useMemo(
    () => buildDailyCountSparkline(rows, (r) => r.status === "REJECTED", 7),
    [rows]
  );
  const pendingSpark = useMemo(
    () =>
      buildDailyCountSparkline(
        rows,
        (r) =>
          r.status === "RECEIVED" ||
          r.status === "VALIDATED" ||
          r.status === "PROCESSING",
        7
      ),
    [rows]
  );

  const paymentsOverTime = useMemo(
    () => buildDailyMoneySeries(rows, selectedCurrency, "COMMITTED"),
    [rows, selectedCurrency]
  );
  const statusSplit = useMemo(() => buildStatusSplit(rows), [rows]);
  const feeTypeData = useMemo(
    () => buildFeeTypeSeries(rows, selectedCurrency),
    [rows, selectedCurrency]
  );

  if (loading) return <StudentDashboardSkeleton />;
  if (error) return <ErrorState code={error.code} message={error.message} onRetry={load} />;

  return (
    <div className="page-fade space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Student Dashboard</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Analytical overview of your college fee payments. Totals are strictly per currency.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {currencies.length > 1 ? (
            <select
              aria-label="Dashboard currency"
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="h-10 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink focus:border-teal-500 focus:outline-none"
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
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={load}
          >
            Refresh
          </Button>
          <Link to="/pay">
            <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
              Pay Fee
            </Button>
          </Link>
        </div>
      </div>

      {truncated ? (
        <div className="rounded-[var(--radius-control)] border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Showing analytics computed from your latest 500 fee payments.
        </div>
      ) : null}

      {/* Clear rejection notice when latest payment was rejected */}
      {lastWasRejected ? (
        <div
          role="alert"
          className="shake-error flex flex-wrap items-start justify-between gap-4 rounded-[var(--radius-card)] border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Your last payment was rejected ({latestPayment.rejection_code || "REJECTED"})
              </p>
              <p className="mt-1 text-xs leading-relaxed text-rose-800">
                {latestPayment.rejection_reason || "Please review the payment details and submit again."}{" "}
                Reference:{" "}
                <span className="font-mono-tabular font-semibold">{latestPayment.client_txn_id}</span>.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link to={`/payments/${latestPayment.id}`}>
              <Button variant="softDanger" size="sm">
                View Timeline
              </Button>
            </Link>
            <Link to="/pay">
              <Button variant="danger" size="sm">
                Try Again
              </Button>
            </Link>
          </div>
        </div>
      ) : null}

      {/* 4 KPI cards with real 7-day trend lines & 3D tilt */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          index={0}
          label={`Total Paid (${selectedCurrency})`}
          exactValue={formatDisplayMoney(selectedCurrency, activeCurrencyTotal)}
          subtitle="Confirmed payments (7d trend)"
          icon={IndianRupee}
          tone="teal"
          sparkline={amountSpark}
        />
        <StatCard
          index={1}
          label="Successful Payments"
          value={committedCount}
          subtitle="Committed to ledger"
          icon={CheckCircle2}
          tone="success"
          sparkline={successSpark}
          to="/payments"
        />
        <StatCard
          index={2}
          label="Rejected Payments"
          value={rejectedCount}
          subtitle="Review & resubmit"
          icon={XCircle}
          tone="danger"
          sparkline={rejectedSpark}
          to="/payments"
        />
        <StatCard
          index={3}
          label="Pending Payments"
          value={pendingCount}
          subtitle="Awaiting completion"
          icon={Clock}
          tone="warning"
          sparkline={pendingSpark}
          to="/payments"
        />
      </div>

      {/* Other currencies kept strictly separate */}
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

      {/* Charts row 1: Area chart + Donut chart */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Payments Over Time ({selectedCurrency})</CardTitle>
              <CardDescription>Daily confirmed fee payment totals</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {paymentsOverTime.length === 0 ? (
              <EmptyState
                title={`No confirmed ${selectedCurrency} payments yet`}
                description="Once you complete a fee payment, your payment trend over time will appear here."
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={paymentsOverTime} margin={{ top: 10, right: 12, left: -6, bottom: 0 }}>
                    <defs>
                      <linearGradient id="studentAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: tickColor }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: tickColor }}
                    />
                    <Tooltip
                      content={<CustomTooltip currency={selectedCurrency} mode="money" />}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                    <Area
                      type="monotone"
                      name={`Confirmed (${selectedCurrency})`}
                      dataKey="amountPlot"
                      stroke="#14b8a6"
                      strokeWidth={2.5}
                      fill="url(#studentAreaFill)"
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
              <CardDescription>All your fee payment outcomes</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {statusSplit.length === 0 ? (
              <EmptyState
                title="No payments yet"
                description="Status distribution appears after your first submission."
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
                        <Cell
                          key={entry.name}
                          fill={STATUS_COLORS[entry.name] || "#64748b"}
                          stroke="transparent"
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip mode="count" />} />
                    <Legend wrapperStyle={{ fontSize: "11px", color: tickColor }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Chart row 2: Amount by Fee Type */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Amount by Fee Type ({selectedCurrency})</CardTitle>
            <CardDescription>Confirmed fee totals grouped by category</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {feeTypeData.length === 0 ? (
            <EmptyState
              title={`No ${selectedCurrency} fee categories yet`}
              description="Submit Tuition, Exam, Hostel, Library, or Transport payments to compare totals."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={feeTypeData} margin={{ top: 10, right: 12, left: -4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="feeType"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: tickColor }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: tickColor }}
                  />
                  <Tooltip
                    cursor={{ fill: cursorFill }}
                    content={<CustomTooltip currency={selectedCurrency} mode="money" />}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px", color: tickColor }} />
                  <Bar
                    name={`Amount (${selectedCurrency})`}
                    dataKey="amountPlot"
                    fill="#14b8a6"
                    radius={[7, 7, 0, 0]}
                    maxBarSize={56}
                    animationDuration={550}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Payments Table */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent Payments</CardTitle>
            <CardDescription>Your latest fee payment submissions and statuses</CardDescription>
          </div>
          <Link
            to="/payments"
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 hover:underline dark:text-teal-400"
          >
            View all payments
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent>
          {recentRows.length === 0 ? (
            <EmptyState
              title="No fee payments yet"
              description="Submit your first college fee payment to see receipts and timeline updates here."
              action={
                <Link to="/pay">
                  <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
                    Pay Fee
                  </Button>
                </Link>
              }
            />
          ) : (
            <TableContainer>
              <Table className="text-xs">
                <TableHead sticky>
                  <tr>
                    <TableHeaderCell>Payment Reference</TableHeaderCell>
                    <TableHeaderCell>Fee Details</TableHeaderCell>
                    <TableHeaderCell>Amount</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell>Date</TableHeaderCell>
                  </tr>
                </TableHead>
                <TableBody>
                  {recentRows.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="font-mono-tabular">
                        <Link
                          to={`/payments/${tx.id}`}
                          className="font-semibold text-navy-900 hover:text-teal-600 hover:underline"
                        >
                          {tx.client_txn_id}
                        </Link>
                      </TableCell>
                      <TableCell className="text-ink-muted">
                        {tx.description || "College fee payment"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono-tabular font-semibold text-ink">
                        {tx.amount} <span className="text-ink-subtle">{tx.currency}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge value={tx.status} dot />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-ink-subtle">
                        {formatTimestamp(tx.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
