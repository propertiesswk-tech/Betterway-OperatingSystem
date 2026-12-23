import React, { useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { markCompanyPdf } from '../../../shared/pdf-company';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  Copy,
  Download,
  FileCheck2,
  FilePlus2,
  Image as ImageIcon,
  Layers,
  ScanText,
  Scissors,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import { calculateDldClosingCosts } from '@shared/mortgage/cbuae-math';
import { calcUpfrontCashToClose, type UaeEmirate } from '@shared/mortgage/uae-calculators';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

type ToolTab = 'merge' | 'split' | 'watermark' | 'img2pdf' | 'ocr' | 'dld';

interface MergeItem {
  id: string;
  file: File;
  pageCount: number;
}

interface ImgItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface UaeExtractedFields {
  emiratesIds: string[];
  ibans: string[];
  aedAmounts: string[];
  emails: string[];
  phones: string[];
}

function downloadBytes(bytes: Uint8Array, filename: string, mime = 'application/pdf') {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function parsePageRanges(spec: string, totalPages: number): number[] {
  const indices: number[] = [];
  const seen = new Set<number>();
  for (const rawPart of spec.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Math.max(1, Number(rangeMatch[1]));
      const end = Math.min(totalPages, Number(rangeMatch[2]));
      for (let p = start; p <= end; p++) {
        if (!seen.has(p - 1)) {
          seen.add(p - 1);
          indices.push(p - 1);
        }
      }
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1);
        indices.push(p - 1);
      }
    }
  }
  return indices;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function extractUaeRegexFields(text: string): UaeExtractedFields {
  const uniq = (arr: string[]) => Array.from(new Set(arr.map((s) => s.trim()).filter(Boolean)));
  const emiratesIds = uniq(text.match(/784[-\s]?\d{4}[-\s]?\d{7}[-\s]?\d/g) || []);
  const ibans = uniq(text.match(/\bAE\d{2}[\s-]?(?:\d[\s-]?){19}\b/gi) || []);
  const aedAmounts = uniq(text.match(/(?:AED|DHS\.?)\s*[\d,]+(?:\.\d{1,2})?/gi) || []);
  const emails = uniq(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []);
  const phones = uniq(text.match(/(?:\+?971|00971|05)\s*[-\d\s]{7,13}/g) || []);
  return { emiratesIds, ibans, aedAmounts, emails, phones };
}

