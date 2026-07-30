/**
 * マグネット置き場（ボードの下）と、ゴミ箱。
 *
 * 消し方は「ゴミ箱へ持っていく」だけに統一している。
 * 置き場に戻したときは “やめた” 扱いで、消えない（誤削除を防ぐ）。
 *
 * ゴミ箱は 2 通りに使える:
 *   - 置いたマグネットをドラッグして落とす → その 1 個を消す
 *   - 置いたマグネットを長押し → ゴミ箱モードに入り、タップで何個でも選んでから消す
 */

import { MAX_STICKERS, listStickers } from '../store/soa.js';
import { clear, el } from '../util/dom.js';
import { renderToken } from './token.js';

/**
 * @param {any} db
 * @param {{
 *   kidId: number,
 *   selectedStickerId?: number,
 *   showLabels?: boolean,
 *   trashMode?: boolean,
 *   trashCount?: number,
 * }} view
 * @param {HTMLElement} container
 */
export function renderTray(db, view, container) {
  clear(container);
  container.classList.add('tray');
  container.classList.toggle('is-trash-mode', !!view.trashMode);
  container.dataset.dropTarget = 'tray';
  container.setAttribute('aria-label', 'マグネットおきば');

  container.appendChild(renderTrash(view));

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
    container.appendChild(el('p', { class: 'tray__hint', text: '＋ でマグネットをつくってね' }));
  }

  return container;
}

/**
 * ゴミ箱。ドロップ先であり、まとめて消すときのボタンでもある。
 * @param {{trashMode?: boolean, trashCount?: number}} view
 */
function renderTrash(view) {
  const count = view.trashCount || 0;
  const mode = !!view.trashMode;

  const zone = el('div', {
    class: `trash${mode ? ' is-mode' : ''}${count ? ' is-armed' : ''}`,
    dataset: { dropTarget: 'trash' },
  });

  zone.appendChild(
    el('button', {
      type: 'button',
      class: 'trash__can',
      dataset: { action: 'trash-can' },
      'aria-label': mode ? `えらんだ ${count}こ を けす` : 'ゴミばこ（ここへ もっていくと けせます）',
      text: '🗑',
    })
  );

  if (mode) {
    zone.appendChild(
      el(
        'div',
        { class: 'trash__mode' },
        el('span', { class: 'trash__count', text: `${count}こ` }),
        el('button', {
          type: 'button',
          class: 'trash__do',
          dataset: { action: 'trash-delete' },
          disabled: count === 0,
          text: 'けす',
        }),
        el('button', {
          type: 'button',
          class: 'trash__cancel',
          dataset: { action: 'trash-exit' },
          text: 'やめる',
        })
      )
    );
  } else {
    zone.appendChild(el('span', { class: 'trash__hint', text: 'ゴミばこ' }));
  }

  return zone;
}
