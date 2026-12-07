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
