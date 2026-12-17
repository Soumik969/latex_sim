// Symbol palette data: [shown character, LaTeX command, search words]. Commands are plain LaTeX or amsmath/amssymb.
const G = (list) => list.map(([c, n]) => [c, `\\${n}`, n]);
export const SYMBOL_GROUPS = [
  { id: 'greek', title: 'Greek', items: G([
    ['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'epsilon'], ['ϵ', 'varepsilon'], ['ζ', 'zeta'], ['η', 'eta'],
    ['θ', 'theta'], ['ϑ', 'vartheta'], ['ι', 'iota'], ['κ', 'kappa'], ['λ', 'lambda'], ['μ', 'mu'], ['ν', 'nu'], ['ξ', 'xi'],
    ['π', 'pi'], ['ϖ', 'varpi'], ['ρ', 'rho'], ['ϱ', 'varrho'], ['σ', 'sigma'], ['ς', 'varsigma'], ['τ', 'tau'], ['υ', 'upsilon'],
    ['φ', 'phi'], ['ϕ', 'varphi'], ['χ', 'chi'], ['ψ', 'psi'], ['ω', 'omega'],
    ['Γ', 'Gamma'], ['Δ', 'Delta'], ['Θ', 'Theta'], ['Λ', 'Lambda'], ['Ξ', 'Xi'], ['Π', 'Pi'], ['Σ', 'Sigma'], ['Υ', 'Upsilon'], ['Φ', 'Phi'], ['Ψ', 'Psi'], ['Ω', 'Omega'],
  ]) },
  { id: 'arrows', title: 'Arrows', items: [
    ['→', '\\rightarrow', 'arrow right to'], ['←', '\\leftarrow', 'arrow left'], ['↔', '\\leftrightarrow', 'arrow both left right'],
    ['⇒', '\\Rightarrow', 'arrow implies double right'], ['⇐', '\\Leftarrow', 'arrow double left implied by'], ['⇔', '\\Leftrightarrow', 'arrow iff double both equivalent'],
    ['↑', '\\uparrow', 'arrow up'], ['↓', '\\downarrow', 'arrow down'], ['↕', '\\updownarrow', 'arrow up down'],
    ['⇑', '\\Uparrow', 'arrow double up'], ['⇓', '\\Downarrow', 'arrow double down'],
    ['↦', '\\mapsto', 'arrow maps to'], ['⟶', '\\longrightarrow', 'arrow long right'], ['⟵', '\\longleftarrow', 'arrow long left'],
    ['⟹', '\\Longrightarrow', 'arrow long implies'], ['⟺', '\\Longleftrightarrow', 'arrow long iff'], ['⟼', '\\longmapsto', 'arrow long maps to'],
    ['↗', '\\nearrow', 'arrow north east'], ['↘', '\\searrow', 'arrow south east'], ['↙', '\\swarrow', 'arrow south west'], ['↖', '\\nwarrow', 'arrow north west'],
    ['↪', '\\hookrightarrow', 'arrow hook right inclusion'], ['↩', '\\hookleftarrow', 'arrow hook left'],
    ['⇀', '\\rightharpoonup', 'arrow harpoon right'], ['⇌', '\\rightleftharpoons', 'arrow harpoons equilibrium'], ['↝', '\\leadsto', 'arrow leads to wavy'],
  ] },
  { id: 'relations', title: 'Relations', items: [
    ['≤', '\\leq', 'less than or equal'], ['≥', '\\geq', 'greater than or equal'], ['≠', '\\neq', 'not equal'], ['≈', '\\approx', 'approximately equal'],
    ['≡', '\\equiv', 'equivalent identical congruent'], ['∼', '\\sim', 'similar tilde'], ['≃', '\\simeq', 'similar or equal'], ['≅', '\\cong', 'congruent isomorphic'],
    ['∝', '\\propto', 'proportional'], ['≪', '\\ll', 'much less than'], ['≫', '\\gg', 'much greater than'], ['≺', '\\prec', 'precedes'], ['≻', '\\succ', 'succeeds'],
    ['∥', '\\parallel', 'parallel'], ['⊥', '\\perp', 'perpendicular orthogonal'], ['∣', '\\mid', 'divides mid'], ['≐', '\\doteq', 'dot equal'],
    ['⊢', '\\vdash', 'proves turnstile'], ['⊨', '\\models', 'models entails'], ['≲', '\\lesssim', 'less similar'], ['≳', '\\gtrsim', 'greater similar'],
  ] },
  { id: 'operators', title: 'Operators', items: [
    ['±', '\\pm', 'plus minus'], ['∓', '\\mp', 'minus plus'], ['×', '\\times', 'times multiply cross'], ['÷', '\\div', 'divide'], ['·', '\\cdot', 'dot centered multiply'],
    ['∗', '\\ast', 'asterisk star convolution'], ['⋆', '\\star', 'star'], ['∘', '\\circ', 'circle composition'], ['•', '\\bullet', 'bullet'],
    ['⊕', '\\oplus', 'circled plus direct sum xor'], ['⊖', '\\ominus', 'circled minus'], ['⊗', '\\otimes', 'circled times tensor product'], ['⊙', '\\odot', 'circled dot'],
    ['†', '\\dagger', 'dagger'], ['‡', '\\ddagger', 'double dagger'],
    ['∑', '\\sum', 'sum sigma'], ['∏', '\\prod', 'product pi'], ['∐', '\\coprod', 'coproduct'], ['∫', '\\int', 'integral'], ['∬', '\\iint', 'double integral'], ['∮', '\\oint', 'contour integral'],
    ['∂', '\\partial', 'partial derivative'], ['∇', '\\nabla', 'nabla gradient del'], ['√', '\\sqrt{}', 'square root sqrt'], ['∞', '\\infty', 'infinity'],
    ['⋯', '\\cdots', 'dots centered ellipsis'], ['…', '\\ldots', 'dots low ellipsis'], ['⋮', '\\vdots', 'dots vertical'], ['⋱', '\\ddots', 'dots diagonal'],
    ['a/b', '\\frac{}{}', 'fraction'], ['xⁿ', '^{}', 'superscript power exponent'], ['xₙ', '_{}', 'subscript index'], ['x̂', '\\hat{}', 'hat accent'], ['x̄', '\\bar{}', 'bar overline mean'], ['ẋ', '\\dot{}', 'dot derivative time'], ['x⃗', '\\vec{}', 'vector arrow accent'], ['x̃', '\\tilde{}', 'tilde accent'],
  ] },
  { id: 'sets', title: 'Sets and logic', items: [
    ['∈', '\\in', 'element of in'], ['∉', '\\notin', 'not element of'], ['∋', '\\ni', 'contains as element'], ['⊂', '\\subset', 'subset'], ['⊆', '\\subseteq', 'subset or equal'],
    ['⊃', '\\supset', 'superset'], ['⊇', '\\supseteq', 'superset or equal'], ['∪', '\\cup', 'union'], ['∩', '\\cap', 'intersection'],
    ['⋃', '\\bigcup', 'big union'], ['⋂', '\\bigcap', 'big intersection'], ['∖', '\\setminus', 'set minus difference'], ['∅', '\\emptyset', 'empty set'], ['∅', '\\varnothing', 'empty set varnothing'],
    ['⊎', '\\uplus', 'multiset union'], ['△', '\\triangle', 'triangle'],
    ['∀', '\\forall', 'for all'], ['∃', '\\exists', 'there exists'], ['∄', '\\nexists', 'does not exist'], ['¬', '\\neg', 'not negation'], ['∧', '\\wedge', 'and wedge'], ['∨', '\\vee', 'or vee'],
    ['⊤', '\\top', 'true top'], ['⊥', '\\bot', 'false bottom'], ['∴', '\\therefore', 'therefore'], ['∵', '\\because', 'because'], ['□', '\\square', 'square qed box'], ['■', '\\blacksquare', 'black square qed'],
    ['ℕ', '\\mathbb{N}', 'natural numbers blackboard'], ['ℤ', '\\mathbb{Z}', 'integers blackboard'], ['ℚ', '\\mathbb{Q}', 'rationals blackboard'], ['ℝ', '\\mathbb{R}', 'real numbers blackboard'], ['ℂ', '\\mathbb{C}', 'complex numbers blackboard'],
    ['𝔼', '\\mathbb{E}', 'expectation blackboard'], ['ℙ', '\\mathbb{P}', 'probability blackboard'],
  ] },
  { id: 'misc', title: 'Other', items: [
    ['ℓ', '\\ell', 'script l ell'], ['ℏ', '\\hbar', 'h bar planck'], ['ℵ', '\\aleph', 'aleph'], ['℘', '\\wp', 'weierstrass p'], ['ℜ', '\\Re', 'real part'], ['ℑ', '\\Im', 'imaginary part'],
    ['°', '^\\circ', 'degree'], ['′', '^\\prime', 'prime'], ['∠', '\\angle', 'angle'], ['♭', '\\flat', 'flat'], ['♯', '\\sharp', 'sharp'],
    ['§', '\\S', 'section sign'], ['¶', '\\P', 'paragraph pilcrow'], ['©', '\\copyright', 'copyright'], ['£', '\\pounds', 'pound sterling'],
    ['sin', '\\sin', 'sine function'], ['cos', '\\cos', 'cosine function'], ['tan', '\\tan', 'tangent function'], ['log', '\\log', 'logarithm function'], ['ln', '\\ln', 'natural logarithm function'], ['exp', '\\exp', 'exponential function'],
    ['lim', '\\lim', 'limit function'], ['max', '\\max', 'maximum function'], ['min', '\\min', 'minimum function'], ['sup', '\\sup', 'supremum function'], ['inf', '\\inf', 'infimum function'], ['det', '\\det', 'determinant function'],
  ] },
];

/** Every symbol, flattened, with its group title. */
export const ALL_SYMBOLS = SYMBOL_GROUPS.flatMap((g) => g.items.map(([ch, cmd, words]) => ({ ch, cmd, words, group: g.title })));

/** Symbols matching a query: every word typed must appear in the command, its words or the group name. */
export function findSymbols(q) {
  const parts = q.toLowerCase().replace(/\\/g, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return ALL_SYMBOLS;
  return ALL_SYMBOLS.filter((s) => {
    const hay = `${s.cmd.replace(/\\/g, '')} ${s.words} ${s.group}`.toLowerCase();
    return s.ch === q.trim() || parts.every((w) => hay.includes(w));
  });
}

/** What to insert. Inside maths the bare command (plus a space if a letter follows); outside maths it is wrapped in $…$.
 *  Returns { text, cursor }, where cursor is the offset from the start; commands with {} put the cursor inside it. */
export function symbolInsert(cmd, inMath, nextChar) {
  let body = cmd;
  const gap = body.indexOf('{}');
  const cursor = gap >= 0 ? gap + 1 : null;
  if (inMath) {
    if (cursor == null && /[A-Za-z]$/.test(body) && /[A-Za-z]/.test(nextChar || '')) body += ' ';
    return { text: body, cursor: cursor ?? body.length };
  }
  return { text: `$${body}$`, cursor: (cursor ?? body.length) + 1 };
}
