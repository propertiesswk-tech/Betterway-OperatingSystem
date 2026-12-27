import React, { useEffect, useState } from 'react';
import { matchPortrait, portraitKey } from '@shared/portrait-match';
import { initials } from '../../lib/format';

let hydratedSlugs: Set<string> | null = null;
/** The photos people uploaded themselves, by e-mail address and by name. They go before the ones that came with the system. */
let uploaded: Readonly<Record<string, string>> = {};
const listeners = new Set<() => void>();

export function registerAvailableStaffPortraitSlugs(slugs?: readonly string[] | null): void {
  if (!Array.isArray(slugs)) return;
  const clean = new Set(
    slugs
      .map((s) => portraitKey(s))
      .filter(Boolean),
  );
  hydratedSlugs = clean;
  for (const fn of listeners) fn();
}

export function registerUploadedStaffPhotos(photos?: Readonly<Record<string, string>> | null): void {
  if (!photos || JSON.stringify(photos) === JSON.stringify(uploaded)) return;
  uploaded = photos;
  for (const fn of listeners) fn();
}

export function resolveStaffPhoto(
  email?: string | null,
  explicitPhoto?: string | null,
  name?: string | null,
  slugSet: ReadonlySet<string> | null = hydratedSlugs,
): string | null {
  const cleanExplicit = String(explicitPhoto || '').trim();
  if (
    cleanExplicit &&
    (cleanExplicit.startsWith('/') ||
      cleanExplicit.startsWith('http://') ||
      cleanExplicit.startsWith('https://') ||
      cleanExplicit.startsWith('data:image/'))
  ) {
    return cleanExplicit;
  }

  const own = uploaded[String(email || '').trim().toLowerCase()] || uploaded[portraitKey(name)];
  if (own) return own;

  const matchedSlug = matchPortrait(name, email, slugSet);
  if (matchedSlug) {
    return `/staff/${matchedSlug}.jpg`;
  }
  return null;
}

export function StaffPhoto({
  name,
  email,
  photo,
  size = 36,
  className = '',
  exact,
}: {
  name?: string;
  email?: string;
  photo?: string | null;
  size?: number;
  className?: string;
  /** Show this photo or the letters, without looking for a photo by name. */
  exact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    setFailed(false);
  }, [name, email, photo]);

  useEffect(() => {
    const onUpdate = () => setTick((n) => n + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const src = failed ? null : exact ? photo : resolveStaffPhoto(email, photo, name);

  if (src) {
    return (
      <img
        src={src}
        alt={name || 'Betterway Staff'}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className={`rounded-full object-cover border border-[#D7B158]/50 shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size, fontSize: Math.max(10, Math.floor(size * 0.36)) }}
      className={`rounded-full bg-gradient-to-br from-[#0E6954] to-[#070E1A] text-[#D7B158] font-bold flex items-center justify-center border border-[#D7B158]/40 shrink-0 ${className}`}
      aria-label={name || 'Staff Avatar'}
    >
      {initials(name)}
    </div>
  );
}
