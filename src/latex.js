// LaTeX helpers: log parsing, word counting.

/** Parse a LaTeX .log into a list of {type, msg, file, line}. file is the name as it appears in the log. */
export function parseLog(log) {
  const lines = log.replace(/\r/g, '').split('\n');
  const out = [];
  // Track which file is being read: TeX prints "(./file.tex" when it opens a file and ")" when it closes it.
  const stack = [];
  let currentFile = 'document.tex';
  const fileNow = () => [...stack].reverse().find((f) => f && /\.(tex|ltx)$/.test(f)) || 'document.tex';
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (!L.startsWith('!') && !L.startsWith('l.')) {
      for (const m of L.matchAll(/\((\.?\/?[^\s()]+\.[A-Za-z]{2,4})|\(|\)/g)) {
        if (m[0] === ')') stack.pop();
        else stack.push(m[1] ? m[1].replace(/^\.\//, '') : null);
      }
    }
    currentFile = fileNow();
    const fl = L.match(/^(?:\.\/)?([^\s:()][^:()]*\.(?:tex|sty|cls|ltx|bbl|def|cfg)):(\d+): (.*)$/);
    if (fl) {
      if (/^==> Fatal error/.test(fl[3]) || /^Emergency stop/.test(fl[3])) continue;
      let ctx = '';
      for (let j = i + 1; j < Math.min(i + 40, lines.length); j++) {
        const m = lines[j].match(/^l\.(\d+) ?(.*)/);
        if (m) { ctx = m[2]; break; }
      }
      out.push({ type: 'error', msg: fl[3].trim(), file: fl[1], line: +fl[2], ctx });
      continue;
    }
    if (L.startsWith('! ')) {
      let msg = L.slice(2);
      let line = null;
      let ctx = '';
      for (let j = i + 1; j < Math.min(i + 40, lines.length); j++) {
        const m = lines[j].match(/^l\.(\d+) ?(.*)/);
        if (m) { line = +m[1]; ctx = m[2]; break; }
        if (j === i + 1 && lines[j] && !/^(See the|Type|<)/.test(lines[j])) msg += ` ${lines[j].trim()}`;
      }
      out.push({ type: 'error', msg: msg.trim(), file: currentFile, line, ctx });
    } else if (/^(LaTeX|Package|Class) ?(\S+ )?Warning:/.test(L) || /^LaTeX Font Warning:/.test(L)) {
      let msg = L;
      for (let k = i + 1; k < Math.min(i + 6, lines.length) && lines[k].trim() && /^\s*\(?[\w-]*\)?\s/.test(lines[k]); k++) msg += ` ${lines[k].trim()}`;
      const m = msg.match(/on input line (\d+)/);
      if (/Font Warning/.test(msg)) continue;
      out.push({ type: 'warning', msg: msg.replace(/\s+/g, ' '), file: currentFile, line: m ? +m[1] : null });
    } else if (/^(Overfull|Underfull) \\[hv]box/.test(L)) {
      const m = L.match(/lines? (\d+)/);
      out.push({ type: 'typesetting', msg: L, file: currentFile, line: m ? +m[1] : null });
    }
  }
  // drop exact duplicates
  const seen = new Set();
  return out.filter((e) => { const k = `${e.type}|${e.msg}|${e.file}|${e.line}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Approximate word count of LaTeX source (like Overleaf's): text words, headers, captions; no commands/math. */
export function countWords(tex, isMain) {
  let t = tex.replace(/(^|[^\\])%.*$/gm, '$1');
  if (isMain) {
    const b = t.indexOf('\\begin{document}');
    if (b >= 0) t = t.slice(b + 16);
    const e = t.indexOf('\\end{document}');
    if (e >= 0) t = t.slice(0, e);
  }
  let mathWords = 0;
  const countMath = () => { mathWords++; return ' '; };
  t = t.replace(/\\begin\{(equation|align|gather|multline|eqnarray|displaymath|math)\*?\}[\s\S]*?\\end\{\1\*?\}/g, countMath)
    .replace(/\$\$[\s\S]*?\$\$/g, countMath)
    .replace(/\\\[[\s\S]*?\\\]/g, countMath)
    .replace(/\\\([\s\S]*?\\\)/g, countMath)
    .replace(/(^|[^\\])\$[^$]*?[^\\]\$/g, (m, a) => { mathWords++; return `${a} `; });
  // commands whose arguments are not text
  t = t.replace(/\\(label|ref|eqref|cite\w*|includegraphics|input|include|bibliography\w*|usepackage|documentclass|url|href|begin|end|vspace|hspace|newcommand|renewcommand|pageref|autoref|cref|Cref)\*?(\[[^\]]*\])*(\{[^}]*\})?/g, ' ')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, ' ')
    .replace(/\\./g, ' ')
    .replace(/[{}&~]/g, ' ');
  const words = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
  return { words: words.length, math: mathWords };
}
