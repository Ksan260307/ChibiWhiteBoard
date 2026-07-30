/**
 * 見た目の詰まり具合を CSS ごと検証する。
 *
 * ここだけは app.css を実際に読み込んで測る（1 日にたくさん置いたときに
 * ボードからはみ出さないことは、CSS を通さないと確かめられないため）。
 * 読み込んだ <link> はテストの終わりに必ず外す。
 */

import { describe, it, expect } from './harness.js';
import { D, cleanupContainers, makeContainer, makeDb, pick, pickAll } from './fixtures.js';
import { renderToken } from '../src/ui/token.js';
import { fitWeekTokens, renderWeek } from '../src/ui/board-week.js';
import { MAX_PER_DAY, placeSticker } from '../src/store/soa.js';
import { el } from '../src/util/dom.js';

/** app.css を一時的に当てて fn を実行する */
async function withAppCss(fn) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '../assets/css/app.css';
  const ready = new Promise((resolve, reject) => {
    link.onload = resolve;
    link.onerror = () => reject(new Error('app.css を読み込めません'));
  });
  document.head.appendChild(link);
  await ready;
  try {
    return await fn();
  } finally {
    link.remove();
    cleanupContainers();
  }
}

/**
 * 週表示のセルを 1 つだけ作って、マグネットを count 個入れる。
 * @param {number} count
 * @param {{height?: number, width?: number}} [size]
 */
function buildCell(count, size = {}) {
  const host = makeContainer();
  // .test-container は display:none なので、測れるように上書きして画面外へ置く
  host.style.cssText = `position:fixed; left:-10000px; top:0; display:block; width:${size.width || 140}px;`;

  const cell = el('div', {
    class: 'week__cell',
    dataset: { count },
  });
  for (let i = 0; i < count; i++) {
    cell.appendChild(
      renderToken({
        emoji: '🏫',
        label: 'ようちえん',
        color: 4,
        size: 'md',
        dataset: { dragSource: 'placed', placeId: i + 1 },
      })
    );
  }
  const col = el(
    'div',
    { class: 'week__col', style: { width: `${size.width || 140}px`, height: `${size.height || 460}px` } },
    cell
  );
  host.appendChild(col);
  return { host, col, cell };
}

/** セルの中身が枠を出ていないか */
function fitsInside(cell) {
  const tokens = pickAll(cell, '.token');
  if (!tokens.length) return true;
  const box = cell.getBoundingClientRect();
  const last = tokens[tokens.length - 1].getBoundingClientRect();
  const first = tokens[0].getBoundingClientRect();
  return first.top >= box.top - 0.5 && last.bottom <= box.bottom + 0.5;
}

function tokenSize(cell) {
  const token = cell.querySelector('.token');
  return token ? Math.round(token.getBoundingClientRect().width * 100) / 100 : 0;
}

