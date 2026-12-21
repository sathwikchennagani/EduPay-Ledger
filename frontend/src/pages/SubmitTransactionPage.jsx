import { useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError, normalizeApiResult } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import { generateClientTxnId, generateIdempotencyKey } from "../utils/format";

/**
 * Increment a decimal string by +1.00 using integer string math (BigInt) so JS floats never touch money.
 */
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

export function SubmitTransactionPage() {
  const { user } = useAuth();
  const [clientTxnId, setClientTxnId] = useState(() => generateClientTxnId());
  const [amount, setAmount] = useState("100.00");
  const [currency, setCurrency] = useState("USD");
  const [description, setDescription] = useState("Simulated ledger transfer");
  const [simulationMode, setSimulationMode] = useState("SUCCESS");

  // Key is created once per submission intent and reused on retries/timeouts.
  // Any edit to the form regenerates a fresh key for the new intent.
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [simLogs, setSimLogs] = useState([]);
  const [simLabel, setSimLabel] = useState("");

  const markIntentEdited = (setter) => (e) => {
    setter(e.target.value);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const startNewIntent = () => {
    setClientTxnId(generateClientTxnId());
    setIdempotencyKey(generateIdempotencyKey());
    setLastResult(null);
    setSimLogs([]);
    setSimLabel("");
  };

  const buildBody = (overrideAmount) => ({
    client_txn_id: clientTxnId,
    user_id: user.id,
    amount: overrideAmount !== undefined ? overrideAmount : amount,
    currency,
    description: description === "" ? null : description,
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const result = await sendOnce(idempotencyKey, buildBody());
    setLastResult(result);
    setSimLabel("Primary submission");
    setSimLogs([{ index: 1, ...result }]);
    setSubmitting(false);
  };

  const handleRetrySameKey = async () => {
    setSubmitting(true);
    const result = await sendOnce(idempotencyKey, buildBody());
    setLastResult(result);
    setSimLabel("Retry same request (same key & payload)");
    setSimLogs((prev) => [{ index: prev.length + 1, ...result }, ...prev].slice(0, 20));
    setSubmitting(false);
  };

  const handleConflictChangedAmount = async () => {
    setSubmitting(true);
    const alteredAmount = bumpAmountString(amount);
    const result = await sendOnce(idempotencyKey, buildBody(alteredAmount));
    setLastResult(result);
    setSimLabel(`Conflict test (same key, changed amount ${amount} → ${alteredAmount})`);
    setSimLogs((prev) => [{ index: prev.length + 1, ...result }, ...prev].slice(0, 20));
    setSubmitting(false);
  };

  const handleFireTenParallel = async () => {
    setSubmitting(true);
    setSimLabel("10 parallel copies (same key & payload)");
    const body = buildBody();
    const promises = Array.from({ length: 10 }, (_, idx) =>
      sendOnce(idempotencyKey, body).then((res) => ({ index: idx + 1, ...res }))
    );
    const results = await Promise.all(promises);
    setSimLogs(results);
    const firstNonReplay = results.find((r) => !r.replayed) || results[0];
    setLastResult(firstNonReplay);
    setSubmitting(false);
  };

  const txFromResult =
    lastResult?.data || lastResult?.error?.details?.transaction || null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Submit Transaction</h1>
        <p className="mt-1 text-sm text-slate-600">
          Your <span className="font-mono-tabular font-medium">Idempotency-Key</span> is generated once per
          intent. Editing the form generates a new key; retrying reuses the current key. Disabling the
          button is only a UI convenience — PostgreSQL enforces uniqueness.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2"
        >
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="font-semibold uppercase tracking-wide text-slate-500">
              Current Idempotency-Key
            </span>
            <p className="mt-1 break-all font-mono-tabular text-sm text-slate-900">
              {idempotencyKey}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-client-id" className="block text-sm font-medium text-slate-700">
                Client Transaction ID
              </label>
              <input
                id="tx-client-id"
                type="text"
                required
                value={clientTxnId}
                onChange={markIntentEdited(setClientTxnId)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="tx-currency" className="block text-sm font-medium text-slate-700">
                Currency
              </label>
              <input
                id="tx-currency"
                type="text"
                required
                maxLength={3}
                list="currency-options"
                value={currency}
                onChange={markIntentEdited(setCurrency)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700"
              />
              <datalist id="currency-options">
                <option value="USD" />
                <option value="INR" />
                <option value="EUR" />
                <option value="GBP" />
              </datalist>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-amount" className="block text-sm font-medium text-slate-700">
                Amount (decimal string)
              </label>
              <input
                id="tx-amount"
                type="text"
                required
                inputMode="decimal"
                value={amount}
                onChange={markIntentEdited(setAmount)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700"
                placeholder="100.00"
              />
            </div>

            <div>
              <label htmlFor="tx-mode" className="block text-sm font-medium text-slate-700">
                Simulation Mode
              </label>
              <select
                id="tx-mode"
                value={simulationMode}
                onChange={markIntentEdited(setSimulationMode)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700"
              >
                <option value="SUCCESS">SUCCESS (commit)</option>
                <option value="PROCESSING_FAILURE">PROCESSING_FAILURE (ERR_011)</option>
                <option value="HOLD">HOLD (202 pending admin release)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="tx-desc" className="block text-sm font-medium text-slate-700">
              Description (optional)
            </label>
            <input
              id="tx-desc"
              type="text"
              maxLength={500}
              value={description}
              onChange={markIntentEdited(setDescription)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700"
            />
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? "Submitting…" : "Submit Transaction"}
            </button>
            <button
              type="button"
              onClick={startNewIntent}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              New Intent
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Latest Response</h2>
          {!lastResult ? (
            <p className="mt-3 text-sm text-slate-500">
              Submit the form or trigger a simulation below to inspect the HTTP status, replay
              header, request ID, and ledger outcome.
            </p>
          ) : (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono-tabular text-xs font-semibold text-white">
                  HTTP {lastResult.httpStatus || "ERR"}
                </span>
                {lastResult.replayed ? (
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">
                    Idempotent-Replayed: true
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    Fresh execution
                  </span>
                )}
              </div>

              {txFromResult?.status ? (
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Status:</span>
                  <StatusBadge value={txFromResult.status} />
                </div>
              ) : null}

              {lastResult.error ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <p className="font-semibold">{lastResult.error.code}</p>
                  <p className="mt-0.5">{lastResult.error.message}</p>
                </div>
              ) : null}

              <div className="text-xs text-slate-600">
                <p>
                  <span className="font-medium text-slate-800">Request ID:</span>{" "}
                  <span className="break-all font-mono-tabular">{lastResult.requestId || "—"}</span>
                </p>
                {txFromResult?.amount ? (
                  <p className="mt-1">
                    <span className="font-medium text-slate-800">Amount:</span>{" "}
                    <span className="font-mono-tabular">
                      {txFromResult.amount} {txFromResult.currency}
                    </span>
                  </p>
                ) : null}
              </div>

              {txFromResult?.id ? (
                <Link
                  to={`/transactions/${txFromResult.id}`}
                  className="inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  View transaction details & ledger →
                </Link>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Clearly labelled Simulation Panel */}
      <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Simulation only
            </span>
            <h2 className="mt-1 text-base font-semibold text-slate-900">
              Idempotency & Concurrency Simulation Panel
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Test replay safety, payload conflict rejection (`ERR_005`), and parallel submission
              against the live PostgreSQL backend using the current form key.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={handleRetrySameKey}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            Retry same request
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConflictChangedAmount}
            className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
          >
            Reuse key with changed amount (+1.00)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleFireTenParallel}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            Fire 10 parallel copies
          </button>
        </div>

        {simLogs.length > 0 ? (
          <div className="mt-5 overflow-hidden rounded-lg border border-slate-200 bg-white">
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
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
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
      </section>
    </div>
  );
}
