import { useEffect } from 'react';

/** The policy is one page, /privacy.html, that also opens without the app. */
export function PrivacyPage() {
  useEffect(() => {
    window.location.replace('/privacy.html');
  }, []);
  return null;
}
