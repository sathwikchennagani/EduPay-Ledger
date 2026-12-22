import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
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
import { formatTimestamp, shortHash } from "../utils/format";

export function LedgerPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [newState, setNewState] = useState("");
  const [appliedState, setAppliedState] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [verifyReport, setVerifyReport] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const runIntegrityCheck = async () => {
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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize };
      if (appliedState) params.new_state = appliedState;
      const res = await apiClient.get("/ledger", { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page, appliedState]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Fee Payment Ledger</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Append-only SHA-256 hash-chained state transitions ({total} events). Tamper-evident, not tamper-proof.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="accent"
            loading={verifying}
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            onClick={runIntegrityCheck}
          >
            {verifying ? "Checking…" : "Check Ledger Integrity"}
          </Button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedState(newState);
            }}
            className="flex items-center gap-2"
          >
            <Select
              aria-label="Filter by state"
              value={newState}
              onChange={(e) => setNewState(e.target.value)}
            >
              <option value="">All states</option>
              <option value="RECEIVED">RECEIVED</option>
              <option value="VALIDATED">VALIDATED</option>
              <option value="PROCESSING">PROCESSING</option>
              <option value="COMMITTED">COMMITTED</option>
              <option value="REJECTED">REJECTED</option>
            </Select>
            <Button type="submit" variant="primary">
              Filter
            </Button>
          </form>
        </div>
      </div>

      {verifyReport ? (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-[var(--radius-card)] border p-4 text-sm shadow-xs ${
            verifyReport.valid
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {verifyReport.valid ? (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {verifyReport.valid ? "ALL CHAINS VALID" : "TAMPER DETECTED"}
            </p>
            <p className="mt-0.5 text-xs">
              Checked {verifyReport.transactions_checked} fee payments and{" "}
              {verifyReport.events_checked} ledger events. {verifyReport.tamper_model}
            </p>
            {verifyReport.first_broken_event ? (
              <pre className="mt-2 overflow-x-auto rounded-lg bg-surface p-2.5 font-mono-tabular text-[11px] text-rose-800 ring-1 ring-inset ring-rose-200">
                {JSON.stringify(verifyReport.first_broken_event, null, 2)}
              </pre>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : !loading && items.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No ledger events recorded"
          description="Submit a simulated fee payment to generate hash-chained ledger events."
        />
      ) : (
        <TableContainer>
          <div className="max-h-[65vh] overflow-auto">
            <Table className="text-xs">
              <TableHead sticky>
                <tr>
                  <TableHeaderCell>Payment Reference</TableHeaderCell>
                  <TableHeaderCell>Seq</TableHeaderCell>
                  <TableHeaderCell>Transition</TableHeaderCell>
                  <TableHeaderCell>Reason</TableHeaderCell>
                  <TableHeaderCell>Hash Link</TableHeaderCell>
                  <TableHeaderCell>Timestamp</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={7} columns={6} />
                ) : (
                  items.map((ev) => (
                    <TableRow key={ev.event_id}>
                      <TableCell className="font-mono-tabular">
                        <Link
                          to={`/admin/payments/${ev.transaction_id}`}
                          className="font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                        >
                          {ev.client_txn_id || shortHash(ev.transaction_id)}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono-tabular text-ink-muted">
                        #{ev.sequence_no}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="text-ink-subtle">{ev.previous_state || "START"} → </span>
                        <StatusBadge value={ev.new_state} dot />
                      </TableCell>
                      <TableCell className="font-mono-tabular text-ink-muted">
                        {ev.reason_code || "—"}
                      </TableCell>
                      <TableCell
                        className="font-mono-tabular text-ink-subtle"
                        title={ev.event_hash}
                      >
                        {shortHash(ev.event_hash)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-ink-subtle">
                        {formatTimestamp(ev.created_at)}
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
              <strong className="text-ink">{totalPages}</strong>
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
