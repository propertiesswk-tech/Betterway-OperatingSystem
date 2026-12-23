/**
 * Betterway Mortgage Broker L.L.C — Complete Corporate & Mortgage Letters & Templates Library (40 Templates).
 * Covers every mortgage lifecycle stage (1. Leads -> 2. Enquiry -> 3. Client Mortgage Application -> AIP -> Valuation -> FOL -> NOC -> DLD Closing),
 * Company Operations, Bank DSA Agreements & VAT Invoices, Dubai/MOHRE HR Operations, and UAE CBUAE/AML/PDPL Compliance.
 *
 * Uses [Field_Name] placeholders compatible with extractTemplatePlaceholders() & fillTemplateText().
 */

import { BUILTIN_KYC_TEMPLATES } from './kyc-templates';
import { BW_COMPANY_ADDRESS, BW_COMPANY_PHONE } from '../corporate-footer';

export type DocumentStudioCategoryId =
  | 'lead_enquiry'
  | 'case_login'
  | 'aip_valuation_fol'
  | 'noc_trustee_closing'
  | 'company_ops_dsa'
  | 'hr_team'
  | 'compliance_pdpl';

export interface DocumentStudioTemplate {
  id: string;
  code: string;
  title: string;
  category: string;
  categoryId: DocumentStudioCategoryId;
  stageTag: string;
  audience: 'Client' | 'Bank' | 'Developer' | 'Partner' | 'Staff / HR' | 'Internal / Compliance';
  status: 'Active';
  body_template: string;
}

export interface LetterheadAddressPreset {
  id: string;
  label: string;
  address: string;
  phone: string;
}

export const DEFAULT_LETTERHEAD_PRESETS: LetterheadAddressPreset[] = [
  {
    id: 'oud-metha-hq',
    label: 'Head office, Umm Hurair 2',
    address: BW_COMPANY_ADDRESS,
    phone: BW_COMPANY_PHONE,
  },
];

/** Sample offices that older versions saved with the letterhead. The company has no office there, so they are never printed. */
const SAMPLE_OFFICE_IDS = new Set(['difc-desk', 'business-bay', 'abu-dhabi']);
const SAMPLE_OFFICE_RE = /Gate Avenue, South Zone|Bay Square, Building 8|Al Maryah Island, Abu Dhabi Global Market/i;

/** The saved letterhead offices without the old samples; the registered office when none is left. */
export function letterheadOffices(saved: unknown): LetterheadAddressPreset[] {
  const list = (Array.isArray(saved) ? (saved as LetterheadAddressPreset[]) : []).filter(
    (p) => p && p.address && !(SAMPLE_OFFICE_IDS.has(String(p.id)) && SAMPLE_OFFICE_RE.test(String(p.address))),
  );
  return list.length ? list.slice(0, 8) : DEFAULT_LETTERHEAD_PRESETS;
}

export const DOCUMENT_STUDIO_CATEGORIES: Array<{
  id: DocumentStudioCategoryId;
  num: string;
  label: string;
  desc: string;
}> = [
  { id: 'lead_enquiry', num: '01', label: 'Lead & Enquiry Stage', desc: 'Mandates, 3-bank proposals, fee sheets & checklists' },
  { id: 'case_login', num: '02', label: 'Application & Bank Submission', desc: 'KYC forms, portal credentials, AECB consent & credit notes' },
  { id: 'aip_valuation_fol', num: '03', label: 'Pre-Approval, Valuation & FOL', desc: 'AIP briefs, valuation access, FOL review, Takaful & buyouts' },
  { id: 'noc_trustee_closing', num: '04', label: 'Developer NOC & DLD Closing', desc: 'e-NOC cover letters, manager cheques, POA & handover pack' },
  { id: 'company_ops_dsa', num: '05', label: 'Company Ops, DSA & Finance', desc: 'Referral agreements, VAT invoices, NDAs, memos & resolutions' },
  { id: 'hr_team', num: '06', label: 'HR & Staff Operations', desc: 'Offer letters, NOCs, salary certificates, warnings & EOSB' },
  { id: 'compliance_pdpl', num: '07', label: 'Compliance, AML & UAE PDPL', desc: 'PDPL consents, AML/PEP declarations, EDD & complaints' },
];

const KYC_WRAPPED: DocumentStudioTemplate[] = BUILTIN_KYC_TEMPLATES.map((t) => ({
  id: t.id,
  code: t.code,
  title: t.title,
  category: 'Application & Bank Submission',
  categoryId: 'case_login',
  stageTag: 'Stage 02 · Mortgage Application',
  audience: 'Client',
  status: 'Active',
  body_template: t.body_template,
}));

