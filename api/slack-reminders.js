import { z } from 'zod';

import { requireAdmin } from './_lib/adminAuth.js';
import { recentRuns, recordRun } from './_lib/automationRuns.js';
import { applyCors } from './_lib/cors.js';
import { isCronAuthorized } from './_lib/cron.js';
import { log, redact } from './_lib/log.js';
import { msg } from './_lib/messages.js';
import { rejectIfLimited } from './_lib/rateLimit.js';
import {
  OPEN_STATUS_LABEL,
  SLACK_CRON_SCHEDULE,
  SLACK_USER_ID_RE,
  buildMessages,
  getAllListItems,
  groupTasksByUser,
  isSendWeek,
  nextScheduledSend,
  resolveNames,
  sendReminders,
  slackConfig,
  weekIndexWarsaw,
} from './_lib/slackReminders.js';
import { getSupabaseAdmin } from './_lib/supabaseAdmin.js';

export const config = { maxDuration: 60 };

const AUTOMATION = 'slack_task_reminders';
// Ponowna reczna wysylka w tym czasie wymaga potwierdzenia (ochrona przed podwojnym kliknieciem).
const REPEAT_GUARD_MS = 10 * 60 * 1000;

const SendSchema = z.object({
  action: z.literal('send'),
  userIds: z.array(z.string().regex(SLACK_USER_ID_RE)).max(200).optional(),
  repeat: z.boolean().optional().default(false),
});

const runStatus = (results) => {
  const failed = results.filter((r) => !r.ok).length;
  if (!failed) return 'ok';
  return failed === results.length ? 'error' : 'partial';
};

/**
 * Przypomnienia o otwartych zadaniach ze Slack Lists.
 * Vercel Cron (naglowek z CRON_SECRET): w poniedzialki tygodni parzystych wysyla przypomnienia wszystkim.
 * Panel administracyjny (token sesji administratora):
 *   GET  stan konfiguracji, harmonogram, podglad odbiorcow i tresci, historia przebiegow
 *   POST { action: 'send', userIds?, repeat? } reczna wysylka (wszystkim albo wybranym osobom)
 */
export default async function handler(req, res) {
  if (isCronAuthorized(req)) return cron(req, res);

  if (applyCors(req, res, { methods: ['GET', 'POST'] })) return;
  if (await rejectIfLimited(req, res, 'automation')) return;
  res.setHeader('Cache-Control', 'no-store');

  const admin = await requireAdmin(req);
  if (!admin) {
    log.security('automation_forbidden', req);
    return res.status(403).json({ code: 'forbidden', error: msg(req, 'forbidden') });
  }

  try {
    return req.method === 'GET' ? await overview(res) : await manualSend(req, res, admin);
  } catch (err) {
    log.error('slack_reminders.admin', err);
    return res.status(502).json({ code: err.code ?? 'server', error: err.message });
  }
}

async function cron(req, res) {
  const db = getSupabaseAdmin();
  const config = slackConfig();
  if (config.missing.length) {
    await recordRun(db, {
      automation: AUTOMATION,
      trigger: 'cron',
      status: 'error',
      summary: { error: `Brak zmiennych: ${config.missing.join(', ')}` },
    });
    return res.status(500).json({ error: `Brak zmiennych: ${config.missing.join(', ')}` });
  }

  const week = weekIndexWarsaw();
  // ?force=1 pozwala wywolac crona recznie (curl) poza tygodniem wysylki.
  if (req.query?.force !== '1' && !isSendWeek()) {
    await recordRun(db, {
      automation: AUTOMATION,
      trigger: 'cron',
      status: 'skipped',
      summary: { week, reason: 'odd_week' },
    });
    return res.status(200).json({ skipped: true, reason: `odd week (${week})` });
  }

  try {
    const tasksByUser = groupTasksByUser(await getAllListItems(config), config);
    const results = await sendReminders(config, tasksByUser);
    const summary = summarize(week, results);
    await recordRun(db, { automation: AUTOMATION, trigger: 'cron', status: runStatus(results), summary });
    log.info('slack_reminders.cron', summary);
    return res.status(summary.failed ? 207 : 200).json({ week, ...summary, results });
  } catch (err) {
    await recordRun(db, {
      automation: AUTOMATION,
      trigger: 'cron',
      status: 'error',
      summary: { week, error: err.message },
    });
    log.error('slack_reminders.cron', err);
    return res.status(500).json({ error: err.message });
  }
}

function summarize(week, results) {
  return {
    week,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    tasks: results.reduce((sum, r) => sum + r.tasks, 0),
    errors: results.filter((r) => !r.ok).map((r) => ({ userId: r.userId, error: r.error })),
  };
}

async function overview(res) {
  const config = slackConfig();
  const db = getSupabaseAdmin();
  const body = {
    config: { ok: config.missing.length === 0, missing: config.missing, listUrl: config.listUrl ?? null },
    schedule: {
      cron: SLACK_CRON_SCHEDULE,
      sendWeek: isSendWeek(),
      week: weekIndexWarsaw(),
      nextRun: nextScheduledSend(),
    },
    openStatuses: OPEN_STATUS_LABEL,
    preview: null,
    runs: await recentRuns(db, AUTOMATION),
  };
  if (!body.config.ok) return res.status(200).json(body);

  try {
    const tasksByUser = groupTasksByUser(await getAllListItems(config), config);
    const { names, error: namesError } = await resolveNames(config, Object.keys(tasksByUser));
    body.preview = {
      fetchedAt: new Date().toISOString(),
      namesError,
      users: Object.entries(tasksByUser)
        .map(([id, tasks]) => ({
          id,
          name: names[id] ?? null,
          tasks,
          messages: buildMessages(tasks, config.listUrl),
        }))
        .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id, 'pl')),
    };
  } catch (err) {
    body.preview = { error: err.code ?? err.message };
  }
  return res.status(200).json(body);
}

async function manualSend(req, res, admin) {
  const parsed = SendSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ code: 'invalid', error: msg(req, 'invalid') });

  const config = slackConfig();
  if (config.missing.length) {
    return res.status(503).json({ code: 'config', error: `Brak zmiennych: ${config.missing.join(', ')}` });
  }

  const db = getSupabaseAdmin();
  if (!parsed.data.repeat) {
    const last = (await recentRuns(db, AUTOMATION, 1))?.[0];
    if (last?.summary?.sent > 0 && Date.now() - Date.parse(last.started_at) < REPEAT_GUARD_MS) {
      return res.status(409).json({ code: 'recent_run', run: last });
    }
  }

  const all = groupTasksByUser(await getAllListItems(config), config);
  const wanted = parsed.data.userIds ? new Set(parsed.data.userIds) : null;
  const tasksByUser = Object.fromEntries(Object.entries(all).filter(([id]) => !wanted || wanted.has(id)));
  if (!Object.keys(tasksByUser).length) {
    return res.status(409).json({ code: 'no_recipients', error: 'Brak odbiorców z otwartymi zadaniami.' });
  }

  const results = await sendReminders(config, tasksByUser);
  const summary = { ...summarize(weekIndexWarsaw(), results), selected: Boolean(wanted) };
  await recordRun(db, {
    automation: AUTOMATION,
    trigger: 'manual',
    actor_email: admin.email ?? null,
    status: runStatus(results),
    summary,
  });
  log.info('slack_reminders.manual', { ...summary, by: redact(admin.email) });
  return res.status(summary.failed ? 207 : 200).json({ ...summary, results });
}
