// PDF editor for bank forms: the pages are shown as they print, and text, images (photos, signatures, stamps)
// and white-out boxes are placed on top, moved and resized. Saving writes them into the PDF itself.
import React, { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { markCompanyPdf } from '../../../shared/pdf-company';
import { Download, Eraser, ImagePlus, Paperclip, Trash2, Type } from 'lucide-react';
import { ActionButton } from '../../ui/kit';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const SCALE = 1.4;

type Item = {
  id: string;
  page: number;
  kind: 'text' | 'image' | 'whiteout';
  // PDF points, measured from the page's top-left corner.
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  size?: number;
  color?: string;
  dataUrl?: string;
};

type PageInfo = { width: number; height: number };

const uid = () => Math.random().toString(36).slice(2, 10);
const hexRgb = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/** Any picture (or text a standard PDF font cannot write, e.g. Arabic) becomes a PNG to embed. */
async function toPngBytes(dataUrl: string): Promise<Uint8Array> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return new Uint8Array(await (await fetch(c.toDataURL('image/png'))).arrayBuffer());
}

function textToPng(item: Item): string {
  const k = 3;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(item.w * k));
  c.height = Math.max(1, Math.ceil(item.h * k));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = item.color || '#000000';
  ctx.font = `${(item.size || 11) * k}px sans-serif`;
  ctx.textBaseline = 'top';
  (item.text || '').split('\n').forEach((line, i) => ctx.fillText(line, 0, i * (item.size || 11) * 1.2 * k));
  return c.toDataURL('image/png');
}

