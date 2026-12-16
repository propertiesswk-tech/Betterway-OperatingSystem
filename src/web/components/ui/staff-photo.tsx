import React, { useState } from 'react';
import { initials } from '../../lib/format';

export function resolveStaffPhoto(_email?: string, explicitPhoto?: string): string | null {
  if (explicitPhoto) return explicitPhoto;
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
