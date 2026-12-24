-- ============================================================================
-- Bulk Demo Players Script (19 players with unique demo phone numbers)
-- Safe to re-run: skips rows whose normalized phone already exists.
-- Note: Update demo phone numbers later as real numbers are collected.
-- ============================================================================

DO $$
DECLARE
  v_player RECORD;
  v_player_id UUID;
BEGIN
  FOR v_player IN
    SELECT * FROM (VALUES
      ('Rahul Dhakad',        '+919900000101'),
      ('Shubham Shrivastava', '+919900000102'),
      ('Khan Sahab',          '+919900000103'),
      ('Abhishek Sharma',     '+919900000104'),
      ('Anoop Kirar',         '+919900000105'),
      ('Adarsh Jain',         '+919900000106'),
      ('Manmohan kirar',      '+919900000107'),
      ('Khem sing Kushwaha',  '+919900000108'),
      ('Manmohan',            '+919900000109'),
      ('Anshul agrawal',      '+919900000110'),
      ('Shashank',            '+919900000111'),
      ('Mayank Dubey',        '+919900000112'),
      ('Prashant Rathore',    '+919900000113'),
      ('Vinay Itondiya',      '+919900000114'),
      ('Bhupendra Chauhan',   '+919900000115'),
      ('Sanjeev',             '+919900000116'),
      ('Abhishek Paliwal',    '+919900000117'),
      ('Hemant',              '+919900000118'),
      ('Manish Parashar',     '+919900000119')
    ) AS t(full_name, primary_phone)
  LOOP
    v_player_id := NULL;

    INSERT INTO public.players (player_code, full_name, primary_phone, is_active)
    VALUES ('', v_player.full_name, v_player.primary_phone, TRUE)
    ON CONFLICT (primary_phone) DO NOTHING
    RETURNING id INTO v_player_id;

    IF v_player_id IS NOT NULL THEN
      INSERT INTO public.player_profiles (
        player_id,
        specialization,
        batting_style,
        bowling_style,
        country,
        default_base_price_paise
      )
      VALUES (
        v_player_id,
        'all_rounder',
        'right_hand_bat',
        'none',
        'India',
        10000000 -- ₹1,00,000
      )
      ON CONFLICT (player_id) DO NOTHING;
    END IF;
  END LOOP;
END $$;
