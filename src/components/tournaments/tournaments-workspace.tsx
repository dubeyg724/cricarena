"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { Season, Tournament, TournamentFormat, TournamentStatus } from "@/domain/types/database";
import { createSeasonAction, createTournamentActionV2 } from "@/app/actions/phase2.actions";
import { formatDate } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

interface TournamentsWorkspaceProps {
  seasons: Season[];
  tournaments: Tournament[];
  canCreate: boolean;
}

export function TournamentsWorkspace({
  seasons,
  tournaments,
  canCreate,
}: TournamentsWorkspaceProps) {
  const router = useRouter();
  const [seasonFilter, setSeasonFilter] = React.useState<string>("all");
  const [showCreateTournament, setShowCreateTournament] = React.useState(false);
  const [showCreateSeason, setShowCreateSeason] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [seasonForm, setSeasonForm] = React.useState({
    name: "",
    year: new Date().getFullYear(),
    startDate: "",
    endDate: "",
    isActive: true,
  });

  const [tForm, setTForm] = React.useState<{
    seasonId: string;
    name: string;
    shortName: string;
    seasonLabel: string;
    format: TournamentFormat;
    oversPerInnings: number;
    status: TournamentStatus;
    city: string;
    venueSummary: string;
    startDate: string;
    endDate: string;
    isPublished: boolean;
  }>({
    seasonId: seasons[0]?.id ?? "",
    name: "",
    shortName: "",
    seasonLabel: `Season 1 · ${new Date().getFullYear()}`,
    format: "t20",
    oversPerInnings: 20,
    status: "registration_open",
    city: "",
    venueSummary: "",
    startDate: "",
    endDate: "",
    isPublished: true,
  });

  const filtered = React.useMemo(() => {
    if (seasonFilter === "all") return tournaments;
    return tournaments.filter((t) => t.season_id === seasonFilter);
  }, [tournaments, seasonFilter]);

  const handleCreateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    const res = await createSeasonAction(seasonForm);
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Could not create season." });
      return;
    }
    setFeedback({ type: "ok", msg: `Season "${res.data?.name}" created.` });
    setSeasonForm({ name: "", year: new Date().getFullYear(), startDate: "", endDate: "", isActive: true });
    setShowCreateSeason(false);
    router.refresh();
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    const res = await createTournamentActionV2({
      ...tForm,
      seasonId: tForm.seasonId || null,
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Could not create tournament." });
      return;
    }
    setFeedback({ type: "ok", msg: `Tournament "${res.data?.name}" created.` });
    setShowCreateTournament(false);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSeasonFilter("all")}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              seasonFilter === "all"
                ? "bg-[#0a1628] text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            All Seasons ({tournaments.length})
          </button>
          {seasons.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSeasonFilter(s.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                seasonFilter === s.id
                  ? "bg-[#0a1628] text-white"
                  : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        {canCreate ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setShowCreateSeason((v) => !v);
                setShowCreateTournament(false);
              }}
            >
              <Calendar className="h-3.5 w-3.5" />
              New Season
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setShowCreateTournament((v) => !v);
                setShowCreateSeason(false);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              New Tournament
            </Button>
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
          <span>{feedback.msg}</span>
        </div>
      ) : null}

      {/* Create Season Panel */}
      {showCreateSeason ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle>Create Season</CardTitle>
            <CardDescription>Group tournaments across years or competitive cycles</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateSeason} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Season name</label>
                <input
                  required
                  value={seasonForm.name}
                  onChange={(e) => setSeasonForm({ ...seasonForm, name: e.target.value })}
                  placeholder="2027 Cricket Season"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Year</label>
                <input
                  type="number"
                  required
                  min={1900}
                  max={2150}
                  value={seasonForm.year}
                  onChange={(e) => setSeasonForm({ ...seasonForm, year: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={busy} className="w-full" size="sm">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Save Season
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Create Tournament Panel */}
      {showCreateTournament ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle>Create Tournament</CardTitle>
            <CardDescription>
              Default tournament settings are auto-created and customizable after creation
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateTournament} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Tournament name</label>
                <input
                  required
                  value={tForm.name}
                  onChange={(e) => setTForm({ ...tForm, name: e.target.value })}
                  placeholder="Bengaluru Cup 2026"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Short name</label>
                <input
                  required
                  value={tForm.shortName}
                  onChange={(e) => setTForm({ ...tForm, shortName: e.target.value })}
                  placeholder="BC 2026"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Season</label>
                <select
                  value={tForm.seasonId}
                  onChange={(e) => setTForm({ ...tForm, seasonId: e.target.value })}
                  className={INPUT_CLASS}
                >
                  <option value="">No linked season</option>
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.year})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Season label</label>
                <input
                  required
                  value={tForm.seasonLabel}
                  onChange={(e) => setTForm({ ...tForm, seasonLabel: e.target.value })}
                  placeholder="Season 3 · 2026"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Format</label>
                <select
                  value={tForm.format}
                  onChange={(e) => {
                    const format = e.target.value as TournamentFormat;
                    const overs = format === "t10" ? 10 : format === "t20" ? 20 : format === "odi" ? 50 : tForm.oversPerInnings;
                    setTForm({ ...tForm, format, oversPerInnings: overs });
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="t10">T10</option>
                  <option value="t20">T20</option>
                  <option value="odi">ODI</option>
                  <option value="test">Test</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Overs / innings</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  required
                  value={tForm.oversPerInnings}
                  onChange={(e) => setTForm({ ...tForm, oversPerInnings: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Initial status</label>
                <select
                  value={tForm.status}
                  onChange={(e) => setTForm({ ...tForm, status: e.target.value as TournamentStatus })}
                  className={INPUT_CLASS}
                >
                  <option value="draft">Draft</option>
                  <option value="registration_open">Registration Open</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="live">Live</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">City</label>
                <input
                  value={tForm.city}
                  onChange={(e) => setTForm({ ...tForm, city: e.target.value })}
                  placeholder="Bengaluru"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Start date</label>
                <input
                  type="date"
                  value={tForm.startDate}
                  onChange={(e) => setTForm({ ...tForm, startDate: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  id="t-published"
                  type="checkbox"
                  checked={tForm.isPublished}
                  onChange={(e) => setTForm({ ...tForm, isPublished: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <label htmlFor="t-published" className="text-xs text-slate-700">
                  Publish tournament to Public Viewers
                </label>
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={busy} size="sm">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Create Tournament
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Tournament Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No tournaments found"
          description="Create your first tournament and season to configure purse rules, squad limits, and independent player registrations."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((t) => (
            <Card key={t.id} className="flex flex-col justify-between transition-shadow hover:shadow-md">
              <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle className="text-base">{t.name}</CardTitle>
                  <CardDescription>{t.season_label}</CardDescription>
                </div>
                <Badge
                  variant={
                    t.status === "live" || t.status === "registration_open"
                      ? "live"
                      : t.status === "completed"
                        ? "success"
                        : "navy"
                  }
                >
                  {t.status.replaceAll("_", " ")}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Format</span>
                  <span className="font-semibold text-slate-900">
                    {t.format.toUpperCase()} · {t.overs_per_innings} ov
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    {t.city ?? "TBD"}
                  </span>
                  <span>{formatDate(t.start_date)}</span>
                </div>
                <Link
                  href={`/tournaments/${t.id}`}
                  className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0a1628] text-xs font-medium text-white transition-colors hover:bg-[#11223d]"
                >
                  Manage Tournament &amp; Registrations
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
