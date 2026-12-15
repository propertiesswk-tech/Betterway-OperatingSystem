#!/usr/bin/env python3
"""Builds branded PPTX decks and PDF books from src/shared/academy/mortgage-academy-library.json
into public/academy/library/. Run: python3 scripts/build-academy-library.py
Needs: python-pptx, reportlab."""
import json, os
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/academy/library')
LIB = json.load(open(os.path.join(ROOT, 'src/shared/academy/mortgage-academy-library.json'), encoding='utf-8'))
LOGO = os.path.join(ROOT, 'public/brand/logo-horizontal-dark.png')
NAVY, GOLD, GREEN = RGBColor(0x07, 0x0E, 0x1A), RGBColor(0xD7, 0xB1, 0x58), RGBColor(0x0E, 0x69, 0x54)
os.makedirs(OUT, exist_ok=True)

def deck(d):
    p = Presentation(); p.slide_width, p.slide_height = Inches(13.333), Inches(7.5)
    blank = p.slide_layouts[6]
    def bg(s, c):
        f = s.background.fill; f.solid(); f.fore_color.rgb = c
    def text(s, t, x, y, w, h, size, color, bold=False):
        tf = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)).text_frame
        tf.word_wrap = True; r = tf.paragraphs[0].add_run(); r.text = t
        r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = 'Calibri'
    s = p.slides.add_slide(blank); bg(s, NAVY)
    if os.path.exists(LOGO): s.shapes.add_picture(LOGO, Inches(0.8), Inches(0.7), height=Inches(0.7))
    text(s, d['track'].upper() + ' · ' + d['level'], 0.8, 2.4, 11, 0.5, 16, GOLD, True)
    text(s, d['title'], 0.8, 3.0, 11.5, 1.6, 44, RGBColor(255, 255, 255), True)
    text(s, d['subtitle'], 0.8, 4.7, 11.5, 0.8, 22, RGBColor(0xC9, 0xD3, 0xE0))
    for i, sl in enumerate(d['slides'], 1):
        s = p.slides.add_slide(blank); bg(s, RGBColor(255, 255, 255))
        bar = s.shapes.add_shape(1, 0, 0, Inches(0.25), Inches(7.5)); bar.fill.solid(); bar.fill.fore_color.rgb = GOLD; bar.line.fill.background()
        text(s, sl['title'], 0.9, 0.6, 11.5, 1.0, 34, NAVY, True)
        tf = s.shapes.add_textbox(Inches(0.9), Inches(1.9), Inches(11.5), Inches(4.8)).text_frame; tf.word_wrap = True
        for j, b in enumerate(sl['bullets']):
            para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
            para.space_after = Pt(14); r = para.add_run(); r.text = '•  ' + b
            r.font.size = Pt(24); r.font.color.rgb = RGBColor(0x1F, 0x2A, 0x3A); r.font.name = 'Calibri'
        text(s, f"Betterway Mortgage Academy · {d['title']} · {i}/{len(d['slides'])}", 0.9, 6.9, 11, 0.4, 11, GREEN)
    p.save(os.path.join(OUT, d['id'] + '.pptx'))

pdfmetrics.registerFont(TTFont('DV', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('DVB', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))
C_NAVY, C_GOLD, C_GREEN = colors.HexColor('#070E1A'), colors.HexColor('#D7B158'), colors.HexColor('#0E6954')
H1 = ParagraphStyle('h1', fontName='DVB', fontSize=17, textColor=C_NAVY, spaceBefore=6, spaceAfter=10, leading=22)
BODY = ParagraphStyle('b', fontName='DV', fontSize=10.5, leading=16, spaceAfter=8)
CELL = ParagraphStyle('c', fontName='DV', fontSize=8.5, leading=11)
DISC = 'Rules, fees and bank policies change. Confirm the current CBUAE, DLD and bank requirement before quoting any figure to a client.'

def esc(t): return t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def footer(c, doc):
    c.saveState(); c.setFont('DV', 8); c.setFillColor(C_GREEN)
    c.drawString(20 * mm, 10 * mm, 'Betterway Mortgage Academy'); c.drawRightString(190 * mm, 10 * mm, str(doc.page)); c.restoreState()

def cover(title, sub):
    return [Spacer(1, 70 * mm), Paragraph(esc(title), ParagraphStyle('t', fontName='DVB', fontSize=28, leading=34, textColor=C_NAVY)),
            Spacer(1, 6 * mm), Paragraph(esc(sub), ParagraphStyle('s', fontName='DV', fontSize=14, leading=20, textColor=C_GREEN)),
            Spacer(1, 12 * mm), Paragraph('Betterway Mortgages LLC · Dubai', BODY), Paragraph(esc(DISC), BODY), PageBreak()]

def book(b):
    doc = SimpleDocTemplate(os.path.join(OUT, b['id'] + '.pdf'), pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=18 * mm, title=b['title'], author='Betterway Mortgages')
    st = cover(b['title'], b['subtitle'])
    for ch in b['chapters']:
        st.append(Paragraph(esc(ch['title']), H1))
        st += [Paragraph(esc(p), BODY) for p in ch['paragraphs']]
        st.append(Spacer(1, 6 * mm))
    doc.build(st, onFirstPage=footer, onLaterPages=footer)

def phrasebook():
    doc = SimpleDocTemplate(os.path.join(OUT, 'client-phrasebook.pdf'), pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=18 * mm, bottomMargin=18 * mm, title='Client Phrasebook')
    st = cover('Client Phrasebook', 'English with Arabic, Hindi, Urdu and Russian, in roman letters') + [
        Paragraph('Have a native speaker check any phrase before you send it in writing. Where the form changes with gender, the first form is masculine and the second is feminine.', BODY), Spacer(1, 4 * mm)]
    rows = [[Paragraph(f'<b>{h}</b>', CELL) for h in ['English', 'Arabic', 'Hindi', 'Urdu', 'Russian']]]
    for p in LIB['phrasebook']:
        rows.append([Paragraph(esc(p[k]), CELL) for k in ['en', 'arRoman', 'hiRoman', 'urRoman', 'ru']])
    t = Table(rows, colWidths=[38 * mm] * 5, repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), C_GOLD), ('GRID', (0, 0), (-1, -1), 0.3, colors.grey), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                           ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F5F2E8')])]))
    st.append(t); doc.build(st, onFirstPage=footer, onLaterPages=footer)

for d in LIB['decks']: deck(d)
for b in LIB['books']: book(b)
phrasebook()
print('built', len(os.listdir(OUT)), 'files in', OUT)
