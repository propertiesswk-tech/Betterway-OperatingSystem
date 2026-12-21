/**
 * Betterway OS — Locked v1.0.0 Base Model Integrity Anchor
 *
 * All Phase 2+ architectural evolutions sit incrementally on top of the locked
 * v1.0.0-base-model release (branch `base/v1-locked`, commit `5d99a44`).
 */

import { SIDEBAR_FOLDER_ORDER, type SidebarFolderId } from './sidebar-catalog';

export const V1_BASE_MODEL_VERSION = '1.0.0' as const;
export const V1_BASE_MODEL_TAG = 'v1.0.0-base-model' as const;
export const V1_BASE_MODEL_BRANCH = 'base/v1-locked' as const;
export const V1_BASE_MODEL_COMMIT = '5d99a44' as const;
export const V1_BASE_MODEL_LOCKED_AT = '2026-12-15' as const;

/**
 * Sidebar folders in working order: the day's start, the mortgage pipeline step by step,
 * then company operations, HR, accounts, tools and settings (see `sidebar-catalog.ts`).
 */
export const V1_SIDEBAR_FOLDER_ORDER = SIDEBAR_FOLDER_ORDER;

export type V1SidebarFolderId = SidebarFolderId;

export const V1_INVARIANTS = Object.freeze({
  engine: 'Vite 7 + React 19 + Fastify 5',
  palette: 'Sovereign DIFC',
  paletteTokens: Object.freeze({
    alabasterBg: '#F1EFE9',
    pureWhiteCard: '#FFFFFF',
    midnightNavy: '#070E1A',
    sovereignEmerald: '#0E6954',
    champagneGold: '#D7B158',
  }),
  permanentRefPrefix: 'BW-REF',
  logoAssetRoot: '/brand/',
  sidebarFolderOrder: V1_SIDEBAR_FOLDER_ORDER,
} as const);

export interface V1BaseModelMetadata {
  readonly version: typeof V1_BASE_MODEL_VERSION;
  readonly tag: typeof V1_BASE_MODEL_TAG;
  readonly branch: typeof V1_BASE_MODEL_BRANCH;
  readonly commit: typeof V1_BASE_MODEL_COMMIT;
  readonly lockedAt: typeof V1_BASE_MODEL_LOCKED_AT;
  readonly invariants: typeof V1_INVARIANTS;
}

export const V1_BASE_MODEL_METADATA: V1BaseModelMetadata = Object.freeze({
  version: V1_BASE_MODEL_VERSION,
  tag: V1_BASE_MODEL_TAG,
  branch: V1_BASE_MODEL_BRANCH,
  commit: V1_BASE_MODEL_COMMIT,
  lockedAt: V1_BASE_MODEL_LOCKED_AT,
  invariants: V1_INVARIANTS,
});

const EXPECTED_FOLDERS: readonly string[] = [
  'my_day',
  'pipeline',
  'operations',
  'hr',
  'accounts',
  'tools',
  'settings',
];

/**
 * Verifies that the locked v1.0.0 base model anchor and core invariants remain intact.
 * Returns the frozen base-model metadata descriptor for runtime reporting (e.g. /api/health).
 */
export function assertV1BaseModelIntegrity(): V1BaseModelMetadata {
  if (
    V1_BASE_MODEL_VERSION !== '1.0.0' ||
    V1_BASE_MODEL_TAG !== 'v1.0.0-base-model' ||
    V1_BASE_MODEL_BRANCH !== 'base/v1-locked' ||
    V1_BASE_MODEL_COMMIT !== '5d99a44' ||
    V1_BASE_MODEL_LOCKED_AT !== '2026-12-15'
  ) {
    throw new Error('v1.0.0-base-model lock metadata integrity violation');
  }

  if (
    V1_INVARIANTS.engine !== 'Vite 7 + React 19 + Fastify 5' ||
    V1_INVARIANTS.palette !== 'Sovereign DIFC' ||
    V1_INVARIANTS.permanentRefPrefix !== 'BW-REF'
  ) {
    throw new Error('v1.0.0-base-model core invariant integrity violation');
  }

  if (
    V1_INVARIANTS.sidebarFolderOrder.length !== EXPECTED_FOLDERS.length ||
    EXPECTED_FOLDERS.some((folder, idx) => V1_INVARIANTS.sidebarFolderOrder[idx] !== folder)
  ) {
    throw new Error('v1.0.0-base-model sidebar folder order integrity violation');
  }

  return V1_BASE_MODEL_METADATA;
}
