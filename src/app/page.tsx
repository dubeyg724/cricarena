import type { Metadata } from "next";
import { HomepageView } from "@/components/home/homepage-view";
import { getHomepageData } from "@/domain/services/homepage.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "CricArena — Where Cricket Meets Competition",
  description:
    "Manage cricket tournaments, build teams through live auctions, track every ball and celebrate every performance — all in one place.",
};

export default async function HomePage() {
  const data = await getHomepageData();
  return <HomepageView data={data} />;
}
