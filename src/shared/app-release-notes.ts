/**
 * What people read when a new phone app is ready: the pop-up and the strip in the app, the download page and the
 * Mobile apps page. One text for each version, in plain words, written before the version is released.
 * `tests/batch-d-social-and-apps.ts` fails when the version being released has no text of its own.
 */
export type AppChannel = 'mobile' | 'inside'

export const APP_RELEASE_NOTES: Record<AppChannel, Record<string, string>> = {
  mobile: {
    '4.16.0':
      'The last update you install by hand for a long time: small changes now arrive by themselves. Check-in and visits take a live photo and your place. Change your photo under Me, and edit your cards and posts. Also new: a demo account with every situation to try.',
    '4.15.0':
      'A clean home screen: what to do next, three numbers of the day and eight shortcuts. Your day opens line by line, and everything else is under All pages. Also new: calls and leads for every department, and Assign work.',
    '4.14.0':
      'Calls, leads and enquiries for every department. Owners, HR, the Office Admin and managers give work to people under Assign work, and a number you call becomes a lead in one tap.',
  },
  inside: {
    '1.4.0':
      'The last update you install by hand for a long time: from now on small changes arrive by themselves. You see the photo next to each name, and change your own under You. The demo account works here too.',
    '1.3.6': 'Clearer team calls and messages, and small fixes.',
  },
}

const PLAIN = 'Improvements and small fixes.'

/** The text of this version. A text sent with the release is used only for a version that has none here. */
export function releaseNotesFor(channel: AppChannel, version: string, sent = ''): string {
  return APP_RELEASE_NOTES[channel][version.trim()] ?? (sent.trim() || PLAIN)
}
