import { defineHook } from 'workflow';

/** Réponse de l'utilisateur à une demande d'autorisation (envoyée par /api/permissions/[id]). */
export const permissionHook = defineHook<{ answer: 'y' | 'a' | 'n' }>();
export const permissionToken = (id: string) => `perm:${id}`;
