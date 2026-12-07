// Grammar and spelling check with LanguageTool (https://languagetool.org).
// LaTeX markup is blanked out with spaces (keeping every character position), so the
// results map straight back onto the source.

const SKIP_ENVS = 'equation|equation\\*|align|align\\*|gather|gather\\*|multline|multline\\*|eqnarray|eqnarray\\*|displaymath|math|figure|figure\\*|table|table\\*|tabular|tabularx|longtable|verbatim|lstlisting|minted|tikzpicture|algorithm|algorithmic|thebibliography|filecontents';
const KEEP_ARG = 'textbf|textit|emph|underline|textsc|textrm|textsf|texttt|section|subsection|subsubsection|chapter|paragraph|part|caption|footnote|title|item|textup|textsl|mbox|text';
const PLACEHOLDER_ARG = 'ref|eqref|autoref|cref|Cref|pageref|cite|citep|citet|parencite|textcite|autocite';

const blank = (s) => s.replace(/[^\n]/g, ' ');
// replace a match by a short placeholder word, padded with spaces to the same length
const placeholder = (s, word) => (s.length >= word.length ? word + blank(s.slice(word.length)) : blank(s));

export function maskLatex(text) {
  let t = text;
  // preamble
  const b = t.indexOf('\\begin{document}');
  if (b > 0) t = blank(t.slice(0, b)) + t.slice(b);
  // comments (not \%)
  t = t.replace(/(^|[^\\])(%[^\n]*)/g, (m, a, c) => a + blank(c));
  // whole environments that are not prose
  t = t.replace(new RegExp(`\\\\begin\\{(${SKIP_ENVS})\\}[\\s\\S]*?\\\\end\\{\\1\\}`, 'g'), blank);
  // display and inline math
  t = t.replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, blank);
  t = t.replace(/\\\([\s\S]*?\\\)|(?<!\\)\$(?:\\\$|[^$])+?\$/g, (m) => placeholder(m, 'X'));
  // references and citations read as a number
  t = t.replace(new RegExp(`~?\\\\(${PLACEHOLDER_ARG})\\*?(\\[[^\\]]*\\])*\\{[^}]*\\}`, 'g'), (m) => placeholder(m.replace(/^~/, ' '), m.startsWith('~') ? ' 1' : '1'));
  // commands whose argument is prose: drop the command and braces, keep the words
  t = t.replace(new RegExp(`\\\\(${KEEP_ARG})\\*?(\\[[^\\]]*\\])?\\{`, 'g'), blank);
  t = t.replace(new RegExp(`\\\\item\\b(\\[[^\\]]*\\])?`, 'g'), blank);
  // other commands with arguments that are not prose (labels, files, packages, environments)
  t = t.replace(/\\(?:label|input|include|includegraphics|usepackage|documentclass|begin|end|bibliography|bibliographystyle|url|href|hspace|vspace|newcommand|renewcommand|setlength|addbibresource)\*?(\[[^\]]*\])*(\{[^}]*\})*/g, blank);
  // remaining commands, special characters and braces
  t = t.replace(/\\[A-Za-z@]+\*?/g, blank);
  t = t.replace(/\\\\|\\[,;:! ]/g, blank);
  t = t.replace(/[{}]/g, ' ').replace(/~/g, ' ');
  t = t.replace(/\\([%&#_$])/g, ' $1');
  return t;
}

const DISABLED = ['WHITESPACE_RULE', 'COMMA_PARENTHESIS_WHITESPACE', 'EN_QUOTES', 'UPPERCASE_SENTENCE_START', 'PUNCTUATION_PARAGRAPH_END', 'SENTENCE_WHITESPACE', 'DASH_RULE', 'EN_UNPAIRED_BRACKETS', 'ARROWS', 'DOUBLE_PUNCTUATION', 'CONSECUTIVE_SPACES'];

// returns [{from, to, message, short, replacements, type}]
export async function checkGrammar(text, { url = 'https://api.languagetool.org/v2/check', language = 'auto', onProgress = () => {} } = {}) {
  const masked = maskLatex(text);
  // split into chunks of at most ~15 KB at paragraph breaks (the free API allows 20 KB per request)
  const chunks = [];
  let start = 0;
  while (start < masked.length) {
    let end = Math.min(masked.length, start + 15000);
    if (end < masked.length) {
      const br = masked.lastIndexOf('\n\n', end);
      if (br > start + 2000) end = br;
    }
    if (masked.slice(start, end).trim()) chunks.push([start, end]);
    start = end;
  }
  const out = [];
  for (let i = 0; i < chunks.length; i++) {
    onProgress(i + 1, chunks.length);
    const [s, e] = chunks[i];
    const body = new URLSearchParams({ text: masked.slice(s, e), language, disabledRules: DISABLED.join(','), ...(language === 'auto' ? { preferredVariants: 'en-US' } : {}) });
    let res;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(url, { method: 'POST', body });
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    }
    if (!res.ok) throw new Error(res.status === 413 ? 'This file is too long for the free grammar checker.' : res.status === 429 ? 'The free grammar checker is busy. Try again in a minute.' : `Grammar checker error ${res.status}`);
    const j = await res.json();
    for (const m of j.matches || []) {
      const from = s + m.offset;
      const to = from + m.length;
      const word = text.slice(from, to);
      if (!word.trim() || /[\\{}$]/.test(word)) continue; // touches LaTeX markup
      out.push({
        from, to, message: m.message, short: m.shortMessage || m.rule?.description || '',
        replacements: (m.replacements || []).slice(0, 4).map((r) => r.value),
        type: m.rule?.issueType === 'misspelling' ? 'spelling' : m.rule?.issueType === 'style' || m.rule?.category?.id === 'STYLE' ? 'style' : 'grammar',
      });
    }
    if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 3100)); // stay under 20 requests a minute
  }
  return out;
}
