import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  CopyCheck,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  ScrollText,
  ShieldAlert,
  UserCircle,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { BrandLogo } from "./BrandLogo";
import { Badge, Button } from "./ui";

const STUDENT_NAV = [
  { to: "/student", label: "Dashboard", end: true, icon: LayoutDashboard },
  { to: "/pay", label: "Pay Fee", icon: CreditCard },
  { to: "/payments", label: "My Payments", icon: ReceiptText },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profile", label: "Profile", icon: UserCircle },
];

const ADMIN_NAV = [
  { to: "/admin", label: "Overview", end: true, icon: LayoutDashboard },
  { to: "/admin/payments", label: "All Payments", icon: ReceiptText },
  { to: "/admin/ledger", label: "Ledger", icon: ScrollText },
  { to: "/admin/duplicates", label: "Duplicate Detection", icon: CopyCheck },
  { to: "/admin/anomalies", label: "Anomaly Alerts", icon: ShieldAlert },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/profile", label: "Profile", icon: UserCircle },
];

function getDisplayInitials(email) {
  const local = String(email || "").split("@")[0] || "U";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

function SidebarContent({
  visibleItems,
  isAdmin,
  collapsed = false,
  staggerItems = false,
  onNavigate,
  onToggleCollapse = null,
}) {
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-navy-950 text-slate-200">
      {/* Subtle ambient glow orb inside sidebar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-16 bottom-12 h-48 w-48 rounded-full bg-teal-500/10 blur-3xl"
      />

      <div
        className={`relative z-10 flex h-16 shrink-0 items-center border-b border-white/10 ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <BrandLogo
          size={32}
          inverted
          showWordmark={!collapsed}
          subtitle={collapsed ? null : isAdmin ? "Admin Console" : "Student Portal"}
        />
        {onToggleCollapse && !collapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-teal-300"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <nav className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5" aria-label="Primary">
        <AnimatePresence initial={false}>
          {!collapsed ? (
            <motion.p
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.16 }}
              className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400"
            >
              {isAdmin ? "Administration" : "Fee Services"}
            </motion.p>
          ) : null}
        </AnimatePresence>

        <ul className="space-y-1">
          {visibleItems.map(({ to, label, end, icon: Icon }, idx) => (
            <motion.li
              key={to}
              initial={staggerItems ? { opacity: 0, x: -16 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={
                staggerItems
                  ? { duration: 0.22, delay: 0.04 + idx * 0.035, ease: [0.22, 1, 0.36, 1] }
                  : { duration: 0.16 }
              }
            >
              <NavLink
                to={to}
                end={end}
                title={collapsed ? label : undefined}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `group relative flex items-center rounded-[var(--radius-control)] py-2.5 text-sm font-medium transition-all duration-200 ${
                    collapsed ? "justify-center px-2" : "gap-3 px-3"
                  } ${
                    isActive
                      ? "text-white"
                      : "text-slate-300 hover:bg-white/6 hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <motion.span
                        layoutId={staggerItems ? "mobile-sidebar-active" : "sidebar-active-pill"}
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[var(--radius-control)] bg-gradient-to-r from-teal-500/20 via-white/10 to-white/5 ring-1 ring-inset ring-teal-400/30 shadow-[0_0_18px_rgba(45,212,191,0.18)]"
                      />
                    ) : null}
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="glow-pulse-teal absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-teal-400"
                      />
                    ) : null}
                    <Icon
                      className={`relative z-10 h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                        isActive ? "text-teal-300 drop-shadow-[0_0_6px_rgba(45,212,191,0.5)]" : "text-slate-400 group-hover:text-teal-300"
                      }`}
                      aria-hidden="true"
                    />
                    <AnimatePresence initial={false}>
                      {!collapsed ? (
                        <motion.span
                          initial={{ opacity: 0, width: 0 }}
                          animate={{ opacity: 1, width: "auto" }}
                          exit={{ opacity: 0, width: 0 }}
                          transition={{ duration: 0.16 }}
                          className="relative z-10 overflow-hidden whitespace-nowrap"
                        >
                          {label}
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                  </>
                )}
              </NavLink>
            </motion.li>
          ))}
        </ul>
      </nav>

      <div className="relative z-10 border-t border-white/10 p-3">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            {onToggleCollapse ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-teal-300"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            ) : null}
            <span
              title="Simulation only. No real money"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-300/25 bg-amber-400/10 text-amber-200"
            >
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-300/25 bg-amber-400/10 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-200">
              <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Simulation only</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              No real money, cards, UPI, or bank details.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const isAdmin = user?.role === "ADMIN";
  const visibleItems = isAdmin ? ADMIN_NAV : STUDENT_NAV;
  const roleLabel = isAdmin ? "Admin" : "Student";
  const initials = getDisplayInitials(user?.email);

  const pageTitle = useMemo(() => {
    const match = visibleItems.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    );
    if (match) return match.label;
    if (location.pathname.includes("/payments/")) return "Payment Details";
    return isAdmin ? "Admin Console" : "Student Portal";
  }, [visibleItems, location.pathname, isAdmin]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    navigate("/", { replace: true });
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Desktop animated collapsible sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 76 : 256 }}
        transition={{ type: "spring", stiffness: 340, damping: 32 }}
        className="fixed inset-y-0 left-0 z-30 hidden shadow-lg lg:block"
      >
        <SidebarContent
          visibleItems={visibleItems}
          isAdmin={isAdmin}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        />
      </motion.aside>

      {/* Mobile collapsible 3D slide-in navigation drawer */}
      <AnimatePresence>
        {menuOpen ? (
          <div
            className="perspective-1000 fixed inset-0 z-40 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMenuOpen(false)}
              className="fixed inset-0 bg-navy-950/60 backdrop-blur-[3px]"
            />
            <motion.aside
              initial={{ x: "-100%", rotateY: -12, opacity: 0.9 }}
              animate={{ x: 0, rotateY: 0, opacity: 1 }}
              exit={{ x: "-100%", rotateY: -10, opacity: 0.85 }}
              transition={{ type: "spring", stiffness: 340, damping: 32 }}
              style={{ transformOrigin: "left center" }}
              className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-[0_0_40px_rgba(13,148,136,0.22)]"
            >
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close navigation"
                className="absolute right-3 top-3.5 z-20 rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
              <SidebarContent
                visibleItems={visibleItems}
                isAdmin={isAdmin}
                staggerItems
                onNavigate={() => setMenuOpen(false)}
              />
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Main content area — syncs left padding with sidebar collapse */}
      <div
        className={`flex min-h-screen flex-col transition-[padding-left] duration-300 ease-out ${
          sidebarCollapsed ? "lg:pl-[76px]" : "lg:pl-64"
        }`}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border-subtle bg-surface/95 px-4 shadow-[var(--shadow-topbar)] backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface text-ink-muted transition-all hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 lg:hidden"
              aria-label="Toggle navigation"
              aria-expanded={menuOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate text-sm font-semibold text-ink sm:text-base">
                {pageTitle}
              </span>
              <span className="hidden items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 md:inline-flex">
                <FlaskConical className="h-3 w-3" aria-hidden="true" />
                Simulation only. No real money
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <div className="hidden items-center gap-2.5 sm:flex">
              <span
                aria-hidden="true"
                className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold shadow-sm transition-shadow hover:shadow-[var(--shadow-glow-teal)] ${
                  isAdmin ? "bg-navy-900 text-white" : "bg-teal-600 text-white"
                }`}
              >
                {initials}
              </span>
              <div className="text-right leading-tight">
                <p className="max-w-[180px] truncate text-xs font-semibold text-ink">
                  {user?.email}
                </p>
                <div className="mt-0.5 flex justify-end">
                  <Badge tone={isAdmin ? "navy" : "teal"} className="px-2 py-0 text-[10px]">
                    {roleLabel}
                  </Badge>
                </div>
              </div>
            </div>

            <Badge tone={isAdmin ? "navy" : "teal"} className="sm:hidden">
              {roleLabel}
            </Badge>

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              onClick={handleLogout}
            >
              <span className="hidden sm:inline">Sign out</span>
              <span className="sm:hidden">Exit</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.995 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
