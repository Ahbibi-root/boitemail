import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OCR_SCRIPT = path.join(__dirname, 'ocr.ps1');

export const MAX_EXTRACT_CHARS = 12000;

function normalizeExtracted(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/\u0000/g, '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeText(buffer) {
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    return new TextDecoder('windows-1252').decode(buffer);
  } catch {
    return utf8;
  }
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/* ---------------------------------- PDF ---------------------------------- */

let pdfjsCache = null;
let canvasCache = null;

async function loadPdfjs() {
  if (!pdfjsCache) {
    const entry = require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjsCache = await import(pathToFileURL(entry).href);
  }
  return pdfjsCache;
}

async function loadCanvas() {
  if (!canvasCache) {
    const mod = await import('@napi-rs/canvas');
    canvasCache = mod;
  }
  return canvasCache;
}

/**
 * Turn a scanned page into high-contrast black/white. Faint grey scans (common
 * with office scanners) are almost unreadable for Windows OCR without this.
 * The ink threshold is derived from the brightness histogram of the page.
 */
function binarizeCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const total = canvas.width * canvas.height;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    d[i] = lum;
    d[i + 1] = lum;
    d[i + 2] = lum;
    hist[lum] += 1;
  }
  let acc = 0;
  let median = 255;
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v];
    if (acc >= total * 0.5) { median = v; break; }
  }
  let inkAcc = 0;
  let ink = median;
  for (let v = 0; v <= 255; v += 1) {
    inkAcc += hist[v];
    if (inkAcc >= total * 0.01) { ink = v; break; }
  }
  const spread = Math.max(0, median - ink);
  const delta = Math.max(8, Math.min(45, spread * 0.25));
  const threshold = Math.max(60, Math.min(246, median - delta));
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] < threshold ? 0 : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function pdfOpenParams(data) {
  const entry = require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfRoot = path.resolve(path.dirname(entry), '..', '..');
  return {
    data,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
    cMapUrl: path.join(pdfRoot, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(pdfRoot, 'standard_fonts') + path.sep,
  };
}

function pageTextFromContent(content) {
  let out = '';
  for (const item of content.items || []) {
    if (!('str' in item)) continue;
    out += item.str || '';
    out += item.hasEOL ? '\n' : ' ';
  }
  return out;
}

function runProcess(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let child;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(code);
    };
    const timer = setTimeout(() => {
      try {
        child?.kill();
      } catch {
        // ignore
      }
      finish(-1);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
    } catch {
      finish(-2);
      return;
    }
    child.on('error', () => finish(-2));
    child.on('exit', (code) => finish(code ?? -3));
  });
}

function powershellPath() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const full = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

function scoreOcrText(text, lang) {
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z\u00C0-\u017F]/g) || []).length;
  if (lang === 'ar-SA') return arabic * 2 + latin * 0.7;
  return latin * 2 + arabic * 0.7;
}

/**
 * OCR an image file using the built-in Windows OCR engine (Windows 10/11).
 * Tries Arabic and French recognizers and keeps the best result.
 */
async function ocrImageFile(imagePath, { langs = ['ar-SA', 'fr-FR'] } = {}) {
  if (process.platform !== 'win32' || !fs.existsSync(OCR_SCRIPT)) return { text: '', lang: null };
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const results = [];
  for (const lang of langs) {
    const outFile = path.join(os.tmpdir(), `boitemail-ocr-${stamp}-${lang.replace(/[^a-z]/gi, '')}.txt`);
    try {
      const code = await runProcess(
        powershellPath(),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', OCR_SCRIPT, '-Path', imagePath, '-Lang', lang, '-Out', outFile],
        28000,
      );
      if (code === 0 && fs.existsSync(outFile)) {
        const text = normalizeExtracted(fs.readFileSync(outFile, 'utf8'));
        results.push({ lang, text, score: scoreOcrText(text, lang) });
      }
    } catch {
      // ignore one recognizer failure; try the next
    } finally {
      try {
        fs.rmSync(outFile, { force: true });
      } catch {
        // ignore
      }
    }
  }
  if (!results.length) return { text: '', lang: null };
  results.sort((a, b) => b.score - a.score);
  const best = results[0];
  return { text: best.score > 4 ? best.text : '', lang: best.lang };
}

