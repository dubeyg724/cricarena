"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Plus,
  Search,
  Upload,
  UserPlus,
} from "lucide-react";
import { BulkAddPlayersModal } from "@/components/players/bulk-add-players-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { PlayerDirectoryEntry } from "@/domain/repositories/players.repository";
import type { BattingStyle, BowlingStyle, PlayerSpecialization } from "@/domain/types/database";
import { checkDuplicatesAction, createPlayerAction } from "@/app/actions/phase2.actions";
import { formatINRCompact, parseINRToPaise } from "@/lib/currency/inr";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

interface PlayersDirectoryProps {
  players: PlayerDirectoryEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
  initialSearch: string;
  initialSpec: string;
  canCreatePlayer: boolean;
  isSuperAdmin?: boolean;
}

export function PlayersDirectory({
  players,
  totalCount,
  page,
  pageSize,
  initialSearch,
  initialSpec,
  canCreatePlayer,
  isSuperAdmin = false,
}: PlayersDirectoryProps) {
  const router = useRouter();
  const [search, setSearch] = React.useState(initialSearch);
  const [specFilter, setSpecFilter] = React.useState<string>(initialSpec);
  const [showCreate, setShowCreate] = React.useState(false);
  const [showBulkAdd, setShowBulkAdd] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const navigateWithFilters = (nextPage: number, nextSearch: string, nextSpec: string) => {
    const sp = new URLSearchParams();
    if (nextPage > 1) sp.set("page", String(nextPage));
    if (nextSearch.trim()) sp.set("q", nextSearch.trim());
    if (nextSpec && nextSpec !== "all") sp.set("spec", nextSpec);
    const qs = sp.toString();
    router.push(qs ? `/players?${qs}` : "/players");
  };

  const [duplicates, setDuplicates] = React.useState<
    Array<{
      player_id: string;
      player_code: string;
      full_name: string;
      primary_email: string | null;
      match_score: number;
      match_reasons: string[];
    }>
  >([]);

  const [form, setForm] = React.useState({
    fullName: "",
    primaryEmail: "",
    primaryPhone: "",
    dateOfBirth: "",
    specialization: "all_rounder" as PlayerSpecialization,
    battingStyle: "right_hand_bat" as BattingStyle,
    bowlingStyle: "right_arm_medium" as BowlingStyle,
    jerseyNumber: "",
    city: "",
    state: "",
    country: "India",
    isOverseas: false,
    avatarUrl: "",
    defaultBasePriceINR: "100000",
  });

  const filtered = players;

  const handleCheckDuplicates = async () => {
    if (!form.fullName && !form.primaryEmail && !form.primaryPhone) return;
    const found = await checkDuplicatesAction({
      fullName: form.fullName,
      email: form.primaryEmail || undefined,
      phone: form.primaryPhone || undefined,
      dateOfBirth: form.dateOfBirth || undefined,
    });
    setDuplicates(found);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const defaultBasePricePaise = parseINRToPaise(form.defaultBasePriceINR);
      setBusy(true);
      const res = await createPlayerAction({
        ...form,
        jerseyNumber: form.jerseyNumber ? Number(form.jerseyNumber) : null,
        defaultBasePricePaise,
      });
      setBusy(false);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Could not create player." });
        return;
      }
      setFeedback({
        type: "ok",
        msg: `Central player "${res.data?.full_name}" (${res.data?.player_code}) created. Reuse this profile across tournaments!`,
      });
      setShowCreate(false);
      setDuplicates([]);
      setForm({
        fullName: "",
        primaryEmail: "",
        primaryPhone: "",
        dateOfBirth: "",
        specialization: "all_rounder",
        battingStyle: "right_hand_bat",
        bowlingStyle: "right_arm_medium",
        jerseyNumber: "",
        city: "",
        state: "",
        country: "India",
        isOverseas: false,
        avatarUrl: "",
        defaultBasePriceINR: "100000",
      });
      router.refresh();
    } catch (err) {
      setBusy(false);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid base price." });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateWithFilters(1, search, specFilter);
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, CRIC code, phone, email..."
              className="h-9 w-64 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </form>
          <select
            value={specFilter}
            onChange={(e) => {
              const next = e.target.value;
              setSpecFilter(next);
              navigateWithFilters(1, search, next);
            }}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800"
          >
            <option value="all">All specializations</option>
            <option value="batsman">Batsman</option>
            <option value="bowler">Bowler</option>
            <option value="all_rounder">All-Rounder</option>
            <option value="wicket_keeper">Wicket Keeper</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/register"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-600 px-3.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
          >
            Self-Register for Tournament
          </Link>
          {isSuperAdmin ? (
            <Button size="sm" variant="outline" onClick={() => setShowBulkAdd(true)}>
              <Upload className="h-3.5 w-3.5" />
              Bulk Add Players
            </Button>
          ) : null}
          {canCreatePlayer ? (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-3.5 w-3.5" />
              New Central Player
            </Button>
          ) : null}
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

      {showCreate ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle>Create Central Player Profile</CardTitle>
            <CardDescription>
              Run duplicate detection before saving — one central record is reused across all tournaments.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Full name</label>
                  <input required value={form.fullName} onBlur={handleCheckDuplicates} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Virat Kulkarni" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Email</label>
                  <input type="email" value={form.primaryEmail} onBlur={handleCheckDuplicates} onChange={(e) => setForm({ ...form, primaryEmail: e.target.value })} placeholder="player@cricarena.in" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Phone</label>
                  <input value={form.primaryPhone} onBlur={handleCheckDuplicates} onChange={(e) => setForm({ ...form, primaryPhone: e.target.value })} placeholder="+919820000000" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Role / Specialization</label>
                  <select value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value as PlayerSpecialization })} className={INPUT_CLASS}>
                    <option value="batsman">Batsman</option>
                    <option value="bowler">Bowler</option>
                    <option value="all_rounder">All-Rounder</option>
                    <option value="wicket_keeper">Wicket Keeper</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Batting style</label>
                  <select value={form.battingStyle} onChange={(e) => setForm({ ...form, battingStyle: e.target.value as BattingStyle })} className={INPUT_CLASS}>
                    <option value="right_hand_bat">Right-hand bat</option>
                    <option value="left_hand_bat">Left-hand bat</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Bowling style</label>
                  <select value={form.bowlingStyle} onChange={(e) => setForm({ ...form, bowlingStyle: e.target.value as BowlingStyle })} className={INPUT_CLASS}>
                    <option value="none">None</option>
                    <option value="right_arm_fast">Right-arm fast</option>
                    <option value="right_arm_medium">Right-arm medium</option>
                    <option value="right_arm_off_spin">Right-arm off-spin</option>
                    <option value="right_arm_leg_spin">Right-arm leg-spin</option>
                    <option value="left_arm_fast">Left-arm fast</option>
                    <option value="left_arm_medium">Left-arm medium</option>
                    <option value="left_arm_orthodox">Left-arm orthodox</option>
                    <option value="left_arm_chinaman">Left-arm chinaman</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">City</label>
                  <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Mumbai" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Default Base Price (INR ₹)</label>
                  <input value={form.defaultBasePriceINR} onChange={(e) => setForm({ ...form, defaultBasePriceINR: e.target.value })} className={INPUT_CLASS} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Photo URL (optional)</label>
                  <input value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} placeholder="https://..." className={INPUT_CLASS} />
                </div>
              </div>

              {duplicates.length > 0 ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="mb-2 flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    Possible duplicate player(s) found — consider reusing an existing profile!
                  </p>
                  <ul className="space-y-1.5">
                    {duplicates.map((d) => (
                      <li key={d.player_id} className="flex items-center justify-between">
                        <span>
                          <strong>{d.full_name}</strong> ({d.player_code}) · {d.primary_email ?? "no email"} ·{" "}
                          <span className="text-amber-800">{d.match_reasons.join(", ")}</span>
                        </span>
                        <Link href={`/players/${d.player_id}`} className="font-semibold text-emerald-700 underline">
                          Open Profile →
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleCheckDuplicates}>
                  Check Duplicates
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Create Central Player
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No central players found"
          description="Create a central player profile or connect Supabase to load players shared across multiple tournaments."
          actionLabel="Self-Register"
          actionHref="/register"
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-4 py-3">Role &amp; Styles</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Default Base</th>
                  <th className="px-4 py-3">Tournaments</th>
                  <th className="px-4 py-3 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{p.full_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{p.player_code}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="navy">
                        {(p.profile?.specialization ?? "all_rounder").replaceAll("_", " ")}
                      </Badge>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {(p.profile?.batting_style ?? "").replaceAll("_", " ")}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{p.profile?.city ?? "—"}</td>
                    <td className="tabular-nums px-4 py-3 font-medium text-slate-800">
                      {formatINRCompact(p.profile?.default_base_price_paise ?? 0)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="success">{p.tournamentsCount} tournament(s)</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/players/${p.id}`}
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                      >
                        View <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
          {totalCount > pageSize ? (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
              <span>
                Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalCount)} of{" "}
                {totalCount} players
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => navigateWithFilters(page - 1, search, specFilter)}
                >
                  Previous
                </Button>
                <span className="font-medium text-slate-800">
                  Page {page} of {totalPages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => navigateWithFilters(page + 1, search, specFilter)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      )}

      {isSuperAdmin ? (
        <BulkAddPlayersModal open={showBulkAdd} onClose={() => setShowBulkAdd(false)} />
      ) : null}
    </div>
  );
}
