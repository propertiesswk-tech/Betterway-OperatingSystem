/**
 * The preview of a client document (eligibility or bank proposal) before it is sent: every line can be edited
 * or hidden, and totals follow at once with the same rules as the OS Preview Studio. Pure text in, HTML out.
 */
import { maskBankNames, type DeskDocument } from './shared/desk';
import { captureCalcBase, lookupBoundValue, recalcSections, type RecalcSection } from './shared/studio-recalc';

export interface EditableSection extends RecalcSection {
  id: string;
  title: string;
  type: DeskDocument['sections'][number]['type'];
  headers?: string[];
  bullets?: string[];
  hidden: boolean;
  hiddenRows: number[];
  hiddenKvRows: number[];
  hiddenBullets: number[];
}

export interface EditableDocument extends Omit<DeskDocument, 'sections'> {
  sections: EditableSection[];
  note: string;
  showFigures: boolean;
}

export function openDocument(doc: DeskDocument): EditableDocument {
  return {
    ...doc,
    note: '',
    showFigures: true,
    showSignatureBlock: Boolean(doc.showSignatureBlock),
    sections: doc.sections.map((s) => {
      const sec: EditableSection = { ...s, hidden: false, hiddenRows: [], hiddenKvRows: [], hiddenBullets: [] };
      return s.calc ? { ...sec, calcBase: captureCalcBase(sec) } : sec;
    }),
  };
}

/** One line of a section, whatever its type: the label and its editable cells. */
export function sectionLines(s: EditableSection): { label: string; cells: string[]; hidden: boolean }[] {
  if (s.type === 'kv') return (s.kv ?? []).map((l, i) => ({ label: l.label, cells: [l.value], hidden: s.hiddenKvRows.includes(i) }));
  if (s.type === 'bullets') return (s.bullets ?? []).map((b, i) => ({ label: b, cells: [], hidden: s.hiddenBullets.includes(i) }));
  return (s.rows ?? []).map((r, i) => ({ label: r[0] ?? '', cells: r.slice(1), hidden: s.hiddenRows.includes(i) }));
}

function change(doc: EditableDocument, id: string, edit: (s: EditableSection) => EditableSection): EditableDocument {
  const sections = recalcSections(
    doc.sections.map((s) => (s.id === id ? edit(s) : s)),
    doc.sections,
  );
  return { ...doc, sections };
}

/** `cell` -1 is the line's label. */
export function editCell(doc: EditableDocument, id: string, row: number, cell: number, value: string): EditableDocument {
  return change(doc, id, (s) => {
    if (s.type === 'kv') {
      return { ...s, kv: s.kv?.map((l, i) => (i !== row ? l : cell < 0 ? { ...l, label: value } : { ...l, value })) };
    }
    if (s.type === 'bullets') return { ...s, bullets: s.bullets?.map((b, i) => (i === row ? value : b)) };
    return { ...s, rows: s.rows?.map((r, i) => (i === row ? r.map((c, ci) => (ci === cell + 1 ? value : c)) : r)) };
  });
}

export function toggleLine(doc: EditableDocument, id: string, row: number): EditableDocument {
  const flip = (xs: number[]) => (xs.includes(row) ? xs.filter((x) => x !== row) : [...xs, row]);
  return change(doc, id, (s) =>
    s.type === 'kv'
      ? { ...s, hiddenKvRows: flip(s.hiddenKvRows) }
      : s.type === 'bullets'
        ? { ...s, hiddenBullets: flip(s.hiddenBullets) }
        : { ...s, hiddenRows: flip(s.hiddenRows) },
  );
}

export const editSection = (doc: EditableDocument, id: string, patch: { title?: string; hidden?: boolean }): EditableDocument =>
  change(doc, id, (s) => ({ ...s, ...patch }));

/** Key figures, with any that follow a row of a table below (the cash total) brought up to date. */
export function liveMetrics(doc: EditableDocument): { label: string; value: string; hint?: string }[] {
  return doc.metrics.map((m) => {
    const v = m.hintBind && m.hintTemplate ? lookupBoundValue(doc.sections, m.hintBind) : null;
    return { label: m.label, value: m.value, hint: v != null ? m.hintTemplate!.replace('{value}', v) : m.hint };
  });
}

/** What the client will read: bank names become their aliases when they are hidden. */
export const maskText = (text: string, doc: Pick<EditableDocument, 'blindMode' | 'bankAliases'>): string =>
  doc.blindMode ? maskBankNames(text, doc.bankAliases) : text;

