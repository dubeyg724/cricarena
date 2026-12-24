-- ============================================================================
-- Migration 00003: Auctions, Immutable Bid History, Results & Purse Ledger
-- Multi-Tournament Cricket Management Platform (CricArena)
-- All financial values are stored as BIGINT integer paise (1 INR = 100 paise)
-- ============================================================================

-- ============================================================================
-- 16. auction_sessions
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auction_sessions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id         UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  name                  TEXT NOT NULL,
  description           TEXT,
  status                public.auction_session_status NOT NULL DEFAULT 'draft',
  scheduled_start_at    TIMESTAMPTZ,
  started_at            TIMESTAMPTZ,
  paused_at             TIMESTAMPTZ,
  completed_at          TIMESTAMPTZ,
  current_lot_player_id UUID, -- FK added after auction_players is created
  created_by            UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_as_name_nonempty CHECK (btrim(name) <> '')
);

CREATE INDEX IF NOT EXISTS idx_as_tournament ON public.auction_sessions(tournament_id);
CREATE INDEX IF NOT EXISTS idx_as_status ON public.auction_sessions(status);

CREATE TRIGGER trg_auction_sessions_updated_at
  BEFORE UPDATE ON public.auction_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 17. auction_settings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auction_settings (
  auction_session_id         UUID PRIMARY KEY REFERENCES public.auction_sessions(id) ON DELETE CASCADE,
  initial_purse_paise        BIGINT NOT NULL DEFAULT 1000000000, -- ₹1,00,00,000
  fixed_bid_increment_paise  BIGINT NOT NULL DEFAULT 2500000,    -- ₹25,000
  min_squad_size             INTEGER NOT NULL DEFAULT 11,
  max_squad_size             INTEGER NOT NULL DEFAULT 18,
  timer_seconds              INTEGER NOT NULL DEFAULT 30,
  anti_snipe_extend_seconds  INTEGER NOT NULL DEFAULT 10,
  allow_manual_resolution    BOOLEAN NOT NULL DEFAULT TRUE,
  reserve_min_purse_for_squad BOOLEAN NOT NULL DEFAULT FALSE,
  participating_team_ids     UUID[] NOT NULL DEFAULT '{}'::uuid[],
  currency_code              CHAR(3) NOT NULL DEFAULT 'INR',
  updated_by                 UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_aset_purse_nonneg CHECK (initial_purse_paise >= 0),
  CONSTRAINT chk_aset_increment_pos CHECK (fixed_bid_increment_paise > 0),
  CONSTRAINT chk_aset_squad_bounds CHECK (min_squad_size >= 1 AND max_squad_size >= min_squad_size),
  CONSTRAINT chk_aset_timer CHECK (timer_seconds BETWEEN 5 AND 300),
  CONSTRAINT chk_aset_snipe CHECK (anti_snipe_extend_seconds BETWEEN 0 AND 60),
  CONSTRAINT chk_aset_currency CHECK (currency_code = 'INR')
);

CREATE TRIGGER trg_auction_settings_updated_at
  BEFORE UPDATE ON public.auction_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 18. auction_players
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auction_players (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_session_id        UUID NOT NULL REFERENCES public.auction_sessions(id) ON DELETE CASCADE,
  tournament_id             UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id                 UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  registration_id           UUID NOT NULL REFERENCES public.tournament_registrations(id) ON DELETE RESTRICT,
  lot_number                INTEGER NOT NULL,
  set_name                  TEXT NOT NULL DEFAULT 'Marquee',
  base_price_paise          BIGINT NOT NULL,
  status                    public.auction_player_status NOT NULL DEFAULT 'pending',
  current_highest_bid_paise BIGINT,
  current_highest_team_id   UUID REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  bid_sequence              INTEGER NOT NULL DEFAULT 0,
  lot_started_at            TIMESTAMPTZ,
  lot_ends_at               TIMESTAMPTZ,
  reopened_count            INTEGER NOT NULL DEFAULT 0,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (auction_session_id, player_id),
  UNIQUE (auction_session_id, lot_number),
  CONSTRAINT chk_ap_lot_positive CHECK (lot_number > 0),
  CONSTRAINT chk_ap_base_nonneg CHECK (base_price_paise >= 0),
  CONSTRAINT chk_ap_highest_nonneg CHECK (current_highest_bid_paise IS NULL OR current_highest_bid_paise >= base_price_paise),
  CONSTRAINT chk_ap_seq_nonneg CHECK (bid_sequence >= 0)
);

CREATE INDEX IF NOT EXISTS idx_ap_session_status ON public.auction_players(auction_session_id, status, lot_number);
CREATE INDEX IF NOT EXISTS idx_ap_tournament_player ON public.auction_players(tournament_id, player_id);

