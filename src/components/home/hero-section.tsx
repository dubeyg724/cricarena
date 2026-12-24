"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Radio, UserPlus } from "lucide-react";
import type { HeroMatchCard } from "@/domain/services/homepage.service";
import { cn } from "@/lib/utils";

interface HeroSectionProps {
  heroMatch: HeroMatchCard;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function HeroSection({ heroMatch }: HeroSectionProps) {
  const isLive =
    heroMatch.status === "live" ||
    heroMatch.status === "innings_break" ||
    heroMatch.status === "super_over";

  const scoreCardContent = (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.14] bg-[#0B1220]/90 p-3.5 shadow-[0_16px_40px_rgba(2,6,23,0.65)] backdrop-blur-md sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold tracking-wide text-slate-300">
            {heroMatch.tournamentName}
          </p>
          <p className="truncate text-[10px] text-slate-400">
            {heroMatch.matchLabel}
            {heroMatch.venue ? ` · ${heroMatch.venue}` : ""}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase",
            heroMatch.isDemo
              ? "border border-lime-400/30 bg-lime-400/12 text-lime-300"
              : isLive
                ? "border border-[#22C55E]/40 bg-[#22C55E]/15 text-[#4ADE80]"
                : "border border-white/15 bg-white/[0.08] text-slate-200"
          )}
        >
          {isLive && !heroMatch.isDemo ? (
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22C55E] opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
            </span>
          ) : null}
          {heroMatch.statusLabel}
        </span>
      </div>

      <div className="space-y-2 border-y border-white/[0.08] py-2.5">
        {[heroMatch.homeTeam, heroMatch.awayTeam].map((team) => (
          <div key={team.shortCode + team.name} className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  "flex h-6 w-10 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold tracking-wider",
                  team.isBatting
                    ? "bg-[#22C55E]/20 text-[#4ADE80] ring-1 ring-inset ring-[#22C55E]/35"
                    : "bg-white/[0.07] text-slate-300 ring-1 ring-inset ring-white/10"
                )}
              >
                {team.shortCode}
              </span>
              <span className="truncate text-xs font-semibold text-white sm:text-[13px]">
                {team.name}
              </span>
              {team.isBatting ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#22C55E]" aria-label="Batting" />
              ) : null}
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums">
              <span className="text-sm font-bold text-white">{team.score}</span>
              {team.overs ? (
                <span className="ml-1.5 text-[10px] text-slate-400">({team.overs})</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <p className="mt-2 truncate text-[10px] text-slate-400 sm:text-[11px]">{heroMatch.summary}</p>
    </div>
  );

  return (
    <section className="relative flex flex-1 items-center overflow-hidden bg-[#0B1220] py-10 sm:py-14 lg:py-16">
      {/* Subtle controlled ambient background glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.5) 1px, transparent 1px)",
            backgroundSize: "72px 72px",
            maskImage: "radial-gradient(ellipse 75% 65% at 50% 25%, black, transparent)",
          }}
        />
        <motion.div
          animate={{ opacity: [0.16, 0.24, 0.16], scale: [1, 1.04, 1] }}
          transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
          className="absolute -right-24 top-10 h-[420px] w-[420px] rounded-full bg-[#22C55E]/25 blur-[110px]"
        />
        <div className="absolute -left-40 top-24 h-[320px] w-[320px] rounded-full bg-[#16A34A]/10 blur-[110px]" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Headline & CTAs */}
          <div className="lg:col-span-6">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
              className="inline-flex items-center gap-2 rounded-full border border-[#22C55E]/25 bg-[#22C55E]/[0.08] px-3 py-1 text-xs font-medium text-[#86EFAC]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
              <span>Multi-Tournament Cricket Platform</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.52, delay: 0.06, ease: EASE_OUT_EXPO }}
              className="mt-5 text-[2.4rem] font-extrabold leading-[1.06] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.5rem]"
            >
              Where Cricket Meets{" "}
              <span className="bg-gradient-to-r from-[#22C55E] to-[#A3E635] bg-clip-text text-transparent">
                Competition.
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.14, ease: EASE_OUT_EXPO }}
              className="mt-4 text-sm font-semibold tracking-tight text-slate-200 sm:text-base"
            >
              One Platform. Every Tournament. Every Player. Every Ball.
            </motion.p>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2, ease: EASE_OUT_EXPO }}
              className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-[15px]"
            >
              Manage cricket tournaments, build teams through live auctions, track every ball and
              celebrate every performance — all in one place.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.26, ease: EASE_OUT_EXPO }}
              className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
            >
              <Link
                href="/tournaments"
                className="group inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-6 text-sm font-semibold text-[#05140A] shadow-[0_0_32px_rgba(34,197,94,0.28)] transition-all duration-200 hover:scale-[1.02] hover:bg-[#34D36E] hover:shadow-[0_0_38px_rgba(34,197,94,0.42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] sm:w-auto"
              >
                <span>Explore Tournaments</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>

              <Link
                href="/register"
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-white/[0.14] bg-[#111C2E]/80 px-6 text-sm font-semibold text-white transition-all duration-200 hover:scale-[1.02] hover:border-[#22C55E]/45 hover:bg-[#16243A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220] sm:w-auto"
              >
                <UserPlus className="h-4 w-4 text-[#22C55E]" />
                <span>Register as Player</span>
              </Link>
            </motion.div>
          </div>

          {/* Right Column: Stadium Visual Composition + Scoreboard Overlay */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.12, ease: EASE_OUT_EXPO }}
            className="relative lg:col-span-6"
          >
            {/* Outer soft rim glow */}
            <div
              aria-hidden="true"
              className="absolute -inset-1 rounded-[22px] bg-gradient-to-tr from-[#22C55E]/25 via-transparent to-[#84CC16]/15 opacity-70 blur-xl"
            />

            <div className="relative overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111C2E] shadow-[0_24px_64px_rgba(2,6,23,0.65)]">
              <div className="relative aspect-[4/3] w-full overflow-hidden">
                <Image
                  src="/images/hero-stadium.jpg"
                  alt="Professional cricket stadium illuminated under floodlights at night with a batsman taking guard"
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover object-[center_42%]"
                />
                {/* Controlled contrast vignette */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#0B1220] via-[#0B1220]/30 to-[#0B1220]/25"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-[#0B1220]/35 via-transparent to-transparent"
                />

                {/* Top-left live tournament indicator */}
                <div className="absolute left-3.5 top-3.5 inline-flex items-center gap-2 rounded-full border border-white/[0.16] bg-[#0B1220]/75 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md sm:left-4 sm:top-4">
                  <Radio className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>
                    {heroMatch.isDemo ? "Live Scoring Ready" : "Live Match Feed"}
                  </span>
                </div>

                {/* Bottom floating live-score card overlay */}
                <div className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4">
                  {heroMatch.matchId ? (
                    <Link
                      href={`/matches/${heroMatch.matchId}`}
                      className="block rounded-xl transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
                    >
                      {scoreCardContent}
                    </Link>
                  ) : (
                    scoreCardContent
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
