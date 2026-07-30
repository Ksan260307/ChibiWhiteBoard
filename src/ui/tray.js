/**
 * マグネット置き場。ボードの下に丸いオブジェクトを並べる。
 * ここ自体がドロップ先になっていて、置いたものを戻すと「削除」になる。
 */

import { MAX_STICKERS, listStickers } from '../store/soa.js';
import { clear, el } from '../util/dom.js';
import { renderToken } from './token.js';

/**
 * @param {any} db
 * @param {{kidId: number, selectedStickerId?: number, showLabels?: boolean}} view
 * @param {HTMLElement} container
 */
export function renderTray(db, view, container) {
  clear(container);
  container.classList.add('tray');
  container.dataset.dropTarget = 'tray';
  container.setAttribute('aria-label', 'マグネットおきば');

  const stickers = listStickers(db, view.kidId);
  const scroll = el('div', { class: 'tray__scroll' });

  for (const sticker of stickers) {
    scroll.appendChild(
      renderToken({
        emoji: sticker.emoji,
        label: sticker.label,
        color: sticker.color,
        size: 'lg',
        tag: 'button',
        showLabel: view.showLabels !== false,
        selected: sticker.id === view.selectedStickerId,
        className: 'tray__item',
        dataset: { dragSource: 'tray', stickerId: sticker.id },
      })
    );
  }

  const canAdd = db.sticker.count < MAX_STICKERS;
  scroll.appendChild(
    el('button', {
      type: 'button',
      class: 'tray__add',
      'data-action': 'add-sticker',
      'aria-label': 'あたらしいマグネットをつくる',
      disabled: !canAdd,
      text: '＋',
    })
  );

  container.appendChild(scroll);

  if (stickers.length === 0) {
    container.appendChild(
      el('p', { class: 'tray__hint', text: '＋ でマグネットをつくってね' })
    );
  }

  return container;
}
