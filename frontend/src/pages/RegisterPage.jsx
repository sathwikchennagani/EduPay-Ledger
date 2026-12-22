import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { AuthShell } from "../components/AuthShell";
import { roleHomePath } from "../components/ProtectedRoute";
import { Button, Input } from "../components/ui";

export function RegisterPage() {
  const { register, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [errorTick, setErrorTick] = useState(0);

  const showError = (errObj) => {
    setError(errObj);
    setErrorTick((n) => n + 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      showError({ code: "ERR_002", message: "Password must be at least 8 characters." });
      return;
    }
    if (password !== confirm) {
      showError({ code: "ERR_002", message: "Passwords do not match." });
      return;
    }
    setSubmitting(true);
    const regRes = await register(email.trim(), password);
    if (!regRes.ok) {
      setSubmitting(false);
      showError(regRes.result?.error || { code: "REGISTER_ERROR", message: "Registration failed." });
      return;
    }
    const loginRes = await login(email.trim(), password);
    setSubmitting(false);
    if (loginRes.ok) {
      navigate(roleHomePath(loginRes.user?.role), { replace: true });
    } else {
      navigate("/login", { replace: true });
    }
  };

  const passwordMismatch = confirm.length > 0 && password !== confirm;

  return (
    <AuthShell
      heading="Create Student Account"
      subheading="Public registration always creates a Student account."
      badgeText="Simulation only. No real money"
      footer={
        <>
          Already registered?{" "}
          <Link to="/login" className="font-semibold text-teal-700 hover:text-teal-600 hover:underline">
            Sign in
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
          id="reg-email"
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
          id="reg-password"
          label="Password"
          type={showPassword ? "text" : "password"}
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Minimum 8 characters"
          hint="Use at least 8 characters."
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

        <Input
          id="reg-confirm"
          label="Confirm password"
          type={showPassword ? "text" : "password"}
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Re-enter your password"
          error={passwordMismatch ? "Passwords do not match." : null}
          leftIcon={<Lock className="h-4 w-4" />}
        />

        <div className="pt-1">
          <Button
            type="submit"
            variant="accent"
            size="lg"
            loading={submitting}
            rightIcon={<ArrowRight className="h-4 w-4" />}
            className="w-full"
          >
            {submitting ? "Creating account…" : "Create account"}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
