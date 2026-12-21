import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { Layout } from "./components/Layout";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LoginPage } from "./pages/LoginPage";
import { PhasePlaceholderPage } from "./pages/PhasePlaceholderPage";
import { RegisterPage } from "./pages/RegisterPage";
import { SubmitTransactionPage } from "./pages/SubmitTransactionPage";
import { TransactionDetailPage } from "./pages/TransactionDetailPage";
import { TransactionsPage } from "./pages/TransactionsPage";

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Navigate to="/transactions" replace />} />
              <Route path="/submit" element={<SubmitTransactionPage />} />
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/transactions/:id" element={<TransactionDetailPage />} />
              <Route path="/ledger" element={<PhasePlaceholderPage title="Transaction Ledger" />} />
              <Route path="/duplicates" element={<PhasePlaceholderPage title="Duplicate Detection" />} />
              <Route path="/anomalies" element={<PhasePlaceholderPage title="Anomaly Alerts" />} />
              <Route path="/profile" element={<PhasePlaceholderPage title="User Profile" />} />
              <Route element={<ProtectedRoute adminOnly />}>
                <Route path="/admin" element={<PhasePlaceholderPage title="Admin Panel" />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/transactions" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