export const DOCUMENT_STUDIO_TEMPLATES: DocumentStudioTemplate[] = [
  /* ===================== 01. LEAD & ENQUIRY STAGE ===================== */
  {
    id: 'ds-01-mandate-kfs',
    code: 'BW-MANDATE-KFS',
    title: 'Client Engagement Mandate & CBUAE Key Facts Statement (Zero Broker Fee)',
    category: 'Lead & Enquiry Stage',
    categoryId: 'lead_enquiry',
    stageTag: 'Stage 01 · Enquiry',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Mandate_Date]
REFERENCE NO: [Case_Ref_ID]

TO: [Applicant_Full_Name] (Main Applicant) & [Co_Borrower_Full_Name] (Co-Borrower)
OFFICIAL WORK EMAIL: [Official_Email_ID]
MOBILE: [Applicant_Mobile_No]

SUBJECT: UAE MORTGAGE ADVISORY MANDATE & CBUAE KEY FACTS STATEMENT (AED 0 CLIENT BROKER FEE)

Dear [Applicant_Full_Name],

Thank you for appointing Betterway Mortgage Broker L.L.C (DET Licence #1193921 · DUL CC5804) to advise on and structure your UAE residential mortgage facility.

1. FACILITY OVERVIEW
- Property Community / Project: [Property_Community]
- Estimated Purchase Price / Value: AED [Property_Value_AED]
- Target Mortgage Facility: AED [Requested_Loan_AED] ([LTV_Pct]% LTV)
- Borrower Profile: [Borrower_Profile_Type] · [Residency_Status]
- Preferred Product Structure: [Conventional_Or_Islamic]

2. ZERO CLIENT BROKER FEE DECLARATION
Betterway Mortgage Broker L.L.C charges AED 0 (Zero) advisory or brokerage fee to residential mortgage clients. Betterway Mortgage Broker L.L.C is remunerated directly by the lending UAE bank upon successful disbursal under its Direct Sales Agency (DSA) partnership.

3. CBUAE KEY FACTS & DISCLOSURES
- Maximum Debt Burden Ratio (DBR): Strictly capped at 50% of verified monthly income under Central Bank of the UAE (CBUAE) rules (including 5% of total credit card limits).
- Loan-to-Value (LTV) Cap: Up to 80% for UAE Expat Residents (<= AED 5M), 85% for UAE Nationals (<= AED 5M), and 60% for Non-Residents.
- Government & Third-Party Fees (paid directly to DLD/Bank): 4% DLD Transfer Fee + AED 580 Admin + Trustee Fee + 0.25% Mortgage Registration + Bank Valuation & Processing Fee.
- Early Settlement Cap: Capped at 1% of outstanding balance or AED 10,000, whichever is lower (per CBUAE regulation).

4. CLIENT AUTHORISATION
By signing below, the Applicant and Co-Borrower authorise Betterway Mortgage Broker L.L.C to assess eligibility, obtain indicative quotes from UAE partner banks, and coordinate mortgage submission.

Main Applicant Signature: _______________________   Date: [Mandate_Date]
Co-Borrower Signature:    _______________________   Date: [Mandate_Date]
Betterway Advisor:        [Advisor_Name] ([Advisor_Email])`,
  },
  {
    id: 'ds-02-3bank-proposal',
    code: 'BW-ENQ-3BANK',
    title: '3-Bank UAE Mortgage Comparison & CBUAE Advisory Proposal Letter',
    category: 'Lead & Enquiry Stage',
    categoryId: 'lead_enquiry',
    stageTag: 'Stage 01 · Enquiry',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Proposal_Date]
PROPOSAL REF: [Case_Ref_ID]

PREPARED FOR: [Applicant_Full_Name] & [Co_Borrower_Full_Name]
PROPERTY: [Property_Community] — Value AED [Property_Value_AED]
FINANCING REQUESTED: AED [Requested_Loan_AED] | TENURE: [Tenure_Years] Years

EXECUTIVE ADVISORY SUMMARY
Based on your verified income profile ([Borrower_Profile_Type]) and current 3M CBUAE EIBOR benchmark, Betterway Mortgage Broker L.L.C has shortlisted the top three (3) UAE banking options suited to your transaction:

OPTION 1 — [Bank_Option_1]
- Indicative Fixed Rate: [Bank_1_Rate_Pct]% p.a. fixed for [Bank_1_Fixed_Years] years
- Follow-On Reversion Rate: 3M EIBOR + [Bank_1_Margin_Pct]%
- Estimated Monthly EMI: AED [Bank_1_EMI_AED]
- Bank Processing / Valuation Fee: [Bank_1_Fees]

OPTION 2 — [Bank_Option_2]
- Indicative Fixed Rate: [Bank_2_Rate_Pct]% p.a. fixed for [Bank_2_Fixed_Years] years
- Follow-On Reversion Rate: 3M EIBOR + [Bank_2_Margin_Pct]%
- Estimated Monthly EMI: AED [Bank_2_EMI_AED]
- Bank Processing / Valuation Fee: [Bank_2_Fees]

OPTION 3 — [Bank_Option_3]
- Indicative Fixed Rate: [Bank_3_Rate_Pct]% p.a. fixed for [Bank_3_Fixed_Years] years
- Follow-On Reversion Rate: 3M EIBOR + [Bank_3_Margin_Pct]%
- Estimated Monthly EMI: AED [Bank_3_EMI_AED]
- Bank Processing / Valuation Fee: [Bank_3_Fees]

ESTIMATED UPFRONT CASH-TO-CLOSE
- Down Payment: AED [Down_Payment_AED]
- 4% DLD + Admin + Trustee: AED [DLD_Total_AED]
- 0.25% Mortgage Registration + AED 290: AED [Mortgage_Reg_AED]
- Betterway Mortgages Advisory Fee: AED 0

Rates are indicative and subject to formal bank credit underwriting, AECB bureau check, and property valuation.

Prepared by: [Advisor_Name] · Senior Mortgage Advisor
Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-03-borrowing-power',
    code: 'BW-ENQ-PREQUAL',
    title: 'Indicative Borrowing Power & CBUAE Pre-Qualification Certificate',
    category: 'Lead & Enquiry Stage',
    categoryId: 'lead_enquiry',
    stageTag: 'Stage 01 · Enquiry',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Issue_Date]
CERTIFICATE REF: [Case_Ref_ID]

INDICATIVE BORROWING POWER ASSESSMENT (NON-BINDING)

This confirms that Betterway Mortgage Broker L.L.C has conducted an initial CBUAE financial eligibility and Debt Burden Ratio (DBR) assessment for:

- Main Applicant: [Applicant_Full_Name]
- Co-Borrower: [Co_Borrower_Full_Name]
- Profile & Residency: [Borrower_Profile_Type] · [Residency_Status]
- Assessed Monthly Qualifying Income: AED [Assessed_Monthly_Income_AED]
- Existing Monthly Liabilities + 5% Credit Card Limits: AED [Monthly_Liabilities_AED]
- Maximum Allowable Monthly Mortgage EMI (50% DBR Cap): AED [Max_EMI_AED]

INDICATIVE ELIGIBILITY RESULT
- Estimated Maximum Mortgage Eligibility: AED [Max_Loan_Eligibility_AED]
- Indicative Maximum Property Budget: AED [Max_Property_Budget_AED]
- Assessed Stress Rate Applied: [Stress_Rate_Pct]% p.a. over [Tenure_Years] years

NOTE: This pre-qualification summary is based on client-declared income figures and CBUAE 2026 underwriting guidelines. Formal Bank Pre-Approval (AIP) requires documentary verification, AECB credit bureau clearance, and lender approval.

Issued by: [Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-04-fee-breakdown',
    code: 'BW-ENQ-FEES',
    title: 'Dubai Mortgage Upfront Costs & DLD Fee Breakdown Sheet',
    category: 'Lead & Enquiry Stage',
    categoryId: 'lead_enquiry',
    stageTag: 'Stage 01 · Enquiry',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Sheet_Date]
CLIENT: [Applicant_Full_Name] | PROPERTY: [Property_Community]

TRANSACTION PARAMETERS
- Purchase Price: AED [Property_Value_AED]
- Mortgage Amount ([LTV_Pct]% LTV): AED [Requested_Loan_AED]
- Equity Down Payment: AED [Down_Payment_AED]

ITEMISED DUBAI CLOSING & MORTGAGE COSTS
1. Dubai Land Department (DLD) Transfer Fee (4%): AED [DLD_4_Pct_AED]
2. DLD Title Deed Issuance / Admin Fee: AED 580
3. DLD Registration Trustee Fee (incl. 5% VAT): AED [Trustee_Fee_AED]
4. DLD Mortgage Registration Fee (0.25% of Loan + AED 290): AED [Mortgage_Reg_AED]
5. Bank Property Valuation Fee (incl. 5% VAT): AED [Valuation_Fee_AED]
6. Bank Arrangement / Processing Fee: AED [Bank_Processing_Fee_AED]
7. Developer NOC Fee (if applicable): AED [Developer_NOC_Fee_AED]
8. Betterway Mortgages Advisory Fee: AED 0 (Complimentary)

TOTAL ESTIMATED UPFRONT CASH REQUIRED (DOWN PAYMENT + FEES): AED [Total_Cash_Required_AED]

Prepared by: [Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-05-doc-checklist',
    code: 'BW-ENQ-CHECKLIST',
    title: 'Master Document Checklist (Salaried / Self-Employed / Non-Resident + Co-Borrower)',
    category: 'Lead & Enquiry Stage',
    categoryId: 'lead_enquiry',
    stageTag: 'Stage 01 · Enquiry',
    audience: 'Client',
    status: 'Active',
    body_template: `CASE REFERENCE: [Case_Ref_ID]
MAIN APPLICANT: [Applicant_Full_Name] ([Official_Email_ID])
CO-BORROWER: [Co_Borrower_Full_Name] ([Co_Borrower_Work_Email])

PLEASE UPLOAD CLEAR COLOUR PDF SCANS VIA YOUR BETTERWAY CLIENT PORTAL (/portal)

SECTION A — MANDATORY FOR BOTH MAIN APPLICANT & CO-BORROWER
[ ] Valid Passport copy (front, photo page, signature page)
[ ] Valid UAE Residence Visa & Emirates ID (front and back) — Residents
[ ] Official Work Email Address verification (mandatory for bank underwriting)
[ ] Last 6 months personal bank statements (official PDF / stamped)
[ ] Latest AECB Credit Report (or signed AECB consent form)
[ ] Existing Loan / Credit Card statements (all UAE & overseas liabilities)
[ ] Proof of Down Payment / Equity source (savings statement / sale proceeds)

SECTION B — SALARIED APPLICANTS
[ ] Original Salary Certificate addressed to [Bank_Name] (issued within 30 days)
[ ] Last 6 months official payslips
[ ] Labour Contract / MOL Contract or Employment Confirmation Letter

SECTION C — SELF-EMPLOYED APPLICANTS (12M CTO / AUDITED)
[ ] Valid Trade Licence(s) & Chamber of Commerce Certificate (minimum 2 years vintage)
[ ] Memorandum of Association (MOA) & Share Certificate showing [Company_Share_Pct]% shareholding
[ ] Last 12 months Company Bank Statements (showing 12M Credit Turnover)
[ ] Last 2 years Audited Financial Statements (if Full-Doc > AED 5M or bank required)
[ ] VAT Returns (last 4 quarters) & Company Profile / Website

SECTION D — PROPERTY DOCUMENTS (ONCE PROPERTY IDENTIFIED)
[ ] Signed Form F / Memorandum of Understanding (MOU) or Developer SPA
[ ] Copy of Seller Title Deed / Oqood & Seller Passport / EID
[ ] Floor Plan & Developer Statement of Account (if off-plan handover)

Assigned Coordinator: [Coordinator_Name] · Betterway Mortgage Broker L.L.C`,
  },

  /* ===================== 02. CASE LOGIN & BANK SUBMISSION ===================== */
  {
    id: 'ds-06-case-login-portal',
    code: 'BW-LGN-PORTAL',
    title: 'Official Mortgage Application Confirmation & Client Portal Access Letter',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Login_Date]
OFFICIAL CASE REFERENCE ID: [Case_Ref_ID]

DEAR [Applicant_Full_Name] & [Co_Borrower_Full_Name],

Welcome to Betterway Mortgage Broker L.L.C! Your official Mortgage Application has been created in Betterway OS, and your dedicated Advisor and Coordinator have commenced your bank application file.

1. PRIVATE CLIENT APPLICATION PORTAL CREDENTIALS
To track your live 12-stage bank milestones and securely upload documents for both Main Applicant and Co-Borrower, please activate your isolated Client Portal:
- Portal URL: https://os.betterwaymortgages.ae/portal
- Case Reference ID: [Case_Ref_ID]
- One-Time Temporary Password: [Temp_Password]
(You will be prompted to create your personal password on first sign-in. Your portal is cryptographically isolated to your application only.)

2. APPLICATION SUMMARY
- Main Applicant: [Applicant_Full_Name] · Work Email: [Official_Email_ID]
- Co-Borrower: [Co_Borrower_Full_Name] · Work Email: [Co_Borrower_Work_Email]
- Target Bank(s): [Bank_Name]
- Property & Loan Requested: [Property_Community] · AED [Requested_Loan_AED]

3. YOUR DEDICATED BETTERWAY DESK
- Mortgage Advisor: [Advisor_Name] ([Advisor_Email])
- Case Coordinator: [Coordinator_Name] ([Coordinator_Email])

Warm regards,
Betterway Mortgage Broker L.L.C — Dubai`,
  },
  ...KYC_WRAPPED,
  {
    id: 'ds-09-aecb-consent',
    code: 'BW-LGN-AECB',
    title: 'Main Applicant & Co-Borrower AECB Credit Bureau & Bank Submission Consent',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Consent_Date]
CASE REFERENCE: [Case_Ref_ID]
TARGET LENDER(S): [Bank_Name]

AUTHORISATION FOR AL ETIHAD CREDIT BUREAU (AECB) & MORTGAGE SUBMISSION

We, the undersigned Main Applicant and Co-Borrower, hereby irrevocably authorise Betterway Mortgage Broker L.L.C and its designated UAE partner bank(s) listed above to:
1. Submit our mortgage application, KYC records, employment/business verification, and financial statements for credit underwriting.
2. Access, retrieve, and review our Al Etihad Credit Bureau (AECB) credit report and score, UAE Central Bank records, and employer HR verification via official work emails.
3. Communicate directly with our employers, real estate broker, property developer, valuation surveyor, and DLD Trustee regarding our financing application.

MAIN APPLICANT
Full Name: [Applicant_Full_Name]
Emirates ID / Passport: [Applicant_ID_No]
Official Work Email: [Official_Email_ID]
Signature: _____________________________   Date: [Consent_Date]

CO-BORROWER
Full Name: [Co_Borrower_Full_Name]
Emirates ID / Passport: [Co_Borrower_ID_No]
Official Work Email: [Co_Borrower_Work_Email]
Signature: _____________________________   Date: [Consent_Date]`,
  },
  {
    id: 'ds-10-credit-cover',
    code: 'BW-LGN-CREDIT-NOTE',
    title: 'Executive Credit Summary & Bank Submission Cover Note',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Submission_Date]
TO: Mortgage Credit Underwriting Desk — [Bank_Name]
FROM: Betterway Mortgage Broker L.L.C (DSA Partner · DET #1193921)
CASE REF: [Case_Ref_ID]

SUBJECT: MORTGAGE APPLICATION SUBMISSION & EXECUTIVE CREDIT SUMMARY — [Applicant_Full_Name]

Dear Underwriting Team,

Please find enclosed the complete, verified mortgage application pack for the above client.

1. BORROWER & CO-BORROWER PROFILE
- Main Applicant: [Applicant_Full_Name] | Nationality: [Nationality] | Age: [Applicant_Age]
- Employment / Business: [Employer_Or_Company] ([Borrower_Profile_Type])
- Official Work Email: [Official_Email_ID]
- Co-Borrower: [Co_Borrower_Full_Name] | Relationship: [Co_Borrower_Relationship] | Work Email: [Co_Borrower_Work_Email]

2. FINANCIAL & CBUAE DBR SUMMARY
- Combined Qualifying Monthly Income: AED [Combined_Monthly_Income_AED]
- Self-Employed 12M CTO / Shareholding (if applicable): AED [Annual_CTO_AED] · [Company_Share_Pct]% Share
- Existing Monthly Obligations (incl. 5% CC limits): AED [Monthly_Liabilities_AED]
- Proposed Monthly EMI (at Stress Rate): AED [Proposed_Stress_EMI_AED]
- Post-Mortgage DBR: [Post_DBR_Pct]% (Strictly within 50% CBUAE Cap)

3. PROPERTY & DEAL STRENGTHS
- Property: [Property_Community] | Value: AED [Property_Value_AED] | Loan: AED [Requested_Loan_AED] ([LTV_Pct]% LTV)
- Key Credit Mitigants: [Credit_Strengths_And_Mitigants]

Kindly confirm receipt and advise if any additional clarifications are needed.

Respectfully,
[Advisor_Name] · Senior Mortgage Advisor
[Coordinator_Name] · Mortgage Coordinator
Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-11-salary-cert-req',
    code: 'BW-LTR-02',
    title: 'Employer Salary Certificate Request Letter (UAE Bank Standard)',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Request_Date]
TO: Human Resources Department — [Employer_Company_Name]
EMPLOYEE: [Applicant_Full_Name] (Employee ID: [Employee_ID])
OFFICIAL WORK EMAIL: [Official_Email_ID]

SUBJECT: REQUEST FOR OFFICIAL SALARY CERTIFICATE FOR UAE MORTGAGE APPLICATION

Dear HR Department,

To facilitate our employee's UAE residential mortgage application, kindly issue an official Salary Certificate on company letterhead addressed to:

  The Manager, Mortgage Finance Department
  [Bank_Name], Dubai, UAE

Please include the following CBUAE-required fields:
1. Full Name (as per Passport / Emirates ID) & Designation
2. Date of Joining & Confirmation that the employee is permanent (not under probation)
3. Exact Monthly Salary Breakdown: Basic Salary, Housing Allowance, Transport Allowance, Other Fixed Allowances, and Total Monthly Gross Salary
4. Confirmation of whether salary is transferred via WPS / Bank Transfer
5. Company Stamp, Authorized HR Signatory Name, Landline Telephone, and Official HR Verification Email

Thank you for your prompt assistance.

Sincerely,
[Applicant_Full_Name]
Coordinated by Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-12-source-of-funds',
    code: 'BW-LGN-SOF',
    title: 'Source of Down Payment / Wealth Declaration & Family Gift Letter',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Declaration_Date]
TO: Credit & AML Compliance Department — [Bank_Name]
CASE REF: [Case_Ref_ID]

DECLARATION OF SOURCE OF DOWN PAYMENT & EQUITY FUNDS

I, [Applicant_Full_Name] (Passport / EID: [Applicant_ID_No]), hereby declare that the total equity contribution of AED [Down_Payment_AED] towards the purchase of [Property_Community] originates from the following legitimate, verifiable source(s):

- Primary Source of Funds: [Source_Of_Funds_Type] (e.g., Accumulated Salary Savings / Company Dividends / Sale of Property / Family Gift)
- Originating Bank & Account Holder: [Originating_Bank_Name]
- Supporting Documentary Evidence Attached: [Supporting_Evidence_List]

[IF APPLICABLE — NON-REPAYABLE FAMILY GIFT CONFIRMATION]
I, [Donor_Full_Name] (Relationship: [Donor_Relationship]), confirm that the sum of AED [Gift_Amount_AED] transferred to [Applicant_Full_Name] is an unconditional, irrevocable gift with zero repayment obligation and no financial lien over the subject property.

I confirm this declaration is true, accurate, and compliant with UAE Anti-Money Laundering (AML) laws.

Applicant Signature: ________________________   Date: [Declaration_Date]
Donor Signature (if gift): __________________   Date: [Declaration_Date]`,
  },
  {
    id: 'ds-13-liability-undertaking',
    code: 'BW-LGN-CC-REDUCE',
    title: 'Credit Card Limit Reduction / Liability Closure Undertaking Letter',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Undertaking_Date]
