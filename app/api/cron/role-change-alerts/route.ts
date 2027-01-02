import { NextRequest, NextResponse } from 'next/server';
import { sendPendingRoleChangeAlerts } from '@/lib/role-change-alert';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/**
 * Sends security emails for profile role changes that the database trigger
 * recorded but that have not been emailed yet. Covers SQL Editor, Table
 * Editor, and any script that could not send immediately.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  const syncKey = process.env.SYNC_API_KEY;

  const isAuthorized =
    (cronSecret && authHeader === `Bearer ${cronSecret}`) ||
    (syncKey && authHeader === `Bearer ${syncKey}`);

  if (!isAuthorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await sendPendingRoleChangeAlerts();
    console.log(
      `[Role Change Alerts] pending=${result.pending} sent=${result.sent} failed=${result.failed} skipped=${result.skipped}`,
    );
    return NextResponse.json({
      success: result.failed === 0,
      ...result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[Role Change Alerts] Fatal error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 },
    );
  }
}
