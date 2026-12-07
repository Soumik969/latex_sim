// Code folding for LaTeX: fold \begin{…}…\end{…} environments and whole sections
// (a \section folds up to the next \section or higher heading), like the folding in VS Code.
import { foldService } from '@codemirror/language';

const LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6 };
const HEAD = /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*[[{]/;
const STOP = /^\s*\\(?:end\{document\}|appendix\b|bibliography\b|printbibliography\b|begin\{thebibliography\})/;
const BEGIN = /^\s*\\begin\{([^}]+)\}/;
const MAX_LINES = 20000;
// drop a % comment (but not \%)
const code = (t) => t.replace(/(^|[^\\])%.*$/, '$1');

function sectionRange(state, line, level) {
  let last = line.number;
  const end = Math.min(state.doc.lines, line.number + MAX_LINES);
  for (let n = line.number + 1; n <= end; n++) {
    const t = code(state.doc.line(n).text);
    const h = t.match(HEAD);
    if ((h && LEVEL[h[1]] <= level) || STOP.test(t)) break;
    if (t.trim()) last = n;
  }
  return last > line.number ? { from: line.to, to: state.doc.line(last).to } : null;
}

function envRange(state, line, env) {
  const re = new RegExp(`\\\\(begin|end)\\{${env.replace(/[*]/g, '\\*')}\\}`, 'g');
  let depth = 0;
  const end = Math.min(state.doc.lines, line.number + MAX_LINES);
  for (let n = line.number; n <= end; n++) {
    const t = code(state.doc.line(n).text);
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(t))) {
      depth += m[1] === 'begin' ? 1 : -1;
      if (depth === 0) return n - 1 > line.number ? { from: line.to, to: state.doc.line(n - 1).to } : null;
    }
  }
  return null;
}

export const latexFolding = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  const t = code(line.text);
  const h = t.match(HEAD);
  if (h) return sectionRange(state, line, LEVEL[h[1]]);
  const b = t.match(BEGIN);
  if (b && b[1] !== 'document') return envRange(state, line, b[1]);
  return null;
});
