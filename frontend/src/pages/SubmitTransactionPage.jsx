import { useState } from "react";
import { Link } from "react-router-dom";
import { apiClient, normalizeApiError, normalizeApiResult } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import { generateClientTxnId, generateIdempotencyKey } from "../utils/format";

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

  const markIntentEdited = (setter) => (e) => {
    setter(e.target.value);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const startNewIntent = () => {
    setClientTxnId(generateClientTxnId());
    setIdempotencyKey(generateIdempotencyKey());
    setLastResult(null);
  };

  const sendPayload = async (overrideKey, overrideBody) => {
    const body = overrideBody || {
      client_txn_id: clientTxnId,
      user_id: user.id,
      amount,
      currency,
      description: description === "" ? null : description,
      simulation_mode: simulationMode,
    };
    const key = overrideKey || idempotencyKey;
    try {
      const response = await apiClient.post("/transactions", body, {
        headers: { "Idempotency-Key": key },
      });
      return normalizeApiResult(response);
    } catch (err) {
      return normalizeApiError(err);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const result = await sendPayload();
    setLastResult(result);
    setSubmitting(false);
  };

  const handleRetrySameKey = async () => {
    setSubmitting(true);
    const result = await sendPayload(idempotencyKey);
    setLastResult(result);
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
              onClick={handleRetrySameKey}
              disabled={submitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Retry same key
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
              Submit the form to see the HTTP status, replay header, request ID, and resulting
              ledger transaction.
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
    </div>
  );
}
