import React from 'react';
import { BwEmblem } from '../BwBrand';

/**
 * Sovereign DIFC Corporate Animated Architectural Background.
 * Dual-mode:
 *  - `login`: Deep Midnight Navy & Sovereign Emerald ambient wash with compass arcs and subtle gold horizon hairline.
 *  - `os`: Ultra-low opacity corporate silk wash so financial ledgers, forms & tables remain 100% crisp and legible.
 *
 * Respects `prefers-reduced-motion` and hides automatically in print.
 */
export function LogoAmbientBackground({
  variant = 'os',
  enabled = true,
  opacity,
}: {
  variant?: 'os' | 'login';
  enabled?: boolean;
  opacity?: number;
}) {
  if (!enabled) return null;

  if (variant === 'login') {
    return (
      <div
        aria-hidden="true"
        className="bw-login-ambient no-print pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      >
        <div
          className="bw-sovereign-orb bw-sovereign-drift-a"
          style={{
            width: '48vmax',
            height: '48vmax',
            top: '-18vmax',
            left: '-14vmax',
            background:
              'radial-gradient(circle at 42% 42%, rgba(23, 147, 115, 0.28) 0%, rgba(14, 105, 84, 0.12) 45%, rgba(7, 14, 26, 0) 72%)',
          }}
        />
        <div
          className="bw-sovereign-orb bw-sovereign-drift-b"
          style={{
            width: '44vmax',
            height: '44vmax',
            top: '-14vmax',
            right: '-12vmax',
            background:
              'radial-gradient(circle at 54% 46%, rgba(215, 177, 88, 0.22) 0%, rgba(138, 101, 24, 0.1) 48%, rgba(7, 14, 26, 0) 74%)',
          }}
        />
        <div className="bw-sovereign-beam bw-sovereign-beam-1 opacity-60" />
        <div className="bw-sovereign-beam bw-sovereign-beam-2 opacity-50" />

        <svg
          className="bw-sovereign-arcs absolute -right-[14vmax] -bottom-[18vmax] w-[54vmax] h-[54vmax] opacity-[0.13]"
          viewBox="0 0 600 600"
          fill="none"
        >
          <circle cx="300" cy="300" r="260" stroke="#D7B158" strokeWidth="0.9" strokeDasharray="4 10" />
          <circle cx="300" cy="300" r="205" stroke="#179373" strokeWidth="0.8" strokeDasharray="2 8" />
          <circle cx="300" cy="300" r="145" stroke="#D7B158" strokeWidth="0.7" opacity="0.65" />
        </svg>
      </div>
    );
  }

  const watermarkOpacity = opacity ?? 0.032;

  return (
    <div
      aria-hidden="true"
      className="bw-logo-ambient no-print pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      <div
        className="bw-sovereign-orb bw-sovereign-drift-a"
        style={{
          width: '40vmax',
          height: '40vmax',
          top: '-18vmax',
          left: '-12vmax',
          background:
            'radial-gradient(circle at 40% 40%, rgba(14, 105, 84, 0.08) 0%, rgba(23, 147, 115, 0.04) 46%, rgba(14, 105, 84, 0) 74%)',
        }}
      />
      <div
        className="bw-sovereign-orb bw-sovereign-drift-b"
        style={{
          width: '38vmax',
          height: '38vmax',
          top: '-14vmax',
          right: '-10vmax',
          background:
            'radial-gradient(circle at 55% 42%, rgba(215, 177, 88, 0.09) 0%, rgba(236, 217, 162, 0.04) 48%, rgba(138, 101, 24, 0) 74%)',
        }}
      />
      <svg
        className="bw-sovereign-arcs absolute -right-[16vmax] -bottom-[20vmax] w-[48vmax] h-[48vmax] opacity-[0.06]"
        viewBox="0 0 600 600"
        fill="none"
      >
        <circle cx="300" cy="300" r="250" stroke="#D7B158" strokeWidth="0.9" strokeDasharray="4 12" />
        <circle cx="300" cy="300" r="185" stroke="#0E6954" strokeWidth="0.8" strokeDasharray="2 10" />
      </svg>
      <div
        className="fixed inset-0 flex items-center justify-end pr-6 pb-8"
        style={{ opacity: watermarkOpacity }}
      >
        <div className="transform translate-x-12 translate-y-16 scale-[4.0]">
          <BwEmblem detail="master" className="w-36 h-36" />
        </div>
      </div>
    </div>
  );
}
