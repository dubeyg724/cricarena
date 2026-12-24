"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Save, Trophy, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  PlayerCareerSnapshot,
  PlayerParticipationRow,
} from "@/domain/repositories/players.repository";
import type {
  BattingStyle,
  BowlingStyle,
  Player,
  PlayerProfile,
  PlayerSpecialization,
} from "@/domain/types/database";
import { updatePlayerAction, withdrawRegistrationAction } from "@/app/actions/phase2.actions";
import { formatINR, parseINRToPaise } from "@/lib/currency/inr";
import { formatDate } from "@/lib/utils";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

interface PlayerProfileViewProps {
  player: Player;
  profile: PlayerProfile | null;
  participations: PlayerParticipationRow[];
  careerStats: PlayerCareerSnapshot | null;
  canEdit: boolean;
}

export function PlayerProfileView({
  player,
  profile,
  participations,
  careerStats,
  canEdit,
}: PlayerProfileViewProps) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [form, setForm] = React.useState({
    fullName: player.full_name,
    primaryEmail: player.primary_email ?? "",
    primaryPhone: player.primary_phone ?? "",
    dateOfBirth: player.date_of_birth ?? "",
    specialization: (profile?.specialization ?? "all_rounder") as PlayerSpecialization,
    battingStyle: (profile?.batting_style ?? "right_hand_bat") as BattingStyle,
    bowlingStyle: (profile?.bowling_style ?? "none") as BowlingStyle,
    jerseyNumber: profile?.jersey_number != null ? String(profile.jersey_number) : "",
    city: profile?.city ?? "",
    state: profile?.state ?? "",
    country: profile?.country ?? "India",
    isOverseas: profile?.is_overseas ?? false,
    avatarUrl: profile?.avatar_url ?? "",
    bio: "",
    defaultBasePriceINR: String((profile?.default_base_price_paise ?? 10000000) / 100),
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy("save");
    let defaultBasePricePaise: number;
    try {
      defaultBasePricePaise = parseINRToPaise(form.defaultBasePriceINR || "0");
    } catch (err) {
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR base price." });
      setBusy(null);
      return;
    }
    const res = await updatePlayerAction({
      playerId: player.id,
      ...form,
      jerseyNumber: form.jerseyNumber ? Number(form.jerseyNumber) : null,
      defaultBasePricePaise,
    });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Update failed." });
      return;
    }
    setFeedback({ type: "ok", msg: "Central player profile updated." });
    setEditing(false);
    router.refresh();
  };

  const handleWithdraw = async (registrationId: string) => {
    setFeedback(null);
    setBusy(`wd-${registrationId}`);
    const res = await withdrawRegistrationAction({ registrationId, reason: "Withdrawn from player profile" });
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Withdrawal failed." });
      return;
    }
    setFeedback({ type: "ok", msg: "Registration withdrawn." });
    router.refresh();
  };

  return (
    <div className="space-y-6">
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

      {/* Hero Profile Card */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-5 bg-[#0a1628] p-6 text-white sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {profile?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt={player.full_name}
                className="h-20 w-20 rounded-2xl object-cover ring-2 ring-emerald-400/60"
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-2 ring-emerald-400/40">
                <User className="h-10 w-10" />
              </div>
            )}
            <div>
              <p className="font-mono text-xs font-semibold text-emerald-400">{player.player_code}</p>
              <h2 className="text-2xl font-bold tracking-tight">{player.full_name}</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge className="bg-emerald-500/20 text-emerald-200 ring-emerald-400/30">
                  {(profile?.specialization ?? "all_rounder").replaceAll("_", " ")}
                </Badge>
                <Badge className="bg-white/10 text-slate-200 ring-white/20">
                  {(profile?.batting_style ?? "right_hand_bat").replaceAll("_", " ")}
                </Badge>
                <Badge className="bg-white/10 text-slate-200 ring-white/20">
                  {(profile?.bowling_style ?? "none").replaceAll("_", " ")}
                </Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit ? (
              <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
                {editing ? "Cancel Edit" : "Edit Profile"}
              </Button>
            ) : null}
          </div>
        </div>

        <CardContent className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
          <div>
            <p className="text-[11px] uppercase text-slate-500">Location</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {profile?.city ? `${profile.city}, ${profile.state ?? profile.country}` : profile?.country ?? "India"}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-slate-500">Jersey #</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {profile?.jersey_number != null ? `#${profile.jersey_number}` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-slate-500">Default Base Price</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-emerald-700">
              {formatINR(profile?.default_base_price_paise ?? 0)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-slate-500">Tournaments Joined</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">{participations.length}</p>
          </div>
        </CardContent>
      </Card>

      {editing ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle>Edit Central Player Profile</CardTitle>
            <CardDescription>Changes propagate everywhere this player participates.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Full name</label>
                <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Role</label>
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
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Jersey #</label>
                <input type="number" value={form.jerseyNumber} onChange={(e) => setForm({ ...form, jerseyNumber: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Photo URL</label>
                <input value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} placeholder="https://..." className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">City</label>
                <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Default Base Price (₹)</label>
                <input value={form.defaultBasePriceINR} onChange={(e) => setForm({ ...form, defaultBasePriceINR: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div className="flex items-end justify-end">
                <Button type="submit" size="sm" disabled={busy === "save"}>
                  {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Career Stats Snapshot */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-emerald-600" />
            Career Statistics Snapshot
          </CardTitle>
          <CardDescription>Aggregated across all verified tournament matches</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {[
            { label: "Matches", val: careerStats?.matches_played ?? 0 },
            { label: "Runs", val: careerStats?.runs_scored ?? 0 },
            { label: "Bat SR", val: careerStats?.batting_strike_rate ?? "0.00" },
            { label: "Wickets", val: careerStats?.wickets ?? 0 },
            { label: "Catches / Stumpings", val: `${careerStats?.catches ?? 0} / ${careerStats?.stumpings ?? 0}` },
          ].map((item) => (
            <div key={item.label} className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">{item.label}</p>
              <p className="tabular-nums mt-0.5 text-lg font-bold text-[#0a1628]">{item.val}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Historical Tournament Participation */}
      <Card>
        <CardHeader>
          <CardTitle>Historical Tournament Participation</CardTitle>
          <CardDescription>
            Linked to this single central profile — approvals are tracked independently per tournament
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {participations.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              This player has not registered for any tournaments yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tournament</th>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Base Price</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Submitted</th>
                  {canEdit ? <th className="px-4 py-3 text-right">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {participations.map((row) => (
                  <tr key={row.registrationId}>
                    <td className="px-4 py-3">
                      <Link
                        href={`/tournaments/${row.tournamentId}`}
                        className="font-semibold text-[#0a1628] hover:text-emerald-700 hover:underline"
                      >
                        {row.tournamentName}
                      </Link>
                      <p className="text-[11px] text-slate-500">{row.seasonLabel}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{row.teamName ?? "Unassigned"}</td>
                    <td className="px-4 py-3 capitalize text-slate-600">{row.source}</td>
                    <td className="tabular-nums px-4 py-3 font-medium">
                      {formatINR(row.approvedBasePricePaise ?? row.requestedBasePricePaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          row.status === "approved"
                            ? "success"
                            : row.status === "pending"
                              ? "warning"
                              : row.status === "rejected"
                                ? "danger"
                                : "neutral"
                        }
                      >
                        {row.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(row.createdAt)}</td>
                    {canEdit ? (
                      <td className="px-4 py-3 text-right">
                        {row.status === "pending" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === `wd-${row.registrationId}`}
                            onClick={() => handleWithdraw(row.registrationId)}
                          >
                            Withdraw
                          </Button>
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
  );
}