async function renderPdfPageToPng(doc, pageNumber, outPath, scale = 4) {
  const { createCanvas } = await loadCanvas();
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  binarizeCanvas(canvas);
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
  try {
    page.cleanup();
  } catch {
    // ignore
  }
}

/** Binarize (and upscale small) image files so Windows OCR reads them reliably. */
async function preprocessImageFile(inputPath, outPath) {
  const { createCanvas, loadImage } = await loadCanvas();
  const img = await loadImage(fs.readFileSync(inputPath));
  const longest = Math.max(img.width, img.height) || 1;
  let scale = 1;
  if (longest < 1800) scale = Math.min(3, 1800 / longest);
  else if (longest > 4200) scale = 4200 / longest;
  const canvas = createCanvas(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  binarizeCanvas(canvas);
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
  return outPath;
}

async function extractPdfText(buffer, { maxPages = 8, ocrPages = 3 } = {}) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument(pdfOpenParams(new Uint8Array(buffer))).promise;
  const tmpFiles = [];
  try {
    const total = Math.min(doc.numPages, maxPages);
    const chunks = [];
    for (let i = 1; i <= total; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      chunks.push(pageTextFromContent(content));
      try {
        page.cleanup();
      } catch {
        // ignore
      }
    }
    const textLayer = normalizeExtracted(chunks.join('\n'));
    if (textLayer.replace(/\s/g, '').length >= 25) {
      return { text: textLayer.slice(0, MAX_EXTRACT_CHARS), method: 'pdf-text', warning: null };
    }

    // No text layer (scanned PDF): OCR the first pages through Windows OCR.
    if (process.platform !== 'win32' || !fs.existsSync(OCR_SCRIPT)) {
      return { text: '', method: 'none', warning: 'ملف PDF بدون نص قابل للاستخراج (ممسوح ضوئيًا) وتعذر تشغيل OCR على هذا النظام.' };
    }
    const pagesToOcr = Math.min(doc.numPages, ocrPages);
    const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const parts = [];
    let chosenLang = null;
    for (let i = 1; i <= pagesToOcr; i += 1) {
      const pngPath = path.join(os.tmpdir(), `boitemail-pdf-${stamp}-p${i}.png`);
      tmpFiles.push(pngPath);
      try {
        await renderPdfPageToPng(doc, i, pngPath);
      } catch (err) {
        console.warn('[extract] تعذر تحويل صفحة PDF إلى صورة:', err?.message);
        break;
      }
      const langs = chosenLang ? [chosenLang] : ['ar-SA', 'fr-FR'];
      const ocr = await ocrImageFile(pngPath, { langs });
      if (i === 1 && ocr.lang) chosenLang = ocr.lang;
      if (ocr.text) parts.push(ocr.text);
    }
    const text = normalizeExtracted(parts.join('\n')).slice(0, MAX_EXTRACT_CHARS);
    if (text.replace(/\s/g, '').length >= 15) {
      return { text, method: 'pdf-ocr', warning: null };
    }
    return { text: '', method: 'none', warning: 'ملف PDF ممسوح ضوئيًا وتعذر استخراج نص منه بواسطة OCR.' };
  } finally {
    try {
      await doc.destroy();
    } catch {
      // ignore
    }
    for (const f of tmpFiles) {
      try {
        fs.rmSync(f, { force: true });
      } catch {
        // ignore
      }
    }
  }
}

/* --------------------------------- Images -------------------------------- */

async function extractImageByOcr(buffer, ext) {
  if (process.platform !== 'win32' || !fs.existsSync(OCR_SCRIPT)) {
    return { text: '', method: 'none', warning: 'استخراج النص من الصور يتطلب نظام Windows مع محرك OCR.' };
  }
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const safeExt = /^(png|jpe?g|bmp|gif|tiff?|webp)$/i.test(ext) ? ext.toLowerCase().replace('jpeg', 'jpg').replace('tif', 'tiff') : 'png';
  const imgPath = path.join(os.tmpdir(), `boitemail-img-${stamp}.${safeExt}`);
  const prepPath = path.join(os.tmpdir(), `boitemail-img-${stamp}-ocr.png`);
  try {
    fs.writeFileSync(imgPath, buffer);
    let ocrTarget = imgPath;
    try {
      ocrTarget = await preprocessImageFile(imgPath, prepPath);
    } catch {
      // Unsupported by the canvas decoder (e.g. multipage TIFF): try the raw file.
    }
    const ocr = await ocrImageFile(ocrTarget);
    if (ocr.text && ocr.text.replace(/\s/g, '').length >= 15) {
      return { text: ocr.text.slice(0, MAX_EXTRACT_CHARS), method: 'image-ocr', warning: null };
    }
    return { text: '', method: 'none', warning: 'تعذر استخراج نص واضح من الصورة.' };
  } finally {
    for (const f of [imgPath, prepPath]) {
      try {
        fs.rmSync(f, { force: true });
      } catch {
        // ignore
      }
    }
  }
}

