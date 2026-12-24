export type RoleCode =
  | "super_admin"
  | "tournament_admin"
  | "captain"
  | "player"
  | "scorer"
  | "public_viewer";

export type AccountStatus = "active" | "suspended" | "pending_verification" | "deactivated";

export type TournamentFormat = "t10" | "t20" | "odi" | "test" | "custom";

export type TournamentStatus =
  | "draft"
  | "registration_open"
  | "registration_closed"
  | "auction_scheduled"
  | "auction_live"
  | "upcoming"
  | "live"
  | "completed"
  | "archived"
  | "cancelled";

export type RegistrationStatus = "pending" | "approved" | "rejected" | "withdrawn";
export type RegistrationSource = "self" | "admin" | "import";

export type PlayerSpecialization = "batsman" | "bowler" | "all_rounder" | "wicket_keeper";
export type BattingStyle = "right_hand_bat" | "left_hand_bat";
export type BowlingStyle =
  | "right_arm_fast"
  | "right_arm_medium"
  | "right_arm_off_spin"
  | "right_arm_leg_spin"
  | "left_arm_fast"
  | "left_arm_medium"
  | "left_arm_orthodox"
  | "left_arm_chinaman"
  | "none";

export type AuctionSessionStatus =
  | "draft"
  | "scheduled"
  | "live"
  | "paused"
  | "completed"
  | "cancelled";

export type AuctionPlayerStatus = "pending" | "bidding" | "sold" | "unsold" | "withdrawn";
export type AuctionOutcome = "sold" | "unsold" | "withdrawn" | "manual_sold" | "manual_unsold";

export type PurseTransactionType =
  | "initial_allocation"
  | "player_purchase"
  | "purchase_reversal"
  | "manual_credit"
  | "manual_debit";

export type MatchStatus =
  | "scheduled"
  | "toss_done"
  | "live"
  | "innings_break"
  | "super_over"
  | "completed"
  | "tied"
  | "no_result"
  | "abandoned"
  | "cancelled";

export type MatchStage =
  | "league"
  | "qualifier_1"
  | "eliminator"
  | "qualifier_2"
  | "quarter_final"
  | "semi_final"
  | "final"
  | "exhibition";

export type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye" | "penalty";

export type DismissalType =
  | "bowled"
  | "caught"
  | "caught_and_bowled"
  | "lbw"
  | "run_out"
  | "stumped"
  | "hit_wicket"
  | "retired_hurt"
  | "retired_out"
  | "obstructing_field"
  | "timed_out"
  | "hit_ball_twice";

export interface Season {
  id: string;
  name: string;
  slug: string;
  year: number;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean;
}

export interface Tournament {
  id: string;
  season_id: string | null;
  name: string;
  short_name: string;
  slug: string;
  season_label: string;
  format: TournamentFormat;
  overs_per_innings: number;
  status: TournamentStatus;
  city: string | null;
  venue_summary: string | null;
  banner_url: string | null;
  logo_url: string | null;
  description: string | null;
  currency_code: "INR";
  start_date: string | null;
  end_date: string | null;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  is_published: boolean;
  created_at: string;
}

export interface TournamentSettings {
  tournament_id: string;
  default_initial_purse_paise: number;
  default_base_price_paise: number;
  default_bid_increment_paise: number;
  min_squad_size: number;
  max_squad_size: number;
  max_overseas_players: number | null;
  allow_self_registration: boolean;
  require_registration_approval: boolean;
  super_over_enabled: boolean;
  balls_per_over: number;
  points_for_win: number;
  points_for_tie: number;
  points_for_no_result: number;
  points_for_loss: number;
}

export interface Player {
  id: string;
  player_code: string;
  user_id: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  full_name: string;
  date_of_birth: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PlayerProfile {
  player_id: string;
  avatar_url: string | null;
  jersey_number: number | null;
  specialization: PlayerSpecialization;
  batting_style: BattingStyle;
  bowling_style: BowlingStyle;
  city: string | null;
  state: string | null;
  country: string;
  is_overseas: boolean;
  default_base_price_paise: number;
}

export interface TournamentRegistration {
  id: string;
  tournament_id: string;
  player_id: string;
  status: RegistrationStatus;
  source: RegistrationSource;
  requested_base_price_paise: number;
  approved_base_price_paise: number | null;
  playing_role_snapshot: PlayerSpecialization;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
  players?: Pick<Player, "id" | "player_code" | "full_name" | "primary_email">;
  tournaments?: Pick<Tournament, "id" | "name" | "short_name">;
}

export interface Team {
  id: string;
  name: string;
  short_code: string;
  slug: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  home_city: string | null;
  owner_name: string | null;
}

export interface TournamentTeam {
  id: string;
  tournament_id: string;
  team_id: string;
  captain_user_id: string | null;
  captain_player_id: string | null;
  initial_purse_paise: number;
  remaining_purse_paise: number;
  spent_purse_paise: number;
  min_squad_size: number;
  max_squad_size: number;
  is_active: boolean;
  teams?: Team;
}

export interface AuctionSession {
  id: string;
  tournament_id: string;
  name: string;
  description: string | null;
  status: AuctionSessionStatus;
  scheduled_start_at: string | null;
  started_at: string | null;
  paused_at: string | null;
  completed_at: string | null;
  current_lot_player_id: string | null;
  auction_settings?: AuctionSettings;
}

export interface AuctionSettings {
  auction_session_id: string;
  initial_purse_paise: number;
  fixed_bid_increment_paise: number;
  min_squad_size: number;
  max_squad_size: number;
  timer_seconds: number;
  anti_snipe_extend_seconds: number;
  allow_manual_resolution: boolean;
  participating_team_ids: string[];
}

export interface AuctionPlayer {
  id: string;
  auction_session_id: string;
  tournament_id: string;
  player_id: string;
  registration_id: string;
  lot_number: number;
  set_name: string;
  base_price_paise: number;
  status: AuctionPlayerStatus;
  current_highest_bid_paise: number | null;
  current_highest_team_id: string | null;
  bid_sequence: number;
  lot_ends_at: string | null;
  players?: Pick<Player, "id" | "player_code" | "full_name">;
}

export interface MatchSummary {
  id: string;
  tournament_id: string;
  match_number: number;
  stage: MatchStage;
  title: string | null;
  venue: string | null;
  city: string | null;
  scheduled_at: string | null;
  overs_per_innings: number;
  status: MatchStatus;
  result_summary: string | null;
  home_team_id: string;
  away_team_id: string;
}

export interface PlatformOverview {
  isConnected: boolean;
  tournamentCount: number;
  liveTournamentCount: number;
  playerCount: number;
  teamCount: number;
  upcomingMatchesCount: number;
  pendingRegistrationsCount: number;
  totalMatchesCount: number;
  liveMatchesCount: number;
  tournaments: Tournament[];
  pendingRegistrations: TournamentRegistration[];
  upcomingMatches: MatchSummary[];
  recentActivity: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }>;
  roleSummary: Array<{ code: RoleCode; name: string; scope: string }>;
}

export interface ActionResult<T = void> {
  success: boolean;
  data?: T;
  error?: string;
}
