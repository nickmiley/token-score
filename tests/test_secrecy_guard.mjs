/**
 * Architectural Boundary & Secrecy Guard Tests
 *
 * 1. Server-only scoring/rating symbols never leak into extension/ or content_script.js.
 * 2. Shared extension/lib/ui-kit/ remains 100% free of chrome.*, TokenScore, PromptScore, and innerHTML.
 * 3. Extension app/content code avoids dynamic innerHTML.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(js|mjs|css|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('Secrecy & Modular Boundary Guards', () => {
  it('keeps server-only scoring weights and rating logic completely out of extension/', () => {
    const files = walkFiles(path.join(REPO_ROOT, 'extension'));
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const symbol of ['CATEGORY_WEIGHTS', 'scoreWindow', 'rateCohort', 'packages/core/src/scoring', 'packages/core/src/rating']) {
        assert.equal(
          content.includes(symbol),
          false,
          `Secrecy leak: "${symbol}" found in ${path.relative(REPO_ROOT, file)}`
        );
      }
    }
  });

  it('keeps extension/lib/ui-kit/ free of chrome.*, domain strings, and innerHTML', () => {
    const files = walkFiles(path.join(REPO_ROOT, 'extension/lib/ui-kit'));
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        /chrome\.|TokenScore|PromptScore|RUBRIC|innerHTML/i.test(content),
        false,
        `UI kit boundary violation in ${path.relative(REPO_ROOT, file)}`
      );
    }
  });

  it('keeps extension/app/ and extension/content/ free of innerHTML', () => {
    const files = [
      ...walkFiles(path.join(REPO_ROOT, 'extension/app')),
      ...walkFiles(path.join(REPO_ROOT, 'extension/content')),
    ];
    for (const file of files) {
      const code = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      assert.equal(
        /\binnerHTML\b/.test(code),
        false,
        `innerHTML found in ${path.relative(REPO_ROOT, file)}`
      );
    }
  });
});