describe('css: 週表示の詰まり具合', () => {
  it('4 個までは普通の大きさのまま', async () => {
    await withAppCss(() => {
      const one = buildCell(1);
      const four = buildCell(4);
      expect(tokenSize(four.cell)).toBe(tokenSize(one.cell));
      expect(getComputedStyle(one.cell).getPropertyValue('--fit').trim()).toBe('1');
    });
  });

  it('5 個からは小さくなる', async () => {
    await withAppCss(() => {
      const four = buildCell(4);
      const five = buildCell(5);
      expect(tokenSize(five.cell)).toBeLessThan(tokenSize(four.cell));
    });
  });

  it('数が増えるほど小さくなる（5〜10 で単調）', async () => {
    await withAppCss(() => {
      const sizes = [];
      for (let n = 5; n <= MAX_PER_DAY; n++) sizes.push(tokenSize(buildCell(n).cell));
      for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThan(sizes[i - 1]);
    });
  });

  it('1〜10 個どれでも枠の中に収まる', async () => {
    await withAppCss(() => {
      for (let n = 1; n <= MAX_PER_DAY; n++) {
        const { cell } = buildCell(n);
        expect(fitsInside(cell)).toBeTruthy();
      }
    });
  });

  it('10 個でもスクロールしなくて済む', async () => {
    await withAppCss(() => {
      const { cell } = buildCell(MAX_PER_DAY);
      expect(cell.scrollHeight - cell.clientHeight).toBeLessThanOrEqual(0);
    });
  });

  it('画面が低いときはスクロールで逃げられる', async () => {
    await withAppCss(() => {
      const { cell } = buildCell(MAX_PER_DAY, { height: 150 });
      expect(getComputedStyle(cell).overflowY).toBe('auto');
    });
  });

  it('6 個までは名前が見える', async () => {
    await withAppCss(() => {
      for (const n of [1, 4, 5, 6]) {
        const { cell } = buildCell(n);
        const label = cell.querySelector('.token__label');
        // -webkit-box は Chrome の計算値では flow-root になるので、
        // 「消えていないこと」と「実際に高さがあること」で見る
        expect(getComputedStyle(label).display === 'none').toBeFalsy();
        expect(label.getBoundingClientRect().height).toBeGreaterThan(0);
      }
    });
  });

  it('7 個からは名前を畳んで絵文字を大きくする', async () => {
    await withAppCss(() => {
      for (const n of [7, 8, 9, MAX_PER_DAY]) {
        const { cell } = buildCell(n);
        expect(getComputedStyle(cell.querySelector('.token__label')).display).toBe('none');
        const emojiPx = parseFloat(getComputedStyle(cell.querySelector('.token__emoji')).fontSize);
        const size = tokenSize(cell);
        expect(emojiPx / size).toBeGreaterThan(0.5);
      }
    });
  });

  it('10 個でも絵文字が 16px 以上ある', async () => {
    await withAppCss(() => {
      const { cell } = buildCell(MAX_PER_DAY);
      const emojiPx = parseFloat(getComputedStyle(cell.querySelector('.token__emoji')).fontSize);
      expect(emojiPx).toBeGreaterThanOrEqual(16);
    });
  });

  it('マグネットは丸のまま（縦横が同じ）', async () => {
    await withAppCss(() => {
      for (const n of [1, 6, MAX_PER_DAY]) {
        const { cell } = buildCell(n);
        const box = cell.querySelector('.token').getBoundingClientRect();
        expect(Math.abs(box.width - box.height)).toBeLessThan(1);
      }
    });
  });
});

/**
 * 週表示ぜんぶを、指定した大きさの箱の中に本物どおり組む。
 * （ボードの枠からはみ出さないことを測るため）
 * @param {number} width
 * @param {number} height
 * @param {number} perDay
 */
function buildWeek(width, height, perDay) {
  const { db, kid, school } = makeDb();
  for (let d = 0; d < 7; d++) {
    for (let i = 0; i < perDay; i++) placeSticker(db, { kidId: kid, day: D.mon + d, stickerId: school });
  }
  const host = makeContainer();
  host.style.cssText = `position:fixed; left:-10000px; top:0; display:block; width:${width}px; height:${height}px;`;
  const view = el('div', { class: 'board__view', style: { width: `${width}px`, height: `${height}px` } });
  host.appendChild(view);
  renderWeek(
    db,
    { anchorDay: D.mon, kidId: kid, weekStart: 1, today: D.wed, showLabels: true },
    view
  );
  return { db, view, cols: pickAll(view, '.week__col'), cells: pickAll(view, '.week__cell') };
}

