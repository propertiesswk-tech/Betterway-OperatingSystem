import React, { memo, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { DIFC_EASE } from './CorporatePrimitives21';

/** Subtle gold-emerald hairline highlight under institutional CTA controls. */
export const BottomGradient = () => (
  <>
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 -bottom-px block h-px w-full bg-gradient-to-r from-transparent via-[#D7B158] to-transparent opacity-0 transition duration-300 group-hover/btn:opacity-100"
    />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-10 -bottom-px mx-auto block h-px w-1/2 bg-gradient-to-r from-transparent via-[#179373] to-transparent opacity-0 blur-xs transition duration-300 group-hover/btn:opacity-100"
    />
  </>
);

/** Crisp corporate-neat reveal wrapper (260-380ms, zero theatrical slide). */
export const BoxReveal = memo(function BoxReveal({
  children,
  className = '',
  delay = 0,
  width = 'fit-content',
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  width?: 'fit-content' | '100%';
}) {
  return (
    <div style={{ position: 'relative', width, overflow: 'hidden' }} className={className}>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, delay, ease: DIFC_EASE }}
      >
        {children}
      </motion.div>
    </div>
  );
});

/** Concentric Sovereign DIFC compass rings for architectural login backdrop. */
export const Ripple = memo(function Ripple({
  mainCircleSize = 180,
  mainCircleOpacity = 0.22,
  numCircles = 6,
}: {
  mainCircleSize?: number;
  mainCircleOpacity?: number;
  numCircles?: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none overflow-hidden [mask-image:linear-gradient(to_bottom,white,transparent_92%)]"
    >
      {Array.from({ length: numCircles }, (_, i) => {
        const size = mainCircleSize + i * 72;
        const opacity = Math.max(0.04, mainCircleOpacity - i * 0.03);
        const borderStyle = i === numCircles - 1 ? 'dashed' : 'solid';
        return (
          <div
            key={i}
            className="bw-ripple-ring absolute left-1/2 top-1/2 rounded-full border"
            style={{
              width: `${size}px`,
              height: `${size}px`,
              opacity,
              animationDelay: `${i * 0.16}s`,
              borderStyle,
              borderWidth: '1px',
              borderColor: i % 2 === 0 ? 'rgba(215, 177, 88, 0.36)' : 'rgba(138, 219, 196, 0.26)',
              background:
                i === 0
                  ? 'radial-gradient(circle, rgba(23, 147, 115, 0.16), transparent 72%)'
                  : 'rgba(255, 255, 255, 0.01)',
            }}
          />
        );
      })}
    </div>
  );
});

export interface OrbitIconSpec {
  id: string;
  label: string;
  icon: ReactNode;
  radius: number;
  duration: number;
  delay: number;
  reverse?: boolean;
}

/** Single orbital regulatory / bank pillar node (stops cleanly under prefers-reduced-motion). */
export const OrbitingCircles = memo(function OrbitingCircles({
  children,
  radius = 132,
  duration = 28,
  delay = 0,
  reverse = false,
  title,
}: {
  children: ReactNode;
  radius?: number;
  duration?: number;
  delay?: number;
  reverse?: boolean;
  title?: string;
}) {
  return (
    <>
      <svg
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <circle
          cx="50%"
          cy="50%"
          r={radius}
          fill="none"
          stroke="rgba(215, 177, 88, 0.18)"
          strokeWidth="1"
          strokeDasharray="3 6"
        />
      </svg>
      <div
        title={title}
        style={
          {
            '--bw-orbit-radius': radius,
            '--bw-orbit-duration': `${duration}s`,
            animationDelay: `-${delay}s`,
          } as React.CSSProperties
        }
        className={`absolute left-1/2 top-1/2 -ml-6 -mt-6 flex size-11 items-center justify-center rounded-2xl border border-[#D7B158]/40 bg-[#052920]/85 text-[#ECD9A2] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_12px_26px_-10px_rgba(0,0,0,0.62)] backdrop-blur-md ${
          reverse ? 'bw-orbit-item-reverse' : 'bw-orbit-item'
        }`}
      >
        {children}
      </div>
    </>
  );
});

/** Architectural orbital display showcasing Betterway OS regulatory & banking pillars. */
export const TechOrbitDisplay = memo(function TechOrbitDisplay({
  iconsArray,
  centerContent,
  className = '',
}: {
  iconsArray: OrbitIconSpec[];
  centerContent: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden ${className}`}>
      <Ripple mainCircleSize={170} mainCircleOpacity={0.22} numCircles={6} />
      <div className="relative z-10 flex flex-col items-center text-center px-6">{centerContent}</div>
      {iconsArray.map((item) => (
        <OrbitingCircles
          key={item.id}
          radius={item.radius}
          duration={item.duration}
          delay={item.delay}
          reverse={item.reverse}
          title={item.label}
        >
          {item.icon}
        </OrbitingCircles>
      ))}
    </div>
  );
});
