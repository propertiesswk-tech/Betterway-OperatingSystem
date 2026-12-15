/**
 * Betterway Mortgage Broker L.L.C — Smart WhatsApp Chat & CSV Bulk Lead / Deal Parser
 *
 * Extracts borrower names, UAE/international mobile numbers, email addresses,
 * monthly salaries, property values / target loan amounts, communities/areas,
 * and remarks from raw WhatsApp drops, multi-line lead messages, or CSV/TSV sheets.
 */

export interface ParsedBulkLead {
  contactName: string;
  contactPhone: string;
  normalizedPhone: string;
  contactEmail: string;
  community: string;
  projectName: string;
  propertyPriceAed: number;
  monthlySalaryAed: number;
  loanAmountAed: number;
  remarks: string;
  notes: string;
}

const KNOWN_UAE_AREAS = [
  'Dubai Hills Estate',
  'Dubai Hills',
  'Palm Jumeirah',
  'Dubai Marina',
  'Downtown Dubai',
  'Business Bay',
  'Dubai Creek Harbour',
  'Creek Harbour',
  'Arabian Ranches',
  'Damac Hills',
  'Damac Lagoons',
  'JVC',
  'Jumeirah Village Circle',
  'JVT',
  'Jumeirah Village Triangle',
  'JLT',
  'JBR',
  'DIFC',
  'MBR City',
  'Meydan',
  'Al Furjan',
  'Tilal Al Ghaf',
  'Emaar Beachfront',
  'Dubai South',
  'Town Square',
  'Motor City',
  'Sports City',
  'Arjan',
  'Al Barsha',
  'Jumeirah Golf Estates',
  'Emirates Hills',
  'Sobha Hartland',
  'Yas Island',
  'Saadiyat Island',
  'Al Reem Island',
  'Sharjah',
  'Abu Dhabi',
] as const;

