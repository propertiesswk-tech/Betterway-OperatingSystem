import type { EnquiryMessageDto, EnquiryThreadDto } from '@/lib/shared/enquiries';
import type { GivePerson } from '@/lib/shared/give-out';

/** The enquiry inbox, as `/api/v1/enquiry-desk` sends it. */
export interface EnquiryDesk {
  me: number;
  /** False: only the enquiries given to this person. */
  all: boolean;
  threads: EnquiryThreadDto[];
  counts: { waiting: number; open: number; mine: number; closed: number };
  people: GivePerson[];
  sources: { value: string; label: string }[];
}
export interface EnquiryConversation {
  thread: EnquiryThreadDto;
  messages: EnquiryMessageDto[];
  lead: { id: number; ref: string; status: string; owner: string; next: string | null; open: boolean } | null;
  case: { id: number; ref: string; open: boolean } | null;
  partner: { id: number; name: string; code: string; status: string } | null;
}

export function waitTone(since: string): 'danger' | 'warning' | 'gold' {
  const min = (Date.now() - Date.parse(since)) / 60_000;
  return min >= 60 ? 'danger' : min >= 20 ? 'warning' : 'gold';
}
