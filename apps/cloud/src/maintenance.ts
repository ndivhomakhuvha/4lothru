import type { Database } from "./db.js";

/** Remove expired sessions and stale invites so tables do not grow forever. */
export async function cleanupExpired(db: Database): Promise<void> {
  await db.query("DELETE FROM sessions WHERE expires_at < now()");
  await db.query("DELETE FROM invites WHERE accepted_at IS NULL AND expires_at < now()");
}

export function startMaintenance(db: Database, intervalMs = 60 * 60 * 1000): () => void {
  const run = () => {
    void cleanupExpired(db).catch((error) => console.error("4lothru maintenance failed", error));
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
