import React from 'react';
import { PageHeader } from '../ui/kit';
import { WhatsAppWebMessenger } from './inside/WhatsAppWebMessenger';

export function ChatPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Messages"
        title="Betterway Messenger"
        subtitle="Chat with colleagues, partners and bank contacts, and share files."
      />
      <WhatsAppWebMessenger />
    </div>
  );
}
