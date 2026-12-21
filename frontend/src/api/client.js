import axios from "axios";

/**
 * Security trade-off note:
 * The JWT access token is stored in `sessionStorage` so it clears when the tab closes
 * and avoids cross-site cookie CSRF risk. However, `sessionStorage` remains readable by
 * JavaScript if an XSS bug occurs; React escaping, no dangerouslySetInnerHTML, and strict
 * CSP headers mitigate this risk. Production hardening may move to HttpOnly Secure cookies.
 */
export const TOKEN_STORAGE_KEY = "idempotent_ledger_token";

export function getStoredToken() {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token) {
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

const baseURL = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export const apiClient = axios.create({
  baseURL,
  timeout: 20000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Extract a uniform result object from either a success response or an Axios error.
 * Preserves HTTP status, standard envelope fields, and the `Idempotent-Replayed` header.
 */
export function normalizeApiResult(response) {
  const headers = response.headers || {};
  const replayed = String(headers["idempotent-replayed"] || "").toLowerCase() === "true";
  const body = response.data || {};
  return {
    httpStatus: response.status,
    success: Boolean(body.success),
    data: body.data ?? null,
    error: body.error ?? null,
    requestId: body.request_id || headers["x-request-id"] || "",
    replayed,
  };
}

export function normalizeApiError(err) {
  if (err && err.response) {
    return normalizeApiResult(err.response);
  }
  return {
    httpStatus: 0,
    success: false,
    data: null,
    error: {
      code: "NETWORK_ERROR",
      message: err?.message || "Network error or request timed out. Safe to retry with the same Idempotency-Key.",
      details: null,
    },
    requestId: "",
    replayed: false,
  };
}
