// 📁 frontend/src/utils/pdfReport.js
// Shared na disenyo ng PDF exports (jsPDF, A4 portrait, mm).
// Ginagamit ng student Results page at ng admin Student Monitor report para
// iisa ang itsura: navy header na may "EduAssess" brand, stat boxes,
// tables na may zebra rows, progress bars at footer na may page numbers.
import { jsPDF } from 'jspdf';

export const BRAND = 'EduAssess';

// Kulay (RGB) — tugma sa app (navy sidebar, green/amber/red status)
export const C = {
  navy:    [22, 48, 95],
  navyDk:  [15, 30, 64],
  ink:     [28, 25, 23],
  sub:     [92, 98, 112],
  muted:   [140, 146, 158],
  line:    [226, 229, 236],
  tint:    [246, 247, 250],
  white:   [255, 255, 255],
  green:   [22, 163, 74],
  greenBg: [232, 247, 238],
  amber:   [217, 119, 6],
  amberBg: [254, 243, 224],
  red:     [220, 38, 38],
  redBg:   [253, 236, 236],
  blue:    [37, 99, 235],
  blueBg:  [234, 240, 255],
  purple:  [147, 51, 234],
  purpleBg:[244, 236, 255],
};

const PAGE_W = 210;
const PAGE_H = 297;
export const M = 16;                 // page margin
export const CONTENT_W = PAGE_W - M * 2;
const FOOTER_Y = PAGE_H - 12;
const BOTTOM = PAGE_H - 22;          // huling y bago mag-page break

const fill = (doc, c) => doc.setFillColor(c[0], c[1], c[2]);
const stroke = (doc, c) => doc.setDrawColor(c[0], c[1], c[2]);
const color = (doc, c) => doc.setTextColor(c[0], c[1], c[2]);
const font = (doc, style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };

export const toneFor = (pct, pass = 75) =>
  pct >= 80 ? { fg: C.green, bg: C.greenBg }
    : pct >= pass ? { fg: C.amber, bg: C.amberBg }
      : { fg: C.red, bg: C.redBg };

export const longDate = (d = new Date()) =>
  d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

// ── Logo (public/eduassess-logo.svg) ────────────────────────────────────────
// Hindi kaya ng jsPDF ang SVG, kaya ginagawa itong PNG sa canvas (256px, malinaw
// kahit i-zoom). Naka-cache pagkatapos ng unang export.
const LOGO_URL = '/eduassess-logo.svg';
let logoCache = null;

export async function loadLogo() {
  if (logoCache) return logoCache;
  if (typeof document === 'undefined') return null; // hal. Node preview
  try {
    const img = new Image();
    img.src = LOGO_URL;
    await img.decode();
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    cv.getContext('2d').drawImage(img, 0, 0, size, size);
    logoCache = cv.toDataURL('image/png');
  } catch (err) {
    console.warn('PDF logo could not be loaded; using text mark.', err);
    logoCache = null;
  }
  return logoCache;
}

/**
 * Gumawa ng bagong PDF na may branded header.
 * Ibinabalik ang ctx — ctx.doc ang jsPDF, ctx.y ang kasalukuyang vertical position.
 * `logo`: PNG data URL galing sa loadLogo() (optional; may fallback na "E" mark).
 */
export function createReport({ title, subtitle, meta = [], logo = null }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setProperties({ title: `${BRAND} — ${title}`, creator: BRAND, author: BRAND });
  const ctx = { doc, y: 0, title };

  drawHeader(ctx, { title, subtitle, meta, logo });
  return ctx;
}

