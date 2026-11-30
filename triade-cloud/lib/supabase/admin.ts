import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let admin: SupabaseClient | null = null;

/**
 * Client Supabase avec la clé secrète : contourne la RLS.
 * À n'utiliser que côté serveur, après avoir vérifié l'identité de l'utilisateur.
 */
export function adminClient(): SupabaseClient {
  if (admin) return admin;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY manquante dans les variables d’environnement.');
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}
