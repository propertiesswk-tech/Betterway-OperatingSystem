import { FORBIDDEN_PAYMENT_TERMS } from './workflow';

/** Validates a 23-character UAE IBAN (AE + 21 digits) using ISO 13616 MOD-97 checksum. */
export function isValidUaeIban(iban: string): boolean {
  const clean = String(iban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^AE\d{21}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let numeric = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    numeric += code >= 65 && code <= 90 ? String(code - 55) : ch;
  }
  let remainder = 0;
  for (let i = 0; i < numeric.length; i++) {
    remainder = (remainder * 10 + Number(numeric[i])) % 97;
  }
  return remainder === 1;
}

export function validateCorporateAccountChannel(input: {
  payeeAccountType: string;
  destinationIban: string;
  channelNote?: string;
  ornVerified?: boolean;
  bankLetterVerified?: boolean;
  strictIbanChecksum?: boolean;
}): true {
  const combined = `${input.payeeAccountType} ${input.channelNote || ''}`.toLowerCase();
  if (input.payeeAccountType.toUpperCase() !== 'CORPORATE') {
    throw new Error('CORPORATE_ACCOUNT_REQUIRED: Personal or individual bank accounts are strictly prohibited.');
  }
  for (const term of FORBIDDEN_PAYMENT_TERMS) {
    if (combined.includes(term)) {
      throw new Error(`CORPORATE_ACCOUNT_REQUIRED: Forbidden payment channel detected ("${term}").`);
    }
  }
  const iban = input.destinationIban.replace(/\s+/g, '').toUpperCase();
  const checkDigits = Number(iban.slice(2, 4));
  if (
    !/^AE\d{21}$/.test(iban) ||
    checkDigits < 2 ||
    checkDigits > 98 ||
    /^AE\d{2}0{19}$/.test(iban) ||
    (input.strictIbanChecksum && !isValidUaeIban(iban))
  ) {
    throw new Error('CORPORATE_ACCOUNT_REQUIRED: Valid 23-character UAE corporate IBAN (AE + 21 digits) is required.');
  }
  if (!input.ornVerified || !input.bankLetterVerified) {
    throw new Error(
      'CORPORATE_ACCOUNT_REQUIRED: Outgoing commission payouts require verified ORN brokerage status and uploaded corporate bank letter.',
    );
  }
  return true;
}

