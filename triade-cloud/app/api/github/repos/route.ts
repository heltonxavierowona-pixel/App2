import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { getUserSecret } from '@/lib/engine/server';

export async function GET() {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });
  const token = await getUserSecret(user.id, 'github');
  if (!token) return NextResponse.json({ error: 'GitHub non connecté.' }, { status: 400 });
  const res = await fetch('https://api.github.com/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'triade' },
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) return NextResponse.json({ error: `GitHub : ${data.message}` }, { status: 400 });
  return NextResponse.json(
    data.map((r: { full_name: string; private: boolean; description: string | null; pushed_at: string; default_branch: string }) => ({
      full_name: r.full_name,
      private: r.private,
      description: r.description,
      pushed_at: r.pushed_at,
      default_branch: r.default_branch,
    })),
  );
}