export function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00971') && digits.length >= 12) return `+971${digits.slice(5)}`;
  if (digits.startsWith('971') && digits.length >= 11) return `+${digits}`;
  if (digits.startsWith('05') && digits.length === 10) return `+971${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `+971${digits}`;
  if (digits.startsWith('00') && digits.length >= 10) return `+${digits.slice(2)}`;
  if (String(raw || '').trim().startsWith('+') && digits.length >= 8) return `+${digits}`;
  return String(raw || '').trim();
}

function parseAedValue(token: string): number {
  const clean = token.replace(/AED|\s|,/gi, '').trim();
  if (!clean) return 0;
  if (/[mM]$/.test(clean)) {
    const v = Number(clean.slice(0, -1));
    return Number.isFinite(v) && v > 0 ? Math.round(v * 1_000_000) : 0;
  }
  if (/[kK]$/.test(clean)) {
    const v = Number(clean.slice(0, -1));
    return Number.isFinite(v) && v > 0 ? Math.round(v * 1_000) : 0;
  }
  const v = Number(clean);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

function splitBulkLeadFields(line: string): string[] {
  if (line.includes('"') || (line.includes(',') && !/[\t|;]/.test(line))) {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        const trimmed = cur.trim();
        if (trimmed) out.push(trimmed);
        cur = '';
      } else {
        cur += ch;
      }
    }
    const last = cur.trim();
    if (last) out.push(last);
    return out;
  }
  return line
    .split(/[,\t|;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Strip WhatsApp export timestamp/sender prefix like "[15/12/2026, 09:42:10] Broker: " */
function stripWhatsAppPrefix(line: string): string {
  return line
    .replace(/^\[?\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\]?\s*[-–]?\s*/i, '')
    .replace(/^[^:]{2,36}:\s+(?=(?:Name|Client|Borrower|Lead|Phone|Mobile|\+971|05))/i, '')
    .trim();
}

function detectKnownArea(text: string): string | null {
  const lower = text.toLowerCase();
  for (const area of KNOWN_UAE_AREAS) {
    if (lower.includes(area.toLowerCase())) return area;
  }
  return null;
}

function extractLabeledAmount(text: string, labelPattern: RegExp): number {
  const match = text.match(labelPattern);
  if (!match || !match[1]) return 0;
  return parseAedValue(match[1]);
}

export function parseBulkLeadText(
  rawText: string,
  existingPhones: string[] = [],
): {
  items: ParsedBulkLead[];
  duplicatesSkipped: number;
  skippedLines: number;
} {
  const seen = new Set(
    existingPhones
      .map((p) => normalizePhone(p).replace(/\D/g, ''))
      .filter((d) => d.length >= 7),
  );
  const clamped = String(rawText || '').slice(0, 200_000);
  const lines = clamped
    .split(/\r?\n/)
    .map((l) => stripWhatsAppPrefix(l.trim()))
    .filter(Boolean)
    .slice(0, 1000);

  const items: ParsedBulkLead[] = [];
  let duplicatesSkipped = 0;
  let skippedLines = 0;

  for (const line of lines) {
    // Skip obvious CSV headers
    if (/^(name|client|borrower|contact)\b/i.test(line) && /phone|mobile/i.test(line)) continue;

    // Collapse thousands commas in unquoted numbers (e.g. "AED 4,800,000" or "2,500,000")
    const normalizedLine = line.includes('"')
      ? line
      : line.replace(
          /(^|[\s,|;\t:])((?:AED\s*)?\d{1,3}(?:,\d{3})+(?:\.\d+)?[mMkK]?)(?=$|[\s,|;\t])/gi,
          (_match, prefix: string, token: string) => `${prefix}${token.replace(/,/g, '')}`,
        );
    const parts = splitBulkLeadFields(normalizedLine);

    const emailMatch = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const numParts = parts.filter((p) => /^(?:AED\s*)?[\d,.]+(?:[mMkK])?$/i.test(p));

    // Labeled salary / loan / property price extraction (WhatsApp conversational formats)
    const labeledSalary = extractLabeledAmount(
      normalizedLine,
      /(?:salary|income|sal|earning)\s*[:=-]?\s*(?:AED\s*)?([\d,.]+[mMkK]?)/i,
    );
    const labeledLoan = extractLabeledAmount(
      normalizedLine,
      /(?:loan|mortgage|finance|financing|borrow)\s*[:=-]?\s*(?:AED\s*)?([\d,.]+[mMkK]?)/i,
    );
    const labeledPrice = extractLabeledAmount(
      normalizedLine,
      /(?:price|property|budget|value|unit)\s*[:=-]?\s*(?:AED\s*)?([\d,.]+[mMkK]?)/i,
    );

    // Parse standalone numeric tokens (property price >= 200K, monthly salary 5K..199K)
    let price = labeledPrice || 0;
    let salary = labeledSalary || 0;
    let priceToken: string | undefined;
    let salaryToken: string | undefined;

    for (const n of numParts) {
      const clean = n.replace(/AED|\s|,/gi, '');
      if (
        n.startsWith('+') ||
        /^5\d{8}$/.test(clean) ||
        /^05\d{8}$/.test(clean) ||
        /^9715\d{8}$/.test(clean) ||
        /^009715\d{8}$/.test(clean)
      ) {
        continue;
      }
      const val = parseAedValue(n);
      if (val >= 200_000 && val <= 500_000_000 && !price) {
        price = val;
        priceToken = n;
      } else if (val >= 5_000 && val < 200_000 && !salary) {
        salary = val;
        salaryToken = n;
      }
    }

    if (!price && labeledLoan > 0) {
      price = Math.round(labeledLoan / 0.8);
    }
    if (!price) price = 2_500_000;
    const loanAmountAed = labeledLoan > 0 ? labeledLoan : Math.round(price * 0.8);

    // Exclude UAE 15-digit Emirates IDs, BW reference codes, and matched price/salary tokens from phone matching
    let lineForPhone = line
      .replace(/\b784[-.\s]?\d{4}[-.\s]?\d{7}[-.\s]?\d\b/g, ' ')
      .replace(/\bBW-[A-Z]+-\d{4}-\d+\b/gi, ' ')
      .replace(/\bAED\s*[\d,.]+(?:[mMkK])?\b/gi, ' ');
    if (priceToken) lineForPhone = lineForPhone.replace(priceToken, ' ');
    if (salaryToken) lineForPhone = lineForPhone.replace(salaryToken, ' ');

    const explicitPhoneMatch =
      lineForPhone.match(/(?:\+|00)\d[\d\s\-()]{7,18}\d/) ??
      lineForPhone.match(/\b0?5\d(?:[\s\-]?\d){7}\b/) ??
      lineForPhone.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);

    if (!explicitPhoneMatch && parts.length < 2) {
      skippedLines += 1;
      continue;
    }

    const rawPhone = explicitPhoneMatch ? explicitPhoneMatch[0].trim() : parts[1] || '';
    const norm = normalizePhone(rawPhone);
    const digitsKey = norm.replace(/\D/g, '');

    if (digitsKey.length >= 7 && seen.has(digitsKey)) {
      duplicatesSkipped += 1;
      continue;
    }
    if (digitsKey.length >= 7) seen.add(digitsKey);

    const phonePrefix = digitsKey.length >= 7 ? digitsKey.slice(0, 7) : '';
    const textTokens = parts.filter(
      (p) =>
        p !== rawPhone &&
        (!emailMatch || !p.includes(emailMatch[0])) &&
        p !== priceToken &&
        p !== salaryToken &&
        (!phonePrefix || !p.replace(/\D/g, '').startsWith(phonePrefix)),
    );

    const rawName = textTokens[0] || parts[0] || 'Unnamed Enquiry';
    const contactName = rawName
      .replace(/^(?:name|client|borrower|lead)\s*[:=-]\s*/i, '')
      .trim()
      .slice(0, 120) || 'Unnamed Enquiry';

    const knownArea = detectKnownArea(line);
    const community = (
      knownArea ||
      (textTokens[1] && !/^(?:salary|loan|price|aed|\d)/i.test(textTokens[1]) ? textTokens[1] : 'Dubai')
    ).slice(0, 120);

    const projectName = (textTokens[2] && textTokens[2] !== community ? textTokens[2] : '').slice(0, 140);
    const remarksToken = textTokens.length > 3 ? textTokens.slice(3).join(' · ') : '';
    const remarks = (remarksToken || line).slice(0, 400);

    items.push({
      contactName,
      contactPhone: norm,
      normalizedPhone: norm,
      contactEmail: emailMatch ? emailMatch[0].toLowerCase() : '',
      community,
      projectName,
      propertyPriceAed: price,
      monthlySalaryAed: salary,
      loanAmountAed,
      remarks,
      notes: line.slice(0, 400),
    });
  }

  return { items, duplicatesSkipped, skippedLines };
}
