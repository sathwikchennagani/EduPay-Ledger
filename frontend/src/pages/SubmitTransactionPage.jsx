import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  FlaskConical,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { apiClient, normalizeApiError, normalizeApiResult } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../components/ToastContext";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../components/ui";
import { generateClientTxnId, generateIdempotencyKey } from "../utils/format";
import { describePaymentOutcome } from "../utils/outcomeMessages";

const FEE_TYPES = ["Tuition", "Exam", "Hostel", "Library", "Transport"];
const SEMESTERS = [
  "Semester 1",
  "Semester 2",
  "Semester 3",
  "Semester 4",
  "Semester 5",
  "Semester 6",
  "Semester 7",
  "Semester 8",
];

function bumpAmountString(raw) {
  const cleaned = String(raw || "").trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return "101.00";
  const sign = match[1];
  const whole = match[2];
  const frac = match[3] || "00";
  const scale = Math.max(2, frac.length);
  const scaledFrac = frac.padEnd(scale, "0");
  const factor = 10n ** BigInt(scale);
  const current = BigInt(whole + scaledFrac) * (sign === "-" ? -1n : 1n);
  const next = current + factor;
  const neg = next < 0n;
  const absStr = (neg ? -next : next).toString().padStart(scale + 1, "0");
  return `${neg ? "-" : ""}${absStr.slice(0, -scale)}.${absStr.slice(-scale)}`;
}

const PANEL_TONE = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-950 shadow-[var(--shadow-glow-success)]",
  info: "border-teal-200 bg-teal-50 text-teal-950 shadow-[var(--shadow-glow-teal)]",
  warning: "border-amber-200 bg-amber-50 text-amber-950 shadow-[var(--shadow-glow-warning)]",
  pending: "border-sky-200 bg-sky-50 text-sky-950 shadow-[var(--shadow-glow-navy)]",
  error: "border-rose-200 bg-rose-50 text-rose-950 shadow-[var(--shadow-glow-danger)]",
};

function AnimatedSuccessCheck() {
  return (
    <motion.div
      className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-emerald-300 bg-emerald-100 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-50 dark:text-emerald-400"
      initial={{ scale: 0.65, rotateY: -65, opacity: 0 }}
      animate={{ scale: 1, rotateY: 0, opacity: 1 }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      style={{ transformPerspective: 600 }}
      aria-hidden="true"
    >
      <motion.svg
        className="h-9 w-9"
        viewBox="0 0 36 36"
        fill="none"
        initial={{ scale: 0.9 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.25, delay: 0.12 }}
      >
        <circle cx="18" cy="18" r="15" stroke="currentColor" strokeWidth="2" opacity="0.22" />
        <motion.path
          d="M11 18.5l4.8 4.8L25 13"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.38, delay: 0.12, ease: "easeOut" }}
        />
      </motion.svg>
    </motion.div>
  );
}

