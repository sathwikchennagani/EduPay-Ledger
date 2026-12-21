/**
 * Helpers for generating safe idempotency keys, client transaction IDs, and formatting.
 * Note: money values are kept strictly as strings from the API — never parsed into JS floats for display.
 */

export function generateIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sim-${crypto.randomUUID()}`;
  }
  const rnd = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `sim-${Date.now()}-${rnd}`;
}

export function generateClientTxnId() {
  const now = new Date();
  const y = String(now.getUTCFullYear());
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 8; i++) suffix += chars[bytes[i] % chars.length];
  } else {
    for (let i = 0; i < 8; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `TXN-${y}${m}${d}-${suffix}`;
}

export function formatTimestamp(iso) {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function shortHash(hash) {
  if (!hash) return "null";
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}…${hash.slice(-8)}`;
}
