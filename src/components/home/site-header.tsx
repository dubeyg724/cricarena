"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, LayoutDashboard, Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/home/brand-logo";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { label: "Tournaments", href: "/tournaments" },
  { label: "Live Scores", href: "/matches" },
  { label: "Statistics", href: "/stats" },
] as const;

interface SiteHeaderProps {
  isAuthenticated: boolean;
  userDisplayName?: string | null;
}

export function SiteHeader({ isAuthenticated, userDisplayName }: SiteHeaderProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  React.useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  return (
    <header
      className={cn(
        "sticky top-0 z-50 w-full transition-all duration-300",
        scrolled
          ? "border-b border-white/[0.08] bg-[#0B1220]/85 shadow-[0_8px_32px_rgba(2,6,23,0.45)] backdrop-blur-xl"
          : "border-b border-transparent bg-[#0B1220]/60 backdrop-blur-sm"
      )}
    >
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <BrandLogo />

        {/* Minimal Center Nav */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-2 md:flex">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group relative px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:text-white",
                  active ? "text-white" : "text-slate-300 hover:text-white"
                )}
              >
                {item.label}
                <span
                  className={cn(
                    "pointer-events-none absolute inset-x-3.5 bottom-0.5 h-[2px] origin-left rounded-full bg-[#22C55E] transition-transform duration-200",
                    active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"
                  )}
                />
              </Link>
            );
          })}
        </nav>

        {/* Minimal Right Actions */}
        <div className="hidden items-center gap-3 md:flex">
          {isAuthenticated ? (
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] font-medium text-slate-200 whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <LayoutDashboard className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>{userDisplayName ? userDisplayName.split(" ")[0] : "Dashboard"}</span>
            </Link>
          ) : (
            <Link
              href="/login"
              className="px-2.5 py-2 text-sm font-medium text-slate-300 whitespace-nowrap transition-colors hover:text-white"
            >
              Login
            </Link>
          )}

          <Link
            href="/tournaments"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 text-[13px] font-semibold text-[#05140A] whitespace-nowrap shadow-[0_0_24px_rgba(34,197,94,0.25)] transition-all duration-200 hover:scale-[1.02] hover:bg-[#34D36E] hover:shadow-[0_0_28px_rgba(34,197,94,0.38)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220]"
          >
            <span>Explore Tournaments</span>
          </Link>
        </div>

        {/* Mobile Hamburger */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-panel"
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Minimal Mobile Panel */}
      <AnimatePresence>
        {mobileOpen ? (
          <motion.div
            id="mobile-nav-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-white/[0.08] bg-[#0B1220]/98 backdrop-blur-xl md:hidden"
          >
            <nav aria-label="Mobile navigation" className="px-4 pb-6 pt-3 sm:px-6">
              <ul className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex min-h-[44px] items-center justify-between rounded-lg px-3 text-sm font-medium transition-colors",
                          active
                            ? "bg-[#22C55E]/12 text-[#22C55E]"
                            : "text-slate-200 hover:bg-white/[0.05] hover:text-white"
                        )}
                      >
                        <span>{item.label}</span>
                        {active ? <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 space-y-2.5 border-t border-white/[0.08] pt-4">
                {isAuthenticated ? (
                  <Link
                    href="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.04] px-4 text-sm font-medium text-white hover:bg-white/[0.08]"
                  >
                    <LayoutDashboard className="h-4 w-4 text-[#22C55E]" />
                    <span>Dashboard</span>
                  </Link>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04] text-sm font-medium text-slate-200 hover:bg-white/[0.08] hover:text-white"
                  >
                    Login
                  </Link>
                )}

                <Link
                  href="/tournaments"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#22C55E] px-4 text-sm font-semibold text-[#05140A] transition-colors hover:bg-[#34D36E]"
                >
                  <span>Explore Tournaments</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </nav>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