TO: Mortgage Credit Department — [Bank_Name]
CASE REF: [Case_Ref_ID]

SUBJECT: UNDERTAKING FOR CREDIT CARD LIMIT REDUCTION / LIABILITY SETTLEMENT

Dear Sir / Madam,

In connection with my mortgage application for AED [Requested_Loan_AED] on [Property_Community], I, [Applicant_Full_Name] (Emirates ID: [Applicant_ID_No]), hereby undertake to complete the following liability adjustment prior to Final Offer Letter (FOL) / Disbursal in order to satisfy CBUAE 50% DBR requirements:

- Issuing Bank: [Liability_Bank_Name]
- Facility Type & Last 4 Digits: [Facility_Type_And_Number]
- Action Committed: [Action_Close_Or_Reduce] (From AED [Current_Limit_AED] to AED [Target_Limit_AED])
- Expected Clearance Letter Date: [Target_Clearance_Date]

I agree to submit the official Bank Clearance / Limit Reduction Confirmation Letter to [Bank_Name] through Betterway Mortgage Broker L.L.C prior to loan disbursement.

Yours faithfully,
[Applicant_Full_Name]
Signature: ________________________`,
  },
  {
    id: 'ds-14-rate-exception',
    code: 'BW-LTR-01',
    title: 'Bank Credit Pricing Exception & Processing Fee Waiver Request',
    category: 'Application & Bank Submission',
    categoryId: 'case_login',
    stageTag: 'Stage 02 · Mortgage Application',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Request_Date]
TO: Head of Mortgage Sales & Pricing Desk — [Bank_Name]
FROM: Betterway Mortgage Broker L.L.C (DSA Partner)
CASE REF: [Case_Ref_ID]

SUBJECT: PREFERRED RATE EXCEPTION & PROCESSING FEE REDUCTION REQUEST — [Applicant_Full_Name]

Dear Mortgage Pricing Desk,

We represent our prime client [Applicant_Full_Name] applying for a UAE residential mortgage facility of AED [Requested_Loan_AED] ([LTV_Pct]% LTV) on [Property_Community].

Given the client's strong AECB score ([AECB_Score]), clean banking conduct, monthly income of AED [Combined_Monthly_Income_AED], and competitive offers in hand, we kindly request a pricing exception as follows:
- Requested Fixed Rate: [Requested_Rate_Pct]% p.a. fixed for [Fixed_Years] years
- Requested Processing Fee: [Requested_Processing_Fee] (Waiver / Discount)
- Relationship Commitment: [Salary_Transfer_Or_Premier_Tier]

Your swift approval will allow immediate FOL acceptance and priority closing this month.

Warm regards,
[Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },

  /* ===================== 03. PRE-APPROVAL (AIP), VALUATION & FOL ===================== */
  {
    id: 'ds-15-aip-congrats',
    code: 'BW-PREAPP-PACK',
    title: 'Pre-Approval (AIP) Milestone Congratulations & Next-Steps Guide',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Stage 03 · Pre-Approval',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [AIP_Date]
CASE REF: [Case_Ref_ID]

CONGRATULATIONS ON YOUR UAE MORTGAGE PRE-APPROVAL (AIP)!

Dear [Applicant_Full_Name] & [Co_Borrower_Full_Name],

We are delighted to confirm that [Bank_Name] has formally issued your Agreement in Principle (Pre-Approval)!

APPROVED PRE-APPROVAL TERMS
- Approved Loan Amount: AED [Approved_Loan_AED]
- Approved LTV: [LTV_Pct]%
- Indicative Fixed Rate: [Approved_Rate_Pct]% p.a. ([Fixed_Period])
- Pre-Approval Validity Expiry Date: [AIP_Expiry_Date] (typically 60 days)
- Specific Bank Conditions (if any): [Bank_Conditions]

IMMEDIATE NEXT STEPS TO CLOSING
1. Property Finalisation: Sign Form F / MOU (resale) or SPA (developer) and upload to your Client Portal.
2. Property Valuation: Once Form F & Title Deed are received, we will trigger the bank's RERA-accredited valuation survey (3–5 working days).
3. Final Offer Letter (FOL): Issued upon clean valuation; includes exact rate, life/property insurance, and repayment schedule.
4. Developer NOC & DLD Trustee Transfer: We coordinate Manager's Cheques, e-NOC, and transfer day end-to-end.

Your Coordinator [Coordinator_Name] is standing by to initiate valuation immediately upon receipt of property documents.

Warm regards,
[Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-16-valuation-access',
    code: 'BW-VAL-ACCESS',
    title: 'Property Valuation Instruction & Inspection Access Coordination Letter',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Stage 04 · Valuation',
    audience: 'Partner',
    status: 'Active',
    body_template: `DATE: [Valuation_Date]
