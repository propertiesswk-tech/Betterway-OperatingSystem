import React from 'react'
import { BRAND } from '../lib/brand'

/**
 * Official Betterway Mortgages horizontal corporate logo lockup
 * (sculpted emerald-gold `b` house mark + bold `betterway` + spaced gold `M O R T G A G E S`).
 */
export function BwLogo({
  tone = 'light',
  variant: _variant = 'master',
  className = '',
  style,
  label = 'Betterway Mortgages',
  priority = false,
}: {
  tone?: 'light' | 'dark'
  variant?: 'master' | 'nav'
  className?: string
  style?: React.CSSProperties
  label?: string
  priority?: boolean
}) {
  const src = tone === 'dark' ? BRAND.logoDark : BRAND.logoLight
  return (
    <img
      src={src}
      width={1004}
      height={276}
      alt={label}
      decoding={priority ? 'sync' : 'async'}
      draggable={false}
      className={className}
      style={{
        display: 'block',
        width: 'auto',
        flexShrink: 0,
        objectFit: 'contain',
        userSelect: 'none',
        ...style,
      }}
    />
  )
}

/**
 * Official Betterway Mortgages standalone sculpted emerald-gold `b` house emblem.
 */
export function BwEmblem({
  tone = 'light',
  detail: _detail = 'nav',
  className = '',
  style,
  label = 'Betterway Mortgages',
}: {
  tone?: 'light' | 'dark'
  detail?: 'master' | 'nav'
  className?: string
  style?: React.CSSProperties
  label?: string
}) {
  const src = tone === 'dark' ? BRAND.iconDark : BRAND.icon
  return (
    <img
      src={src}
      width={512}
      height={512}
      alt={label}
      aria-hidden={label ? undefined : true}
      decoding="async"
      draggable={false}
      className={/\bhidden\b/.test(className) ? className : `block ${className}`}
      style={{
        width: 'auto',
        flexShrink: 0,
        objectFit: 'contain',
        userSelect: 'none',
        ...style,
      }}
    />
  )
}
