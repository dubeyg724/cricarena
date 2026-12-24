"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  bulkCreatePlayersAction,
  type BulkCreatePlayersResult,
} from "@/app/actions/phase2.actions";
import type { PlayerSpecialization } from "@/domain/types/database";
import { formatINRCompact } from "@/lib/currency/inr";

interface ParsedPlayerRow {
  fullName: string;
  primaryPhone: string;
  primaryEmail: string;
  specialization: PlayerSpecialization;
  city: string;
  defaultBasePricePaise: number;
}

const VALID_SPECS = new Map<string, PlayerSpecialization>([
  ["batsman", "batsman"],
  ["batter", "batsman"],
  ["bowler", "bowler"],
  ["all_rounder", "all_rounder"],
  ["all-rounder", "all_rounder"],
  ["allrounder", "all_rounder"],
  ["all rounder", "all_rounder"],
  ["wicket_keeper", "wicket_keeper"],
  ["wicket-keeper", "wicket_keeper"],
  ["wicketkeeper", "wicket_keeper"],
  ["wicket keeper", "wicket_keeper"],
  ["wk", "wicket_keeper"],
]);

const SAMPLE_CSV = `full_name,phone,email,specialization,city,base_price_inr
Aarav Sharma,9820000101,,batsman,Mumbai,100000
Rohan Verma,9820000102,rohan.demo@example.com,all_rounder,Pune,150000
Vikram Nair,9820000103,,bowler,Kochi,100000
Kabir Patel,9820000104,,wicket_keeper,Ahmedabad,125000`;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseInputRows(raw: string): ParsedPlayerRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: ParsedPlayerRow[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const parts = parseCsvLine(lines[i]!);
    const first = (parts[0] ?? "").toLowerCase();

    // Auto-skip header line
    if (i === 0 && (first === "full_name" || first === "name" || first === "player_name")) {
      continue;
    }

    const fullName = (parts[0] ?? "").trim();
    if (!fullName) continue;

    const primaryPhone = (parts[1] ?? "").trim();
    const primaryEmail = (parts[2] ?? "").trim();
    const specRaw = (parts[3] ?? "").trim().toLowerCase();
    const specialization = VALID_SPECS.get(specRaw) ?? "all_rounder";
    const city = (parts[4] ?? "").trim();
    const priceRaw = (parts[5] ?? "").replace(/[^\d.]/g, "");
    const priceInr = priceRaw ? Number(priceRaw) : 100000;
    const defaultBasePricePaise =
      Number.isFinite(priceInr) && priceInr >= 0 ? Math.round(priceInr * 100) : 10000000;

    rows.push({
      fullName,
      primaryPhone,
      primaryEmail,
      specialization,
      city,
      defaultBasePricePaise,
    });
  }
  return rows;
}

interface BulkAddPlayersModalProps {
  open: boolean;
  onClose: () => void;
}

export function BulkAddPlayersModal({ open, onClose }: BulkAddPlayersModalProps) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<BulkCreatePlayersResult | null>(null);

  const parsedRows = React.useMemo(() => parseInputRows(text), [text]);

  if (!open) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    const content = await file.text();
    setText(content);
    e.target.value = "";
  };

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "players-sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) return;
    setError(null);
    setResult(null);
    setBusy(true);
    const res = await bulkCreatePlayersAction({ rows: parsedRows });
    setBusy(false);
    if (!res.success || !res.data) {
      setError(res.error ?? "Bulk import failed.");
      return;
    }
    setResult(res.data);
    if (res.data.createdCount > 0) {
      router.refresh();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Users className="h-4 w-4 text-emerald-600" />
              Bulk Add Players
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Paste one player per line or upload a CSV (up to 200 players at once). Duplicates are
              skipped safely.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close bulk add modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {result ? (
            <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              <p className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Imported {result.createdCount} player(s)
                {result.skippedCount > 0 ? ` · ${result.skippedCount} skipped` : ""}.
              </p>
              {result.errors.length > 0 ? (
                <ul className="max-h-28 space-y-1 overflow-y-auto rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-950">
                  {result.errors.map((err) => (
                    <li key={`${err.row}-${err.fullName}`}>
                      Row {err.row} (<strong>{err.fullName}</strong>): {err.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-slate-600">
              Format: <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">name, phone, email, role, city, base_price_inr</code> (only <strong>name</strong> is required)
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleDownloadSample}>
                <Download className="h-3.5 w-3.5" />
                Sample CSV
              </Button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Upload CSV
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <textarea
            rows={7}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setResult(null);
            }}
            placeholder={SAMPLE_CSV}
            className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />

          {parsedRows.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700">
                Preview ({parsedRows.length} player{parsedRows.length === 1 ? "" : "s"} detected)
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-white text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">#</th>
                      <th className="px-3 py-1.5">Name</th>
                      <th className="px-3 py-1.5">Phone</th>
                      <th className="px-3 py-1.5">Role</th>
                      <th className="px-3 py-1.5">City</th>
                      <th className="px-3 py-1.5 text-right">Base</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.slice(0, 50).map((row, idx) => (
                      <tr key={`${idx}-${row.fullName}`}>
                        <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">{row.fullName}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-600">
                          {row.primaryPhone || "—"}
                        </td>
                        <td className="px-3 py-1.5 capitalize text-slate-600">
                          {row.specialization.replaceAll("_", " ")}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">{row.city || "—"}</td>
                        <td className="tabular-nums px-3 py-1.5 text-right text-slate-700">
                          {formatINRCompact(row.defaultBasePricePaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedRows.length > 50 ? (
                  <p className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
                    Showing first 50 of {parsedRows.length} rows.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || parsedRows.length === 0 || parsedRows.length > 200}
            onClick={handleImport}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Add {parsedRows.length} Player{parsedRows.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </div>
  );
}
