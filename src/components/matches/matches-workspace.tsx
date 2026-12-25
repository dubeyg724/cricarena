"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Loader2,
  MapPin,
  Plus,
  Radio,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { BottomSheet } from "@/components/matches/bottom-sheet";
import { TeamAvatar } from "@/components/matches/team-avatar";
import type { MatchListItem } from "@/domain/repositories/scoring.repository";
import type { TournamentTeamSummary } from "@/domain/repositories/teams.repository";
import type { MatchStage, Tournament } from "@/domain/types/database";
import { createMatchAction } from "@/app/actions/phase5.actions";
import { formatDateTime } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

interface MatchesWorkspaceProps {
  tournaments: Tournament[];
  selectedTournamentId: string;
  teams: TournamentTeamSummary[];
  matches: MatchListItem[];
  isAdmin: boolean;
}

export function MatchesWorkspace({
  tournaments,
  selectedTournamentId,
  teams,
  matches,
  isAdmin,
}: MatchesWorkspaceProps) {
  const router = useRouter();
  const [showCreate, setShowCreate] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<"all" | "live" | "upcoming" | "completed">("all");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [form, setForm] = React.useState({
    matchNumber: matches.length + 1,
    stage: "league" as MatchStage,
    title: "",
    homeTeamId: teams[0]?.id ?? "",
    awayTeamId: teams[1]?.id ?? "",
    venue: "",
    city: "",
    scheduledAt: "",
    oversPerInnings: 20,
    ballsPerOver: 6,
    superOverEnabled: true,
    umpire1: "",
    umpire2: "",
    thirdUmpire: "",
    matchReferee: "",
  });

  React.useEffect(() => {
    setForm((prev) => ({
      ...prev,
      matchNumber: matches.length + 1,
      homeTeamId: teams.some((t) => t.id === prev.homeTeamId) ? prev.homeTeamId : teams[0]?.id ?? "",
      awayTeamId: teams.some((t) => t.id === prev.awayTeamId) ? prev.awayTeamId : teams[1]?.id ?? "",
    }));
  }, [matches.length, teams]);

  const filteredMatches = React.useMemo(() => {
    if (statusFilter === "all") return matches;
    if (statusFilter === "live") {
      return matches.filter((m) => m.status === "live" || m.status === "super_over" || m.status === "innings_break");
    }
    if (statusFilter === "upcoming") {
      return matches.filter((m) => m.status === "scheduled" || m.status === "toss_done");
    }
    return matches.filter((m) => ["completed", "tied", "no_result", "abandoned"].includes(m.status));
  }, [matches, statusFilter]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    const res = await createMatchAction({
      tournamentId: selectedTournamentId,
      ...form,
      matchNumber: Number(form.matchNumber),
      oversPerInnings: Number(form.oversPerInnings),
      ballsPerOver: Number(form.ballsPerOver),
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Could not schedule match." });
      return;
    }
    setFeedback({ type: "ok", msg: "Match scheduled!" });
    setShowCreate(false);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {/* Mobile-first Filter Bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {tournaments.length > 0 ? (
          <select
            aria-label="Tournament"
            value={selectedTournamentId}
            onChange={(e) => router.push(`/matches?tournament=${e.target.value}`)}
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 sm:w-auto sm:min-w-[240px]"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.season_label})
              </option>
            ))}
          </select>
        ) : <span />}

        {isAdmin && selectedTournamentId && teams.length >= 2 ? (
          <Button
            size="lg"
            onClick={() => setShowCreate(true)}
            className="h-11 w-full rounded-xl text-sm font-bold sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            Schedule Match
          </Button>
        ) : null}
      </div>

      {/* Status Filter Pills */}
      {matches.length > 0 ? (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[
            { key: "all", label: `All (${matches.length})` },
            { key: "live", label: "Live" },
            { key: "upcoming", label: "Upcoming" },
            { key: "completed", label: "Completed" },
          ].map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key as typeof statusFilter)}
                className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-bold transition-colors ${
                  active
                    ? "bg-[#0a1628] text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {feedback ? (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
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

      {/* Match Cards */}
      {matches.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No matches scheduled yet"
          description="Schedule fixtures with at least 2 tournament teams to launch mobile-first live scoring and auto-generated scorecards."
        />
      ) : filteredMatches.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No matches in this filter"
          description="Switch the filter above to see other fixtures."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredMatches.map((m) => {
            const isLive = m.status === "live" || m.status === "super_over";
            const isCompleted = ["completed", "tied", "no_result", "abandoned"].includes(m.status);
            return (
              <Link
                key={m.id}
                href={`/matches/${m.id}`}
                className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:border-emerald-300 hover:shadow-md active:scale-[0.99]"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Match #{m.matchNumber} · {m.stage.replaceAll("_", " ")} · {m.oversPerInnings} ov
                    </span>
                    <Badge
                      variant={isLive ? "live" : isCompleted ? "success" : "navy"}
                      className="uppercase"
                    >
                      {isLive ? (
                        <span className="inline-flex items-center gap-1">
                          <Radio className="h-3 w-3" />
                          Live
                        </span>
                      ) : (
                        m.status.replaceAll("_", " ")
                      )}
                    </Badge>
                  </div>

                  {/* Teams Row */}
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <TeamAvatar
                        name={m.homeTeamName}
                        code={m.homeTeamCode}
                        logoUrl={m.homeTeamLogoUrl}
                        color={m.homeTeamColor}
                        size="sm"
                      />
                      <span className="truncate text-sm font-bold text-slate-900">
                        {m.homeTeamName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <TeamAvatar
                        name={m.awayTeamName}
                        code={m.awayTeamCode}
                        logoUrl={m.awayTeamLogoUrl}
                        color={m.awayTeamColor}
                        size="sm"
                      />
                      <span className="truncate text-sm font-bold text-slate-900">
                        {m.awayTeamName}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 border-t border-slate-100 pt-2.5">
                  {m.resultSummary ? (
                    <p className="mb-2 text-xs font-bold text-emerald-700">{m.resultSummary}</p>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{m.venue ?? "Venue TBD"}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-emerald-700 inline-flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                      {m.scheduledAt && !isLive && !isCompleted ? formatDateTime(m.scheduledAt) : "Match Centre"}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Schedule Match Bottom Sheet */}
      <BottomSheet
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Schedule Match"
        subtitle="Select teams, venue, overs, and match officials"
        maxWidthClass="sm:max-w-lg"
      >
        <form onSubmit={handleSchedule} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Match #</label>
              <input
                type="number"
                min={1}
                required
                value={form.matchNumber}
                onChange={(e) => setForm({ ...form, matchNumber: Number(e.target.value) })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Overs</label>
              <input
                type="number"
                min={1}
                max={90}
                required
                value={form.oversPerInnings}
                onChange={(e) => setForm({ ...form, oversPerInnings: Number(e.target.value) })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Home Team</label>
              <select
                value={form.homeTeamId}
                onChange={(e) => setForm({ ...form, homeTeamId: e.target.value })}
                className={INPUT_CLASS}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Away Team</label>
              <select
                value={form.awayTeamId}
                onChange={(e) => setForm({ ...form, awayTeamId: e.target.value })}
                className={INPUT_CLASS}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Stage</label>
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value as MatchStage })}
                className={INPUT_CLASS}
              >
                <option value="league">League</option>
                <option value="qualifier_1">Qualifier 1</option>
                <option value="eliminator">Eliminator</option>
                <option value="qualifier_2">Qualifier 2</option>
                <option value="semi_final">Semi-Final</option>
                <option value="final">Final</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Date &amp; Time</label>
              <input
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Venue</label>
            <input
              value={form.venue}
              onChange={(e) => setForm({ ...form, venue: e.target.value })}
              placeholder="Stadium or ground name"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Umpire 1</label>
              <input
                value={form.umpire1}
                onChange={(e) => setForm({ ...form, umpire1: e.target.value })}
                placeholder="On-field"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Umpire 2</label>
              <input
                value={form.umpire2}
                onChange={(e) => setForm({ ...form, umpire2: e.target.value })}
                placeholder="Square leg"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Referee</label>
              <input
                value={form.matchReferee}
                onChange={(e) => setForm({ ...form, matchReferee: e.target.value })}
                placeholder="Optional"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="pt-2">
            <Button type="submit" size="lg" className="h-12 w-full font-bold" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Schedule Fixture
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
