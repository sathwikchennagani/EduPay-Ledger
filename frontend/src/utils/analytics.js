import { apiClient } from "../api/client";

const SCALE = 6;
const FACTOR = 10n ** BigInt(SCALE);

export const FEE_RULE_LABELS = {
  DUPLICATE_BURST: "Duplicate Burst",
  EXCESSIVE_FAILURES: "Excessive Failures",
  LARGE_AMOUNT: "Large Amount",
  HIGH_FREQUENCY: "High Frequency",
};

/**
 * Parse a decimal money string into exact scaled BigInt (NUMERIC(20,6) equivalent).
 * Never uses float arithmetic for money totals.
 */
export function parseScaledMoney(raw) {
  const s = String(raw ?? "0").trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) return 0n;
  const neg = match[1] === "-";
  const whole = match[2];
  const frac = (match[3] || "").slice(0, SCALE).padEnd(SCALE, "0");
  const value = BigInt(whole) * FACTOR + BigInt(frac);
  return neg ? -value : value;
}

export function formatScaledMoney(scaled) {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const whole = abs / FACTOR;
  const fracFull = (abs % FACTOR).toString().padStart(SCALE, "0");
  const trimmed = fracFull.replace(/0+$/, "");
  const frac = trimmed.length < 2 ? fracFull.slice(0, 2) : trimmed;
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

export function formatDisplayMoney(currency, amountStr) {
  const symbols = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };
  const sym = symbols[currency] || `${currency} `;
  return `${sym}${amountStr}`;
}

export function getDateFromForRange(range) {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : 30;
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

export function extractFeeType(description) {
  const text = String(description || "").trim();
  if (!text) return "Other";
  const match = /^([A-Za-z ]+?)\s+fee\b/i.exec(text);
  if (match) return match[1].trim();
  const firstPart = text.split("-")[0]?.trim();
  return firstPart && firstPart.length <= 24 ? firstPart : "Other";
}

/**
 * Fetch real paginated items from an existing API endpoint without inventing data.
 */
export async function fetchAllPages(path, params = {}, { maxPages = 5, pageSize = 100 } = {}) {
  const items = [];
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await apiClient.get(path, {
      params: { ...params, page, page_size: pageSize },
    });
    const data = res.data?.data;
    const chunk = Array.isArray(data?.items) ? data.items : [];
    total = Number(data?.total ?? chunk.length);
    items.push(...chunk);
    if (items.length >= total || chunk.length < pageSize) break;
  }
  return { items, total, truncated: items.length < total };
}

function toUtcDayKey(isoString) {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function formatShortDay(dayKey) {
  const d = new Date(`${dayKey}T00:00:00Z`);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function buildDailyMoneySeries(rows, currency, statusFilter = "COMMITTED") {
  const buckets = new Map();
  for (const tx of rows) {
    if (currency && tx.currency !== currency) continue;
    if (statusFilter && tx.status !== statusFilter) continue;
    const day = toUtcDayKey(tx.created_at);
    if (!day) continue;
    const cur = buckets.get(day) || { scaled: 0n, count: 0 };
    cur.scaled += parseScaledMoney(tx.amount);
    cur.count += 1;
    buckets.set(day, cur);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, val]) => {
      const amountLabel = formatScaledMoney(val.scaled);
      return {
        date: day,
        label: formatShortDay(day),
        count: val.count,
        amountLabel,
        amountPlot: Number(amountLabel),
      };
    });
}

export function buildDailyCountSparkline(rows, predicate = () => true, days = 7) {
  const now = new Date();
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    buckets.set(d.toISOString().slice(0, 10), 0);
  }
  for (const row of rows) {
    if (!predicate(row)) continue;
    const day = toUtcDayKey(row.created_at);
    if (day && buckets.has(day)) {
      buckets.set(day, buckets.get(day) + 1);
    }
  }
  return Array.from(buckets.entries()).map(([day, v]) => ({ day, v }));
}

export function buildDailyAmountSparkline(rows, currency, days = 7) {
  const now = new Date();
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    buckets.set(d.toISOString().slice(0, 10), 0n);
  }
  for (const tx of rows) {
    if (tx.status !== "COMMITTED") continue;
    if (currency && tx.currency !== currency) continue;
    const day = toUtcDayKey(tx.created_at);
    if (day && buckets.has(day)) {
      buckets.set(day, buckets.get(day) + parseScaledMoney(tx.amount));
    }
  }
  return Array.from(buckets.entries()).map(([day, scaled]) => ({
    day,
    v: Number(formatScaledMoney(scaled)),
  }));
}

