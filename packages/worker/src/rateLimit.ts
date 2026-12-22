// Small fixed-window rate limiter backed by D1 so limits hold across isolates.

export async function allowRate(
  db: D1Database,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const now = new Date();
  const nowIso = now.toISOString();
  const expires = new Date(now.getTime() + windowSeconds * 1000).toISOString();
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET
         count = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
         expires_at = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.expires_at END
       RETURNING count`,
    )
    .bind(bucket, expires, nowIso, nowIso, expires)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit;
}

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}