CASE REF: [Case_Ref_ID]
TO: Bank Valuation Desk / RERA Accredited Valuer & Seller Representative

SUBJECT: PROPERTY VALUATION INSPECTION ACCESS & DOCUMENT PACK — [Property_Community]

Dear Team,

Please find below the verified access and property details to complete the mortgage valuation for [Bank_Name] on behalf of our client [Applicant_Full_Name]:

- Property Unit & Building / Villa No: [Unit_No], [Property_Community]
- Title Deed / Oqood Number: [Title_Deed_No]
- Contracted Purchase Price: AED [Property_Value_AED]
- Valuation Fee Payment Reference: [Valuation_Payment_Ref]
- Site Access Contact Name & Mobile: [Access_Contact_Name] · [Access_Contact_Mobile]
- Preferred Inspection Window: [Preferred_Inspection_Slot]

Kindly confirm the confirmed inspection timestamp and notify Betterway Coordination Desk ([Coordinator_Email]) immediately upon report submission to [Bank_Name].

Best regards,
[Coordinator_Name] · Operations & Coordination Desk
Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-17-fol-checklist',
    code: 'BW-FOL-TRUSTEE',
    title: 'Final Offer Letter (FOL) Review, Signing & Disbursal Readiness Pack',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Stage 05 · FOL',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [FOL_Date]
CASE REF: [Case_Ref_ID]
CLIENT: [Applicant_Full_Name] & [Co_Borrower_Full_Name]
LENDER: [Bank_Name]

FINAL OFFER LETTER (FOL) VERIFICATION & SIGNING CHECKLIST

Before signing your Final Offer Letter with [Bank_Name], Betterway Mortgage Broker L.L.C has verified the following key contract terms:

1. FACILITY & PRICING VERIFICATION
- Final Approved Loan Amount: AED [Approved_Loan_AED]
- Confirmed Interest / Profit Rate: [Confirmed_Rate_Pct]% p.a. ([Fixed_Period])
- Reversion Rate Post-Fixed: [Reversion_Rate_Terms]
- Approved Tenure: [Tenure_Years] Years | Confirmed Monthly EMI: AED [Confirmed_EMI_AED]
- Life Insurance / Takaful Premium: [Life_Insurance_Terms]
- Property / Fire Insurance Premium: [Property_Insurance_Terms]

2. PRE-DISBURSAL ITEMS TO COMPLETE AT FOL SIGNING
[ ] Sign Final Offer Letter (Main Applicant & Co-Borrower)
[ ] Open / Activate Mortgage Repayment Account at [Bank_Name] (if applicable)
[ ] Sign Salary Transfer / Direct Debit Mandate (DDS)
[ ] Sign Life & Property Insurance Medical / Assignment Forms
[ ] Deposit Equity Down Payment & Bank Fees into Designated Account

Once FOL is signed, our Coordinator will immediately trigger the Developer NOC & DLD Trustee transfer appointment.

