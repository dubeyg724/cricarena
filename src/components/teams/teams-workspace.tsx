"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Loader2,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  PurseLedgerRow,
  TournamentTeamSummary,
} from "@/domain/repositories/teams.repository";
import type { RegistrationRowWithDetails } from "@/domain/repositories/tournaments.repository";
import type { Team, Tournament } from "@/domain/types/database";
import {
  addSquadMemberAction,
  adjustTeamPurseAction,
  assignLeadershipAction,
  createTeamAction,
  deleteTeamAction,
  registerTeamForTournamentAction,
  removeSquadMemberAction,
  updateTeamAction,
} from "@/app/actions/phase3.actions";
import { formatINR, formatINRCompact, parseINRToPaise } from "@/lib/currency/inr";
import { formatDateTime } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

interface TeamsWorkspaceProps {
  tournaments: Tournament[];
  selectedTournamentId: string;
  globalTeams: Team[];
  tournamentTeams: TournamentTeamSummary[];
  approvedRegistrations: RegistrationRowWithDetails[];
  purseLedger: PurseLedgerRow[];
  isSuperAdmin: boolean;
  isTournamentAdmin: boolean;
}

export function TeamsWorkspace({
  tournaments,
  selectedTournamentId,
  globalTeams,
  tournamentTeams,
  approvedRegistrations,
  purseLedger,
  isSuperAdmin,
  isTournamentAdmin,
}: TeamsWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"squads" | "franchises" | "ledger">("squads");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  // Team CRUD form state
  const [editingTeamId, setEditingTeamId] = React.useState<string | null>(null);
  const [teamForm, setTeamForm] = React.useState({
    name: "",
    shortCode: "",
    logoUrl: "",
    primaryColor: "#0a1628",
    secondaryColor: "#10b981",
    homeCity: "",
    ownerName: "",
  });

  // Register team into tournament state
  const registeredTeamIds = React.useMemo(
    () => new Set(tournamentTeams.map((tt) => tt.teamId)),
    [tournamentTeams]
  );
  const availableGlobalTeams = globalTeams.filter((t) => !registeredTeamIds.has(t.id));

  const [regForm, setRegForm] = React.useState({
    teamId: availableGlobalTeams[0]?.id ?? "",
    initialPurseINR: "10000000",
    minSquadSize: 11,
    maxSquadSize: 18,
  });

  // Track already-assigned player IDs across ALL teams in this tournament
  const assignedPlayerIds = React.useMemo(() => {
    const s = new Set<string>();
    for (const tt of tournamentTeams) {
      for (const m of tt.members) s.add(m.playerId);
    }
    return s;
  }, [tournamentTeams]);

  const unassignedApproved = approvedRegistrations.filter(
    (r) => !assignedPlayerIds.has(r.player_id)
  );

  const [addMemberChoice, setAddMemberChoice] = React.useState<Record<string, string>>({});
  const [capDraft, setCapDraft] = React.useState<Record<string, string>>({});
  const [vcDraft, setVcDraft] = React.useState<Record<string, string>>({});
  const [editingPurseTeamId, setEditingPurseTeamId] = React.useState<string | null>(null);
  const [purseDraftINR, setPurseDraftINR] = React.useState("");
  const [purseNoteDraft, setPurseNoteDraft] = React.useState("");

  const run = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    okMsg: string
  ) => {
    setFeedback(null);
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Operation failed." });
      return;
    }
    setFeedback({ type: "ok", msg: okMsg });
    router.refresh();
  };

  const handleSaveGlobalTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await new Promise<boolean>((resolve) => {
      run(
        "team-save",
        async () => {
          const r = editingTeamId
            ? await updateTeamAction({ id: editingTeamId, ...teamForm })
            : await createTeamAction(teamForm);
          resolve(r.success);
          return r;
        },
        editingTeamId ? "Franchise updated." : "Franchise created."
      );
    });
    if (ok) {
      setEditingTeamId(null);
      setTeamForm({
        name: "",
        shortCode: "",
        logoUrl: "",
        primaryColor: "#0a1628",
        secondaryColor: "#10b981",
        homeCity: "",
        ownerName: "",
      });
    }
  };

  const handleRegisterTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournamentId || !regForm.teamId) return;
    let initialPursePaise: number;
    try {
      initialPursePaise = parseINRToPaise(regForm.initialPurseINR);
    } catch (err) {
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR amount." });
      return;
    }
    await run(
      "reg-team",
      () =>
        registerTeamForTournamentAction({
          tournamentId: selectedTournamentId,
          teamId: regForm.teamId,
          initialPursePaise,
          minSquadSize: Number(regForm.minSquadSize),
          maxSquadSize: Number(regForm.maxSquadSize),
        }),
      "Team registered and initial INR purse credited to ledger."
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: Tournament Switcher & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {[
            { id: "squads", label: `Squads & Purse (${tournamentTeams.length})`, icon: Users },
            { id: "franchises", label: `Team CRUD (${globalTeams.length})`, icon: Shield },
            { id: "ledger", label: `Purse Ledger (${purseLedger.length})`, icon: Wallet },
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

        {tournaments.length > 0 ? (
          <select
            aria-label="Select tournament"
            value={selectedTournamentId}
            onChange={(e) => router.push(`/teams?tournament=${e.target.value}`)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.season_label})
              </option>
            ))}
          </select>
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
          <span>{feedback.msg}</span>
        </div>
      ) : null}

      {/* TAB 1: Tournament Teams, Squads & Purse Summary */}
      {tab === "squads" ? (
        <div className="space-y-6">
          {isTournamentAdmin && selectedTournamentId && availableGlobalTeams.length > 0 ? (
            <Card className="border-emerald-200/80">
              <CardHeader>
                <CardTitle>Register Team into Tournament</CardTitle>
                <CardDescription>
                  Allocates an independent initial purse in integer paise and records it in the immutable purse ledger.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleRegisterTeam} className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Franchise</label>
                    <select
                      required
                      value={regForm.teamId || availableGlobalTeams[0]?.id || ""}
                      onChange={(e) => setRegForm({ ...regForm, teamId: e.target.value })}
                      className={INPUT_CLASS}
                    >
                      {availableGlobalTeams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.short_code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Initial Purse (₹)</label>
                    <input
                      required
                      value={regForm.initialPurseINR}
                      onChange={(e) => setRegForm({ ...regForm, initialPurseINR: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Min</label>
                      <input type="number" value={regForm.minSquadSize} onChange={(e) => setRegForm({ ...regForm, minSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Max</label>
                      <input type="number" value={regForm.maxSquadSize} onChange={(e) => setRegForm({ ...regForm, maxSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                    </div>
                  </div>
                  <div className="flex items-end">
                    <Button type="submit" size="sm" className="w-full" disabled={busy === "reg-team"}>
                      {busy === "reg-team" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                      Register Team
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {tournamentTeams.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No teams registered for this tournament"
              description="Create global franchises under Team CRUD and enroll them here with independent INR purses and squad limits."
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              {tournamentTeams.map((tt) => {
                const usedPct =
                  tt.initialPursePaise > 0
                    ? Math.min(100, Math.round((tt.spentPursePaise / tt.initialPursePaise) * 100))
                    : 0;
                const capVal = capDraft[tt.id] ?? tt.captainPlayerId ?? "";
                const vcVal = vcDraft[tt.id] ?? tt.viceCaptainPlayerId ?? "";
                const chosenRegId = addMemberChoice[tt.id] ?? unassignedApproved[0]?.id ?? "";

                return (
                  <Card key={tt.id} className="overflow-hidden">
                    <div
                      className="flex items-center justify-between px-5 py-4 text-white"
                      style={{ backgroundColor: tt.primaryColor || "#0a1628" }}
                    >
                      <div className="flex items-center gap-3">
                        {tt.logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tt.logoUrl}
                            alt={tt.teamName}
                            className="h-11 w-11 rounded-xl bg-white/10 object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold text-white ring-1 ring-white/25"
                            style={{ backgroundColor: tt.secondaryColor || "#10b981" }}
                          >
                            {tt.shortCode}
                          </div>
                        )}
                        <div>
                          <h3 className="text-base font-bold leading-tight">{tt.teamName}</h3>
                          <p className="text-[11px] text-white/75">
                            {tt.shortCode} · {tt.homeCity ?? "City TBD"}
                          </p>
                        </div>
                      </div>
                      <Badge className="bg-white/15 text-white ring-white/25">
                        Squad {tt.members.length}/{tt.maxSquadSize}
                      </Badge>
                    </div>

                    <CardContent className="space-y-4 p-5">
                      {/* Purse Summary Bar */}
                      <div className="space-y-2 rounded-lg bg-slate-50 p-3">
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <p className="text-[10px] uppercase text-slate-500">Initial</p>
                            <p className="tabular-nums font-semibold text-slate-900">
                              {formatINRCompact(tt.initialPursePaise)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase text-slate-500">Spent</p>
                            <p className="tabular-nums font-semibold text-rose-700">
                              {formatINRCompact(tt.spentPursePaise)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase text-slate-500">Remaining</p>
                            <p className="tabular-nums font-bold text-emerald-700">
                              {formatINRCompact(tt.remainingPursePaise)}
                            </p>
                          </div>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${100 - usedPct}%` }}
                          />
                        </div>

                        {isTournamentAdmin ? (
                          editingPurseTeamId === tt.id ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                let newRemainingPaise: number;
                                try {
                                  newRemainingPaise = parseINRToPaise(purseDraftINR);
                                } catch (err) {
                                  setFeedback({
                                    type: "err",
                                    msg: err instanceof Error ? err.message : "Invalid INR amount.",
                                  });
                                  return;
                                }
                                await run(
                                  `purse-${tt.id}`,
                                  () =>
                                    adjustTeamPurseAction({
                                      tournamentTeamId: tt.id,
                                      newRemainingPursePaise: newRemainingPaise,
                                      note: purseNoteDraft || "Admin purse adjustment",
                                    }),
                                  `Updated remaining purse for ${tt.teamName}.`
                                );
                                setEditingPurseTeamId(null);
                                setPurseNoteDraft("");
                              }}
                              className="space-y-2 border-t border-slate-200 pt-2.5"
                            >
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <input
                                  required
                                  value={purseDraftINR}
                                  onChange={(e) => setPurseDraftINR(e.target.value)}
                                  placeholder="New remaining purse (₹)"
                                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                                />
                                <input
                                  value={purseNoteDraft}
                                  onChange={(e) => setPurseNoteDraft(e.target.value)}
                                  placeholder="Reason (optional)"
                                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                                />
                              </div>
                              <div className="flex justify-end gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setEditingPurseTeamId(null)}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="submit"
                                  size="sm"
                                  disabled={busy === `purse-${tt.id}`}
                                >
                                  {busy === `purse-${tt.id}` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : null}
                                  Save Purse
                                </Button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPurseTeamId(tt.id);
                                  setPurseDraftINR(String(tt.remainingPursePaise / 100));
                                  setPurseNoteDraft("");
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit Purse
                              </button>
                            </div>
                          )
                        ) : null}
                      </div>

                      {/* Captain & Vice-Captain Assignment */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-3 text-xs">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                            <Crown className="h-3.5 w-3.5 text-amber-500" />
                            Captain: <strong>{tt.captainName ?? "Unassigned"}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                            <Shield className="h-3.5 w-3.5 text-emerald-600" />
                            VC: <strong>{tt.viceCaptainName ?? "Unassigned"}</strong>
                          </span>
                        </div>

                        {isTournamentAdmin && tt.members.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={capVal}
                              onChange={(e) => setCapDraft((p) => ({ ...p, [tt.id]: e.target.value }))}
                              className="h-8 rounded border border-slate-300 bg-white px-2 text-[11px]"
                            >
                              <option value="">No captain</option>
                              {tt.members.map((m) => (
                                <option key={m.playerId} value={m.playerId}>
                                  C: {m.fullName}
                                </option>
                              ))}
                            </select>
                            <select
                              value={vcVal}
                              onChange={(e) => setVcDraft((p) => ({ ...p, [tt.id]: e.target.value }))}
                              className="h-8 rounded border border-slate-300 bg-white px-2 text-[11px]"
                            >
                              <option value="">No vice-captain</option>
                              {tt.members.map((m) => (
                                <option key={m.playerId} value={m.playerId}>
                                  VC: {m.fullName}
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              variant="navy"
                              disabled={busy === `lead-${tt.id}`}
                              onClick={() =>
                                run(
                                  `lead-${tt.id}`,
                                  () =>
                                    assignLeadershipAction({
                                      tournamentTeamId: tt.id,
                                      captainPlayerId: capVal || null,
                                      viceCaptainPlayerId: vcVal || null,
                                    }),
                                  `Updated leadership for ${tt.teamName}.`
                                )
                              }
                            >
                              Save Leadership
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      {/* Squad List */}
                      <div className="border-t border-slate-100 pt-3">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Squad Roster ({tt.members.length} / min {tt.minSquadSize})
                        </p>
                        {tt.members.length === 0 ? (
                          <p className="text-xs text-slate-400">No players assigned yet.</p>
                        ) : (
                          <ul className="divide-y divide-slate-100 text-xs">
                            {tt.members.map((m) => (
                              <li key={m.id} className="flex items-center justify-between py-2">
                                <div>
                                  <span className="font-medium text-slate-900">{m.fullName}</span>
                                  <span className="ml-1.5 text-[11px] text-slate-500">
                                    ({m.specialization.replaceAll("_", " ")})
                                  </span>
                                  {m.squadRole !== "player" ? (
                                    <Badge variant="success" className="ml-2">
                                      {m.squadRole.replaceAll("_", " ")}
                                    </Badge>
                                  ) : null}
                                </div>
                                {isTournamentAdmin ? (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${m.fullName}`}
                                    disabled={busy === `rm-${m.id}`}
                                    onClick={() =>
                                      run(
                                        `rm-${m.id}`,
                                        () => removeSquadMemberAction(m.id),
                                        `Removed ${m.fullName} from ${tt.teamName}.`
                                      )
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <UserMinus className="h-3.5 w-3.5" />
                                  </button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}

                        {isTournamentAdmin && unassignedApproved.length > 0 ? (
                          <div className="mt-3 flex items-center gap-2">
                            <select
                              value={chosenRegId}
                              onChange={(e) =>
                                setAddMemberChoice((p) => ({ ...p, [tt.id]: e.target.value }))
                              }
                              className="h-8 flex-1 rounded border border-slate-300 bg-white px-2 text-[11px]"
                            >
                              {unassignedApproved.map((reg) => (
                                <option key={reg.id} value={reg.id}>
                                  {reg.players?.full_name} ({reg.players?.player_code})
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              disabled={!chosenRegId || busy === `addm-${tt.id}`}
                              onClick={() => {
                                const reg = unassignedApproved.find((r) => r.id === chosenRegId);
                                if (!reg) return;
                                run(
                                  `addm-${tt.id}`,
                                  () =>
                                    addSquadMemberAction({
                                      tournamentId: tt.tournamentId,
                                      tournamentTeamId: tt.id,
                                      playerId: reg.player_id,
                                      registrationId: reg.id,
                                      squadRole: "player",
                                    }),
                                  `Assigned ${reg.players?.full_name} to ${tt.teamName}.`
                                );
                              }}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Add
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: Global Franchise Team CRUD */}
      {tab === "franchises" ? (
        <div className="space-y-6">
          {isSuperAdmin ? (
            <Card className="border-emerald-200/80">
              <CardHeader>
                <CardTitle>{editingTeamId ? "Edit Franchise" : "Create Franchise Team"}</CardTitle>
                <CardDescription>
                  Global teams can be reused across multiple tournaments and seasons.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveGlobalTeam} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Team name</label>
                    <input required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="Mumbai Titans" className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Abbreviation (2–6)</label>
                    <input required maxLength={6} value={teamForm.shortCode} onChange={(e) => setTeamForm({ ...teamForm, shortCode: e.target.value.toUpperCase() })} placeholder="MT" className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Home city</label>
                    <input value={teamForm.homeCity} onChange={(e) => setTeamForm({ ...teamForm, homeCity: e.target.value })} placeholder="Mumbai" className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Logo URL (optional)</label>
                    <input value={teamForm.logoUrl} onChange={(e) => setTeamForm({ ...teamForm, logoUrl: e.target.value })} placeholder="https://..." className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Owner name</label>
                    <input value={teamForm.ownerName} onChange={(e) => setTeamForm({ ...teamForm, ownerName: e.target.value })} placeholder="Owner / Club" className={INPUT_CLASS} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Primary</label>
                      <input type="color" value={teamForm.primaryColor} onChange={(e) => setTeamForm({ ...teamForm, primaryColor: e.target.value })} className="h-9 w-full rounded border border-slate-300" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Accent</label>
                      <input type="color" value={teamForm.secondaryColor} onChange={(e) => setTeamForm({ ...teamForm, secondaryColor: e.target.value })} className="h-9 w-full rounded border border-slate-300" />
                    </div>
                  </div>
                  <div className="sm:col-span-3 flex justify-end gap-2">
                    {editingTeamId ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditingTeamId(null)}>
                        Cancel
                      </Button>
                    ) : null}
                    <Button type="submit" size="sm" disabled={busy === "team-save"}>
                      {editingTeamId ? "Update Team" : "Create Team"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {globalTeams.map((t) => {
              const isEnrolled = registeredTeamIds.has(t.id);
              const handleOpenTeam = () => {
                if (!isEnrolled && isTournamentAdmin && selectedTournamentId) {
                  setRegForm((prev) => ({ ...prev, teamId: t.id }));
                }
                setTab("squads");
              };
              return (
                <Card key={t.id} className="transition-shadow hover:shadow-md">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleOpenTeam}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        {t.logo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={t.logo_url} alt={t.name} className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                        ) : (
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                            style={{ backgroundColor: t.primary_color }}
                          >
                            {t.short_code}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">{t.name}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {t.short_code} · {t.home_city ?? "TBD"}
                          </p>
                        </div>
                      </button>

                      {isSuperAdmin ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingTeamId(t.id);
                              setTeamForm({
                                name: t.name,
                                shortCode: t.short_code,
                                logoUrl: t.logo_url ?? "",
                                primaryColor: t.primary_color,
                                secondaryColor: t.secondary_color,
                                homeCity: t.home_city ?? "",
                                ownerName: t.owner_name ?? "",
                              });
                            }}
                          >
                            Edit
                          </Button>
                          <button
                            type="button"
                            aria-label={`Delete ${t.name}`}
                            onClick={() =>
                              run(`del-${t.id}`, () => deleteTeamAction(t.id), `Deleted ${t.name}.`)
                            }
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {selectedTournamentId ? (
                      <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                        {isEnrolled ? (
                          <Badge variant="success">Registered in Tournament</Badge>
                        ) : (
                          <span className="text-[11px] text-slate-500">Not enrolled yet</span>
                        )}
                        {isEnrolled ? (
                          <Button size="sm" variant="outline" onClick={handleOpenTeam}>
                            Open Squad
                          </Button>
                        ) : isTournamentAdmin ? (
                          <Button size="sm" onClick={handleOpenTeam}>
                            <Plus className="h-3.5 w-3.5" />
                            Register
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* TAB 3: Immutable Purse Ledger */}
      {tab === "ledger" ? (
        <Card>
          <CardHeader>
            <CardTitle>Immutable INR Purse Transaction Ledger</CardTitle>
            <CardDescription>
              All values stored and computed strictly in integer paise (1 INR = 100 paise)
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            {purseLedger.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No purse transactions recorded yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Team</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Delta</th>
                    <th className="px-4 py-3">Balance After</th>
                    <th className="px-4 py-3">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purseLedger.map((tx) => (
                    <tr key={tx.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{tx.teamName}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{tx.transactionType}</td>
                      <td
                        className={`tabular-nums px-4 py-2.5 font-semibold ${
                          tx.amountDeltaPaise >= 0 ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {formatINR(tx.amountDeltaPaise, { showSign: true })}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 font-medium text-slate-800">
                        {formatINR(tx.balanceAfterPaise)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{tx.referenceNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
