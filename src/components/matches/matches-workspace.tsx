"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { MatchListItem } from "@/domain/repositories/scoring.repository";
import type { TournamentTeamSummary } from "@/domain/repositories/teams.repository";
import type { MatchStage, Tournament } from "@/domain/types/database";
import { createMatchAction } from "@/app/actions/phase5.actions";
import { formatDateTime } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tournaments.length > 0 ? (
          <select
            aria-label="Tournament"
            value={selectedTournamentId}
            onChange={(e) => router.push(`/matches?tournament=${e.target.value}`)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.season_label})
              </option>
            ))}
          </select>
        ) : <span />}

        {isAdmin && selectedTournamentId && teams.length >= 2 ? (
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            Schedule Match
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

      {showCreate ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle>Schedule Match &amp; Officials</CardTitle>
            <CardDescription>Select teams, venue, overs, and match officials</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSchedule} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Match #</label>
                <input type="number" min={1} required value={form.matchNumber} onChange={(e) => setForm({ ...form, matchNumber: Number(e.target.value) })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Home Team</label>
                <select value={form.homeTeamId} onChange={(e) => setForm({ ...form, homeTeamId: e.target.value })} className={INPUT_CLASS}>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.teamName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Away Team</label>
                <select value={form.awayTeamId} onChange={(e) => setForm({ ...form, awayTeamId: e.target.value })} className={INPUT_CLASS}>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.teamName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Stage</label>
                <select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value as MatchStage })} className={INPUT_CLASS}>
                  <option value="league">League</option>
                  <option value="qualifier_1">Qualifier 1</option>
                  <option value="eliminator">Eliminator</option>
                  <option value="qualifier_2">Qualifier 2</option>
                  <option value="semi_final">Semi-Final</option>
                  <option value="final">Final</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Venue</label>
                <input value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} placeholder="Wankhede Stadium" className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Date &amp; Time</label>
                <input type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Umpire 1</label>
                <input value={form.umpire1} onChange={(e) => setForm({ ...form, umpire1: e.target.value })} placeholder="On-field umpire" className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Umpire 2</label>
                <input value={form.umpire2} onChange={(e) => setForm({ ...form, umpire2: e.target.value })} placeholder="Square leg umpire" className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Match Referee</label>
                <input value={form.matchReferee} onChange={(e) => setForm({ ...form, matchReferee: e.target.value })} placeholder="Referee name" className={INPUT_CLASS} />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Schedule Fixture
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {matches.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No matches scheduled yet"
          description="Schedule fixtures with at least 2 tournament teams to launch the tablet-friendly live ball-by-ball scorer and auto-generated scorecards."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {matches.map((m) => (
            <Card key={m.id} className="transition-shadow hover:shadow-md">
              <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle className="text-base">
                    Match #{m.matchNumber} · {m.homeTeamCode} vs {m.awayTeamCode}
                  </CardTitle>
                  <CardDescription>
                    {m.homeTeamName} vs {m.awayTeamName} · {m.oversPerInnings} overs
                  </CardDescription>
                </div>
                <Badge
                  variant={
                    m.status === "live" || m.status === "super_over"
                      ? "live"
                      : m.status === "completed"
                        ? "success"
                        : "navy"
                  }
                >
                  {m.status.replaceAll("_", " ")}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    {m.venue ?? "Venue TBD"}
                  </span>
                  <span>{formatDateTime(m.scheduledAt)}</span>
                </div>
                {m.resultSummary ? (
                  <p className="font-semibold text-emerald-700">{m.resultSummary}</p>
                ) : null}
                <Link
                  href={`/matches/${m.id}`}
                  className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0a1628] text-xs font-medium text-white hover:bg-[#11223d]"
                >
                  Open Live Scorer &amp; Scorecard
                  <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