describe('css: 週の枠からはみ出さない（グリッド行の clamp）', () => {
  it('上限まで置いても列がボードの外へ出ない', async () => {
    await withAppCss(() => {
      const { view, cols } = buildWeek(1000, 480, MAX_PER_DAY);
      const bottom = view.getBoundingClientRect().bottom;
      for (const col of cols) {
        expect(col.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
      }
    });
  });

  it('土日の地色も枠の中で終わる', async () => {
    await withAppCss(() => {
      const { view, cols } = buildWeek(1000, 480, MAX_PER_DAY);
      const box = view.getBoundingClientRect();
      const sat = cols[5].getBoundingClientRect();
      const sun = cols[6].getBoundingClientRect();
      expect(cols[5].classList.contains('is-saturday')).toBeTruthy();
      expect(cols[6].classList.contains('is-sunday')).toBeTruthy();
      expect(sat.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
      expect(sun.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
      expect(Math.round(sun.height)).toBeLessThanOrEqual(Math.round(box.height));
    });
  });

  it('横に広く縦が短い画面でもはみ出さない', async () => {
    await withAppCss(() => {
      for (const [w, h] of [
        [1900, 480],
        [1900, 300],
        [1400, 260],
        [1000, 200],
      ]) {
        const { view, cols, cells } = buildWeek(w, h, MAX_PER_DAY);
        const bottom = view.getBoundingClientRect().bottom;
        for (const col of cols) expect(col.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
        for (const cell of cells) {
          const tokens = pickAll(cell, '.token');
          expect(tokens[tokens.length - 1].getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
        }
      }
    });
  });

  it('置いた丸がボードの下辺を越えない', async () => {
    await withAppCss(() => {
      const { view, cells } = buildWeek(1000, 480, MAX_PER_DAY);
      const bottom = view.getBoundingClientRect().bottom;
      for (const cell of cells) {
        for (const token of pickAll(cell, '.token')) {
          expect(token.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
        }
      }
    });
  });

  it('低い画面では折り返してでも収める', async () => {
    await withAppCss(() => {
      const { cells } = buildWeek(1900, 260, MAX_PER_DAY);
      const cell = cells[0];
      expect(cell.classList.contains('is-wrap')).toBeTruthy();
      expect(cell.scrollHeight - cell.clientHeight).toBeLessThanOrEqual(0);
    });
  });

  it('普通の高さなら折り返さず縦 1 列のまま', async () => {
    await withAppCss(() => {
      const { cells } = buildWeek(1000, 520, MAX_PER_DAY);
      expect(cells[0].classList.contains('is-wrap')).toBeFalsy();
    });
  });

  it('少ない数なら折り返さない', async () => {
    await withAppCss(() => {
      const { cells } = buildWeek(1000, 480, 3);
      for (const cell of cells) expect(cell.classList.contains('is-wrap')).toBeFalsy();
    });
  });

  it('fitWeekTokens が実測から上限を入れる', async () => {
    await withAppCss(() => {
      const { view, cells } = buildWeek(1000, 480, MAX_PER_DAY);
      expect(cells[0].style.getPropertyValue('--fit-cap')).toMatch(/^\d+px$/);
      // もう一度呼んでも同じ値（冪等）
      const before = cells[0].style.getPropertyValue('--fit-cap');
      fitWeekTokens(view);
      expect(cells[0].style.getPropertyValue('--fit-cap')).toBe(before);
    });
  });

  it('画面に無い（detached な）ときは触らない', async () => {
    await withAppCss(() => {
      const { db, kid, school } = makeDb();
      for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
      // document に入れずに描く（内寸が取れないので測らないでほしい）
      const detached = document.createElement('div');
      renderWeek(db, { anchorDay: D.mon, kidId: kid, weekStart: 1, today: D.wed, showLabels: true }, detached);
      const cell = pick(detached, '.week__cell');
      expect(cell.clientHeight).toBe(0);
      expect(cell.style.getPropertyValue('--fit-cap')).toBe('');
      expect(cell.classList.contains('is-wrap')).toBeFalsy();
      // 中身そのものは普通に描けている
      expect(pickAll(detached, '.week__col')).toHaveLength(7);
      expect(pickAll(cell, '.token')).toHaveLength(MAX_PER_DAY);
    });
  });

  it('display:none のコンテナでも落ちない', async () => {
    await withAppCss(() => {
      const { db, kid, school } = makeDb();
      placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
      const host = makeContainer();
      const view = el('div', { style: { display: 'none' } });
      host.appendChild(view);
      renderWeek(db, { anchorDay: D.mon, kidId: kid, weekStart: 1, today: D.wed, showLabels: true }, view);
      expect(pickAll(view, '.week__col')).toHaveLength(7);
      expect(pick(view, '.week__cell').style.getPropertyValue('--fit-cap')).toBe('');
    });
  });

  it('数が減ったら折り返しと上限が外れる', async () => {
    await withAppCss(() => {
      const { cells } = buildWeek(1900, 260, MAX_PER_DAY);
      expect(cells[0].classList.contains('is-wrap')).toBeTruthy();
      const few = buildWeek(1900, 260, 1);
      expect(few.cells[0].classList.contains('is-wrap')).toBeFalsy();
    });
  });
});

describe('css: 日付の囲みとふりがな', () => {
  it('「きょう」の囲みがふりがなに重ならない', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:-10000px; top:0; display:block; width:140px;';
      const col = el(
        'div',
        { class: 'week__col is-today', style: { width: '140px' } },
        el(
          'div',
          { class: 'week__head' },
          el('span', { class: 'week__date', text: '30' }),
          el('span', { class: 'week__kana', text: 'もく' }),
          el('span', { class: 'week__kanji', text: '木' })
        )
      );
      host.appendChild(col);
      const date = col.querySelector('.week__date').getBoundingClientRect();
      const kana = col.querySelector('.week__kana').getBoundingClientRect();
      // 囲みは inset:0 なので日付の箱がそのまま囲みの大きさになる
      expect(kana.top).toBeGreaterThanOrEqual(date.bottom);
    });
  });

  it('日付に囲みの余白がある', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:-10000px; top:0; display:block; width:140px;';
      const date = el('span', { class: 'week__date', text: '30' });
      host.appendChild(el('div', { class: 'week__col is-today' }, el('div', { class: 'week__head' }, date)));
      const style = getComputedStyle(date);
      expect(parseFloat(style.paddingLeft)).toBeGreaterThan(0);
      expect(parseFloat(style.marginBottom)).toBeGreaterThan(0);
    });
  });
});

