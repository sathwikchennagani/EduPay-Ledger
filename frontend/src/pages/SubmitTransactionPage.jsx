import { useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError, normalizeApiResult } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../components/ToastContext";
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
  success: "border-emerald-200 bg-emerald-50 text-emerald-950",
  info: "border-teal-200 bg-teal-50 text-teal-950",
  warning: "border-amber-200 bg-amber-50 text-amber-950",
  pending: "border-sky-200 bg-sky-50 text-sky-950",
  error: "border-rose-200 bg-rose-50 text-rose-950",
};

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

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Pay Fee</h1>
        <p className="mt-1 text-sm text-slate-600">
          Educational simulation only, no real money. Select your fee type and semester, review
          your payment details, and confirm.
        </p>
      </div>

      {/* Stepper */}
      <ol className="flex items-center gap-3 text-xs font-semibold">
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
              className={`rounded-full px-3 py-1.5 ring-1 ring-inset ${
                active
                  ? "bg-blue-900 text-white ring-blue-900"
                  : done
                    ? "bg-teal-50 text-teal-800 ring-teal-200"
                    : "bg-white text-slate-500 ring-slate-200"
              }`}
            >
              {item.label}
            </li>
          );
        })}
      </ol>

      {/* Step 1: Form */}
      {step === "form" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setStep("review");
          }}
          className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fee-type" className="block text-sm font-medium text-slate-700">
                Fee Type
              </label>
              <select
                id="fee-type"
                value={feeType}
                onChange={updateIntent(setFeeType)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {FEE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="fee-sem" className="block text-sm font-medium text-slate-700">
                Semester
              </label>
              <select
                id="fee-sem"
                value={semester}
                onChange={updateIntent(setSemester)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {SEMESTERS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            Stored payment description:{" "}
            <span className="font-semibold text-slate-900">{description}</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fee-amount" className="block text-sm font-medium text-slate-700">
                Amount
              </label>
              <input
                id="fee-amount"
                type="text"
                required
                inputMode="decimal"
                value={amount}
                onChange={updateIntent(setAmount)}
                placeholder="15000.00"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="fee-currency" className="block text-sm font-medium text-slate-700">
                Currency (defaults to INR)
              </label>
              <select
                id="fee-currency"
                value={currency}
                onChange={updateIntent(setCurrency)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="INR">INR (Indian Rupee)</option>
                <option value="USD">USD (US Dollar)</option>
                <option value="EUR">EUR (Euro)</option>
                <option value="GBP">GBP (British Pound)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fee-ref" className="block text-sm font-medium text-slate-700">
                Payment Reference
              </label>
              <input
                id="fee-ref"
                type="text"
                required
                value={clientTxnId}
                onChange={updateIntent(setClientTxnId)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="fee-mode" className="block text-sm font-medium text-slate-700">
                Simulation Mode
              </label>
              <select
                id="fee-mode"
                value={simulationMode}
                onChange={updateIntent(setSimulationMode)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="SUCCESS">Normal payment (SUCCESS)</option>
                <option value="HOLD">Pending review (HOLD)</option>
                <option value="PROCESSING_FAILURE">Simulated failure (ERR_011)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Review Payment →
            </button>
            <button
              type="button"
              onClick={startNewPayment}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset Form
            </button>
          </div>
        </form>
      ) : null}

      {/* Step 2: Review */}
      {step === "review" ? (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Review Fee Payment</h2>
          <p className="text-xs text-slate-500">
            Confirm the details below before submitting. Simulation only — no real money will be charged.
          </p>
          <dl className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Fee Details</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{description}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Amount</dt>
              <dd className="mt-0.5 font-mono-tabular text-lg font-bold text-slate-900">
                {amount} {currency}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Payment Reference</dt>
              <dd className="mt-0.5 font-mono-tabular text-slate-800">{clientTxnId}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Simulation Mode</dt>
              <dd className="mt-0.5 text-slate-800">{simulationMode}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-slate-500">
                Idempotency Key (reused safely on retries)
              </dt>
              <dd className="mt-0.5 break-all font-mono-tabular text-xs text-slate-700">
                {idempotencyKey}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmPayment}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Processing…" : "Confirm & Pay Fee"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep("form")}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              ← Edit Details
            </button>
          </div>
        </section>
      ) : null}

      {/* Step 3: Result */}
      {step === "result" && lastOutcome ? (
        <section
          className={`page-fade rounded-xl border p-6 shadow-sm ${
            PANEL_TONE[lastOutcome.variant] || PANEL_TONE.info
          }`}
        >
          <div className="flex flex-wrap items-start gap-4">
            {lastOutcome.isSuccess && !lastOutcome.isReplay ? (
              <svg
                className="check-draw h-10 w-10 shrink-0 text-emerald-600"
                viewBox="0 0 36 36"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="18" cy="18" r="16" stroke="currentColor" strokeWidth="2.5" opacity="0.3" />
                <path
                  d="M11 18.5l4.5 4.5L25 13.5"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold">{lastOutcome.title}</h2>
                <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono-tabular text-xs font-semibold ring-1 ring-inset ring-black/10">
                  {lastResult?.httpStatus ? `HTTP ${lastResult.httpStatus}` : "NETWORK"}
                </span>
                {lastOutcome.isReplay ? (
                  <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                    Idempotent-Replayed: true
                  </span>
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
              <button
                type="button"
                disabled={submitting}
                onClick={handleRetrySameKey}
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
              >
                Retry with the same idempotency key
              </button>
            ) : null}
            {txFromResult?.id ? (
              <Link
                to={`/payments/${txFromResult.id}`}
                className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-950"
              >
                View Status Timeline →
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setStep("form")}
              className="rounded-lg border border-black/15 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Back to Form
            </button>
            <button
              type="button"
              onClick={startNewPayment}
              className="rounded-lg border border-black/15 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              New Payment
            </button>
          </div>
        </section>
      ) : null}

      {/* Collapsed Demo Tools Panel */}
      <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <summary className="cursor-pointer select-none px-6 py-4 text-sm font-semibold text-slate-800 hover:bg-slate-50">
          Demo tools <span className="ml-2 text-xs font-normal text-slate-500">(collapsed by default — retry & duplicate simulation)</span>
        </summary>
        <div className="border-t border-slate-200 p-6">
          <p className="text-xs text-slate-600">
            Simulation only: test how EduPay Ledger handles duplicate retries, changed payloads
            (<span className="font-mono-tabular">ERR_005</span>), reused payment references
            (<span className="font-mono-tabular">ERR_006</span>), and 10 simultaneous requests.
          </p>
          <p className="mt-2 break-all font-mono-tabular text-[11px] text-slate-500">
            Active Idempotency-Key: {idempotencyKey}
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={handleRetrySameKey}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Retry same payment
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConflictChangedAmount}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              Reuse key with changed amount (+1.00)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleReusedReference}
              className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
            >
              Reuse payment reference (ERR_006)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleFireTenParallel}
              className="rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-950 disabled:opacity-60"
            >
              Fire 10 parallel copies
            </button>
          </div>

          {simLogs.length > 0 ? (
            <div className="mt-5 overflow-hidden rounded-lg border border-slate-200">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700">
                {simLabel} — {simLogs.length} response{simLogs.length === 1 ? "" : "s"} (
                {simLogs.filter((r) => r.replayed).length} replayed,{" "}
                {simLogs.filter((r) => !r.replayed).length} fresh)
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">HTTP</th>
                      <th className="px-3 py-2">Replayed?</th>
                      <th className="px-3 py-2">Outcome</th>
                      <th className="px-3 py-2">Request ID</th>
                      <th className="px-3 py-2 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {simLogs.map((entry, idx) => (
                      <tr key={`${entry.index}-${idx}`}>
                        <td className="px-3 py-2 font-mono-tabular text-slate-500">{entry.index}</td>
                        <td className="px-3 py-2 font-mono-tabular font-semibold text-slate-900">
                          {entry.httpStatus || "ERR"}
                        </td>
                        <td className="px-3 py-2">
                          {entry.replayed ? (
                            <span className="rounded-full bg-teal-50 px-2 py-0.5 font-medium text-teal-800">
                              replayed
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                              fresh
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {entry.error ? (
                            <span className="font-mono-tabular text-rose-700">{entry.error.code}</span>
                          ) : (
                            <StatusBadge value={entry.data?.status} />
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono-tabular text-slate-600">
                          {entry.requestId || "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular text-slate-500">
                          {entry.latencyMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
