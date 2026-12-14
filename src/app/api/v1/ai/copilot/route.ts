import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { getCapabilitiesForRole } from '@/lib/auth/rbac';
import { answerUnderwritingQuery } from '@/lib/ai/underwriting-engine';
import {
  getFreeAiProvidersStatus,
  type AiChatMessage,
  type InHouseAiMode,
} from '@/lib/ai/free-llm-router';

const ALLOWED_MODES = new Set<InHouseAiMode>(['underwriting', 'letter_drafter', 'whatsapp_reply', 'doc_analyzer']);

export async function GET() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  return NextResponse.json({
    providers: getFreeAiProvidersStatus(),
  });
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (getCapabilitiesForRole(auth.user.role).pipelineScope === 'NONE') {
    return NextResponse.json({ error: 'FORBIDDEN: Underwriting desk is restricted from your role.' }, { status: 403 });
  }
  try {
    const body = (await req.json()) as {
      prompt?: string;
      mode?: string;
      history?: AiChatMessage[];
      preferredTier?: 'auto' | 'ollama' | 'cloud' | 'core';
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    if (prompt.length > 4000) {
      return NextResponse.json({ error: 'Prompt exceeds maximum 4,000 characters.' }, { status: 400 });
    }
    const mode: InHouseAiMode = ALLOWED_MODES.has(body.mode as InHouseAiMode)
      ? (body.mode as InHouseAiMode)
      : 'underwriting';
    const history = Array.isArray(body.history)
      ? body.history
          .filter(
            (m): m is AiChatMessage =>
              Boolean(m) && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string',
          )
          .slice(-8)
      : [];

    const res = await answerUnderwritingQuery(prompt, auth.user, {
      mode,
      history,
      preferredTier: body.preferredTier || 'auto',
    });
    return NextResponse.json(res);
  } catch (err: unknown) {
    return NextResponse.json({ error: genericError(err, 'Underwriting query error') }, { status: 500 });
  }
}
