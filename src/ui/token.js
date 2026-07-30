/**
 * 丸いマグネット（オブジェクト）1 個の見た目。
 * 置き場・週表示・月表示で同じ部品を使う。
 */

import { colorName, graphemeLength } from '../store/soa.js';
import { el } from '../util/dom.js';

/**
 * ラベルの長さを段階に分ける。長いほど小さい字にして、丸の中に収める。
 * CSS 側で `.token[data-label-len="long"]` のように受ける。
 * @param {number} length 書記素の数
 * @returns {'short'|'mid'|'long'|'xlong'}
 */
export function labelBucket(length) {
  if (length <= 4) return 'short';
  if (length <= 6) return 'mid';
  if (length <= 8) return 'long';
  return 'xlong';
}

/**
 * @param {object} spec
 * @param {string} spec.emoji
 * @param {string} [spec.label]
 * @param {number} [spec.color] パレット番号
 * @param {'sm'|'md'|'lg'} [spec.size]
 * @param {boolean} [spec.showLabel]
 * @param {boolean} [spec.selected]
 * @param {boolean} [spec.picked] ゴミ箱モードで「消す」に選ばれている
 * @param {'button'|'div'} [spec.tag]
 * @param {Record<string, string|number>} [spec.dataset]
 * @param {string} [spec.className]
 * @returns {HTMLElement}
 */
export function renderToken(spec) {
  const size = spec.size || 'md';
  const name = colorName(spec.color || 0);
  const showLabel = spec.showLabel !== false && !!spec.label;
  const tag = spec.tag || 'div';

  const classes = ['token', `token--${size}`];
  if (spec.selected) classes.push('is-selected');
  if (spec.picked) classes.push('is-picked');
  if (spec.className) classes.push(spec.className);

  const base = spec.label ? spec.label : spec.emoji;
  const attrs = {
    class: classes.join(' '),
    style: { '--token-color': `var(--c-${name})` },
    dataset: {
      color: name,
      labelLen: labelBucket(graphemeLength(spec.label || '')),
      ...(spec.dataset || {}),
    },
    'aria-label': spec.picked ? `${base}（けす）` : base,
  };
  if (tag === 'button') {
    attrs.type = 'button';
    attrs['aria-pressed'] = spec.selected ? 'true' : 'false';
  }

  return el(
    tag,
    attrs,
    el('span', { class: 'token__emoji', text: spec.emoji, 'aria-hidden': 'true' }),
    showLabel ? el('span', { class: 'token__label', text: spec.label }) : null,
    spec.picked ? el('span', { class: 'token__pick', text: '🗑', 'aria-hidden': 'true' }) : null
  );
}

/**
 * ドラッグ中に指へ追従させる複製。
 * @param {HTMLElement} node
 */
export function cloneForGhost(node) {
  const clone = /** @type {HTMLElement} */ (node.cloneNode(true));
  clone.removeAttribute('data-drag-source');
  clone.removeAttribute('id');
  clone.classList.remove('is-selected');
  return clone;
}
