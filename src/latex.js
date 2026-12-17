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

// Plain-English help for the most common LaTeX errors and warnings (shown in the log and next to the line).
const HELP = [
  [/Undefined control sequence/, 'A command here is misspelled, or it comes from a package that is not loaded. Check the spelling, or add the package with \\usepackage{…} in the preamble.'],
  [/Missing \$ inserted/, 'A maths symbol (such as _ ^ \\alpha or \\frac) is used outside maths. Put it inside $…$, or check for a missing or extra $.'],
  [/Display math should end with \$\$/, 'A $$ is missing or extra. Using \\[ … \\] for displayed equations avoids this.'],
  [/Missing \} inserted|Extra \}, or forgotten|Too many \}'s|Extra \\right|Missing \\right/, 'The braces { } (or \\left … \\right) do not pair up. Look for one that is missing or extra near this line.'],
  [/File ended while scanning|Runaway argument/, 'Something was opened and never closed: usually a { without its }, often several lines above this one.'],
  [/Paragraph ended before .* was complete/, 'A command\'s argument contains a blank line, usually because a closing } is missing.'],
  [/File `[^']+\.(sty|cls)' not found/, 'This package or class is not installed on the compiler, or its name is misspelled in \\usepackage / \\documentclass.'],
  [/File `[^']+' not found|I can't find file|Unable to load picture or PDF file/, 'The file is not in the project, or the name or folder is different. Names are case-sensitive: Figure.PNG is not figure.png.'],
  [/Environment \S+ undefined/, 'This \\begin{…} needs a package (for example amsmath for align), or the environment name is misspelled.'],
  [/\\begin\{[^}]+\} on input line \d+ ended by \\end/, 'A \\begin{…} and its \\end{…} do not match. Check that every environment is closed, in the right order.'],
  [/Misplaced alignment tab character &/, '& only works inside tables and aligned equations. To print an ampersand, write \\&.'],
  [/Extra alignment tab has been changed/, 'This table row has more columns (& signs) than the table defines. Add a column in \\begin{tabular}{…} or remove an &.'],
  [/Missing \\begin\{document\}/, 'There is text before \\begin{document}, or a typo in the preamble made LaTeX think the document had started.'],
  [/Can be used only in preamble/, 'Move this command above \\begin{document}.'],
  [/There's no line here to end/, 'A \\\\ line break is used where no line has started (after a blank line or at the start of a paragraph). Remove it, or use \\vspace{…} for space.'],
  [/Something's wrong--perhaps a missing \\item|Lonely \\item/, 'Text in a list must start with \\item, and \\item only works inside itemize, enumerate or description.'],
  [/Double (superscript|subscript)/, 'Use braces to say what belongs together: x^{a^b} or x_{i,j}, not x^a^b.'],
  [/Missing number, treated as zero/, 'A number or length was expected here, for example \\vspace{1em}. Check for an empty or misspelled value.'],
  [/Illegal unit of measure/, 'A length needs a unit: 2cm, 10pt, 0.5\\linewidth.'],
  [/Unicode character .* not set up for use with LaTeX|Invalid UTF-8/, 'A special character (often from copy and paste, like a curly quote or a symbol) cannot be printed by pdfLaTeX. Replace it with a LaTeX command, or switch the engine to XeLaTeX or LuaLaTeX in Settings.'],
  [/Command \\\S+ already defined/, 'A \\newcommand uses a name that already exists. Use another name, or \\renewcommand to replace it.'],
  [/Option clash for package/, 'The same package is loaded twice with different options. Load it once, with all the options together.'],
  [/Not in outer par mode/, 'A figure or table is placed inside something it cannot be in (another figure, a box or a table). Move it out.'],
  [/Too many unprocessed floats/, 'Too many figures or tables are waiting to be placed. Add \\clearpage after some of them, or use the [H] option from the float package.'],
  [/Dimension too large/, 'A size or coordinate is far too big, often from a mistake in a scale or a plot\'s axis values.'],
  [/Citation .* undefined|There were undefined citations/, 'No entry with this key was found in your .bib file. Check the key, or compile once more so the bibliography is rebuilt.'],
  [/Reference .* undefined|There were undefined references/, 'There is no \\label with this name, or the document needs one more compile to fill in the numbers.'],
  [/Label .* multiply defined|There were multiply-defined labels/, 'Two \\label commands use the same name. Rename one of them.'],
  [/Overfull \\hbox/, 'A line sticks out into the margin, often because of a long word, URL or formula that cannot be split.'],
  [/Underfull \\hbox/, 'A line has too much space in it. Usually harmless; often caused by \\\\ or a forced line break.'],
];
export function explainError(msg) {
  for (const [re, help] of HELP) if (re.test(msg)) return help;
  return '';
}