function drawHeader(ctx, { title, subtitle, meta, logo }) {
  const { doc } = ctx;
  const h = 38;

  // Navy band + manipis na accent stripe
  fill(doc, C.navy);
  doc.rect(0, 0, PAGE_W, h, 'F');
  fill(doc, C.navyDk);
  doc.rect(0, h, PAGE_W, 1.6, 'F');

  // Logo: puting rounded tile + Graduation Cap Checklist icon
  fill(doc, C.white);
  doc.roundedRect(M, 10, 16, 16, 3.2, 3.2, 'F');
  if (logo) {
    doc.addImage(logo, 'PNG', M + 1.3, 11.3, 13.4, 13.4, 'eduassess-logo', 'FAST');
  } else {
    font(doc, 'bold', 13);
    color(doc, C.navy);
    doc.text('E', M + 8, 20.6, { align: 'center' });
  }

  // Brand
  font(doc, 'bold', 18);
  color(doc, C.white);
  doc.text(BRAND, M + 21, 18.5);
  font(doc, 'normal', 8.5);
  doc.setTextColor(200, 212, 235);
  doc.text('LET Reviewer & Assessment Platform', M + 21, 24);

  // Document title (kanan)
  font(doc, 'bold', 12);
  color(doc, C.white);
  doc.text(title, PAGE_W - M, 17.5, { align: 'right' });
  font(doc, 'normal', 8.5);
  doc.setTextColor(200, 212, 235);
  doc.text(subtitle || `Generated ${longDate()}`, PAGE_W - M, 23.5, { align: 'right' });

  ctx.y = h + 10;

  // Meta row (hal. Student / Department / Exam)
  if (meta.length) {
    const colW = CONTENT_W / meta.length;
    fill(doc, C.tint);
    stroke(doc, C.line);
    doc.roundedRect(M, ctx.y, CONTENT_W, 16, 2.5, 2.5, 'FD');
    meta.forEach(([label, value], i) => {
      const x = M + 5 + colW * i;
      font(doc, 'bold', 7);
      color(doc, C.muted);
      doc.text(String(label).toUpperCase(), x, ctx.y + 6);
      font(doc, 'bold', 9.5);
      color(doc, C.ink);
      const v = doc.splitTextToSize(String(value ?? '—'), colW - 8)[0];
      doc.text(v, x, ctx.y + 11.8);
    });
    ctx.y += 24;
  }
}

/** Page break kung hindi na kasya ang `need` mm. */
export function ensure(ctx, need) {
  if (ctx.y + need <= BOTTOM) return false;
  ctx.doc.addPage();
  ctx.y = 20;
  return true;
}

/** Section title na may maliit na accent bar. */
export function section(ctx, text, hint) {
  ensure(ctx, 18);
  const { doc } = ctx;
  fill(doc, C.navy);
  doc.roundedRect(M, ctx.y - 3.6, 1.6, 5, 0.8, 0.8, 'F');
  font(doc, 'bold', 11.5);
  color(doc, C.ink);
  doc.text(text, M + 4.5, ctx.y);
  if (hint) {
    font(doc, 'normal', 8);
    color(doc, C.muted);
    doc.text(hint, PAGE_W - M, ctx.y, { align: 'right' });
  }
  ctx.y += 6;
}

/**
 * Row ng stat boxes.
 * items: [{ label, value, sub?, tone?: {fg,bg} }]
 */
export function statBoxes(ctx, items) {
  ensure(ctx, 28);
  const { doc } = ctx;
  const gap = 4;
  const w = (CONTENT_W - gap * (items.length - 1)) / items.length;
  const h = 22;
  items.forEach((it, i) => {
    const x = M + i * (w + gap);
    const tone = it.tone;
    fill(doc, tone ? tone.bg : C.white);
    stroke(doc, tone ? tone.bg : C.line);
    doc.roundedRect(x, ctx.y, w, h, 2.5, 2.5, 'FD');
    font(doc, 'bold', 7);
    color(doc, tone ? tone.fg : C.muted);
    doc.text(String(it.label).toUpperCase(), x + 4, ctx.y + 6);
    font(doc, 'bold', 15);
    color(doc, tone ? tone.fg : C.ink);
    doc.text(String(it.value), x + 4, ctx.y + 14);
    if (it.sub) {
      font(doc, 'normal', 7.5);
      color(doc, tone ? tone.fg : C.sub);
      doc.text(doc.splitTextToSize(String(it.sub), w - 8)[0], x + 4, ctx.y + 19);
    }
  });
  ctx.y += h + 8;
}

/** Banner (hal. PASSED / NOT YET) na may kulay. */
export function banner(ctx, { title, text, tone }) {
  const { doc } = ctx;
  font(doc, 'normal', 9);
  const lines = text ? doc.splitTextToSize(text, CONTENT_W - 12) : [];
  const h = 11 + lines.length * 4.4;
  ensure(ctx, h + 6);
  fill(doc, tone.bg);
  doc.roundedRect(M, ctx.y, CONTENT_W, h, 2.5, 2.5, 'F');
  fill(doc, tone.fg);
  doc.roundedRect(M, ctx.y, 2.2, h, 1, 1, 'F');
  font(doc, 'bold', 11);
  color(doc, tone.fg);
  doc.text(title, M + 6, ctx.y + 7);
  if (lines.length) {
    font(doc, 'normal', 9);
    color(doc, C.sub);
    doc.text(lines, M + 6, ctx.y + 12);
  }
  ctx.y += h + 8;
}

