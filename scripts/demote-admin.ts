/**
 * Demote admin user(s) back to the `customer` role.
 *
 * Official path for removing /admin access. The database trigger from
 * migration 053 records the change, then this script tries to send the
 * security email immediately.
 *
 * Usage:
 *   npx tsx scripts/demote-admin.ts email@example.com
 *   npx tsx scripts/demote-admin.ts email1@example.com email2@example.com
 *
 * Refuses to demote the last remaining admin unless --allow-last-admin
 * is passed.
 *
 * Requires in .env.local:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import { sendPendingRoleChangeAlerts } from '../lib/role-change-alert';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error(
    '\n❌ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local\n',
  );
  process.exit(1);
}

const allowLastAdmin = process.argv.includes('--allow-last-admin');
const emails = process.argv
  .slice(2)
  .filter((arg) => arg !== '--allow-last-admin')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

if (emails.length === 0) {
  console.error('\nUsage: npx tsx scripts/demote-admin.ts <email> [email2 ...]\n');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function countAdmins(): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function main() {
  console.log(`\nDemoting ${emails.length} account(s) from admin to customer...\n`);

  let changed = 0;

  for (const email of emails) {
    const { data: existing, error: findErr } = await supabase
      .from('profiles')
      .select('id, email, role')
      .ilike('email', email)
      .maybeSingle();

    if (findErr) {
      console.error(`  ✗ ${email}: lookup failed — ${findErr.message}`);
      continue;
    }

    if (!existing) {
      console.error(`  ✗ ${email}: no profile found.`);
      continue;
    }

    if (existing.role !== 'admin') {
      console.log(`  • ${email}: already ${existing.role} (no change)`);
      continue;
    }

    const adminCount = await countAdmins();
    if (adminCount <= 1 && !allowLastAdmin) {
      console.error(
        `  ✗ ${email}: this is the last admin. Re-run with --allow-last-admin if you really intend to remove the final admin.`,
      );
      continue;
    }

    const { error: updErr } = await supabase
      .from('profiles')
      .update({ role: 'customer' })
      .eq('id', existing.id);

    if (updErr) {
      console.error(`  ✗ ${email}: update failed — ${updErr.message}`);
      continue;
    }

    changed += 1;
    console.log(`  ✓ ${email}: admin → customer`);
  }

  if (changed > 0) {
    try {
      const alert = await sendPendingRoleChangeAlerts();
      console.log(
        `\nSecurity email: sent ${alert.sent}, failed ${alert.failed}, skipped ${alert.skipped}.`,
      );
      if (alert.errors.length > 0) {
        console.error(`  ${alert.errors.join('; ')}`);
      }
    } catch (err) {
      console.error(
        '\nRole was changed, but the security email could not be sent yet.',
        err instanceof Error ? err.message : err,
      );
      console.error('The cron job will retry after migration 053 is live.\n');
    }
  }

  console.log('\nDone.\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
