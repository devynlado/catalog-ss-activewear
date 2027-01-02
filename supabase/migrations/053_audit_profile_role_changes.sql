-- ============================================
-- AUDIT profiles.role CHANGES
-- ============================================
-- Migration 051 blocks non-admin public sessions from changing role, but
-- privileged paths can still do it: SQL Editor, Table Editor, service role,
-- promote/demote scripts, and a logged-in admin. Those changes previously
-- left no application audit trail.
--
-- This migration records every role change in an append-only table.
-- Email alerts are sent by the app (cron + official scripts), not by
-- Postgres, so a mail failure cannot roll back the role update.

CREATE TABLE IF NOT EXISTS public.profile_role_changes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  target_id UUID,
  target_email TEXT,
  target_name TEXT,

  old_role TEXT,
  new_role TEXT NOT NULL,

  -- JWT role when present (authenticated / service_role), otherwise the
  -- database login role (usually postgres for SQL Editor / Table Editor).
  db_role TEXT NOT NULL,
  actor_id UUID,
  actor_email TEXT,

  is_alert BOOLEAN NOT NULL DEFAULT FALSE,
  alert_reason TEXT,
  alert_sent_at TIMESTAMPTZ,
  alert_error TEXT,

  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_role_changes_changed_at
  ON public.profile_role_changes (changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_role_changes_target_id
  ON public.profile_role_changes (target_id);
CREATE INDEX IF NOT EXISTS idx_profile_role_changes_pending_alert
  ON public.profile_role_changes (changed_at)
  WHERE is_alert = TRUE AND alert_sent_at IS NULL;

COMMENT ON TABLE public.profile_role_changes IS
  'Append-only audit of profiles.role changes. Written by trigger, read by admins.';

ALTER TABLE public.profile_role_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read profile role changes" ON public.profile_role_changes;
CREATE POLICY "Admins read profile role changes"
  ON public.profile_role_changes FOR SELECT
  USING (public.get_user_role() = 'admin');

REVOKE ALL ON TABLE public.profile_role_changes FROM PUBLIC;
REVOKE ALL ON TABLE public.profile_role_changes FROM anon, authenticated;
GRANT SELECT ON TABLE public.profile_role_changes TO authenticated;
GRANT ALL ON TABLE public.profile_role_changes TO service_role;

-- Resolve the caller as honestly as a trigger can:
-- PostgREST sets a JWT role; the SQL editor usually has none.
CREATE OR REPLACE FUNCTION public.profile_role_change_db_role()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  jwt_role TEXT;
BEGIN
  BEGIN
    jwt_role := NULLIF(auth.role(), '');
  EXCEPTION WHEN OTHERS THEN
    jwt_role := NULL;
  END;
  IF jwt_role IS NOT NULL THEN
    RETURN jwt_role;
  END IF;
  RETURN session_user::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_profile_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor UUID;
  actor_email TEXT;
  alert BOOLEAN;
  reason TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.role IS NOT DISTINCT FROM OLD.role THEN
    RETURN NEW;
  END IF;

  -- Normal signups insert role=customer. Only record a privileged insert.
  IF TG_OP = 'INSERT' AND NEW.role = 'customer' THEN
    RETURN NEW;
  END IF;

  actor := auth.uid();
  IF actor IS NOT NULL THEN
    SELECT p.email INTO actor_email
    FROM public.profiles p
    WHERE p.id = actor;
  END IF;

  alert := (NEW.role = 'admin')
    OR (TG_OP = 'UPDATE' AND OLD.role = 'admin' AND NEW.role IS DISTINCT FROM 'admin')
    OR (TG_OP = 'INSERT' AND NEW.role = 'admin');

  IF NEW.role = 'admin' THEN
    reason := 'Account became admin';
  ELSIF TG_OP = 'UPDATE' AND OLD.role = 'admin' THEN
    reason := 'Admin access removed';
  ELSE
    reason := NULL;
  END IF;

  INSERT INTO public.profile_role_changes (
    target_id,
    target_email,
    target_name,
    old_role,
    new_role,
    db_role,
    actor_id,
    actor_email,
    is_alert,
    alert_reason
  ) VALUES (
    NEW.id,
    NEW.email,
    NEW.full_name,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.role END,
    NEW.role,
    public.profile_role_change_db_role(),
    actor,
    actor_email,
    alert,
    reason
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_profile_role_change ON public.profiles;
CREATE TRIGGER trg_audit_profile_role_change
  AFTER INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_profile_role_change();

-- Audit columns stay immutable. The app may only stamp alert delivery.
CREATE OR REPLACE FUNCTION public.prevent_profile_role_changes_tamper()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'profile_role_changes is append-only';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.target_id IS DISTINCT FROM OLD.target_id
     OR NEW.target_email IS DISTINCT FROM OLD.target_email
     OR NEW.target_name IS DISTINCT FROM OLD.target_name
     OR NEW.old_role IS DISTINCT FROM OLD.old_role
     OR NEW.new_role IS DISTINCT FROM OLD.new_role
     OR NEW.db_role IS DISTINCT FROM OLD.db_role
     OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
     OR NEW.actor_email IS DISTINCT FROM OLD.actor_email
     OR NEW.is_alert IS DISTINCT FROM OLD.is_alert
     OR NEW.alert_reason IS DISTINCT FROM OLD.alert_reason
     OR NEW.changed_at IS DISTINCT FROM OLD.changed_at THEN
    RAISE EXCEPTION 'profile_role_changes audit fields are immutable';
  END IF;

  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'profile_role_changes alert fields can only be updated by the server';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profile_role_changes_no_tamper ON public.profile_role_changes;
CREATE TRIGGER trg_profile_role_changes_no_tamper
  BEFORE UPDATE OR DELETE ON public.profile_role_changes
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_changes_tamper();

REVOKE ALL ON FUNCTION public.profile_role_change_db_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.audit_profile_role_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_profile_role_changes_tamper() FROM PUBLIC;