/**
 * Table na may header, zebra rows at optional progress bar column.
 * columns: [{ header, width (mm), align?: 'left'|'right'|'center', bar?: true }]
 * rows:    array ng arrays; kapag bar column, ang value ay { pct, tone }
 */
export function table(ctx, columns, rows, { empty = 'No data available.' } = {}) {
  const { doc } = ctx;
  const rowPad = 3.2;
  const lineH = 4.2;

  const drawHead = () => {
    fill(doc, C.navy);
    doc.roundedRect(M, ctx.y, CONTENT_W, 8, 1.8, 1.8, 'F');
    font(doc, 'bold', 7.5);
    color(doc, C.white);
    let x = M;
    columns.forEach((col) => {
      const tx = col.align === 'right' ? x + col.width - 3 : col.align === 'center' ? x + col.width / 2 : x + 3;
      doc.text(String(col.header).toUpperCase(), tx, ctx.y + 5.3, { align: col.align || 'left' });
      x += col.width;
    });
    ctx.y += 8;
  };

  ensure(ctx, 18);
  drawHead();

  if (!rows.length) {
    stroke(doc, C.line);
    doc.rect(M, ctx.y, CONTENT_W, 11);
    font(doc, 'italic', 9);
    color(doc, C.muted);
    doc.text(empty, M + CONTENT_W / 2, ctx.y + 7, { align: 'center' });
    ctx.y += 17;
    return;
  }

  rows.forEach((row, ri) => {
    font(doc, 'normal', 9);
    const cellLines = columns.map((col, ci) =>
      col.bar ? [''] : doc.splitTextToSize(String(row[ci] ?? '—'), col.width - 6));
    const h = Math.max(...cellLines.map((l) => l.length)) * lineH + rowPad * 2 - 1;

    if (ensure(ctx, h)) drawHead();

    if (ri % 2 === 1) {
      fill(doc, C.tint);
      doc.rect(M, ctx.y, CONTENT_W, h, 'F');
    }
    stroke(doc, C.line);
    doc.line(M, ctx.y + h, M + CONTENT_W, ctx.y + h);

    let x = M;
    columns.forEach((col, ci) => {
      const v = row[ci];
      if (col.bar && v && typeof v === 'object') {
        const bw = col.width - 6;
        const by = ctx.y + h / 2 - 1.4;
        fill(doc, C.line);
        doc.roundedRect(x + 3, by, bw, 2.8, 1.4, 1.4, 'F');
        const pw = Math.max(0, Math.min(100, v.pct)) / 100 * bw;
        if (pw > 0) {
          fill(doc, v.tone.fg);
          doc.roundedRect(x + 3, by, Math.max(pw, 2.8), 2.8, 1.4, 1.4, 'F');
        }
      } else {
        const style = col.bold ? 'bold' : 'normal';
        font(doc, style, 9);
        const tc = col.toneOf ? col.toneOf(row) : null;
        color(doc, tc || (ci === 0 ? C.ink : C.sub));
        const tx = col.align === 'right' ? x + col.width - 3 : col.align === 'center' ? x + col.width / 2 : x + 3;
        doc.text(cellLines[ci], tx, ctx.y + rowPad + 3, { align: col.align || 'left' });
      }
      x += col.width;
    });
    ctx.y += h;
  });
  ctx.y += 8;
}

/** Maliit na paragraph (notes). */
export function note(ctx, text) {
  const { doc } = ctx;
  font(doc, 'normal', 8);
  const lines = doc.splitTextToSize(text, CONTENT_W);
  ensure(ctx, lines.length * 4 + 4);
  color(doc, C.muted);
  doc.text(lines, M, ctx.y);
  ctx.y += lines.length * 4 + 4;
}

/** Footer sa bawat page + save. */
export function finish(ctx, filename) {
  const { doc } = ctx;
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    stroke(doc, C.line);
    doc.line(M, FOOTER_Y - 5, PAGE_W - M, FOOTER_Y - 5);
    font(doc, 'normal', 7.5);
    color(doc, C.muted);
    doc.text(`${BRAND} · ${ctx.title} · Generated ${longDate()}`, M, FOOTER_Y);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, FOOTER_Y, { align: 'right' });
  }
  doc.save(filename);
}
