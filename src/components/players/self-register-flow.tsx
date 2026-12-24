"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Send, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  BattingStyle,
  BowlingStyle,
  Player,
  PlayerProfile,
  PlayerSpecialization,
  Tournament,
} from "@/domain/types/database";
import { createPlayerAction, registerPlayerAction } from "@/app/actions/phase2.actions";
import { parseINRToPaise } from "@/lib/currency/inr";

const INPUT_CLASS =
  "flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

interface SelfRegisterFlowProps {
  userEmail: string;
  userFullName: string;
  existingPlayer: Player | null;
  existingProfile: PlayerProfile | null;
  openTournaments: Tournament[];
}

export function SelfRegisterFlow({
  userEmail,
  userFullName,
  existingPlayer,
  existingProfile,
  openTournaments,
}: SelfRegisterFlowProps) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [playerForm, setPlayerForm] = React.useState({
    fullName: userFullName,
    primaryEmail: userEmail,
    primaryPhone: "",
    specialization: "all_rounder" as PlayerSpecialization,
    battingStyle: "right_hand_bat" as BattingStyle,
    bowlingStyle: "right_arm_medium" as BowlingStyle,
    city: "",
    state: "",
    country: "India",
    defaultBasePriceINR: "100000",
  });

  const [selectedTournamentId, setSelectedTournamentId] = React.useState(
    openTournaments[0]?.id ?? ""
  );
  const [requestedBaseINR, setRequestedBaseINR] = React.useState(
    String((existingProfile?.default_base_price_paise ?? 10000000) / 100)
  );
  const [notes, setNotes] = React.useState("");

  const handleCreateOwnProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const defaultBasePricePaise = parseINRToPaise(playerForm.defaultBasePriceINR);
      setBusy(true);
      const res = await createPlayerAction({
        ...playerForm,
        defaultBasePricePaise,
        linkToCurrentUser: true,
      });
      setBusy(false);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Failed to create player profile." });
        return;
      }
      setFeedback({ type: "ok", msg: `Player profile created (${res.data?.player_code})! Now submit your tournament registration below.` });
      router.refresh();
    } catch (err) {
      setBusy(false);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid base price." });
    }
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existingPlayer || !selectedTournamentId) return;
    setFeedback(null);
    try {
      const requestedBasePricePaise = parseINRToPaise(requestedBaseINR);
      setBusy(true);
      const res = await registerPlayerAction({
        tournamentId: selectedTournamentId,
        playerId: existingPlayer.id,
        source: "self",
        requestedBasePricePaise,
        notes,
      });
      setBusy(false);
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Registration failed." });
        return;
      }
      setFeedback({
        type: "ok",
        msg: "Registration submitted in Pending status! A Tournament Admin or Super Admin will review and approve/reject it.",
      });
      setNotes("");
      router.refresh();
    } catch (err) {
      setBusy(false);
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Invalid INR amount." });
    }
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

      {/* Step 1: Central Player Profile */}
      {!existingPlayer ? (
        <Card className="border-emerald-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-emerald-600" />
              Step 1 — Complete Your Central Player Profile
            </CardTitle>
            <CardDescription>
              Created once and reused across every tournament you join (never duplicated).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateOwnProfile} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Full name</label>
                <input required value={playerForm.fullName} onChange={(e) => setPlayerForm({ ...playerForm, fullName: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Role</label>
                <select value={playerForm.specialization} onChange={(e) => setPlayerForm({ ...playerForm, specialization: e.target.value as PlayerSpecialization })} className={INPUT_CLASS}>
                  <option value="batsman">Batsman</option>
                  <option value="bowler">Bowler</option>
                  <option value="all_rounder">All-Rounder</option>
                  <option value="wicket_keeper">Wicket Keeper</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Batting style</label>
                <select value={playerForm.battingStyle} onChange={(e) => setPlayerForm({ ...playerForm, battingStyle: e.target.value as BattingStyle })} className={INPUT_CLASS}>
                  <option value="right_hand_bat">Right-hand bat</option>
                  <option value="left_hand_bat">Left-hand bat</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Bowling style</label>
                <select value={playerForm.bowlingStyle} onChange={(e) => setPlayerForm({ ...playerForm, bowlingStyle: e.target.value as BowlingStyle })} className={INPUT_CLASS}>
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
                <input value={playerForm.city} onChange={(e) => setPlayerForm({ ...playerForm, city: e.target.value })} placeholder="Mumbai" className={INPUT_CLASS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Expected Base Price (₹)</label>
                <input value={playerForm.defaultBasePriceINR} onChange={(e) => setPlayerForm({ ...playerForm, defaultBasePriceINR: e.target.value })} className={INPUT_CLASS} />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Create My Player Profile
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-xs font-medium text-emerald-700">Step 1 Complete — Central Profile Linked</p>
              <p className="text-sm font-bold text-slate-900">
                {existingPlayer.full_name}{" "}
                <span className="font-mono text-xs font-normal text-slate-500">
                  ({existingPlayer.player_code})
                </span>
              </p>
            </div>
            <Link
              href={`/players/${existingPlayer.id}`}
              className="text-xs font-semibold text-emerald-700 underline"
            >
              View / Edit Profile →
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Select Open Tournament */}
      <Card className={!existingPlayer ? "opacity-60" : ""}>
        <CardHeader>
          <CardTitle>Step 2 — Register for an Open Tournament</CardTitle>
          <CardDescription>
            Self-registrations always start as <Badge variant="warning">Pending</Badge> until reviewed by that tournament&apos;s admin or Super Admin.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {openTournaments.length === 0 ? (
            <p className="text-xs text-slate-500">
              No tournaments currently have registration open.
            </p>
          ) : (
            <form onSubmit={handleSubmitRegistration} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Open Tournament</label>
                  <select
                    required
                    disabled={!existingPlayer}
                    value={selectedTournamentId}
                    onChange={(e) => setSelectedTournamentId(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {openTournaments.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.season_label})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Requested Base Price (INR ₹)</label>
                  <input
                    required
                    disabled={!existingPlayer}
                    value={requestedBaseINR}
                    onChange={(e) => setRequestedBaseINR(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Notes (optional)</label>
                <input
                  disabled={!existingPlayer}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Availability, recent club stats, etc."
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={!existingPlayer || busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Submit Registration (Pending)
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
