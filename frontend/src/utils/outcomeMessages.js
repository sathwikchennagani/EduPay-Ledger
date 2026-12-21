/**
 * Plain-language outcome messages and fix guidance for every fee payment result.
 * Used identically by both the sliding toast notification and the Pay Fee result panel.
 */

const FIX_GUIDANCE = {
  ERR_001: "Fill in all required fields before submitting your fee payment.",
  ERR_002: "Enter a plain decimal amount (for example 15000.00) and check that every field is valid.",
  ERR_003: "Use a payment reference in the format TXN-YYYYMMDD-XXXXXXXX (uppercase letters and digits).",
  ERR_004: "You can only submit fee payments for your own Student account. Sign in again if needed.",
  ERR_005: "Click 'New Payment' to generate a fresh idempotency key before changing the amount or fee details.",
  ERR_006: "Click 'New Payment' to create a fresh payment reference and try again.",
  ERR_007: "Enter an amount greater than 0.00 and submit again.",
  ERR_008: "Use at most 2 decimal places (for example 1250.50).",
  ERR_009: "Choose a supported currency: INR, USD, EUR, or GBP.",
  ERR_010: "Lower the payment amount below the configured limit for your selected currency.",
  ERR_011: "This was a simulated processing failure. Start a new payment using Normal success mode.",
};

export const REPLAY_MESSAGE = "This payment was already processed. No second payment was recorded.";

export function describePaymentOutcome(result) {
  const tx = result?.data || result?.error?.details?.transaction || null;
  const code = result?.error?.code || tx?.rejection_code || null;
  const amount = tx?.amount ? `${tx.amount} ${tx.currency}` : null;
  const reference = tx?.client_txn_id || null;

  // 1. Network error or 5xx server failure -> result is unknown; retry safely with same key!
  if (!result || result.httpStatus === 0 || result.httpStatus >= 500) {
    return {
      variant: "error",
      title: "Payment result is unknown",
      message:
        "A network or server error interrupted this request. The payment may or may not have completed.",
      fix: "Click 'Retry with the same idempotency key' below so EduPay Ledger can safely return the exact result without double-paying.",
      code: code || (result?.httpStatus ? `HTTP_${result.httpStatus}` : "NETWORK_ERROR"),
      canRetrySameKey: true,
      isReplay: false,
      isSuccess: false,
      isPending: false,
      transaction: tx,
    };
  }

  // 2. Duplicate retry detected directly from Idempotent-Replayed header
  if (result.replayed) {
    const statusNote =
      result.httpStatus === 202
        ? " It is still pending administrator review."
        : result.httpStatus === 422
          ? ` Original rejection (${code || "REJECTED"}) was returned unchanged.`
          : amount && reference
            ? ` Original payment: ${amount} (Reference: ${reference}).`
            : "";
    return {
      variant: result.httpStatus === 422 ? "warning" : "info",
      title: "Duplicate retry blocked",
      message: `${REPLAY_MESSAGE}${statusNote}`,
      fix:
        result.httpStatus === 422 && code
          ? FIX_GUIDANCE[code] || "Start a new payment after correcting the rejected field."
          : "No further action is needed unless you want to pay a different fee.",
      code: result.httpStatus === 422 ? code : "REPLAY",
      canRetrySameKey: false,
      isReplay: true,
      isSuccess: result.httpStatus === 201,
      isPending: result.httpStatus === 202,
      transaction: tx,
    };
  }

  // 3. Conflict: same idempotency key with changed details (ERR_005)
  if (code === "ERR_005") {
    return {
      variant: "warning",
      title: "Key already used with different details",
      message:
        "Warning: This idempotency key was already used for an earlier payment with different details. Your original payment was NOT changed.",
      fix: FIX_GUIDANCE.ERR_005,
      code: "ERR_005",
      canRetrySameKey: false,
      isReplay: false,
      isSuccess: false,
      isPending: false,
      transaction: tx,
    };
  }

  // 4. Conflict: reused payment reference under a different key (ERR_006)
  if (code === "ERR_006") {
    return {
      variant: "warning",
      title: "Payment reference already used",
      message:
        "Warning: This payment reference has already been used under another idempotency key. No new payment was created.",
      fix: FIX_GUIDANCE.ERR_006,
      code: "ERR_006",
      canRetrySameKey: false,
      isReplay: false,
      isSuccess: false,
      isPending: false,
      transaction: tx,
    };
  }

  // 5. Pending HOLD (HTTP 202)
  if (result.httpStatus === 202) {
    return {
      variant: "pending",
      title: "Fee payment is still processing",
      message: `Your payment${amount ? ` of ${amount}` : ""}${reference ? ` (Reference: ${reference})` : ""} has been received and is still processing pending administrator review.`,
      fix: "You can check its status anytime in My Payments or Notifications.",
      code: "PENDING",
      canRetrySameKey: false,
      isReplay: false,
      isSuccess: false,
      isPending: true,
      transaction: tx,
    };
  }

  // 6. Business rejection (HTTP 422)
  if (result.httpStatus === 422) {
    return {
      variant: "error",
      title: `Fee payment rejected (${code || "REJECTED"})`,
      message:
        result.error?.message ||
        tx?.rejection_reason ||
        "Your fee payment did not pass validation checks.",
      fix: (code && FIX_GUIDANCE[code]) || "Correct the fee payment details and start a new payment.",
      code: code || "REJECTED",
      canRetrySameKey: false,
      isReplay: false,
      isSuccess: false,
      isPending: false,
      transaction: tx,
    };
  }

  // 7. Structural errors (400 / 403)
  if (!result.success) {
    return {
      variant: "error",
      title: `Could not submit payment (${code || `HTTP ${result.httpStatus}`})`,
      message: result.error?.message || "Please review the payment form and try again.",
      fix: (code && FIX_GUIDANCE[code]) || "Fix the highlighted input and submit again.",
      code: code || `HTTP_${result.httpStatus}`,
      canRetrySameKey: false,
      isReplay: false,
      isSuccess: false,
      isPending: false,
      transaction: tx,
    };
  }

  // 8. Fresh success (HTTP 201)
  return {
    variant: "success",
    title: "Fee payment successful",
    message: `Paid ${amount || "fee"}${reference ? ` — Payment Reference: ${reference}` : ""}.`,
    fix: "A tamper-evident record has been added to your payment timeline.",
    code: "COMMITTED",
    canRetrySameKey: false,
    isReplay: false,
    isSuccess: true,
    isPending: false,
    transaction: tx,
  };
}