Prepared by: [Coordinator_Name] & [Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-18-insurance-assign',
    code: 'BW-FOL-INSURANCE',
    title: 'External Life & Property Insurance Assignment Request Letter',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Stage 05 · FOL',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Assignment_Date]
TO: Mortgage Operations & Insurance Desk — [Bank_Name]
CASE REF: [Case_Ref_ID]

SUBJECT: REQUEST FOR EXTERNAL LIFE / PROPERTY INSURANCE POLICY ASSIGNMENT

Dear Mortgage Operations Team,

In accordance with Central Bank of the UAE (CBUAE) regulations permitting borrowers to assign a qualifying independent insurance policy, our client [Applicant_Full_Name] requests approval to assign the following UAE-licensed policy in favour of [Bank_Name] as First Loss Payee:

- Insurer Name (CBUAE Regulated): [Insurer_Name]
- Policy Type: [Life_Or_Property_Insurance]
- Policy Number: [Policy_Number]
- Sum Insured: AED [Sum_Insured_AED] (matching / exceeding mortgage facility)
- Policy Term: [Policy_Term_Years] Years

Enclosed are the Policy Schedule, Endorsement naming [Bank_Name] as First Loss Payee, and Premium Payment Receipt. Kindly confirm acceptance to proceed with FOL issuance.

Sincerely,
[Coordinator_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-19-buyout-liability',
    code: 'BW-BUYOUT-LIAB',
    title: 'Mortgage Buyout / Refinance Liability Letter Request & Settlement Breakdown',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Stage 05 · Buyout',
    audience: 'Bank',
    status: 'Active',
    body_template: `DATE: [Request_Date]
TO: Existing Mortgage Lender — [Current_Bank_Name]
BORROWER: [Applicant_Full_Name] (Mortgage Account: [Current_Loan_Account_No])
NEW LENDER: [New_Bank_Name] | CASE REF: [Case_Ref_ID]

SUBJECT: REQUEST FOR OFFICIAL MORTGAGE LIABILITY LETTER FOR REFINANCE / BUYOUT

Dear Sir / Madam,

I hereby request an official Mortgage Liability Letter addressed to [New_Bank_Name] detailing the exact full settlement balance required to close my mortgage facility on [Property_Community] (Title Deed: [Title_Deed_No]).

Please state clearly on the Liability Letter:
1. Principal Outstanding Balance: AED [Estimated_Principal_AED]
2. Accrued Interest / Profit up to settlement date
3. Early Settlement Fee (capped at 1% or AED 10,000 max per CBUAE regulation)
4. Bank IBAN / Manager's Cheque Payee Details for settlement & Title Deed release timeline

Borrower Signature: ________________________   Date: [Request_Date]
Coordinated by Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-20-fixed-expiry',
    code: 'BW-LTR-04',
    title: '90-Day Fixed-Rate Expiry & Buyout / Repricing Retention Advisory',
    category: 'Pre-Approval, Valuation & FOL',
    categoryId: 'aip_valuation_fol',
    stageTag: 'Post-Closing · Retention',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Notice_Date]
CLIENT: [Applicant_Full_Name] | CURRENT BANK: [Current_Bank_Name]

SUBJECT: YOUR FIXED MORTGAGE PERIOD EXPIRES ON [Fixed_Expiry_Date] — SAVE ON YOUR MONTHLY EMI

Dear [Applicant_Full_Name],

Our mortgage monitoring system shows that your current fixed rate of [Current_Fixed_Rate_Pct]% p.a. with [Current_Bank_Name] is scheduled to expire in approximately 90 days, after which your rate will automatically revert to EIBOR + [Reversion_Margin_Pct]%.

To protect you from a sudden EMI jump, Betterway Mortgage Broker L.L.C has prepared a complimentary Repricing & Buyout Review:
- Current Outstanding Balance: AED [Outstanding_Balance_AED]
- Projected Reversion EMI (if no action taken): AED [Projected_Reversion_EMI_AED]
- Indicative 2026 Market Refinance Rate: From [Market_Refi_Rate_Pct]% p.a.
- Potential Annual Savings: Up to AED [Estimated_Annual_Savings_AED] / year
- Betterway Client Brokerage Fee: AED 0

Reply to schedule a 10-minute buyout & retention call with your advisor.

Warm regards,
[Advisor_Name] · Betterway Mortgage Broker L.L.C`,
  },

  /* ===================== 04. DEVELOPER NOC, TRUSTEE & DLD CLOSING ===================== */
  {
    id: 'ds-21-dev-noc',
    code: 'BW-NOC-SOA',
    title: 'Developer Statement of Account (SOA) & Mortgage e-NOC Request Letter',
    category: 'Developer NOC & DLD Closing',
    categoryId: 'noc_trustee_closing',
    stageTag: 'Stage 06 · Developer NOC',
    audience: 'Developer',
    status: 'Active',
    body_template: `DATE: [NOC_Request_Date]
TO: Developer NOC & Collections Department — [Developer_Name]
CASE REF: [Case_Ref_ID]

SUBJECT: APPLICATION FOR STATEMENT OF ACCOUNT (SOA) & MORTGAGE NO-OBJECTION CERTIFICATE (e-NOC)

Dear Developer Collections & NOC Team,

On behalf of the Buyer ([Applicant_Full_Name]) and Seller ([Seller_Full_Name]), kindly issue the updated Statement of Account (SOA) and Mortgage No-Objection Certificate (e-NOC) for the DLD transfer of:

- Project / Community: [Property_Community]
- Unit / Villa Number: [Unit_No]
- Title Deed / Oqood No: [Title_Deed_No]
- Financing Bank: [Bank_Name] (Final Offer Letter Issued)
- Target Property Transfer (DLD) Date: [Target_Transfer_Date]

Attached are copies of the signed MOU / Form F, Buyer & Seller Passports/EIDs, Title Deed, Bank Final Offer Letter, and Service Charge clearance confirmation.

Kindly confirm NOC issuance charges and timeline via [Coordinator_Email].

Best regards,
[Coordinator_Name] · Betterway Operations Desk`,
  },
  {
    id: 'ds-22-managers-cheques',
    code: 'BW-DLD-CHEQUES',
    title: 'Manager’s Cheque Schedule & DLD Trustee Transfer Instruction Sheet',
    category: 'Developer NOC & DLD Closing',
    categoryId: 'noc_trustee_closing',
    stageTag: 'Stage 07 · Property Transfer (DLD)',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Transfer_Date]
CASE REF: [Case_Ref_ID]
DLD REGISTRATION TRUSTEE OFFICE: [Trustee_Office_Name]
APPOINTMENT DATE & TIME: [Transfer_Date] at [Transfer_Time] GST

MANAGER'S CHEQUE & PAYMENT SCHEDULE — [Property_Community] (UNIT [Unit_No])

1. BANK-ISSUED MANAGER'S CHEQUE(S) (MORTGAGE PROCEEDS)
- Payee 1 (Seller / Seller Mortgage Bank): [Bank_Cheque_Payee_1] — AED [Bank_Cheque_Amount_1_AED]
- Payee 2 (Seller Net Balance, if split): [Bank_Cheque_Payee_2] — AED [Bank_Cheque_Amount_2_AED]

2. BUYER-ISSUED MANAGER'S CHEQUES (BRING ORIGINALS TO TRUSTEE)
- Equity Balance to Seller ([Seller_Full_Name]): AED [Buyer_Equity_Cheque_AED]
- Dubai Land Department (4% DLD + 0.25% Mortgage Reg + Admin): AED [DLD_Cheque_AED]
- Trustee Fee (Card / Cash at Trustee Counter): AED [Trustee_Fee_AED]

3. ORIGINAL DOCUMENTS REQUIRED AT TRUSTEE APPOINTMENT
[ ] Original Passports & Emirates IDs (Main Applicant, Co-Borrower & Seller)
[ ] Original Title Deed / Developer e-NOC
[ ] Original Signed Bank FOL & Bank Representative Attendance Confirmed
[ ] Original Manager's Cheques (verified spelling against Title Deed / DLD)

Transfer Coordinator Attending: [Coordinator_Name] ([Coordinator_Mobile])
Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-23-poa-checklist',
    code: 'BW-DLD-POA',
    title: 'Power of Attorney (POA) Verification & Closing Readiness Memo',
    category: 'Developer NOC & DLD Closing',
    categoryId: 'noc_trustee_closing',
    stageTag: 'Stage 07 · Property Transfer (DLD)',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Memo_Date]
CASE REF: [Case_Ref_ID]
PRINCIPAL (BORROWER / SELLER): [Principal_Full_Name]
ATTORNEY-IN-FACT: [Attorney_Full_Name] (EID / Passport: [Attorney_ID_No])

DUBAI COURTS / MOFA POWER OF ATTORNEY (POA) VERIFICATION CHECKLIST

To ensure zero delays at [Bank_Name] and the DLD Registration Trustee office, please confirm the following mandatory POA checks:
[ ] Issued by Dubai Notary Public (or notarised overseas, attested by UAE Embassy & MOFA UAE, and legally translated into Arabic)
[ ] POA Validity: Within 2 years of issuance for property sale / purchase & mortgage execution (per DLD rules)
[ ] Explicit Authority Clauses Included: Purchase of [Property_Community] Unit [Unit_No], Sign Mortgage Contracts & FOL with [Bank_Name], Register Mortgage at DLD, Collect Title Deed & Keys
[ ] Pre-Approved by [Bank_Name] Legal Department (Mandatory prior to FOL/Transfer)
[ ] Attorney Original Emirates ID & Passport ready for Trustee counter

Verified by: [Coordinator_Name] · Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-24-handover-pack',
    code: 'BW-CLOSE-HANDOVER',
    title: 'Mortgage Disbursal Confirmation & Homeowner Handover Welcome Pack',
    category: 'Developer NOC & DLD Closing',
    categoryId: 'noc_trustee_closing',
    stageTag: 'Stage 08 · Disbursed',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Closing_Date]
