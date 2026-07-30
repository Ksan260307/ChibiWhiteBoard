/**
 * 月表示。6 行 × 7 列の 42 セル。前月・翌月のはみ出し日も薄く出す。
 * トークンは絵文字だけの小さいサイズにして、4 つ目からは「+n」にまとめる。
 */

import { listPlacements } from '../store/soa.js';
import {
  MONTH_CELLS,
  WEEKDAY_KANA,
  WEEKDAY_KANJI,
  dayToYmd,
  monthGrid,
  weekdayOf,
} from '../util/date.js';
import { clear, el } from '../util/dom.js';
import { renderToken } from './token.js';

/**
 * 1 セルに出す最大数。超えた分は「+n」にまとめる。
 * セルをタップするとその週の週表示に切り替わるので、隠れた分もすぐ見られる。
 */
export const MONTH_VISIBLE = 4;

/**
 * @param {any} db
 * @param {import('./board-week.js').BoardView} view
 * @param {HTMLElement} container
 */
export function renderMonth(db, view, container) {
  clear(container);
  container.classList.add('month');

  const grid = monthGrid(view.anchorDay, view.weekStart);

  const head = el('div', { class: 'month__head', 'aria-hidden': 'true' });
  for (let i = 0; i < 7; i++) {
    const w = (view.weekStart + i) % 7;
    const classes = ['month__dow'];
    if (w === 6) classes.push('is-saturday');
    if (w === 0) classes.push('is-sunday');
    head.appendChild(
      el(
        'span',
        { class: classes.join(' ') },
        el('span', { class: 'month__dow-kanji', text: WEEKDAY_KANJI[w] }),
        el('span', { class: 'month__dow-kana', text: WEEKDAY_KANA[w] })
      )
    );
  }
  container.appendChild(head);

  const body = el('div', { class: 'month__grid', role: 'grid', 'aria-label': 'げつかんのよてい' });
  for (let i = 0; i < MONTH_CELLS; i++) {
    const day = grid.days[i];
    const { d } = dayToYmd(day);
    const items = listPlacements(db, view.kidId, day);
    const w = weekdayOf(day);

    const classes = ['month__cell'];
    if (!grid.inMonth[i]) classes.push('is-outside');
    if (w === 6) classes.push('is-saturday');
    if (w === 0) classes.push('is-sunday');
    if (day === view.today) classes.push('is-today');
    if (items.length === 0) classes.push('is-empty');

    const cell = el('div', {
      class: classes.join(' '),
      role: 'gridcell',
      'aria-label': `${d}日 ${items.length ? `${items.length}件` : 'よていなし'}`,
      dataset: {
        dropTarget: 'day',
        dragSource: 'day',
        kidId: view.kidId,
        day,
        count: items.length,
      },
    });
    cell.appendChild(el('span', { class: 'month__date', text: String(d) }));

    const strip = el('div', { class: 'month__tokens' });
    items.slice(0, MONTH_VISIBLE).forEach((item) => {
      strip.appendChild(
        renderToken({
          emoji: item.emoji,
          label: item.label,
          color: item.color,
          size: 'sm',
          picked: !!(view.trashPicks && view.trashPicks.has(item.id)),
          showLabel: false,
          dataset: { dragSource: 'placed', placeId: item.id, slot: item.slot },
        })
      );
    });
    if (items.length > MONTH_VISIBLE) {
      strip.appendChild(el('span', { class: 'month__more', text: `+${items.length - MONTH_VISIBLE}` }));
    }
    cell.appendChild(strip);
    body.appendChild(cell);
  }
  container.appendChild(body);
  return container;
}

/**
 * ヘッダの「6 がつ」タグ用。
 * @param {import('./board-week.js').BoardView} view
 */
export function monthMonthText(view) {
  return String(dayToYmd(view.anchorDay).m);
}

/**
 * @param {import('./board-week.js').BoardView} view
 */
export function monthRangeText(view) {
  const { y, m } = dayToYmd(view.anchorDay);
  return `${y}年${m}月`;
}
