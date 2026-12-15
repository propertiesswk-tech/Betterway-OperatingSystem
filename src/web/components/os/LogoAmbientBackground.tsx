import React from 'react';
import { BwEmblem } from '../BwBrand';

export function LogoAmbientBackground({ opacity = 0.04 }: { opacity?: number }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none z-0 flex items-center justify-end pr-6 pb-8"
      style={{ opacity }}
    >
      <div className="transform translate-x-12 translate-y-16 scale-[4.2]">
        <BwEmblem detail="master" className="w-36 h-36" />
      </div>
    </div>
  );
}
