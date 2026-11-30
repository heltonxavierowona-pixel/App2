import { getUser } from '@/lib/supabase/server';
import ProjectsClient from './ProjectsClient';

export const metadata = { title: 'Projets' };

export default async function ProjectsPage() {
  const { supabase } = await getUser();
  const [{ data: projects }, { data: gh }] = await Promise.all([
    supabase.from('projects').select('id, name, repo_full_name, default_branch, created_at').order('created_at', { ascending: false }),
    supabase.from('user_secrets').select('masked').eq('provider', 'github').maybeSingle(),
  ]);
  return <ProjectsClient projects={projects || []} githubConnected={!!gh} />;
}