function xmlEsc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function generatePintAeXml(inv: {
  invoiceNo: string;
  issueDate: string;
  sellerName: string;
  sellerTrn: string;
  buyerName: string;
  subtotalAed: number;
  vatAmountAed: number;
  totalAed: number;
}): string {
  const safeVat = Number.isFinite(inv.vatAmountAed) ? inv.vatAmountAed : 0;
  const safeSub = Number.isFinite(inv.subtotalAed) ? inv.subtotalAed : 0;
  const safeTot = Number.isFinite(inv.totalAed) ? inv.totalAed : 0;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ID>${xmlEsc(inv.invoiceNo)}</cbc:ID>
  <cbc:IssueDate>${xmlEsc(inv.issueDate)}</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>AED</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyLegalEntity><cbc:RegistrationName>${xmlEsc(inv.sellerName)}</cbc:RegistrationName></cac:PartyLegalEntity>
    <cac:PartyTaxScheme><cbc:CompanyID>${xmlEsc(inv.sellerTrn)}</cbc:CompanyID></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyLegalEntity><cbc:RegistrationName>${xmlEsc(inv.buyerName)}</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="AED">${safeVat.toFixed(2)}</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="AED">${safeSub.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="AED">${safeTot.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="AED">${safeTot.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</Invoice>`;
}

/**
 * A working draft of a goAML report, for the compliance officer to type into the goAML portal. It is not the full
 * goAML schema and cannot be uploaded: the entity number and the transaction details are entered on the portal.
 */
export function generateGoAmlXml(rep: { reportId: string; subjectName: string; reason: string; reportType?: string; entityId?: string; amountAed?: number; transactionDate?: string }): string {
  const code = /^(STR|SAR|FFR|PNMR)\b/.exec(rep.reportType ?? '')?.[1] ?? 'STR';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- DRAFT for the compliance officer. Confidential: telling the person about this report is an offence (tipping off). File it on the goAML portal. -->
<report>
  <rentity_id>${xmlEsc(rep.entityId || 'ENTER THE GOAML ENTITY NUMBER')}</rentity_id>
  <submission_code>E</submission_code>
  <report_code>${code}</report_code>
  <entity_reference>${xmlEsc(rep.reportId)}</entity_reference>
  <submission_date>${new Date().toISOString()}</submission_date>
  <currency_code_local>AED</currency_code_local>
  <reason>${xmlEsc(rep.reason)}</reason>
  <subject><name>${xmlEsc(rep.subjectName)}</name></subject>${rep.amountAed ? `\n  <amount_local>${rep.amountAed.toFixed(2)}</amount_local>` : ''}${rep.transactionDate ? `\n  <date_transaction>${xmlEsc(rep.transactionDate)}</date_transaction>` : ''}
</report>`;
}

function sanitizeSifField(raw: unknown, maxLen = 40): string {
  return String(raw ?? '')
    .replace(/[\r\n,\t]+/g, '')
    .trim()
    .slice(0, maxLen);
}

export function generateMohreWpsSif(
  molEmployerId: string,
  periodYm: string,
  employees: Array<{ molId: string; routingCode: string; iban: string; fixedAed: number; variableAed: number; daysNotPaid?: number }>,
  employerRoutingCode: string,
): string {
  const [y, m] = String(periodYm || '').split('-');
  const yearNum = Number.isFinite(Number(y)) && Number(y) >= 2000 && Number(y) <= 2100 ? Number(y) : new Date().getUTCFullYear();
  const monthNum = Math.min(12, Math.max(1, Number.isFinite(Number(m)) && Number(m) >= 1 ? Math.floor(Number(m)) : 1));
  const paddedMonth = String(monthNum).padStart(2, '0');
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const start = `${yearNum}-${paddedMonth}-01`;
  const end = `${yearNum}-${paddedMonth}-${String(daysInMonth).padStart(2, '0')}`;
  const safeEmployerId = sanitizeSifField(molEmployerId, 24);
  const edrLines = employees.map((e) => {
    const rawFixed = Number(e.fixedAed);
    const rawVariable = Number(e.variableAed);
    const fixed = Number.isFinite(rawFixed) && rawFixed > 0 ? Math.round(rawFixed * 100) / 100 : 0;
    const variable = Number.isFinite(rawVariable) && rawVariable > 0 ? Math.round(rawVariable * 100) / 100 : 0;
    const molId = sanitizeSifField(e.molId, 24);
    const routingCode = sanitizeSifField(e.routingCode, 20);
    const iban = sanitizeSifField(e.iban, 34).replace(/\s+/g, '').toUpperCase();
    const leave = Math.min(daysInMonth, Math.max(0, Math.round(Number(e.daysNotPaid) || 0)));
    return `EDR,${molId},${routingCode},${iban},${start},${end},${daysInMonth - leave},${fixed.toFixed(2)},${variable.toFixed(2)},${leave}`;
  });
  const totalFils = employees.reduce((s, e) => {
    const rawFixed = Number(e.fixedAed);
    const rawVariable = Number(e.variableAed);
    const f = Number.isFinite(rawFixed) && rawFixed > 0 ? Math.round(rawFixed * 100) : 0;
    const v = Number.isFinite(rawVariable) && rawVariable > 0 ? Math.round(rawVariable * 100) : 0;
    return s + f + v;
  }, 0);
  const now = new Date();
  const dubaiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(now);
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const dubaiHhMm = `${timeParts.find((p) => p.type === 'hour')?.value ?? '12'}${timeParts.find((p) => p.type === 'minute')?.value ?? '00'}`;
  const scr = `SCR,${safeEmployerId},${sanitizeSifField(employerRoutingCode, 9)},${dubaiDate},${dubaiHhMm},${paddedMonth}${yearNum},${employees.length},${(totalFils / 100).toFixed(2)},AED,`;
  return [...edrLines, scr].join('\n');
}

export function calculateUaeEosbGratuity(basicSalaryAed: number, yearsOfService: number): number {
  if (!Number.isFinite(basicSalaryAed) || !Number.isFinite(yearsOfService) || basicSalaryAed <= 0 || yearsOfService < 1) return 0;
  const dailyWage = basicSalaryAed / 30;
  const first5 = Math.min(yearsOfService, 5) * 21 * dailyWage;
  const after5 = Math.max(0, yearsOfService - 5) * 30 * dailyWage;
  return Math.round(Math.min(basicSalaryAed * 24, first5 + after5));
}
