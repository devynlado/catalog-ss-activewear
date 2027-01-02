import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { createSupabaseServerClient, getServerProfile } from '@/lib/supabase-server';
import { RoleChangeList } from './RoleChangeList';

export const metadata = {
  title: 'Role Changes | Admin',
  description: 'Audit log of every profiles.role change.',
};

export const dynamic = 'force-dynamic';

export default async function AdminRoleChangesPage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { profile } = await getServerProfile();
  if (!profile || profile.role !== 'admin') {
    redirect('/dashboard');
  }

  return (
    <div className="min-h-screen bg-stone-50">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-600"
          >
            <ChevronLeft className="h-4 w-4" />
            Back to dashboard
          </Link>
        </div>

        <div className="mb-8">
          <h1 className="text-2xl font-bold text-navy-800 sm:text-3xl">
            Role Changes
          </h1>
          <p className="mt-1 text-slate-600">
            Every change to a user role, including SQL Editor, Table Editor, scripts, and admin sessions. Append-only.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Admin grants and removals also send a security email.
          </p>
        </div>

        <RoleChangeList />
      </div>
    </div>
  );
}
