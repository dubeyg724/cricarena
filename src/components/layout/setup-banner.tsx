import { Database, Terminal } from "lucide-react";

export function SetupBanner({ isConnected }: { isConnected: boolean }) {
  if (isConnected) return null;

  return (
    <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-amber-950">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
            <Database className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">Supabase environment not connected yet</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-900/80">
              All 5 PostgreSQL migrations (35 RLS tables, atomic auction &amp; scoring RPCs, Storage buckets, and Realtime publication) are verified locally. To connect live data, copy{" "}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px]">.env.example</code>{" "}
              to{" "}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px]">.env.local</code>{" "}
              with your Supabase project credentials and run the migrations.
            </p>
          </div>
        </div>
        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0a1628] px-3 py-1.5 font-mono text-[11px] text-emerald-300">
          <Terminal className="h-3.5 w-3.5" />
          <span>npm run db:verify</span>
        </div>
      </div>
    </div>
  );
}
