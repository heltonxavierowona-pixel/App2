import { NextResponse } from 'next/server';
import { start } from 'workflow/api';
import { getUser } from '@/lib/supabase/server';
import { adminClient } from '@/lib/supabase/admin';
import { secretNameFor } from '@/lib/engine/providers';
import { platformKeyFor } from '@/lib/engine/server';
import { ROLES, ROLE_LABELS, type Brains, type Role } from '@/lib/engine/types';
import { triadeRun } from '@/workflows/triade';

const MAX_RUNS_PER_DAY = Number(process.env.TRIADE_MAX_RUNS_PER_DAY || 40);

export async function POST(request: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const task = String(body.task || '').trim();
  if (!task) return NextResponse.json({ error: 'Décrivez ce que vous voulez construire.' }, { status: 400 });
  if (task.length > 20_000) return NextResponse.json({ error: 'Demande trop longue (20 000 caractères max).' }, { status: 400 });
  const kind = body.kind === 'ask' ? 'ask' : 'build';
  const askRole: Role | undefined = ROLES.includes(body.askRole) ? body.askRole : undefined;
  const mode = ['ask', 'auto-edit', 'auto'].includes(body.mode) ? body.mode : 'ask';

  const db = adminClient();
  const [{ data: profile }, { data: secrets }, { count: active }, { count: today }] = await Promise.all([
    db.from('profiles').select('brains, pipeline, plan, credits_cents').eq('id', user.id).single(),
    db.from('user_secrets').select('provider').eq('user_id', user.id),
    db.from('runs').select('id', { count: 'exact', head: true }).eq('user_id', user.id).in('status', ['queued', 'running']),
    db.from('runs').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', new Date(Date.now() - 86_400_000).toISOString()),
  ]);
  if (!profile) return NextResponse.json({ error: 'Profil introuvable.' }, { status: 400 });
  if ((active ?? 0) > 0) return NextResponse.json({ error: 'Une tâche est déjà en cours. Attendez la fin ou arrêtez-la.' }, { status: 409 });
  if ((today ?? 0) >= MAX_RUNS_PER_DAY) return NextResponse.json({ error: `Limite de ${MAX_RUNS_PER_DAY} tâches par 24 h atteinte.` }, { status: 429 });

  // Projet (dépôt GitHub) : doit appartenir à l'utilisateur.
  let projectId: string | null = null;
  if (body.projectId) {
    const { data: project } = await db.from('projects').select('id').eq('id', body.projectId).eq('user_id', user.id).maybeSingle();
    if (!project) return NextResponse.json({ error: 'Projet introuvable.' }, { status: 404 });
    projectId = project.id;
  }
  const have = new Set((secrets || []).map((s) => s.provider));
  if (projectId && !have.has('github')) return NextResponse.json({ error: 'Connectez GitHub (page Connexions) pour travailler sur un dépôt.' }, { status: 400 });

  // Clé utilisée par chaque cerveau : celle de l'utilisateur, sinon celle de la plateforme pour les abonnés.
  const brains = profile.brains as Brains;
  const subscriber = profile.plan !== 'byok' && profile.credits_cents > 0;
  const needed: Role[] = kind === 'ask' ? [askRole ?? 'architect'] : ROLES;
  const keySource = {} as Record<Role, 'user' | 'platform'>;
  let billing: 'byok' | 'credits' = 'byok';
  for (const role of ROLES) {
    const provider = brains[role].provider;
    if (have.has(secretNameFor(provider))) keySource[role] = 'user';
    else if (subscriber && platformKeyFor(provider)) {
      keySource[role] = 'platform';
      if (needed.includes(role)) billing = 'credits';
    } else if (needed.includes(role)) {
      return NextResponse.json(
        { error: `${ROLE_LABELS[role]} : ajoutez votre clé ${provider} dans Connexions${subscriber ? '' : ', ou prenez un abonnement'}.`, code: 'missing_key' },
        { status: 400 },
      );
    } else keySource[role] = 'user';
  }

  const pipeline = profile.pipeline || {};
  const options = {
    brains,
    keySource,
    askRole,
    planOnly: !!body.planOnly,
    skipDesign: !!body.skipDesign,
    delivery: ['none', 'branch', 'pr'].includes(body.delivery) ? body.delivery : 'none',
    reviewRounds: body.reviewRounds ?? pipeline.reviewRounds ?? 2,
    coderMaxTurns: pipeline.coderMaxTurns ?? 80,
    verify: pipeline.verify !== false,
  };

  const { data: run, error } = await db
    .from('runs')
    .insert({ user_id: user.id, project_id: projectId, kind, task, mode, options, billing })
    .select('id')
    .single();
  if (error || !run) return NextResponse.json({ error: error?.message || 'Création impossible.' }, { status: 500 });

  try {
    const wf = await start(triadeRun, [run.id]);
    await db.from('runs').update({ workflow_run_id: wf.runId }).eq('id', run.id);
  } catch (err) {
    await db.from('runs').update({ status: 'error', error: (err as Error).message, ended_at: new Date().toISOString() }).eq('id', run.id);
    return NextResponse.json({ error: `Démarrage impossible : ${(err as Error).message}` }, { status: 500 });
  }
  return NextResponse.json({ id: run.id });
}
