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

// How many letters have to change to make one word of the other (small words only, so it is quick).
// Two letters in the wrong order are the most common mistake of all: they count a little less than one letter
function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let before = [], row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 0.9);
    }
    before = row; row = next;
  }
  return row[b.length];
}
/** The command somebody probably meant: one letter off, or two in a long name. Nothing for a name that exists: then a package is missing. */
export function closest(name, known) {
  if (name.length < 2 || known.includes(name)) return '';
  let best = '', d = name.length > 5 ? 3 : 2;
  for (const k of known) { const x = distance(name, k); if (x > 0 && x < d) { d = x; best = k; } }
  return best;
}
const IN_WORDS = [
  [/File [`']([^']+)' not found/, (m) => `The file \`${m[1]}\` is missing`],
  [/Environment (\S+) undefined/, (m) => `There is no environment \`${m[1]}\``],
  [/\\begin\{([^}]*)\} on input line (\d+) ended by \\end\{([^}]*)\}/, (m) => `\`\\begin{${m[1]}}\` is closed by \`\\end{${m[3]}}\``],
  [/Missing \$ inserted/, () => 'Maths outside of dollar signs'],
  [/Missing [}{] inserted|Extra \}, or forgotten|Too many \}'s/, () => 'The braces do not match'],
  [/Runaway argument|Paragraph ended before|File ended while scanning/, () => 'A brace is opened but never closed'],
  [/Misplaced alignment tab character &/, () => 'An `&` stands where it is not allowed'],
  [/Extra alignment tab/, () => 'This table row has too many columns'],
  [/Missing \\begin\{document\}/, () => 'There is text before `\\begin{document}`'],
  [/Double (superscript|subscript)/, (m) => `Two ${m[1]}s in a row`],
  [/Unicode character (\S+)/, (m) => `LaTeX cannot print the character ${m[1]}`],
  [/Command (\\\S+) already defined/, (m) => `\`${m[1]}\` exists already`],
  [/Option clash for package (\S+?)\.?$/, (m) => `The package ${m[1]} is loaded twice`],
  [/Can be used only in preamble/, () => 'This command belongs above `\\begin{document}`'],
  [/Undefined control sequence/, () => 'LaTeX does not know a command here'],
  [/Citation [`']([^']+)'.*undefined/, (m) => `\`${m[1]}\` is not in your .bib files`],
  [/Reference [`']([^']+)'.*undefined/, (m) => `Nothing has the label \`${m[1]}\``],
  [/There were undefined references/, () => 'Some references point to nothing'],
  [/There were undefined citations/, () => 'Some citations are not in your .bib files'],
  [/Label [`']([^']+)' multiply defined/, (m) => `The label \`${m[1]}\` is used twice`],
  [/Label\(s\) may have changed/, () => 'References need one more compile'],
  [/Overfull \\hbox \(([\d.]+)pt too wide\)/, (m) => `A line is ${Math.max(1, Math.round(+m[1]))} pt too wide`],
  [/Overfull \\vbox \(([\d.]+)pt too high\)/, (m) => `A page is ${Math.max(1, Math.round(+m[1]))} pt too full`],
  [/Underfull \\hbox/, () => 'A line has wide gaps'],
  [/Underfull \\vbox/, () => 'A page has wide gaps'],
];
/** One entry of the log in plain words: { title, help }. Words between backticks are code. known: the commands we know, for "Did you mean". */
export function inWords(e, known = []) {
  const help = explainError(e.msg);
  if (/Undefined control sequence/.test(e.msg)) {
    const cmd = [...(e.ctx || '').matchAll(/\\([A-Za-z@]+)/g)].at(-1)?.[1];
    if (cmd) {
      const meant = closest(cmd, known);
      return { title: `LaTeX does not know \`\\${cmd}\``, help: meant ? `Check the spelling. Did you mean \`\\${meant}\`?` : 'Check the spelling, or load the package that brings this command.' };
    }
  }
  for (const [re, say] of IN_WORDS) { const m = e.msg.match(re); if (m) return { title: say(m), help }; }
  const short = e.msg.replace(/^LaTeX (Font )?(Error|Warning): */, '').replace(/^(Package|Class) (\S+) (Error|Warning): */, '$2: ').replace(/ on input line \d+\.?$/, '');
  return { title: short.length > 110 ? `${short.slice(0, 108)}…` : short, help };
}
