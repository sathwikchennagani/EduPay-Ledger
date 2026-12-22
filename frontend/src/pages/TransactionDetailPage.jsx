import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Hash,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { ErrorState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui";
import { formatTimestamp, shortHash } from "../utils/format";

const STATE_NODE = {
  COMMITTED: { icon: CheckCircle2, cls: "bg-emerald-50 text-emerald-700 ring-emerald-300" },
  REJECTED: { icon: XCircle, cls: "bg-rose-50 text-rose-700 ring-rose-300" },
  PROCESSING: { icon: Clock, cls: "bg-indigo-50 text-indigo-700 ring-indigo-300" },
  VALIDATED: { icon: ShieldCheck, cls: "bg-sky-50 text-sky-700 ring-sky-300" },
  RECEIVED: { icon: Clock, cls: "bg-amber-50 text-amber-700 ring-amber-300" },
};

function DetailSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading payment details">
      <div className="space-y-2">
        <div className="skeleton-shimmer h-3.5 w-36 rounded-full" />
        <div className="skeleton-shimmer h-8 w-72 rounded-lg" />
      </div>
      <div className="h-44 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="skeleton-shimmer h-3 w-20 rounded-full" />
              <div className="skeleton-shimmer h-5 w-32 rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <div className="h-64 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="skeleton-shimmer h-5 w-48 rounded-md" />
        <div className="mt-6 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-20 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function TransactionDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [tx, setTx] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [txRes, ledRes] = await Promise.all([
        apiClient.get(`/transactions/${id}`),
        apiClient.get(`/transactions/${id}/ledger`),
      ]);
      setTx(txRes.data?.data || null);
      setLedger(ledRes.data?.data?.events || []);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRelease = async () => {
    setReleasing(true);
    try {
      await apiClient.post(`/admin/transactions/${id}/process`);
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setReleasing(false);
    }
  };

  if (loading) return <DetailSkeleton />;
  if (error && !tx) return <ErrorState code={error.code} message={error.message} onRetry={load} />;
  if (!tx) return null;

  const backPath = user?.role === "ADMIN" ? "/admin/payments" : "/payments";
  const backLabel = user?.role === "ADMIN" ? "Back to All Payments" : "Back to My Payments";

  return (
    <div className="page-fade space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to={backPath}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {backLabel}
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-mono-tabular text-2xl font-bold tracking-tight text-ink">
              {tx.client_txn_id}
            </h1>
            <StatusBadge value={tx.status} dot />
          </div>
          <p className="mt-1 text-xs text-ink-subtle">
            Payment reference · {tx.description || "College fee payment"}
          </p>
        </div>

        {user?.role === "ADMIN" && tx.status === "RECEIVED" && tx.simulation_mode === "HOLD" ? (
          <Button
            variant="primary"
            loading={releasing}
            leftIcon={<Play className="h-4 w-4" />}
            onClick={handleRelease}
          >
            {releasing ? "Releasing…" : "Release HOLD Transaction"}
          </Button>
        ) : null}
      </div>

      {error ? <ErrorState code={error.code} message={error.message} onRetry={load} /> : null}

      {/* Metadata card */}
      <Card padded>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Amount
            </p>
            <p className="mt-1 font-mono-tabular text-xl font-bold text-ink">
              {tx.amount} <span className="text-sm font-semibold text-ink-subtle">{tx.currency}</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Simulation Mode
            </p>
            <p className="mt-1.5 text-sm font-semibold text-ink">{tx.simulation_mode}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Event Count
            </p>
            <p className="mt-1.5 font-mono-tabular text-sm font-semibold text-ink">
              {tx.event_count} ledger steps
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Created At
            </p>
            <p className="mt-1 text-sm text-ink-muted">{formatTimestamp(tx.created_at)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Updated At
            </p>
            <p className="mt-1 text-sm text-ink-muted">{formatTimestamp(tx.updated_at)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Description
            </p>
            <p className="mt-1 text-sm text-ink-muted">{tx.description || "—"}</p>
          </div>

          <div className="rounded-lg border border-border-subtle bg-surface-muted p-3 sm:col-span-2 lg:col-span-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              <Hash className="h-3.5 w-3.5" aria-hidden="true" />
              Last Event Hash (SHA-256)
            </p>
            <p className="mt-1 break-all font-mono-tabular text-xs text-ink-muted">
              {tx.last_event_hash}
            </p>
          </div>

          {tx.rejection_code ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 sm:col-span-2 lg:col-span-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>
                <span className="font-semibold">{tx.rejection_code}:</span> {tx.rejection_reason}
              </span>
            </div>
          ) : null}
        </div>
      </Card>

      {/* Vertical state & ledger timeline */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Payment Status Timeline</CardTitle>
            <CardDescription>
              Per-transaction append-only SHA-256 hash chain · Tamper-evident (not tamper-proof)
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ol className="relative ml-4 border-l-2 border-slate-200 pl-7">
            {ledger.map((ev, idx) => {
              const node = STATE_NODE[ev.new_state] || STATE_NODE.RECEIVED;
              const NodeIcon = node.icon;
              return (
                <motion.li
                  key={ev.event_id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx * 0.05, 0.25),
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="relative pb-6 last:pb-0"
                >
                  {/* Timeline node */}
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[43px] top-1 flex h-8 w-8 items-center justify-center rounded-full ring-2 ring-inset ${node.cls}`}
                  >
                    <NodeIcon className="h-4 w-4" />
                  </span>

                  <div className="rounded-xl border border-border-subtle bg-surface-muted/60 p-4 transition-colors hover:border-slate-300">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-navy-900 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-white">
                          #{ev.sequence_no}
                        </span>
                        <span className="text-xs font-medium text-ink-subtle">
                          {ev.previous_state || "START"} →
                        </span>
                        <StatusBadge value={ev.new_state} dot />
                        {ev.reason_code ? (
                          <span className="rounded bg-surface px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-ink-muted ring-1 ring-inset ring-slate-200">
                            {ev.reason_code}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-ink-subtle">
                        {formatTimestamp(ev.created_at)}
                      </span>
                    </div>

                    <div className="mt-3 grid gap-2 text-xs text-ink-muted sm:grid-cols-2">
                      <p title={ev.previous_hash || "null"}>
                        <span className="font-semibold text-ink">prev:</span>{" "}
                        <span className="font-mono-tabular">{shortHash(ev.previous_hash)}</span>
                      </p>
                      <p title={ev.event_hash}>
                        <span className="font-semibold text-ink">hash:</span>{" "}
                        <span className="font-mono-tabular">{shortHash(ev.event_hash)}</span>
                      </p>
                    </div>

                    {ev.metadata && Object.keys(ev.metadata).length > 0 ? (
                      <pre className="mt-3 overflow-x-auto rounded-lg bg-surface p-2.5 font-mono-tabular text-[11px] text-ink-muted ring-1 ring-inset ring-slate-200">
                        {JSON.stringify(ev.metadata, null, 2)}
                      </pre>
                    ) : null}
                  </div>
                </motion.li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
