/**
 * Local privacy-preserving text analysis.
 * Runs strictly inside the chat tab; raw message text is never retained or uploaded.
 * Bump VERSIONS.tokenEstimatorVersion in lib/shared/protocol.js if estimateTokens changes.
 */

import { fnv1a } from '../lib/shared/protocol.js';

const TOKEN_RE = /[A-Za-z\u00C0-\u024F]+|\d+|\n+|[^\sA-Za-z0-9\u00C0-\u024F]/g;

/**
 * Rough token estimator (~12% prose / ~20% code accuracy).
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (!text) return 0;
  let n = 0;
  TOKEN_RE.lastIndex = 0;
  for (let m = TOKEN_RE.exec(text); m !== null; m = TOKEN_RE.exec(text)) {
    const s = m[0];
    const c = s.charCodeAt(0);
    if (c === 10) n += 1;
    else if (c >= 48 && c <= 57) n += Math.ceil(s.length / 3);
    else if (((c | 32) >= 97 && (c | 32) <= 122) || c >= 192) n += s.length <= 6 ? 1 : Math.ceil(s.length / 5);
    else n += 1;
  }
  return n;
}

const WORD_RE = /[\p{L}\p{N}']+/gu;
const words = (text) => text.toLowerCase().match(WORD_RE) ?? [];

function shingles(ws, k = 3) {
  const out = new Set();
  if (ws.length < k) {
    if (ws.length) out.add(fnv1a(ws.join(' ')));
    return out;
  }
  for (let i = 0; i + k <= ws.length; i++) {
    out.add(fnv1a(ws.slice(i, i + k).join(' ')));
  }
  return out;
}

const terms = (ws) => new Set(ws.filter((w) => w.length >= 4).map(fnv1a));

/** @param {Set<number>} a @param {Set<number>} b */
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  let hit = 0;
  for (const x of small) if (big.has(x)) hit++;
  return hit / (a.size + b.size - hit);
}

const paragraphs = (text) =>
  text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 40)
    .map((p) => [fnv1a(p), estimateTokens(p)]);

const EMPTY_RE =
  /^\s*(?:(?:ok(?:ay)?|k|thanks?(?: you)?|thank you|thx|ty|yes|yep|yeah|no|nope|sure|continue|go on|keep going|more|next|please|do it|great|cool|nice|good|perfect|awesome|got it|understood)[\s,.!]*){1,3}$/i;
const CODE_RE = /```|^\s{4}\S|[{};]\s*$/m;
const CLARIFY_RE =
  /\b(?:could|can|would) you (?:clarify|specify|confirm|share|tell me|let me know)\b|\bwhich (?:one|of these|version)\b|\bdo you (?:mean|want)\b|\bto (?:clarify|confirm)\b/i;

const SPECIFICITY_RES = [
  /\b(?:json|csv|markdown|table|bullet(?:ed| points?)?|numbered|outline|yaml|code block|headers?)\b/i,
  /\b(?:\d+\s*(?:words?|sentences?|paragraphs?|lines?|bullets?|items?|pages?)|concise|brief(?:ly)?|short|max(?:imum)?|at most|no more than|under \d+)\b/i,
  /\b(?:for (?:a|an|my) [a-z-]+ (?:audience|team|reader|client|student)|audience|explain (?:it )?to|non-technical|beginner|expert|executive)\b/i,
  /\b(?:you are|act as|as (?:a|an) [a-z-]+ (?:expert|engineer|writer|analyst|lawyer|teacher|editor))\b/i,
  /\b(?:for example|for instance|e\.g\.|example:|like this|here'?s an example|such as)\b/i,
  /\b(?:must|don'?t|do not|avoid|only|never|always|exclude|include|constraints?|requirements?)\b/i,
  /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+\S/m,
];

const specificity = (text) => Math.min(1, SPECIFICITY_RES.filter((re) => re.test(text)).length / 4);

const isClarification = (text, wordCount) => {
  const tail = text.trimEnd().slice(-240);
  return CLARIFY_RE.test(tail) || (wordCount < 80 && /\?\s*$/.test(tail));
};

const EMPTY_SET = new Set();

/**
 * Reduce a single message to numeric & hashed lexical stats (discards raw text).
 * @param {'user' | 'assistant'} role
 * @param {string} text
 */
export function analyzeMessage(role, text) {
  const ws = words(text);
  const user = role === 'user';
  return {
    role,
    tokens: estimateTokens(text),
    words: ws.length,
    shingles: user ? shingles(ws) : EMPTY_SET,
    terms: user ? terms(ws) : EMPTY_SET,
    paragraphs: paragraphs(text),
    specificity: user ? specificity(text) : 0,
    emptyCalorie: user && EMPTY_RE.test(text),
    trivial: user && ws.length <= 12 && !text.includes('\n') && !CODE_RE.test(text),
    clarification: !user && isClarification(text, ws.length),
  };
}
