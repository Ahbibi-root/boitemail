import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth/mammoth.browser.min.js';
import * as XLSX from 'xlsx';
import { attachmentKind } from '../utils';

let workerConfigured = false;

export function configurePdfWorker() {
  if (workerConfigured) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  workerConfigured = true;
}

export function pdfOpenParams(data: ArrayBuffer) {
  configurePdfWorker();
  return {
    data: new Uint8Array(data),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
  };
}

export async function extractPdfText(data: ArrayBuffer, maxPages = 30): Promise<string> {
  const doc = await pdfjsLib.getDocument(pdfOpenParams(data)).promise;
  const chunks: string[] = [];
  const total = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= total; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((it) => ('str' in it ? it.str : ''))
      .filter(Boolean)
      .join(' ');
    chunks.push(text);
  }
  try {
    await doc.destroy();
  } catch {
    // ignore
  }
  return chunks.join('\n').replace(/[ \t]+/g, ' ').trim();
}

export function extractSpreadsheetText(data: ArrayBuffer): string {
  const wb = XLSX.read(data, { type: 'array' });
  const parts: string[] = [];
  for (const name of wb.SheetNames.slice(0, 4)) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    parts.push(`— ورقة: ${name} —\n${csv}`);
  }
  return parts.join('\n\n').trim();
}

export async function extractTextFromBuffer(
  filename: string,
  contentType: string,
  buffer: ArrayBuffer,
  fallbackText = '',
): Promise<string> {
  const kind = attachmentKind(contentType, filename);
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  try {
    if (kind === 'pdf') return (await extractPdfText(buffer)).slice(0, 20000);
    if (kind === 'sheet' || ctIsSpreadsheet(contentType, ext)) return extractSpreadsheetText(buffer).slice(0, 20000);
    if (kind === 'doc') {
      if (ext === 'docx') {
        const res = await mammoth.extractRawText({ arrayBuffer: buffer });
        return String(res.value || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
      }
      return fallbackText.trim();
    }
    if (kind === 'text') {
      const text = new TextDecoder('utf-8').decode(buffer);
      return text.trim().slice(0, 20000);
    }
  } catch {
    return fallbackText.trim();
  }
  return fallbackText.trim();
}

function ctIsSpreadsheet(contentType: string, ext: string) {
  const ct = String(contentType || '').toLowerCase();
  return ct.includes('spreadsheet') || ct.includes('excel') || ['xls', 'xlsx', 'csv'].includes(ext);
}
