/**
 * Ref-counted Android FLAG_SECURE controller for Client Privacy Vault screens.
 * Overlapping enter/leave sequences (e.g. popping `lead/[id]` back to `leads`, where the parent
 * screen's focus callback runs before the child's cleanup) keep FLAG_SECURE enabled until the
 * final secure screen exits or `reset()` is invoked on sign-out.
 */
export interface ScreenSecureController {
  acquire(): number;
  release(): number;
  reset(): number;
  count(): number;
}

export function createScreenSecureController(apply: (enabled: boolean) => void): ScreenSecureController {
  let refs = 0;

  return {
    acquire() {
      refs += 1;
      if (refs === 1) apply(true);
      return refs;
    },
    release() {
      if (refs === 0) return 0;
      refs -= 1;
      if (refs === 0) apply(false);
      return refs;
    },
    reset() {
      refs = 0;
      apply(false);
      return 0;
    },
    count() {
      return refs;
    },
  };
}
