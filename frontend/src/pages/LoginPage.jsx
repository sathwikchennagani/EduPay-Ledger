import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { AuthShell } from "../components/AuthShell";
import { roleHomePath } from "../components/ProtectedRoute";
import { Button, Input } from "../components/ui";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [errorTick, setErrorTick] = useState(0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await login(email.trim(), password);
    setSubmitting(false);
    if (res.ok) {
      navigate(roleHomePath(res.user?.role), { replace: true });
    } else {
      setError(res.result?.error || { code: "AUTH_ERROR", message: "Sign in failed." });
      setErrorTick((n) => n + 1);
    }
  };

  return (
    <AuthShell
      heading="Sign in to your portal"
      subheading="Access your Student fee portal or Administrator ledger console."
      badgeText="Simulation only. No real money"
      footer={
        <>
          New student?{" "}
          <Link to="/register" className="font-semibold text-teal-700 hover:text-teal-600 hover:underline">
            Register an account
          </Link>
        </>
      }
    >
      {error ? (
        <div
          key={errorTick}
          role="alert"
          className="shake-error mb-5 flex items-start gap-2.5 rounded-[var(--radius-control)] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <span>
            <span className="font-semibold">{error.code}:</span> {error.message}
          </span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          id="login-email"
          label="Email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="student@example.edu"
          leftIcon={<Mail className="h-4 w-4" />}
        />

        <Input
          id="login-password"
          label="Password"
          type={showPassword ? "text" : "password"}
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          leftIcon={<Lock className="h-4 w-4" />}
          rightSlot={
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="rounded p-1 text-slate-400 transition-colors hover:text-slate-700"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          }
        />

        <div className="pt-1">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            rightIcon={<ArrowRight className="h-4 w-4" />}
            className="w-full"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
