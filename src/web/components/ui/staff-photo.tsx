import React, { useState } from 'react';
import { initials } from '../../lib/format';

const PHOTO_MAP: Record<string, string> = {
  'warda.kapadia@betterwaymortgages.ae': '/staff/warda-kapadia.jpg',
  'shabib.siraj@betterwaymortgages.ae': '/staff/shabib-siraj.jpg',
  'daniel.xavier@betterwaymortgages.ae': '/staff/daniel-xavier.jpg',
  'elton.frank@betterwaymortgages.ae': '/staff/elton-frank.jpg',
  'rahaba.azeez@betterwaymortgages.ae': '/staff/rahaba-azeez.jpg',
  'mohammad.nusrik@betterwaymortgages.ae': '/staff/mohammad-nusrik.jpg',
  'asif.khan@betterwaymortgages.ae': '/staff/asif-khan.jpg',
  'reshma.rajan@betterwaymortgages.ae': '/staff/reshma-rajan.jpg',
};

export function resolveStaffPhoto(email?: string, explicitPhoto?: string): string | null {
  if (explicitPhoto) return explicitPhoto;
  if (!email) return null;
  return PHOTO_MAP[email.trim().toLowerCase()] || null;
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
  photo?: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = !failed ? resolveStaffPhoto(email, photo) : null;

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