/* ------------------------------ Main dispatcher -------------------------- */

export async function extractAttachmentText({ filename, contentType, buffer } = {}) {
  const name = String(filename || 'مرفق');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const ct = String(contentType || '').toLowerCase();
  if (!buffer || !buffer.length) {
    return { text: '', method: 'none', warning: 'لا يوجد محتوى للمرفق.' };
  }
  try {
    if (ext === 'pdf' || ct.includes('pdf')) {
      return await extractPdfText(buffer);
    }
    if (ct.startsWith('image/') || ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'tif', 'tiff', 'webp'].includes(ext)) {
      return await extractImageByOcr(buffer, ext);
    }
    if (ext === 'docx' || ct.includes('wordprocessingml')) {
      const mammoth = require('mammoth');
      const res = await mammoth.extractRawText({ buffer });
      const text = normalizeExtracted(res?.value || '').slice(0, MAX_EXTRACT_CHARS);
      return text ? { text, method: 'docx', warning: null } : { text: '', method: 'none', warning: 'لم يُعثر على نص داخل مستند Word.' };
    }
    if (['xlsx', 'xls', 'csv', 'ods'].includes(ext) || /sheet|excel|csv/.test(ct)) {
      const XLSX = require('xlsx');
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const parts = [];
      for (const sheetName of (wb.SheetNames || []).slice(0, 4)) {
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;
        parts.push(`— ورقة: ${sheetName} —\n${XLSX.utils.sheet_to_csv(sheet, { blankrows: false })}`);
      }
      const text = normalizeExtracted(parts.join('\n\n')).slice(0, MAX_EXTRACT_CHARS);
      return text ? { text, method: 'sheet', warning: null } : { text: '', method: 'none', warning: 'لم يُعثر على بيانات داخل الجدول.' };
    }
    if (['txt', 'md', 'log', 'json', 'xml', 'csv'].includes(ext) || ct.startsWith('text/')) {
      const raw = decodeText(buffer);
      const text = normalizeExtracted(ext === 'html' || ext === 'htm' ? htmlToText(raw) : raw).slice(0, MAX_EXTRACT_CHARS);
      return text ? { text, method: 'text', warning: null } : { text: '', method: 'none', warning: 'الملف النصي فارغ.' };
    }
    if (['html', 'htm', 'svg'].includes(ext) || ct.includes('html')) {
      const text = normalizeExtracted(htmlToText(decodeText(buffer))).slice(0, MAX_EXTRACT_CHARS);
      return text ? { text, method: 'text', warning: null } : { text: '', method: 'none', warning: 'الملف لا يحتوي نصًا.' };
    }
    // Unknown type: only accept if it looks like readable text.
    const sample = decodeText(buffer.slice(0, 4096));
    const readable = sample.replace(/[^\x20-\x7e\u00A0-\uFFFF]/g, '').length / Math.max(1, sample.length);
    if (readable > 0.85) {
      const text = normalizeExtracted(decodeText(buffer)).slice(0, MAX_EXTRACT_CHARS);
      if (text.length >= 25) return { text, method: 'text', warning: null };
    }
    return { text: '', method: 'none', warning: 'نوع المرفق غير مدعوم للاستخراج الآلي.' };
  } catch (err) {
    console.warn('[extract] تعذر استخراج نص المرفق:', name, err?.message);
    return { text: '', method: 'none', warning: `تعذر استخراج نص المرفق: ${err?.message || 'خطأ غير معروف'}` };
  }
}
