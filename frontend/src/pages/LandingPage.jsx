import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  LockKeyhole,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { Button, Card } from "../components/ui";

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Duplicate-Safe Fee Payments",
    body: "Every payment intent carries a unique idempotency key enforced by PostgreSQL constraints. Double-clicks and network retries return the original result without creating a second payment.",
  },
  {
    icon: ScrollText,
    title: "Tamper-Evident Ledger Chains",
    body: "Each fee payment builds a per-payment SHA-256 hash chain stored in an append-only ledger protected by database triggers and least-privilege roles.",
  },
  {
    icon: CheckCircle2,
    title: "Clear Outcome Guidance",
    body: "Students see immediate plain-language confirmations, rejection codes with how to fix them, replay notices, and safe retry actions on interrupted requests.",
  },
  {
    icon: LockKeyhole,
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

function HeroGuaranteesCard() {
  const ref = useRef(null);
  const [spot, setSpot] = useState({ x: 50, y: 50, active: false });
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 220, damping: 24 });
  const sy = useSpring(my, { stiffness: 220, damping: 24 });
  const rotateX = useTransform(sy, [-0.5, 0.5], [7, -7]);
  const rotateY = useTransform(sx, [-0.5, 0.5], [-7, 7]);

  const onMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    mx.set(px - 0.5);
    my.set(py - 0.5);
    setSpot({ x: px * 100, y: py * 100, active: true });
  };

  const onLeave = () => {
    mx.set(0);
    my.set(0);
    setSpot((s) => ({ ...s, active: false }));
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      initial={{ opacity: 0, y: 18, scale: 0.94, rotateX: 8 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
      transition={{ duration: 0.38, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
      style={{ rotateX, rotateY, transformPerspective: 1000 }}
      className="relative overflow-hidden rounded-2xl border border-teal-300/25 bg-white/10 p-6 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.45),0_0_32px_rgba(45,212,191,0.14)] backdrop-blur will-change-transform"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: `radial-gradient(280px circle at ${spot.x}% ${spot.y}%, rgba(94, 234, 212, 0.22), transparent 65%)`,
        }}
      />
      <div className="relative z-10">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">
          Built-In Guarantees
        </p>
        <ul className="mt-4 space-y-3 text-sm text-slate-100">
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
            <span>One payment per idempotency key, even across concurrent retries.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
            <span>
              Changed payload on a reused key is rejected with{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-teal-200">ERR_005</code>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
            <span>
              Exact <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-teal-200">Decimal</code> /{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-teal-200">NUMERIC(20,6)</code> money — never floating point.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
            <span>Tamper-evident hash chain verifiable on demand by Admins.</span>
          </li>
        </ul>
        <p className="mt-5 border-t border-white/15 pt-4 text-xs text-slate-300">
          Educational simulator only. Do not enter real bank, card, or UPI information.
        </p>
      </div>
    </motion.div>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface/95 shadow-[var(--shadow-topbar)] backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size={34} />
            <span className="hidden items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 sm:inline-flex">
              <FlaskConical className="h-3 w-3" aria-hidden="true" />
              Simulation only. No real money
            </span>
          </div>
          <nav className="flex items-center gap-2.5" aria-label="Authentication">
            <Link to="/login">
              <Button variant="ghost" size="sm">
                Sign In
              </Button>
            </Link>
            <Link to="/register">
              <Button variant="accent" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                Register
              </Button>
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-navy-800 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white">
        <div
          aria-hidden="true"
          className="orb-float pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-teal-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="orb-float-slow pointer-events-none absolute -bottom-24 left-12 h-80 w-80 rounded-full bg-navy-700/40 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.05]"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        <div className="relative z-10 mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-12 md:items-center md:py-24">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="md:col-span-7"
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-300/30 bg-teal-400/15 px-3 py-1 text-xs font-semibold text-teal-200">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Simulation only. No real money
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
              <Link to="/register">
                <Button
                  variant="accent"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Create Student Account
                </Button>
              </Link>
              <Link to="/login">
                <Button
                  variant="secondary"
                  size="lg"
                  className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:border-white/40"
                >
                  Sign In to Portal
                </Button>
              </Link>
            </div>
          </motion.div>

          <div className="md:col-span-5">
            <HeroGuaranteesCard />
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Designed for correctness before appearance
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            Every guarantee is enforced in PostgreSQL constraints, row locks, triggers, and FastAPI
            role checks — never hidden behind UI button states alone.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, body }, idx) => (
            <motion.article
              key={title}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.24, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="card-lift rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)] hover:border-teal-300"
            >
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-100">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-ink">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{body}</p>
            </motion.article>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-t border-border-subtle bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight text-ink">How It Works</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <Card key={item.step} padded className="bg-surface-muted/70">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-navy-900 font-mono-tabular text-sm font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-4 text-sm font-bold text-ink">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{item.body}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border-subtle bg-canvas">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-ink-muted sm:flex-row sm:items-center sm:px-6">
          <BrandLogo size={26} />
          <p className="max-w-lg sm:text-right">
            <strong className="text-ink">Simulation only. No real money.</strong> EduPay Ledger
            is an educational transaction validation and state-integrity project. Never submit real
            card numbers, bank accounts, or UPI credentials.
          </p>
        </div>
      </footer>
    </div>
  );
}
