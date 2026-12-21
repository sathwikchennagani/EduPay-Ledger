import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { Layout } from "./components/Layout";
import { ProtectedRoute, roleHomePath } from "./components/ProtectedRoute";
import { AdminPanelPage } from "./pages/AdminPanelPage";
import { AnomaliesPage } from "./pages/AnomaliesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DuplicatesPage } from "./pages/DuplicatesPage";
import { LedgerPage } from "./pages/LedgerPage";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { SubmitTransactionPage } from "./pages/SubmitTransactionPage";
import { TransactionDetailPage } from "./pages/TransactionDetailPage";
import { TransactionsPage } from "./pages/TransactionsPage";

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={roleHomePath(user.role)} replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route path="/" element={<RoleHomeRedirect />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              {/* Student (USER) routes */}
              <Route element={<ProtectedRoute studentOnly />}>
                <Route path="/student" element={<DashboardPage />} />
                <Route path="/pay" element={<SubmitTransactionPage />} />
                <Route path="/payments" element={<TransactionsPage />} />
                <Route path="/payments/:id" element={<TransactionDetailPage />} />
                <Route path="/notifications" element={<ProfilePage />} />
                <Route path="/profile" element={<ProfilePage />} />
                {/* Legacy Student path aliases */}
                <Route path="/submit" element={<Navigate to="/pay" replace />} />
                <Route path="/transactions" element={<Navigate to="/payments" replace />} />
              </Route>

              {/* Admin-only routes */}
              <Route element={<ProtectedRoute adminOnly />}>
                <Route path="/admin" element={<DashboardPage />} />
                <Route path="/admin/payments" element={<TransactionsPage />} />
                <Route path="/admin/payments/:id" element={<TransactionDetailPage />} />
                <Route path="/admin/ledger" element={<LedgerPage />} />
                <Route path="/admin/duplicates" element={<DuplicatesPage />} />
                <Route path="/admin/anomalies" element={<AnomaliesPage />} />
                <Route path="/admin/users" element={<AdminPanelPage />} />
                <Route path="/admin/profile" element={<ProfilePage />} />
                {/* Legacy Admin path aliases */}
                <Route path="/ledger" element={<Navigate to="/admin/ledger" replace />} />
                <Route path="/duplicates" element={<Navigate to="/admin/duplicates" replace />} />
                <Route path="/anomalies" element={<Navigate to="/admin/anomalies" replace />} />
              </Route>

              {/* Shared detail route (backend scopes own-only for Student, all for Admin) */}
              <Route path="/transactions/:id" element={<TransactionDetailPage />} />
            </Route>
          </Route>

          <Route path="*" element={<RoleHomeRedirect />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
