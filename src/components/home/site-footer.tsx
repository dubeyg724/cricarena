import Link from "next/link";

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-white/[0.06] bg-[#0B1220]">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-[11px] text-slate-500 sm:flex-row sm:px-6 lg:px-8">
        <p>&copy; {year} CricArena. All rights reserved.</p>
        <nav aria-label="Legal navigation" className="flex items-center gap-5">
          <Link href="/privacy" className="transition-colors hover:text-slate-300">
            Privacy Policy
          </Link>
          <Link href="/terms" className="transition-colors hover:text-slate-300">
            Terms &amp; Conditions
          </Link>
        </nav>
      </div>
    </footer>
  );
}