export const DOCUMENT_CSS = `
  .sub{color:#4a544e;font-size:10pt;margin:-10px 0 12px}
  .sum{font-size:10pt;line-height:1.55;background:#f4f2ec;border-left:3px solid #b0842c;padding:8px 12px;margin:0 0 14px}
  .kpis{display:flex;gap:8px;margin:0 0 14px}
  .kpi{flex:1;border:1px solid #dfe4e1;border-radius:8px;padding:8px 10px}
  .kpi b{display:block;font-size:12pt;color:#0d3520;margin:2px 0}.kpi span{font-size:8pt;color:#646d67}
  h2{font-size:11.5pt;color:#0d3520;margin:16px 0 6px;break-after:avoid}
  table{width:100%;border-collapse:collapse;font-size:9pt}
  th{background:#0d3520;color:#fff;text-align:left;padding:5px 7px}
  td{border-bottom:1px solid #e3e7e4;padding:5px 7px;vertical-align:top}
  td:first-child{font-weight:600} tr{break-inside:avoid}
  tr.total td{font-weight:700;border-top:1.5px solid #0d3520}
  table.wide{font-size:7.5pt} ul{margin:0;padding:0;list-style:none} li{font-size:9.5pt;line-height:1.5;margin-bottom:5px}
  .sign{display:flex;gap:40px;margin-top:40px}.sign div{flex:1;border-top:1px solid #131a15;padding-top:6px;font-size:9pt;color:#4a544e}`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The body that goes on the company letterhead. Hidden sections and lines are left out completely. */
export function documentHtml(doc: EditableDocument): string {
  const x = (s: string) => esc(maskText(s, doc));
  const out: string[] = [];
  if (doc.subtitle) out.push(`<div class="sub">${x(doc.subtitle)}</div>`);
  const staff = doc.audience === 'staff';
  const people = [`Ref ${doc.referenceCode}`, doc.clientName && `Client: ${doc.clientName}`, `${staff ? 'Issued by' : 'Advisor'}: ${doc.advisorName}`];
  out.push(`<div class="sub">${people.filter(Boolean).map((p) => esc(String(p))).join(' · ')}</div>`);
  if (doc.executiveSummary.trim()) out.push(`<div class="sum">${x(doc.executiveSummary)}</div>`);
  if (doc.showFigures && doc.metrics.length) {
    const cards = liveMetrics(doc).map((m) => `<div class="kpi"><span>${x(m.label)}</span><b>${x(m.value)}</b><span>${x(m.hint ?? '')}</span></div>`);
    out.push(`<div class="kpis">${cards.join('')}</div>`);
  }
  for (const s of doc.sections) {
    const lines = sectionLines(s).filter((l) => !l.hidden);
    if (s.hidden || !lines.length) continue;
    out.push(`<h2>${x(s.title)}</h2>`);
    if (s.type === 'bullets') {
      out.push(`<ul>${lines.map((l) => `<li>${x(l.label)}</li>`).join('')}</ul>`);
      continue;
    }
    const total = s.calc?.total?.toLowerCase();
    const head = s.headers ? `<tr>${s.headers.map((h) => `<th>${x(h)}</th>`).join('')}</tr>` : '';
    const body = lines.map(
      (l) => `<tr${l.label.toLowerCase() === total ? ' class="total"' : ''}>${[l.label, ...l.cells].map((c) => `<td>${x(c)}</td>`).join('')}</tr>`,
    );
    out.push(`<table${(s.headers?.length ?? 0) > 5 ? ' class="wide"' : ''}>${head}${body.join('')}</table>`);
  }
  if (doc.note.trim()) out.push(`<h2>${staff ? 'Note' : 'Advisor note'}</h2><p style="font-size:10pt">${x(doc.note)}</p>`);
  if (doc.showSignatureBlock) {
    const [left, right] = staff ? [`${esc(doc.advisorName)}<br/>Authorised signatory`, 'Company stamp'] : ['Client signature &amp; date', 'Betterway advisor'];
    out.push(`<div class="sign"><div>${left}</div><div>${right}</div></div>`);
  }
  if (doc.disclaimerText?.trim()) out.push(`<p style="font-size:8.5pt;color:#646d67;margin-top:18px">${x(doc.disclaimerText)}</p>`);
  return out.join('\n');
}

/** Short text version for WhatsApp: the summary figures and the first table, without the fine print. */
export function documentMessage(doc: EditableDocument): string {
  const lines = [`*${doc.title}*`, doc.subtitle ?? '', ''];
  if (doc.showFigures) {
    for (const m of liveMetrics(doc)) lines.push(`• ${m.label}: ${m.value}${m.hint ? ` (${m.hint})` : ''}`);
    lines.push('');
  }
  const first = doc.sections.find((s) => !s.hidden && s.type === 'table' && s.id === 'comparison-matrix');
  if (first) {
    for (const [i, name] of (first.headers ?? []).slice(1).entries()) {
      lines.push(`*${name}*`);
      for (const l of sectionLines(first)) if (!l.hidden) lines.push(`${l.label}: ${l.cells[i] ?? ''}`);
      lines.push('');
    }
  }
  if (doc.note.trim()) lines.push(doc.note.trim(), '');
  if (doc.audience === 'staff') lines.push(doc.executiveSummary, '', `Ref ${doc.referenceCode}`);
  else lines.push(`Ref ${doc.referenceCode}`, 'Estimate only. Banks confirm in writing.');
  return maskText(lines.join('\n').replace(/\n{3,}/g, '\n\n'), doc);
}
