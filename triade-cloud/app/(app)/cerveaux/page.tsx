import { getUser } from '@/lib/supabase/server';
import BrainsClient from './BrainsClient';

export const metadata = { title: 'Cerveaux' };

export default async function BrainsPage() {
  const { supabase, user } = await getUser();
  const [{ data: profile }, { data: secrets }] = await Promise.all([
    supabase.from('profiles').select('brains, pipeline, permission_mode, plan').eq('id', user!.id).single(),
    supabase.from('user_secrets').select('provider'),
  ]);
  return <BrainsClient profile={profile!} secrets={(secrets || []).map((s) => s.provider)} />;
}