export async function buildEditedPdf(bytes: ArrayBuffer, items: Item[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  for (const it of items) {
    const page = pages[it.page];
    if (!page) continue;
    // shortcut: assumes unrotated pages; rotated scans need the rotation applied to x/y.
    const H = page.getHeight();
    if (it.kind === 'whiteout') {
      page.drawRectangle({ x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, color: rgb(1, 1, 1) });
    } else if (it.kind === 'image' && it.dataUrl) {
      const png = await doc.embedPng(await toPngBytes(it.dataUrl));
      page.drawImage(png, { x: it.x, y: H - it.y - it.h, width: it.w, height: it.h });
    } else if (it.kind === 'text' && it.text) {
      const size = it.size || 11;
      try {
        it.text.split('\n').forEach((line, i) =>
          page.drawText(line, { x: it.x, y: H - it.y - size * (i + 1) * 1.2 + size * 0.25, size, font, color: hexRgb(it.color || '#000000') }),
        );
      } catch {
        const png = await doc.embedPng(await toPngBytes(textToPng(it)));
        page.drawImage(png, { x: it.x, y: H - it.y - it.h, width: it.w, height: it.h });
      }
    }
  }
  markCompanyPdf(doc);
  return doc.save();
}

export function PdfFormEditor({
  bytes,
  fileName,
  onSaveToCase,
}: {
  bytes: ArrayBuffer;
  fileName: string;
  onSaveToCase?: (pdf: Uint8Array, name: string) => Promise<void>;
}) {
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [tool, setTool] = useState<Item['kind'] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canvases = useRef<Array<HTMLCanvasElement | null>>([]);
  const pendingImage = useRef<string | null>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setItems([]);
    setError('');
    (async () => {
      // pdf.js takes ownership of the buffer it is given, so it gets a copy.
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
      const infos: PageInfo[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const vp = (await doc.getPage(p)).getViewport({ scale: 1 });
        infos.push({ width: vp.width, height: vp.height });
      }
      if (cancelled) return;
      setPages(infos);
      requestAnimationFrame(async () => {
        for (let p = 1; p <= doc.numPages; p++) {
          const c = canvases.current[p - 1];
          if (!c || cancelled) continue;
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: SCALE * (window.devicePixelRatio || 1) });
          c.width = vp.width;
          c.height = vp.height;
          await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
        }
      });
    })().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [bytes]);

  const update = (id: string, patch: Partial<Item>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const selected = items.find((i) => i.id === sel) || null;

  function placeAt(page: number, e: React.MouseEvent<HTMLDivElement>) {
    if (!tool) {
      setSel(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / SCALE;
    const y = (e.clientY - r.top) / SCALE;
    const base = { id: uid(), page, x, y };
    let it: Item;
    if (tool === 'text') it = { ...base, kind: 'text', w: 160, h: 18, text: 'Text', size: 11, color: '#0a1a3a' };
    else if (tool === 'whiteout') it = { ...base, kind: 'whiteout', w: 120, h: 18 };
    else {
      if (!pendingImage.current) return;
      it = { ...base, kind: 'image', w: 120, h: 60, dataUrl: pendingImage.current };
      pendingImage.current = null;
    }
    setItems((prev) => [...prev, it]);
    setSel(it.id);
    setTool(null);
  }

  function onPointerDown(e: React.PointerEvent, it: Item, mode: 'move' | 'resize') {
    e.stopPropagation();
    setSel(it.id);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: it.id, mode, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h };
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / SCALE;
    const dy = (e.clientY - d.sy) / SCALE;
    if (d.mode === 'move') update(d.id, { x: d.ox + dx, y: d.oy + dy });
    else update(d.id, { w: Math.max(8, d.ow + dx), h: Math.max(6, d.oh + dy) });
  }

  function pickImage(f: File | undefined) {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      pendingImage.current = String(reader.result);
      setTool('image');
    };
    reader.readAsDataURL(f);
  }

  async function save(kind: 'download' | 'case') {
    setBusy(true);
    try {
      const pdf = await buildEditedPdf(bytes, items);
      const name = fileName.replace(/\.pdf$/i, '') + ' (filled).pdf';
      if (kind === 'case' && onSaveToCase) await onSaveToCase(pdf, name);
      else {
        const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 15000);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const toolBtn = (k: Item['kind'], icon: React.ReactNode, label: string, onClick?: () => void) => (
    <button
      type="button"
      onClick={onClick ?? (() => setTool(tool === k ? null : k))}
      className={`h-8 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border ${tool === k ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'bg-white border-black/10'}`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 p-2 rounded-xl bg-[var(--bwos-surface,#fff)] border border-black/10 shadow-sm">
        {toolBtn('text', <Type className="w-3.5 h-3.5" />, 'Add text')}
        {toolBtn('image', <ImagePlus className="w-3.5 h-3.5" />, 'Add image / signature', () => imgInput.current?.click())}
        {toolBtn('whiteout', <Eraser className="w-3.5 h-3.5" />, 'White-out')}
        <input ref={imgInput} type="file" accept="image/*" hidden onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ''; }} />
        {tool && <span className="text-[11px] text-[#0E6954] font-semibold">Click on the page to place it</span>}
        {selected && (
          <div className="flex items-center gap-1.5 ml-2 pl-2 border-l border-black/10 text-[11px]">
            {selected.kind === 'text' && (
              <>
                <input type="number" min={6} max={48} value={selected.size} onChange={(e) => update(selected.id, { size: Number(e.target.value) || 11 })} className="h-7 w-14 rounded-md border border-black/10 px-1" aria-label="Font size" />
                <input type="color" value={selected.color} onChange={(e) => update(selected.id, { color: e.target.value })} className="h-7 w-8" aria-label="Text colour" />
              </>
            )}
            <button type="button" onClick={() => { setItems((p) => p.filter((i) => i.id !== selected.id)); setSel(null); }} className="h-7 px-2 rounded-md text-red-700 hover:bg-red-50 flex items-center gap-1">
              <Trash2 className="w-3.5 h-3.5" /> Remove
            </button>
          </div>
        )}
        <div className="ml-auto flex gap-2">
          {onSaveToCase && (
            <ActionButton size="sm" variant="secondary" icon={<Paperclip className="w-3.5 h-3.5" />} onClick={() => void save('case')} disabled={busy}>
              Save to case
            </ActionButton>
          )}
          <ActionButton size="sm" variant="primary" icon={<Download className="w-3.5 h-3.5" />} onClick={() => void save('download')} disabled={busy}>
            {busy ? 'Saving…' : 'Download PDF'}
          </ActionButton>
        </div>
      </div>
      {error && <div className="p-2 rounded-lg bg-red-50 text-red-800 text-xs">{error}</div>}

      <div className="flex flex-col items-center gap-4 bg-slate-100 p-4 rounded-xl overflow-auto" onPointerMove={onPointerMove} onPointerUp={() => (drag.current = null)}>
        {pages.map((pg, i) => (
          <div
            key={i}
            className={`relative bg-white shadow ${tool ? 'cursor-crosshair' : ''}`}
            style={{ width: pg.width * SCALE, height: pg.height * SCALE }}
            onClick={(e) => placeAt(i, e)}
          >
            <canvas ref={(el) => { canvases.current[i] = el; }} style={{ width: '100%', height: '100%' }} />
            {items.filter((it) => it.page === i).map((it) => (
              <div
                key={it.id}
                onPointerDown={(e) => onPointerDown(e, it, 'move')}
                onClick={(e) => e.stopPropagation()}
                className={`absolute cursor-move ${sel === it.id ? 'outline outline-2 outline-[#0E6954]' : 'hover:outline hover:outline-1 hover:outline-[#0E6954]/50'} ${it.kind === 'whiteout' ? 'bg-white' : ''}`}
                style={{ left: it.x * SCALE, top: it.y * SCALE, width: it.w * SCALE, height: it.h * SCALE }}
              >
                {it.kind === 'image' && <img src={it.dataUrl} alt="" className="w-full h-full object-fill pointer-events-none" draggable={false} />}
                {it.kind === 'text' && (
                  <textarea
                    value={it.text}
                    onChange={(e) => update(it.id, { text: e.target.value })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onFocus={() => setSel(it.id)}
                    className="w-full h-full resize-none bg-transparent border-0 p-0 outline-none leading-[1.2] overflow-hidden"
                    style={{ fontSize: (it.size || 11) * SCALE, color: it.color, fontFamily: 'Helvetica, Arial, sans-serif' }}
                  />
                )}
                {sel === it.id && it.kind === 'text' && (
                  <span title="Drag to move" onPointerDown={(e) => onPointerDown(e, it, 'move')} className="absolute -left-1.5 -top-1.5 w-3 h-3 bg-[#0E6954] rounded-full cursor-move" />
                )}
                {sel === it.id && (
                  <span onPointerDown={(e) => onPointerDown(e, it, 'resize')} className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-[#0E6954] rounded-sm cursor-nwse-resize" />
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
