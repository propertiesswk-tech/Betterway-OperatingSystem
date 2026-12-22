/**
 * Live recalculation for the Document Preview Studio.
 *
 * A section can declare which rows are derived from others. When a row is hidden or a number is edited
 * in the preview, the derived rows (fees that are a % of the price or loan, differences, totals) and any
 * KPI card bound to them are recomputed at once, so the PDF never shows a total that no longer adds up.
 *
 * Ratios are taken from the numbers the document was opened with, so no rate has to be known here:
 * a DLD fee that was 4% of the price stays 4% of whatever price is typed in.
 */

export interface StudioCalcRules {
  /** Label of the total row (kv label, or first cell of a table row). */
  total?: string;
  /** Rows that are shown but not added into the total (e.g. Property Value, Loan Amount). */
  exclude?: string[];
  /** row = fixed + of × ((opening row − fixed) / opening of). `fixed` is a flat part such as a DLD admin fee. */
  pct?: Array<{ row: string; of: string; fixed?: number }>;
  /** row = a − b (never below 0). */
  diff?: Array<{ row: string; a: string; b: string }>;
}

export interface RecalcSection {
  id: string;
  type: string;
  kv?: Array<{ label: string; value: string }>;
  rows?: string[][];
  hiddenKvRows?: number[];
  hiddenRows?: number[];
  calc?: StudioCalcRules;
  /** Opening numbers per cell key, captured when the document is loaded. */
  calcBase?: Record<string, number>;
  /** Derived cells the user typed over: never recomputed again. */
  manualCells?: string[];
}

const NUM_RE = /-?\d[\d,]*(?:\.\d+)?/;

