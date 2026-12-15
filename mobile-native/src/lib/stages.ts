import { PIPELINE_STAGES } from './shared/workflow';
import type { StageDef } from './types';

// Derived directly from the byte-synced Betterway OS workflow definitions (src/shared/mortgage/workflow.ts).
export const STAGES: StageDef[] = PIPELINE_STAGES.map((s) => ({
  order: s.order,
  code: s.code,
  label: s.label,
  shortLabel: s.shortLabel,
  ownerDesk: s.ownerDesk,
  slaHours: s.slaHours,
  requiredEvidence: s.requiredEvidence,
  accentHex: s.accentHex,
}));

export const stageOf = (code: string) => STAGES.find((s) => s.code === code) ?? STAGES[0];
export const nextStageOf = (code: string) => STAGES.find((s) => s.order === stageOf(code).order + 1) ?? null;
