"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Save,
  Search,
  Settings,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RegistrationRowWithDetails } from "@/domain/repositories/tournaments.repository";
import type { PlayerDirectoryEntry } from "@/domain/repositories/players.repository";
import type {
  RegistrationStatus,
  Season,
  Tournament,
  TournamentFormat,
  TournamentSettings,
  TournamentStatus,
} from "@/domain/types/database";
import {
  bulkRegisterPlayersAction,
  deleteTournamentAction,
  registerPlayerAction,
  reviewRegistrationActionV2,
  updateTournamentAction,
  updateTournamentSettingsAction,
} from "@/app/actions/phase2.actions";
import { formatINR, parseINRToPaise } from "@/lib/currency/inr";
import { formatDate } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

interface TournamentDetailConsoleProps {
  tournament: Tournament;
  settings: TournamentSettings | null;
  seasons: Season[];
  registrations: RegistrationRowWithDetails[];
  allPlayers: PlayerDirectoryEntry[];
  isTournamentAdmin: boolean;
  isSuperAdmin: boolean;
}

const REG_STATUS_BADGE: Record<RegistrationStatus, "warning" | "success" | "danger" | "neutral"> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  withdrawn: "neutral",
};

export function TournamentDetailConsole({
  tournament,
  settings,
  seasons,
  registrations,
  allPlayers,
  isTournamentAdmin,
  isSuperAdmin,
}: TournamentDetailConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"registrations" | "details" | "settings">("registrations");
  const [statusFilter, setStatusFilter] = React.useState<"all" | RegistrationStatus>("all");
  const [playerSearch, setPlayerSearch] = React.useState("");
  const [selectedPlayerIds, setSelectedPlayerIds] = React.useState<Set<string>>(() => new Set());
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [rejectReason, setRejectReason] = React.useState<Record<string, string>>({});
  const [showRejectBox, setShowRejectBox] = React.useState<string | null>(null);

  const [details, setDetails] = React.useState({
    name: tournament.name,
    shortName: tournament.short_name,
    seasonId: tournament.season_id ?? "",
    seasonLabel: tournament.season_label,
    format: tournament.format as TournamentFormat,
    oversPerInnings: tournament.overs_per_innings,
    status: tournament.status as TournamentStatus,
    city: tournament.city ?? "",
    venueSummary: tournament.venue_summary ?? "",
    description: tournament.description ?? "",
    startDate: tournament.start_date ?? "",
    endDate: tournament.end_date ?? "",
    isPublished: tournament.is_published,
  });

  const [cfg, setCfg] = React.useState({
    initialPurseINR: String((settings?.default_initial_purse_paise ?? 1000000000) / 100),
    basePriceINR: String((settings?.default_base_price_paise ?? 10000000) / 100),
    incrementINR: String((settings?.default_bid_increment_paise ?? 2500000) / 100),
    minSquadSize: settings?.min_squad_size ?? 11,
    maxSquadSize: settings?.max_squad_size ?? 18,
    allowSelfRegistration: settings?.allow_self_registration ?? true,
    requireRegistrationApproval: settings?.require_registration_approval ?? true,
    superOverEnabled: settings?.super_over_enabled ?? true,
    ballsPerOver: settings?.balls_per_over ?? 6,
    pointsForWin: settings?.points_for_win ?? 2,
    pointsForTie: settings?.points_for_tie ?? 1,
    pointsForNoResult: settings?.points_for_no_result ?? 1,
    pointsForLoss: settings?.points_for_loss ?? 0,
  });

  const counts = React.useMemo(() => {
    const c = { all: registrations.length, pending: 0, approved: 0, rejected: 0, withdrawn: 0 };
    for (const r of registrations) c[r.status] += 1;
    return c;
  }, [registrations]);

  const filteredRegs = React.useMemo(() => {
    if (statusFilter === "all") return registrations;
    return registrations.filter((r) => r.status === statusFilter);
  }, [registrations, statusFilter]);

  const registeredIds = React.useMemo(
    () => new Set(registrations.map((r) => r.player_id)),
    [registrations]
  );

  const unregisteredPlayers = React.useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return allPlayers.filter((p) => {
      if (registeredIds.has(p.id)) return false;
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.player_code.toLowerCase().includes(q) ||
        (p.primary_phone ?? "").toLowerCase().includes(q) ||
        (p.primary_email ?? "").toLowerCase().includes(q)
      );
    });
  }, [allPlayers, playerSearch, registeredIds]);

  const togglePlayerSelection = (playerId: string) => {
    setSelectedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  const allVisibleSelected =
    unregisteredPlayers.length > 0 &&
    unregisteredPlayers.every((p) => selectedPlayerIds.has(p.id));

  const handleToggleSelectAll = () => {
    setSelectedPlayerIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of unregisteredPlayers) next.delete(p.id);
      } else {
        for (const p of unregisteredPlayers) next.add(p.id);
      }
      return next;
    });
  };

  const handleBulkRegisterSelected = async () => {
    const ids = Array.from(selectedPlayerIds);
    if (ids.length === 0) return;
    setFeedback(null);
    setBusy("bulk-reg");
    const res = await bulkRegisterPlayersAction({
      tournamentId: tournament.id,
      playerIds: ids,
    });
    setBusy(null);
    if (!res.success || !res.data) {
      setFeedback({ type: "err", msg: res.error ?? "Failed to add selected players." });
      return;
    }
    setSelectedPlayerIds(new Set());
    setFeedback({
      type: res.data.addedCount > 0 ? "ok" : "err",
      msg:
        res.data.skippedCount > 0
          ? `Added & approved ${res.data.addedCount} player(s). ${res.data.skippedCount} skipped.`
          : `Added & approved ${res.data.addedCount} player(s) to this tournament.`,
    });
    router.refresh();
  };

  const handleReview = async (
    registrationId: string,
    status: "approved" | "rejected" | "withdrawn",
    reason?: string
  ) => {
    setFeedback(null);
    setBusy(`rev-${registrationId}`);
    const res = await reviewRegistrationActionV2({
      registrationId,
      status,
      rejectionReason: reason,
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Review failed." });
      return;
    }
    setShowRejectBox(null);
    setFeedback({ type: "ok", msg: `Registration marked as ${status}.` });
    router.refresh();
  };

  const handleAdminRegister = async (playerId: string, playerName: string) => {
    setFeedback(null);
    setBusy(`admreg-${playerId}`);
    const res = await registerPlayerAction({
      tournamentId: tournament.id,
      playerId,
      source: "admin",
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Could not register player." });
      return;
    }
    setPlayerSearch("");
    setFeedback({ type: "ok", msg: `${playerName} directly registered & approved for ${tournament.short_name}.` });
    router.refresh();
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy("details");
    const res = await updateTournamentAction({
      id: tournament.id,
      ...details,
      seasonId: details.seasonId || null,
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Failed to update tournament." });
      return;
    }
    setFeedback({ type: "ok", msg: "Tournament details saved." });
    router.refresh();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const defaultInitialPursePaise = parseINRToPaise(cfg.initialPurseINR);
      const defaultBasePricePaise = parseINRToPaise(cfg.basePriceINR);
      const defaultBidIncrementPaise = parseINRToPaise(cfg.incrementINR);
      setBusy("settings");
      const res = await updateTournamentSettingsAction({
        tournamentId: tournament.id,
        defaultInitialPursePaise,
        defaultBasePricePaise,
        defaultBidIncrementPaise,
        minSquadSize: Number(cfg.minSquadSize),
        maxSquadSize: Number(cfg.maxSquadSize),
        allowSelfRegistration: cfg.allowSelfRegistration,
        requireRegistrationApproval: cfg.requireRegistrationApproval,
        superOverEnabled: cfg.superOverEnabled,
        ballsPerOver: Number(cfg.ballsPerOver),
        pointsForWin: Number(cfg.pointsForWin),
        pointsForTie: Number(cfg.pointsForTie),
        pointsForNoResult: Number(cfg.pointsForNoResult),
        pointsForLoss: Number(cfg.pointsForLoss),
      });
      setBusy(null);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Failed to save settings." });
        return;
      }
      setFeedback({ type: "ok", msg: "Tournament settings updated (stored in integer paise)." });
      router.refresh();
    } catch (err) {
      setBusy(null);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR amount." });
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete "${tournament.name}"? This cannot be undone.`)) return;
    setBusy("delete");
    const res = await deleteTournamentAction(tournament.id);
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Delete failed." });
      return;
    }
    router.push("/tournaments");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {[
            { id: "registrations", label: `Registrations (${counts.all})`, icon: UserCheck },
            { id: "details", label: "Details & Edit", icon: UserPlus },
            { id: "settings", label: "Tournament Settings", icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-[#0a1628] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/teams?tournament=${tournament.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
          >
            Manage Teams →
          </Link>
          <Badge variant={tournament.status === "registration_open" || tournament.status === "live" ? "live" : "navy"}>
            {tournament.status.replaceAll("_", " ")}
          </Badge>
        </div>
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
          <span>{feedback.msg}</span>
        </div>
      ) : null}

      {/* Registrations Management Tab */}
      {tab === "registrations" ? (
        <div className="space-y-5">
          {isTournamentAdmin ? (
            <Card className="border-emerald-200/80">
              <CardHeader>
                <CardTitle>Select Players for Tournament</CardTitle>
                <CardDescription>
                  Check one or more central players below to register and approve them in one click.{" "}
                  <Link href="/players" className="font-semibold text-emerald-700 underline">
                    Manage or bulk add central players →
                  </Link>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      value={playerSearch}
                      onChange={(e) => setPlayerSearch(e.target.value)}
                      placeholder="Filter players by name, CRIC code, phone, or email..."
                      className={`${INPUT_CLASS} pl-9`}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {unregisteredPlayers.length > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy === "bulk-reg"}
                        onClick={handleToggleSelectAll}
                      >
                        {allVisibleSelected ? "Clear Visible" : `Select All (${unregisteredPlayers.length})`}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      disabled={selectedPlayerIds.size === 0 || busy === "bulk-reg"}
                      onClick={handleBulkRegisterSelected}
                    >
                      {busy === "bulk-reg" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="h-3.5 w-3.5" />
                      )}
                      Add Selected ({selectedPlayerIds.size})
                    </Button>
                  </div>
                </div>

                {unregisteredPlayers.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    {playerSearch.trim()
                      ? `No unregistered players match "${playerSearch}".`
                      : "All central players are already registered for this tournament."}
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    <ul className="divide-y divide-slate-100">
                      {unregisteredPlayers.map((p) => {
                        const checked = selectedPlayerIds.has(p.id);
                        return (
                          <li key={p.id}>
                            <label
                              className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50 ${
                                checked ? "bg-emerald-50/60" : ""
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={busy === "bulk-reg"}
                                  onChange={() => togglePlayerSelection(p.id)}
                                  className="h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900">
                                    {p.full_name}{" "}
                                    <span className="font-mono text-[11px] font-normal text-slate-500">
                                      ({p.player_code})
                                    </span>
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {(p.profile?.specialization ?? "all_rounder").replaceAll("_", " ")}
                                    {p.primary_phone ? ` · ${p.primary_phone}` : ""}
                                    {p.primary_email ? ` · ${p.primary_email}` : ""}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy === `admreg-${p.id}` || busy === "bulk-reg"}
                                onClick={(e) => {
                                  e.preventDefault();
                                  handleAdminRegister(p.id, p.full_name);
                                }}
                                className="shrink-0"
                              >
                                {busy === `admreg-${p.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  "Add"
                                )}
                              </Button>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-2">
            {(["all", "pending", "approved", "rejected", "withdrawn"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                  statusFilter === st
                    ? "bg-[#0a1628] text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {st} ({counts[st]})
              </button>
            ))}
          </div>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              {filteredRegs.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  No registrations found in this status bucket.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Player</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Base Price</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Submitted</th>
                      {isTournamentAdmin ? <th className="px-4 py-3 text-right">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRegs.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3">
                          <Link
                            href={`/players/${r.player_id}`}
                            className="font-semibold text-[#0a1628] hover:text-emerald-700 hover:underline"
                          >
                            {r.players?.full_name ?? "Player"}
                          </Link>
                          <p className="font-mono text-[11px] text-slate-500">
                            {r.players?.player_code} · {r.playing_role_snapshot.replaceAll("_", " ")}
                          </p>
                          {r.rejection_reason ? (
                            <p className="mt-1 text-[11px] text-rose-600">Note: {r.rejection_reason}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 capitalize text-slate-600">{r.source}</td>
                        <td className="tabular-nums px-4 py-3 font-medium text-slate-800">
                          {formatINR(r.approved_base_price_paise ?? r.requested_base_price_paise)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={REG_STATUS_BADGE[r.status]}>{r.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-500">{formatDate(r.created_at)}</td>
                        {isTournamentAdmin ? (
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {r.status !== "approved" ? (
                                <Button
                                  size="sm"
                                  disabled={busy === `rev-${r.id}`}
                                  onClick={() => handleReview(r.id, "approved")}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Approve
                                </Button>
                              ) : null}
                              {r.status === "pending" || r.status === "approved" ? (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={busy === `rev-${r.id}`}
                                  onClick={() =>
                                    setShowRejectBox(showRejectBox === r.id ? null : r.id)
                                  }
                                >
                                  <X className="h-3.5 w-3.5" />
                                  Reject
                                </Button>
                              ) : null}
                            </div>
                            {showRejectBox === r.id ? (
                              <div className="mt-2 flex items-center justify-end gap-1.5">
                                <input
                                  value={rejectReason[r.id] ?? ""}
                                  onChange={(e) =>
                                    setRejectReason((prev) => ({ ...prev, [r.id]: e.target.value }))
                                  }
                                  placeholder="Rejection reason..."
                                  className="h-7 w-44 rounded border border-slate-300 px-2 text-[11px]"
                                />
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() =>
                                    handleReview(r.id, "rejected", rejectReason[r.id] || "Not eligible")
                                  }
                                >
                                  Confirm
                                </Button>
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Details & Edit Tab */}
      {tab === "details" ? (
        <Card>
          <CardHeader>
            <CardTitle>Tournament Details</CardTitle>
            <CardDescription>
              {isSuperAdmin ? "Update metadata, schedule, status, and publishing visibility." : "Read-only tournament metadata. Only Global Super Admin can edit tournaments."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDetails} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
                  <input disabled={!isSuperAdmin} value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Short name</label>
                  <input disabled={!isSuperAdmin} value={details.shortName} onChange={(e) => setDetails({ ...details, shortName: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Season</label>
                  <select disabled={!isSuperAdmin} value={details.seasonId} onChange={(e) => setDetails({ ...details, seasonId: e.target.value })} className={INPUT_CLASS}>
                    <option value="">No linked season</option>
                    {seasons.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
                  <select disabled={!isSuperAdmin} value={details.status} onChange={(e) => setDetails({ ...details, status: e.target.value as TournamentStatus })} className={INPUT_CLASS}>
                    <option value="draft">Draft</option>
                    <option value="registration_open">Registration Open</option>
                    <option value="registration_closed">Registration Closed</option>
                    <option value="auction_scheduled">Auction Scheduled</option>
                    <option value="auction_live">Auction Live</option>
                    <option value="upcoming">Upcoming</option>
                    <option value="live">Live</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
                  <input disabled={!isSuperAdmin} value={details.city} onChange={(e) => setDetails({ ...details, city: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Venues</label>
                  <input disabled={!isSuperAdmin} value={details.venueSummary} onChange={(e) => setDetails({ ...details, venueSummary: e.target.value })} className={INPUT_CLASS} />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="edit-pub"
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={details.isPublished}
                  onChange={(e) => setDetails({ ...details, isPublished: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <label htmlFor="edit-pub" className="text-xs text-slate-700">
                  Published (visible to Public Viewers)
                </label>
              </div>

              {isSuperAdmin ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <Button type="button" variant="danger" size="sm" disabled={busy === "delete"} onClick={handleDelete}>
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Tournament
                  </Button>
                  <Button type="submit" size="sm" disabled={busy === "details"}>
                    {busy === "details" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save Details
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Settings Tab */}
      {tab === "settings" ? (
        <Card>
          <CardHeader>
            <CardTitle>Tournament-Specific Configuration</CardTitle>
            <CardDescription>
              {isSuperAdmin
                ? "INR amounts entered here are converted to exact integer paise before storing in PostgreSQL."
                : "Read-only tournament settings. Only Global Super Admin can modify settings."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Default Purse (INR ₹)</label>
                  <input disabled={!isSuperAdmin} value={cfg.initialPurseINR} onChange={(e) => setCfg({ ...cfg, initialPurseINR: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Default Base Price (INR ₹)</label>
                  <input disabled={!isSuperAdmin} value={cfg.basePriceINR} onChange={(e) => setCfg({ ...cfg, basePriceINR: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Fixed Bid Increment (INR ₹)</label>
                  <input disabled={!isSuperAdmin} value={cfg.incrementINR} onChange={(e) => setCfg({ ...cfg, incrementINR: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Min Squad Size</label>
                  <input type="number" disabled={!isSuperAdmin} value={cfg.minSquadSize} onChange={(e) => setCfg({ ...cfg, minSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Max Squad Size</label>
                  <input type="number" disabled={!isSuperAdmin} value={cfg.maxSquadSize} onChange={(e) => setCfg({ ...cfg, maxSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Balls / Over</label>
                  <input type="number" min={4} max={8} disabled={!isSuperAdmin} value={cfg.ballsPerOver} onChange={(e) => setCfg({ ...cfg, ballsPerOver: Number(e.target.value) })} className={INPUT_CLASS} />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-2 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" disabled={!isSuperAdmin} checked={cfg.allowSelfRegistration} onChange={(e) => setCfg({ ...cfg, allowSelfRegistration: e.target.checked })} />
                  Allow player self-registration
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" disabled={!isSuperAdmin} checked={cfg.requireRegistrationApproval} onChange={(e) => setCfg({ ...cfg, requireRegistrationApproval: e.target.checked })} />
                  Require admin approval
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" disabled={!isSuperAdmin} checked={cfg.superOverEnabled} onChange={(e) => setCfg({ ...cfg, superOverEnabled: e.target.checked })} />
                  Enable super overs
                </label>
              </div>

              {isSuperAdmin ? (
                <div className="flex justify-end border-t border-slate-100 pt-4">
                  <Button type="submit" size="sm" disabled={busy === "settings"}>
                    {busy === "settings" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save Settings
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
