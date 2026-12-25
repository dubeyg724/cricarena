"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Gavel,
  Layers,
  Loader2,
  Play,
  Plus,
  Save,
  Trash2,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  AuctionPoolPlayerRow,
  AuctionSessionWithConfig,
  EligibleApprovedPlayerRow,
} from "@/domain/repositories/auction-config.repository";
import type { TournamentTeamSummary } from "@/domain/repositories/teams.repository";
import type { Tournament } from "@/domain/types/database";
import {
  addPoolPlayerAction,
  bulkAssignPlayersToPoolsAction,
  removePendingPoolLotAction,
  updatePoolLotAction,
  upsertAuctionConfigAction,
} from "@/app/actions/phase3.actions";
import { startAuctionPoolAction } from "@/app/actions/live-auction.actions";
import { formatINR, parseINRToPaise } from "@/lib/currency/inr";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

interface AuctionConfigWorkspaceProps {
  tournaments: Tournament[];
  selectedTournamentId: string;
  sessions: AuctionSessionWithConfig[];
  selectedSessionId: string;
  teams: TournamentTeamSummary[];
  pool: AuctionPoolPlayerRow[];
  eligible: EligibleApprovedPlayerRow[];
  isTournamentAdmin: boolean;
}

function buildConfigDraft(
  session: AuctionSessionWithConfig | null,
  teams: TournamentTeamSummary[]
) {
  const validTeamIds = new Set(teams.map((t) => t.id));
  const sessionTeamIds = (session?.participatingTeamIds ?? []).filter((id) => validTeamIds.has(id));
  return {
    name: session?.name ?? "",
    description: session?.description ?? "",
    scheduledStartAt: session?.scheduledStartAt ? session.scheduledStartAt.slice(0, 16) : "",
    initialPurseINR: String((session?.initialPursePaise ?? 1000000000) / 100),
    fixedIncrementINR: String((session?.fixedBidIncrementPaise ?? 2500000) / 100),
    minSquadSize: session?.minSquadSize ?? 11,
    maxSquadSize: session?.maxSquadSize ?? 18,
    timerSeconds: session?.timerSeconds ?? 60,
    antiSnipeExtendSeconds: session?.antiSnipeExtendSeconds ?? 60,
    participatingTeamIds:
      session && sessionTeamIds.length > 0 ? sessionTeamIds : teams.map((t) => t.id),
  };
}

