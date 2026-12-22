import { forwardRef } from "react";

export const Card = forwardRef(function Card(
  { interactive = false, padded = false, className = "", children, ...rest },
  ref
) {
  return (
    <div
      ref={ref}
      className={`rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)] ${
        interactive ? "card-lift hover:border-teal-300" : ""
      } ${padded ? "p-5 sm:p-6" : ""} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
});

export function CardHeader({ className = "", children }) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6 sm:pt-6 ${className}`}>
      {children}
    </div>
  );
}

export function CardTitle({ className = "", children }) {
  return (
    <h2 className={`text-base font-semibold tracking-tight text-ink ${className}`}>
      {children}
    </h2>
  );
}

export function CardDescription({ className = "", children }) {
  return <p className={`mt-0.5 text-xs text-ink-subtle ${className}`}>{children}</p>;
}

export function CardContent({ className = "", children }) {
  return <div className={`px-5 py-4 sm:px-6 sm:py-5 ${className}`}>{children}</div>;
}

export function CardFooter({ className = "", children }) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 sm:px-6 ${className}`}
    >
      {children}
    </div>
  );
}
