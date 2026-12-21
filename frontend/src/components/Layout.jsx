import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { BrandLogo } from "./BrandLogo";
import {
  AlertIcon,
  BellIcon,
  DashboardIcon,
  DuplicateIcon,
  HistoryIcon,
  LedgerIcon,
  MenuIcon,
  PayIcon,
  UserIcon,
  UsersIcon,
} from "./Icons";

const STUDENT_NAV = [
  { to: "/student", label: "Dashboard", end: true, icon: DashboardIcon },
  { to: "/pay", label: "Pay Fee", icon: PayIcon },
  { to: "/payments", label: "My Payments", icon: HistoryIcon },
  { to: "/notifications", label: "Notifications", icon: BellIcon },
  { to: "/profile", label: "Profile", icon: UserIcon },
];

const ADMIN_NAV = [
  { to: "/admin", label: "Overview", end: true, icon: DashboardIcon },
  { to: "/admin/payments", label: "All Payments", icon: HistoryIcon },
  { to: "/admin/ledger", label: "Ledger", icon: LedgerIcon },
  { to: "/admin/duplicates", label: "Duplicate Detection", icon: DuplicateIcon },
  { to: "/admin/anomalies", label: "Anomaly Alerts", icon: AlertIcon },
  { to: "/admin/users", label: "Users", icon: UsersIcon },
  { to: "/admin/profile", label: "Profile", icon: UserIcon },
];

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAdmin = user?.role === "ADMIN";
  const visibleItems = isAdmin ? ADMIN_NAV : STUDENT_NAV;
  const roleLabel = isAdmin ? "Admin" : "Student";

  const handleLogout = () => {
    logout();
    navigate("/", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {menuOpen ? (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0 ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="border-b border-slate-200 px-5 py-4">
          <BrandLogo size={32} />
          <div className="mt-2 inline-flex items-center rounded-md bg-teal-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-800 ring-1 ring-inset ring-teal-200">
            Simulation only, no real money
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary">
          {visibleItems.map(({ to, label, end, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-[#0F294A] text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          EduPay Ledger — educational fee portal simulator. No real money, cards, or bank details.
        </div>
      </aside>

      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-label="Toggle navigation"
            >
              <MenuIcon className="h-5 w-5" />
            </button>
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
              Simulation only, no real money
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-600 sm:inline">{user?.email}</span>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                isAdmin
                  ? "bg-blue-50 text-blue-900 ring-blue-200"
                  : "bg-teal-50 text-teal-800 ring-teal-200"
              }`}
            >
              {roleLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
