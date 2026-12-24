-- ============================================================================
-- Migration 00006: Auth & User Management RPCs, Strict RBAC Guards
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- Ensure users cannot self-escalate account status or email_verified flags
CREATE OR REPLACE FUNCTION public.prevent_user_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) AND auth.uid() IS NOT NULL THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Unauthorized: only Global Super Admin can change account status.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
      RAISE EXCEPTION 'Unauthorized: email_verified is managed by authentication.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_prevent_escalation ON public.users;
CREATE TRIGGER trg_users_prevent_escalation
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.prevent_user_privilege_escalation();

-- Tighten user_profiles SELECT so non-admins see their own profile or authenticated teammates,
-- never anonymous scraping of personal profiles.
DROP POLICY IF EXISTS user_profiles_select_auth_or_self ON public.user_profiles;
CREATE POLICY user_profiles_select_self_or_auth ON public.user_profiles
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR auth.uid() IS NOT NULL
  );

-- ============================================================================
-- RPC: assign_global_role (Global Super Admin only)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.assign_global_role(
  p_target_user_id UUID,
  p_role_code      public.role_code
)
RETURNS public.user_roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_role_id UUID;
  v_row public.user_roles%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: Global Super Admin access required to assign global roles.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION 'Target user % not found.', p_target_user_id;
  END IF;

  SELECT id INTO v_role_id FROM public.roles WHERE code = p_role_code;
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Role % not found.', p_role_code;
  END IF;

  INSERT INTO public.user_roles (user_id, role_id, assigned_by)
  VALUES (p_target_user_id, v_role_id, v_actor)
  ON CONFLICT (user_id, role_id) DO UPDATE
    SET assigned_by = EXCLUDED.assigned_by,
        assigned_at = timezone('utc', now())
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    'rbac.global_role_assigned',
    'user_roles',
    v_row.id,
    NULL,
    NULL,
    jsonb_build_object('user_id', p_target_user_id, 'role', p_role_code),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- RPC: revoke_global_role (Global Super Admin only; protects last super admin)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.revoke_global_role(
  p_target_user_id UUID,
  p_role_code      public.role_code
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_role_id UUID;
  v_super_count INT;
  v_deleted_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: Global Super Admin access required to revoke global roles.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_role_id FROM public.roles WHERE code = p_role_code;
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Role % not found.', p_role_code;
  END IF;

  IF p_role_code = 'super_admin' THEN
    SELECT COUNT(*) INTO v_super_count
    FROM public.user_roles
    WHERE role_id = v_role_id;

    IF v_super_count <= 1 THEN
      RAISE EXCEPTION 'Cannot revoke the last Global Super Admin account.';
    END IF;
  END IF;

  DELETE FROM public.user_roles
  WHERE user_id = p_target_user_id AND role_id = v_role_id
  RETURNING id INTO v_deleted_id;

  IF v_deleted_id IS NOT NULL THEN
    PERFORM public.write_audit_log(
      'rbac.global_role_revoked',
      'user_roles',
      v_deleted_id,
      NULL,
      jsonb_build_object('user_id', p_target_user_id, 'role', p_role_code),
      NULL,
      '{}'::jsonb,
      v_actor
    );
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

-- ============================================================================
-- RPC: assign_tournament_role (Super Admin OR Tournament Admin of that tournament)
-- Tournament Admin cannot grant super_admin or tournament_admin without Super Admin
-- ============================================================================

CREATE OR REPLACE FUNCTION public.assign_tournament_role(
  p_tournament_id  UUID,
  p_target_user_id UUID,
  p_role_code      public.role_code,
  p_permissions    JSONB DEFAULT '{}'::jsonb
)
RETURNS public.tournament_user_roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_role_id UUID;
  v_row public.tournament_user_roles%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_role_code IN ('super_admin', 'public_viewer') THEN
    RAISE EXCEPTION 'Role % cannot be assigned as a tournament-specific role.', p_role_code;
  END IF;

  IF p_role_code = 'tournament_admin' THEN
    IF NOT public.is_super_admin(v_actor) THEN
      RAISE EXCEPTION 'Unauthorized: only Global Super Admin can assign Tournament Admins.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public.is_tournament_admin(p_tournament_id, v_actor) THEN
      RAISE EXCEPTION 'Unauthorized: admin access required for this tournament.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tournaments WHERE id = p_tournament_id) THEN
    RAISE EXCEPTION 'Tournament % not found.', p_tournament_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION 'Target user % not found.', p_target_user_id;
  END IF;

  SELECT id INTO v_role_id FROM public.roles WHERE code = p_role_code;

  INSERT INTO public.tournament_user_roles (tournament_id, user_id, role_id, permissions, assigned_by)
  VALUES (p_tournament_id, p_target_user_id, v_role_id, COALESCE(p_permissions, '{}'::jsonb), v_actor)
  ON CONFLICT (tournament_id, user_id, role_id) DO UPDATE
    SET permissions = EXCLUDED.permissions,
        assigned_by = EXCLUDED.assigned_by,
        assigned_at = timezone('utc', now())
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    'rbac.tournament_role_assigned',
    'tournament_user_roles',
    v_row.id,
    p_tournament_id,
    NULL,
    jsonb_build_object('user_id', p_target_user_id, 'role', p_role_code, 'permissions', COALESCE(p_permissions, '{}'::jsonb)),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- RPC: revoke_tournament_role
-- ============================================================================

CREATE OR REPLACE FUNCTION public.revoke_tournament_role(
  p_tournament_role_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_row public.tournament_user_roles%ROWTYPE;
  v_role_code public.role_code;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row
  FROM public.tournament_user_roles
  WHERE id = p_tournament_role_id;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  SELECT code INTO v_role_code FROM public.roles WHERE id = v_row.role_id;

  IF v_role_code = 'tournament_admin' THEN
    IF NOT public.is_super_admin(v_actor) THEN
      RAISE EXCEPTION 'Unauthorized: only Global Super Admin can revoke Tournament Admins.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public.is_tournament_admin(v_row.tournament_id, v_actor) THEN
      RAISE EXCEPTION 'Unauthorized: admin access required for this tournament.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  DELETE FROM public.tournament_user_roles WHERE id = p_tournament_role_id;

  PERFORM public.write_audit_log(
    'rbac.tournament_role_revoked',
    'tournament_user_roles',
    p_tournament_role_id,
    v_row.tournament_id,
    jsonb_build_object('user_id', v_row.user_id, 'role', v_role_code),
    NULL,
    '{}'::jsonb,
    v_actor
  );

  RETURN TRUE;
END;
$$;

-- ============================================================================
-- RPC: update_user_account_status (Global Super Admin only)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_user_account_status(
  p_target_user_id UUID,
  p_new_status     public.account_status,
  p_reason         TEXT DEFAULT NULL
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_old_status public.account_status;
  v_user public.users%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: Global Super Admin access required to update account status.'
      USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id = v_actor AND p_new_status IN ('suspended', 'deactivated') THEN
    RAISE EXCEPTION 'Cannot suspend or deactivate your own Super Admin account.';
  END IF;

  SELECT status INTO v_old_status FROM public.users WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User % not found.', p_target_user_id;
  END IF;

  UPDATE public.users
  SET status = p_new_status
  WHERE id = p_target_user_id
  RETURNING * INTO v_user;

  PERFORM public.write_audit_log(
    'user.status_updated',
    'users',
    v_user.id,
    NULL,
    jsonb_build_object('status', v_old_status),
    jsonb_build_object('status', p_new_status, 'reason', p_reason),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_user;
END;
$$;
