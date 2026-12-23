/**
 * Asking for the camera or the location puts the app in the background for a moment: Android opens its own screen for
 * the question, even when the answer is already known. While that lasts, the app must not cover itself or start over.
 */
let open = 0;

export const isAskingPermission = () => open > 0;

export async function askPermission<T>(ask: () => Promise<T>): Promise<T> {
  open += 1;
  try {
    return await ask();
  } finally {
    // The "app is back" event arrives just after the answer.
    setTimeout(() => {
      open -= 1;
    }, 800);
  }
}