export function DocumentToolsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<ToolTab>('merge');
  const [busy, setBusy] = useState(false);

  // 1. Merge PDFs
  const [mergeItems, setMergeItems] = useState<MergeItem[]>([]);

  // 2. Split / Extract Pages
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitTotalPages, setSplitTotalPages] = useState<number>(0);
  const [splitRanges, setSplitRanges] = useState('1-2');

  // 3. Watermark PDF
  const [wmFile, setWmFile] = useState<File | null>(null);
  const [wmText, setWmText] = useState('BETTERWAY MORTGAGE — CONFIDENTIAL');
  const [wmOpacity, setWmOpacity] = useState(0.22);
  const [wmFontSize, setWmFontSize] = useState(34);
  const [wmAngle, setWmAngle] = useState(40);
  const [wmColor, setWmColor] = useState('#0E6954');

  // 4. Images to A4 PDF
  const [imgItems, setImgItems] = useState<ImgItem[]>([]);

  // 5. OCR Scanner
  const [ocrFile, setOcrFile] = useState<File | null>(null);
  const [ocrPreview, setOcrPreview] = useState<string>('');
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrStatus, setOcrStatus] = useState<string>('');
  const [ocrText, setOcrText] = useState<string>('');

  // 6. DLD Estimator
  const [emirate, setEmirate] = useState<UaeEmirate>('Dubai (DLD)');
  const [propertyValue, setPropertyValue] = useState('2500000');
  const [ltvPct, setLtvPct] = useState('80');

  const price = Number(propertyValue) || 0;
  const ltv = Number(ltvPct) || 80;
  const loan = Math.round((price * ltv) / 100);
  const dldOnly = calculateDldClosingCosts(price, loan);
  const upfront = calcUpfrontCashToClose({
    emirate,
    propertyPriceAed: price,
    ltvPct: ltv,
    processingFeePct: 0.5,
    valuationFeeAed: 3150,
    agencyFeePct: 2,
    feeFinancePct: 0,
  });

  // Handlers — 1. Merge PDFs
  async function handleAddMergePdfs(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setBusy(true);
    try {
      const added: MergeItem[] = [];
      for (const file of files) {
        const bytes = await file.arrayBuffer();
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        added.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, pageCount: doc.getPageCount() });
      }
      setMergeItems((prev) => [...prev, ...added]);
      toast.success(`Loaded ${added.length} PDF file(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid PDF file');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  function moveMerge(idx: number, dir: -1 | 1) {
    setMergeItems((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  async function runMergePdfs() {
    if (mergeItems.length < 2) {
      toast.error('Upload at least 2 PDF files to merge');
      return;
    }
    setBusy(true);
    try {
      const merged = await PDFDocument.create();
      for (const item of mergeItems) {
        const src = await PDFDocument.load(await item.file.arrayBuffer(), { ignoreEncryption: true });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      markCompanyPdf(merged);
      const bytes = await merged.save();
      downloadBytes(bytes, `Betterway-Merged-${Date.now()}.pdf`);
      toast.success(`Merged ${mergeItems.length} PDFs (${merged.getPageCount()} pages total)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PDF merge failed');
    } finally {
      setBusy(false);
    }
  }

  // Handlers — 2. Split PDF
  async function handleSelectSplitPdf(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      setSplitFile(file);
      setSplitTotalPages(doc.getPageCount());
      setSplitRanges(doc.getPageCount() > 1 ? `1-${Math.min(3, doc.getPageCount())}` : '1');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not read PDF');
    }
    e.target.value = '';
  }

  async function runSplitPdf() {
    if (!splitFile) return;
    setBusy(true);
    try {
      const src = await PDFDocument.load(await splitFile.arrayBuffer(), { ignoreEncryption: true });
      const indices = parsePageRanges(splitRanges, src.getPageCount());
      if (!indices.length) {
        toast.error(`Enter valid page ranges within 1–${src.getPageCount()} (e.g. 1-3, 5)`);
        return;
      }
      const out = await PDFDocument.create();
      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
      markCompanyPdf(out);
      const bytes = await out.save();
      downloadBytes(bytes, `Extracted-${splitFile.name}`);
      toast.success(`Extracted ${indices.length} page(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Split failed');
    } finally {
      setBusy(false);
    }
  }

  // Handlers — 3. Watermark PDF
  async function runWatermarkPdf() {
    if (!wmFile) {
      toast.error('Upload a PDF file first');
      return;
    }
    setBusy(true);
    try {
      const doc = await PDFDocument.load(await wmFile.arrayBuffer(), { ignoreEncryption: true });
      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      const [r, g, b] = hexToRgbTuple(wmColor);
      const label = wmText.trim() || 'BETTERWAY MORTGAGE — CONFIDENTIAL';
      for (const page of doc.getPages()) {
        const { width, height } = page.getSize();
        const textWidth = font.widthOfTextAtSize(label, wmFontSize);
        page.drawText(label, {
          x: Math.max(24, (width - textWidth * 0.72) / 2),
          y: height * 0.42,
          size: wmFontSize,
          font,
          color: rgb(r, g, b),
          opacity: wmOpacity,
          rotate: degrees(wmAngle),
        });
      }
      markCompanyPdf(doc);
      const bytes = await doc.save();
      downloadBytes(bytes, `Watermarked-${wmFile.name}`);
      toast.success('Diagonal watermark applied to all pages');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Watermark failed');
    } finally {
      setBusy(false);
    }
  }

  // Handlers — 4. Images to A4 PDF
  function handleAddImages(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const added = files.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setImgItems((prev) => [...prev, ...added]);
    e.target.value = '';
  }

  function moveImg(idx: number, dir: -1 | 1) {
    setImgItems((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  async function runImagesToPdf() {
    if (!imgItems.length) {
      toast.error('Upload at least one PNG or JPEG image');
      return;
    }
    setBusy(true);
    try {
      const pdf = await PDFDocument.create();
      const A4_W = 595.28;
      const A4_H = 841.89;
      const MARGIN = 36;
      const maxW = A4_W - MARGIN * 2;
      const maxH = A4_H - MARGIN * 2;

      for (const item of imgItems) {
        const bytes = await item.file.arrayBuffer();
        const isPng = item.file.type === 'image/png' || item.file.name.toLowerCase().endsWith('.png');
        const embedded = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        const page = pdf.addPage([A4_W, A4_H]);
        page.drawImage(embedded, {
          x: (A4_W - drawW) / 2,
          y: (A4_H - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
      markCompanyPdf(pdf);
      const bytes = await pdf.save();
      downloadBytes(bytes, `Betterway-Images-A4-${Date.now()}.pdf`);
      toast.success(`Converted ${imgItems.length} image(s) to A4 PDF`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image conversion failed (use PNG/JPEG)');
    } finally {
      setBusy(false);
    }
  }

  // Handlers — 5. OCR Scanner (tesseract.js dynamic import)
  async function runOcrScan() {
    if (!ocrFile) {
      toast.error('Upload an Emirates ID, Salary Certificate, Bank Statement, or Passport image');
      return;
    }
    setBusy(true);
    setOcrProgress(5);
    setOcrStatus('Getting ready…');
    try {
      const { createWorker } = await import('tesseract.js');
      // The reader and its language file come from our own server; the picture never leaves this device.
      const worker = await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        workerBlobURL: false,
        corePath: '/ocr/core.wasm.js',
        langPath: '/ocr',
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status) setOcrStatus(m.status === 'recognizing text' ? 'Reading the text…' : 'Getting ready…');
          if (typeof m.progress === 'number') setOcrProgress(Math.round(m.progress * 100));
        },
      });
      const res = await worker.recognize(ocrFile);
      await worker.terminate();
      setOcrText(res.data.text || '');
      setOcrProgress(100);
      setOcrStatus('OCR Extraction Complete');
      toast.success('Document OCR text extracted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'OCR scanning failed');
      setOcrStatus('OCR error');
    } finally {
      setBusy(false);
    }
  }

  const uaeFields = extractUaeRegexFields(ocrText);

  const tabs: Array<{ id: ToolTab; label: string; icon: React.ReactNode }> = [
    { id: 'merge', label: 'Merge PDFs', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'split', label: 'Split / Extract', icon: <Scissors className="w-3.5 h-3.5" /> },
    { id: 'watermark', label: 'Watermark PDF', icon: <Stamp className="w-3.5 h-3.5" /> },
    { id: 'img2pdf', label: 'Images to A4 PDF', icon: <ImageIcon className="w-3.5 h-3.5" /> },
    { id: 'ocr', label: 'Document OCR Scanner', icon: <ScanText className="w-3.5 h-3.5" /> },
    { id: 'dld', label: 'DLD & Closing Costs', icon: <Calculator className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Documents"
        title="PDF, image and closing-cost tools"
        subtitle="Merge, split and stamp PDFs, turn photos into a PDF, read text from a picture, and estimate closing costs. Your files stay on this device."
      />

      {/* 6-Tab Switcher */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`doctool-tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition ${
              tab === t.id
                ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:border-[#0E6954]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: MERGE PDFs */}
      {tab === 'merge' && (
        <SectionCard
          title="Merge Multiple PDFs"
          subtitle="Combine Passport, EID, 6M Bank Statements & Salary Certificates into a single bank-ready packet"
          actions={
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white text-xs font-semibold cursor-pointer">
              <FilePlus2 className="w-3.5 h-3.5" />
              Add PDF Files
              <input type="file" accept="application/pdf" multiple className="hidden" onChange={handleAddMergePdfs} />
            </label>
          }
        >
          <div className="space-y-3 text-xs">
            {mergeItems.length === 0 ? (
              <div className="p-8 rounded-2xl border-2 border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] text-center text-[var(--bwos-muted,#516075)]">
                Upload 2 or more PDF files above to reorder and merge them. The files stay on this device.
              </div>
            ) : (
              <div className="space-y-2">
                {mergeItems.map((m, idx) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        {idx + 1}. {m.file.name}
                      </div>
                      <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                        {m.pageCount} page(s) · {(m.file.size / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => moveMerge(idx, -1)} className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer" title="Move Up"><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => moveMerge(idx, 1)} className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer" title="Move Down"><ArrowDown className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setMergeItems((prev) => prev.filter((x) => x.id !== m.id))} className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-600 cursor-pointer" title="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2">
                  <div className="font-semibold text-[#0E6954]">
                    Total combined pages: {mergeItems.reduce((a, b) => a + b.pageCount, 0)}
                  </div>
                  <ActionButton variant="primary" loading={busy} icon={<Download className="w-4 h-4" />} onClick={runMergePdfs}>
                    Download Merged PDF
                  </ActionButton>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 2: SPLIT / EXTRACT PAGES */}
      {tab === 'split' && (
        <SectionCard title="Split / Extract PDF Pages" subtitle="Extract specific pages (e.g., 1-3, 5) into a clean standalone PDF">
          <div className="space-y-4 text-xs">
            <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] cursor-pointer hover:border-[#0E6954]">
              <Upload className="w-6 h-6 text-[#0E6954] mb-1.5" />
              <span className="font-bold">{splitFile ? `${splitFile.name} (${splitTotalPages} pages)` : 'Click to choose a PDF file'}</span>
              <input type="file" accept="application/pdf" className="hidden" onChange={handleSelectSplitPdf} />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Page Ranges (comma-separated, e.g., 1-3, 5)</label>
                <input
                  value={splitRanges}
                  onChange={(e) => setSplitRanges(e.target.value)}
                  placeholder="1-3, 5"
                  className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <ActionButton variant="primary" loading={busy} disabled={!splitFile} icon={<Scissors className="w-4 h-4" />} onClick={runSplitPdf}>
                Extract & Download PDF
              </ActionButton>
            </div>
          </div>
        </SectionCard>
      )}

      {/* TAB 3: DIAGONAL WATERMARK PDF */}
      {tab === 'watermark' && (
        <SectionCard title="Diagonal Watermark PDF" subtitle="Stamp Betterway security & confidentiality watermarks across every page">
          <div className="space-y-4 text-xs">
            <label className="flex flex-col items-center justify-center p-5 rounded-2xl border-2 border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] cursor-pointer hover:border-[#0E6954]">
              <Stamp className="w-6 h-6 text-[#0E6954] mb-1" />
              <span className="font-bold">{wmFile ? wmFile.name : 'Choose PDF to Watermark'}</span>
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setWmFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Watermark Text</label>
                <input
                  value={wmText}
                  onChange={(e) => setWmText(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Opacity ({Math.round(wmOpacity * 100)}%)</label>
                <input
                  type="range"
                  min={0.05}
                  max={0.65}
                  step={0.01}
                  value={wmOpacity}
                  onChange={(e) => setWmOpacity(Number(e.target.value))}
                  className="w-full accent-[#0E6954] mt-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Color</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="h-10 w-12 rounded-lg cursor-pointer" />
                  <span className="font-mono">{wmColor}</span>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Font Size ({wmFontSize}pt)</label>
                <input
                  type="number"
                  min={14}
                  max={72}
                  value={wmFontSize}
                  onChange={(e) => setWmFontSize(Number(e.target.value) || 34)}
                  className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Diagonal Angle ({wmAngle}°)</label>
                <input
                  type="number"
                  min={-90}
                  max={90}
                  value={wmAngle}
                  onChange={(e) => setWmAngle(Number(e.target.value) || 40)}
                  className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div className="sm:col-span-2 flex items-end">
                <ActionButton variant="primary" loading={busy} disabled={!wmFile} icon={<Download className="w-4 h-4" />} onClick={runWatermarkPdf}>
                  Apply Watermark & Download PDF
                </ActionButton>
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* TAB 4: IMAGES TO A4 PDF */}
      {tab === 'img2pdf' && (
        <SectionCard
          title="Images to A4 PDF Converter"
          subtitle="Convert WhatsApp photos of Emirates ID, Passports & Cheques into crisp A4-fitted PDF packets"
          actions={
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white text-xs font-semibold cursor-pointer">
              <ImageIcon className="w-3.5 h-3.5" />
              Add PNG / JPEG
              <input type="file" accept="image/png,image/jpeg" multiple className="hidden" onChange={handleAddImages} />
            </label>
          }
        >
          <div className="space-y-3 text-xs">
            {imgItems.length === 0 ? (
              <div className="p-8 rounded-2xl border-2 border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] text-center text-[var(--bwos-muted,#516075)]">
                Add one or more PNG/JPEG photos to reorder and export as an A4 PDF with clean margins.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {imgItems.map((img, idx) => (
                    <div key={img.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2">
                      <img src={img.previewUrl} alt={img.file.name} className="w-full h-36 object-contain rounded-lg bg-white" />
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold truncate">{idx + 1}. {img.file.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button type="button" onClick={() => moveImg(idx, -1)} className="p-1 rounded hover:bg-black/10 cursor-pointer"><ArrowUp className="w-3.5 h-3.5" /></button>
                          <button type="button" onClick={() => moveImg(idx, 1)} className="p-1 rounded hover:bg-black/10 cursor-pointer"><ArrowDown className="w-3.5 h-3.5" /></button>
                          <button type="button" onClick={() => setImgItems((p) => p.filter((x) => x.id !== img.id))} className="p-1 rounded hover:bg-rose-500/15 text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end">
                  <ActionButton variant="primary" loading={busy} icon={<Download className="w-4 h-4" />} onClick={runImagesToPdf}>
                    Generate A4 PDF ({imgItems.length} pages)
                  </ActionButton>
                </div>
              </>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 5: READ TEXT FROM A PICTURE */}
      {tab === 'ocr' && (
        <SectionCard
          title="Read text from a picture"
          subtitle="Emirates ID, salary certificate, bank statement or passport: finds the ID number, IBAN, amounts, email and phone. The picture stays on this device."
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[var(--bwos-border,rgba(7,14,26,0.18))] cursor-pointer hover:border-[#0E6954]">
                <ScanText className="w-6 h-6 text-[#0E6954] mb-1.5" />
                <span className="font-bold">{ocrFile ? ocrFile.name : 'Upload Emirates ID / Salary Cert / Statement Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setOcrFile(f);
                      setOcrPreview(URL.createObjectURL(f));
                      setOcrProgress(0);
                      setOcrStatus('');
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              {ocrPreview && (
                <img src={ocrPreview} alt="OCR Preview" className="w-full max-h-56 object-contain rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-white" />
              )}
              {(busy || ocrProgress > 0) && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold">
                    <span>{ocrStatus || 'Processing…'}</span>
                    <span className="font-mono">{ocrProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                    <div className="h-full bg-[#0E6954] transition-all" style={{ width: `${ocrProgress}%` }} />
                  </div>
                </div>
              )}
              <ActionButton variant="primary" loading={busy} disabled={!ocrFile} icon={<ScanText className="w-4 h-4" />} onClick={runOcrScan}>
                Run Local OCR Scan
              </ActionButton>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="text-[10.5px] font-bold uppercase text-[#0E6954]">Emirates ID (784-)</div>
                  <div className="font-mono mt-0.5">{uaeFields.emiratesIds.join(', ') || '—'}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="text-[10.5px] font-bold uppercase text-[#0E6954]">UAE IBAN (AE...)</div>
                  <div className="font-mono mt-0.5 break-all">{uaeFields.ibans.join(', ') || '—'}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="text-[10.5px] font-bold uppercase text-[#0E6954]">AED Amounts</div>
                  <div className="font-mono mt-0.5">{uaeFields.aedAmounts.join(', ') || '—'}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="text-[10.5px] font-bold uppercase text-[#0E6954]">Email &amp; UAE Phone</div>
                  <div className="font-mono mt-0.5 break-all">
                    {[...uaeFields.emails, ...uaeFields.phones].join(' · ') || '—'}
                  </div>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">Text found (you can edit it)</label>
                  {ocrText && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(ocrText).catch(() => undefined);
                        toast.success('Text copied');
                      }}
                      className="inline-flex items-center gap-1 text-[#0E6954] font-semibold cursor-pointer hover:underline"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  )}
                </div>
                <textarea
                  rows={8}
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  placeholder="The text will appear here. You can also paste text to pick out the ID number, IBAN and amounts."
                  className="w-full p-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* TAB 6: QUICK DLD & CLOSING COST ESTIMATOR */}
      {tab === 'dld' && (
        <SectionCard title="Emirate Transfer & Closing Breakdown" actions={<FileCheck2 className="w-4 h-4 text-[#0E6954]" />}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs mb-4">
            <div>
              <label className="block font-semibold mb-1">Emirate Land Department</label>
              <select
                value={emirate}
                onChange={(e) => setEmirate(e.target.value as UaeEmirate)}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="Dubai (DLD)">Dubai (DLD — 4% + AED 580)</option>
                <option value="Abu Dhabi (ADM)">Abu Dhabi (ADM — 2%)</option>
                <option value="Sharjah (SRERD)">Sharjah (SRERD — 4%)</option>
                <option value="Ras Al Khaimah">Ras Al Khaimah (2%)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Purchase Price (AED)</label>
              <input
                type="number"
                value={propertyValue}
                onChange={(e) => setPropertyValue(e.target.value)}
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mortgage LTV %</label>
              <input
                type="number"
                max={85}
                value={ltvPct}
                onChange={(e) => setLtvPct(e.target.value)}
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Land Dept Transfer Fee</span><strong className="font-mono">{fmtMoney(upfront.landDeptTransferFeeAed)}</strong></div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Mortgage Registration</span><strong className="font-mono">{fmtMoney(upfront.mortgageRegFeeAed)}</strong></div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Trustee Office (incl. VAT)</span><strong className="font-mono">{fmtMoney(upfront.trusteeFeeAed)}</strong></div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Bank Processing + Val</span><strong className="font-mono">{fmtMoney(upfront.bankProcessingFeeAed + upfront.valuationInclVatAed)}</strong></div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Agency Fee (2% + VAT)</span><strong className="font-mono">{fmtMoney(upfront.agencyFeeInclVatAed)}</strong></div>
            <div className="p-3 rounded-xl bg-[#0E6954] text-white flex justify-between"><span>Net Upfront Cash Needed</span><strong className="font-mono">{fmtMoney(upfront.netUpfrontCashAed)}</strong></div>
          </div>
          <div className="mt-3 text-[11px] text-[var(--bwos-muted,#516075)]">
            Dubai Standard DLD Estimate (excl. broker agency fee): {fmtMoney(dldOnly.total - dldOnly.agencyFee)} across {fmtMoney(loan)} mortgage principal.
          </div>
        </SectionCard>
      )}
    </div>
  );
}
