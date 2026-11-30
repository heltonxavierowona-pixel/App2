import { redirect } from 'next/navigation';
import { getUser } from '@/lib/supabase/server';
import Shell from '@/components/Shell';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('display_name, avatar_url, plan').eq('id', user.id).single();
  return (
    <Shell
      user={{
        name: profile?.display_name || user.email?.split('@')[0] || 'Moi',
        email: user.email || '',
        avatar: profile?.avatar_url || null,
        plan: profile?.plan || 'byok',
      }}
    >
      {children}
    </Shell>
  );
}
