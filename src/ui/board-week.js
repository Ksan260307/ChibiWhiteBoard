/**
 * 週表示。写真のボードと同じ構造:
 *
 *   13   14   15   16   17   18   19
 *   げつ か   すい もく きん ど   にち
 *   月   火   水   木   金   土   日
 *   ●    ●    ●    ●    ●    ●    ●
 *
 * renderWeek(db, view, container) は state → DOM の純関数として書く。
 * container の中身を毎回作り直すので、同じ state なら同じ DOM になる。
 */

import { isDayFull, listPlacements } from '../store/soa.js';
import { dayToYmd, isSaturday, isSunday, weekDays, weekdayLabel } from '../util/date.js';
import { clear, el } from '../util/dom.js';
import { renderToken } from './token.js';

/**
 * @typedef {object} BoardView
 * @property {number} anchorDay 表示したい週のどこかの日
 * @property {number} kidId
 * @property {number} weekStart
 * @property {number} today
 * @property {boolean} [showLabels]
 * @property {number} [selectedStickerId]
 * @property {Set<number>} [trashPicks] ゴミ箱モードで消す候補にした配置の id
 */

/**
 * @param {any} db
 * @param {BoardView} view
 * @param {HTMLElement} container
 * @returns {HTMLElement} container
 */
export function renderWeek(db, view, container) {
  clear(container);
  container.classList.add('week');
  container.setAttribute('role', 'grid');
  container.setAttribute('aria-label', 'こんしゅうのよてい');

  const days = weekDays(view.anchorDay, view.weekStart);
  const showLabels = view.showLabels !== false;

  for (const day of days) {
    const { d } = dayToYmd(day);
    const label = weekdayLabel(day);
    const items = listPlacements(db, view.kidId, day);
    const full = isDayFull(db, view.kidId, day);

    const classes = ['week__col'];
    if (isSaturday(day)) classes.push('is-saturday');
    if (isSunday(day)) classes.push('is-sunday');
    if (day === view.today) classes.push('is-today');
    if (items.length === 0) classes.push('is-empty');
    if (full) classes.push('is-full');

    const head = el(
      'div',
      { class: 'week__head' },
      el('span', { class: 'week__date', text: String(d) }),
      el('span', { class: 'week__kana', text: label.kana }),
      el('span', { class: 'week__kanji', text: label.kanji })
    );

    const cell = el('div', {
      class: 'week__cell',
      role: 'gridcell',
      'aria-label': `${d}日 ${label.kanji}曜日 ${
        items.length ? items.map((item) => item.label || item.emoji).join('、') : 'よていなし'
      }`,
      dataset: {
        dropTarget: 'day',
        dragSource: 'day',
        kidId: view.kidId,
        day,
        count: items.length,
      },
    });

    for (const item of items) {
      cell.appendChild(
        renderToken({
          emoji: item.emoji,
          label: item.label,
          color: item.color,
          size: 'md',
          picked: !!(view.trashPicks && view.trashPicks.has(item.id)),
          showLabel: showLabels,
          dataset: { dragSource: 'placed', placeId: item.id, slot: item.slot },
        })
      );
    }

    if (items.length === 0) {
      cell.appendChild(el('span', { class: 'week__blank', text: '', 'aria-hidden': 'true' }));
    }

    container.appendChild(el('div', { class: classes.join(' '), dataset: { day } }, head, cell));
  }

  fitWeekTokens(container);
  return container;
}

/** これより小さくするくらいなら、縮めずにスクロールさせる */
const MIN_TOKEN_PX = 16;

/**
 * 実測した内寸から、マグネットの大きさの上限を決める。
 *
 * CSS の vh 見積もりだけでは、上のバーや置き場の高さぶんの誤差が出る。
 * ここで実際のセルを測って `--fit-cap` を入れるので、どんなウィンドウ比でも
 * 1 日ぶんが枠の中に収まる。
 *
 * 縦 1 列で入らないほど画面が低いときは、折り返して（is-wrap）
 * いちばん大きく置ける寸法を探す。それでも無理なときだけスクロールに任せる。
 *
 * 画面に出ていない（内寸が取れない）ときは何もしない。
 *
 * @param {HTMLElement} container
 */
export function fitWeekTokens(container) {
  for (const cell of container.querySelectorAll('.week__cell')) {
    cell.style.removeProperty('--fit-cap');
    cell.classList.remove('is-wrap');

    const tokens = cell.querySelectorAll('.token');
    const count = tokens.length;
    if (count === 0) continue;

    const style = getComputedStyle(cell);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const gap = parseFloat(style.rowGap) || 0;
    const innerH = cell.clientHeight - padY;
    const innerW = cell.clientWidth - padX;
    if (!(innerH > 0) || !(innerW > 0)) continue; // detached / display:none

    // 1) 縦 1 列で収まるか（写真のボードと同じ見え方を優先する）
    const oneColumn = Math.floor((innerH - gap * (count - 1)) / count);
    if (oneColumn >= MIN_TOKEN_PX) {
      cell.style.setProperty('--fit-cap', `${oneColumn}px`);
      continue;
    }

    // 2) 収まらないので折り返す。CSS が出す大きさから 1px ずつ下げて探す。
    const ideal = Math.max(Math.round(tokens[0].getBoundingClientRect().width), MIN_TOKEN_PX);
    for (let size = ideal; size >= MIN_TOKEN_PX; size--) {
      const perRow = Math.max(1, Math.floor((innerW + gap) / (size + gap)));
      const rows = Math.ceil(count / perRow);
      if (rows * size + gap * (rows - 1) <= innerH) {
        cell.classList.add('is-wrap');
        cell.style.setProperty('--fit-cap', `${size}px`);
        break;
      }
    }
  }
  return container;
}

/**
 * ヘッダの「6 がつ」タグ用。週が月をまたぐときは両方出す。
 * @param {BoardView} view
 */
export function weekMonthText(view) {
  const days = weekDays(view.anchorDay, view.weekStart);
  const first = dayToYmd(days[0]);
  const last = dayToYmd(days[6]);
  return first.m === last.m ? `${first.m}` : `${first.m}・${last.m}`;
}

/**
 * 週の見出し（読み上げ・設定画面用）。
 * @param {BoardView} view
 */
export function weekRangeText(view) {
  const days = weekDays(view.anchorDay, view.weekStart);
  const a = dayToYmd(days[0]);
  const b = dayToYmd(days[6]);
  if (a.y !== b.y) return `${a.y}年${a.m}月${a.d}日 〜 ${b.y}年${b.m}月${b.d}日`;
  if (a.m !== b.m) return `${a.y}年${a.m}月${a.d}日 〜 ${b.m}月${b.d}日`;
  return `${a.y}年${a.m}月${a.d}日 〜 ${b.d}日`;
}
