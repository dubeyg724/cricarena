"use client";

import * as React from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/matches/bottom-sheet";
import type {
  DeliveryItemDTO,
  InningsScorecardDTO,
  MatchFullScorecard,
  SquadPlayerOption,
} from "@/domain/repositories/scoring.repository";
import type { DismissalType, ExtraType } from "@/domain/types/database";
import { DISMISSAL_LABELS } from "@/lib/cricket/rules";

const DISMISSAL_LIST: DismissalType[] = [
  "bowled",
  "caught",
  "caught_and_bowled",
  "lbw",
  "run_out",
  "stumped",
  "hit_wicket",
  "retired_hurt",
  "retired_out",
  "obstructing_field",
  "timed_out",
  "hit_ball_twice",
];

const FIELDER_DISMISSALS = new Set<DismissalType>(["caught", "run_out", "stumped"]);

/* -------------------------------------------------------------------------- */
/* 1. Player Picker Bottom Sheet                                              */
/* -------------------------------------------------------------------------- */

export function PlayerPickerSheet({
  open,
  onClose,
  title,
  subtitle,
  players,
  selectedId,
  disabledIds = [],
  disabledLabel = "Already selected / out",
  onSelect,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  players: SquadPlayerOption[];
  selectedId: string | null;
  disabledIds?: string[];
  disabledLabel?: string;
  onSelect: (playerId: string) => void;
  busy?: boolean;
}) {
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const filtered = players.filter(
    (p) =>
      p.fullName.toLowerCase().includes(query.trim().toLowerCase()) ||
      p.playerCode.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={title} subtitle={subtitle}>
      <div className="space-y-3">
        {players.length > 6 ? (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player..."
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        ) : null}

        {filtered.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
            No matching players found in squad.
          </p>
        ) : (
          <div className="space-y-1.5">
            {filtered.map((p) => {
              const isSelected = p.playerId === selectedId;
              const isDisabled = disabledIds.includes(p.playerId);
              return (
                <button
                  key={p.playerId}
                  type="button"
                  disabled={isDisabled || busy}
                  onClick={() => onSelect(p.playerId)}
                  className={`flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 text-left transition-all active:scale-[0.99] disabled:opacity-45 ${
                    isSelected
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{p.fullName}</p>
                    <p className="font-mono text-[10px] text-slate-500">
                      {p.playerCode}
                      {isDisabled ? ` · ${disabledLabel}` : ""}
                    </p>
                  </div>
                  {isSelected ? (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Extra Delivery Sheet (Wide / No Ball / Bye / Leg Bye)                   */
/* -------------------------------------------------------------------------- */

export type ExtraSheetMode = "wide" | "no_ball" | "bye" | "leg_bye" | null;

export function ExtraDeliverySheet({
  mode,
  onClose,
  battingSquad,
  bowlingSquad,
  strikerId,
  nonStrikerId,
  busy,
  onSubmit,
}: {
  mode: ExtraSheetMode;
  onClose: () => void;
  battingSquad: SquadPlayerOption[];
  bowlingSquad: SquadPlayerOption[];
  strikerId: string;
  nonStrikerId: string;
  busy: boolean;
  onSubmit: (payload: {
    runsOffBat: number;
    extras: Array<{ type: ExtraType; runs: number }>;
    dismissalType: DismissalType | null;
    dismissedPlayerId: string | null;
    fielderId: string | null;
    incomingBatterId: string | null;
    replaceAsStriker: boolean;
    nextFreeHit: boolean;
  }) => void;
}) {
  const [runs, setRuns] = React.useState(0);
  const [nbExtraType, setNbExtraType] = React.useState<"bat" | "bye" | "leg_bye">("bat");
  const [isRunOut, setIsRunOut] = React.useState(false);
  const [dismissedId, setDismissedId] = React.useState(strikerId);
  const [fielderId, setFielderId] = React.useState("");
  const [incomingId, setIncomingId] = React.useState("");
  const [replaceAsStriker, setReplaceAsStriker] = React.useState(true);

  React.useEffect(() => {
    if (!mode) return;
    setRuns(mode === "bye" || mode === "leg_bye" ? 1 : 0);
    setNbExtraType("bat");
    setIsRunOut(false);
    setDismissedId(strikerId);
    setFielderId("");
    setIncomingId("");
    setReplaceAsStriker(true);
  }, [mode, strikerId]);

  if (!mode) return null;

  const titleMap: Record<Exclude<ExtraSheetMode, null>, string> = {
    wide: "Wide Ball",
    no_ball: "No Ball",
    bye: "Bye Runs",
    leg_bye: "Leg Bye Runs",
  };

  const subtitleMap: Record<Exclude<ExtraSheetMode, null>, string> = {
    wide: "1 wide extra + any additional completed runs. Does not count as a legal ball.",
    no_ball: "1 no-ball extra + batter/bye runs. Next ball will be a Free Hit.",
    bye: "Runs scored without bat contact. Counts as a legal delivery.",
    leg_bye: "Runs off the body/pads. Counts as a legal delivery.",
  };

  const availableIncoming = battingSquad.filter(
    (p) => p.playerId !== strikerId && p.playerId !== nonStrikerId
  );
  const incomingRequired = isRunOut && availableIncoming.length > 0;
  const missingIncoming = incomingRequired && !incomingId;

  const handleSave = () => {
    const extras: Array<{ type: ExtraType; runs: number }> = [];
    let runsOffBat = 0;

    if (mode === "wide") {
      extras.push({ type: "wide", runs: 1 + runs });
    } else if (mode === "no_ball") {
      extras.push({ type: "no_ball", runs: 1 });
      if (nbExtraType === "bat") {
        runsOffBat = runs;
      } else if (runs > 0) {
        extras.push({ type: nbExtraType, runs });
      }
    } else if (mode === "bye") {
      extras.push({ type: "bye", runs: Math.max(1, runs) });
    } else if (mode === "leg_bye") {
      extras.push({ type: "leg_bye", runs: Math.max(1, runs) });
    }

    onSubmit({
      runsOffBat,
      extras,
      dismissalType: isRunOut ? "run_out" : null,
      dismissedPlayerId: isRunOut ? dismissedId || strikerId : null,
      fielderId: isRunOut && fielderId ? fielderId : null,
      incomingBatterId: isRunOut && incomingId ? incomingId : null,
      replaceAsStriker,
      nextFreeHit: mode === "no_ball",
    });
  };

  const runOptions = mode === "bye" || mode === "leg_bye" ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 6];

  return (
    <BottomSheet
      open={Boolean(mode)}
      onClose={onClose}
      title={titleMap[mode]}
      subtitle={subtitleMap[mode]}
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" className="h-12" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button size="lg" className="h-12 font-bold" onClick={handleSave} disabled={busy || missingIncoming}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save {titleMap[mode]}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {mode === "no_ball" ? (
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Additional runs type</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: "bat", label: "Off Bat" },
                { key: "bye", label: "Bye" },
                { key: "leg_bye", label: "Leg Bye" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setNbExtraType(opt.key as "bat" | "bye" | "leg_bye")}
                  className={`min-h-[44px] rounded-xl text-xs font-bold ring-1 transition-colors ${
                    nbExtraType === opt.key
                      ? "bg-[#0a1628] text-white ring-[#0a1628]"
                      : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-600">
            {mode === "wide"
              ? "Additional runs completed"
              : mode === "no_ball"
                ? nbExtraType === "bat"
                  ? "Runs off the bat"
                  : "Extra runs completed"
                : "Runs completed"}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {runOptions.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRuns(n)}
                className={`min-h-[52px] rounded-xl text-lg font-extrabold tabular-nums ring-1 transition-all active:scale-95 ${
                  runs === n
                    ? "bg-emerald-600 text-white ring-emerald-700 shadow-sm"
                    : "bg-slate-50 text-slate-900 ring-slate-200 hover:bg-slate-100"
                }`}
              >
                {mode === "wide" ? `+${n}` : n}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Run Out */}
        <div className="rounded-xl border border-slate-200 p-3">
          <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-2 text-xs font-bold text-slate-800">
            <span>Include Run Out on this ball?</span>
            <input
              type="checkbox"
              checked={isRunOut}
              onChange={(e) => setIsRunOut(e.target.checked)}
              className="h-5 w-5 accent-rose-600"
            />
          </label>

          {isRunOut ? (
            <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Dismissed batter
                </label>
                <select
                  value={dismissedId}
                  onChange={(e) => setDismissedId(e.target.value)}
                  className="h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-xs font-medium"
                >
                  {battingSquad
                    .filter((p) => p.playerId === strikerId || p.playerId === nonStrikerId)
                    .map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.fullName} {p.playerId === strikerId ? "(Striker)" : "(Non-striker)"}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Fielder (optional)
                </label>
                <select
                  value={fielderId}
                  onChange={(e) => setFielderId(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
                >
                  <option value="">Select fielder...</option>
                  {bowlingSquad.map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
              {availableIncoming.length > 0 ? (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Incoming batter <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={incomingId}
                    onChange={(e) => setIncomingId(e.target.value)}
                    className={`h-11 w-full rounded-xl border bg-white px-3 text-xs ${
                      missingIncoming ? "border-rose-400 ring-1 ring-rose-200" : "border-slate-200"
                    }`}
                  >
                    <option value="">Select incoming batter...</option>
                    {availableIncoming.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.fullName}
                      </option>
                    ))}
                  </select>
                  {missingIncoming ? (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      Incoming batter is required after a wicket.
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                  No remaining batters left in squad (all out / last wicket).
                </p>
              )}
              {incomingId ? (
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={replaceAsStriker}
                    onChange={(e) => setReplaceAsStriker(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  New batter takes strike immediately
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Wicket Bottom Sheet                                                     */
/* -------------------------------------------------------------------------- */

export function WicketSheet({
  open,
  onClose,
  battingSquad,
  bowlingSquad,
  strikerId,
  nonStrikerId,
  isFreeHit,
  outPlayerIds,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  battingSquad: SquadPlayerOption[];
  bowlingSquad: SquadPlayerOption[];
  strikerId: string;
  nonStrikerId: string;
  isFreeHit: boolean;
  outPlayerIds: Set<string>;
  busy: boolean;
  onSubmit: (payload: {
    dismissalType: DismissalType;
    dismissedPlayerId: string;
    fielderId: string | null;
    runsOffBat: number;
    incomingBatterId: string | null;
    replaceAsStriker: boolean;
  }) => void;
}) {
  const [dismissalType, setDismissalType] = React.useState<DismissalType>(
    isFreeHit ? "run_out" : "caught"
  );
  const [dismissedId, setDismissedId] = React.useState(strikerId);
  const [fielderId, setFielderId] = React.useState("");
  const [runsCompleted, setRunsCompleted] = React.useState(0);
  const [incomingId, setIncomingId] = React.useState("");
  const [replaceAsStriker, setReplaceAsStriker] = React.useState(true);

  React.useEffect(() => {
    if (!open) return;
    setDismissalType(isFreeHit ? "run_out" : "caught");
    setDismissedId(strikerId);
    setFielderId("");
    setRunsCompleted(0);
    setIncomingId("");
    setReplaceAsStriker(true);
  }, [open, isFreeHit, strikerId]);

  const disallowedOnFreeHit = new Set<DismissalType>([
    "bowled",
    "caught",
    "caught_and_bowled",
    "lbw",
    "stumped",
    "hit_wicket",
  ]);

  const creasePlayers = battingSquad.filter(
    (p) => p.playerId === strikerId || p.playerId === nonStrikerId
  );
  const availableIncoming = battingSquad.filter(
    (p) =>
      p.playerId !== strikerId &&
      p.playerId !== nonStrikerId &&
      !outPlayerIds.has(p.playerId)
  );
  const incomingRequired = availableIncoming.length > 0;
  const missingIncoming = incomingRequired && !incomingId;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Record Wicket"
      subtitle={
        isFreeHit
          ? "Free Hit active: only Run Out, Obstructing Field, Hit Ball Twice, or Retired allowed."
          : "Select dismissal type, fielder, and incoming batter."
      }
      maxWidthClass="sm:max-w-lg"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" className="h-12" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="lg"
            className="h-12 font-bold"
            disabled={busy || missingIncoming}
            onClick={() => {
              if (missingIncoming) return;
              onSubmit({
                dismissalType,
                dismissedPlayerId: dismissedId || strikerId,
                fielderId: FIELDER_DISMISSALS.has(dismissalType) && fielderId ? fielderId : null,
                runsOffBat: dismissalType === "run_out" ? runsCompleted : 0,
                incomingBatterId: incomingId || null,
                replaceAsStriker,
              });
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Confirm Wicket
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Dismissal Type Grid */}
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-600">Dismissal Type</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {DISMISSAL_LIST.map((dt) => {
              const disabled = isFreeHit && disallowedOnFreeHit.has(dt);
              const selected = dismissalType === dt;
              return (
                <button
                  key={dt}
                  type="button"
                  disabled={disabled}
                  onClick={() => setDismissalType(dt)}
                  className={`min-h-[44px] rounded-xl px-2.5 text-xs font-bold ring-1 transition-all disabled:opacity-35 ${
                    selected
                      ? "bg-rose-600 text-white ring-rose-700 shadow-sm"
                      : "bg-white text-slate-800 ring-slate-200 hover:bg-rose-50"
                  }`}
                >
                  {DISMISSAL_LABELS[dt]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dismissed Batter */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">
            Dismissed Batter
          </label>
          <div className="grid grid-cols-2 gap-2">
            {creasePlayers.map((p) => (
              <button
                key={p.playerId}
                type="button"
                onClick={() => setDismissedId(p.playerId)}
                className={`min-h-[46px] rounded-xl px-3 text-left text-xs font-bold ring-1 transition-colors ${
                  dismissedId === p.playerId
                    ? "bg-rose-50 text-rose-900 ring-rose-400"
                    : "bg-slate-50 text-slate-700 ring-slate-200"
                }`}
              >
                <p className="truncate">{p.fullName}</p>
                <p className="text-[10px] font-medium opacity-75">
                  {p.playerId === strikerId ? "Striker *" : "Non-striker"}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Runs completed on run out */}
        {dismissalType === "run_out" ? (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-600">
              Runs completed before run out
            </p>
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRunsCompleted(n)}
                  className={`min-h-[44px] rounded-xl text-sm font-bold tabular-nums ring-1 ${
                    runsCompleted === n
                      ? "bg-[#0a1628] text-white ring-[#0a1628]"
                      : "bg-white text-slate-800 ring-slate-200"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Fielder */}
        {FIELDER_DISMISSALS.has(dismissalType) ? (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              Fielder (optional)
            </label>
            <select
              value={fielderId}
              onChange={(e) => setFielderId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Select fielder...</option>
              {bowlingSquad.map((p) => (
                <option key={p.playerId} value={p.playerId}>
                  {p.fullName}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Incoming Batter */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            Incoming Batter {incomingRequired ? <span className="text-rose-600">*</span> : null}
          </label>
          {availableIncoming.length > 0 ? (
            <>
              <select
                required
                value={incomingId}
                onChange={(e) => setIncomingId(e.target.value)}
                className={`h-11 w-full rounded-xl border bg-white px-3 text-sm ${
                  missingIncoming ? "border-rose-400 ring-1 ring-rose-200" : "border-slate-300"
                }`}
              >
                <option value="">Select incoming batter...</option>
                {availableIncoming.map((p) => (
                  <option key={p.playerId} value={p.playerId}>
                    {p.fullName}
                  </option>
                ))}
              </select>
              {missingIncoming ? (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Please select the incoming batter before confirming the wicket.
                </p>
              ) : null}
            </>
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              No remaining batters left in squad (all out / last wicket).
            </p>
          )}

          {incomingId ? (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReplaceAsStriker(true)}
                className={`min-h-[40px] rounded-lg text-xs font-bold ring-1 ${
                  replaceAsStriker
                    ? "bg-emerald-600 text-white ring-emerald-700"
                    : "bg-white text-slate-700 ring-slate-200"
                }`}
              >
                New batter on strike
              </button>
              <button
                type="button"
                onClick={() => setReplaceAsStriker(false)}
                className={`min-h-[40px] rounded-lg text-xs font-bold ring-1 ${
                  !replaceAsStriker
                    ? "bg-emerald-600 text-white ring-emerald-700"
                    : "bg-white text-slate-700 ring-slate-200"
                }`}
              >
                Non-striker end
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Penalty Runs Sheet                                                      */
/* -------------------------------------------------------------------------- */

export function PenaltySheet({
  open,
  onClose,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  onSubmit: (runs: number, reason: string) => void;
}) {
  const [runs, setRuns] = React.useState(5);
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setRuns(5);
      setReason("");
    }
  }, [open]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Award Penalty Runs"
      subtitle="Adds penalty runs directly to the batting team total with audit trail."
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" className="h-12" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="lg"
            className="h-12 font-bold"
            disabled={busy || runs < 1 || reason.trim().length < 3}
            onClick={() => onSubmit(runs, reason.trim())}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Award +{runs}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">Penalty Runs</label>
          <div className="flex items-center gap-2">
            {[5, 10].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRuns(n)}
                className={`min-h-[44px] flex-1 rounded-xl text-sm font-bold ring-1 ${
                  runs === n
                    ? "bg-[#0a1628] text-white ring-[#0a1628]"
                    : "bg-slate-50 text-slate-900 ring-slate-200"
                }`}
              >
                +{n}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={25}
              value={runs}
              onChange={(e) => setRuns(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
              className="h-11 w-20 rounded-xl border border-slate-300 px-3 text-center text-sm font-bold tabular-nums"
            />
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">
            Reason (required)
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Ball hit helmet behind keeper"
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm"
          />
        </div>
      </div>
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Correct / Edit Delivery Sheet                                           */
/* -------------------------------------------------------------------------- */

export function EditDeliverySheet({
  open,
  onClose,
  deliveries,
  battingSquad,
  bowlingSquad,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  deliveries: DeliveryItemDTO[];
  battingSquad: SquadPlayerOption[];
  bowlingSquad: SquadPlayerOption[];
  busy: boolean;
  onSubmit: (payload: {
    deliveryId: string;
    reason: string;
    runsOffBat: number;
    extraType: ExtraType | null;
    extraRuns: number;
    dismissalType: DismissalType | null;
    dismissedPlayerId: string | null;
    fielderId: string | null;
  }) => void;
}) {
  const activeDeliveries = React.useMemo(
    () => deliveries.filter((d) => !d.isVoided).slice(0, 12),
    [deliveries]
  );

  const [deliveryId, setDeliveryId] = React.useState("");
  const [runsOffBat, setRunsOffBat] = React.useState(0);
  const [extraType, setExtraType] = React.useState<ExtraType | "">("");
  const [extraRuns, setExtraRuns] = React.useState(0);
  const [dismissalType, setDismissalType] = React.useState<DismissalType | "">("");
  const [dismissedId, setDismissedId] = React.useState("");
  const [fielderId, setFielderId] = React.useState("");
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    const first = activeDeliveries[0];
    if (!open || !first) return;
    setDeliveryId(first.id);
    setRunsOffBat(first.runsOffBat);
    setExtraType(first.extras[0]?.type ?? "");
    setExtraRuns(first.extras[0]?.runs ?? 0);
    setDismissalType((first.dismissalType as DismissalType) ?? "");
    setDismissedId(first.dismissedPlayerId ?? first.strikerId);
    setFielderId(first.fielderId ?? "");
    setReason("");
  }, [open, activeDeliveries]);

  const handleSelectDelivery = (id: string) => {
    setDeliveryId(id);
    const d = activeDeliveries.find((x) => x.id === id);
    if (!d) return;
    setRunsOffBat(d.runsOffBat);
    setExtraType(d.extras[0]?.type ?? "");
    setExtraRuns(d.extras[0]?.runs ?? 0);
    setDismissalType((d.dismissalType as DismissalType) ?? "");
    setDismissedId(d.dismissedPlayerId ?? d.strikerId);
    setFielderId(d.fielderId ?? "");
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Edit / Correct Delivery"
      subtitle="Creates an audited replacement delivery and recalculates all stats."
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" className="h-12" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="lg"
            className="h-12 font-bold"
            disabled={busy || !deliveryId || reason.trim().length < 3}
            onClick={() =>
              onSubmit({
                deliveryId,
                reason: reason.trim(),
                runsOffBat,
                extraType: extraType || null,
                extraRuns: extraType ? Math.max(0, extraRuns) : 0,
                dismissalType: dismissalType || null,
                dismissedPlayerId: dismissalType ? dismissedId || null : null,
                fielderId: dismissalType && fielderId ? fielderId : null,
              })
            }
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save Correction
          </Button>
        </div>
      }
    >
      {activeDeliveries.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">No deliveries to correct yet.</p>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Delivery</label>
            <select
              value={deliveryId}
              onChange={(e) => handleSelectDelivery(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              {activeDeliveries.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.overNumber}.{d.ballInOver} — {d.bowlerName} to {d.strikerName} ({d.totalRuns}r
                  {d.extrasSummary ? ` ${d.extrasSummary}` : ""}
                  {d.isWicket ? " W" : ""})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Runs off bat</label>
              <input
                type="number"
                min={0}
                max={7}
                value={runsOffBat}
                onChange={(e) => setRunsOffBat(Math.max(0, Math.min(7, Number(e.target.value) || 0)))}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Extra type</label>
              <select
                value={extraType}
                onChange={(e) => {
                  const val = e.target.value as ExtraType | "";
                  setExtraType(val);
                  if (val && extraRuns === 0) setExtraRuns(1);
                }}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="">None</option>
                <option value="wide">Wide</option>
                <option value="no_ball">No Ball</option>
                <option value="bye">Bye</option>
                <option value="leg_bye">Leg Bye</option>
                <option value="penalty">Penalty</option>
              </select>
            </div>
          </div>

          {extraType ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Extra runs</label>
              <input
                type="number"
                min={1}
                max={7}
                value={extraRuns}
                onChange={(e) => setExtraRuns(Math.max(1, Math.min(7, Number(e.target.value) || 1)))}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-bold tabular-nums"
              />
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Dismissal (optional)</label>
            <select
              value={dismissalType}
              onChange={(e) => setDismissalType(e.target.value as DismissalType | "")}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">No wicket</option>
              {DISMISSAL_LIST.map((dt) => (
                <option key={dt} value={dt}>
                  {DISMISSAL_LABELS[dt]}
                </option>
              ))}
            </select>
          </div>

          {dismissalType ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Dismissed</label>
                <select
                  value={dismissedId}
                  onChange={(e) => setDismissedId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  {battingSquad.map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Fielder</label>
                <select
                  value={fielderId}
                  onChange={(e) => setFielderId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="">None</option>
                  {bowlingSquad.map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Correction reason (required)
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Umpire signaled four instead of two"
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm"
            />
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. Complete Match Sheet                                                    */
/* -------------------------------------------------------------------------- */

export function CompleteMatchSheet({
  open,
  onClose,
  data,
  innings,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  data: MatchFullScorecard;
  innings: InningsScorecardDTO[];
  busy: boolean;
  onSubmit: (payload: {
    status: "completed" | "tied" | "no_result" | "abandoned";
    winnerTeamId: string | null;
    resultSummary: string;
    winMarginRuns: number | null;
    winMarginWickets: number | null;
  }) => void;
}) {
  const { match } = data;
  const inn1 = innings.find((i) => i.inningsNumber === 1) ?? null;
  const inn2 = innings.find((i) => i.inningsNumber === 2) ?? null;

  const suggested = React.useMemo(() => {
    if (inn1 && inn2) {
      if (inn2.totalRuns > inn1.totalRuns) {
        const wktsLeft = Math.max(1, 10 - inn2.totalWickets);
        return {
          status: "completed" as const,
          winnerTeamId: inn2.battingTeamId,
          resultSummary: `${inn2.battingTeamName} won by ${wktsLeft} wicket${wktsLeft === 1 ? "" : "s"}`,
          winMarginRuns: null,
          winMarginWickets: wktsLeft,
        };
      }
      if (inn1.totalRuns > inn2.totalRuns) {
        const margin = inn1.totalRuns - inn2.totalRuns;
        return {
          status: "completed" as const,
          winnerTeamId: inn1.battingTeamId,
          resultSummary: `${inn1.battingTeamName} won by ${margin} run${margin === 1 ? "" : "s"}`,
          winMarginRuns: margin,
          winMarginWickets: null,
        };
      }
      return {
        status: "tied" as const,
        winnerTeamId: null,
        resultSummary: "Match tied",
        winMarginRuns: null,
        winMarginWickets: null,
      };
    }
    return {
      status: "completed" as const,
      winnerTeamId: match.homeTeamId,
      resultSummary: `${match.homeTeamName} won`,
      winMarginRuns: null,
      winMarginWickets: null,
    };
  }, [inn1, inn2, match.homeTeamId, match.homeTeamName]);

  const [status, setStatus] = React.useState<"completed" | "tied" | "no_result" | "abandoned">(
    suggested.status
  );
  const [winnerTeamId, setWinnerTeamId] = React.useState<string>(suggested.winnerTeamId ?? "");
  const [resultSummary, setResultSummary] = React.useState(suggested.resultSummary);

  React.useEffect(() => {
    if (!open) return;
    setStatus(suggested.status);
    setWinnerTeamId(suggested.winnerTeamId ?? "");
    setResultSummary(suggested.resultSummary);
  }, [open, suggested]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Finalize Match"
      subtitle="Updates final result, tournament points table, and career stats."
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" size="lg" className="h-12" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="lg"
            className="h-12 font-bold"
            disabled={busy || resultSummary.trim().length < 3}
            onClick={() =>
              onSubmit({
                status,
                winnerTeamId: status === "completed" && winnerTeamId ? winnerTeamId : null,
                resultSummary: resultSummary.trim(),
                winMarginRuns:
                  status === "completed" && winnerTeamId === suggested.winnerTeamId
                    ? suggested.winMarginRuns
                    : null,
                winMarginWickets:
                  status === "completed" && winnerTeamId === suggested.winnerTeamId
                    ? suggested.winMarginWickets
                    : null,
              })
            }
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Finish Match
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>Please confirm the final result before finalizing.</span>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">Match Outcome</label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: "completed", label: "Completed (Winner)" },
              { value: "tied", label: "Tied" },
              { value: "no_result", label: "No Result" },
              { value: "abandoned", label: "Abandoned" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  const nextStatus = opt.value as typeof status;
                  setStatus(nextStatus);
                  if (nextStatus === "tied") setResultSummary("Match tied");
                  if (nextStatus === "no_result") setResultSummary("No result");
                  if (nextStatus === "abandoned") setResultSummary("Match abandoned");
                }}
                className={`min-h-[44px] rounded-xl text-xs font-bold ring-1 ${
                  status === opt.value
                    ? "bg-[#0a1628] text-white ring-[#0a1628]"
                    : "bg-white text-slate-700 ring-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {status === "completed" ? (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">Winning Team</label>
            <select
              value={winnerTeamId}
              onChange={(e) => setWinnerTeamId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"
            >
              <option value={match.homeTeamId}>{match.homeTeamName}</option>
              <option value={match.awayTeamId}>{match.awayTeamName}</option>
            </select>
          </div>
        ) : null}

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">
            Result Summary
          </label>
          <input
            value={resultSummary}
            onChange={(e) => setResultSummary(e.target.value)}
            placeholder="e.g., Warriors won by 14 runs"
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm"
          />
        </div>
      </div>
    </BottomSheet>
  );
}
