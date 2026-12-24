import type { Metadata } from "next";
import { SiteHeader } from "@/components/home/site-header";
import { SiteFooter } from "@/components/home/site-footer";
import { getCurrentUserContext } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Terms & Conditions — CricArena",
  description: "Terms governing use of the CricArena cricket tournament management platform.",
};

export default async function TermsPage() {
  const user = await getCurrentUserContext();

  return (
    <div className="flex min-h-screen flex-col bg-[#0B1220] text-white">
      <SiteHeader
        isAuthenticated={Boolean(user)}
        userDisplayName={user?.displayName ?? user?.fullName ?? null}
      />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22C55E]">Legal</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
          Terms &amp; Conditions
        </h1>
        <p className="mt-3 text-sm text-slate-400">
          By accessing or using CricArena, you agree to abide by tournament rules, fair-play
          guidelines, and role-scoped access policies configured by tournament administrators.
        </p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-300">
          <section className="rounded-2xl border border-white/[0.08] bg-[#111C2E] p-6">
            <h2 className="text-base font-semibold text-white">Accounts &amp; Roles</h2>
            <p className="mt-2 text-slate-400">
              Users are responsible for keeping account credentials secure. Administrative, scoring,
              and captain permissions are granted strictly per tournament and audited for
              accountability.
            </p>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-[#111C2E] p-6">
            <h2 className="text-base font-semibold text-white">Auctions &amp; Match Records</h2>
            <p className="mt-2 text-slate-400">
              Live auction bids, purse deductions, and official ball-by-ball match records are
              committed through server-validated transactions and may be adjusted only by authorized
              officials with an audit trail.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