export function buildStatusSplit(rows) {
  const counts = {
    COMMITTED: 0,
    REJECTED: 0,
    RECEIVED: 0,
    VALIDATED: 0,
    PROCESSING: 0,
  };
  for (const tx of rows) {
    if (counts[tx.status] !== undefined) counts[tx.status] += 1;
  }
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([status, value]) => ({ name: status, value }));
}

export function buildFeeTypeSeries(rows, currency) {
  const map = new Map();
  for (const tx of rows) {
    if (tx.status !== "COMMITTED") continue;
    if (currency && tx.currency !== currency) continue;
    const feeType = extractFeeType(tx.description);
    const cur = map.get(feeType) || { scaled: 0n, count: 0 };
    cur.scaled += parseScaledMoney(tx.amount);
    cur.count += 1;
    map.set(feeType, cur);
  }
  return Array.from(map.entries())
    .map(([feeType, val]) => {
      const amountLabel = formatScaledMoney(val.scaled);
      return {
        feeType,
        count: val.count,
        amountLabel,
        amountPlot: Number(amountLabel),
      };
    })
    .sort((a, b) => b.amountPlot - a.amountPlot);
}

export function buildHourlySeries(rows) {
  const hours = Array.from({ length: 24 }, (_, h) => ({
    hour: `${String(h).padStart(2, "0")}:00`,
    count: 0,
  }));
  for (const tx of rows) {
    const d = new Date(tx.created_at);
    if (!Number.isNaN(d.getTime())) {
      hours[d.getHours()].count += 1;
    }
  }
  return hours;
}

export function buildRuleSeries(alerts) {
  const counts = new Map();
  for (const alert of alerts) {
    const key = alert.rule_code || "UNKNOWN";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([code, count]) => ({
      code,
      name: FEE_RULE_LABELS[code] || code,
      count,
    }))
    .sort((a, b) => b.count - a.count);
}

export function buildDuplicateSeries(duplicates) {
  const map = new Map();
  for (const dup of duplicates) {
    const day = toUtcDayKey(dup.created_at);
    if (!day) continue;
    const cur = map.get(day) || { replay: 0, conflict: 0 };
    if (dup.attempt_type === "REPLAY") cur.replay += 1;
    else cur.conflict += 1;
    map.set(day, cur);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, val]) => ({
      date: day,
      label: formatShortDay(day),
      replay: val.replay,
      conflict: val.conflict,
    }));
}

export function buildTopStudents(transactions, currency, limit = 6) {
  const map = new Map();
  for (const tx of transactions) {
    if (tx.status !== "COMMITTED") continue;
    if (currency && tx.currency !== currency) continue;
    const key = tx.user_id;
    const cur = map.get(key) || {
      userId: key,
      email: tx.student_email || key,
      scaled: 0n,
      count: 0,
    };
    cur.scaled += parseScaledMoney(tx.amount);
    cur.count += 1;
    map.set(key, cur);
  }
  return Array.from(map.values())
    .sort((a, b) => (b.scaled > a.scaled ? 1 : b.scaled < a.scaled ? -1 : 0))
    .slice(0, limit)
    .map((row) => ({
      userId: row.userId,
      email: row.email,
      count: row.count,
      amountLabel: formatScaledMoney(row.scaled),
    }));
}

export function getAvailableCurrencies(rows) {
  const set = new Set();
  for (const tx of rows) {
    if (tx.currency) set.add(tx.currency);
  }
  const list = Array.from(set).sort();
  if (list.includes("INR")) {
    return ["INR", ...list.filter((c) => c !== "INR")];
  }
  return list;
}

export function sumCommittedByCurrency(rows) {
  const map = new Map();
  for (const tx of rows) {
    if (tx.status !== "COMMITTED") continue;
    const cur = map.get(tx.currency) || { scaled: 0n, count: 0 };
    cur.scaled += parseScaledMoney(tx.amount);
    cur.count += 1;
    map.set(tx.currency, cur);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, val]) => ({
      currency,
      count: val.count,
      committed_amount: formatScaledMoney(val.scaled),
    }));
}
