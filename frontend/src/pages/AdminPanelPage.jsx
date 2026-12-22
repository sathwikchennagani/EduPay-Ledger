import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, Play, ReceiptText, Users } from "lucide-react";
import { apiClient, normalizeApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorState } from "../components/StateViews";
import { StatusBadge } from "../components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableSkeletonRows,
} from "../components/ui";
import { formatTimestamp } from "../utils/format";

export function AdminPanelPage() {
  const { user: currentAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [held, setHeld] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionBusy, setActionBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, hRes] = await Promise.all([
        apiClient.get("/admin/users", { params: { page: 1, page_size: 50 } }),
        apiClient.get("/transactions", { params: { status: "RECEIVED", page: 1, page_size: 50 } }),
      ]);
      setUsers(uRes.data?.data?.items || []);
      setHeld(hRes.data?.data?.items || []);
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleActive = async (targetUser) => {
    setActionBusy(targetUser.id);
    setError(null);
    try {
      await apiClient.patch(`/admin/users/${targetUser.id}`, {
        is_active: !targetUser.is_active,
      });
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setActionBusy(null);
    }
  };

  const releaseHold = async (txId) => {
    setActionBusy(txId);
    setError(null);
    try {
      await apiClient.post(`/admin/transactions/${txId}/process`);
      await load();
    } catch (err) {
      setError(normalizeApiError(err).error);
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className="page-fade space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Users & Pending Reviews</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Manage Student & Admin accounts, inspect each student’s payment history, and release held fee payments.
        </p>
      </div>

      {error ? <ErrorState code={error.code} message={error.message} onRetry={load} /> : null}

      {/* Held transactions queue */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200"
            >
              <Clock className="h-4 w-4" />
            </span>
            <div>
              <CardTitle>Pending / Held Transactions ({held.length})</CardTitle>
              <CardDescription>Payments awaiting explicit admin release</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {!loading && held.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No pending HOLD transactions"
              description="Submit a fee payment with simulation_mode=HOLD to test admin release."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border-subtle">
              <Table className="text-xs">
                <TableHead sticky>
                  <tr>
                    <TableHeaderCell>Payment Reference</TableHeaderCell>
                    <TableHeaderCell>Amount</TableHeaderCell>
                    <TableHeaderCell>Mode</TableHeaderCell>
                    <TableHeaderCell>Created</TableHeaderCell>
                    <TableHeaderCell align="right">Action</TableHeaderCell>
                  </tr>
                </TableHead>
                <TableBody>
                  {loading ? (
                    <TableSkeletonRows rows={3} columns={5} />
                  ) : (
                    held.map((tx) => (
                      <TableRow key={tx.id}>
                        <TableCell className="font-mono-tabular">
                          <Link
                            to={`/admin/payments/${tx.id}`}
                            className="font-semibold text-navy-900 hover:text-teal-700 hover:underline"
                          >
                            {tx.client_txn_id}
                          </Link>
                        </TableCell>
                        <TableCell className="font-mono-tabular font-semibold text-ink">
                          {tx.amount} {tx.currency}
                        </TableCell>
                        <TableCell className="text-ink-muted">{tx.simulation_mode}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-subtle">
                          {formatTimestamp(tx.created_at)}
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            variant="primary"
                            size="sm"
                            loading={actionBusy === tx.id}
                            leftIcon={<Play className="h-3.5 w-3.5" />}
                            onClick={() => releaseHold(tx.id)}
                          >
                            {actionBusy === tx.id ? "Releasing…" : "Release"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Users management */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-900 ring-1 ring-inset ring-navy-100"
            >
              <Users className="h-4 w-4" />
            </span>
            <div>
              <CardTitle>Users ({users.length})</CardTitle>
              <CardDescription>Registered Students and Admin accounts</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border border-border-subtle">
            <Table className="text-xs">
              <TableHead sticky>
                <tr>
                  <TableHeaderCell>Email</TableHeaderCell>
                  <TableHeaderCell>Role</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Created</TableHeaderCell>
                  <TableHeaderCell align="right">Action</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={5} columns={5} />
                ) : (
                  users.map((u) => {
                    const isSelf = u.id === currentAdmin?.id;
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="font-semibold text-ink">{u.email}</TableCell>
                        <TableCell>
                          <StatusBadge value={u.role} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge value={u.is_active ? "ACTIVE" : "INACTIVE"} dot />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-ink-subtle">
                          {formatTimestamp(u.created_at)}
                        </TableCell>
                        <TableCell align="right">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              to={`/admin/payments?user_id=${u.id}`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100"
                            >
                              <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                              View Payments
                            </Link>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isSelf || actionBusy === u.id}
                              loading={actionBusy === u.id}
                              title={isSelf ? "Cannot deactivate your own admin account" : ""}
                              onClick={() => toggleActive(u)}
                            >
                              {u.is_active ? "Deactivate" : "Reactivate"}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