-- Attach deferred FK from auction_sessions.current_lot_player_id -> auction_players(id)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_as_current_lot_player'
  ) THEN
    ALTER TABLE public.auction_sessions
      ADD CONSTRAINT fk_as_current_lot_player
      FOREIGN KEY (current_lot_player_id) REFERENCES public.auction_players(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Enforce approved registration before a player enters the auction pool
CREATE OR REPLACE FUNCTION public.enforce_auction_player_eligibility()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_session_tournament_id UUID;
  v_reg_tournament_id UUID;
  v_reg_player_id UUID;
  v_reg_status public.registration_status;
BEGIN
  SELECT tournament_id INTO v_session_tournament_id
  FROM public.auction_sessions
  WHERE id = NEW.auction_session_id;

  IF v_session_tournament_id IS NULL THEN
    RAISE EXCEPTION 'Auction session % does not exist.', NEW.auction_session_id;
  END IF;

  IF NEW.tournament_id <> v_session_tournament_id THEN
    RAISE EXCEPTION 'auction_players.tournament_id must match auction_sessions.tournament_id.';
  END IF;

  SELECT tournament_id, player_id, status
    INTO v_reg_tournament_id, v_reg_player_id, v_reg_status
  FROM public.tournament_registrations
  WHERE id = NEW.registration_id;

  IF v_reg_tournament_id <> NEW.tournament_id OR v_reg_player_id <> NEW.player_id THEN
    RAISE EXCEPTION 'Registration % does not match tournament/player.', NEW.registration_id;
  END IF;

  IF TG_OP = 'INSERT' AND v_reg_status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved tournament registrations can enter the auction pool (current status: %).', v_reg_status;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_ap_eligibility
  BEFORE INSERT OR UPDATE ON public.auction_players
  FOR EACH ROW EXECUTE FUNCTION public.enforce_auction_player_eligibility();

CREATE TRIGGER trg_auction_players_updated_at
  BEFORE UPDATE ON public.auction_players
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 19. auction_bids (IMMUTABLE bid history)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auction_bids (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_session_id UUID NOT NULL REFERENCES public.auction_sessions(id) ON DELETE CASCADE,
  auction_player_id  UUID NOT NULL REFERENCES public.auction_players(id) ON DELETE RESTRICT,
  tournament_id      UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  tournament_team_id UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  bidder_user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  bid_sequence       INTEGER NOT NULL,
  amount_paise       BIGINT NOT NULL,
  increment_paise    BIGINT NOT NULL,
  is_opening_bid     BOOLEAN NOT NULL DEFAULT FALSE,
  server_received_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (auction_player_id, bid_sequence),
  CONSTRAINT chk_ab_seq_pos CHECK (bid_sequence > 0),
  CONSTRAINT chk_ab_amount_pos CHECK (amount_paise > 0),
  CONSTRAINT chk_ab_inc_pos CHECK (increment_paise > 0)
);

CREATE INDEX IF NOT EXISTS idx_ab_lot_seq ON public.auction_bids(auction_player_id, bid_sequence DESC);
CREATE INDEX IF NOT EXISTS idx_ab_team ON public.auction_bids(tournament_team_id);
CREATE INDEX IF NOT EXISTS idx_ab_session ON public.auction_bids(auction_session_id, server_received_at DESC);

CREATE TRIGGER trg_auction_bids_immutable
  BEFORE UPDATE OR DELETE ON public.auction_bids
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- ============================================================================
-- 20. auction_results (prevents duplicate purchases within a tournament)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auction_results (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_session_id UUID NOT NULL REFERENCES public.auction_sessions(id) ON DELETE CASCADE,
  auction_player_id  UUID NOT NULL REFERENCES public.auction_players(id) ON DELETE RESTRICT,
  tournament_id      UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id          UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  winning_team_id    UUID REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  winning_bid_id     UUID REFERENCES public.auction_bids(id) ON DELETE RESTRICT,
  outcome            public.auction_outcome NOT NULL,
  final_price_paise  BIGINT,
  is_active_result   BOOLEAN NOT NULL DEFAULT TRUE,
  resolution_reason  TEXT,
  resolved_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at        TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_ar_sold_integrity CHECK (
    (outcome IN ('sold', 'manual_sold') AND winning_team_id IS NOT NULL AND final_price_paise IS NOT NULL AND final_price_paise >= 0)
    OR (outcome IN ('unsold', 'withdrawn', 'manual_unsold') AND winning_team_id IS NULL)
  )
);

-- Hard database guarantee: a player cannot be actively sold twice in the same tournament!
CREATE UNIQUE INDEX IF NOT EXISTS uq_ar_active_sold_per_tournament
  ON public.auction_results(tournament_id, player_id)
  WHERE is_active_result = TRUE AND outcome IN ('sold', 'manual_sold');

CREATE UNIQUE INDEX IF NOT EXISTS uq_ar_active_per_lot
  ON public.auction_results(auction_player_id)
  WHERE is_active_result = TRUE;

CREATE INDEX IF NOT EXISTS idx_ar_tournament ON public.auction_results(tournament_id);
CREATE INDEX IF NOT EXISTS idx_ar_team ON public.auction_results(winning_team_id);

-- ============================================================================
-- 21. purse_transactions (IMMUTABLE financial ledger in integer paise)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.purse_transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id       UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  tournament_team_id  UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  auction_result_id   UUID REFERENCES public.auction_results(id) ON DELETE RESTRICT,
  player_id           UUID REFERENCES public.players(id) ON DELETE RESTRICT,
  transaction_type    public.purse_transaction_type NOT NULL,
  amount_delta_paise  BIGINT NOT NULL, -- positive = credit, negative = debit
  balance_after_paise BIGINT NOT NULL,
  reference_note      TEXT NOT NULL,
  created_by          UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_pt_balance_nonneg CHECK (balance_after_paise >= 0),
  CONSTRAINT chk_pt_nonzero_delta CHECK (amount_delta_paise <> 0),
  CONSTRAINT chk_pt_sign CHECK (
    (transaction_type IN ('initial_allocation', 'purchase_reversal', 'manual_credit') AND amount_delta_paise > 0)
    OR (transaction_type IN ('player_purchase', 'manual_debit') AND amount_delta_paise < 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_pt_team_time ON public.purse_transactions(tournament_team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pt_tournament ON public.purse_transactions(tournament_id);

CREATE TRIGGER trg_purse_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.purse_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- ============================================================================
-- Atomic RPC: initialize_team_purse
-- ============================================================================

CREATE OR REPLACE FUNCTION public.initialize_team_purse(
  p_tournament_team_id UUID,
  p_amount_paise       BIGINT,
  p_reason             TEXT DEFAULT 'Initial tournament purse allocation'
)
RETURNS public.purse_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team public.tournament_teams%ROWTYPE;
  v_tx public.purse_transactions%ROWTYPE;
  v_actor UUID := auth.uid();
BEGIN
  IF p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Initial purse amount must be greater than zero paise.';
  END IF;

  SELECT * INTO v_team
  FROM public.tournament_teams
  WHERE id = p_tournament_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament team % not found.', p_tournament_team_id;
  END IF;

  IF NOT public.is_tournament_admin(v_team.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only super admin or assigned tournament admin can initialize team purse.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.purse_transactions
    WHERE tournament_team_id = p_tournament_team_id
      AND transaction_type = 'initial_allocation'
  ) THEN
    RAISE EXCEPTION 'Initial purse has already been allocated for this team. Use manual credit/debit for adjustments.';
  END IF;

  UPDATE public.tournament_teams
  SET initial_purse_paise = p_amount_paise,
      remaining_purse_paise = remaining_purse_paise + p_amount_paise
  WHERE id = p_tournament_team_id
  RETURNING * INTO v_team;

  INSERT INTO public.purse_transactions (
    tournament_id,
    tournament_team_id,
    transaction_type,
    amount_delta_paise,
    balance_after_paise,
    reference_note,
    created_by
  ) VALUES (
    v_team.tournament_id,
    v_team.id,
    'initial_allocation',
    p_amount_paise,
    v_team.remaining_purse_paise,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Initial tournament purse allocation'),
    v_actor
  )
  RETURNING * INTO v_tx;

  PERFORM public.write_audit_log(
    'purse.initialized',
    'tournament_teams',
    v_team.id,
    v_team.tournament_id,
    NULL,
    jsonb_build_object('initial_purse_paise', p_amount_paise, 'remaining_purse_paise', v_team.remaining_purse_paise),
    jsonb_build_object('transaction_id', v_tx.id),
    v_actor
  );

  RETURN v_tx;
END;
$$;

-- ============================================================================
-- Atomic RPC: add_approved_player_to_auction
-- ============================================================================

CREATE OR REPLACE FUNCTION public.add_approved_player_to_auction(
  p_auction_session_id UUID,
  p_registration_id    UUID,
  p_base_price_paise   BIGINT DEFAULT NULL,
  p_set_name           TEXT DEFAULT 'General'
)
RETURNS public.auction_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.auction_sessions%ROWTYPE;
  v_reg public.tournament_registrations%ROWTYPE;
  v_lot_no INTEGER;
  v_base BIGINT;
  v_row public.auction_players%ROWTYPE;
  v_actor UUID := auth.uid();
BEGIN
  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = p_auction_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction session % not found.', p_auction_session_id;
  END IF;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to add players to auction.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_reg
  FROM public.tournament_registrations
  WHERE id = p_registration_id;

  IF NOT FOUND OR v_reg.tournament_id <> v_session.tournament_id THEN
    RAISE EXCEPTION 'Registration does not belong to this tournament.';
  END IF;

  IF v_reg.status <> 'approved' THEN
    RAISE EXCEPTION 'Player must have an Approved registration before entering the auction pool (status: %).', v_reg.status;
  END IF;

  -- Prevent adding player already sold in this tournament
  IF EXISTS (
    SELECT 1 FROM public.auction_results
    WHERE tournament_id = v_session.tournament_id
      AND player_id = v_reg.player_id
      AND is_active_result = TRUE
      AND outcome IN ('sold', 'manual_sold')
  ) THEN
    RAISE EXCEPTION 'Player has already been purchased in this tournament.';
  END IF;

  SELECT COALESCE(MAX(lot_number), 0) + 1 INTO v_lot_no
  FROM public.auction_players
  WHERE auction_session_id = p_auction_session_id;

  v_base := COALESCE(p_base_price_paise, v_reg.approved_base_price_paise, v_reg.requested_base_price_paise);

  INSERT INTO public.auction_players (
    auction_session_id,
    tournament_id,
    player_id,
    registration_id,
    lot_number,
    set_name,
    base_price_paise,
    status
  ) VALUES (
    p_auction_session_id,
    v_session.tournament_id,
    v_reg.player_id,
    v_reg.id,
    v_lot_no,
    COALESCE(NULLIF(btrim(p_set_name), ''), 'General'),
    v_base,
    'pending'
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    'auction.player_added',
    'auction_players',
    v_row.id,
    v_session.tournament_id,
    NULL,
    to_jsonb(v_row),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- Atomic RPC: control_auction_session (start | pause | resume | complete)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.control_auction_session(
  p_session_id UUID,
  p_action     TEXT
)
RETURNS public.auction_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.auction_sessions%ROWTYPE;
  v_actor UUID := auth.uid();
  v_new_status public.auction_session_status;
BEGIN
  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction session % not found.', p_session_id;
  END IF;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to control auction.'
      USING ERRCODE = '42501';
  END IF;

  CASE p_action
    WHEN 'start' THEN
      IF v_session.status NOT IN ('draft', 'scheduled') THEN
        RAISE EXCEPTION 'Cannot start auction from status %.', v_session.status;
      END IF;
      v_new_status := 'live';
      UPDATE public.auction_sessions
      SET status = v_new_status, started_at = timezone('utc', now()), paused_at = NULL
      WHERE id = p_session_id
      RETURNING * INTO v_session;
    WHEN 'pause' THEN
      IF v_session.status <> 'live' THEN
        RAISE EXCEPTION 'Only a live auction can be paused.';
      END IF;
      v_new_status := 'paused';
      UPDATE public.auction_sessions
      SET status = v_new_status, paused_at = timezone('utc', now())
      WHERE id = p_session_id
      RETURNING * INTO v_session;
    WHEN 'resume' THEN
      IF v_session.status <> 'paused' THEN
        RAISE EXCEPTION 'Only a paused auction can be resumed.';
      END IF;
      v_new_status := 'live';
      UPDATE public.auction_sessions
      SET status = v_new_status, paused_at = NULL
      WHERE id = p_session_id
      RETURNING * INTO v_session;
    WHEN 'complete' THEN
      IF v_session.status NOT IN ('live', 'paused') THEN
        RAISE EXCEPTION 'Cannot complete auction from status %.', v_session.status;
      END IF;
      v_new_status := 'completed';
      UPDATE public.auction_sessions
      SET status = v_new_status, completed_at = timezone('utc', now()), current_lot_player_id = NULL
      WHERE id = p_session_id
      RETURNING * INTO v_session;
    ELSE
      RAISE EXCEPTION 'Invalid auction control action: %', p_action;
  END CASE;

  PERFORM public.write_audit_log(
    'auction.' || p_action,
    'auction_sessions',
    v_session.id,
    v_session.tournament_id,
    NULL,
    jsonb_build_object('status', v_session.status),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_session;
END;
$$;

-- ============================================================================
-- Atomic RPC: place_auction_bid
-- Row-locked concurrency-safe server validation of every bidding rule
-- ============================================================================

CREATE OR REPLACE FUNCTION public.place_auction_bid(
  p_auction_player_id  UUID,
  p_tournament_team_id UUID,
  p_amount_paise       BIGINT,
  p_expected_sequence  INTEGER DEFAULT NULL
)
RETURNS public.auction_bids
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_lot public.auction_players%ROWTYPE;
  v_session public.auction_sessions%ROWTYPE;
  v_settings public.auction_settings%ROWTYPE;
  v_team public.tournament_teams%ROWTYPE;
  v_reg_status public.registration_status;
  v_current_squad_count INTEGER;
  v_min_required_bid BIGINT;
  v_next_seq INTEGER;
  v_is_opening BOOLEAN;
  v_bid public.auction_bids%ROWTYPE;
  v_new_lot_ends_at TIMESTAMPTZ;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place a bid.' USING ERRCODE = '42501';
  END IF;

  -- Lock order: auction_players -> auction_sessions -> tournament_teams (consistent deadlock-free order)
  SELECT * INTO v_lot
  FROM public.auction_players
  WHERE id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction player lot % not found.', p_auction_player_id;
  END IF;

  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = v_lot.auction_session_id
  FOR UPDATE;

  SELECT * INTO v_settings
  FROM public.auction_settings
  WHERE auction_session_id = v_session.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction settings not configured for session %.', v_session.id;
  END IF;

  SELECT * INTO v_team
  FROM public.tournament_teams
  WHERE id = p_tournament_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament team % not found.', p_tournament_team_id;
  END IF;

  -- 1. Validate session state
  IF v_session.status <> 'live' THEN
    RAISE EXCEPTION 'Bidding rejected: auction session is % (must be live).', v_session.status;
  END IF;

  -- 2. Validate lot state
  IF v_lot.status <> 'bidding' THEN
    RAISE EXCEPTION 'Bidding rejected: player lot status is % (must be bidding).', v_lot.status;
  END IF;

  -- 3. Check timer expiration if set
  IF v_lot.lot_ends_at IS NOT NULL AND timezone('utc', now()) > v_lot.lot_ends_at THEN
    RAISE EXCEPTION 'Bidding rejected: auction lot timer has expired.';
  END IF;

  -- 4. Validate caller is authorized captain of the bidding team
  IF NOT (v_team.captain_user_id = v_actor AND v_team.is_active = TRUE) THEN
    RAISE EXCEPTION 'Unauthorized: only the assigned captain of this team can place bids for it.'
      USING ERRCODE = '42501';
  END IF;

  -- 5. Validate team belongs to same tournament and participating team list
  IF v_team.tournament_id <> v_lot.tournament_id THEN
    RAISE EXCEPTION 'Bidding rejected: team does not belong to this tournament.';
  END IF;

  IF array_length(v_settings.participating_team_ids, 1) IS NOT NULL
     AND NOT (v_team.id = ANY(v_settings.participating_team_ids)) THEN
    RAISE EXCEPTION 'Bidding rejected: team is not enabled for this auction session.';
  END IF;

  -- 6. Validate registration still approved and player not already sold
  SELECT status INTO v_reg_status
  FROM public.tournament_registrations
  WHERE id = v_lot.registration_id;

  IF v_reg_status <> 'approved' THEN
    RAISE EXCEPTION 'Bidding rejected: player registration is no longer approved (%).', v_reg_status;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.auction_results
    WHERE tournament_id = v_lot.tournament_id
      AND player_id = v_lot.player_id
      AND is_active_result = TRUE
      AND outcome IN ('sold', 'manual_sold')
  ) THEN
    RAISE EXCEPTION 'Bidding rejected: player has already been sold in this tournament.';
  END IF;

  -- 7. Optimistic concurrency check for simultaneous bids
  IF p_expected_sequence IS NOT NULL AND p_expected_sequence <> v_lot.bid_sequence THEN
    RAISE EXCEPTION 'Concurrent bid conflict: expected sequence %, current sequence is %. Please refresh and bid again.',
      p_expected_sequence, v_lot.bid_sequence
      USING ERRCODE = '40001';
  END IF;

  -- 8. Disallow consecutive self-outbidding
  IF v_lot.current_highest_team_id = v_team.id THEN
    RAISE EXCEPTION 'Bidding rejected: your team already holds the highest bid.';
  END IF;

  -- 9. Validate squad size cap
  SELECT COUNT(*) INTO v_current_squad_count
  FROM public.team_members
  WHERE tournament_team_id = v_team.id
    AND is_active = TRUE;

  IF v_current_squad_count >= LEAST(v_team.max_squad_size, v_settings.max_squad_size) THEN
    RAISE EXCEPTION 'Bidding rejected: team has already reached maximum squad size (%).',
      LEAST(v_team.max_squad_size, v_settings.max_squad_size);
  END IF;

  -- 10. Validate bid amount against base price and fixed increment
  IF v_lot.current_highest_bid_paise IS NULL THEN
    v_is_opening := TRUE;
    v_min_required_bid := v_lot.base_price_paise;
    IF p_amount_paise < v_min_required_bid THEN
      RAISE EXCEPTION 'Opening bid (% paise) must meet or exceed base price (% paise).',
        p_amount_paise, v_min_required_bid;
    END IF;
  ELSE
    v_is_opening := FALSE;
    v_min_required_bid := v_lot.current_highest_bid_paise + v_settings.fixed_bid_increment_paise;
    IF p_amount_paise < v_min_required_bid THEN
      RAISE EXCEPTION 'Bid (% paise) must equal or exceed current highest bid plus fixed increment (% paise).',
        p_amount_paise, v_min_required_bid;
    END IF;
  END IF;

  -- 11. Validate team remaining purse (prevent overspending)
  IF p_amount_paise > v_team.remaining_purse_paise THEN
    RAISE EXCEPTION 'Insufficient purse: bid (% paise) exceeds remaining purse (% paise).',
      p_amount_paise, v_team.remaining_purse_paise;
  END IF;

  -- 12. Commit immutable bid history and update current lot
  v_next_seq := v_lot.bid_sequence + 1;

  INSERT INTO public.auction_bids (
    auction_session_id,
    auction_player_id,
    tournament_id,
    tournament_team_id,
    bidder_user_id,
    bid_sequence,
    amount_paise,
    increment_paise,
    is_opening_bid
  ) VALUES (
    v_session.id,
    v_lot.id,
    v_lot.tournament_id,
    v_team.id,
    v_actor,
    v_next_seq,
    p_amount_paise,
    v_settings.fixed_bid_increment_paise,
    v_is_opening
  )
  RETURNING * INTO v_bid;

  v_new_lot_ends_at := v_lot.lot_ends_at;
  IF v_settings.anti_snipe_extend_seconds > 0 THEN
    v_new_lot_ends_at := GREATEST(
      COALESCE(v_lot.lot_ends_at, timezone('utc', now())),
      timezone('utc', now()) + make_interval(secs => v_settings.anti_snipe_extend_seconds)
    );
  END IF;

  UPDATE public.auction_players
  SET current_highest_bid_paise = p_amount_paise,
      current_highest_team_id = v_team.id,
      bid_sequence = v_next_seq,
      lot_ends_at = v_new_lot_ends_at
  WHERE id = v_lot.id;

  PERFORM public.write_audit_log(
    'auction.bid_placed',
    'auction_bids',
    v_bid.id,
    v_lot.tournament_id,
    jsonb_build_object('previous_bid_paise', v_lot.current_highest_bid_paise, 'previous_seq', v_lot.bid_sequence),
    jsonb_build_object('amount_paise', p_amount_paise, 'bid_sequence', v_next_seq, 'team_id', v_team.id),
    jsonb_build_object('auction_player_id', v_lot.id),
    v_actor
  );

  RETURN v_bid;
END;
$$;

-- ============================================================================
-- Atomic RPC: finalize_auction_lot
-- Handles: start_bidding | sold | unsold | withdrawn | reopen | manual_sold | manual_unsold
-- ONLY winning purchase deducts final amount from team purse!
-- ============================================================================

CREATE OR REPLACE FUNCTION public.finalize_auction_lot(
  p_auction_player_id  UUID,
  p_resolution         TEXT,
  p_manual_team_id     UUID DEFAULT NULL,
  p_manual_price_paise BIGINT DEFAULT NULL,
  p_reason             TEXT DEFAULT NULL
)
RETURNS public.auction_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_lot public.auction_players%ROWTYPE;
  v_session public.auction_sessions%ROWTYPE;
  v_settings public.auction_settings%ROWTYPE;
  v_team public.tournament_teams%ROWTYPE;
  v_winning_team_id UUID;
  v_winning_bid_id UUID;
  v_final_price BIGINT;
  v_result public.auction_results%ROWTYPE;
  v_prev_result public.auction_results%ROWTYPE;
  v_squad_count INTEGER;
  v_outcome public.auction_outcome;
  v_reg_status public.registration_status;
BEGIN
  SELECT * INTO v_lot
  FROM public.auction_players
  WHERE id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction player lot % not found.', p_auction_player_id;
  END IF;

  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = v_lot.auction_session_id
  FOR UPDATE;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to manage auction lots.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings
  FROM public.auction_settings
  WHERE auction_session_id = v_session.id;

  IF p_resolution = 'start_bidding' THEN
    IF v_session.status <> 'live' THEN
      RAISE EXCEPTION 'Auction session must be live to start bidding on a lot.';
    END IF;
    IF v_lot.status NOT IN ('pending', 'unsold') THEN
      RAISE EXCEPTION 'Cannot start bidding for lot in status %.', v_lot.status;
    END IF;
    SELECT status INTO v_reg_status FROM public.tournament_registrations WHERE id = v_lot.registration_id;
    IF v_reg_status <> 'approved' THEN
      RAISE EXCEPTION 'Cannot open bidding: player registration is %.', v_reg_status;
    END IF;

    UPDATE public.auction_players
    SET status = 'bidding',
        lot_started_at = timezone('utc', now()),
        lot_ends_at = timezone('utc', now()) + make_interval(secs => COALESCE(v_settings.timer_seconds, 30))
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    UPDATE public.auction_sessions
    SET current_lot_player_id = v_lot.id
    WHERE id = v_session.id;

  ELSIF p_resolution IN ('sold', 'manual_sold') THEN
    IF p_resolution = 'sold' THEN
      IF v_lot.status <> 'bidding' THEN
        RAISE EXCEPTION 'Only an active bidding lot can be marked sold.';
      END IF;
      IF v_lot.current_highest_team_id IS NULL OR v_lot.current_highest_bid_paise IS NULL THEN
        RAISE EXCEPTION 'Cannot mark player sold with no bids placed.';
      END IF;
      v_winning_team_id := v_lot.current_highest_team_id;
      v_final_price := v_lot.current_highest_bid_paise;
      SELECT id INTO v_winning_bid_id
      FROM public.auction_bids
      WHERE auction_player_id = v_lot.id
        AND bid_sequence = v_lot.bid_sequence;
      v_outcome := 'sold';
    ELSE
      IF NOT COALESCE(v_settings.allow_manual_resolution, TRUE) THEN
        RAISE EXCEPTION 'Manual resolution is disabled for this auction session.';
      END IF;
      IF p_manual_team_id IS NULL OR p_manual_price_paise IS NULL THEN
        RAISE EXCEPTION 'Manual sold requires team ID and final price in paise.';
      END IF;
      IF p_manual_price_paise < 0 THEN
        RAISE EXCEPTION 'Manual price cannot be negative.';
      END IF;
      v_winning_team_id := p_manual_team_id;
      v_final_price := p_manual_price_paise;
      v_winning_bid_id := NULL;
      v_outcome := 'manual_sold';
    END IF;

    SELECT * INTO v_team
    FROM public.tournament_teams
    WHERE id = v_winning_team_id
    FOR UPDATE;

    IF NOT FOUND OR v_team.tournament_id <> v_lot.tournament_id THEN
      RAISE EXCEPTION 'Winning team does not belong to this tournament.';
    END IF;

    SELECT COUNT(*) INTO v_squad_count
    FROM public.team_members
    WHERE tournament_team_id = v_team.id AND is_active = TRUE;

    IF v_squad_count >= LEAST(v_team.max_squad_size, COALESCE(v_settings.max_squad_size, 999)) THEN
      RAISE EXCEPTION 'Winning team has already reached maximum squad size.';
    END IF;

    IF v_final_price > v_team.remaining_purse_paise THEN
      RAISE EXCEPTION 'Winning team has insufficient purse (% paise available, % required).',
        v_team.remaining_purse_paise, v_final_price;
    END IF;

    -- Deactivate any prior active result for this lot
    UPDATE public.auction_results
    SET is_active_result = FALSE
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE;

    INSERT INTO public.auction_results (
      auction_session_id,
      auction_player_id,
      tournament_id,
      player_id,
      winning_team_id,
      winning_bid_id,
      outcome,
      final_price_paise,
      is_active_result,
      resolution_reason,
      resolved_by
    ) VALUES (
      v_session.id,
      v_lot.id,
      v_lot.tournament_id,
      v_lot.player_id,
      v_winning_team_id,
      v_winning_bid_id,
      v_outcome,
      v_final_price,
      TRUE,
      p_reason,
      v_actor
    )
    RETURNING * INTO v_result;

    -- Deduct purse ONLY upon winning purchase
    UPDATE public.tournament_teams
    SET remaining_purse_paise = remaining_purse_paise - v_final_price,
        spent_purse_paise = spent_purse_paise + v_final_price
    WHERE id = v_team.id
    RETURNING * INTO v_team;

    IF v_final_price > 0 THEN
      INSERT INTO public.purse_transactions (
        tournament_id,
        tournament_team_id,
        auction_result_id,
        player_id,
        transaction_type,
        amount_delta_paise,
        balance_after_paise,
        reference_note,
        created_by
      ) VALUES (
        v_lot.tournament_id,
        v_team.id,
        v_result.id,
        v_lot.player_id,
        'player_purchase',
        -v_final_price,
        v_team.remaining_purse_paise,
        COALESCE(NULLIF(btrim(p_reason), ''), 'Auction winning purchase (Lot #' || v_lot.lot_number || ')'),
        v_actor
      );
    END IF;

    -- Add player to winning team squad
    INSERT INTO public.team_members (
      tournament_id,
      tournament_team_id,
      player_id,
      registration_id,
      squad_role,
      acquired_price_paise,
      acquired_via,
      is_active
    ) VALUES (
      v_lot.tournament_id,
      v_team.id,
      v_lot.player_id,
      v_lot.registration_id,
      'player',
      v_final_price,
      CASE WHEN v_outcome = 'manual_sold' THEN 'manual_auction' ELSE 'auction' END,
      TRUE
    );

    UPDATE public.auction_players
    SET status = 'sold',
        current_highest_bid_paise = v_final_price,
        current_highest_team_id = v_team.id,
        lot_ends_at = timezone('utc', now())
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    IF v_session.current_lot_player_id = v_lot.id THEN
      UPDATE public.auction_sessions SET current_lot_player_id = NULL WHERE id = v_session.id;
    END IF;

  ELSIF p_resolution IN ('unsold', 'manual_unsold', 'withdrawn') THEN
    v_outcome := CASE p_resolution
      WHEN 'unsold' THEN 'unsold'::public.auction_outcome
      WHEN 'manual_unsold' THEN 'manual_unsold'::public.auction_outcome
      ELSE 'withdrawn'::public.auction_outcome
    END;

    UPDATE public.auction_results
    SET is_active_result = FALSE
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE;

    INSERT INTO public.auction_results (
      auction_session_id,
      auction_player_id,
      tournament_id,
      player_id,
      winning_team_id,
      winning_bid_id,
      outcome,
      final_price_paise,
      is_active_result,
      resolution_reason,
      resolved_by
    ) VALUES (
      v_session.id,
      v_lot.id,
      v_lot.tournament_id,
      v_lot.player_id,
      NULL,
      NULL,
      v_outcome,
      NULL,
      TRUE,
      p_reason,
      v_actor
    );

    UPDATE public.auction_players
    SET status = CASE WHEN p_resolution = 'withdrawn' THEN 'withdrawn'::public.auction_player_status ELSE 'unsold'::public.auction_player_status END,
        lot_ends_at = timezone('utc', now())
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    IF v_session.current_lot_player_id = v_lot.id THEN
      UPDATE public.auction_sessions SET current_lot_player_id = NULL WHERE id = v_session.id;
    END IF;

  ELSIF p_resolution = 'reopen' THEN
    -- Reverse previous sold purchase cleanly with immutable reversal ledger entry
    SELECT * INTO v_prev_result
    FROM public.auction_results
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE
    FOR UPDATE;

    IF FOUND THEN
      IF v_prev_result.outcome IN ('sold', 'manual_sold') AND v_prev_result.winning_team_id IS NOT NULL THEN
        SELECT * INTO v_team
        FROM public.tournament_teams
        WHERE id = v_prev_result.winning_team_id
        FOR UPDATE;

        UPDATE public.tournament_teams
        SET remaining_purse_paise = remaining_purse_paise + COALESCE(v_prev_result.final_price_paise, 0),
            spent_purse_paise = GREATEST(0, spent_purse_paise - COALESCE(v_prev_result.final_price_paise, 0))
        WHERE id = v_team.id
        RETURNING * INTO v_team;

        IF COALESCE(v_prev_result.final_price_paise, 0) > 0 THEN
          INSERT INTO public.purse_transactions (
            tournament_id,
            tournament_team_id,
            auction_result_id,
            player_id,
            transaction_type,
            amount_delta_paise,
            balance_after_paise,
            reference_note,
            created_by
          ) VALUES (
            v_lot.tournament_id,
            v_team.id,
            v_prev_result.id,
            v_lot.player_id,
            'purchase_reversal',
            v_prev_result.final_price_paise,
            v_team.remaining_purse_paise,
            COALESCE(NULLIF(btrim(p_reason), ''), 'Lot reopened by admin — purchase reversed'),
            v_actor
          );
        END IF;

        DELETE FROM public.team_members
        WHERE tournament_id = v_lot.tournament_id
          AND player_id = v_lot.player_id
          AND tournament_team_id = v_team.id;
      END IF;

      UPDATE public.auction_results
      SET is_active_result = FALSE
      WHERE id = v_prev_result.id;
    END IF;

    UPDATE public.auction_players
    SET status = 'pending',
        current_highest_bid_paise = NULL,
        current_highest_team_id = NULL,
        lot_started_at = NULL,
        lot_ends_at = NULL,
        reopened_count = reopened_count + 1
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

  ELSE
    RAISE EXCEPTION 'Invalid auction lot resolution: %', p_resolution;
  END IF;

  PERFORM public.write_audit_log(
    'auction.lot_' || p_resolution,
    'auction_players',
    v_lot.id,
    v_lot.tournament_id,
    NULL,
    jsonb_build_object(
      'status', v_lot.status,
      'final_price_paise', v_lot.current_highest_bid_paise,
      'team_id', v_lot.current_highest_team_id,
      'reason', p_reason
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_lot;
END;
$$;
