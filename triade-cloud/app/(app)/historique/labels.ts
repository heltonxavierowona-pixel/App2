export const STATUS_LABELS: Record<string, [string, string]> = {
  queued: ['En file', 'pill-running'],
  running: ['En cours', 'pill-running'],
  done: ['Terminé', 'pill-success'],
  warning: ['Vérifs en échec', 'pill-warning'],
  error: ['Erreur', 'pill-danger'],
  stopped: ['Arrêté', ''],
};
