import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDisplayDate, formatMoney, formatNumber } from './format';
import { strings } from '../constants/strings.en';
import {
  containsArabic,
  docTranslations,
  formatDocDate,
  type DocumentLanguage,
} from './docLang';
import type {
  Customer,
  CustomerStatementData,
  DailyReportData,
  Invoice,
  LineItemRecord,
  Order,
  PaymentMethod,
  Quote,
  Settings,
} from '../types/database';

const PRIMARY_RGB: [number, number, number] = [9, 48, 84];
const INK_RGB: [number, number, number] = [11, 11, 14];
const MUTED_RGB: [number, number, number] = [92, 99, 112];
const BORDER_RGB: [number, number, number] = [218, 224, 232];
const TINT_RGB: [number, number, number] = [243, 246, 250];
const DANGER_RGB: [number, number, number] = [180, 35, 24];

const PRIMARY_HEX = '#093054';
const INK_HEX = '#0b0b0e';
const MUTED_HEX = '#5c6370';
const BORDER_HEX = '#dae0e8';
const TINT_HEX = '#f3f6fa';
const DANGER_HEX = '#b42318';

const CANVAS_SCALE = 8;
const A4_W_MM = 210;
const A4_H_MM = 297;
const CANVAS_W = A4_W_MM * CANVAS_SCALE;
const CANVAS_H = A4_H_MM * CANVAS_SCALE;
const CANVAS_MARGIN = 14 * CANVAS_SCALE;
const CANVAS_CONTENT_W = CANVAS_W - CANVAS_MARGIN * 2;
const CANVAS_FOOTER_Y = CANVAS_H - 18 * CANVAS_SCALE;
const RICH_FONT = '"IBM Plex Sans Arabic", "Manrope", "Tahoma", "Arial", sans-serif';

function sanitizePdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2022\u00b7]/g, '|');
}

function normalizeMoney(amount: number | null | undefined, currency: string): string {
  return formatMoney(amount, currency).replace(/[\u00a0\u202f]/g, ' ');
}

function pdfMoney(amount: number | null | undefined, currency: string): string {
  return sanitizePdfText(normalizeMoney(amount, currency));
}

function pdfNumber(value: number | null | undefined, decimals = 0): string {
  return sanitizePdfText(formatNumber(value, decimals));
}

function savePdfBlob(doc: jsPDF, rawFilename: string): void {
  const safeName = rawFilename.trim().replace(/[^\w.-]+/g, '_');
  const filename = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function addPageFooters(doc: jsPDF, footerText?: string | null): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_RGB);
    doc.setLineWidth(0.3);
    const lineY = pageHeight - 16;
    doc.line(14, lineY, pageWidth - 14, lineY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED_RGB);
    if (footerText && footerText.trim()) {
      const firstLine = sanitizePdfText(footerText.trim().split('\n')[0]).slice(0, 90);
      doc.text(firstLine, 14, pageHeight - 10.5);
    }
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 10.5, { align: 'right' });
  }
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const d = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof d.lastAutoTable?.finalY === 'number' ? d.lastAutoTable.finalY : fallbackY;
}

function drawDocumentHeader(
  doc: jsPDF,
  heading: string,
  settings: Settings | null,
  metaRows: { label: string; value: string; bold?: boolean }[]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = 14;
  const rightX = pageWidth - 14;
  let leftY = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...PRIMARY_RGB);
  doc.text(heading.toUpperCase(), leftX, leftY);
  leftY += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...INK_RGB);
  doc.text(sanitizePdfText(settings?.business_name || strings.appName), leftX, leftY);
  leftY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_RGB);

  if (settings?.legal_name) {
    doc.text(sanitizePdfText(settings.legal_name), leftX, leftY);
    leftY += 4.3;
  }
  if (settings?.address) {
    const addrLines = doc.splitTextToSize(sanitizePdfText(settings.address), 95) as string[];
    doc.text(addrLines, leftX, leftY);
    leftY += addrLines.length * 4.2;
  }
  const contactLine = [settings?.phone, settings?.email]
    .filter(Boolean)
    .map((v) => sanitizePdfText(v))
    .join(' | ');
  if (contactLine) {
    doc.text(contactLine, leftX, leftY);
    leftY += 4.3;
  }
  if (settings?.tax_number) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...INK_RGB);
    doc.text(sanitizePdfText(`${strings.sales.trnLabel}: ${settings.tax_number}`), leftX, leftY);
    leftY += 4.5;
  }

  let rightY = 18;
  const metaLabelX = pageWidth - 78;
  for (const row of metaRows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_RGB);
    doc.text(sanitizePdfText(row.label), metaLabelX, rightY);
    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setTextColor(...INK_RGB);
    doc.text(sanitizePdfText(row.value) || '-', rightX, rightY, { align: 'right' });
    rightY += 5.5;
  }

  const bottomY = Math.max(leftY, rightY) + 4;
  doc.setDrawColor(...BORDER_RGB);
  doc.setLineWidth(0.4);
  doc.line(leftX, bottomY, rightX, bottomY);
  return bottomY + 7;
}

