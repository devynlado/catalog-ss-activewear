import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';

/**
 * Sends pending security emails for profiles.role changes.
 *
 * The database trigger writes every change into profile_role_changes.
 * This helper emails rows where is_alert is true and alert_sent_at is null:
 * an account became admin, or an admin lost that role.
 *
 * Official scripts call this immediately after a role update. The cron at
 * /api/cron/role-change-alerts retries anything still unsent, including
 * changes made in the SQL Editor or Table Editor.
 */

export interface RoleChangeRow {
  id: string;
  target_id: string | null;
  target_email: string | null;
  target_name: string | null;
  old_role: string | null;
  new_role: string;
  db_role: string;
  actor_id: string | null;
  actor_email: string | null;
  is_alert: boolean;
  alert_reason: string | null;
  alert_sent_at: string | null;
  changed_at: string;
}

export interface RoleChangeAlertResult {
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
  errors: string[];
}

const FROM_EMAIL = 'Garment Decor <noreply@garmentdecor.com>';
const PENDING_LIMIT = 20;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getServiceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error(
      'role-change-alert: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing',
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const EXTRA_ALERT_RECIPIENT = 'septiani.ananda.putri@gmail.com';

function splitEmails(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function getRoleChangeAlertRecipients(): string[] {
  const primary = splitEmails(
    process.env.ADMIN_ALERT_EMAIL ||
      process.env.SALES_NOTIFICATION_EMAIL ||
      process.env.ADMIN_EMAIL,
  );
  const recipients = [...primary];
  if (!recipients.includes(EXTRA_ALERT_RECIPIENT)) {
    recipients.push(EXTRA_ALERT_RECIPIENT);
  }
  return recipients;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  const utc = date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  const wib = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${utc} (${wib} WIB)`;
}

function sourceLabel(dbRole: string): string {
  if (dbRole === 'service_role') return 'Server / service role (script or API)';
  if (dbRole === 'authenticated') return 'Logged-in website session';
  if (dbRole === 'postgres' || dbRole === 'supabase_admin') {
    return 'Supabase SQL Editor or Table Editor';
  }
  return dbRole;
}

function buildEmail(row: RoleChangeRow): { subject: string; html: string; text: string } {
  const account = row.target_email || row.target_id || 'unknown account';
  const becameAdmin = row.new_role === 'admin';
  const subject = becameAdmin
    ? `[Security] Admin role granted: ${account}`
    : `[Security] Admin role removed: ${account}`;

  const rows: Array<[string, string]> = [
    ['Account', account],
    ['Name', row.target_name || '—'],
    ['Previous role', row.old_role || '—'],
    ['New role', row.new_role],
    ['When', formatWhen(row.changed_at)],
    ['Source', sourceLabel(row.db_role)],
    ['Changed by', row.actor_email || (row.actor_id ? row.actor_id : 'No website user (dashboard or server)')],
    ['Reason', row.alert_reason || 'Role changed'],
  ];

  const htmlRows = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:8px 12px 8px 0;color:#78716c;font-size:13px;vertical-align:top;">${escapeHtml(label)}</td>
          <td style="padding:8px 0;color:#1c1917;font-size:14px;">${escapeHtml(value)}</td>
        </tr>`,
    )
    .join('');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1c1917;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#b45309;">Garment Decor security alert</p>
      <h1 style="margin:0 0 16px;font-size:22px;color:#070131;">${escapeHtml(becameAdmin ? 'An account was made admin' : 'Admin access was removed')}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#57534e;">
        A profiles.role change was recorded. If this was not expected, review the account and the Supabase dashboard immediately.
      </p>
      <table style="width:100%;border-collapse:collapse;">${htmlRows}</table>
      <p style="margin:24px 0 0;font-size:13px;color:#78716c;">
        Review the full history at https://www.garmentdecor.com/admin/role-changes
      </p>
    </div>
  `;

  const text = [
    becameAdmin ? 'An account was made admin.' : 'Admin access was removed.',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    'History: https://www.garmentdecor.com/admin/role-changes',
  ].join('\n');

  return { subject, html, text };
}

async function markSent(
  supabase: SupabaseClient,
  id: string,
  errorMessage: string | null,
): Promise<void> {
  const patch = errorMessage
    ? { alert_error: errorMessage.slice(0, 500) }
    : { alert_sent_at: new Date().toISOString(), alert_error: null };

  const { error } = await supabase
    .from('profile_role_changes')
    .update(patch)
    .eq('id', id)
    .is('alert_sent_at', null);

  if (error) {
    console.error('[role-change-alert] failed to stamp delivery:', error.message);
  }
}

export async function sendPendingRoleChangeAlerts(): Promise<RoleChangeAlertResult> {
  const result: RoleChangeAlertResult = {
    pending: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  const recipients = getRoleChangeAlertRecipients();
  const apiKey = process.env.RESEND_API_KEY;
  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from('profile_role_changes')
    .select(
      'id, target_id, target_email, target_name, old_role, new_role, db_role, actor_id, actor_email, is_alert, alert_reason, alert_sent_at, changed_at',
    )
    .eq('is_alert', true)
    .is('alert_sent_at', null)
    .order('changed_at', { ascending: true })
    .limit(PENDING_LIMIT);

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as RoleChangeRow[];
  result.pending = rows.length;
  if (rows.length === 0) return result;

  if (recipients.length === 0 || !apiKey) {
    const message =
      recipients.length === 0
        ? 'No alert recipient configured (ADMIN_ALERT_EMAIL, SALES_NOTIFICATION_EMAIL, or ADMIN_EMAIL)'
        : 'RESEND_API_KEY missing';
    result.skipped = rows.length;
    result.errors.push(message);
    for (const row of rows) {
      await markSent(supabase, row.id, message);
    }
    return result;
  }

  const resend = new Resend(apiKey);

  for (const row of rows) {
    try {
      const email = buildEmail(row);
      const { error: sendError } = await resend.emails.send({
        from: FROM_EMAIL,
        to: recipients,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });

      if (sendError) {
        result.failed += 1;
        result.errors.push(sendError.message);
        await markSent(supabase, row.id, sendError.message);
        continue;
      }

      result.sent += 1;
      await markSent(supabase, row.id, null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown send error';
      result.failed += 1;
      result.errors.push(message);
      await markSent(supabase, row.id, message);
    }
  }

  return result;
}
