// The free compiler (texlive.net) only accepts text files, so images are converted
// in the browser into small PDF files written entirely in ASCII (ASCII85-encoded streams).
// pdfLaTeX / XeLaTeX / LuaLaTeX can include those PDFs with \includegraphics.

export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'pdf'];
export const isImageName = (n) => IMAGE_EXT.includes(n.split('.').pop().toLowerCase());
export const mimeFor = (n) => ({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf',
}[n.split('.').pop().toLowerCase()] || 'application/octet-stream');

// ---- ASCII85 ----
export function ascii85(bytes) {
  const out = [];
  let line = '';
  const push = (s) => {
    line += s;
    while (line.length >= 76) { out.push(line.slice(0, 76)); line = line.slice(76); }
  };
  let i = 0;
  for (; i + 4 <= bytes.length; i += 4) {
    const n = ((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3];
    if (n === 0) { push('z'); continue; }
    let v = n;
    const c = new Array(5);
    for (let k = 4; k >= 0; k--) { c[k] = String.fromCharCode(33 + (v % 85)); v = Math.floor(v / 85); }
    push(c.join(''));
  }
  const rest = bytes.length - i;
  if (rest > 0) {
    const pad = new Uint8Array(4);
    pad.set(bytes.subarray(i));
    let v = ((pad[0] << 24) >>> 0) + (pad[1] << 16) + (pad[2] << 8) + pad[3];
    const c = new Array(5);
    for (let k = 4; k >= 0; k--) { c[k] = String.fromCharCode(33 + (v % 85)); v = Math.floor(v / 85); }
    push(c.slice(0, rest + 1).join(''));
  }
  push('~>');
  if (line) out.push(line);
  return out.join('\n');
}

async function deflate(bytes) {
  const cs = new CompressionStream('deflate'); // zlib format = PDF FlateDecode
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Build a one-page PDF (ASCII only) that shows one image XObject.
function buildPdf(img, smask, wPt, hPt) {
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>`);
  const content = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im1 Do Q`;
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const imgDict = (o, extra = '') => `<< /Type /XObject /Subtype /Image /Width ${o.w} /Height ${o.h} /ColorSpace ${o.cs} /BitsPerComponent 8 /Filter [/ASCII85Decode ${o.filter}]${o.decode || ''}${extra} /Length ${o.data.length} >>\nstream\n${o.data}\nendstream`;
  objs.push(imgDict(img, smask ? ' /SMask 6 0 R' : ''));
  if (smask) objs.push(imgDict(smask));
  let pdf = '%PDF-1.5\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

// Read width/height/components from a baseline or progressive JPEG.
function jpegInfo(b) {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    const len = (b[i + 2] << 8) + b[i + 3];
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      return { h: (b[i + 5] << 8) + b[i + 6], w: (b[i + 7] << 8) + b[i + 8], comps: b[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
    im.src = url;
  });
}

// Draw any browser-readable image to a canvas (optionally scaled).
async function toCanvas(bytes, mime, scale = 1, maxSide = 4000) {
  const im = await loadImage(new Blob([bytes], { type: mime }));
  let w = im.naturalWidth || 800;
  let h = im.naturalHeight || 600;
  const s = Math.min(scale, maxSide / Math.max(w, h));
  w = Math.max(1, Math.round(w * s));
  h = Math.max(1, Math.round(h * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(im, 0, 0, w, h);
  return { canvas: c, natW: im.naturalWidth || w, natH: im.naturalHeight || h };
}

const pt = (px) => Math.max(1, Math.round(px * 72 / 96 * 100) / 100); // 96 dpi screen pixels → points

/** Convert an uploaded image to an ASCII PDF string. scale < 1 shrinks raster images. */
export async function imageToAsciiPdf(bytes, name, scale = 1) {
  const mime = mimeFor(name);
  if (mime === 'application/pdf') return pdfToAscii(bytes);
  if (mime === 'image/jpeg' && scale === 1) {
    const info = jpegInfo(bytes);
    if (info && (info.comps === 1 || info.comps === 3)) {
      return buildPdf({ w: info.w, h: info.h, cs: info.comps === 1 ? '/DeviceGray' : '/DeviceRGB', filter: '/DCTDecode', data: ascii85(bytes) }, null, pt(info.w), pt(info.h));
    }
  }
  if (mime === 'image/jpeg') {
    // shrink by re-encoding as a smaller JPEG
    const { canvas, natW, natH } = await toCanvas(bytes, mime, scale);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    const jb = new Uint8Array(await blob.arrayBuffer());
    return buildPdf({ w: canvas.width, h: canvas.height, cs: '/DeviceRGB', filter: '/DCTDecode', data: ascii85(jb) }, null, pt(natW), pt(natH));
  }
  const { canvas, natW, natH } = await toCanvas(bytes, mime, scale);
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  const alpha = new Uint8Array(w * h);
  let hasAlpha = false;
  for (let i = 0, j = 0, k = 0; i < px.length; i += 4, j += 3, k++) {
    rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2];
    alpha[k] = px[i + 3];
    if (px[i + 3] !== 255) hasAlpha = true;
  }
  const img = { w, h, cs: '/DeviceRGB', filter: '/FlateDecode', data: ascii85(await deflate(rgb)) };
  const smask = hasAlpha ? { w, h, cs: '/DeviceGray', filter: '/FlateDecode', data: ascii85(await deflate(alpha)) } : null;
  return buildPdf(img, smask, pt(natW), pt(natH));
}

// Re-encode every stream of an uploaded PDF with ASCII85 so the whole file is plain text.
async function pdfToAscii(bytes) {
  const { PDFDocument, PDFName, PDFArray, PDFRawStream, PDFNull, PDFNumber } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const ctx = doc.context;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    const filter = dict.get(PDFName.of('Filter'));
    const parms = dict.get(PDFName.of('DecodeParms'));
    const filters = PDFArray.withContext(ctx);
    filters.push(PDFName.of('ASCII85Decode'));
    if (filter instanceof PDFArray) for (let i = 0; i < filter.size(); i++) filters.push(filter.get(i));
    else if (filter) filters.push(filter);
    dict.set(PDFName.of('Filter'), filters);
    if (parms) {
      const p = PDFArray.withContext(ctx);
      p.push(PDFNull);
      if (parms instanceof PDFArray) for (let i = 0; i < parms.size(); i++) p.push(parms.get(i));
      else p.push(parms);
      dict.set(PDFName.of('DecodeParms'), p);
    }
    const data = new TextEncoder().encode(ascii85(obj.contents));
    dict.set(PDFName.of('Length'), PDFNumber.of(data.length));
    ctx.assign(ref, PDFRawStream.of(dict, data));
  }
  const out = await doc.save({ useObjectStreams: false, addDefaultPage: false });
  // pdf-lib writes a binary comment on line 2; replace with ASCII of the same length
  for (let i = 9; i < 20 && out[i] !== 0x0a; i++) if (out[i] > 127) out[i] = 0x25;
  for (let i = 0; i < out.length; i++) {
    if (out[i] > 127) throw new Error('This PDF contains binary text that the online compiler cannot accept. Export the figure as PNG instead.');
  }
  return new TextDecoder().decode(out);
}

/** Make an uploaded image small enough to store (≤ maxBytes). Returns { bytes, name }. */
export async function shrinkForStorage(bytes, name, maxBytes) {
  if (bytes.length <= maxBytes) return { bytes, name };
  const mime = mimeFor(name);
  if (mime === 'application/pdf') throw new Error(`${name} is too large (max ${Math.round(maxBytes / 1024)} KB for PDF figures).`);
  let scale = 1;
  for (let tries = 0; tries < 8; tries++) {
    const { canvas } = await toCanvas(bytes, mime, scale, 2400);
    const keepPng = mime === 'image/png' && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v < 255);
    const type = keepPng ? 'image/png' : 'image/jpeg';
    const blob = await new Promise((r) => canvas.toBlob(r, type, 0.85));
    const out = new Uint8Array(await blob.arrayBuffer());
    if (out.length <= maxBytes) {
      // keep the original file name so \includegraphics{...} keeps working
      return { bytes: out, name, converted: type };
    }
    scale *= 0.75;
  }
  throw new Error(`${name} is too large even after shrinking.`);
}
