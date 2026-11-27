import { log } from './log.js';

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

/** Zapisuje przebieg automatyzacji w tabeli automation_runs. Brak zapisu nie przerywa automatyzacji. */
export async function recordRun(db, run) {
  if (!db) return;
  const { error } = await db.from('automation_runs').insert(run);
  if (error) log.error('automation_runs.insert', error, { automation: run.automation });
}

/** Ostatnie przebiegi; null, gdy tabeli jeszcze nie ma (migracja niewdrozona). */
export async function recentRuns(db, automation, limit = 10) {
  if (!db) return null;
  const { data, error } = await db
    .from('automation_runs')
    .select('started_at, trigger, actor_email, status, summary')
    .eq('automation', automation)
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) {
    if (!MISSING_TABLE.has(error.code)) log.error('automation_runs.select', error, { automation });
    return null;
  }
  return data;
}
