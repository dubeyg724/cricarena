"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ManagedUserRow, AuditLogEntry } from "@/domain/repositories/users.repository";
import type { AccountStatus, RoleCode, Tournament } from "@/domain/types/database";
import {
  GLOBAL_ASSIGNABLE_ROLES,
  ROLE_DEFINITIONS,
  TOURNAMENT_ASSIGNABLE_ROLES,
} from "@/lib/auth/rbac";
import {
  assignGlobalRoleAction,
  assignTournamentRoleAction,
  revokeGlobalRoleAction,
  revokeTournamentRoleAction,
  updateUserStatusAction,
} from "@/app/actions/auth.actions";
import { formatDateTime } from "@/lib/utils";

interface UserManagementConsoleProps {
  users: ManagedUserRow[];
  tournaments: Tournament[];
  auditLogs: AuditLogEntry[];
  currentUserId: string;
}

const STATUS_BADGE_VARIANT: Record<AccountStatus, "success" | "danger" | "warning" | "neutral"> = {
  active: "success",
  suspended: "danger",
  pending_approval: "warning",
  deactivated: "neutral",
};

const STATUS_LABELS: Record<AccountStatus, string> = {
  active: "Active",
  pending_approval: "Pending Approval",
  suspended: "Suspended",
  deactivated: "Deactivated",
};