CASE REF: [Case_Ref_ID]

CONGRATULATIONS ON YOUR NEW DUBAI HOME, [Applicant_Full_Name]!

Betterway Mortgage Broker L.L.C is thrilled to confirm that your mortgage with [Bank_Name] has been successfully disbursed and your new Title Deed has been registered at the Dubai Land Department (DLD)!

KEY CLOSING SUMMARY
- Property: [Unit_No], [Property_Community]
- New DLD Title Deed No: [New_Title_Deed_No]
- Final Disbursed Loan Amount: AED [Approved_Loan_AED]
- First Monthly EMI Date: [First_EMI_Date] | Monthly EMI: AED [Confirmed_EMI_AED]
- Fixed Rate Expiry Watch Date: [Fixed_Expiry_Date] (Betterway will proactively remind you 90 days prior!)

POST-CLOSING CHECKLIST
1. Activate DEWA (Dubai Electricity & Water Authority) & District Cooling (Empower / Emicool) using your new e-Title Deed.
2. Register your new ownership with the Building Community Management / Owners Association.
3. Keep your digital Title Deed, Bank FOL, and Insurance Certificates safe (copies archived in your Betterway Client Portal).

Thank you for trusting Betterway Mortgage Broker L.L.C. We remain your lifetime UAE mortgage partner!

Warm regards,
Co-Owners · Managing Partner & Founder
& Your Advisor [Advisor_Name] — Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-25-referral-thanks',
    code: 'BW-CLOSE-REFERRAL',
    title: 'Client Testimonial & Private Referral Appreciation Letter',
    category: 'Developer NOC & DLD Closing',
    categoryId: 'noc_trustee_closing',
    stageTag: 'Stage 08 · Post-Closing',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Letter_Date]
TO: [Applicant_Full_Name]

SUBJECT: THANK YOU FOR CHOOSING BETTERWAY MORTGAGES LLC

Dear [Applicant_Full_Name],

It was a genuine pleasure guiding you from enquiry to keys-in-hand on [Property_Community]. As a boutique Dubai mortgage advisory charging AED 0 client broker fees, our growth is built entirely on client trust and referrals.

If you were delighted with the service provided by [Advisor_Name] and [Coordinator_Name], we would be honoured if you could share a brief Google review or introduce friends, family, or colleagues looking to buy, refinance, or release equity in the UAE.

Every referral receives VIP priority underwriting, 24-bank rate benchmarking, and complimentary end-to-end coordination.

With gratitude,
Betterway Mortgage Broker L.L.C · Dubai`,
  },

  /* ===================== 05. COMPANY OPERATIONS, BANK DSA & FINANCE ===================== */
  {
    id: 'ds-26-rera-partner-dsa',
    code: 'BW-REFERRAL-DSA',
    title: 'Real Estate Partner Referral & Co-Brokerage Commission Agreement',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Company Ops · Partner',
    audience: 'Partner',
    status: 'Active',
    body_template: `DATE: [Agreement_Date]
AGREEMENT REF: [Agreement_Ref_No]

BETWEEN:
1. BETTERWAY MORTGAGES LLC, licensed under Dubai DET Licence #1193921 (DUL CC5804), Dubai, UAE ("Betterway"); AND
2. [Partner_Company_Name], RERA ORN / Licence No: [Partner_ORN_No], represented by [Partner_Signatory_Name] ("Referring Partner").

1. PURPOSE
The Referring Partner may introduce prospective UAE residential or commercial mortgage borrowers to Betterway Mortgage Broker L.L.C.

2. REFERRAL FEE & PAYOUT TERMS
- Referral Share: [Partner_Split_Pct]% of the net Bank DSA commission actually received by Betterway Mortgage Broker L.L.C from the lending bank upon full loan disbursal.
- Payment Timeline: Within seven (7) UAE working days of Betterway receiving cleared DSA funds from the lending bank and a valid UAE VAT Tax Invoice (if VAT-registered) from the Referring Partner.
- Zero Client Charge: Neither party shall charge any undisclosed brokerage fee to the mortgage borrower.

3. CONFIDENTIALITY & UAE PDPL COMPLIANCE
Both parties agree to protect all client personal and financial data strictly under UAE Federal Decree-Law No. 45 of 2021 (PDPL).

4. GOVERNING LAW
Governed by the laws of the Emirate of Dubai and the United Arab Emirates.

For Betterway Mortgage Broker L.L.C:                 For [Partner_Company_Name]:
Name: [Betterway_Signatory_Name]             Name: [Partner_Signatory_Name]
Signature & Stamp: ___________________       Signature & Stamp: ___________________`,
  },
  {
    id: 'ds-27-vat-tax-invoice',
    code: 'BW-FIN-TAXINV',
    title: 'UAE 5% VAT Tax Invoice (Bank DSA Commission / Corporate Fee)',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Finance · Accounts',
    audience: 'Bank',
    status: 'Active',
    body_template: `TAX INVOICE (UAE FEDERAL TAX AUTHORITY COMPLIANT)

INVOICE NUMBER: [Invoice_No]
INVOICE DATE: [Invoice_Date]
DUE DATE: [Due_Date]
SUPPLIER TRN: [Betterway_TRN]

BILL TO:
[Recipient_Company_Name]
TRN (if applicable): [Recipient_TRN]
Address: [Recipient_Address]

DESCRIPTION OF SERVICES
- Mortgage DSA Advisory & Origination Commission — Case Ref: [Case_Ref_ID]
- Borrower Name: [Applicant_Full_Name] | Disbursed Loan: AED [Approved_Loan_AED]
- Commission Rate Applied: [DSA_Rate_Pct]%

FINANCIAL SUMMARY
- Net Taxable Amount: AED [Net_Amount_AED]
- UAE Value Added Tax (VAT @ 5%): AED [VAT_5_Pct_AED]
- TOTAL AMOUNT PAYABLE (AED): AED [Grand_Total_AED]
- Amount in Words: [Amount_In_Words]

BANK REMITTANCE DETAILS
- Beneficiary Name: BETTERWAY MORTGAGES LLC
- Bank Name: [Company_Bank_Name]
- IBAN: [Company_IBAN]
- SWIFT Code: [Company_SWIFT]

Authorised Signatory — Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-28-advisor-payout',
    code: 'BW-FIN-PAYOUT',
    title: 'Advisor Commission Split & Monthly Payout Statement',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Finance · Payouts',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `STATEMENT PERIOD: [Statement_Month_Year]
ADVISOR NAME: [Advisor_Name] | DESIGNATION: [Advisor_Designation]

COMMISSION SETTLEMENT SUMMARY
- Case Reference & Client: [Case_Ref_ID] — [Applicant_Full_Name]
- Disbursing Bank: [Bank_Name] | Disbursed Amount: AED [Approved_Loan_AED]
- Gross Bank DSA Commission Received (ex-VAT): AED [Gross_DSA_AED]
- External Partner Referral Share (if applicable): AED [Partner_Deduction_AED]
- Net Company Commission Pool: AED [Net_Pool_AED]
- Advisor Split Percentage: [Advisor_Split_Pct]%
- Gross Advisor Share: AED [Gross_Advisor_Share_AED]
- Less Approved Advances / Case Expenses: AED [Advances_Or_Expenses_AED]

NET COMMISSION PAYABLE TO ADVISOR: AED [Net_Payable_AED]
Payment Mode: [Payment_Mode] (Bank Transfer / WPS)

Prepared by Accounts: [Accounts_Officer_Name]
Approved by Owner:    [Owner_Signatory_Name]
Advisor Acknowledgement: _______________________`,
  },
  {
    id: 'ds-29-mutual-nda',
    code: 'BW-OPS-NDA',
    title: 'Mutual Non-Disclosure Agreement (Partners, Vendors & Developers)',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Company Ops · Legal',
    audience: 'Partner',
    status: 'Active',
    body_template: `MUTUAL NON-DISCLOSURE & CONFIDENTIALITY AGREEMENT

