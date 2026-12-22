import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, ShieldAlert } from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { DetailGrid } from "../components/DetailGrid";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import { Button, Card, Select } from "../components/ui";
import { formatTimestamp } from "../utils/format";

const RULE_LABELS = {
  DUPLICATE_BURST: "Duplicate Burst",
  EXCESSIVE_FAILURES: "Excessive Failures",
  LARGE_AMOUNT: "Large Amount",
  HIGH_FREQUENCY: "High Frequency",
};

const RULE_DESCRIPTIONS = {
  DUPLICATE_BURST: "Multiple repeated attempts were detected using the same payment key within a short window.",
  EXCESSIVE_FAILURES: "Several rejected fee payments occurred for this account within a short period.",
  LARGE_AMOUNT: "This fee payment is at or above 80% of the configured currency limit.",
  HIGH_FREQUENCY: "An unusually high number of payment requests were submitted within one minute.",
};

function AnomaliesSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading anomaly alerts">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card key={i} padded>
          <div className="flex justify-between gap-4">
            <div className="skeleton-shimmer h-5 w-52 rounded-full" />
            <div className="skeleton-shimmer h-4 w-36 rounded-full" />
          </div>
          <div className="skeleton-shimmer mt-4 h-16 w-full rounded-lg" />
        </Card>
      ))}
    </div>
  );
}

export function AnomaliesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [status, setStatus] = useState("");
  const [ruleCode, setRuleCode] = useState("");
  const [applied, setApplied] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, page_size: pageSize, ...applied };
      const res = await apiClient.get("/anomalies", { params });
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

  const setAlertStatus = async (alertId, nextStatus) => {
    setUpdatingId(alertId);
    try {
      await apiClient.patch(`/admin/anomalies/${alertId}`, { status: nextStatus });
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setUpdatingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Anomaly Alerts</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Automated activity alerts across Duplicate Burst, Excessive Failures, Large Amount, and High Frequency rules ({total} total).
        </p>
      </div>

      <Card padded>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = {};
            if (status) next.status = status;
            if (ruleCode) next.rule_code = ruleCode;
            setPage(1);
            setApplied(next);
          }}
          className="flex flex-wrap items-center gap-3"
        >
          <Select
            aria-label="Filter by rule"
            value={ruleCode}
            onChange={(e) => setRuleCode(e.target.value)}
          >
            <option value="">All rules</option>
            <option value="DUPLICATE_BURST">DUPLICATE_BURST</option>
            <option value="EXCESSIVE_FAILURES">EXCESSIVE_FAILURES</option>
            <option value="LARGE_AMOUNT">LARGE_AMOUNT</option>
            <option value="HIGH_FREQUENCY">HIGH_FREQUENCY</option>
          </Select>
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="REVIEWED">REVIEWED</option>
            <option value="DISMISSED">DISMISSED</option>
          </Select>
          <Button type="submit" variant="primary">
            Filter
          </Button>
        </form>
      </Card>

      {loading ? (
        <AnomaliesSkeleton />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No anomaly alerts found"
          description="Try firing 10 parallel copies or submitting a large transaction (≥ 80% of currency limit)."
        />
      ) : (
        <div className="space-y-4">
          {items.map((alert) => (
            <Card key={alert.id} padded interactive>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-ink">
                    {RULE_LABELS[alert.rule_code] || alert.rule_code}
                  </span>
                  <StatusBadge value={alert.severity} dot />
                  <StatusBadge value={alert.status} dot />
                </div>
                <span className="text-xs text-ink-subtle">
                  Window: {formatTimestamp(alert.window_start)}
                </span>
              </div>

              {RULE_DESCRIPTIONS[alert.rule_code] ? (
                <p className="mt-2 text-xs text-ink-muted">
                  {RULE_DESCRIPTIONS[alert.rule_code]}
                </p>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-ink-muted">
                {alert.transaction_id ? (
                  <Link
                    to={`/admin/payments/${alert.transaction_id}`}
                    className="font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                  >
                    Payment Reference: {alert.client_txn_id || alert.transaction_id}
                  </Link>
                ) : null}
                <span>Created: {formatTimestamp(alert.created_at)}</span>
              </div>

              <DetailGrid data={alert.details} className="mt-3" />

              {user?.role === "ADMIN" ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {["OPEN", "REVIEWED", "DISMISSED"].map((next) =>
                    alert.status !== next ? (
                      <Button
                        key={next}
                        variant="secondary"
                        size="sm"
                        loading={updatingId === alert.id}
                        onClick={() => setAlertStatus(alert.id, next)}
                      >
                        Mark {next}
                      </Button>
                    ) : null
                  )}
                </div>
              ) : null}
            </Card>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span>
              Page <strong className="text-ink">{page}</strong> of{" "}
              <strong className="text-ink">{totalPages}</strong>
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
