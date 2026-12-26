// Insert figure / Insert table: builds the LaTeX text. No page code here, so it is easy to test.

/** Escape the characters LaTeX treats as special in plain text. A cell that already has $…$ maths keeps its own _ ^ { } \. */
export function escapeCell(s) {
  const t = String(s ?? '').trim();
  if (/\$[^$]+\$/.test(t)) return t.replace(/(?<!\\)([&%#])/g, '\\$1');
  return t.replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}');
}

/** Cells copied from Excel / Google Sheets / LibreOffice: tab between cells, newline between rows. Quoted cells may hold tabs or line breaks. */
export function parseTsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === '\t') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array(width - r.length).fill('')].map((x) => x.replace(/[\n\t]/g, ' ')));
}

/** A label such as fig:stability from a file name or caption words. */
export function labelFrom(prefix, s) {
  const base = String(s || '').split('/').pop().replace(/\.[A-Za-z0-9]+$/, '');
  const w = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  return w ? `${prefix}:${w}` : '';
}

const isNum = (s) => /^[-+−]?\s*(\d+([.,]\d+)?|[.,]\d+)(\s*[%°]|\s*(e|E)[-+]?\d+)?$/.test(String(s).trim());

/** Figure block. width is a fraction of the line width, or '' for the natural size. */
export function buildFigure({ path, width = '0.8', caption = '', label = '' }) {
  const opt = width ? `[width=${width === '1' ? '' : `${width}`}\\linewidth]` : '';
  return [
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics${opt}{${path}}`,
    `  \\caption{${caption.trim()}}`,
    label ? `  \\label{${label}}` : null,
    '\\end{figure}',
  ].filter((x) => x != null).join('\n');
}

/** Table block with booktabs rules. cells is an array of rows of strings; header makes the first row the heading. */
export function buildTable({ cells, header = true, caption = '', label = '' }) {
  const cols = Math.max(1, ...cells.map((r) => r.length));
  const body = cells.slice(header ? 1 : 0);
  const spec = Array.from({ length: cols }, (_, c) => {
    const col = body.map((r) => r[c]).filter((x) => String(x ?? '').trim() !== '');
    return col.length && col.every(isNum) ? 'r' : 'l';
  }).join('');
  const line = (r) => `    ${Array.from({ length: cols }, (_, c) => escapeCell(r[c])).join(' & ')} \\\\`;
  const out = ['\\begin{table}[htbp]', '  \\centering', `  \\caption{${caption.trim()}}`];
  if (label) out.push(`  \\label{${label}}`);
  out.push(`  \\begin{tabular}{${spec}}`, '    \\toprule');
  if (header && cells.length) { out.push(line(cells[0])); out.push('    \\midrule'); }
  for (const r of body) out.push(line(r));
  out.push('    \\bottomrule', '  \\end{tabular}', '\\end{table}');
  return out.join('\n');
}

/** Is \usepackage{name} (alone or in a list) already in the source? */
export function hasPackage(src, name) {
  return new RegExp(`\\\\usepackage(\\[[^\\]]*\\])?\\{[^}]*\\b${name}\\b[^}]*\\}`).test(src.replace(/(^|[^\\])%.*$/gm, '$1'));
}

/** Where to put \usepackage{name}: right after the \documentclass line, or -1 if there is no \documentclass. */
export function packageSpot(src) {
  const m = /\\documentclass(\[[^\]]*\])?\{[^}]*\}[^\n]*/.exec(src.replace(/(^|[^\\])%.*$/gm, (a, b) => b + ' '.repeat(a.length - b.length)));
  return m ? m.index + m[0].length : -1;
}

/** An equation on its own lines. What brings its own environment stays as it is; several lines get one that can hold them. */
export function equationBlock(tex) {
  const t = tex.trim();
  if (/^\\begin\{(equation|align|gather|multline|flalign|alignat|eqnarray|displaymath|math)\*?\}/.test(t) || /^(\\\[|\$\$)/.test(t)) return t;
  const top = t.replace(/\\begin\{([a-zA-Z*]+)\}[\s\S]*?\\end\{\1\}/g, ''); // line breaks inside a matrix or cases do not count
  const inner = /\\\\/.test(top) ? `\\begin{${/(^|[^\\])&/.test(top) ? 'aligned' : 'gathered'}}\n${t}\n\\end{${/(^|[^\\])&/.test(top) ? 'aligned' : 'gathered'}}` : t;
  return `\\begin{equation}\n${inner.split('\n').map((l) => `  ${l}`).join('\n')}\n\\end{equation}`;
}
