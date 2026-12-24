"use client";

import { MotionConfig } from "motion/react";
import { SiteHeader } from "@/components/home/site-header";
import { HeroSection } from "@/components/home/hero-section";
import { SiteFooter } from "@/components/home/site-footer";
import type { HomepageData } from "@/domain/services/homepage.service";

interface HomepageViewProps {
  data: HomepageData;
}

export function HomepageView({ data }: HomepageViewProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-svh flex-col overflow-x-clip bg-[#0B1220] text-white selection:bg-[#22C55E]/30 selection:text-white">
        <SiteHeader
          isAuthenticated={data.isAuthenticated}
          userDisplayName={data.userDisplayName}
        />

        <main className="flex flex-1 flex-col">
          <HeroSection heroMatch={data.heroMatch} />
        </main>

        <SiteFooter />
      </div>
    </MotionConfig>
  );
}