describe('css: 長いなまえが丸の中に収まる', () => {
  /**
   * @param {string} label
   * @param {'lg'|'md'} size
   */
  function drawLabel(label, size = 'lg') {
    const host = makeContainer();
    host.style.cssText = 'position:fixed; left:-10000px; top:0; display:block;';
    const token = renderToken({ emoji: '🏫', label, color: 4, size });
    host.appendChild(token);
    return token;
  }

  it('長くなるほど字が小さくなる', async () => {
    await withAppCss(() => {
      const sizes = ['ピアノ', 'ようちえん', 'えのきょうしつ', 'あ'.repeat(12)].map((label) =>
        parseFloat(getComputedStyle(drawLabel(label).querySelector('.token__label')).fontSize)
      );
      for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThan(sizes[i - 1]);
    });
  });

  it('上限いっぱいのなまえでも丸から出ない', async () => {
    await withAppCss(() => {
      const token = drawLabel('あ'.repeat(12));
      const label = token.querySelector('.token__label');
      const tb = token.getBoundingClientRect();
      const lb = label.getBoundingClientRect();
      expect(lb.left).toBeGreaterThanOrEqual(tb.left - 0.5);
      expect(lb.right).toBeLessThanOrEqual(tb.right + 0.5);
      expect(lb.bottom).toBeLessThanOrEqual(tb.bottom + 0.5);
    });
  });

  it('上限いっぱいのなまえでも切れずに全部出る', async () => {
    await withAppCss(() => {
      const label = drawLabel('あ'.repeat(12)).querySelector('.token__label');
      expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight + 1);
      expect(label.textContent).toHaveLength(12);
    });
  });

  it('長いなまえは 3 行まで使う', async () => {
    await withAppCss(() => {
      const label = drawLabel('あ'.repeat(12)).querySelector('.token__label');
      expect(getComputedStyle(label).webkitLineClamp).toBe('3');
    });
  });

  it('短いなまえは 2 行まで', async () => {
    await withAppCss(() => {
      const label = drawLabel('ピアノ').querySelector('.token__label');
      expect(getComputedStyle(label).webkitLineClamp).toBe('2');
    });
  });

  it('小さい丸でも丸から出ない', async () => {
    await withAppCss(() => {
      const token = drawLabel('あ'.repeat(12), 'md');
      const label = token.querySelector('.token__label');
      expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
        token.getBoundingClientRect().right + 0.5
      );
    });
  });
});

