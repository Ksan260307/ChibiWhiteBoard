/**
 * 子どもタブ。1 人のときはタブを出さない（画面を無駄に使わないため）。
 */

import { MAX_KIDS, colorName, listKids } from '../store/soa.js';
import { clear, el } from '../util/dom.js';

/**
 * @param {any} db
 * @param {{kidId: number}} view
 * @param {HTMLElement} container
 */
export function renderKids(db, view, container) {
  clear(container);
  container.classList.add('kids');
  container.setAttribute('role', 'tablist');
  container.setAttribute('aria-label', 'こども');

  const kids = listKids(db);
  container.classList.toggle('is-single', kids.length <= 1);

  for (const kid of kids) {
    const active = kid.id === view.kidId;
    container.appendChild(
      el('button', {
        type: 'button',
        role: 'tab',
        class: `kids__tab${active ? ' is-active' : ''}`,
        style: { '--tab-color': `var(--c-${colorName(kid.color)})` },
        'aria-selected': active ? 'true' : 'false',
        dataset: { action: 'select-kid', kidId: kid.id },
        text: kid.name,
      })
    );
  }

  if (kids.length < MAX_KIDS) {
    container.appendChild(
      el('button', {
        type: 'button',
        class: 'kids__add',
        dataset: { action: 'add-kid' },
        'aria-label': 'こどもをふやす',
        text: '＋',
      })
    );
  }

  return container;
}
