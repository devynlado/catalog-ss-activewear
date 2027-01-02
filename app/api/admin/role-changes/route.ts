import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient, getServerProfile } from '@/lib/supabase-server';

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!key) throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;

/**
 * GET /api/admin/role-changes
 *
 * Admin-only history of profiles.role changes recorded by migration 053.
 */
export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { profile } = await getServerProfile();
  if (!profile || profile.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(request.url);
  const limit = Math.min(
    Math.max(parseInt(url.searchParams.get('limit') || String(DEFAULT_LIMIT), 10) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );
  const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10) || 0, 0);
  const alertsOnly = url.searchParams.get('alerts') === '1';

  const service = getServiceSupabase();
  let query = service
    .from('profile_role_changes')
    .select(
      'id, target_id, target_email, target_name, old_role, new_role, db_role, actor_id, actor_email, is_alert, alert_reason, alert_sent_at, alert_error, changed_at',
      { count: 'exact' },
    )
    .order('changed_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (alertsOnly) query = query.eq('is_alert', true);

  const { data, error, count } = await query;

  if (error) {
    const missingTable =
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /profile_role_changes/i.test(error.message);
    console.error('[role-changes] query failed:', error);
    return NextResponse.json(
      {
        error: missingTable
          ? 'Role change audit is not installed yet. Run migration 053.'
          : 'Failed to load role changes',
        code: missingTable ? 'migration_required' : 'query_failed',
      },
      { status: missingTable ? 503 : 500 },
    );
  }

  return NextResponse.json({
    changes: data ?? [],
    total: count ?? 0,
    limit,
    offset,
  });
}
