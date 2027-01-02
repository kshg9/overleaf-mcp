// Periodic cleanup of expired D1 rows (console sessions, rate-limit windows,
// and abandoned OAuth consent transactions). Invoked by the daily Cron Trigger.

export async function cleanupExpiredRows(db: D1Database, now = new Date()): Promise<void> {
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  await db.batch([
    db.prepare("DELETE FROM console_sessions WHERE expires_at <= ?").bind(nowIso),
    db.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").bind(nowIso),
    db.prepare("DELETE FROM consent_transactions WHERE expires_at <= ?").bind(nowMs),
  ]);
}
