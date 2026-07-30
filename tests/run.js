/**
 * テストランナー。tests/index.html から読み込まれる。
 * 結果は window.__RESULTS__ に入れるので、自動操作からも読める。
 */

import { run } from './harness.js';
import { cleanupContainers } from './fixtures.js';

// すべてのテストを読み込む（import した順に登録される）
import './date.test.js';
import './soa-core.test.js';
import './soa-kid.test.js';
import './soa-sticker.test.js';
import './soa-place.test.js';
import './serialize.test.js';
import './crypto.test.js';
import './persist.test.js';
import './backup.test.js';
import './drag.test.js';
import './render-week.test.js';
import './render-month.test.js';
import './editor.test.js';
import './ui-parts.test.js';
import './theme.test.js';
import './snapshot.test.js';
import './css-density.test.js';

const summary = document.getElementById('summary');
const failures = document.getElementById('failures');
const list = document.getElementById('list');

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function caseRow(entry) {
  const row = el('div', { class: `case${entry.ok ? '' : ' is-fail'}` });
  row.appendChild(
    el('span', { class: `mark ${entry.ok ? 'pass' : 'fail'}`, text: entry.ok ? '✓' : '✕' })
  );
  const body = el('div', {}, el('span', { text: entry.name }));
  if (!entry.ok) {
    body.appendChild(el('pre', { text: `${entry.error}\n${entry.stack || ''}`.trim() }));
  }
  row.appendChild(body);
  row.appendChild(el('span', { class: 'ms', text: `${entry.ms.toFixed(1)}ms` }));
  return row;
}

function render(results) {
  summary.textContent = '';
  summary.appendChild(el('span', { class: 'big', text: `${results.total} けん` }));
  summary.appendChild(el('span', { class: 'big pass', text: `✓ ${results.passed}` }));
  summary.appendChild(
    el('span', { class: `big ${results.failed ? 'fail' : ''}`, text: `✕ ${results.failed}` })
  );
  summary.appendChild(el('span', { text: `${(results.ms / 1000).toFixed(2)} びょう` }));
  summary.appendChild(
    el('span', { text: results.failed === 0 ? 'ぜんぶ グリーン' : 'しゅうせいが ひつようです' })
  );

  const failed = results.results.filter((entry) => !entry.ok);
  if (failed.length) {
    failures.appendChild(el('strong', { text: `しっぱい ${failed.length} けん` }));
    for (const entry of failed) {
      const detail = el(
        'div',
        {},
        el('span', { text: `${entry.suite} › ${entry.name}` }),
        el('pre', { text: entry.error })
      );
      failures.appendChild(el('div', { class: 'case is-fail' }, detail));
    }
  }

  const bySuite = new Map();
  for (const entry of results.results) {
    if (!bySuite.has(entry.suite)) bySuite.set(entry.suite, []);
    bySuite.get(entry.suite).push(entry);
  }
  for (const [suite, entries] of bySuite) {
    const ng = entries.filter((entry) => !entry.ok).length;
    const box = el('section', { class: 'suite' });
    box.appendChild(
      el('h2', {}, el('span', { class: ng ? 'fail' : 'pass', text: ng ? '✕ ' : '✓ ' }), suite)
    );
    for (const entry of entries) box.appendChild(caseRow(entry));
    list.appendChild(box);
  }
}

window.addEventListener('error', (event) => {
  summary.textContent = `よみこみに失敗: ${event.message}`;
  window.__RESULTS__ = { total: 0, passed: 0, failed: 1, error: event.message, results: [] };
});

const params = new URLSearchParams(location.search);

run({
  filter: params.get('only') || '',
  onProgress: (done, total) => {
    if (done % 25 === 0) summary.textContent = `${done} / ${total} …`;
  },
})
  .then((results) => {
    cleanupContainers();
    window.__RESULTS__ = results;
    render(results);
    document.title = `${results.failed ? '✕' : '✓'} ${results.passed}/${results.total} ちびボード テスト`;
  })
  .catch((error) => {
    summary.textContent = `テストの実行に失敗: ${error.message}`;
    window.__RESULTS__ = { total: 0, passed: 0, failed: 1, error: String(error), results: [] };
  });
