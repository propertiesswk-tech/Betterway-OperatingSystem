import type { CoApplicantInfo } from '../../lib/applicants';

export interface ClientDocument {
  id: string;
  name: string;
  owner?: string;
  mandatory?: boolean;
  /** pending: still needed · uploaded: we have it · verified: checked · rejected: please send again */
  status: string;
  fileName?: string;
}

/** What the server shows a client about their own case (sanitizeCaseLoginForClient). */
export interface ClientApplication {
  id: string;
  refId: string;
  permanentRef: string;
  createdAt: string;
  updatedAt: string;
  advisorName?: string;
  pipelineStage: string;
  stageHistory?: Array<{ stage: string; updatedAt: string }>;
  propertyDetails?: { community?: string; projectOrBuilding?: string; propertyValueAed?: number; requestedLoanAed?: number; emirate?: string };
  mainApplicant?: { fullName?: string };
  coApplicants?: CoApplicantInfo[];
  documents?: ClientDocument[];
  notes?: Array<{ id: string; authorType: 'client' | 'staff'; authorName: string; message: string; createdAt: string }>;
  bankApplications?: Array<{ bankName: string; status: string; appliedAt: string }>;
}
