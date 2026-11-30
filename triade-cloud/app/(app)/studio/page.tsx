import { getUser } from '@/lib/supabase/server';
import StudioClient from './StudioClient';

export const metadata = { title: 'Studio' };

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ run?: string; projet?: string }> }) {
  const { run, projet } = await searchParams;
  const { supabase, user } = await getUser();
  const [{ data: profile }, { data: projects }, { data: runs }, { data: secrets }] = await Promise.all([
    supabase.from('profiles').select('brains, pipeline, permission_mode, plan, credits_cents').eq('id', user!.id).single(),
    supabase.from('projects').select('id, name, repo_full_name, default_branch').order('created_at', { ascending: false }),
    supabase.from('runs').select('id, task, status, kind, mode, created_at').order('created_at', { ascending: false }).limit(1),
    supabase.from('user_secrets').select('provider'),
  ]);
  return (
    <StudioClient
      userId={user!.id}
      profile={profile!}
      projects={projects || []}
      initialRunId={run || runs?.[0]?.id || null}
      initialProjectId={projet || null}
      secrets={(secrets || []).map((s) => s.provider)}
    />
  );
}
