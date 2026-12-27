/** How long the app must have been away before a waiting update may start it again. */
export const AWAY_MS = 10 * 60_000;

/**
 * May the app start again now, to use the update it has already downloaded? Only when the person comes back after a
 * while, and nothing would be lost: no text in the making, no call, and no page being opened from a notification.
 */
export function mayRestart(s: { waiting: boolean; awayMs: number; wrote: boolean; pathBefore: string; pathNow: string }): boolean {
  return s.waiting && s.awayMs >= AWAY_MS && !s.wrote && s.pathBefore === s.pathNow && !s.pathNow.startsWith('/call');
}
