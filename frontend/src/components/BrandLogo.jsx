/**
 * Original EduPay Ledger SVG logo mark (no real bank, UPI, or college branding).
 */
export function BrandLogo({ size = 32, showWordmark = true, inverted = false }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="40" height="40" rx="10" fill={inverted ? "#1E3A8A" : "#0F294A"} />
        <path
          d="M20 7L10 11.2V19.6C10 26.1 14.3 31.8 20 33.6C25.7 31.8 30 26.1 30 19.6V11.2L20 7Z"
          stroke="#5EEAD4"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M15 16.5H25M15 21H20"
          stroke="#E2E8F0"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M15.5 25.5L18.5 28.5L25 21.5"
          stroke="#2DD4BF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark ? (
        <span className="leading-tight">
          <span
            className={`block text-sm font-bold tracking-tight ${
              inverted ? "text-white" : "text-slate-900"
            }`}
          >
            EduPay <span className={inverted ? "text-teal-300" : "text-teal-700"}>Ledger</span>
          </span>
        </span>
      ) : null}
    </span>
  );
}
