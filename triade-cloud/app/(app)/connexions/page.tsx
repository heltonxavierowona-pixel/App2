import { getUser } from '@/lib/supabase/server';
import ConnectionsClient from './ConnectionsClient';

export const metadata = { title: 'Connexions' };

export default async function ConnectionsPage() {
  const { supabase, user } = await getUser();
  const { data } = await supabase.from('user_secrets').select('provider, masked, updated_at');
  const viaGithubLogin = user!.app_metadata?.providers?.includes('github') ?? false;
  return <ConnectionsClient secrets={data || []} githubLogin={viaGithubLogin} />;
}
