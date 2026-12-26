// Equation preview: while the cursor is inside maths ($…$, \(…\), \[…\], $$…$$ or an equation/align/gather
// environment), a small box under it shows the formula typeset with KaTeX. KaTeX is loaded on first use.
import { StateField } from '@codemirror/state';
import { EditorView, showTooltip } from '@codemirror/view';

const ENVS = 'equation|align|gather|multline|eqnarray|flalign|alignat|math|displaymath';
const ENV_RE = new RegExp(`\\\\(begin|end)\\{(${ENVS})(\\*?)\\}`, 'g');
const WINDOW = 4000;

// replace comments by spaces (same length, so positions stay right)
const noComments = (s) => s.replace(/(^|[^\\])(%[^\n]*)/g, (m, a, c) => a + ' '.repeat(c.length));

/** The maths around pos: { from, to, tex, display } (from/to cover the whole region), or null. */
export function mathAt(doc, pos) {
  const start = Math.max(0, pos - WINDOW);
  const end = Math.min(doc.length, pos + WINDOW);
  const text = noComments(doc.sliceString(start, end));
  const at = pos - start;
  // environments first
  const stack = [];
  for (const m of text.matchAll(ENV_RE)) {
    if (m[1] === 'begin') stack.push({ i: m.index, after: m.index + m[0].length, env: m[2], star: m[3] });
    else {
      const open = stack.findLast((x) => x.env === m[2]);
      if (!open) continue;
      stack.splice(stack.indexOf(open), 1);
      if (open.after <= at && at <= m.index) {
        const body = text.slice(open.after, m.index);
        return { from: start + open.i, to: start + m.index + m[0].length, tex: envTex(open.env, body, text, open.after), display: true };
      }
    }
  }
  // then delimiters, within the paragraph
  const pa = text.lastIndexOf('\n\n', at - 1);
  const pb = text.indexOf('\n\n', at);
  const p0 = pa < 0 ? 0 : pa + 2;
  const p1 = pb < 0 ? text.length : pb;
  const para = text.slice(p0, p1);
  let open = null;
  for (const m of para.matchAll(/\\\$|\$\$|\$|\\\(|\\\)|\\\[|\\\]/g)) {
    const t = m[0];
    if (t === '\\$') continue;
    const close = { '\\(': '\\)', '\\[': '\\]', $$: '$$', $: '$' };
    if (!open) {
      if (t === '\\)' || t === '\\]') continue;
      open = { t, i: m.index, after: m.index + t.length };
    } else if (t === close[open.t]) {
      const a = p0 + open.after;
      const b = p0 + m.index;
      if (a <= at && at <= b) {
        return { from: start + p0 + open.i, to: start + b + t.length, tex: text.slice(a, b), display: open.t === '$$' || open.t === '\\[' };
      }
      open = null;
    }
  }
  return null;
}

function envTex(env, body, text, after) {
  let opts = '';
  if (env === 'alignat') { const m = text.slice(after).match(/^\{[^}]*\}/); if (m) { opts = m[0]; body = body.slice(m[0].length); } }
  if (env === 'math') return body;
  if (env === 'displaymath') return body;
  if (env === 'multline') return `\\begin{gathered}${body}\\end{gathered}`;
  if (env === 'flalign') return `\\begin{aligned}${body}\\end{aligned}`;
  if (env === 'eqnarray') return `\\begin{array}{rcl}${body}\\end{array}`;
  return `\\begin{${env}*}${opts}${body}\\end{${env}*}`;
}

const clean = (tex) => tex.replace(/\\label\s*\{[^}]*\}/g, '').replace(/\\(nonumber|notag)\b/g, '');

