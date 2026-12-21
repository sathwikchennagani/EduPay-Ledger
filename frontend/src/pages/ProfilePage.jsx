import { useState } from "react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { StatusBadge } from "../components/StatusBadge";
import { formatTimestamp } from "../utils/format";

export function ProfilePage() {
  const { user, refreshMe } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    if (newPassword.length < 8) {
      setError({ code: "ERR_002", message: "New password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setError({ code: "ERR_002", message: "New passwords do not match." });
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
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">User Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Account metadata and password management. Role and activation status are server-controlled.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Account Details</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Email</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{user?.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">User ID (JWT sub)</dt>
              <dd className="mt-0.5 break-all font-mono-tabular text-xs text-slate-700">{user?.id}</dd>
            </div>
            <div className="flex gap-6">
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Role</dt>
                <dd className="mt-1">
                  <StatusBadge value={user?.role} />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Status</dt>
                <dd className="mt-1">
                  <StatusBadge value={user?.is_active ? "ACTIVE" : "INACTIVE"} />
                </dd>
              </div>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Member Since</dt>
              <dd className="mt-0.5 text-slate-700">{formatTimestamp(user?.created_at)}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Change Password</h2>
          {message ? (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {message}
            </div>
          ) : null}
          {error ? (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <span className="font-semibold">{error.code}:</span> {error.message}
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="prof-cur" className="block text-sm font-medium text-slate-700">
                Current Password
              </label>
              <input
                id="prof-cur"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-new" className="block text-sm font-medium text-slate-700">
                New Password (min 8 chars)
              </label>
              <input
                id="prof-new"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-conf" className="block text-sm font-medium text-slate-700">
                Confirm New Password
              </label>
              <input
                id="prof-conf"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving ? "Updating…" : "Update Password"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
