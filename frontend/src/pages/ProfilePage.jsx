import { useState } from "react";
import { AlertCircle, CheckCircle2, Lock, UserCircle } from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "../components/ui";
import { formatTimestamp } from "../utils/format";

export function ProfilePage() {
  const { user, refreshMe } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [errorTick, setErrorTick] = useState(0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    if (newPassword.length < 8) {
      setError({ code: "ERR_002", message: "New password must be at least 8 characters." });
      setErrorTick((n) => n + 1);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError({ code: "ERR_002", message: "New passwords do not match." });
      setErrorTick((n) => n + 1);
      return;
    }
    setSaving(true);
    try {
      await apiClient.patch("/users/me", {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("Password updated successfully.");
      await refreshMe();
    } catch (err) {
      setError(normalizeApiError(err).error);
      setErrorTick((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">User Profile</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Account metadata and password management. Role and activation status are server-controlled.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-900 ring-1 ring-inset ring-navy-100"
              >
                <UserCircle className="h-4 w-4" />
              </span>
              <div>
                <CardTitle>Account Details</CardTitle>
                <CardDescription>Verified identity and access level</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Email
                </dt>
                <dd className="mt-1 font-semibold text-ink">{user?.email}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  User ID (JWT sub)
                </dt>
                <dd className="mt-1 break-all rounded-lg bg-surface-muted px-3 py-2 font-mono-tabular text-xs text-ink-muted ring-1 ring-inset ring-slate-200">
                  {user?.id}
                </dd>
              </div>
              <div className="flex gap-8">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                    Role
                  </dt>
                  <dd className="mt-1.5">
                    <StatusBadge value={user?.role} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                    Status
                  </dt>
                  <dd className="mt-1.5">
                    <StatusBadge value={user?.is_active ? "ACTIVE" : "INACTIVE"} dot />
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Member Since
                </dt>
                <dd className="mt-1 text-ink-muted">{formatTimestamp(user?.created_at)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-100"
              >
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <CardTitle>Change Password</CardTitle>
                <CardDescription>Minimum 8 characters required</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {message ? (
              <div
                role="status"
                className="mb-4 flex items-center gap-2 rounded-[var(--radius-control)] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                {message}
              </div>
            ) : null}
            {error ? (
              <div
                key={errorTick}
                role="alert"
                className="shake-error mb-4 flex items-start gap-2 rounded-[var(--radius-control)] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span>
                  <span className="font-semibold">{error.code}:</span> {error.message}
                </span>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                id="prof-cur"
                label="Current Password"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                leftIcon={<Lock className="h-4 w-4" />}
              />
              <Input
                id="prof-new"
                label="New Password (min 8 chars)"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                leftIcon={<Lock className="h-4 w-4" />}
              />
              <Input
                id="prof-conf"
                label="Confirm New Password"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                leftIcon={<Lock className="h-4 w-4" />}
              />
              <Button type="submit" variant="primary" loading={saving}>
                {saving ? "Updating…" : "Update Password"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