export function parseFirstNumber(text: string | undefined | null): number | null {
  const m = String(text ?? '').match(NUM_RE);
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Puts n in place of the first number in text, keeping any prefix (AED) and suffix (— 4% of price). */
export function replaceFirstNumber(text: string, n: number): string {
  const m = String(text ?? '').match(NUM_RE);
  const decimals = m && m[0].includes('.') ? 2 : 0;
  const formatted = n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (!m) return text ? `${text} ${formatted}` : formatted;
  return text.replace(m[0], formatted);
}

const norm = (s: string) => s.trim().toLowerCase();

/** Cells of a section as { key, label, col, get, set, hidden } with one entry per kv row or table cell. */
function cellsOf(sec: RecalcSection) {
  const out: Array<{ key: string; label: string; col: number; value: string; hidden: boolean; rowIdx: number }> = [];
  if (sec.type === 'kv' && sec.kv) {
    sec.kv.forEach((item, i) =>
      out.push({ key: `${norm(item.label)}|0`, label: norm(item.label), col: 0, value: item.value, hidden: (sec.hiddenKvRows ?? []).includes(i), rowIdx: i }),
    );
  } else if (sec.type === 'table' && sec.rows) {
    sec.rows.forEach((row, i) =>
      row.forEach((cell, ci) => {
        if (ci === 0) return;
        out.push({ key: `${norm(row[0] ?? '')}|${ci}`, label: norm(row[0] ?? ''), col: ci, value: cell, hidden: (sec.hiddenRows ?? []).includes(i), rowIdx: i });
      }),
    );
  }
  return out;
}

/** Snapshot of the opening numbers, stored on the section when the studio opens. */
export function captureCalcBase(sec: RecalcSection): Record<string, number> {
  const base: Record<string, number> = {};
  for (const c of cellsOf(sec)) {
    const n = parseFirstNumber(c.value);
    if (n != null) base[c.key] = n;
  }
  return base;
}

function writeCell(sec: RecalcSection, rowIdx: number, col: number, value: string): RecalcSection {
  if (sec.type === 'kv' && sec.kv) {
    const kv = sec.kv.map((item, i) => (i === rowIdx ? { ...item, value } : item));
    return { ...sec, kv };
  }
  if (sec.rows) {
    const rows = sec.rows.map((r, i) => (i === rowIdx ? r.map((c, ci) => (ci === col ? value : c)) : r));
    return { ...sec, rows };
  }
  return sec;
}

function derivedLabels(rules: StudioCalcRules): string[] {
  return [
    ...(rules.pct ?? []).map((p) => norm(p.row)),
    ...(rules.diff ?? []).map((d) => norm(d.row)),
    ...(rules.total ? [norm(rules.total)] : []),
  ];
}

/** Recomputes the derived rows of one section. `prev` is the state before the user's change. */
export function recalcSection(next: RecalcSection, prev?: RecalcSection): RecalcSection {
  const rules = next.calc;
  if (!rules) return next;
  const base = next.calcBase ?? captureCalcBase(next);
  let sec: RecalcSection = { ...next, calcBase: base };
  const derived = new Set(derivedLabels(rules));

  // A derived cell the user just typed over becomes manual for good.
  const manual = new Set(next.manualCells ?? []);
  if (prev) {
    const before = new Map(cellsOf(prev).map((c) => [`${c.key}#${c.rowIdx}`, c.value]));
    for (const c of cellsOf(next)) {
      if (derived.has(c.label) && before.has(`${c.key}#${c.rowIdx}`) && before.get(`${c.key}#${c.rowIdx}`) !== c.value) manual.add(c.key);
    }
  }
  sec.manualCells = [...manual];

  const cols = Array.from(new Set(cellsOf(sec).map((c) => c.col)));
  for (const col of cols) {
    const find = (label: string) => cellsOf(sec).find((c) => c.col === col && c.label === norm(label));
    const num = (label: string) => parseFirstNumber(find(label)?.value) ?? 0;
    const set = (label: string, n: number) => {
      const c = find(label);
      if (!c || manual.has(c.key)) return;
      const rounded = Math.round(n * 100) / 100;
      if (parseFirstNumber(c.value) === rounded) return;
      sec = writeCell(sec, c.rowIdx, col, replaceFirstNumber(c.value, rounded));
    };

    for (const p of rules.pct ?? []) {
      const rowBase = base[`${norm(p.row)}|${col}`];
      const ofBase = base[`${norm(p.of)}|${col}`];
      if (rowBase == null || !ofBase) continue;
      const fixed = p.fixed ?? 0;
      set(p.row, fixed + num(p.of) * ((rowBase - fixed) / ofBase));
    }
    for (const d of rules.diff ?? []) set(d.row, Math.max(0, num(d.a) - num(d.b)));

    if (rules.total) {
      const totalLabel = norm(rules.total);
      const totalBase = base[`${totalLabel}|${col}`];
      if (totalBase == null) continue;
      const exclude = new Set((rules.exclude ?? []).map(norm));
      let total = totalBase;
      for (const c of cellsOf(sec)) {
        if (c.col !== col || c.label === totalLabel || exclude.has(c.label)) continue;
        const cur = parseFirstNumber(c.value);
        if (cur == null && base[c.key] == null) continue;
        const b = base[c.key] ?? 0;
        total += c.hidden ? -b : (cur ?? 0) - b;
      }
      set(rules.total, total);
    }
  }
  return sec;
}

export function recalcSections<T extends RecalcSection>(next: T[], prev: T[] = []): T[] {
  const prevById = new Map(prev.map((s) => [s.id, s]));
  return next.map((s) => (s.calc ? (recalcSection(s, prevById.get(s.id)) as T) : s));
}

/** Value of a kv row (or a table cell) for a KPI card bound to it. */
export function lookupBoundValue(
  sections: RecalcSection[],
  bind: { section: string; row: string; col?: number },
): string | null {
  const sec = sections.find((s) => s.id === bind.section);
  if (!sec) return null;
  const c = cellsOf(sec).find((x) => x.label === norm(bind.row) && x.col === (bind.col ?? (sec.type === 'kv' ? 0 : 1)));
  return c ? c.value : null;
}
