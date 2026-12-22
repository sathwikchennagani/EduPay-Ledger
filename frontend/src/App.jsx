import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { CursorBackground } from "./components/CursorBackground";
import { Layout } from "./components/Layout";
import { ProtectedRoute, roleHomePath } from "./components/ProtectedRoute";
import { ToastProvider } from "./components/ToastContext";
import { AdminPanelPage } from "./pages/AdminPanelPage";
import { AnomaliesPage } from "./pages/AnomaliesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DuplicatesPage } from "./pages/DuplicatesPage";
import { LandingPage } from "./pages/LandingPage";
import { LedgerPage } from "./pages/LedgerPage";
import { LoginPage } from "./pages/LoginPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { StudentDashboardPage } from "./pages/StudentDashboardPage";
import { SubmitTransactionPage } from "./pages/SubmitTransactionPage";
import { TransactionDetailPage } from "./pages/TransactionDetailPage";
import { TransactionsPage } from "./pages/TransactionsPage";

function HomeRoute() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <LandingPage />;
  return <Navigate to={roleHomePath(user.role)} replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <CursorBackground />
          <div className="relative z-10">
            <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            <Route path="/" element={<HomeRoute />} />

            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                {/* Student (USER) routes */}
                <Route element={<ProtectedRoute studentOnly />}>
                  <Route path="/student" element={<StudentDashboardPage />} />
                  <Route path="/pay" element={<SubmitTransactionPage />} />
                  <Route path="/payments" element={<TransactionsPage />} />
                  <Route path="/payments/:id" element={<TransactionDetailPage />} />
                  <Route path="/notifications" element={<NotificationsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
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
                  <Route path="/ledger" element={<Navigate to="/admin/ledger" replace />} />
                  <Route path="/duplicates" element={<Navigate to="/admin/duplicates" replace />} />
                  <Route path="/anomalies" element={<Navigate to="/admin/anomalies" replace />} />
                </Route>

                <Route path="/transactions/:id" element={<TransactionDetailPage />} />
              </Route>
            </Route>

              <Route path="*" element={<HomeRoute />} />
            </Routes>
          </div>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