export function AuctionConfigWorkspace({
  tournaments,
  selectedTournamentId,
  sessions,
  selectedSessionId,
  teams,
  pool,
  eligible,
  isTournamentAdmin,
}: AuctionConfigWorkspaceProps) {
  const router = useRouter();
  const activeSession = React.useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [creatingNew, setCreatingNew] = React.useState(sessions.length === 0);

  const [cfg, setCfg] = React.useState(() => buildConfigDraft(activeSession, teams));
  const lastSavedIdRef = React.useRef<string | null>(null);

  // Keep draft form & mode synced when switching tournaments or sessions
  React.useEffect(() => {
    const shouldCreate = !activeSession;
    setCreatingNew(shouldCreate);
    setCfg(buildConfigDraft(activeSession, teams));
    if (lastSavedIdRef.current && lastSavedIdRef.current === selectedSessionId) {
      lastSavedIdRef.current = null;
      return;
    }
    setFeedback(null);
  }, [selectedTournamentId, selectedSessionId, activeSession, teams]);

  const [lotPriceDraft, setLotPriceDraft] = React.useState<Record<string, string>>({});
  const [lotSetDraft, setLotSetDraft] = React.useState<Record<string, string>>({});
  const [addSetName, setAddSetName] = React.useState("Pool A");
  const [poolFilter, setPoolFilter] = React.useState<string>("__ALL__");

  // 3-Pool Bulk Builder state
  const [showPoolBuilder, setShowPoolBuilder] = React.useState(false);
  const [poolDefs, setPoolDefs] = React.useState<Array<{ id: string; name: string; basePriceINR: string }>>([
    { id: "pool-1", name: "Pool A", basePriceINR: "200000" },
    { id: "pool-2", name: "Pool B", basePriceINR: "100000" },
    { id: "pool-3", name: "Pool C", basePriceINR: "50000" },
  ]);
  const [playerPoolMap, setPlayerPoolMap] = React.useState<Record<string, string>>({});

  // Reset pool filter when switching session
  React.useEffect(() => {
    setPoolFilter("__ALL__");
    setPlayerPoolMap({});
  }, [selectedSessionId]);

  const poolSummaries = React.useMemo(() => {
    const map = new Map<
      string,
      { setName: string; total: number; pending: number; bidding: number; sold: number; unsold: number }
    >();
    for (const lot of pool) {
      const key = lot.setName || "General";
      const cur = map.get(key) ?? {
        setName: key,
        total: 0,
        pending: 0,
        bidding: 0,
        sold: 0,
        unsold: 0,
      };
      cur.total += 1;
      if (lot.status === "pending") cur.pending += 1;
      else if (lot.status === "bidding") cur.bidding += 1;
      else if (lot.status === "sold") cur.sold += 1;
      else if (lot.status === "unsold") cur.unsold += 1;
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [pool]);

  const filteredPool = React.useMemo(
    () =>
      poolFilter === "__ALL__"
        ? pool
        : pool.filter((lot) => (lot.setName || "General") === poolFilter),
    [pool, poolFilter]
  );

  const handleSplitEvenly = () => {
    const validPools = poolDefs.filter((p) => p.name.trim().length > 0);
    if (validPools.length === 0 || eligible.length === 0) return;
    const nextMap: Record<string, string> = {};
    eligible.forEach((row, idx) => {
      const target = validPools[idx % validPools.length];
      if (target) nextMap[row.registrationId] = target.id;
    });
    setPlayerPoolMap(nextMap);
  };

  const handleBulkAssignPools = async () => {
    if (!activeSession) return;
    setFeedback(null);
    const items: Array<{ registrationId: string; setName: string; basePricePaise: number }> = [];
    try {
      for (const [registrationId, poolDefId] of Object.entries(playerPoolMap)) {
        const def = poolDefs.find((p) => p.id === poolDefId);
        if (!def || !def.name.trim()) continue;
        items.push({
          registrationId,
          setName: def.name.trim(),
          basePricePaise: parseINRToPaise(def.basePriceINR || "0"),
        });
      }
    } catch (err) {
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid pool base price." });
      return;
    }

    if (items.length === 0) {
      setFeedback({ type: "err", msg: "Assign at least one player to a pool (or click Split Evenly)." });
      return;
    }

    setBusy("bulk-pools");
    const res = await bulkAssignPlayersToPoolsAction({
      auctionSessionId: activeSession.id,
      items,
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Failed to create pools." });
      return;
    }
    const added = res.data?.added ?? 0;
    const skipped = res.data?.skipped ?? 0;
    setPlayerPoolMap({});
    setShowPoolBuilder(false);
    setFeedback({
      type: "ok",
      msg: `Added ${added} player${added === 1 ? "" : "s"} across your pools${skipped > 0 ? ` (${skipped} already in pool)` : ""}. You can now click Start Pool below!`,
    });
    router.refresh();
  };

  const handleStartPool = async (setName: string) => {
    if (!activeSession) return;
    setFeedback(null);
    setBusy(`start-pool-${setName}`);
    const res = await startAuctionPoolAction({
      sessionId: activeSession.id,
      setName,
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Could not start pool." });
      return;
    }
    const poolQuery = setName === "__ALL__" ? "" : `?pool=${encodeURIComponent(setName)}`;
    router.push(`/auctions/${activeSession.id}${poolQuery}`);
  };

  const toggleTeam = (teamId: string) => {
    setCfg((prev) => ({
      ...prev,
      participatingTeamIds: prev.participatingTeamIds.includes(teamId)
        ? prev.participatingTeamIds.filter((id) => id !== teamId)
        : [...prev.participatingTeamIds, teamId],
    }));
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournamentId) return;
    setFeedback(null);
    try {
      const initialPursePaise = parseINRToPaise(cfg.initialPurseINR);
      const fixedBidIncrementPaise = parseINRToPaise(cfg.fixedIncrementINR);
      const validTeamIds = new Set(teams.map((t) => t.id));
      const cleanTeamIds = cfg.participatingTeamIds.filter((id) => validTeamIds.has(id));
      setBusy("cfg");
      const res = await upsertAuctionConfigAction({
        auctionSessionId: creatingNew ? null : activeSession?.id ?? null,
        tournamentId: selectedTournamentId,
        name: cfg.name,
        description: cfg.description,
        scheduledStartAt: cfg.scheduledStartAt,
        initialPursePaise,
        fixedBidIncrementPaise,
        minSquadSize: Number(cfg.minSquadSize),
        maxSquadSize: Number(cfg.maxSquadSize),
        timerSeconds: Number(cfg.timerSeconds),
        antiSnipeExtendSeconds: Number(cfg.antiSnipeExtendSeconds),
        participatingTeamIds: cleanTeamIds,
      });
      setBusy(null);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Failed to save configuration." });
        return;
      }
      const savedId = res.data?.id;
      const wasCreating = creatingNew;
      setCreatingNew(false);
      setFeedback({
        type: "ok",
        msg: wasCreating
          ? "New auction session created! Add players to the pool or enter the live room."
          : "Auction session configuration saved.",
      });
      if (savedId && savedId !== selectedSessionId) {
        lastSavedIdRef.current = savedId;
        router.push(`/auctions?tournament=${selectedTournamentId}&session=${savedId}`);
      } else {
        router.refresh();
      }
    } catch (err) {
      setBusy(null);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR amount." });
    }
  };

  const handleAddEligible = async (row: EligibleApprovedPlayerRow) => {
    if (!activeSession) return;
    setFeedback(null);
    setBusy(`add-${row.registrationId}`);
    const res = await addPoolPlayerAction({
      auctionSessionId: activeSession.id,
      registrationId: row.registrationId,
      basePricePaise: row.approvedBasePricePaise,
      setName: addSetName || "General",
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Failed to add player." });
      return;
    }
    setFeedback({ type: "ok", msg: `Added ${row.fullName} to auction pool.` });
    router.refresh();
  };

  const handleUpdateLot = async (lot: AuctionPoolPlayerRow) => {
    setFeedback(null);
    try {
      const basePricePaise = parseINRToPaise(
        lotPriceDraft[lot.id] ?? String(lot.basePricePaise / 100)
      );
      const setName = lotSetDraft[lot.id] ?? lot.setName;
      setBusy(`upd-${lot.id}`);
      const res = await updatePoolLotAction({
        auctionPlayerId: lot.id,
        basePricePaise,
        setName,
      });
      setBusy(null);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Failed to update lot." });
        return;
      }
      setFeedback({ type: "ok", msg: `Updated base price & set for ${lot.fullName}.` });
      router.refresh();
    } catch (err) {
      setBusy(null);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR base price." });
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Room Launch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-[#0a1628] px-5 py-3.5 text-xs text-slate-200">
        <div>
          <span className="font-semibold text-emerald-400">
            {isTournamentAdmin ? "Live Auction Engine Ready:" : "Live Auction:"}
          </span>{" "}
          {isTournamentAdmin
            ? "Configure rules and approved player pools below, or launch the real-time bidding room."
            : "Watch live bidding, team purses, and player results in real time."}
        </div>
        {activeSession ? (
          <Link
            href={`/auctions/${activeSession.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-bold text-[#060e1a] transition-colors hover:bg-emerald-400"
          >
            <Gavel className="h-3.5 w-3.5" />
            {isTournamentAdmin ? "Enter Live Auction Room" : "Watch Live Auction"}
          </Link>
        ) : null}
      </div>

      {/* Tournament & Session Selectors */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {tournaments.length > 0 ? (
            <select
              aria-label="Tournament"
              value={selectedTournamentId}
              onChange={(e) => router.push(`/auctions?tournament=${e.target.value}`)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
            >
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.season_label})
                </option>
              ))}
            </select>
          ) : null}

          {sessions.length > 0 ? (
            <select
              aria-label="Auction session"
              value={selectedSessionId}
              onChange={(e) =>
                router.push(`/auctions?tournament=${selectedTournamentId}&session=${e.target.value}`)
              }
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.poolCount} lots)
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {isTournamentAdmin && selectedTournamentId ? (
          <Button
            size="sm"
            onClick={() => {
              setCreatingNew(true);
              setCfg({
                name: "",
                description: "",
                scheduledStartAt: "",
                initialPurseINR: "10000000",
                fixedIncrementINR: "25000",
                minSquadSize: 11,
                maxSquadSize: 18,
                timerSeconds: 60,
                antiSnipeExtendSeconds: 60,
                participatingTeamIds: teams.map((t) => t.id),
              });
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Auction Session
          </Button>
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

      {!selectedTournamentId ? (
        <EmptyState
          icon={Gavel}
          title="No tournaments available"
          description="Create a tournament and register teams first before configuring independent auction sessions."
          actionLabel="Open Tournaments"
          actionHref="/tournaments"
        />
      ) : (
        <>
          {/* Auction Configuration Form (Admin only) */}
          {isTournamentAdmin ? (
            <Card>
            <CardHeader>
              <CardTitle>
                {creatingNew ? "Create Independent Auction Session" : `Configure: ${activeSession?.name}`}
              </CardTitle>
              <CardDescription>
                All INR monetary settings are stored as integer paise. Every tournament supports independent sessions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveConfig} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Session Name</label>
                    <input required disabled={!isTournamentAdmin} value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} placeholder="MPL 2026 Mega Auction" className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Scheduled Start</label>
                    <input type="datetime-local" disabled={!isTournamentAdmin} value={cfg.scheduledStartAt} onChange={(e) => setCfg({ ...cfg, scheduledStartAt: e.target.value })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Initial Team Purse (INR ₹)</label>
                    <input required disabled={!isTournamentAdmin} value={cfg.initialPurseINR} onChange={(e) => setCfg({ ...cfg, initialPurseINR: e.target.value })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Fixed Bid Increment (INR ₹)</label>
                    <input required disabled={!isTournamentAdmin} value={cfg.fixedIncrementINR} onChange={(e) => setCfg({ ...cfg, fixedIncrementINR: e.target.value })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Auction Timer (seconds)</label>
                    <input type="number" min={5} max={300} required disabled={!isTournamentAdmin} value={cfg.timerSeconds} onChange={(e) => setCfg({ ...cfg, timerSeconds: Number(e.target.value) })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Min Squad Size</label>
                    <input type="number" min={1} max={25} required disabled={!isTournamentAdmin} value={cfg.minSquadSize} onChange={(e) => setCfg({ ...cfg, minSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Max Squad Size</label>
                    <input type="number" min={1} max={30} required disabled={!isTournamentAdmin} value={cfg.maxSquadSize} onChange={(e) => setCfg({ ...cfg, maxSquadSize: Number(e.target.value) })} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Anti-Snipe Extension (s)</label>
                    <input type="number" min={0} max={60} disabled={!isTournamentAdmin} value={cfg.antiSnipeExtendSeconds} onChange={(e) => setCfg({ ...cfg, antiSnipeExtendSeconds: Number(e.target.value) })} className={INPUT_CLASS} />
                  </div>
                </div>

                {/* Participating Teams */}
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Participating Teams ({cfg.participatingTeamIds.length} selected)
                  </p>
                  {teams.length === 0 ? (
                    <p className="text-xs text-slate-500">No teams registered in this tournament yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {teams.map((t) => {
                        const checked = cfg.participatingTeamIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={!isTournamentAdmin}
                            onClick={() => toggleTeam(t.id)}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors ${
                              checked
                                ? "bg-emerald-600 text-white ring-emerald-700"
                                : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            <span>{t.shortCode}</span>
                            <span className="opacity-80">· {t.teamName}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {isTournamentAdmin ? (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    {feedback?.type === "err" ? (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                        {feedback.msg}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      {creatingNew && activeSession ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCreatingNew(false);
                            setCfg(buildConfigDraft(activeSession, teams));
                          }}
                        >
                          Cancel
                        </Button>
                      ) : null}
                      <Button type="submit" size="sm" disabled={busy === "cfg"}>
                        {busy === "cfg" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : creatingNew ? <Plus className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                        {creatingNew ? "Create Auction Session" : "Save Configuration"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </form>
            </CardContent>
          </Card>
          ) : !activeSession ? (
            <EmptyState
              icon={Gavel}
              title="No auction session scheduled yet"
              description="Check back once the organizer creates an auction session for this tournament."
            />
          ) : null}

          {/* Pools & Start Controls + 3-Pool Bulk Builder */}
          {activeSession && !creatingNew ? (
            <Card className="border-emerald-200/80">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-emerald-600" />
                    Pools &amp; Start Controls
                  </CardTitle>
                  <CardDescription>
                    Create all 3 pools (Pool A, Pool B, Pool C) in one step and start any pool directly in the live auction room.
                  </CardDescription>
                </div>
                {isTournamentAdmin ? (
                  <Button
                    size="sm"
                    variant={showPoolBuilder ? "outline" : "primary"}
                    onClick={() => setShowPoolBuilder((v) => !v)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {showPoolBuilder ? "Close 3-Pool Setup" : "Setup All 3 Pools"}
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Active Pools Summary Cards with Start Pool button */}
                {poolSummaries.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
                    No pools created yet. Click <strong>Setup All 3 Pools</strong> to create Pool A, Pool B, and Pool C together and assign players in one click.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {poolSummaries.map((ps) => {
                      const canStart = ps.pending > 0 || ps.unsold > 0 || ps.bidding > 0;
                      return (
                        <div
                          key={ps.setName}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-slate-900">{ps.setName}</span>
                              <Badge variant={ps.bidding > 0 ? "live" : "navy"}>
                                {ps.bidding > 0 ? "Live" : `${ps.total} lots`}
                              </Badge>
                            </div>
                            <p className="mt-1.5 text-[11px] text-slate-600">
                              Pending: <strong>{ps.pending}</strong> · Sold: <strong className="text-emerald-700">{ps.sold}</strong> · Unsold: <strong>{ps.unsold}</strong>
                            </p>
                          </div>
                          {isTournamentAdmin ? (
                            <Button
                              size="sm"
                              disabled={!canStart || busy !== null || activeSession.status === "completed"}
                              onClick={() => handleStartPool(ps.setName)}
                              className="w-full"
                            >
                              {busy === `start-pool-${ps.setName}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                              {ps.bidding > 0 ? `Open ${ps.setName}` : `Start ${ps.setName}`}
                            </Button>
                          ) : (
                            <Link
                              href={`/auctions/${activeSession.id}?pool=${encodeURIComponent(ps.setName)}`}
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0a1628] text-xs font-semibold text-white hover:bg-[#11223d]"
                            >
                              Watch {ps.setName}
                            </Link>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 3-Pool Bulk Builder Drawer */}
                {isTournamentAdmin && showPoolBuilder ? (
                  <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">Configure Pools &amp; Default Base Prices</p>
                        <p className="text-[11px] text-slate-600">All 3 pools are created together in this session.</p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPoolDefs((prev) => [
                              ...prev,
                              {
                                id: `pool-${Date.now()}`,
                                name: `Pool ${String.fromCharCode(65 + prev.length)}`,
                                basePriceINR: "50000",
                              },
                            ])
                          }
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Pool
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="navy"
                          disabled={eligible.length === 0}
                          onClick={handleSplitEvenly}
                        >
                          Split Evenly ({eligible.length})
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {poolDefs.map((def, idx) => (
                        <div key={def.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold uppercase text-emerald-700">Pool {idx + 1}</span>
                            {poolDefs.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPoolDefs((prev) => prev.filter((p) => p.id !== def.id));
                                  setPlayerPoolMap((prev) => {
                                    const copy = { ...prev };
                                    for (const [k, v] of Object.entries(copy)) {
                                      if (v === def.id) delete copy[k];
                                    }
                                    return copy;
                                  });
                                }}
                                className="text-slate-400 hover:text-rose-600"
                                aria-label={`Remove ${def.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                          <input
                            value={def.name}
                            onChange={(e) =>
                              setPoolDefs((prev) =>
                                prev.map((p) => (p.id === def.id ? { ...p, name: e.target.value } : p))
                              )
                            }
                            placeholder="Pool A"
                            className={INPUT_CLASS}
                          />
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                              Base Price (₹)
                            </label>
                            <input
                              value={def.basePriceINR}
                              onChange={(e) =>
                                setPoolDefs((prev) =>
                                  prev.map((p) =>
                                    p.id === def.id ? { ...p, basePriceINR: e.target.value } : p
                                  )
                                )
                              }
                              placeholder="100000"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Eligible Players Assignment Matrix */}
                    <div className="rounded-lg border border-slate-200 bg-white">
                      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-[11px] font-semibold text-slate-600">
                        <span>Assign Approved Players to Pools</span>
                        <span>{Object.keys(playerPoolMap).length} / {eligible.length} selected</span>
                      </div>
                      {eligible.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500">
                          No unassigned approved players left. Approve more players in the tournament&apos;s Registrations tab first.
                        </p>
                      ) : (
                        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
                          {eligible.map((row) => {
                            const assigned = playerPoolMap[row.registrationId] ?? "";
                            return (
                              <li
                                key={row.registrationId}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">{row.fullName}</p>
                                  <p className="text-[10px] capitalize text-slate-500">
                                    {row.specialization.replaceAll("_", " ")} · {row.playerCode}
                                  </p>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {poolDefs.map((def) => {
                                    const active = assigned === def.id;
                                    return (
                                      <button
                                        key={def.id}
                                        type="button"
                                        onClick={() =>
                                          setPlayerPoolMap((prev) => {
                                            const copy = { ...prev };
                                            if (active) delete copy[row.registrationId];
                                            else copy[row.registrationId] = def.id;
                                            return copy;
                                          })
                                        }
                                        className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-bold ring-1 transition-colors ${
                                          active
                                            ? "bg-emerald-600 text-white ring-emerald-700"
                                            : "bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100"
                                        }`}
                                      >
                                        {def.name || "Pool"}
                                      </button>
                                    );
                                  })}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPlayerPoolMap({})}
                      >
                        Clear Selection
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy === "bulk-pools" || Object.keys(playerPoolMap).length === 0}
                        onClick={handleBulkAssignPools}
                      >
                        {busy === "bulk-pools" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Layers className="h-3.5 w-3.5" />
                        )}
                        Create Pools &amp; Add Players ({Object.keys(playerPoolMap).length})
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Auction Player Pool (Approved Registrations Only) */}
          {activeSession && !creatingNew ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              {/* Configured Pool */}
              <Card className="xl:col-span-2">
                <CardHeader className="space-y-3">
                  <div>
                    <CardTitle>Auction Player Pool ({filteredPool.length} lots)</CardTitle>
                    <CardDescription>
                      Displays player details, photographs, roles, and individual editable INR base prices.
                    </CardDescription>
                  </div>
                  {poolSummaries.length > 1 ? (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPoolFilter("__ALL__")}
                        className={`rounded-full px-3 py-1 text-[11px] font-bold ring-1 transition-colors ${
                          poolFilter === "__ALL__"
                            ? "bg-[#0a1628] text-white ring-[#0a1628]"
                            : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        All Pools ({pool.length})
                      </button>
                      {poolSummaries.map((ps) => (
                        <button
                          key={ps.setName}
                          type="button"
                          onClick={() => setPoolFilter(ps.setName)}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold ring-1 transition-colors ${
                            poolFilter === ps.setName
                              ? "bg-emerald-600 text-white ring-emerald-700"
                              : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          {ps.setName} ({ps.total})
                        </button>
                      ))}
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent>
                  {filteredPool.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No players added to this auction pool yet. Use Setup All 3 Pools above or add players from the right panel.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {filteredPool.map((lot) => (
                        <div
                          key={lot.id}
                          className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3.5"
                        >
                          <div className="flex items-start gap-3">
                            {lot.avatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={lot.avatarUrl}
                                alt={lot.fullName}
                                className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-slate-200"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0a1628] text-emerald-400">
                                <User className="h-6 w-6" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-semibold text-emerald-700">
                                  Lot #{lot.lotNumber} · {lot.setName} · {lot.playerCode}
                                </span>
                                <Badge variant={lot.status === "sold" ? "success" : "navy"}>
                                  {lot.status}
                                </Badge>
                              </div>
                              <p className="truncate text-sm font-bold text-slate-900">{lot.fullName}</p>
                              <p className="text-[11px] capitalize text-slate-500">
                                {lot.specialization.replaceAll("_", " ")} ·{" "}
                                {lot.battingStyle.replaceAll("_", " ")}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-xs">
                            <span className="text-slate-500">Base Price:</span>
                            <span className="tabular-nums font-bold text-[#0a1628]">
                              {formatINR(lot.basePricePaise)}
                            </span>
                          </div>

                          {isTournamentAdmin && (lot.status === "pending" || lot.status === "unsold") ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                aria-label={`Base price for ${lot.fullName}`}
                                value={lotPriceDraft[lot.id] ?? String(lot.basePricePaise / 100)}
                                onChange={(e) =>
                                  setLotPriceDraft((p) => ({ ...p, [lot.id]: e.target.value }))
                                }
                                className="h-7 w-24 rounded border border-slate-300 bg-white px-2 text-[11px]"
                              />
                              <input
                                aria-label={`Set name for ${lot.fullName}`}
                                value={lotSetDraft[lot.id] ?? lot.setName}
                                onChange={(e) =>
                                  setLotSetDraft((p) => ({ ...p, [lot.id]: e.target.value }))
                                }
                                className="h-7 flex-1 rounded border border-slate-300 bg-white px-2 text-[11px]"
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy === `upd-${lot.id}`}
                                onClick={() => handleUpdateLot(lot)}
                              >
                                Save
                              </Button>
                              <button
                                type="button"
                                aria-label={`Remove ${lot.fullName}`}
                                onClick={() => {
                                  setBusy(`del-${lot.id}`);
                                  removePendingPoolLotAction(lot.id).then((res) => {
                                    setBusy(null);
                                    if (!res.success) {
                                      setFeedback({ type: "err", msg: res.error ?? "Delete failed." });
                                      return;
                                    }
                                    router.refresh();
                                  });
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Eligible Approved Registrations */}
              <Card>
                <CardHeader>
                  <CardTitle>Eligible Approved Players ({eligible.length})</CardTitle>
                  <CardDescription>
                    Only players with <Badge variant="success">Approved</Badge> registrations can enter this auction pool.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {isTournamentAdmin ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Target Auction Set
                      </label>
                      <input
                        value={addSetName}
                        onChange={(e) => setAddSetName(e.target.value)}
                        placeholder="Marquee / Batsmen / Bowlers"
                        className={INPUT_CLASS}
                      />
                    </div>
                  ) : null}

                  {eligible.length === 0 ? (
                    <p className="py-4 text-xs text-slate-500">
                      All approved players are already in this auction pool (or none are approved yet).
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {eligible.map((row) => (
                        <li key={row.registrationId} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {row.fullName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {row.specialization.replaceAll("_", " ")} ·{" "}
                              {formatINR(row.approvedBasePricePaise)}
                            </p>
                          </div>
                          {isTournamentAdmin ? (
                            <Button
                              size="sm"
                              disabled={busy === `add-${row.registrationId}`}
                              onClick={() => handleAddEligible(row)}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