function drawTotalsSection(
  doc: jsPDF,
  startY: number,
  leftBlocks: { title: string; body: string; isError?: boolean }[],
  totalRows: { label: string; value: string; isGrand?: boolean; isBold?: boolean }[]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const neededHeight = Math.max(leftBlocks.length * 14, totalRows.length * 7 + 12);
  let y = startY;

  if (y + neededHeight > pageHeight - 24) {
    doc.addPage();
    y = 20;
  }

  let leftY = y;
  for (const blk of leftBlocks) {
    if (!blk.body.trim()) continue;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(blk.isError ? DANGER_RGB : MUTED_RGB));
    doc.text(blk.title.toUpperCase(), 14, leftY);
    leftY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...(blk.isError ? DANGER_RGB : INK_RGB));
    const lines = doc.splitTextToSize(sanitizePdfText(blk.body), 95) as string[];
    doc.text(lines, 14, leftY);
    leftY += lines.length * 4.5 + 4;
  }

  const boxLeft = pageWidth - 88;
  const boxRight = pageWidth - 14;
  let rightY = y;

  for (const row of totalRows) {
    if (row.isGrand) {
      rightY += 1.5;
      doc.setDrawColor(...INK_RGB);
      doc.setLineWidth(0.5);
      doc.line(boxLeft, rightY - 4, boxRight, rightY - 4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...PRIMARY_RGB);
    } else {
      doc.setFont('helvetica', row.isBold ? 'bold' : 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...INK_RGB);
    }
    doc.text(row.label, boxLeft, rightY);
    doc.text(row.value, boxRight, rightY, { align: 'right' });
    rightY += row.isGrand ? 7 : 5.8;
  }

  return Math.max(leftY, rightY);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string
): string[] {
  const clean = (text || '').replace(/[\u00a0\u202f]/g, ' ');
  if (!clean.trim()) return [];
  ctx.font = font;
  const result: string[] = [];
  for (const paragraph of clean.split('\n')) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              result.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) result.push(current);
  }
  return result;
}

async function ensurePdfFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await document.fonts.ready;
    await Promise.allSettled([
      document.fonts.load(`400 28px ${RICH_FONT}`),
      document.fonts.load(`700 28px ${RICH_FONT}`),
    ]);
  } catch {
    // Continue with system fallback fonts if font loading throws
  }
}

interface RichDocSpec {
  lang: DocumentLanguage;
  heading: string;
  settings: Settings | null;
  metaRows: { label: string; value: string; bold?: boolean }[];
  billToTitle: string;
  customerName: string;
  customerLines: string[];
  tableHeaders: [string, string, string, string, string, string];
  tableRows: [string, string, string, string, string, string][];
  sideBlocks: { title: string; body: string; isError?: boolean }[];
  totalRows: { label: string; value: string; isGrand?: boolean; isBold?: boolean }[];
  voidWatermark?: string | null;
  filename: string;
}