// \newcommand, \renewcommand, \def and \DeclareMathOperator from the source, for KaTeX
function group(s, i) {
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}
export function macrosFrom(src) {
  const out = {};
  const s = noComments(src);
  for (const m of s.matchAll(/\\(?:re)?newcommand\*?\s*(?:\{\s*(\\[A-Za-z@]+)\s*\}|(\\[A-Za-z@]+))\s*(?:\[(\d)\])?\s*(?:\[[^\]]*\])?\s*/g)) {
    const g = group(s, m.index + m[0].length);
    if (g) out[m[1] || m[2]] = g.body;
  }
  for (const m of s.matchAll(/\\DeclareMathOperator(\*?)\s*\{\s*(\\[A-Za-z@]+)\s*\}\s*/g)) {
    const g = group(s, m.index + m[0].length);
    if (g) out[m[2]] = m[1] ? `\\operatorname*{${g.body}}` : `\\operatorname{${g.body}}`;
  }
  for (const m of s.matchAll(/\\def\s*(\\[A-Za-z@]+)\s*/g)) {
    const g = group(s, m.index + m[0].length);
    if (g) out[m[1]] = g.body;
  }
  return out;
}

let katex = null;
let loading = null;
function loadKatex() {
  if (katex) return Promise.resolve(katex);
  if (!loading) {
    loading = import('katex').then((m) => {
      katex = m.default || m;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL(`katex/katex.min.css?v=${katex.version}`, import.meta.url).href;
      document.head.append(link);
      return katex;
    });
  }
  return loading;
}

/** Draws one formula into an element. */
export const typeset = async (el, tex) => { await loadKatex(); render(el, { tex }, {}); };

function render(el, region, macros) {
  const tex = clean(region.tex).trim();
  if (!tex) { el.innerHTML = '<span class="mp-note">Empty formula</span>'; return; }
  try {
    katex.render(tex, el, { displayMode: true, throwOnError: true, macros: { ...macros }, strict: 'ignore', trust: false, maxExpand: 500 });
  } catch (e) {
    el.innerHTML = '';
    const n = document.createElement('span');
    n.className = 'mp-note';
    n.textContent = `Can't preview yet: ${String(e.message || e).replace(/^KaTeX parse error: /, '').slice(0, 140)}`;
    el.append(n);
  }
}

/** The extension. enabled() and macros() are read each time, so settings and the preamble stay current. */
export function mathPreview({ enabled, macros }) {
  const tip = (state) => {
    if (!enabled()) return null;
    const sel = state.selection.main;
    if (!sel.empty) return null;
    const r = mathAt(state.doc, sel.head);
    if (!r) return null;
    return {
      pos: r.to,
      above: false,
      strictSide: false,
      arrow: false,
      create() {
        const dom = document.createElement('div');
        dom.className = 'math-preview';
        const box = document.createElement('div');
        box.className = 'mp-body';
        dom.append(box);
        let cur = r;
        const draw = () => (katex ? render(box, cur, macros()) : loadKatex().then(() => render(box, cur, macros())).catch(() => { box.innerHTML = '<span class="mp-note">Could not load the equation preview.</span>'; }));
        draw();
        return {
          dom,
          update(u) {
            const next = u.state.field(field);
            if (next && next.tex !== cur.tex) { cur = next; draw(); }
          },
        };
      },
      region: r,
      tex: r.tex,
    };
  };
  // keep the same tooltip while the cursor stays in the same formula, so it is not re-created on every key
  const field = StateField.define({
    create: (state) => tip(state)?.region || null,
    update: (v, tr) => (tr.docChanged || tr.selection ? tip(tr.state)?.region || null : v),
  });
  const tipField = StateField.define({
    create: (state) => tip(state),
    update(v, tr) {
      if (!tr.docChanged && !tr.selection) return v;
      const next = tip(tr.state);
      if (!next) return null;
      // same formula: keep the tooltip (CodeMirror reuses it because create is the same) and just move it
      if (v && tr.changes.mapPos(v.region.from) === next.region.from) return v.pos === next.pos ? v : { ...v, pos: next.pos };
      return next;
    },
    provide: (f) => showTooltip.from(f),
  });
  return [field, tipField, EditorView.baseTheme({
    '.cm-tooltip.math-preview': { padding: '6px 12px', maxWidth: 'min(640px, 90vw)', overflowX: 'auto', borderRadius: '8px' },
  })];
}