export function UserManagementConsole({
  users,
  tournaments,
  auditLogs,
  currentUserId,
}: UserManagementConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"users" | "audit">("users");
  const [search, setSearch] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<string>("all");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; message: string } | null>(
    null
  );

  // Per-row quick tournament-role draft state
  const [draftTournament, setDraftTournament] = React.useState<Record<string, string>>({});
  const [draftRole, setDraftRole] = React.useState<Record<string, RoleCode>>({});

  const pendingUsers = React.useMemo(
    () => users.filter((u) => u.status === "pending_approval"),
    [users]
  );

  const filteredUsers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchesQuery =
        !q ||
        u.fullName.toLowerCase().includes(q) ||
        (u.email ?? "").toLowerCase().includes(q) ||
        (u.phone ?? "").toLowerCase().includes(q) ||
        (u.city ?? "").toLowerCase().includes(q);
      const matchesRole =
        roleFilter === "all" ||
        u.globalRoles.includes(roleFilter as RoleCode) ||
        u.tournamentRoles.some((tr) => tr.role === roleFilter);
      return matchesQuery && matchesRole;
    });
  }, [users, search, roleFilter]);

  const runAction = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    okMsg: string
  ) => {
    setFeedback(null);
    setBusyKey(key);
    const res = await fn();
    setBusyKey(null);
    if (!res.success) {
      setFeedback({ type: "err", message: res.error ?? "Operation failed." });
      return;
    }
    setFeedback({ type: "ok", message: okMsg });
    router.refresh();
  };

  return (
    <div className="space-y-6">
      {/* Top tab switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === "users"
                ? "bg-[#0a1628] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Users &amp; Roles ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === "audit"
                ? "bg-[#0a1628] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Immutable Audit Logs ({auditLogs.length})
          </button>
        </div>

        {tab === "users" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, email, city..."
                className="h-9 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">All roles</option>
              {(Object.keys(ROLE_DEFINITIONS) as RoleCode[]).map((code) => (
                <option key={code} value={code}>
                  {ROLE_DEFINITIONS[code].name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <div
          className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {tab === "users" ? (
        <div className="space-y-4">
          {pendingUsers.length > 0 ? (
            <Card className="border-amber-200 bg-amber-50/40">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm text-amber-950">
                  <Clock className="h-4 w-4 text-amber-700" />
                  Pending Player Approval Requests ({pendingUsers.length})
                </CardTitle>
                <CardDescription className="text-amber-900/80">
                  Approve requests so players can sign in with their mobile number and password.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {pendingUsers.map((user) => {
                  const approveKey = `approve-${user.id}`;
                  const rejectKey = `reject-${user.id}`;
                  const isBusy = busyKey === approveKey || busyKey === rejectKey;
                  return (
                    <div
                      key={user.id}
                      className="flex flex-col gap-3 rounded-lg border border-amber-200/80 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{user.fullName}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {[user.phone, user.email].filter(Boolean).join(" · ") || "No contact info"} · Requested{" "}
                          {formatDateTime(user.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() =>
                            runAction(
                              approveKey,
                              () =>
                                updateUserStatusAction({
                                  userId: user.id,
                                  status: "active",
                                  reason: "Approved by Super Admin",
                                }),
                              `Approved ${user.fullName}. They can now sign in.`
                            )
                          }
                        >
                          {busyKey === approveKey ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            runAction(
                              rejectKey,
                              () =>
                                updateUserStatusAction({
                                  userId: user.id,
                                  status: "deactivated",
                                  reason: "Rejected by Super Admin",
                                }),
                              `Rejected ${user.fullName}'s signup request.`
                            )
                          }
                          className="border-rose-200 text-rose-700 hover:bg-rose-50"
                        >
                          {busyKey === rejectKey ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          Reject
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          {filteredUsers.map((user) => {
            const selectedTourId = draftTournament[user.id] ?? tournaments[0]?.id ?? "";
            const selectedRole = draftRole[user.id] ?? "tournament_admin";
            return (
              <Card key={user.id}>
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{user.fullName}</h3>
                        <Badge variant={STATUS_BADGE_VARIANT[user.status]}>
                          {STATUS_LABELS[user.status]}
                        </Badge>
                        {user.id === currentUserId ? (
                          <Badge variant="navy">You</Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {[user.phone, user.email, user.city].filter(Boolean).join(" · ") || "No contact info"}
                      </p>
                    </div>

                    <select
                      aria-label={`Account status for ${user.fullName}`}
                      value={user.status}
                      disabled={busyKey === `status-${user.id}`}
                      onChange={(e) =>
                        runAction(
                          `status-${user.id}`,
                          () =>
                            updateUserStatusAction({
                              userId: user.id,
                              status: e.target.value as AccountStatus,
                            }),
                          `Updated status for ${user.fullName}.`
                        )
                      }
                      className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800"
                    >
                      <option value="active">Active</option>
                      <option value="pending_approval">Pending Approval</option>
                      <option value="suspended">Suspended</option>
                      <option value="deactivated">Deactivated</option>
                    </select>
                  </div>

                  {/* Global Role Toggles */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Global Roles
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {GLOBAL_ASSIGNABLE_ROLES.map((code) => {
                        const active = user.globalRoles.includes(code);
                        const key = `global-${user.id}-${code}`;
                        return (
                          <button
                            key={code}
                            type="button"
                            disabled={busyKey === key}
                            onClick={() =>
                              runAction(
                                key,
                                () =>
                                  active
                                    ? revokeGlobalRoleAction({ userId: user.id, roleCode: code })
                                    : assignGlobalRoleAction({ userId: user.id, roleCode: code }),
                                `${active ? "Revoked" : "Assigned"} ${ROLE_DEFINITIONS[code].shortLabel} for ${user.fullName}.`
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors ${
                              active
                                ? "bg-emerald-600 text-white ring-emerald-700 hover:bg-emerald-700"
                                : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            {busyKey === key ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : null}
                            {ROLE_DEFINITIONS[code].shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tournament-Specific Role Assignments */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Tournament-Specific Roles
                    </p>

                    <div className="mb-3 flex flex-wrap gap-2">
                      {user.tournamentRoles.length === 0 ? (
                        <span className="text-xs text-slate-400">
                          No tournament-scoped roles assigned.
                        </span>
                      ) : (
                        user.tournamentRoles.map((tr) => (
                          <span
                            key={tr.id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#0a1628]/5 px-2.5 py-1 text-xs font-medium text-[#0a1628] ring-1 ring-inset ring-[#0a1628]/15"
                          >
                            <span>
                              {tr.tournamentName} ·{" "}
                              <strong>{ROLE_DEFINITIONS[tr.role].shortLabel}</strong>
                            </span>
                            <button
                              type="button"
                              aria-label={`Revoke ${tr.role} on ${tr.tournamentName}`}
                              disabled={busyKey === `rev-${tr.id}`}
                              onClick={() =>
                                runAction(
                                  `rev-${tr.id}`,
                                  () => revokeTournamentRoleAction({ tournamentRoleId: tr.id }),
                                  `Revoked ${ROLE_DEFINITIONS[tr.role].shortLabel} on ${tr.tournamentName}.`
                                )
                              }
                              className="rounded-full p-0.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    {tournaments.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Tournament for ${user.fullName}`}
                          value={selectedTourId}
                          onChange={(e) =>
                            setDraftTournament((prev) => ({ ...prev, [user.id]: e.target.value }))
                          }
                          className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
                        >
                          {tournaments.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`Role for ${user.fullName}`}
                          value={selectedRole}
                          onChange={(e) =>
                            setDraftRole((prev) => ({
                              ...prev,
                              [user.id]: e.target.value as RoleCode,
                            }))
                          }
                          className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
                        >
                          {TOURNAMENT_ASSIGNABLE_ROLES.map((code) => (
                            <option key={code} value={code}>
                              {ROLE_DEFINITIONS[code].name}
                            </option>
                          ))}
                        </select>

                        <Button
                          size="sm"
                          variant="navy"
                          disabled={!selectedTourId || busyKey === `add-tr-${user.id}`}
                          onClick={() =>
                            runAction(
                              `add-tr-${user.id}`,
                              () =>
                                assignTournamentRoleAction({
                                  tournamentId: selectedTourId,
                                  userId: user.id,
                                  roleCode: selectedRole,
                                }),
                              `Assigned ${ROLE_DEFINITIONS[selectedRole].shortLabel} to ${user.fullName}.`
                            )
                          }
                        >
                          {busyKey === `add-tr-${user.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                          Assign
                        </Button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Create a tournament first to assign tournament-scoped roles.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>System Audit Trail</CardTitle>
            <CardDescription>
              Immutable log of RBAC changes, account status updates, and platform operations
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {auditLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No audit entries recorded yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Timestamp</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Entity</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap py-2.5 pr-4 text-slate-500">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono font-semibold text-[#0a1628]">
                        {log.action}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{log.entityType}</td>
                      <td className="max-w-sm truncate py-2.5 font-mono text-[11px] text-slate-500">
                        {JSON.stringify(log.newValues ?? log.oldValues ?? {})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