async function renderRichDocumentPdf(spec: RichDocSpec): Promise<void> {
  await ensurePdfFontsLoaded();

  const isRtl = spec.lang === 'ar';
  const copy = docTranslations[spec.lang];
  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];

  const createPage = () => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    canvas.dir = isRtl ? 'rtl' : 'ltr';
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize PDF canvas context.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.textBaseline = 'alphabetic';
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    const page = { canvas, ctx };
    pages.push(page);
    return page;
  };

  let current = createPage();
  let ctx = current.ctx;

  const startX = isRtl ? CANVAS_W - CANVAS_MARGIN : CANVAS_MARGIN;
  const endX = isRtl ? CANVAS_MARGIN : CANVAS_W - CANVAS_MARGIN;
  const startAlign: CanvasTextAlign = isRtl ? 'right' : 'left';
  const endAlign: CanvasTextAlign = isRtl ? 'left' : 'right';

  // Header left/right (RTL swaps sides naturally)
  let primaryY = 148;
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = PRIMARY_HEX;
  ctx.font = `700 56px ${RICH_FONT}`;
  ctx.textAlign = startAlign;
  ctx.fillText(isRtl ? spec.heading : spec.heading.toUpperCase(), startX, primaryY);
  primaryY += 54;

  ctx.fillStyle = INK_HEX;
  ctx.font = `700 32px ${RICH_FONT}`;
  ctx.fillText(spec.settings?.business_name || strings.appName, startX, primaryY);
  primaryY += 40;

  ctx.fillStyle = MUTED_HEX;
  const bodyFont = `400 25px ${RICH_FONT}`;
  ctx.font = bodyFont;
  if (spec.settings?.legal_name) {
    ctx.fillText(spec.settings.legal_name, startX, primaryY);
    primaryY += 34;
  }
  if (spec.settings?.address) {
    const addrLines = wrapCanvasText(ctx, spec.settings.address, 740, bodyFont);
    for (const line of addrLines) {
      ctx.fillText(line, startX, primaryY);
      primaryY += 34;
    }
  }
  const contactLine = [spec.settings?.phone, spec.settings?.email].filter(Boolean).join(' · ');
  if (contactLine) {
    ctx.fillText(contactLine, startX, primaryY);
    primaryY += 34;
  }
  if (spec.settings?.tax_number) {
    ctx.fillStyle = INK_HEX;
    ctx.font = `700 25px ${RICH_FONT}`;
    ctx.fillText(`${copy.trnLabel}: ${spec.settings.tax_number}`, startX, primaryY);
    primaryY += 36;
  }

  let metaY = 148;
  const metaLabelOffset = 310;
  const metaLabelX = isRtl ? endX + metaLabelOffset : endX - metaLabelOffset;
  for (const row of spec.metaRows) {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = MUTED_HEX;
    ctx.font = `400 25px ${RICH_FONT}`;
    ctx.textAlign = startAlign;
    ctx.fillText(row.label, metaLabelX, metaY);

    ctx.direction = containsArabic(row.value) ? 'rtl' : 'ltr';
    ctx.fillStyle = INK_HEX;
    ctx.font = `${row.bold ? 700 : 400} 25px ${RICH_FONT}`;
    ctx.textAlign = endAlign;
    ctx.fillText(row.value || '-', endX, metaY);
    metaY += 44;
  }

  let y = Math.max(primaryY, metaY) + 22;
  ctx.strokeStyle = BORDER_HEX;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(CANVAS_MARGIN, y);
  ctx.lineTo(CANVAS_W - CANVAS_MARGIN, y);
  ctx.stroke();
  y += 52;

  // Bill To block
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = MUTED_HEX;
  ctx.font = `700 23px ${RICH_FONT}`;
  ctx.textAlign = startAlign;
  ctx.fillText(isRtl ? spec.billToTitle : spec.billToTitle.toUpperCase(), startX, y);
  y += 40;

  ctx.direction = containsArabic(spec.customerName) || isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = INK_HEX;
  ctx.font = `700 31px ${RICH_FONT}`;
  ctx.textAlign = startAlign;
  ctx.fillText(spec.customerName || '-', startX, y);
  y += 38;

  ctx.fillStyle = MUTED_HEX;
  ctx.font = bodyFont;
  for (const line of spec.customerLines) {
    if (!line.trim()) continue;
    ctx.direction = containsArabic(line) || isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = startAlign;
    ctx.fillText(line, startX, y);
    y += 34;
  }
  y += 28;

  // Table geometry (6 columns summing to CANVAS_CONTENT_W = 1456)
  const colWidths = [72, 592, 160, 136, 248, 248];
  const colPositions: { left: number; right: number; width: number }[] = [];
  if (isRtl) {
    let cursor = CANVAS_W - CANVAS_MARGIN;
    for (const w of colWidths) {
      colPositions.push({ left: cursor - w, right: cursor, width: w });
      cursor -= w;
    }
  } else {
    let cursor = CANVAS_MARGIN;
    for (const w of colWidths) {
      colPositions.push({ left: cursor, right: cursor + w, width: w });
      cursor += w;
    }
  }

  const cellPadX = 18;
  const headerH = 64;

  const drawTableHeader = () => {
    ctx.fillStyle = PRIMARY_HEX;
    ctx.fillRect(CANVAS_MARGIN, y, CANVAS_CONTENT_W, headerH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 24px ${RICH_FONT}`;
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    spec.tableHeaders.forEach((label, idx) => {
      const col = colPositions[idx];
      const isNum = idx === 2 || idx === 4 || idx === 5;
      if (isNum) {
        ctx.textAlign = endAlign;
        ctx.fillText(label, isRtl ? col.left + cellPadX : col.right - cellPadX, y + 41);
      } else {
        ctx.textAlign = startAlign;
        ctx.fillText(label, isRtl ? col.right - cellPadX : col.left + cellPadX, y + 41);
      }
    });
    y += headerH;
  };

  drawTableHeader();

  const rowFont = `400 24px ${RICH_FONT}`;
  const boldRowFont = `700 24px ${RICH_FONT}`;

  spec.tableRows.forEach((cells, rIdx) => {
    const descLines = wrapCanvasText(ctx, cells[1], colPositions[1].width - cellPadX * 2, rowFont);
    const lineCount = Math.max(1, descLines.length);
    const rowH = Math.max(58, lineCount * 33 + 26);

    if (y + rowH > CANVAS_FOOTER_Y - 20) {
      current = createPage();
      ctx = current.ctx;
      y = 112;
      drawTableHeader();
    }

    if (rIdx % 2 === 1) {
      ctx.fillStyle = TINT_HEX;
      ctx.fillRect(CANVAS_MARGIN, y, CANVAS_CONTENT_W, rowH);
    }

    ctx.strokeStyle = BORDER_HEX;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(CANVAS_MARGIN, y + rowH);
    ctx.lineTo(CANVAS_W - CANVAS_MARGIN, y + rowH);
    ctx.stroke();

    cells.forEach((val, idx) => {
      const col = colPositions[idx];
      ctx.fillStyle = INK_HEX;
      ctx.font = idx === 5 ? boldRowFont : rowFont;

      if (idx === 1) {
        ctx.direction = containsArabic(val) || isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = startAlign;
        const textX = isRtl ? col.right - cellPadX : col.left + cellPadX;
        const lines = descLines.length > 0 ? descLines : ['-'];
        lines.forEach((line, lIdx) => {
          ctx.fillText(line, textX, y + 38 + lIdx * 33);
        });
      } else if (idx === 2 || idx === 4 || idx === 5) {
        ctx.direction = 'ltr';
        ctx.textAlign = endAlign;
        const textX = isRtl ? col.left + cellPadX : col.right - cellPadX;
        ctx.fillText(val, textX, y + 38);
      } else {
        ctx.direction = containsArabic(val) || isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = startAlign;
        const textX = isRtl ? col.right - cellPadX : col.left + cellPadX;
        ctx.fillText(val || '-', textX, y + 38);
      }
    });

    y += rowH;
  });

  y += 48;

  // Compute totals + notes section height before drawing
  const sideWrapped = spec.sideBlocks
    .filter((b) => b.body.trim())
    .map((b) => ({
      ...b,
      lines: wrapCanvasText(ctx, b.body, 700, `400 25px ${RICH_FONT}`),
    }));
  const sideHeight = sideWrapped.reduce((acc, b) => acc + 36 + b.lines.length * 34 + 26, 0);
  const totalsHeight = spec.totalRows.reduce((acc, r) => acc + (r.isGrand ? 58 : 46), 16);
  const neededBottomH = Math.max(sideHeight, totalsHeight);

  if (y + neededBottomH > CANVAS_FOOTER_Y - 20) {
    current = createPage();
    ctx = current.ctx;
    y = 112;
  }

  let sideY = y;
  for (const blk of sideWrapped) {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = blk.isError ? DANGER_HEX : MUTED_HEX;
    ctx.font = `700 23px ${RICH_FONT}`;
    ctx.textAlign = startAlign;
    ctx.fillText(isRtl ? blk.title : blk.title.toUpperCase(), startX, sideY);
    sideY += 36;

    ctx.fillStyle = blk.isError ? DANGER_HEX : INK_HEX;
    ctx.font = `400 25px ${RICH_FONT}`;
    for (const line of blk.lines) {
      ctx.direction = containsArabic(line) || isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = startAlign;
      ctx.fillText(line, startX, sideY);
      sideY += 34;
    }
    sideY += 24;
  }

  let totY = y;
  const totBoxW = 580;
  const totLabelX = isRtl ? endX + totBoxW : endX - totBoxW;

  for (const row of spec.totalRows) {
    if (row.isGrand) {
      totY += 10;
      ctx.strokeStyle = INK_HEX;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(isRtl ? endX : endX - totBoxW, totY - 32);
      ctx.lineTo(isRtl ? endX + totBoxW : endX, totY - 32);
      ctx.stroke();
      ctx.fillStyle = PRIMARY_HEX;
      ctx.font = `700 30px ${RICH_FONT}`;
    } else {
      ctx.fillStyle = INK_HEX;
      ctx.font = `${row.isBold ? 700 : 400} 26px ${RICH_FONT}`;
    }

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = startAlign;
    ctx.fillText(row.label, totLabelX, totY);

    ctx.direction = 'ltr';
    ctx.textAlign = endAlign;
    ctx.fillText(row.value, endX, totY);

    totY += row.isGrand ? 56 : 46;
  }

  // Watermark on page 1 if void
  if (spec.voidWatermark && pages.length > 0) {
    const p1 = pages[0].ctx;
    p1.save();
    p1.translate(CANVAS_W / 2, CANVAS_H * 0.48);
    p1.rotate((-24 * Math.PI) / 180);
    p1.fillStyle = 'rgba(180, 35, 24, 0.16)';
    p1.strokeStyle = 'rgba(180, 35, 24, 0.22)';
    p1.lineWidth = 10;
    p1.font = `700 130px ${RICH_FONT}`;
    p1.textAlign = 'center';
    p1.textBaseline = 'middle';
    p1.direction = isRtl ? 'rtl' : 'ltr';
    const textW = Math.max(420, p1.measureText(spec.voidWatermark).width + 120);
    p1.strokeRect(-textW / 2, -90, textW, 180);
    p1.fillText(spec.voidWatermark, 0, 4);
    p1.restore();
  }

  // Page footers across all pages
  const footerFirstLine = spec.settings?.invoice_footer?.trim()
    ? spec.settings.invoice_footer.trim().split('\n')[0].slice(0, 90)
    : '';

  pages.forEach((p, idx) => {
    const pCtx = p.ctx;
    pCtx.strokeStyle = BORDER_HEX;
    pCtx.lineWidth = 2;
    pCtx.beginPath();
    pCtx.moveTo(CANVAS_MARGIN, CANVAS_FOOTER_Y);
    pCtx.lineTo(CANVAS_W - CANVAS_MARGIN, CANVAS_FOOTER_Y);
    pCtx.stroke();

    pCtx.fillStyle = MUTED_HEX;
    pCtx.font = `400 22px ${RICH_FONT}`;
    const footerTextY = CANVAS_FOOTER_Y + 42;

    if (footerFirstLine) {
      pCtx.direction = containsArabic(footerFirstLine) || isRtl ? 'rtl' : 'ltr';
      pCtx.textAlign = startAlign;
      pCtx.fillText(footerFirstLine, startX, footerTextY);
    }

    pCtx.direction = isRtl ? 'rtl' : 'ltr';
    pCtx.textAlign = endAlign;
    pCtx.fillText(copy.pageLabel(idx + 1, pages.length), endX, footerTextY);
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pages.forEach((p, idx) => {
    if (idx > 0) doc.addPage();
    doc.addImage(p.canvas.toDataURL('image/png'), 'PNG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
  });

  savePdfBlob(doc, spec.filename);
}

export async function exportInvoicePdf(params: {
  invoice: Invoice;
  items: LineItemRecord[];
  settings: Settings | null;
  currency: string;
  lang?: DocumentLanguage;
}): Promise<void> {
  const { invoice, items, settings, currency, lang = 'en' } = params;
  const copy = docTranslations[lang];
  const isTaxInvoice = Boolean(settings?.tax_number && settings.tax_number.trim());
  const balanceDue =
    invoice.status === 'void'
      ? 0
      : Math.max(0, Number(invoice.total) - Number(invoice.amount_paid));

  const needsRichRenderer =
    lang === 'ar' ||
    containsArabic(settings?.business_name) ||
    containsArabic(settings?.legal_name) ||
    containsArabic(settings?.address) ||
    containsArabic(settings?.bank_details) ||
    containsArabic(settings?.invoice_footer) ||
    containsArabic(invoice.customers?.name) ||
    containsArabic(invoice.customers?.address) ||
    containsArabic(invoice.customers?.city) ||
    containsArabic(invoice.notes) ||
    containsArabic(invoice.void_reason) ||
    items.some((it) => containsArabic(it.description) || containsArabic(it.unit));

  if (needsRichRenderer) {
    const custLines: string[] = [];
    const custAddr = [invoice.customers?.address, invoice.customers?.city]
      .filter(Boolean)
      .join(', ');
    if (custAddr) custLines.push(custAddr);
    if (invoice.customers?.phone) custLines.push(invoice.customers.phone);
    if (invoice.customers?.tax_number) {
      custLines.push(`${copy.trnLabel}: ${invoice.customers.tax_number}`);
    }

    const metaRows: { label: string; value: string; bold?: boolean }[] = [
      { label: copy.invoiceNumber, value: invoice.invoice_number, bold: true },
      { label: copy.invoiceDate, value: formatDocDate(invoice.invoice_date, lang) },
      { label: copy.dueDate, value: formatDocDate(invoice.due_date, lang) },
    ];
    if (invoice.po_reference) {
      metaRows.push({ label: copy.poReference, value: invoice.po_reference });
    }

    const sideBlocks: { title: string; body: string; isError?: boolean }[] = [];
    if (settings?.bank_details) {
      sideBlocks.push({ title: copy.bankDetails, body: settings.bank_details });
    }
    if (invoice.notes) {
      sideBlocks.push({ title: copy.notes, body: invoice.notes });
    }
    if (invoice.status === 'void' && invoice.void_reason) {
      sideBlocks.push({ title: copy.voidReason, body: invoice.void_reason, isError: true });
    }

    const totalRows: { label: string; value: string; isGrand?: boolean; isBold?: boolean }[] = [
      { label: copy.subtotal, value: normalizeMoney(invoice.subtotal, currency) },
    ];
    if (Number(invoice.discount_amount) > 0) {
      totalRows.push({
        label: copy.discount,
        value: `-${normalizeMoney(invoice.discount_amount, currency)}`,
      });
    }
    totalRows.push(
      {
        label: `${copy.vat} (${formatNumber(invoice.vat_rate, 0)}%)`,
        value: normalizeMoney(invoice.vat_amount, currency),
      },
      {
        label: copy.grandTotal,
        value: normalizeMoney(invoice.total, currency),
        isGrand: true,
      },
      {
        label: copy.amountPaid,
        value: normalizeMoney(invoice.amount_paid, currency),
      },
      {
        label: copy.balanceDue,
        value: normalizeMoney(balanceDue, currency),
        isBold: true,
      }
    );

    await renderRichDocumentPdf({
      lang,
      heading: isTaxInvoice ? copy.taxInvoiceHeading : copy.invoiceHeading,
      settings,
      metaRows,
      billToTitle: copy.billTo,
      customerName: invoice.customers?.name || '-',
      customerLines: custLines,
      tableHeaders: ['#', copy.description, copy.qty, copy.unit, copy.unitPrice, copy.lineTotal],
      tableRows: items.map((item) => [
        String(item.line_no),
        item.description,
        formatNumber(item.quantity, 2),
        item.unit || '-',
        normalizeMoney(item.unit_price, currency),
        normalizeMoney(item.line_total, currency),
      ]),
      sideBlocks,
      totalRows,
      voidWatermark: invoice.status === 'void' ? copy.voidStamp : null,
      filename: `Invoice-${invoice.invoice_number}.pdf`,
    });
    return;
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const metaRows: { label: string; value: string; bold?: boolean }[] = [
    { label: strings.sales.invoiceNumber, value: invoice.invoice_number, bold: true },
    { label: strings.sales.invoiceDate, value: formatDisplayDate(invoice.invoice_date) },
    { label: strings.sales.dueDate, value: formatDisplayDate(invoice.due_date) },
  ];
  if (invoice.po_reference) {
    metaRows.push({ label: strings.sales.poReference, value: invoice.po_reference });
  }

  let y = drawDocumentHeader(
    doc,
    isTaxInvoice ? strings.sales.taxInvoiceHeading : strings.sales.invoiceHeading,
    settings,
    metaRows
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text(strings.sales.billTo.toUpperCase(), 14, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK_RGB);
  doc.text(sanitizePdfText(invoice.customers?.name) || '-', 14, y);
  y += 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_RGB);
  const custAddr = [invoice.customers?.address, invoice.customers?.city]
    .filter(Boolean)
    .map((v) => sanitizePdfText(v))
    .join(', ');
  if (custAddr) {
    doc.text(custAddr, 14, y);
    y += 4.5;
  }
  if (invoice.customers?.phone) {
    doc.text(sanitizePdfText(invoice.customers.phone), 14, y);
    y += 4.5;
  }
  if (invoice.customers?.tax_number) {
    doc.text(sanitizePdfText(`${strings.sales.trnLabel}: ${invoice.customers.tax_number}`), 14, y);
    y += 4.5;
  }
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [
      [
        '#',
        strings.sales.description,
        strings.sales.qty,
        strings.sales.unit,
        strings.sales.unitPrice,
        strings.sales.lineTotal,
      ],
    ],
    body: items.map((item) => [
      String(item.line_no),
      sanitizePdfText(item.description),
      pdfNumber(item.quantity, 2),
      sanitizePdfText(item.unit) || '-',
      pdfMoney(item.unit_price, currency),
      pdfMoney(item.line_total, currency),
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: INK_RGB,
      cellPadding: 3,
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: PRIMARY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: TINT_RGB,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { halign: 'right', cellWidth: 20 },
      3: { cellWidth: 18 },
      4: { halign: 'right', cellWidth: 32 },
      5: { halign: 'right', cellWidth: 34, fontStyle: 'bold' },
    },
  });

  const leftBlocks: { title: string; body: string; isError?: boolean }[] = [];
  if (settings?.bank_details) {
    leftBlocks.push({ title: strings.sales.bankDetails, body: settings.bank_details });
  }
  if (invoice.notes) {
    leftBlocks.push({ title: strings.common.notes, body: invoice.notes });
  }
  if (invoice.status === 'void' && invoice.void_reason) {
    leftBlocks.push({ title: 'Void reason', body: invoice.void_reason, isError: true });
  }

  const totalRows: { label: string; value: string; isGrand?: boolean; isBold?: boolean }[] = [
    { label: strings.sales.subtotal, value: pdfMoney(invoice.subtotal, currency) },
  ];
  if (Number(invoice.discount_amount) > 0) {
    totalRows.push({
      label: strings.sales.discount,
      value: `-${pdfMoney(invoice.discount_amount, currency)}`,
    });
  }
  totalRows.push(
    {
      label: `${strings.sales.vat} (${pdfNumber(invoice.vat_rate, 0)}%)`,
      value: pdfMoney(invoice.vat_amount, currency),
    },
    {
      label: strings.sales.grandTotal,
      value: pdfMoney(invoice.total, currency),
      isGrand: true,
    },
    {
      label: strings.sales.amountPaid,
      value: pdfMoney(invoice.amount_paid, currency),
    },
    {
      label: strings.sales.balanceDue,
      value: pdfMoney(balanceDue, currency),
      isBold: true,
    }
  );

  drawTotalsSection(doc, getLastTableY(doc, y + 20) + 8, leftBlocks, totalRows);

  if (invoice.status === 'void') {
    doc.setPage(1);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(54);
    doc.setTextColor(215, 130, 130);
    doc.text('VOID', doc.internal.pageSize.getWidth() / 2, 145, {
      align: 'center',
      angle: 28,
    });
  }

  addPageFooters(doc, settings?.invoice_footer);
  savePdfBlob(doc, `Invoice-${invoice.invoice_number}.pdf`);
}

export async function exportQuotePdf(params: {
  quote: Quote;
  items: LineItemRecord[];
  settings: Settings | null;
  currency: string;
  lang?: DocumentLanguage;
}): Promise<void> {
  const { quote, items, settings, currency, lang = 'en' } = params;
  const copy = docTranslations[lang];

  const needsRichRenderer =
    lang === 'ar' ||
    containsArabic(settings?.business_name) ||
    containsArabic(settings?.legal_name) ||
    containsArabic(settings?.address) ||
    containsArabic(settings?.invoice_footer) ||
    containsArabic(quote.customers?.name) ||
    containsArabic(quote.customers?.address) ||
    containsArabic(quote.customers?.city) ||
    containsArabic(quote.notes) ||
    items.some((it) => containsArabic(it.description) || containsArabic(it.unit));

  if (needsRichRenderer) {
    const custLines: string[] = [];
    const custAddr = [quote.customers?.address, quote.customers?.city].filter(Boolean).join(', ');
    if (custAddr) custLines.push(custAddr);
    if (quote.customers?.tax_number) {
      custLines.push(`${copy.trnLabel}: ${quote.customers.tax_number}`);
    }

    const totalRows: { label: string; value: string; isGrand?: boolean }[] = [
      { label: copy.subtotal, value: normalizeMoney(quote.subtotal, currency) },
    ];
    if (Number(quote.discount_amount) > 0) {
      totalRows.push({
        label: copy.discount,
        value: `-${normalizeMoney(quote.discount_amount, currency)}`,
      });
    }
    totalRows.push(
      {
        label: `${copy.vat} (${formatNumber(quote.vat_rate, 0)}%)`,
        value: normalizeMoney(quote.vat_amount, currency),
      },
      {
        label: copy.grandTotal,
        value: normalizeMoney(quote.total, currency),
        isGrand: true,
      }
    );

    await renderRichDocumentPdf({
      lang,
      heading: copy.quotationHeading,
      settings,
      metaRows: [
        { label: copy.quoteNumber, value: quote.quote_number, bold: true },
        { label: copy.quoteDate, value: formatDocDate(quote.quote_date, lang) },
        { label: copy.validUntil, value: formatDocDate(quote.valid_until, lang) },
      ],
      billToTitle: copy.billTo,
      customerName: quote.customers?.name || '-',
      customerLines: custLines,
      tableHeaders: ['#', copy.description, copy.qty, copy.unit, copy.unitPrice, copy.lineTotal],
      tableRows: items.map((item) => [
        String(item.line_no),
        item.description,
        formatNumber(item.quantity, 2),
        item.unit || '-',
        normalizeMoney(item.unit_price, currency),
        normalizeMoney(item.line_total, currency),
      ]),
      sideBlocks: quote.notes ? [{ title: copy.notes, body: quote.notes }] : [],
      totalRows,
      filename: `Quote-${quote.quote_number}.pdf`,
    });
    return;
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  let y = drawDocumentHeader(doc, strings.sales.quotationHeading, settings, [
    { label: strings.sales.quoteNumber, value: quote.quote_number, bold: true },
    { label: strings.sales.quoteDate, value: formatDisplayDate(quote.quote_date) },
    { label: strings.sales.validUntil, value: formatDisplayDate(quote.valid_until) },
  ]);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text(strings.sales.billTo.toUpperCase(), 14, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK_RGB);
  doc.text(sanitizePdfText(quote.customers?.name) || '-', 14, y);
  y += 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_RGB);
  const custAddr = [quote.customers?.address, quote.customers?.city]
    .filter(Boolean)
    .map((v) => sanitizePdfText(v))
    .join(', ');
  if (custAddr) {
    doc.text(custAddr, 14, y);
    y += 4.5;
  }
  if (quote.customers?.tax_number) {
    doc.text(sanitizePdfText(`${strings.sales.trnLabel}: ${quote.customers.tax_number}`), 14, y);
    y += 4.5;
  }
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [
      [
        '#',
        strings.sales.description,
        strings.sales.qty,
        strings.sales.unit,
        strings.sales.unitPrice,
        strings.sales.lineTotal,
      ],
    ],
    body: items.map((item) => [
      String(item.line_no),
      sanitizePdfText(item.description),
      pdfNumber(item.quantity, 2),
      sanitizePdfText(item.unit) || '-',
      pdfMoney(item.unit_price, currency),
      pdfMoney(item.line_total, currency),
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: INK_RGB,
      cellPadding: 3,
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: PRIMARY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: TINT_RGB,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { halign: 'right', cellWidth: 20 },
      3: { cellWidth: 18 },
      4: { halign: 'right', cellWidth: 32 },
      5: { halign: 'right', cellWidth: 34, fontStyle: 'bold' },
    },
  });

  const leftBlocks = quote.notes ? [{ title: strings.common.notes, body: quote.notes }] : [];
  const totalRows: { label: string; value: string; isGrand?: boolean }[] = [
    { label: strings.sales.subtotal, value: pdfMoney(quote.subtotal, currency) },
  ];
  if (Number(quote.discount_amount) > 0) {
    totalRows.push({
      label: strings.sales.discount,
      value: `-${pdfMoney(quote.discount_amount, currency)}`,
    });
  }
  totalRows.push(
    {
      label: `${strings.sales.vat} (${pdfNumber(quote.vat_rate, 0)}%)`,
      value: pdfMoney(quote.vat_amount, currency),
    },
    {
      label: strings.sales.grandTotal,
      value: pdfMoney(quote.total, currency),
      isGrand: true,
    }
  );

  drawTotalsSection(doc, getLastTableY(doc, y + 20) + 8, leftBlocks, totalRows);
  addPageFooters(doc, settings?.invoice_footer);
  savePdfBlob(doc, `Quote-${quote.quote_number}.pdf`);
}

export function exportOrderPdf(params: {
  order: Order;
  items: LineItemRecord[];
  settings: Settings | null;
  currency: string;
}): void {
  const { order, items, settings, currency } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const metaRows: { label: string; value: string; bold?: boolean }[] = [
    { label: strings.sales.orderNumber, value: order.order_number, bold: true },
    { label: strings.sales.orderDate, value: formatDisplayDate(order.order_date) },
  ];
  if (order.expected_date) {
    metaRows.push({ label: strings.sales.expectedDate, value: formatDisplayDate(order.expected_date) });
  }
  if (order.customer_po_reference) {
    metaRows.push({ label: strings.sales.poReference, value: order.customer_po_reference });
  }

  let y = drawDocumentHeader(doc, strings.sales.orderHeading, settings, metaRows);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text(strings.sales.customer.toUpperCase(), 14, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK_RGB);
  doc.text(sanitizePdfText(order.customers?.name) || '-', 14, y);
  y += 4.8;

  const custAddr = [order.customers?.address, order.customers?.city]
    .filter(Boolean)
    .map((v) => sanitizePdfText(v))
    .join(', ');
  if (custAddr) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_RGB);
    doc.text(custAddr, 14, y);
    y += 4.5;
  }
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [
      [
        '#',
        strings.sales.description,
        strings.sales.qty,
        strings.sales.unit,
        strings.sales.unitPrice,
        strings.sales.lineTotal,
      ],
    ],
    body: items.map((item) => [
      String(item.line_no),
      sanitizePdfText(item.description),
      pdfNumber(item.quantity, 2),
      sanitizePdfText(item.unit) || '-',
      pdfMoney(item.unit_price, currency),
      pdfMoney(item.line_total, currency),
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: INK_RGB,
      cellPadding: 3,
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: PRIMARY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: TINT_RGB,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { halign: 'right', cellWidth: 20 },
      3: { cellWidth: 18 },
      4: { halign: 'right', cellWidth: 32 },
      5: { halign: 'right', cellWidth: 34, fontStyle: 'bold' },
    },
  });

  const leftBlocks: { title: string; body: string; isError?: boolean }[] = [];
  if (order.notes) {
    leftBlocks.push({ title: strings.common.notes, body: order.notes });
  }
  if (order.status === 'cancelled' && order.cancel_reason) {
    leftBlocks.push({ title: 'Cancel reason', body: order.cancel_reason, isError: true });
  }

  const totalRows: { label: string; value: string; isGrand?: boolean }[] = [
    { label: strings.sales.subtotal, value: pdfMoney(order.subtotal, currency) },
  ];
  if (Number(order.discount_amount) > 0) {
    totalRows.push({
      label: strings.sales.discount,
      value: `-${pdfMoney(order.discount_amount, currency)}`,
    });
  }
  totalRows.push(
    {
      label: `${strings.sales.vat} (${pdfNumber(order.vat_rate, 0)}%)`,
      value: pdfMoney(order.vat_amount, currency),
    },
    {
      label: strings.sales.grandTotal,
      value: pdfMoney(order.total, currency),
      isGrand: true,
    }
  );

  drawTotalsSection(doc, getLastTableY(doc, y + 20) + 8, leftBlocks, totalRows);
  addPageFooters(doc, settings?.invoice_footer);
  savePdfBlob(doc, `Order-${order.order_number}.pdf`);
}

export function exportDailyReportPdf(params: {
  report: DailyReportData;
  reportDate: string;
  settings: Settings | null;
  currency: string;
}): void {
  const { report, reportDate, settings, currency } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  let y = drawDocumentHeader(doc, strings.reports.title, settings, [
    { label: strings.common.date, value: formatDisplayDate(reportDate), bold: true },
    { label: 'Sales count', value: pdfNumber(report.sale_count) },
    { label: 'Quotes / Orders', value: `${pdfNumber(report.quotes_created)} / ${pdfNumber(report.orders_received)}` },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [['Summary Metric', 'Value', 'Breakdown']],
    body: [
      [
        strings.reports.salesTotal,
        pdfMoney(report.sales_total, currency),
        `${strings.reports.directSales}: ${pdfMoney(report.sales_direct, currency)} | ${strings.reports.creditSales}: ${pdfMoney(report.sales_credit, currency)}`,
      ],
      [
        strings.reports.cashInTotal,
        pdfMoney(report.cash_in_total, currency),
        `${strings.reports.onAccount}: ${pdfMoney(report.cash_in_on_account, currency)}`,
      ],
      [
        strings.reports.expensesTotal,
        pdfMoney(report.expenses_total, currency),
        `${strings.reports.cashPosition}: ${pdfMoney(report.cash_position, currency)}`,
      ],
      [
        strings.reports.receivablesTotal,
        pdfMoney(report.receivables_total, currency),
        `${strings.reports.overdueTotal}: ${pdfMoney(report.overdue_total, currency)} (${report.overdue_count})`,
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: INK_RGB,
      cellPadding: 3,
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: PRIMARY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 42 },
      1: { halign: 'right', fontStyle: 'bold', cellWidth: 38 },
    },
  });

  y = getLastTableY(doc, y) + 8;

  const methodEntries = Object.entries(report.cash_in_by_method || {});
  if (methodEntries.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 22 },
      head: [[strings.reports.paymentsByMethod, strings.common.amount]],
      body: methodEntries.map(([method, amt]) => [
        strings.paymentMethods[method as PaymentMethod] || method,
        pdfMoney(Number(amt), currency),
      ]),
      styles: { font: 'helvetica', fontSize: 9, textColor: INK_RGB, cellPadding: 2.8 },
      headStyles: { fillColor: PRIMARY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold', cellWidth: 40 } },
    });
    y = getLastTableY(doc, y) + 8;
  }

  if ((report.sales || []).length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 22 },
      head: [[strings.sales.invoiceNumber, strings.sales.customer, strings.common.status, strings.common.total]],
      body: report.sales.map((inv) => [
        sanitizePdfText(inv.invoice_number),
        sanitizePdfText(inv.customer),
        `${inv.type} / ${inv.status}`,
        pdfMoney(inv.total, currency),
      ]),
      styles: { font: 'helvetica', fontSize: 9, textColor: INK_RGB, cellPadding: 2.8 },
      headStyles: { fillColor: PRIMARY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 3: { halign: 'right', fontStyle: 'bold', cellWidth: 38 } },
    });
    y = getLastTableY(doc, y) + 8;
  }

  if ((report.payments || []).length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 22 },
      head: [[strings.sales.invoiceNumber, strings.sales.customer, strings.payments.method, strings.common.amount]],
      body: report.payments.map((p) => [
        sanitizePdfText(p.invoice_number),
        sanitizePdfText(p.customer),
        strings.paymentMethods[p.method] || p.method,
        pdfMoney(p.amount, currency),
      ]),
      styles: { font: 'helvetica', fontSize: 9, textColor: INK_RGB, cellPadding: 2.8 },
      headStyles: { fillColor: PRIMARY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 3: { halign: 'right', fontStyle: 'bold', cellWidth: 38 } },
    });
    y = getLastTableY(doc, y) + 8;
  }

  if ((report.expenses || []).length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 22 },
      head: [[strings.expenses.description, strings.expenses.category, strings.common.amount]],
      body: report.expenses.map((ex) => [
        sanitizePdfText(ex.description),
        strings.expenseCategories[ex.category] || ex.category,
        pdfMoney(ex.amount, currency),
      ]),
      styles: { font: 'helvetica', fontSize: 9, textColor: INK_RGB, cellPadding: 2.8 },
      headStyles: { fillColor: PRIMARY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'right', fontStyle: 'bold', cellWidth: 38 } },
    });
  }

  addPageFooters(doc);
  savePdfBlob(doc, `Daily-Report-${reportDate}.pdf`);
}

export function exportCustomerStatementPdf(params: {
  customer: Customer;
  statement: CustomerStatementData;
  outstanding: number;
  fromDate: string;
  toDate: string;
  settings: Settings | null;
  currency: string;
}): void {
  const { customer, statement, outstanding, fromDate, toDate, settings, currency } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const periodLabel =
    fromDate || toDate
      ? `${fromDate ? formatDisplayDate(fromDate) : 'Start'} - ${toDate ? formatDisplayDate(toDate) : 'Today'}`
      : 'All dates';

  let y = drawDocumentHeader(doc, strings.customers.statementTitle, settings, [
    { label: 'Customer', value: customer.name, bold: true },
    { label: 'Period', value: periodLabel },
    { label: strings.customers.outstandingBalance, value: pdfMoney(outstanding, currency), bold: true },
  ]);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...INK_RGB);
  doc.text(
    `${strings.customers.openingBalance}: ${pdfMoney(statement.opening_balance, currency)}`,
    14,
    y
  );
  doc.setFont('helvetica', 'bold');
  doc.text(
    `${strings.customers.closingBalance}: ${pdfMoney(statement.closing_balance, currency)}`,
    doc.internal.pageSize.getWidth() - 14,
    y,
    { align: 'right' }
  );
  y += 6;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 22 },
    head: [[strings.common.date, 'Type', strings.common.reference, 'Description', 'Debit', 'Credit', 'Balance']],
    body: (statement.lines || []).map((line) => [
      formatDisplayDate(line.date),
      line.type,
      sanitizePdfText(line.reference),
      sanitizePdfText(line.description),
      Number(line.debit) > 0 ? pdfMoney(line.debit, currency) : '-',
      Number(line.credit) > 0 ? pdfMoney(line.credit, currency) : '-',
      pdfMoney(line.balance, currency),
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: INK_RGB,
      cellPadding: 2.6,
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: PRIMARY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: TINT_RGB,
    },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });

  addPageFooters(doc, settings?.invoice_footer);
  savePdfBlob(doc, `Statement-${customer.name}.pdf`);
}
