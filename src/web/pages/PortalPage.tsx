import React from 'react';
import { PartnerPortalPage } from './PartnerPortalPage';

/** /portal: the client portal. The same door as the Hub, opened on the client side. */
export function PortalPage() {
  return <PartnerPortalPage start="client" />;
}
