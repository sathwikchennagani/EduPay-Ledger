import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ShieldCheck, LockKeyhole, GitCommitHorizontal, FlaskConical } from "lucide-react";
import { BrandLogo } from "./BrandLogo";

const HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: "Duplicate-safe fee payments",
    description: "Every submission is tied to a unique idempotency key inside PostgreSQL.",
  },
  {
    icon: GitCommitHorizontal,
    title: "Tamper-evident ledger history",
    description: "Each state change is chained with SHA-256 and recorded atomically.",
  },
  {
    icon: LockKeyhole,
    title: "Strict role separation",
    description: "Students see only their own fees; administrators audit the full portal.",
  },
];

/**
 * Shared two-panel fintech shell for Login and Register pages.
 */
export function AuthShell({ heading, subheading, badgeText = null, children, footer }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-2">
      {/* Left brand panel */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-10 text-white lg:flex xl:p-14">
        {/* Floating ambient glowing orbs */}
        <div
          aria-hidden="true"
          className="orb-float pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-teal-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="orb-float-slow pointer-events-none absolute -bottom-28 -left-20 h-96 w-96 rounded-full bg-navy-700/45 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <Link to="/" className="inline-flex rounded-lg focus-visible:outline-teal-400">
            <BrandLogo size={38} inverted subtitle="Fee Payment Portal" />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-200">
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            Simulation only
          </span>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 max-w-md space-y-8"
        >
          <div>
            <h2 className="text-3xl font-bold leading-tight tracking-tight text-white">
              Reliable college fee payments with built-in integrity checks.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Educational simulator demonstrating database-guaranteed idempotency, state transitions, and append-only audit trails. No real money or card data is ever handled.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-teal-400/25 bg-teal-500/15 text-teal-300">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </motion.div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>EduPay Ledger</span>
          <span>Simulation only. No real money</span>
        </div>
      </aside>

      {/* Right form panel */}
      <main className="flex flex-col justify-center px-5 py-10 sm:px-8 lg:px-14">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-md"
        >
          {/* Mobile logo header */}
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/">
              <BrandLogo size={34} />
            </Link>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-amber-800 ring-1 ring-inset ring-amber-200">
              Simulation only
            </span>
          </div>

          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-7 shadow-[var(--shadow-card)] transition-shadow duration-300 hover:shadow-[var(--shadow-card-hover)] sm:p-8">
            <div className="mb-6">
              {badgeText ? (
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800 ring-1 ring-inset ring-amber-200">
                  <FlaskConical className="h-3 w-3" aria-hidden="true" />
                  {badgeText}
                </span>
              ) : null}
              <h1 className="text-2xl font-bold tracking-tight text-ink">{heading}</h1>
              <p className="mt-1.5 text-sm text-ink-muted">{subheading}</p>
            </div>

            {children}

            {footer ? (
              <div className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-ink-muted">
                {footer}
              </div>
            ) : null}
          </div>

          <p className="mt-5 text-center text-xs text-ink-subtle lg:hidden">
            Simulation only. No real money, cards, or bank details.
          </p>
        </motion.div>
      </main>
    </div>
  );
}
