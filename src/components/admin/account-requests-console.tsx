"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  AccountRequestRow,
  AccountRequestStatus,
} from "@/domain/repositories/account-requests.repository";
import {
  approveAccountRequestAction,
  rejectAccountRequestAction,
} from "@/app/actions/auth.actions";
import { formatDateTime } from "@/lib/utils";

interface AccountRequestsConsoleProps {
  requests: AccountRequestRow[];
}

const STATUS_BADGE: Record<AccountRequestStatus, "warning" | "success" | "danger"> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
};

const STATUS_LABEL: Record<AccountRequestStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

function AvatarThumb({ name, url }: { name: string; url: string | null }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name}
        className="h-10 w-10 shrink-0 rounded-full border border-slate-200 object-cover"
      />
    );
  }
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0a1628] text-xs font-bold text-emerald-400">
      {initials || "PL"}
    </div>
  );
}

export function AccountRequestsConsole({ requests }: AccountRequestsConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<AccountRequestStatus>("pending");
  const [selected, setSelected] = React.useState<AccountRequestRow | null>(null);
  const [approveTarget, setApproveTarget] = React.useState<AccountRequestRow | null>(null);
  const [rejectTarget, setRejectTarget] = React.useState<AccountRequestRow | null>(null);
  const [rejectReason, setRejectReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; message: string } | null>(
    null
  );

  const counts = React.useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0 };
    for (const r of requests) c[r.status] += 1;
    return c;
  }, [requests]);

  const filtered = React.useMemo(
    () => requests.filter((r) => r.status === tab),
    [requests, tab]
  );

  const handleApprove = async () => {
    if (!approveTarget) return;
    setFeedback(null);
    setBusy(true);
    const res = await approveAccountRequestAction({ requestId: approveTarget.id });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", message: res.error ?? "Failed to approve request." });
      return;
    }
    setFeedback({
      type: "ok",
      message: `${approveTarget.fullName}'s account has been approved. They can now sign in as a Player.`,
    });
    setApproveTarget(null);
    setSelected(null);
    router.refresh();
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setFeedback(null);
    setBusy(true);
    const res = await rejectAccountRequestAction({
      requestId: rejectTarget.id,
      reason: rejectReason,
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", message: res.error ?? "Failed to reject request." });
      return;
    }
    setFeedback({
      type: "ok",
      message: `${rejectTarget.fullName}'s account request has been rejected.`,
    });
    setRejectTarget(null);
    setRejectReason("");
    setSelected(null);
    router.refresh();
  };

  return (
    <div className="space-y-5">
      {/* Status Tabs */}
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
        {(["pending", "approved", "rejected"] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setTab(status)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === status
                ? "bg-[#0a1628] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {status === "pending" ? <Clock className="h-3.5 w-3.5" /> : null}
            {status === "approved" ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
            {status === "rejected" ? <XCircle className="h-3.5 w-3.5" /> : null}
            {STATUS_LABEL[status]} ({counts[status]})
          </button>
        ))}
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

      {filtered.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title={`No ${tab} account requests`}
          description={
            tab === "pending"
              ? "New public player signup requests will appear here for your review."
              : `No requests have been ${tab} yet.`
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => (
            <Card key={req.id}>
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <AvatarThumb name={req.fullName} url={req.avatarUrl} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-bold text-slate-900">{req.fullName}</p>
                      <Badge variant={STATUS_BADGE[req.status]}>{STATUS_LABEL[req.status]}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {req.phone ?? "No phone"}
                      {req.email ? ` · ${req.email}` : ""} · Requested {formatDateTime(req.createdAt)}
                    </p>
                    {req.status === "rejected" && req.rejectionReason ? (
                      <p className="mt-1 text-xs text-rose-700">Reason: {req.rejectionReason}</p>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setSelected(req)}>
                    <Eye className="h-3.5 w-3.5" />
                    View Details
                  </Button>
                  {req.status === "pending" ? (
                    <>
                      <Button size="sm" onClick={() => setApproveTarget(req)}>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRejectReason("");
                          setRejectTarget(req);
                        }}
                        className="border-rose-200 text-rose-700 hover:bg-rose-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* View Details Modal */}
      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <AvatarThumb name={selected.fullName} url={selected.avatarUrl} />
                <div>
                  <h3 className="text-base font-bold text-slate-900">{selected.fullName}</h3>
                  <Badge variant={STATUS_BADGE[selected.status]}>
                    {STATUS_LABEL[selected.status]}
                  </Badge>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Requested Role</dt>
                <dd className="font-semibold capitalize text-slate-900">{selected.requestedRole}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Mobile Number</dt>
                <dd className="font-mono font-medium text-slate-900">{selected.phone ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Email</dt>
                <dd className="font-medium text-slate-900">{selected.email ?? "Not provided"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Submitted</dt>
                <dd className="text-slate-900">{formatDateTime(selected.createdAt)}</dd>
              </div>
              {selected.reviewedAt ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Reviewed</dt>
                  <dd className="text-slate-900">
                    {formatDateTime(selected.reviewedAt)}
                    {selected.reviewerName ? ` by ${selected.reviewerName}` : ""}
                  </dd>
                </div>
              ) : null}
              {selected.rejectionReason ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-rose-800">
                  <p className="font-semibold">Rejection Reason</p>
                  <p className="mt-0.5">{selected.rejectionReason}</p>
                </div>
              ) : null}
            </dl>

            <div className="mt-5 flex justify-end gap-2">
              {selected.status === "pending" ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRejectReason("");
                      setRejectTarget(selected);
                    }}
                    className="border-rose-200 text-rose-700 hover:bg-rose-50"
                  >
                    Reject
                  </Button>
                  <Button size="sm" onClick={() => setApproveTarget(selected)}>
                    Approve
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setSelected(null)}>
                  Close
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Approve Confirmation Dialog */}
      {approveTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Approve Player Account?</h3>
            <p className="mt-2 text-xs text-slate-600">
              Approve <strong>{approveTarget.fullName}</strong> ({approveTarget.phone ?? "no phone"})
              with the <strong>Player</strong> role? They will be able to sign in immediately.
              They will not be auto-enrolled in any tournament.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setApproveTarget(null)}
              >
                Cancel
              </Button>
              <Button size="sm" disabled={busy} onClick={handleApprove}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Confirm Approve
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Reject Confirmation Dialog (reason required) */}
      {rejectTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleReject}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Reject Account Request</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Provide a reason for rejecting <strong>{rejectTarget.fullName}</strong>. This reason
              will be sent in their notification.
            </p>
            <textarea
              required
              minLength={3}
              maxLength={400}
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Duplicate or invalid contact details"
              className="mt-3 w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setRejectTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="danger" disabled={busy}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Confirm Reject
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
