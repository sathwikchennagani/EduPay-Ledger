import { useId } from "react";

/**
 * Original geometric EduPay Ledger SVG logo mark.
 * Does not resemble or imitate any real bank, UPI provider, or institution.
 */
export function BrandLogo({
  size = 34,
  showWordmark = true,
  inverted = false,
  subtitle = null,
}) {
  const uid = useId().replace(/:/g, "");
  const bgId = `ep-bg-${uid}`;
  const accentId = `ep-acc-${uid}`;

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 drop-shadow-sm"
      >
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={inverted ? "#173863" : "#0F294A"} />
            <stop offset="100%" stopColor={inverted ? "#0F766E" : "#1E3A8A"} />
          </linearGradient>
          <linearGradient id={accentId} x1="12" y1="10" x2="29" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="100%" stopColor="#14B8A6" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill={`url(#${bgId})`} />
        <path
          d="M20 7.5L10.5 11.6V19.6C10.5 25.8 14.5 31.2 20 33C25.5 31.2 29.5 25.8 29.5 19.6V11.6L20 7.5Z"
          stroke={`url(#${accentId})`}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="14.5" y="14.7" width="11" height="2" rx="1" fill="#E2E8F0" fillOpacity="0.95" />
        <rect x="14.5" y="18.9" width="7" height="2" rx="1" fill="#CBD5E1" fillOpacity="0.85" />
        <path
          d="M15.2 24.4L18.4 27.6L25 20.8"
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
              inverted ? "text-white" : "text-navy-900"
            }`}
          >
            EduPay{" "}
            <span className={inverted ? "text-teal-400" : "text-teal-600"}>Ledger</span>
          </span>
          {subtitle ? (
            <span
              className={`block text-[11px] font-medium ${
                inverted ? "text-slate-300" : "text-ink-subtle"
              }`}
            >
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
