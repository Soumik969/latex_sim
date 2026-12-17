// Starter templates for new projects. Each template is a list of { name, text }; the first file is the main file.
const r = String.raw;

export const TEMPLATES = [
  {
    id: 'article',
    title: 'Article',
    desc: 'A plain paper with sections, maths and a bibliography.',
    files: [
      { name: 'main.tex', text: r`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage[margin=1in]{geometry}
\usepackage{hyperref}

\title{My Paper}
\author{Our Team}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
A short summary of the paper.
\end{abstract}

\section{Introduction}
Hello, world! Here is an equation:
\begin{equation}
  E = mc^2 \label{eq:einstein}
\end{equation}
Equation~\eqref{eq:einstein} is famous~\cite{einstein1905}.

\section{Conclusion}
Write your conclusion here.

\bibliographystyle{plain}
\bibliography{refs}

\end{document}
` },
      { name: 'refs.bib', text: r`@article{einstein1905,
  author  = {Albert Einstein},
  title   = {Ist die Tr{\"a}gheit eines K{\"o}rpers von seinem Energieinhalt abh{\"a}ngig?},
  journal = {Annalen der Physik},
  volume  = {323},
  number  = {13},
  pages   = {639--641},
  year    = {1905}
}
` },
    ],
  },
  {
    id: 'thesis',
    title: 'Thesis / Report',
    desc: 'Chapters in separate files, table of contents, bibliography.',
    files: [
      { name: 'main.tex', text: r`\documentclass[12pt,a4paper]{report}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage[margin=2.5cm]{geometry}
\usepackage{setspace}
\usepackage{hyperref}
\onehalfspacing

\title{Thesis Title}
\author{Your Name\\[1em]\small Department, University}
\date{\today}

\begin{document}
\maketitle
\tableofcontents

\include{chapters/introduction}
\include{chapters/methods}

\bibliographystyle{plain}
\bibliography{refs}
\end{document}
` },
      { name: 'chapters/introduction.tex', text: r`\chapter{Introduction}
\label{ch:intro}
This chapter introduces the topic~\cite{knuth1984}.
` },
      { name: 'chapters/methods.tex', text: r`\chapter{Methods}
\label{ch:methods}
As described in Chapter~\ref{ch:intro}, \ldots
` },
      { name: 'refs.bib', text: r`@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The {\TeX}book},
  publisher = {Addison-Wesley},
  year      = {1984}
}
` },
    ],
  },
  {
    id: 'ieee',
    title: 'IEEE Conference',
    desc: 'Two-column IEEEtran conference paper.',
    files: [
      { name: 'main.tex', text: r`\documentclass[conference]{IEEEtran}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{cite}

\begin{document}
\title{Paper Title}
\author{\IEEEauthorblockN{First Author}
\IEEEauthorblockA{Department\\University\\City, Country\\email@university.edu}
\and
\IEEEauthorblockN{Second Author}
\IEEEauthorblockA{Department\\University\\City, Country\\email@university.edu}}
\maketitle

\begin{abstract}
This document is a template for IEEE conference papers.
\end{abstract}

\begin{IEEEkeywords}
keyword one, keyword two
\end{IEEEkeywords}

\section{Introduction}
Write your introduction here~\cite{ref1}.

\section{Method}
\begin{equation}
  y = ax + b
\end{equation}

\section{Conclusion}
Conclude here.

\bibliographystyle{IEEEtran}
\bibliography{refs}
\end{document}
` },
      { name: 'refs.bib', text: r`@inproceedings{ref1,
  author    = {A. Author and B. Author},
  title     = {An Example Paper},
  booktitle = {Proc. Example Conference},
  year      = {2024},
  pages     = {1--4}
}
` },
    ],
  },
  {
    id: 'beamer',
    title: 'Presentation',
    desc: 'Beamer slides.',
    files: [
      { name: 'main.tex', text: r`\documentclass{beamer}
\usetheme{Madrid}
\usepackage{amsmath}

\title{Presentation Title}
\author{Your Name}
\institute{University}
\date{\today}

\begin{document}
\frame{\titlepage}

\begin{frame}{Outline}
  \tableofcontents
\end{frame}

\section{Introduction}
\begin{frame}{Introduction}
  \begin{itemize}
    \item First point
    \item Second point
    \item An equation: \(E = mc^2\)
  \end{itemize}
\end{frame}

\section{Results}
\begin{frame}{Results}
  \begin{columns}
    \column{0.5\textwidth} Left column
    \column{0.5\textwidth} Right column
  \end{columns}
\end{frame}
\end{document}
` },
    ],
  },
  {
    id: 'cv',
    title: 'CV / Résumé',
    desc: 'A clean one-page CV.',
    files: [
      { name: 'main.tex', text: r`\documentclass[11pt]{article}
\usepackage[margin=0.8in]{geometry}
\usepackage[hidelinks]{hyperref}
\usepackage{enumitem}
\setlist{nosep, leftmargin=*}
\pagestyle{empty}
\setlength{\parindent}{0pt}

\newcommand{\cvsection}[1]{\vspace{10pt}{\large\bfseries #1}\\[-6pt]\rule{\textwidth}{0.6pt}\\[2pt]}
\newcommand{\entry}[4]{\textbf{#1} \hfill #2\\ \textit{#3} \hfill \textit{#4}\\[2pt]}

\begin{document}
{\LARGE\bfseries Your Name}\\[4pt]
email@example.com \textbullet{} +00 000 000 000 \textbullet{} \href{https://github.com/}{github.com/you}

\cvsection{Education}
\entry{University Name}{2022 -- present}{M.Sc. in Subject}{City}
\entry{College Name}{2018 -- 2022}{B.Sc. in Subject}{City}

\cvsection{Experience}
\entry{Research Assistant}{2023 -- present}{Lab Name}{City}
\begin{itemize}
  \item Did something important.
  \item Did something else.
\end{itemize}

\cvsection{Skills}
Python, \LaTeX, Data analysis
\end{document}
` },
    ],
  },
  {
    id: 'letter',
    title: 'Letter',
    desc: 'A formal letter.',
    files: [
      { name: 'main.tex', text: r`\documentclass{letter}
\usepackage[margin=1in]{geometry}
\signature{Your Name}
\address{Your Address\\City, Country}

\begin{document}
\begin{letter}{Recipient Name\\Organisation\\Address}
\opening{Dear Sir or Madam,}

Write your letter here.

\closing{Yours faithfully,}
\end{letter}
\end{document}
` },
    ],
  },
  {
    id: 'poster',
    title: 'Poster',
    desc: 'A0 conference poster with blocks in two columns (tikzposter).',
    files: [
      { name: 'main.tex', text: r`\documentclass[25pt, a0paper, portrait]{tikzposter}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{booktabs}

\title{Your Poster Title: Say What You Found}
\author{First Author, Second Author}
\institute{Department, University, City}

% black on white with one blue; change the HTML colour below to restyle the whole poster
\definecolorstyle{plain}{
  \definecolor{colorOne}{HTML}{1B4BC2}
  \definecolor{colorTwo}{HTML}{16181D}
  \definecolor{colorThree}{HTML}{5A606B}
}{
  \colorlet{backgroundcolor}{white}
  \colorlet{framecolor}{colorOne}
  \colorlet{titlefgcolor}{colorTwo}
  \colorlet{titlebgcolor}{white}
  \colorlet{blocktitlebgcolor}{colorOne}
  \colorlet{blocktitlefgcolor}{white}
  \colorlet{blockbodybgcolor}{white}
  \colorlet{blockbodyfgcolor}{colorTwo}
  \colorlet{innerblocktitlebgcolor}{colorOne}
  \colorlet{innerblocktitlefgcolor}{white}
  \colorlet{innerblockbodybgcolor}{white}
  \colorlet{innerblockbodyfgcolor}{colorTwo}
  \colorlet{notefgcolor}{colorTwo}
  \colorlet{notebgcolor}{white}
  \colorlet{noteframecolor}{colorOne}
}
\usetheme{Default}
\usecolorstyle{plain}

\begin{document}
\maketitle

\begin{columns}
  \column{0.5}
  \block{Background}{
    Say in two or three sentences why the question matters. Keep the text short:
    a poster is read from a few steps away.
    \begin{itemize}
      \item One key fact that the reader needs.
      \item Another key fact, with a number if you have one.
      \item The gap in knowledge that this work fills.
    \end{itemize}
  }
  \block{Method}{
    Describe what you did in a few lines. An equation is fine:
    \begin{equation}
      E = mc^2
    \end{equation}
    Explain each symbol once, and keep the rest for the paper.
  }
  \block{Data}{
    \begin{center}
      \fbox{\parbox[c][9cm][c]{0.85\linewidth}{\centering Your figure here: use \texttt{\textbackslash includegraphics}}}
    \end{center}
    One sentence that tells the reader what to look at in the figure.
  }

  \column{0.5}
  \block{Results}{
    \begin{center}
      \begin{tabular}{lrr}
        \toprule
        Sample & Before & After \\
        \midrule
        A & 1.2 & 2.4 \\
        B & 0.8 & 1.9 \\
        C & 1.5 & 2.2 \\
        \bottomrule
      \end{tabular}
    \end{center}
    Say which number matters and why it is surprising or important.
  }
  \block{Discussion}{
    \begin{itemize}
      \item What the result means for the question in the background.
      \item How it compares with earlier work.
      \item The main limitation, stated honestly.
    \end{itemize}
  }
  \block{Conclusions}{
    \begin{enumerate}
      \item The main message.
      \item What it means.
      \item What comes next.
    \end{enumerate}
  }
\end{columns}

\block[titleleft]{References}{
  \small [1] A. Author, \emph{Title}, Journal \textbf{1}, 1--10 (2024).
}
\end{document}
` },
    ],
  },
  {
    id: 'lab',
    title: 'Lab report',
    desc: 'Aim, theory, method, results table, discussion and conclusion.',
    files: [
      { name: 'main.tex', text: r`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{siunitx}
\usepackage[margin=1in]{geometry}
\usepackage{hyperref}

\title{Experiment Title}
\author{Your Name \\ Lab partner: Name \\ Course, Group}
\date{Experiment date: \today}

\begin{document}
\maketitle

\begin{abstract}
Two or three sentences: what was measured, how, and the main result with its uncertainty.
\end{abstract}

\section{Aim}
State what the experiment sets out to find out or to verify.

\section{Theory}
Give the relation you test. For example, the period of a pendulum is
\begin{equation}
  T = 2\pi\sqrt{\frac{L}{g}}, \label{eq:period}
\end{equation}
so that $g = 4\pi^2 L / T^2$ (Eq.~\ref{eq:period}).

\section{Apparatus and method}
List the equipment and describe the procedure in the past tense, so that someone else could repeat it.
\begin{enumerate}
  \item Set up the apparatus as described.
  \item Measure each quantity several times.
  \item Record the uncertainty of each instrument.
\end{enumerate}

\section{Results}
Table~\ref{tab:data} shows the measurements. Quote values with their uncertainties.
\begin{table}[htbp]
  \centering
  \caption{Measured periods for different lengths.}
  \label{tab:data}
  \begin{tabular}{S[table-format=1.2] S[table-format=1.3] S[table-format=1.3]}
    \toprule
    {$L$ (\si{\metre})} & {$T$ (\si{\second})} & {$\sigma_T$ (\si{\second})} \\
    \midrule
    0.25 & 1.003 & 0.004 \\
    0.50 & 1.419 & 0.005 \\
    1.00 & 2.006 & 0.006 \\
    \bottomrule
  \end{tabular}
\end{table}

Result: $g = \SI{9.8 \pm 0.2}{\metre\per\second\squared}$.

\section{Discussion}
Compare with the expected value. Explain the main sources of error and how they could be reduced.

\section{Conclusion}
One short paragraph that answers the aim.

\begin{thebibliography}{9}
\bibitem{lab} Lab manual, Course name, year.
\end{thebibliography}
\end{document}
` },
    ],
  },
  {
    id: 'homework',
    title: 'Homework',
    desc: 'Assignment with a header, numbered problems and solutions.',
    files: [
      { name: 'main.tex', text: r`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb, amsthm}
\usepackage[margin=1in]{geometry}
\usepackage{fancyhdr}
\usepackage{enumitem}

\newcommand{\course}{Course Name}
\newcommand{\assignment}{Homework 1}
\newcommand{\student}{Your Name}

\setlength{\headheight}{14pt}
\pagestyle{fancy}
\fancyhf{}
\lhead{\course}
\chead{\assignment}
\rhead{\student}
\cfoot{\thepage}

\newenvironment{solution}{\begin{proof}[Solution]}{\end{proof}}
\newcounter{problem}
\newcommand{\problem}[1][]{\refstepcounter{problem}\medskip\noindent\textbf{Problem \theproblem.}\ #1\par}

\begin{document}

\begin{center}
  {\Large\bfseries \course}\\[2pt]
  \assignment \quad Due: date
\end{center}

\problem Prove that the sum of two even integers is even.
\begin{solution}
Let $a = 2m$ and $b = 2n$ with $m, n \in \mathbb{Z}$. Then $a + b = 2(m + n)$, which is even.
\end{solution}

\problem Solve $x^2 - 5x + 6 = 0$.
\begin{solution}
Factorising, $(x - 2)(x - 3) = 0$, so $x = 2$ or $x = 3$.
\end{solution}

\problem
\begin{enumerate}[label=(\alph*)]
  \item Compute $\displaystyle\int_0^1 x^2\,dx$.
  \item Explain why the result is positive.
\end{enumerate}
\begin{solution}
(a) $\displaystyle\int_0^1 x^2\,dx = \tfrac{1}{3}$.\\
(b) The integrand is non-negative on $[0,1]$.
\end{solution}

\end{document}
` },
    ],
  },
  {
    id: 'blank',
    title: 'Blank',
    desc: 'Just the basics.',
    files: [
      { name: 'main.tex', text: r`\documentclass{article}

\begin{document}

\end{document}
` },
    ],
  },
];