function OutcomeIcon({ outcome }) {
  if (outcome.isSuccess && !outcome.isReplay) return <AnimatedSuccessCheck />;
  if (outcome.isReplay) {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
        <Info className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  if (outcome.variant === "warning") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  if (outcome.variant === "pending") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700">
        <Clock className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
      <AlertCircle className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

export function SubmitTransactionPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState("form"); // "form" | "review" | "result"
  const [feeType, setFeeType] = useState("Tuition");
  const [semester, setSemester] = useState("Semester 3");
  const [clientTxnId, setClientTxnId] = useState(() => generateClientTxnId());
  const [amount, setAmount] = useState("15000.00");
  const [currency, setCurrency] = useState("INR");
  const [simulationMode, setSimulationMode] = useState("SUCCESS");

  // Idempotency key is generated once per payment intent and reused on retries/timeouts.
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [lastOutcome, setLastOutcome] = useState(null);
  const [resultTick, setResultTick] = useState(0);
  const [simLogs, setSimLogs] = useState([]);
  const [simLabel, setSimLabel] = useState("");

  const description = `${feeType} fee - ${semester}`;

  const updateIntent = (setter) => (e) => {
    setter(e.target.value);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const startNewPayment = () => {
    setClientTxnId(generateClientTxnId());
    setIdempotencyKey(generateIdempotencyKey());
    setLastResult(null);
    setLastOutcome(null);
    setSimLogs([]);
    setSimLabel("");
    setStep("form");
  };

  const buildBody = (overrideAmount, overrideRef) => ({
    client_txn_id: overrideRef || clientTxnId,
    user_id: user.id,
    amount: overrideAmount !== undefined ? overrideAmount : amount,
    currency,
    description,
    simulation_mode: simulationMode,
  });

  const sendOnce = async (key, body) => {
    const t0 = performance.now();
    try {
      const response = await apiClient.post("/transactions", body, {
        headers: { "Idempotency-Key": key },
      });
      return { ...normalizeApiResult(response), latencyMs: Math.round(performance.now() - t0) };
    } catch (err) {
      return { ...normalizeApiError(err), latencyMs: Math.round(performance.now() - t0) };
    }
  };

  const applyOutcome = (result) => {
    const outcome = describePaymentOutcome(result);
    setLastResult(result);
    setLastOutcome(outcome);
    setResultTick((n) => n + 1);
    setStep("result");
    showToast({
      variant: outcome.variant,
      title: outcome.title,
      message: outcome.message,
      code: outcome.code,
    });
    return outcome;
  };

  const handleConfirmPayment = async () => {
    setSubmitting(true);
    const result = await sendOnce(idempotencyKey, buildBody());
    applyOutcome(result);
    setSimLabel("Primary fee payment");
    setSimLogs([{ index: 1, ...result }]);
    setSubmitting(false);
  };

  const handleRetrySameKey = async () => {
    setSubmitting(true);
    const result = await sendOnce(idempotencyKey, buildBody());
    applyOutcome(result);
    setSimLabel("Retry same payment (same key & details)");
    setSimLogs((prev) => [{ index: prev.length + 1, ...result }, ...prev].slice(0, 20));
    setSubmitting(false);
  };

  const handleConflictChangedAmount = async () => {
    setSubmitting(true);
    const alteredAmount = bumpAmountString(amount);
    const result = await sendOnce(idempotencyKey, buildBody(alteredAmount));
    applyOutcome(result);
    setSimLabel(`Changed details test (same key, ${amount} → ${alteredAmount})`);
    setSimLogs((prev) => [{ index: prev.length + 1, ...result }, ...prev].slice(0, 20));
    setSubmitting(false);
  };

  const handleReusedReference = async () => {
    setSubmitting(true);
    const freshKey = generateIdempotencyKey();
    const result = await sendOnce(freshKey, buildBody());
    applyOutcome(result);
    setSimLabel("Reused payment reference with a new key (ERR_006)");
    setSimLogs((prev) => [{ index: prev.length + 1, ...result }, ...prev].slice(0, 20));
    setSubmitting(false);
  };

  const handleFireTenParallel = async () => {
    setSubmitting(true);
    setSimLabel("10 parallel copies (same key & details)");
    const body = buildBody();
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        sendOnce(idempotencyKey, body).then((res) => ({ index: idx + 1, ...res }))
      )
    );
    setSimLogs(results);
    const representative = results.find((r) => !r.replayed) || results[0];
    applyOutcome(representative);
    setSubmitting(false);
  };

  const txFromResult = lastOutcome?.transaction || null;
  const shouldShake =
    lastOutcome && (lastOutcome.variant === "error" || lastOutcome.variant === "warning");

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Pay Fee</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Select your fee type and semester, review your payment details, and confirm.
        </p>
      </div>

      {/* Stepper */}
      <ol className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
        {[
          { key: "form", label: "1. Fee Details" },
          { key: "review", label: "2. Review" },
          { key: "result", label: "3. Result" },
        ].map((item, idx) => {
          const active = step === item.key;
          const done =
            (step === "review" && idx === 0) || (step === "result" && idx < 2);
          return (
            <li
              key={item.key}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 ring-1 ring-inset transition-colors ${
                active
                  ? "bg-navy-900 text-white ring-navy-900"
                  : done
                    ? "bg-teal-50 text-teal-800 ring-teal-200"
                    : "bg-surface text-ink-subtle ring-slate-200"
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {item.label}
            </li>
          );
        })}
      </ol>

      {/* Step 1: Form */}
      {step === "form" ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Fee Payment Details</CardTitle>
              <CardDescription>
                Choose your fee category, semester, and amount to continue
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setStep("review");
              }}
              className="space-y-5"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  id="fee-type"
                  label="Fee Type"
                  value={feeType}
                  onChange={updateIntent(setFeeType)}
                >
                  {FEE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>

                <Select
                  id="fee-sem"
                  label="Semester"
                  value={semester}
                  onChange={updateIntent(setSemester)}
                >
                  {SEMESTERS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-muted px-3.5 py-2.5 text-xs text-ink-muted">
                <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
                <span>
                  Stored payment description:{" "}
                  <strong className="text-ink">{description}</strong>
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  id="fee-amount"
                  label="Amount"
                  type="text"
                  required
                  inputMode="decimal"
                  value={amount}
                  onChange={updateIntent(setAmount)}
                  placeholder="15000.00"
                  className="font-mono-tabular"
                />

                <Select
                  id="fee-currency"
                  label="Currency (defaults to INR)"
                  value={currency}
                  onChange={updateIntent(setCurrency)}
                >
                  <option value="INR">INR (Indian Rupee)</option>
                  <option value="USD">USD (US Dollar)</option>
                  <option value="EUR">EUR (Euro)</option>
                  <option value="GBP">GBP (British Pound)</option>
                </Select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  id="fee-ref"
                  label="Payment Reference"
                  type="text"
                  required
                  value={clientTxnId}
                  onChange={updateIntent(setClientTxnId)}
                  className="font-mono-tabular"
                />

                <Select
                  id="fee-mode"
                  label="Simulation Mode"
                  value={simulationMode}
                  onChange={updateIntent(setSimulationMode)}
                >
                  <option value="SUCCESS">Normal payment (SUCCESS)</option>
                  <option value="HOLD">Pending review (HOLD)</option>
                  <option value="PROCESSING_FAILURE">Simulated failure (ERR_011)</option>
                </Select>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Review Payment
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  onClick={startNewPayment}
                >
                  Reset Form
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 2: Review */}
      {step === "review" ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Review Fee Payment</CardTitle>
              <CardDescription>
                Confirm the details below before submitting your fee payment.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid gap-4 rounded-xl border border-border-subtle bg-surface-muted p-5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Fee Details
                </dt>
                <dd className="mt-1 font-semibold text-ink">{description}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Amount
                </dt>
                <dd className="mt-1 font-mono-tabular text-xl font-bold text-ink">
                  {amount} <span className="text-sm font-semibold text-ink-subtle">{currency}</span>
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Payment Reference
                </dt>
                <dd className="mt-1 font-mono-tabular text-ink-muted">{clientTxnId}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Simulation Mode
                </dt>
                <dd className="mt-1 text-ink-muted">{simulationMode}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Idempotency Key (reused safely on retries)
                </dt>
                <dd className="mt-1 break-all font-mono-tabular text-xs text-ink-muted">
                  {idempotencyKey}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="accent"
                size="lg"
                loading={submitting}
                leftIcon={<ShieldCheck className="h-4 w-4" />}
                onClick={handleConfirmPayment}
              >
                {submitting ? "Processing…" : "Confirm & Pay Fee"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={submitting}
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setStep("form")}
              >
                Edit Details
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 3: Result */}
      {step === "result" && lastOutcome ? (
        <motion.section
          key={resultTick}
          initial={shouldShake ? { scale: 0.96, opacity: 0.8 } : { opacity: 0, scale: 0.92, rotateX: 8, y: 12 }}
          animate={{ opacity: 1, scale: 1, rotateX: 0, y: 0 }}
          transition={{ type: "spring", stiffness: 360, damping: 26 }}
          style={{ transformPerspective: 900 }}
          className={`rounded-[var(--radius-card)] border p-6 ${
            shouldShake ? "shake-error" : ""
          } ${PANEL_TONE[lastOutcome.variant] || PANEL_TONE.info}`}
        >
          <div className="flex flex-wrap items-start gap-4">
            <OutcomeIcon outcome={lastOutcome} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold">{lastOutcome.title}</h2>
                <span className="rounded-md bg-white/85 px-2 py-0.5 font-mono-tabular text-xs font-semibold ring-1 ring-inset ring-black/10">
                  {lastResult?.httpStatus ? `HTTP ${lastResult.httpStatus}` : "NETWORK"}
                </span>
                {lastOutcome.isReplay ? (
                  <Badge tone="teal" className="bg-teal-600 text-white ring-teal-600">
                    Idempotent-Replayed: true
                  </Badge>
                ) : null}
              </div>
              <p className="mt-2 text-sm leading-relaxed">{lastOutcome.message}</p>
              <p className="mt-1.5 text-xs font-medium opacity-85">
                Next step: {lastOutcome.fix}
              </p>
              {lastResult?.requestId ? (
                <p className="mt-2 font-mono-tabular text-[11px] opacity-75">
                  Request ID: {lastResult.requestId}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            {lastOutcome.canRetrySameKey ? (
              <Button
                variant="danger"
                loading={submitting}
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={handleRetrySameKey}
              >
                Retry with the same idempotency key
              </Button>
            ) : null}
            {txFromResult?.id ? (
              <Link to={`/payments/${txFromResult.id}`}>
                <Button variant="primary" rightIcon={<ArrowRight className="h-4 w-4" />}>
                  View Status Timeline
                </Button>
              </Link>
            ) : null}
            <Button
              variant="secondary"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => setStep("form")}
            >
              Back to Form
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={startNewPayment}
            >
              New Payment
            </Button>
          </div>
        </motion.section>
      ) : null}

      {/* Collapsed Demo Tools Panel */}
      <details className="group rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted">
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-teal-600" aria-hidden="true" />
            Demo tools
            <span className="text-xs font-normal text-ink-subtle">
              (collapsed by default — retry & duplicate simulation)
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 text-ink-subtle transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="border-t border-slate-100 p-6">
          <p className="text-xs text-ink-muted">
            Test how EduPay Ledger handles duplicate retries, changed payment details,
            reused payment references, and 10 simultaneous requests.
          </p>
          <p className="mt-2 break-all rounded-lg bg-surface-muted px-3 py-2 font-mono-tabular text-[11px] text-ink-subtle">
            Active Idempotency-Key: {idempotencyKey}
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={submitting}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={handleRetrySameKey}
            >
              Retry same payment
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={submitting}
              leftIcon={<AlertTriangle className="h-3.5 w-3.5 text-amber-600" />}
              onClick={handleConflictChangedAmount}
              className="border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
            >
              Reuse key with changed amount (+1.00)
            </Button>
            <Button
              variant="softDanger"
              size="sm"
              disabled={submitting}
              leftIcon={<AlertCircle className="h-3.5 w-3.5" />}
              onClick={handleReusedReference}
            >
              Reuse payment reference (ERR_006)
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={submitting}
              leftIcon={<Zap className="h-3.5 w-3.5" />}
              onClick={handleFireTenParallel}
            >
              Fire 10 parallel copies
            </Button>
          </div>

          {simLogs.length > 0 ? (
            <div className="mt-5 overflow-hidden rounded-lg border border-border-subtle">
              <div className="border-b border-slate-100 bg-surface-muted px-4 py-2 text-xs font-medium text-ink-muted">
                {simLabel} — {simLogs.length} response{simLogs.length === 1 ? "" : "s"} (
                {simLogs.filter((r) => r.replayed).length} replayed,{" "}
                {simLogs.filter((r) => !r.replayed).length} fresh)
              </div>
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHead sticky={false}>
                    <tr>
                      <TableHeaderCell>#</TableHeaderCell>
                      <TableHeaderCell>HTTP</TableHeaderCell>
                      <TableHeaderCell>Replayed?</TableHeaderCell>
                      <TableHeaderCell>Outcome</TableHeaderCell>
                      <TableHeaderCell>Request ID</TableHeaderCell>
                      <TableHeaderCell align="right">Time</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <TableBody>
                    {simLogs.map((entry, idx) => (
                      <TableRow key={`${entry.index}-${idx}`}>
                        <TableCell className="font-mono-tabular text-ink-subtle">
                          {entry.index}
                        </TableCell>
                        <TableCell className="font-mono-tabular font-semibold text-ink">
                          {entry.httpStatus || "ERR"}
                        </TableCell>
                        <TableCell>
                          <Badge tone={entry.replayed ? "teal" : "success"}>
                            {entry.replayed ? "replayed" : "fresh"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {entry.error ? (
                            <span className="font-mono-tabular font-semibold text-rose-700">
                              {entry.error.code}
                            </span>
                          ) : (
                            <StatusBadge value={entry.data?.status} dot />
                          )}
                        </TableCell>
                        <TableCell className="font-mono-tabular text-ink-subtle">
                          {entry.requestId || "—"}
                        </TableCell>
                        <TableCell align="right" className="font-mono-tabular text-ink-subtle">
                          {entry.latencyMs} ms
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
