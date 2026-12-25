// LaTeX autocomplete: \cite keys from .bib files, \ref labels, file names, environments and common commands.
import { snippet } from '@codemirror/autocomplete';

const CITE = /\\(?:cite[tp]?|citeauthor|citeyear|parencite|textcite|autocite|footcite|fullcite|nocite|Cite|Parencite|Textcite)\*?(?:\[[^\]]*\]){0,2}\{([^}]*)$/;
const REF = /\\(?:ref|eqref|autoref|Autoref|cref|Cref|pageref|nameref|vref|Vref|cpageref)\*?\{([^}]*)$/;
const INPUT = /\\(?:input|include|subfile|includeonly)\{([^}]*)$/;
const GRAPHICS = /\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]*)$/;
const BIB = /\\(?:bibliography|addbibresource)\{([^}]*)$/;
const BEGIN = /\\(?:begin|end)\{([A-Za-z*]*)$/;
const CMD = /\\([A-Za-z]*)$/;

const ENVS = {
  figure: 'figure}[htbp]\n\t\\centering\n\t\\includegraphics[width=0.8\\linewidth]{${file}}\n\t\\caption{${caption}}\n\t\\label{fig:${label}}\n\\end{figure}',
  table: 'table}[htbp]\n\t\\centering\n\t\\caption{${caption}}\n\t\\label{tab:${label}}\n\t\\begin{tabular}{${lcr}}\n\t\t\\hline\n\t\t${A} & B & C \\\\\n\t\t\\hline\n\t\\end{tabular}\n\\end{table}',
  tabular: 'tabular}{${lcr}}\n\t${A} & B & C \\\\\n\\end{tabular}',
  equation: 'equation}\n\t${}\n\t\\label{eq:${label}}\n\\end{equation}',
  'equation*': 'equation*}\n\t${}\n\\end{equation*}',
  align: 'align}\n\t${a} &= b \\\\\n\t c &= d\n\\end{align}',
  'align*': 'align*}\n\t${a} &= b \\\\\n\t c &= d\n\\end{align*}',
  gather: 'gather}\n\t${}\n\\end{gather}',
  multline: 'multline}\n\t${}\n\\end{multline}',
  itemize: 'itemize}\n\t\\item ${}\n\\end{itemize}',
  enumerate: 'enumerate}\n\t\\item ${}\n\\end{enumerate}',
  description: 'description}\n\t\\item[${term}] ${}\n\\end{description}',
  abstract: 'abstract}\n\t${}\n\\end{abstract}',
  center: 'center}\n\t${}\n\\end{center}',
  minipage: 'minipage}{${0.45}\\linewidth}\n\t${}\n\\end{minipage}',
  subfigure: 'subfigure}{${0.45}\\linewidth}\n\t\\centering\n\t\\includegraphics[width=\\linewidth]{${file}}\n\t\\caption{${caption}}\n\\end{subfigure}',
  quote: 'quote}\n\t${}\n\\end{quote}',
  verbatim: 'verbatim}\n${}\n\\end{verbatim}',
  lstlisting: 'lstlisting}[language=${Python}]\n${}\n\\end{lstlisting}',
  frame: 'frame}{${Title}}\n\t${}\n\\end{frame}',
  columns: 'columns}\n\t\\column{0.5\\textwidth}\n\t${}\n\t\\column{0.5\\textwidth}\n\\end{columns}',
  theorem: 'theorem}\n\t${}\n\\end{theorem}',
  lemma: 'lemma}\n\t${}\n\\end{lemma}',
  definition: 'definition}\n\t${}\n\\end{definition}',
  proof: 'proof}\n\t${}\n\\end{proof}',
  cases: 'cases}\n\t${a} & \\text{if } ${x} \\\\\n\tb & \\text{otherwise}\n\\end{cases}',
  pmatrix: 'pmatrix}\n\t${a} & b \\\\\n\tc & d\n\\end{pmatrix}',
  bmatrix: 'bmatrix}\n\t${a} & b \\\\\n\tc & d\n\\end{bmatrix}',
  array: 'array}{${cc}}\n\t${a} & b\n\\end{array}',
  thebibliography: 'thebibliography}{99}\n\t\\bibitem{${key}} ${}\n\\end{thebibliography}',
  tikzpicture: 'tikzpicture}\n\t${}\n\\end{tikzpicture}',
  document: 'document}\n${}\n\\end{document}',
};

// [name, template (after the backslash), description]
const CMDS = [
  ['section', 'section{${}}', 'Section heading'], ['subsection', 'subsection{${}}', 'Subsection heading'], ['subsubsection', 'subsubsection{${}}', 'Subsubsection heading'],
  ['chapter', 'chapter{${}}', 'Chapter heading'], ['paragraph', 'paragraph{${}}', 'Paragraph heading'], ['part', 'part{${}}', 'Part heading'],
  ['section*', 'section*{${}}', 'Unnumbered section'], ['chapter*', 'chapter*{${}}', 'Unnumbered chapter'],
  ['label', 'label{${}}', 'Label for \\ref'], ['ref', 'ref{${}}', 'Reference a label'], ['eqref', 'eqref{${}}', 'Reference an equation'], ['autoref', 'autoref{${}}', 'Reference with name'], ['cref', 'cref{${}}', 'Clever reference'], ['pageref', 'pageref{${}}', 'Page of a label'],
  ['cite', 'cite{${}}', 'Citation'], ['citep', 'citep{${}}', 'Citation (natbib, in parentheses)'], ['citet', 'citet{${}}', 'Citation (natbib, textual)'], ['parencite', 'parencite{${}}', 'Citation (biblatex)'], ['textcite', 'textcite{${}}', 'Citation (biblatex)'],
  ['begin', 'begin{${}}', 'Start an environment'], ['end', 'end{${}}', 'End an environment'], ['item', 'item ', 'List item'],
  ['textbf', 'textbf{${}}', 'Bold'], ['textit', 'textit{${}}', 'Italic'], ['emph', 'emph{${}}', 'Emphasis'], ['underline', 'underline{${}}', 'Underline'], ['texttt', 'texttt{${}}', 'Monospace'], ['textsc', 'textsc{${}}', 'Small caps'], ['textrm', 'textrm{${}}', 'Roman'], ['textsf', 'textsf{${}}', 'Sans serif'], ['textcolor', 'textcolor{${red}}{${}}', 'Colored text'],
  ['footnote', 'footnote{${}}', 'Footnote'], ['url', 'url{${}}', 'URL'], ['href', 'href{${url}}{${text}}', 'Link'],
  ['includegraphics', 'includegraphics[width=${0.8}\\linewidth]{${}}', 'Insert image'], ['caption', 'caption{${}}', 'Caption'], ['centering', 'centering', 'Center contents'],
  ['input', 'input{${}}', 'Insert another file'], ['include', 'include{${}}', 'Include a chapter file'],
  ['frac', 'frac{${a}}{${b}}', 'Fraction'], ['sqrt', 'sqrt{${}}', 'Square root'], ['sum', 'sum_{${i=1}}^{${n}}', 'Sum'], ['prod', 'prod_{${i=1}}^{${n}}', 'Product'], ['int', 'int_{${a}}^{${b}}', 'Integral'], ['lim', 'lim_{${x \\to \\infty}}', 'Limit'],
  ['left(', 'left( ${} \\right)', 'Scaled parentheses'], ['left[', 'left[ ${} \\right]', 'Scaled brackets'], ['mathbf', 'mathbf{${}}', 'Bold math'], ['mathrm', 'mathrm{${}}', 'Upright math'], ['mathcal', 'mathcal{${}}', 'Calligraphic'], ['mathbb', 'mathbb{${}}', 'Blackboard bold'], ['text', 'text{${}}', 'Text in math'], ['operatorname', 'operatorname{${}}', 'Operator name'],
  ['hat', 'hat{${}}', 'Hat accent'], ['bar', 'bar{${}}', 'Bar accent'], ['vec', 'vec{${}}', 'Vector arrow'], ['dot', 'dot{${}}', 'Dot accent'], ['tilde', 'tilde{${}}', 'Tilde accent'], ['overline', 'overline{${}}', 'Overline'],
  ...['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',
    'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega'].map((g) => [g, g, 'Greek letter']),
  ...['infty', 'partial', 'nabla', 'times', 'cdot', 'cdots', 'ldots', 'dots', 'pm', 'mp', 'leq', 'geq', 'neq', 'approx', 'equiv', 'sim', 'propto', 'in', 'notin', 'subset', 'subseteq', 'cup', 'cap', 'forall', 'exists', 'rightarrow', 'leftarrow', 'Rightarrow', 'Leftrightarrow', 'to', 'mapsto', 'langle', 'rangle', 'quad', 'qquad', 'degree'].map((g) => [g, g, 'Symbol']),
  ['newcommand', 'newcommand{\\${name}}[${1}]{${}}', 'Define a command'], ['renewcommand', 'renewcommand{\\${name}}{${}}', 'Redefine a command'],
  ['usepackage', 'usepackage{${}}', 'Load a package'], ['documentclass', 'documentclass[${11pt}]{${article}}', 'Document class'],
  ['title', 'title{${}}', 'Title'], ['author', 'author{${}}', 'Author'], ['date', 'date{${\\today}}', 'Date'], ['maketitle', 'maketitle', 'Print the title'], ['today', 'today', "Today's date"],
  ['tableofcontents', 'tableofcontents', 'Table of contents'], ['listoffigures', 'listoffigures', 'List of figures'], ['listoftables', 'listoftables', 'List of tables'],
  ['bibliography', 'bibliography{${}}', 'BibTeX file'], ['bibliographystyle', 'bibliographystyle{${plain}}', 'BibTeX style'], ['addbibresource', 'addbibresource{${}}', 'biblatex .bib file'], ['printbibliography', 'printbibliography', 'Print bibliography (biblatex)'],
  ['newpage', 'newpage', 'New page'], ['clearpage', 'clearpage', 'Flush floats, new page'], ['noindent', 'noindent', 'No indent'], ['vspace', 'vspace{${1em}}', 'Vertical space'], ['hspace', 'hspace{${1em}}', 'Horizontal space'], ['linewidth', 'linewidth', 'Line width'], ['textwidth', 'textwidth', 'Text width'],
  ['hline', 'hline', 'Horizontal table line'], ['multicolumn', 'multicolumn{${2}}{${c}}{${}}', 'Merge columns'], ['appendix', 'appendix', 'Start appendices'],
  ['si', 'si{${}}', 'Unit (siunitx)'], ['SI', 'SI{${1}}{${}}', 'Number + unit (siunitx)'], ['num', 'num{${}}', 'Number (siunitx)'],
];

/** The names of all commands we know, without the backslash */
export const COMMANDS = CMDS.map(([n]) => n).filter((n) => /^[A-Za-z]+$/.test(n));

const options = (labels, kind) => labels.map((x) => (typeof x === 'string' ? { label: x, type: kind } : { type: kind, ...x }));

// view-independent helpers to read project content
export function collectProjectData(files) {
  const labels = new Map();
  const cites = new Map();
  const cmds = new Map();
  for (const F of files) {
    if (F.folder || F.binary || !F.ytext) continue;
    const text = F.ytext.toString();
    if (/\.bib$/i.test(F.name)) {
      for (const m of text.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n\s*@|$)/g)) {
        if (/^(string|comment|preamble)$/i.test(m[1])) continue;
        const title = (m[3].match(/\btitle\s*=\s*[{"]+([^}"]*)/i) || [])[1];
        const author = (m[3].match(/\bauthor\s*=\s*[{"]+([^}"]*)/i) || [])[1];
        const year = (m[3].match(/\byear\s*=\s*[{"]*(\d{4})/i) || [])[1];
        cites.set(m[2], { label: m[2], detail: [author?.split(/\s+and\s+/)[0], year].filter(Boolean).join(', '), info: title || undefined });
      }
    } else if (/\.(tex|sty|cls|ltx)$/i.test(F.name)) {
      for (const m of text.matchAll(/\\label\{([^}]+)\}/g)) labels.set(m[1], { label: m[1], detail: F.name });
      for (const m of text.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g)) cites.set(m[1], { label: m[1], detail: F.name });
      for (const m of text.matchAll(/\\(?:re)?newcommand\*?\{?\\([A-Za-z]+)\}?(?:\[(\d)\])?/g)) cmds.set(m[1], { n: Number(m[2] || 0), file: F.name });
      for (const m of text.matchAll(/\\DeclareMathOperator\*?\{?\\([A-Za-z]+)\}?/g)) cmds.set(m[1], { n: 0, file: F.name });
    }
  }
  return { labels: [...labels.values()], cites: [...cites.values()], cmds };
}

// files: () => list of project files (with .name, .binary, .folder, .ytext)
export function latexCompletions(getFiles) {
  return (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    if (/(^|[^\\])%/.test(before.replace(/\\%/g, ''))) return null; // inside a comment
    const files = getFiles();
    const names = files.filter((F) => !F.folder).map((F) => F.name);
    const listItem = (m) => {
      const inner = m[1];
      const start = ctx.pos - (inner.length - inner.lastIndexOf(',') - 1);
      return start;
    };
    let m;
    if ((m = before.match(CITE))) {
      const { cites } = collectProjectData(files);
      let from = listItem(m);
      while (from < ctx.pos && ctx.state.sliceDoc(from, from + 1) === ' ') from++;
      return { from, options: options(cites, 'cite'), validFor: /^[^,}\s]*$/ };
    }
    if ((m = before.match(REF))) {
      const { labels } = collectProjectData(files);
      return { from: listItem(m), options: options(labels, 'label'), validFor: /^[^,}]*$/ };
    }
    if ((m = before.match(GRAPHICS))) {
      const imgs = names.filter((n) => /\.(png|jpe?g|pdf|eps|svg|gif|webp)$/i.test(n));
      return { from: ctx.pos - m[1].length, options: imgs.map((n) => ({ label: n, type: 'file' })), validFor: /^[^}]*$/ };
    }
    if ((m = before.match(INPUT))) {
      const tex = names.filter((n) => /\.tex$/i.test(n)).map((n) => n.replace(/\.tex$/i, ''));
      return { from: ctx.pos - m[1].length, options: tex.map((n) => ({ label: n, type: 'file' })), validFor: /^[^}]*$/ };
    }
    if ((m = before.match(BIB))) {
      const bibs = names.filter((n) => /\.bib$/i.test(n)).map((n) => (/addbibresource/.test(before) ? n : n.replace(/\.bib$/i, '')));
      return { from: listItem(m), options: bibs.map((n) => ({ label: n, type: 'file' })), validFor: /^[^,}]*$/ };
    }
    if ((m = before.match(BEGIN))) {
      const from = ctx.pos - m[1].length;
      if (/\\end\{[A-Za-z*]*$/.test(before)) return { from, options: Object.keys(ENVS).map((e) => ({ label: e, type: 'type' })), validFor: /^[A-Za-z*]*$/ };
      return {
        from,
        options: Object.entries(ENVS).map(([name, tpl]) => ({
          label: name, type: 'type', detail: 'environment',
          apply: (view, completion, f, t) => {
            const after = view.state.sliceDoc(t, t + 1) === '}' ? t + 1 : t; // closeBrackets may have inserted "}"
            snippet(tpl)(view, completion, f, after);
          },
        })),
        validFor: /^[A-Za-z*]*$/,
      };
    }
    if ((m = before.match(CMD)) && (m[1].length || ctx.explicit)) {
      const { cmds } = collectProjectData(files);
      const own = [...cmds.entries()].map(([name, c]) => ({
        label: `\\${name}`, type: 'function', detail: `your command (${c.file})`,
        apply: c.n ? (view, completion, f, t) => snippet(`\\${name}${'{${}}'.repeat(c.n)}`)(view, completion, f, t) : `\\${name}`,
      }));
      const std = CMDS.map(([name, tpl, info]) => ({
        label: `\\${name}`, type: /^[a-zA-Z]+$/.test(tpl) ? 'keyword' : 'function', detail: info,
        apply: /\$\{/.test(tpl) ? (view, completion, f, t) => {
          const after = /\{\$\{\}\}$/.test(tpl) && view.state.sliceDoc(t, t + 1) === '}' ? t + 1 : t;
          snippet(`\\${tpl}`)(view, completion, f, after);
        } : `\\${tpl}`,
      }));
      return { from: ctx.pos - m[1].length - 1, options: [...own, ...std], validFor: /^\\[A-Za-z*(\[]*$/ };
    }
    return null;
  };
}
