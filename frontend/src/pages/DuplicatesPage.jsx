import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, CopyCheck, Search } from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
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
import { formatTimestamp, shortHash } from "../utils/format";

export function DuplicatesPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [attemptType, setAttemptType] = useState("");
  const [keySearch, setKeySearch] = useState("");
  const [applied, setApplied] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize, ...applied };
      const res = await apiClient.get("/duplicates", { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.total || 0);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [page, applied]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Duplicate Detection</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Every identical replay and mismatched payload conflict (ERR_005) recorded by PostgreSQL ({total} attempts).
        </p>
      </div>

      <Card padded>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = {};
            if (attemptType) next.attempt_type = attemptType;
            if (keySearch.trim()) next.idempotency_key = keySearch.trim();
            setPage(1);
            setApplied(next);
          }}
          className="flex flex-wrap items-center gap-3"
        >
          <Input
            type="text"
            placeholder="Search idempotency key"
            value={keySearch}
            onChange={(e) => setKeySearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
            containerClassName="min-w-[220px] flex-1"
          />
          <Select
            aria-label="Filter by attempt type"
            value={attemptType}
            onChange={(e) => setAttemptType(e.target.value)}
          >
            <option value="">All types</option>
            <option value="REPLAY">REPLAY</option>
            <option value="PAYLOAD_CONFLICT">PAYLOAD_CONFLICT</option>
          </Select>
          <Button type="submit" variant="primary">
            Filter
          </Button>
        </form>
      </Card>

      {error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : !loading && items.length === 0 ? (
        <EmptyState
          icon={CopyCheck}
          title="No duplicate attempts detected"
          description="Duplicate retries and changed-detail conflicts (ERR_005) from student fee payments will appear here."
        />
      ) : (
        <TableContainer>
          <div className="max-h-[65vh] overflow-auto">
            <Table className="text-xs">
              <TableHead sticky>
                <tr>
                  <TableHeaderCell>Type</TableHeaderCell>
                  <TableHeaderCell>Idempotency Key</TableHeaderCell>
                  <TableHeaderCell>Original Reference</TableHeaderCell>
                  <TableHeaderCell>Request Hash</TableHeaderCell>
                  <TableHeaderCell>Detected At</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={6} columns={5} />
                ) : (
                  items.map((dup) => (
                    <TableRow key={dup.id}>
                      <TableCell>
                        <StatusBadge value={dup.attempt_type} dot />
                      </TableCell>
                      <TableCell className="font-mono-tabular text-ink">
                        {dup.idempotency_key}
                      </TableCell>
                      <TableCell className="font-mono-tabular">
                        <Link
                          to={`/admin/payments/${dup.transaction_id}`}
                          className="font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                        >
                          {dup.client_txn_id || shortHash(dup.transaction_id)}
                        </Link>
                      </TableCell>
                      <TableCell
                        className="font-mono-tabular text-ink-subtle"
                        title={dup.request_hash}
                      >
                        {shortHash(dup.request_hash)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-ink-subtle">
                        {formatTimestamp(dup.created_at)}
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
