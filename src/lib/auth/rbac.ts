import type { RoleCode } from "@/domain/types/database";

export interface RoleDefinition {
  code: RoleCode;
  name: string;
  shortLabel: string;
  scope: "global" | "tournament";
  description: string;
}

export const ROLE_DEFINITIONS: Record<RoleCode, RoleDefinition> = {
  super_admin: {
    code: "super_admin",
    name: "Global Super Admin",
    shortLabel: "Super Admin",
    scope: "global",
    description: "Complete platform access across all tournaments, users, roles, and configurations.",
  },
  tournament_admin: {
    code: "tournament_admin",
    name: "Tournament Admin",
    shortLabel: "Tournament Admin",
    scope: "tournament",
    description: "Manage assigned tournaments, registrations, teams, auctions, and matches.",
  },
  captain: {
    code: "captain",
    name: "Team Captain",
    shortLabel: "Captain",
    scope: "tournament",
    description: "Participate in live auctions, inspect team purse, and manage assigned squad.",
  },
  player: {
    code: "player",
    name: "Player",
    shortLabel: "Player",
    scope: "tournament",
    description: "Maintain profile, self-register for tournaments, and view personal performance.",
  },
  scorer: {
    code: "scorer",
    name: "Match Scorer",
    shortLabel: "Scorer",
    scope: "tournament",
    description: "Record and correct ball-by-ball scoring for assigned matches.",
  },
  public_viewer: {
    code: "public_viewer",
    name: "Public Viewer",
    shortLabel: "Viewer",
    scope: "global",
    description: "View published tournaments, live matches, scorecards, fixtures, and leaderboards.",
  },
};

export const GLOBAL_ASSIGNABLE_ROLES: RoleCode[] = ["super_admin", "player", "public_viewer"];
export const TOURNAMENT_ASSIGNABLE_ROLES: RoleCode[] = [
  "tournament_admin",
  "captain",
  "player",
  "scorer",
];

export const PROTECTED_ROUTE_PREFIXES = ["/admin", "/profile", "/reports", "/register"] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isSafeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  return candidate;
}

export function canAccessAdminConsole(globalRoles: RoleCode[], tournamentRoles: RoleCode[]): boolean {
  return globalRoles.includes("super_admin") || tournamentRoles.includes("tournament_admin");
}
