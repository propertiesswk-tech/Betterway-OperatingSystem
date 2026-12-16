import React, { useEffect, useState } from 'react';
import { initials } from '../../lib/format';

const GENERIC_ROLE_EMAIL_PREFIXES = new Set([
  'admin',
  'administrator',
  'office',
  'manager',
  'sales',
  'operations',
  'ops',
  'hr',
  'marketing',
  'it',
  'advisor',
  'advisor1',
  'advisor2',
  'advisor3',
  'owner',
  'coowner',
  'founder',
  'partner',
  'info',
  'support',
  'hello',
  'contact',
  'careers',
  'compliance',
  'finance',
  'accounts',
  'team',
  'desk',
]);

let hydratedSlugs: Set<string> | null = null;
let inflightFetch: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function slugifyStaffPortraitKey(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function registerAvailableStaffPortraitSlugs(slugs?: readonly string[] | null): void {
  if (!Array.isArray(slugs)) return;
  const clean = new Set(
    slugs
      .map((s) => slugifyStaffPortraitKey(s))
      .filter(Boolean),
  );
  hydratedSlugs = clean;
  for (const fn of listeners) fn();
}

function ensurePortraitSlugsLoaded(): void {
  if (hydratedSlugs !== null || inflightFetch !== null || typeof window === 'undefined' || typeof fetch !== 'function') {
    return;
  }
  inflightFetch = fetch('/api/public/staff-portraits', { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) {
        hydratedSlugs = hydratedSlugs ?? new Set();
        return;
      }
      const data = (await res.json().catch(() => null)) as { slugs?: string[] } | null;
      registerAvailableStaffPortraitSlugs(Array.isArray(data?.slugs) ? data!.slugs : []);
    })
    .catch(() => {
      hydratedSlugs = hydratedSlugs ?? new Set();
    })
    .finally(() => {
      inflightFetch = null;
    });
}

export function matchStaffPortraitSlug(
  name?: string | null,
  email?: string | null,
  slugSet: ReadonlySet<string> | null = hydratedSlugs,
): string | null {
  if (!slugSet || slugSet.size === 0) return null;

  const nameSlug = slugifyStaffPortraitKey(name);
  if (nameSlug && slugSet.has(nameSlug)) {
    return nameSlug;
  }

  const emailLocal = String(email || '').split('@')[0] || '';
  const emailSlug = slugifyStaffPortraitKey(emailLocal);
  if (!emailSlug) return null;
  if (slugSet.has(emailSlug)) {
    return emailSlug;
  }

  if (emailSlug.length >= 4 && !GENERIC_ROLE_EMAIL_PREFIXES.has(emailSlug)) {
    const matches: string[] = [];
    for (const candidate of slugSet) {
      if (candidate.startsWith(`${emailSlug}-`)) {
        matches.push(candidate);
      }
    }
    if (matches.length === 1) {
      return matches[0]!;
    }
  }

  return null;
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

  const matchedSlug = matchStaffPortraitSlug(name, email, slugSet);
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
}: {
  name?: string;
  email?: string;
  photo?: string | null;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    setFailed(false);
  }, [name, email, photo]);

  useEffect(() => {
    if (hydratedSlugs === null) {
      ensurePortraitSlugsLoaded();
    }
    const onUpdate = () => setTick((n) => n + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const src = !failed ? resolveStaffPhoto(email, photo, name) : null;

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