EFFECTIVE DATE: [Effective_Date]
BETWEEN: Betterway Mortgage Broker L.L.C (DET #1193921, Dubai, UAE) AND [Counterparty_Name] (Licence No: [Counterparty_Licence]).

1. CONFIDENTIAL INFORMATION
Includes all client borrower records, bank DSA commercial terms, pricing matrices, technology workflows, marketing pipelines, and proprietary operational data disclosed in connection with [Business_Purpose].

2. OBLIGATIONS
Each party shall hold Confidential Information in strict confidence, use it solely for the stated Business Purpose, comply fully with UAE Federal Decree-Law No. 45 of 2021 (PDPL), and restrict access strictly to authorised personnel bound by confidentiality.

3. TERM & JURISDICTION
This Agreement remains binding for three (3) years from the Effective Date and is governed by the laws of Dubai, United Arab Emirates.

Signed for Betterway Mortgage Broker L.L.C:           Signed for [Counterparty_Name]:
Name: [Betterway_Signatory_Name]              Name: [Counterparty_Signatory]
Title: [Betterway_Signatory_Title]            Title: [Counterparty_Title]
Signature: ________________________           Signature: ________________________`,
  },
  {
    id: 'ds-30-board-resolution',
    code: 'BW-OPS-RESOLUTION',
    title: 'Official Company Board Resolution / Authorised Signatory Letter',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Company Ops · Governance',
    audience: 'Bank',
    status: 'Active',
    body_template: `BOARD / PARTNERS RESOLUTION — BETTERWAY MORTGAGES LLC
DATE: [Resolution_Date]
DET TRADE LICENCE NO: 1193921 | DUL: CC5804

IT IS HEREBY RESOLVED BY THE PARTNERS / MANAGEMENT OF BETTERWAY MORTGAGES LLC THAT:

1. [Authorised_Person_Name] (Emirates ID: [Authorised_Person_EID], Designation: [Authorised_Person_Title]) is hereby authorised to act on behalf of Betterway Mortgage Broker L.L.C for the following corporate purpose:
   [Resolution_Purpose_Details]

2. The authorised representative may sign, submit, and receive official correspondence, bank DSA onboarding applications, and regulatory filings with [Target_Authority_Or_Bank].

3. This Resolution shall remain valid until formally revoked in writing by the Partners of Betterway Mortgage Broker L.L.C.

Co-Owner / Managing Partner: [Co_Owner_1_Name]      Signature: ______________________
Co-Owner / Founder:          [Co_Owner_2_Name]      Signature: ______________________
Company Stamp:`,
  },
  {
    id: 'ds-31-receipt-voucher',
    code: 'BW-FIN-RECEIPT',
    title: 'Official Corporate Payment Receipt Voucher',
    category: 'Company Ops, DSA & Finance',
    categoryId: 'company_ops_dsa',
    stageTag: 'Finance · Receipts',
    audience: 'Partner',
    status: 'Active',
    body_template: `OFFICIAL RECEIPT VOUCHER
RECEIPT NO: [Receipt_No] | DATE: [Receipt_Date]

RECEIVED FROM: [Payer_Name]
THE SUM OF: AED [Amount_AED] ([Amount_In_Words])
PAYMENT METHOD: [Payment_Method] (Bank Transfer / Cheque No: [Cheque_Or_Ref_No])
BEING PAYMENT TOWARDS: [Payment_Description] (Ref: [Invoice_Or_Case_Ref])

Received & Verified By: [Accounts_Officer_Name]
Signature & Company Stamp: ___________________________`,
  },

  /* ===================== 06. HR & TEAM OPERATIONS (DUBAI / MOHRE) ===================== */
  {
    id: 'ds-32-offer-letter',
    code: 'BW-HR-OFFER',
    title: 'Dubai Employment Offer Letter (Base + Commission — MOHRE Aligned)',
    category: 'HR & Staff Operations',
    categoryId: 'hr_team',
    stageTag: 'HR · Onboarding',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `DATE: [Offer_Date]
TO: [Candidate_Full_Name]
EMAIL: [Candidate_Email] | MOBILE: [Candidate_Mobile]

SUBJECT: FORMAL OFFER OF EMPLOYMENT — [Job_Title]

Dear [Candidate_Full_Name],

Betterway Mortgage Broker L.L.C (Dubai, UAE) is pleased to offer you the position of [Job_Title] in the [Department_Name] department, reporting to [Reporting_Manager].

1. COMMENCEMENT & PROBATION
- Expected Start Date: [Start_Date]
- Contract Type: Limited Term (2 Years, per UAE Federal Decree-Law No. 33 of 2021)
- Probation Period: Six (6) months from commencement date

2. COMPENSATION & BENEFITS
- Total Monthly Fixed Salary: AED [Monthly_Salary_AED] (Basic: AED [Basic_Salary_AED] + Allowances: AED [Allowances_AED])
- Mortgage Commission Structure: [Commission_Structure_Terms]
- Annual Leave: 30 calendar days upon completion of 1 year of service
- Medical Insurance & UAE Residence Visa: Provided by Betterway Mortgage Broker L.L.C per Dubai Health Authority (DHA) & MOHRE regulations

3. CONFIDENTIALITY & NON-SOLICITATION
All client databases, bank relationships, and OS records remain strictly the confidential property of Betterway Mortgage Broker L.L.C.

Please sign and return this offer by [Offer_Expiry_Date] to initiate MOHRE onboarding.

For Betterway Mortgage Broker L.L.C:                 Accepted By Candidate:
Name: [HR_Or_Owner_Name]                     Name: [Candidate_Full_Name]
Signature: ________________________          Signature: ________________________`,
  },
  {
    id: 'ds-33-employee-noc',
    code: 'BW-HR-NOC',
    title: 'Employee No Objection Certificate (NOC — Bank / Travel / Visa / Licence)',
    category: 'HR & Staff Operations',
    categoryId: 'hr_team',
    stageTag: 'HR · Certificates',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `DATE: [Issue_Date]
TO: [Addressee_Authority_Or_Embassy]

SUBJECT: NO OBJECTION CERTIFICATE (NOC) — [Employee_Full_Name]

Dear Sir / Madam,

This is to certify that Mr./Ms. [Employee_Full_Name] (Nationality: [Nationality], Passport No: [Passport_No], Emirates ID: [Emirates_ID]) is a full-time employee of Betterway Mortgage Broker L.L.C since [Date_Of_Joining], currently holding the position of [Job_Title] with a monthly salary of AED [Monthly_Salary_AED].

Betterway Mortgage Broker L.L.C has NO OBJECTION to Mr./Ms. [Employee_Full_Name] for the purpose of:
  [NOC_Purpose_Details] (e.g., Opening a Personal Bank Account / Applying for a Visit Visa to [Destination_Country] from [Travel_Start] to [Travel_End] / Applying for a UAE Driving Licence).

This certificate is issued upon the employee's request without any financial liability or guarantee on the part of Betterway Mortgage Broker L.L.C.

Sincerely,
[HR_Or_Owner_Name] · [HR_Or_Owner_Title]
Betterway Mortgage Broker L.L.C`,
  },
  {
    id: 'ds-34-staff-salary-cert',
    code: 'BW-HR-SALARY',
    title: 'Staff Official Salary Certificate & Salary Transfer Letter',
    category: 'HR & Staff Operations',
    categoryId: 'hr_team',
    stageTag: 'HR · Certificates',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `DATE: [Issue_Date]
TO: The Branch Manager — [Employee_Bank_Name], Dubai, UAE

SUBJECT: SALARY CERTIFICATE — [Employee_Full_Name]

Dear Sir / Madam,

This is to confirm that Mr./Ms. [Employee_Full_Name] (Passport No: [Passport_No], Emirates ID: [Emirates_ID]) is permanently employed with Betterway Mortgage Broker L.L.C as [Job_Title] since [Date_Of_Joining].

MONTHLY REMUNERATION DETAILS (VIA UAE WPS)
- Basic Salary: AED [Basic_Salary_AED]
- Housing Allowance: AED [Housing_Allowance_AED]
- Transport & Other Fixed Allowances: AED [Other_Allowances_AED]
- Total Fixed Monthly Salary: AED [Monthly_Salary_AED]

This certificate is issued strictly at the request of the employee for banking / administrative purposes without binding financial obligation upon Betterway Mortgage Broker L.L.C.

Authorised Signatory: [HR_Or_Owner_Name] · [HR_Or_Owner_Title]
Official HR Verification Email: hr@betterwaymortgages.ae`,
  },
  {
    id: 'ds-35-hr-warning-probation',
    code: 'BW-HR-NOTICE',
    title: 'HR Probation Confirmation / Performance Review / Official Warning Notice',
    category: 'HR & Staff Operations',
    categoryId: 'hr_team',
    stageTag: 'HR · Governance',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `DATE: [Notice_Date]
EMPLOYEE: [Employee_Full_Name] | DESIGNATION: [Job_Title]
NOTICE TYPE: [Notice_Type] (Probation Confirmation / Formal Performance Notice / First Written Warning)

Dear [Employee_Full_Name],

This official HR notice records the following management decision effective [Effective_Date]:

DETAILS & ACTION POINTS
[Notice_Details_And_Expectations]

REVIEW / FOLLOW-UP DATE: [Review_Date]

Please sign below to acknowledge receipt of this official company record.

Issued By: [HR_Or_Owner_Name]               Employee Acknowledgement:
Signature: ________________________          Signature: ________________________   Date: _________`,
  },
  {
    id: 'ds-36-hr-experience-eosb',
    code: 'BW-HR-EOSB',
    title: 'Experience Certificate, Relieving Letter & End-of-Service (Gratuity) Settlement',
    category: 'HR & Staff Operations',
    categoryId: 'hr_team',
    stageTag: 'HR · Offboarding',
    audience: 'Staff / HR',
    status: 'Active',
    body_template: `DATE: [Issue_Date]
TO WHOM IT MAY CONCERN

EXPERIENCE CERTIFICATE & FULL AND FINAL SETTLEMENT CONFIRMATION

This certifies that Mr./Ms. [Employee_Full_Name] (Passport No: [Passport_No], Emirates ID: [Emirates_ID]) was employed with Betterway Mortgage Broker L.L.C from [Date_Of_Joining] to [Last_Working_Day] in the capacity of [Job_Title].

During their tenure, they discharged their responsibilities professionally. We wish them every success in their future endeavours.

FULL & FINAL SETTLEMENT SUMMARY (UAE LABOUR LAW)
- Balance Salary Payable: AED [Balance_Salary_AED]
- Accrued Untaken Leave Encashment: AED [Leave_Encashment_AED]
- End-of-Service Gratuity (EOSB): AED [Gratuity_AED]
- Approved Pending Commissions / Deductions: AED [Adjustments_AED]
- TOTAL FINAL SETTLEMENT PAID: AED [Total_Settlement_AED]

Employee Full Release Signature: ___________________   Date: [Issue_Date]
Authorised Signatory — Betterway Mortgage Broker L.L.C`,
  },

  /* ===================== 07. COMPLIANCE, AML / KYC & UAE PDPL ===================== */
  {
    id: 'ds-37-pdpl-consent',
    code: 'BW-CMP-PDPL',
    title: 'UAE PDPL Personal Data Processing & Privacy Consent Form',
    category: 'Compliance, AML & UAE PDPL',
    categoryId: 'compliance_pdpl',
    stageTag: 'Compliance · PDPL',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Consent_Date] | CASE REF: [Case_Ref_ID]

UAE PERSONAL DATA PROTECTION LAW (FEDERAL DECREE-LAW NO. 45 OF 2021) — CLIENT CONSENT

I, [Applicant_Full_Name] (and Co-Borrower [Co_Borrower_Full_Name]), expressly consent to Betterway Mortgage Broker L.L.C collecting, storing, encrypting, and transmitting our identity, financial, employment, and property records strictly for:
1. Assessing UAE mortgage eligibility and submitting financing applications to CBUAE-licensed UAE partner banks.
2. Performing mandatory UAE Anti-Money Laundering (AML), KYC, and AECB verification checks.
3. Providing isolated Client Portal access and post-disbursal fixed-rate expiry notifications.

Betterway Mortgage Broker L.L.C confirms that personal data is never sold to third-party marketers and may be accessed, rectified, or erased upon written request (subject to statutory UAE 5-year AML record retention).

Main Applicant Signature: _____________________   Co-Borrower Signature: _____________________`,
  },
  {
    id: 'ds-38-aml-pep',
    code: 'BW-CMP-AML-PEP',
    title: 'AML / KYC & Politically Exposed Person (PEP) Self-Declaration Form',
    category: 'Compliance, AML & UAE PDPL',
    categoryId: 'compliance_pdpl',
    stageTag: 'Compliance · AML',
    audience: 'Internal / Compliance',
    status: 'Active',
    body_template: `DATE: [Declaration_Date] | CASE REF: [Case_Ref_ID]

CLIENT AML / KYC & PEP SELF-DECLARATION (UAE FEDERAL DECREE-LAW NO. 20 OF 2018)

1. APPLICANT DETAILS
- Main Applicant: [Applicant_Full_Name] | Nationality: [Nationality] | Passport/EID: [Applicant_ID_No]
- Co-Borrower: [Co_Borrower_Full_Name] | Nationality: [Co_Borrower_Nationality] | Passport/EID: [Co_Borrower_ID_No]

2. BENEFICIAL OWNERSHIP & PURPOSE OF TRANSACTION
- Are you acting strictly on your own behalf as the Ultimate Beneficial Owner (UBO)? [Yes_Or_No_UBO]
- Purpose of Property Acquisition: [End_User_Or_Investment]
- Source of Income & Down Payment: [Source_Of_Wealth_Summary]

3. POLITICALLY EXPOSED PERSON (PEP) DECLARATION
- Are you, your Co-Borrower, or any immediate family member a current or former Politically Exposed Person (PEP)? [PEP_Yes_Or_No]
- If Yes, please specify role & jurisdiction: [PEP_Details]

DECLARATION: We confirm all facts above are accurate and complete.
Main Applicant Signature: _____________________   Co-Borrower Signature: _____________________
Compliance Review Officer: [Compliance_Officer_Name] · Risk Rating: [Risk_Rating_Low_Med_High]`,
  },
  {
    id: 'ds-39-edd-memo',
    code: 'BW-CMP-EDD',
    title: 'Enhanced Due Diligence (EDD) Memo (Self-Employed / Non-Resident / > AED 5M)',
    category: 'Compliance, AML & UAE PDPL',
    categoryId: 'compliance_pdpl',
    stageTag: 'Compliance · EDD',
    audience: 'Internal / Compliance',
    status: 'Active',
    body_template: `ENHANCED DUE DILIGENCE (EDD) INTERNAL COMPLIANCE MEMORANDUM
DATE: [Review_Date] | CASE REF: [Case_Ref_ID]

TRIGGER CATEGORY: [EDD_Trigger] (High-Value > AED 5M / Non-Resident Overseas Income / Complex Self-Employed Structure / PEP)
APPLICANT(S): [Applicant_Full_Name] & [Co_Borrower_Full_Name]

1. SANCTIONS & ADVERSE MEDIA SCREENING
- UN / UAE Local Terrorist List / OFAC / EU Screening Status: [Screening_Status]
- Adverse Media Check Summary: [Adverse_Media_Summary]

2. SOURCE OF WEALTH & FUNDS CORROBORATION
- 12M Company Turnover / Audited Profit Verified: [Financial_Verification_Notes]
- Down Payment Audit Trail (Origin Bank -> UAE Account): [Equity_Trail_Notes]

3. COMPLIANCE CONCLUSION & MLRO SIGN-OFF
- Recommended Action: [Approve_Standard_Or_Escalate_Owner]
- Compliance Officer / MLRO: [Compliance_Officer_Name]
- Co-Owner Approval: ___________________________`,
  },
  {
    id: 'ds-40-complaint-ack',
    code: 'BW-CMP-COMPLAINT',
    title: 'Client Complaint Acknowledgement & CBUAE Resolution Letter',
    category: 'Compliance, AML & UAE PDPL',
    categoryId: 'compliance_pdpl',
    stageTag: 'Compliance · Care',
    audience: 'Client',
    status: 'Active',
    body_template: `DATE: [Ack_Date]
COMPLAINT TICKET REF: [Complaint_Ref_No]
TO: [Applicant_Full_Name] ([Official_Email_ID])

SUBJECT: ACKNOWLEDGEMENT & RESOLUTION OF YOUR FEEDBACK — BETTERWAY MORTGAGES LLC

Dear [Applicant_Full_Name],

Thank you for bringing your concern dated [Complaint_Date] regarding [Complaint_Subject] to our attention. Betterway Mortgage Broker L.L.C takes service excellence and UAE consumer protection standards seriously.

INVESTIGATION & RESOLUTION SUMMARY
- Assigned Senior Reviewer: [Reviewer_Name]
- Findings & Corrective Action Taken: [Resolution_Details]
- Target / Final Resolution Date: [Resolution_Date]

Should you require any further clarification, you may contact our Managing Directors directly at management@betterwaymortgages.ae.

Sincerely,
Client Protection & Compliance Desk
Betterway Mortgage Broker L.L.C · Dubai`,
  },
];
