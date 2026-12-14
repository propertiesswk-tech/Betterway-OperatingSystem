import { NextResponse } from 'next/server';

/** Retired: this route marked a document "uploaded" without any file. Clients upload through /api/v1/portal/documents/file. */
export async function POST() {
  return NextResponse.json(
    { error: 'GONE: Please upload the document file itself from your portal page.' },
    { status: 410, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
