import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { LoadingState } from "./StateViews";

export function roleHomePath(role) {
  return role === "ADMIN" ? "/admin" : "/student";
}

export function ProtectedRoute({ adminOnly = false, studentOnly = false }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <LoadingState label="Checking session…" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (adminOnly && user.role !== "ADMIN") {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-semibold">Admin access required</p>
        <p className="mt-1">
          This area is restricted to Administrators. Students can only access their own fee payments,
          notifications, and profile.
        </p>
      </div>
    );
  }
  if (studentOnly && user.role !== "USER") {
    return <Navigate to="/admin" replace />;
  }
  return <Outlet />;
}
