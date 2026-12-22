const LABEL_MAP = {
  threshold: "Threshold",
  window_seconds: "Time Window",
  duplicate_count: "Duplicate Attempts",
  failure_count: "Failed Attempts",
  request_count: "Total Requests",
  idempotency_key: "Idempotency Key",
  client_txn_id: "Payment Reference",
  transaction_id: "Payment ID",
  event_id: "Event ID",
  sequence_no: "Step Number",
  previous_state: "Previous Status",
  new_state: "New Status",
  reason_code: "Reason",
  rejection_code: "Error Code",
  rejection_reason: "Reason Details",
  simulation_mode: "Payment Mode",
  admin_release: "Admin Release",
  stage: "Stage",
  amount: "Amount",
  currency: "Currency",
  limit: "Currency Limit",
  ratio: "Limit Ratio",
  percent_of_limit: "Of Currency Limit",
  expected_hash: "Expected Hash",
  actual_hash: "Recorded Hash",
  issue: "Issue Found",
  detail: "Details",
  error: "Error",
};

const STAGE_MAP = {
  business_validation: "Business validation",
  structural_validation: "Structural validation",
  accept: "Request accepted",
  dispatch: "Payment dispatched",
  processing: "Payment processing",
  completed: "Completed",
  rejected: "Rejected",
  hold: "Placed on hold",
};

function humanizeKey(key) {
  if (LABEL_MAP[key]) return LABEL_MAP[key];
  return String(key || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatDuration(seconds) {
  const num = Number(seconds);
  if (!Number.isFinite(num)) return String(seconds);
  if (num < 60) return `${num} second${num === 1 ? "" : "s"}`;
  if (num % 60 === 0) {
    const mins = num / 60;
    return `${mins} minute${mins === 1 ? "" : "s"}`;
  }
  const mins = Math.floor(num / 60);
  const rem = num % 60;
  return `${mins}m ${rem}s`;
}

function formatValue(key, value) {
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "window_seconds") return formatDuration(value);
  if (key === "stage" && typeof value === "string") {
    return STAGE_MAP[value] || value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (key === "simulation_mode" && typeof value === "string") {
    if (value === "SUCCESS") return "Normal payment";
    if (value === "HOLD") return "Pending review (Hold)";
    if (value === "PROCESSING_FAILURE") return "Simulated failure";
  }
  if (key === "issue" && typeof value === "string") {
    return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? "None" : value.map((v) => String(v)).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value)
      .map(([k, v]) => `${humanizeKey(k)}: ${formatValue(k, v)}`)
      .join(" · ");
  }
  return String(value);
}

/**
 * Renders structured backend details/metadata as clean human-readable label/value tiles
 * instead of raw JSON code blocks.
 */
export function DetailGrid({ data, surface = "muted", className = "" }) {
  if (!data || typeof data !== "object") return null;
  const entries = Object.entries(data);
  if (entries.length === 0) return null;

  const tileCls =
    surface === "white"
      ? "bg-surface border-slate-200/80"
      : "bg-surface-muted/85 border-slate-200/80";

  return (
    <dl className={`grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 ${className}`}>
      {entries.map(([key, value]) => {
        const display = formatValue(key, value);
        const isLong = display.length > 26;
        return (
          <div
            key={key}
            className={`rounded-lg border px-3 py-2 ${tileCls} ${
              isLong ? "sm:col-span-2" : ""
            }`}
          >
            <dt className="text-[11px] font-medium text-ink-subtle">
              {humanizeKey(key)}
            </dt>
            <dd className="mt-0.5 break-all text-xs font-semibold text-ink">
              {display}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
