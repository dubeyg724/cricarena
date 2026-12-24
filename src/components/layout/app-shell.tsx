"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  ChevronRight,
  FileText,
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Trophy,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ROLE_DEFINITIONS } from "@/lib/auth/rbac";
import { signOutAction } from "@/app/actions/auth.actions";
import type { RoleCode } from "@/domain/types/database";

import type { LucideIcon } from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  adminOnly?: boolean;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/tournaments", label: "Tournaments & Seasons", icon: Trophy },
    ],
  },
  {
    label: "Personnel",
    items: [
      { href: "/players", label: "Players & Registrations", icon: UserPlus },
      { href: "/register", label: "Self-Register", icon: UserPlus },
      { href: "/teams", label: "Teams & Squads", icon: Users },
      { href: "/profile", label: "My Profile", icon: User },
    ],
  },
  {
    label: "Upcoming Modules",
    items: [
      { href: "/auctions", label: "Auction Config & Pool", icon: Gavel },
      { href: "/matches", label: "Matches & Scoring", icon: CalendarDays },
    ],
  },
  {
    label: "Analytics & Control",
    items: [
      { href: "/stats", label: "Statistics & Table", icon: BarChart3 },
      { href: "/reports", label: "Reports", icon: FileText },
      { href: "/admin", label: "Users & Audit Logs", icon: ShieldCheck, adminOnly: true },
    ],
  },
];

export interface ShellUserSummary {
  id: string;
  email: string | null;
  phone?: string | null;
  fullName: string;
  displayName: string | null;
  globalRoles: RoleCode[];
  isSuperAdmin: boolean;
}

interface AppShellProps {
  children: React.ReactNode;
  isConnected: boolean;
  currentUser?: ShellUserSummary | null;
  pageTitle: string;
  pageSubtitle?: string;
}

export function AppShell({
  children,
  isConnected,
  currentUser,
  pageTitle,
  pageSubtitle,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const primaryRole = currentUser?.isSuperAdmin
    ? ROLE_DEFINITIONS.super_admin.shortLabel
    : currentUser?.globalRoles[0]
      ? ROLE_DEFINITIONS[currentUser.globalRoles[0]].shortLabel
      : null;

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#0a1628] text-slate-200">
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-[#060e1a] shadow-sm">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-white">CricArena</p>
            <p className="text-[11px] font-medium text-emerald-400">Tournament Suite</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                // Hide admin console link for non-super-admins once authenticated
                if (item.adminOnly && isConnected && currentUser && !currentUser.isSuperAdmin) {
                  return null;
                }
                const isActive =
                  item.href === "/dashboard"
                    ? pathname === "/dashboard"
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "group flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30"
                          : "text-slate-300 hover:bg-white/5 hover:text-white"
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            isActive ? "text-emerald-400" : "text-slate-400 group-hover:text-slate-200"
                          )}
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.badge ? (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                          {item.badge}
                        </span>
                      ) : isActive ? (
                        <ChevronRight className="h-3.5 w-3.5 text-emerald-400" />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="mb-3 rounded-lg bg-white/5 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">Supabase DB</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[11px] font-semibold",
                isConnected ? "text-emerald-400" : "text-amber-300"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  isConnected ? "bg-emerald-400" : "bg-amber-400"
                )}
              />
              {isConnected ? "Connected" : "Setup Needed"}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">35 RLS tables · 6 RBAC roles</p>
        </div>

        {currentUser ? (
          <div className="space-y-2">
            <Link
              href="/profile"
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg bg-white/5 px-3 py-2 hover:bg-white/10"
            >
              <p className="truncate text-xs font-semibold text-white">
                {currentUser.displayName ?? currentUser.fullName}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {currentUser.email ?? currentUser.phone ?? ""}
              </p>
              {primaryRole ? (
                <span className="mt-1 inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {primaryRole}
                </span>
              ) : null}
            </Link>
            <form action={signOutAction}>
              <button
                type="submit"
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 transition-colors hover:bg-rose-500/20 hover:text-rose-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </form>
          </div>
        ) : (
          <Link
            href="/login"
            onClick={() => setMobileOpen(false)}
            className="flex h-9 w-full items-center justify-center rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-white transition-colors hover:bg-white/10"
          >
            Sign In / Create Account
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f6f9]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        {renderSidebarContent()}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
                {pageTitle}
              </h1>
              {pageSubtitle ? (
                <p className="hidden text-xs text-slate-500 sm:block">{pageSubtitle}</p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {currentUser ? (
              <Link
                href="/profile"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
              >
                <User className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {currentUser.displayName ?? currentUser.fullName}
                </span>
                {primaryRole ? (
                  <span className="text-emerald-800/80">· {primaryRole}</span>
                ) : null}
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0a1628] px-3 text-xs font-medium text-white transition-colors hover:bg-[#11223d]"
              >
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
