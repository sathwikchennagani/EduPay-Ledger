import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ReceiptText,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
  Card,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableSkeletonRows,
} from "../components/ui";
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
  const colCount = isAdmin ? 7 : 6;

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            {isAdmin ? "All Payments" : "My Payments"}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {isAdmin
              ? `All student fee payments across EduPay Ledger (${total} matching).`
              : `Your fee payment history, receipts, and status timelines (${total} matching).`}
          </p>
        </div>
        {!isAdmin ? (
          <Link to="/pay">
            <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
              Pay Fee
            </Button>
          </Link>
        ) : null}
      </div>

      {userIdFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
          <span className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <span>
              Showing payment history for student ID:{" "}
              <span className="font-mono-tabular font-semibold">{userIdFilter}</span>
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("user_id");
              setSearchParams(next);
              setPage(1);
            }}
            className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-600 hover:underline"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Show all students
          </button>
        </div>
      ) : null}

      <Card padded>
        <form
          onSubmit={applyFilters}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
        >
          <Input
            type="text"
            placeholder={isAdmin ? "Search reference, description, or email" : "Search reference or description"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
            containerClassName="lg:col-span-2"
          />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            <option value="COMMITTED">COMMITTED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="RECEIVED">RECEIVED</option>
            <option value="VALIDATED">VALIDATED</option>
            <option value="PROCESSING">PROCESSING</option>
          </Select>
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Filter by currency">
            <option value="">All currencies</option>
            <option value="INR">INR</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
          </Select>
          <div className="flex gap-2">
            <Input
              type="text"
              inputMode="decimal"
              placeholder="Min"
              aria-label="Minimum amount"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              containerClassName="w-1/2"
            />
            <Input
              type="text"
              inputMode="decimal"
              placeholder="Max"
              aria-label="Maximum amount"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              containerClassName="w-1/2"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" className="flex-1">
              Filter
            </Button>
            <Button
              type="button"
              variant="secondary"
              aria-label="Reset filters"
              onClick={resetFilters}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              Reset
            </Button>
          </div>
        </form>
      </Card>

      {error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : !loading && items.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="No fee payments found"
          description="Try adjusting your filters or submit a simulated college fee payment."
          action={
            !isAdmin ? (
              <Link to="/pay">
                <Button variant="accent" leftIcon={<CreditCard className="h-4 w-4" />}>
                  Pay Fee
                </Button>
              </Link>
            ) : null
          }
        />
      ) : (
        <TableContainer>
          <div className="max-h-[65vh] overflow-auto">
            <Table>
              <TableHead sticky>
                <tr>
                  <TableHeaderCell>Payment Reference</TableHeaderCell>
                  {isAdmin ? <TableHeaderCell>Student</TableHeaderCell> : null}
                  <TableHeaderCell>Amount</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Mode</TableHeaderCell>
                  <TableHeaderCell>Steps</TableHeaderCell>
                  <TableHeaderCell>Submitted</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={6} columns={colCount} />
                ) : (
                  items.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="font-mono-tabular">
                        <Link
                          to={`${detailPrefix}/${tx.id}`}
                          className="font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                        >
                          {tx.client_txn_id}
                        </Link>
                        {tx.description ? (
                          <p className="mt-0.5 max-w-xs truncate font-sans text-xs text-ink-subtle">
                            {tx.description}
                          </p>
                        ) : null}
                      </TableCell>
                      {isAdmin ? (
                        <TableCell className="text-xs text-ink-muted">
                          <Link
                            to={`/admin/payments?user_id=${tx.user_id}`}
                            className="font-medium hover:text-teal-700 hover:underline"
                          >
                            {tx.student_email || tx.user_id}
                          </Link>
                        </TableCell>
                      ) : null}
                      <TableCell className="whitespace-nowrap font-mono-tabular font-semibold text-ink">
                        {tx.amount} <span className="text-xs font-medium text-ink-subtle">{tx.currency}</span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge value={tx.status} dot />
                          {tx.rejection_code ? (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                              {tx.rejection_code}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-ink-muted">
                        {tx.simulation_mode}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-ink-muted">
                        {tx.event_count}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-ink-subtle">
                        {formatTimestamp(tx.created_at)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-surface-muted/60 px-4 py-3 text-xs text-ink-muted">
            <span>
              Page <strong className="text-ink">{page}</strong> of{" "}
              <strong className="text-ink">{totalPages}</strong> ({total} total)
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || loading}
                leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || loading}
                rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </TableContainer>
      )}
    </div>
  );
}