describe('css: hidden なお知らせは本当に消える', () => {
  it('hidden のトーストは表示されない（黒い丸が残らない）', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:0; bottom:0; display:block;';
      const toast = el('div', { class: 'toast', hidden: true }, el('span', { text: '' }));
      host.appendChild(toast);
      expect(getComputedStyle(toast).display).toBe('none');
      const box = toast.getBoundingClientRect();
      expect(box.width).toBe(0);
      expect(box.height).toBe(0);
    });
  });

  it('hidden のバナーも表示されない', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:0; top:0; display:block;';
      const banner = el('div', { class: 'banner', hidden: true });
      host.appendChild(banner);
      expect(getComputedStyle(banner).display).toBe('none');
      expect(banner.getBoundingClientRect().height).toBe(0);
    });
  });

  it('hidden を外せば出る', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:0; bottom:0; display:block;';
      const toast = el('div', { class: 'toast' }, el('span', { text: 'できた' }));
      host.appendChild(toast);
      expect(getComputedStyle(toast).display).toBe('flex');
      expect(toast.getBoundingClientRect().height).toBeGreaterThan(0);
    });
  });
});

describe('css: 浮いているお知らせが操作を邪魔しない', () => {
  it('トーストとバナーは指を通す', async () => {
    const css = await fetch('../assets/css/app.css').then((res) => res.text());
    const at = css.indexOf('.banner,\n.toast {');
    expect(at).toBeGreaterThan(0);
    expect(css.slice(at, css.indexOf('}', at)).includes('pointer-events: none')).toBeTruthy();
  });

  it('中のボタンだけは押せる', async () => {
    const css = await fetch('../assets/css/app.css').then((res) => res.text());
    const at = css.indexOf('.banner button,\n.toast button {');
    expect(at).toBeGreaterThan(0);
    expect(css.slice(at, css.indexOf('}', at)).includes('pointer-events: auto')).toBeTruthy();
  });
});

describe('css: 絵文字はカラー絵文字フォントで描く', () => {
  it('マグネットの絵文字に絵文字フォントが当たっている', async () => {
    await withAppCss(() => {
      const host = makeContainer();
      host.style.cssText = 'position:fixed; left:-10000px; top:0; display:block;';
      host.appendChild(renderToken({ emoji: '⚽', label: 'サッカー', color: 4 }));
      const family = getComputedStyle(host.querySelector('.token__emoji')).fontFamily;
      expect(/Emoji/i.test(family)).toBeTruthy();
    });
  });

  it('絵文字フォントが日本語フォントより先にある', async () => {
    const css = await fetch('../assets/css/app.css').then((res) => res.text());
    const at = css.indexOf('--font-emoji');
    expect(at).toBeGreaterThan(0);
    const block = css.slice(at, css.indexOf(';', at));
    expect(block.indexOf('Emoji')).toBeGreaterThan(0);
    // ⚽ ⚾ が白黒で出る原因になる日本語フォントは含めない
    expect(block.includes('Hiragino')).toBeFalsy();
    expect(block.includes('Yu Gothic')).toBeFalsy();
    expect(block.includes('Noto Sans JP')).toBeFalsy();
  });
});
