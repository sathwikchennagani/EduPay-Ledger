import { Link } from "react-router-dom";
import { BrandLogo } from "../components/BrandLogo";
import { CheckCircleIcon, LedgerIcon, LockIcon, ShieldIcon } from "../components/Icons";

const FEATURES = [
  {
    icon: ShieldIcon,
    title: "Duplicate-Safe Fee Payments",
    body: "Every payment intent carries a unique idempotency key enforced by PostgreSQL constraints. Double-clicks and network retries return the original result without creating a second payment.",
  },
  {
    icon: LedgerIcon,
    title: "Tamper-Evident Ledger Chains",
    body: "Each fee payment builds a per-payment SHA-256 hash chain stored in an append-only ledger protected by database triggers and least-privilege roles.",
  },
  {
    icon: CheckCircleIcon,
    title: "Clear Outcome Guidance",
    body: "Students see immediate plain-language confirmations, rejection codes with how to fix them, replay notices, and safe retry actions on interrupted requests.",
  },
  {
    icon: LockIcon,
    title: "Separate Student & Admin Access",
    body: "Role checks are enforced directly in FastAPI. Students see only their own fee payments and notifications; ledger-wide views and anomaly alerts are Admin only.",
  },
];

const STEPS = [
  {
    step: "1",
    title: "Select Fee Type & Semester",
    body: "Choose Tuition, Exam, Hostel, Library, or Transport along with your semester and amount in INR (or other supported currencies).",
  },
  {
    step: "2",
    title: "Review & Confirm Safely",
    body: "Check your fee summary, payment reference, and idempotency key before submitting. Retries reuse the same key automatically.",
  },
  {
    step: "3",
    title: "Track Receipt & Timeline",
    body: "View your confirmed receipt, notification log, and step-by-step state timeline inside My Payments anytime.",
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size={34} />
            <span className="hidden rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 sm:inline-flex">
              Simulation only, no real money
            </span>
          </div>
          <nav className="flex items-center gap-2.5" aria-label="Authentication">
            <Link
              to="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Register
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="page-fade border-b border-slate-200 bg-gradient-to-b from-[#0F294A] via-[#13345F] to-[#0F294A] text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-12 md:items-center md:py-24">
          <div className="md:col-span-7">
            <span className="inline-flex items-center rounded-full bg-teal-400/15 px-3 py-1 text-xs font-semibold text-teal-200 ring-1 ring-inset ring-teal-300/30">
              Simulation only, no real money
            </span>
            <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
              Reliable College Fee Payments with State-Integrity Protection
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-200">
              EduPay Ledger is an educational fee payment portal demonstrating PostgreSQL-guaranteed
              idempotency, exact decimal money handling, append-only SHA-256 ledger history, and
              role-isolated Student and Admin dashboards.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/register"
                className="rounded-lg bg-teal-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-teal-400"
              >
                Create Student Account
              </Link>
              <Link
                to="/login"
                className="rounded-lg border border-white/30 bg-white/10 px-6 py-3 text-sm font-semibold text-white hover:bg-white/20"
              >
                Sign In to Portal
              </Link>
            </div>
          </div>

          <div className="md:col-span-5">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-6 backdrop-blur">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-200">
                Built-In Guarantees
              </p>
              <ul className="mt-4 space-y-3 text-sm text-slate-100">
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
                  <span>One payment per idempotency key, even across concurrent retries.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
                  <span>Changed payload on a reused key is rejected with <code className="text-teal-200">ERR_005</code>.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
                  <span>Exact <code className="text-teal-200">Decimal</code> / <code className="text-teal-200">NUMERIC(20,6)</code> money — never floating point.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
                  <span>Tamper-evident hash chain verifiable on demand by Admins.</span>
                </li>
              </ul>
              <p className="mt-5 border-t border-white/15 pt-4 text-xs text-slate-300">
                Educational simulator only. Do not enter real bank, card, or UPI information.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Designed for correctness before appearance
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Every guarantee is enforced in PostgreSQL constraints, row locks, triggers, and FastAPI
            role checks — never hidden behind UI button states alone.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <article
              key={title}
              className="card-lift rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-slate-900">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">How It Works</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-slate-200 bg-slate-50 p-6"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0F294A] font-mono-tabular text-sm font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-4 text-sm font-bold text-slate-900">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-100">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-slate-600 sm:flex-row sm:items-center sm:px-6">
          <BrandLogo size={26} />
          <p className="max-w-lg sm:text-right">
            <strong className="text-slate-800">Simulation only, no real money.</strong> EduPay Ledger
            is an educational transaction validation and state-integrity project. Never submit real
            card numbers, bank accounts, or UPI credentials.
          </p>
        </div>
      </footer>
    </div>
  );
}
