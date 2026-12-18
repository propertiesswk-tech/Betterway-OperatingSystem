import React from 'react';
import { PageHeader } from '../ui/kit';
import { WhatsAppWebMessenger } from './inside/WhatsAppWebMessenger';

export function ChatPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Internal & External Collaboration"
        title="Betterway Messenger"
        subtitle="WhatsApp-grade real-time messaging, attachments, reactions, read receipts & deal rooms across Internal Staff and External RERA Partners / Bank RMs."
      />
      <WhatsAppWebMessenger />
    </div>
  );
}
