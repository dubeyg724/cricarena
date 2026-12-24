import type { Metadata } from "next";
import { SiteHeader } from "@/components/home/site-header";
import { SiteFooter } from "@/components/home/site-footer";
import { getCurrentUserContext } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy Policy — CricArena",
  description: "How CricArena handles player, team, and tournament data.",
};

export default async function PrivacyPage() {
  const user = await getCurrentUserContext();

  return (
    <div className="flex min-h-screen flex-col bg-[#0B1220] text-white">
      <SiteHeader
        isAuthenticated={Boolean(user)}
        userDisplayName={user?.displayName ?? user?.fullName ?? null}
      />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22C55E]">Legal</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Privacy Policy</h1>
        <p className="mt-3 text-sm text-slate-400">
          CricArena stores only the information required to operate cricket tournaments, player
          registrations, team rosters, auctions, and match scoring.
        </p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-300">
          <section className="rounded-2xl border border-white/[0.08] bg-[#111C2E] p-6">
            <h2 className="text-base font-semibold text-white">Data We Collect</h2>
            <p className="mt-2 text-slate-400">
              Account details (name, email, optional phone), player profile attributes (batting and
              bowling styles, specialization), and tournament activity including registrations,
              auction results, and match statistics.
            </p>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-[#111C2E] p-6">
            <h2 className="text-base font-semibold text-white">Access &amp; Security</h2>
            <p className="mt-2 text-slate-400">
              All platform data is protected with role-based access control and PostgreSQL Row-Level
              Security (RLS). Public visitors can view only published tournaments, scorecards, and
              leaderboards.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
