import { describe, it, expect } from './harness.js';
import { D, cleanupContainers, makeContainer, makeDb, makeFilledDb, makeTwoKidDb, pick, pickAll } from './fixtures.js';
import { renderWeek, weekMonthText, weekRangeText } from '../src/ui/board-week.js';
import { MAX_PER_DAY, placeSticker } from '../src/store/soa.js';

/**
 * @param {any} db
 * @param {object} [overrides]
 */
function view(overrides = {}) {
  return {
    anchorDay: D.mon,
    kidId: 1,
    weekStart: 1,
    today: D.wed,
    showLabels: true,
    ...overrides,
  };
}

function draw(db, overrides) {
  const container = makeContainer();
  renderWeek(db, view(overrides), container);
  return container;
}

describe('render/week: 骨組み', () => {
  it('7 列できる', () => {
    const { db } = makeFilledDb();
    expect(pickAll(draw(db), '.week__col')).toHaveLength(7);
    cleanupContainers();
  });

  it('week クラスと role が付く', () => {
    const { db } = makeFilledDb();
    const container = draw(db);
    expect(container.classList.contains('week')).toBeTruthy();
    expect(container.getAttribute('role')).toBe('grid');
    cleanupContainers();
  });

  it('日付が写真どおり 15〜21 で並ぶ', () => {
    const { db } = makeFilledDb();
    const dates = pickAll(draw(db), '.week__date').map((node) => node.textContent);
    expect(dates).toEqual(['15', '16', '17', '18', '19', '20', '21']);
    cleanupContainers();
  });

  it('ふりがなが げつ〜にち で並ぶ', () => {
    const { db } = makeFilledDb();
    const kana = pickAll(draw(db), '.week__kana').map((node) => node.textContent);
    expect(kana).toEqual(['げつ', 'か', 'すい', 'もく', 'きん', 'ど', 'にち']);
    cleanupContainers();
  });

  it('曜日の漢字が並ぶ', () => {
    const { db } = makeFilledDb();
    const kanji = pickAll(draw(db), '.week__kanji').map((node) => node.textContent);
    expect(kanji).toEqual(['月', '火', '水', '木', '金', '土', '日']);
    cleanupContainers();
  });

  it('日曜はじまりにすると並びが変わる', () => {
    const { db } = makeFilledDb();
    const kanji = pickAll(draw(db, { weekStart: 0 }), '.week__kanji').map((node) => node.textContent);
    expect(kanji).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    cleanupContainers();
  });

  it('週内のどの日を渡しても同じ週が出る', () => {
    const { db } = makeFilledDb();
    const a = draw(db, { anchorDay: D.mon }).innerHTML;
    const b = draw(db, { anchorDay: D.sun }).innerHTML;
    expect(a).toBe(b);
    cleanupContainers();
  });

  it('前の週へ動かすと日付が 7 日ずれる', () => {
    const { db } = makeFilledDb();
    const dates = pickAll(draw(db, { anchorDay: D.mon - 7 }), '.week__date').map((n) => n.textContent);
    expect(dates).toEqual(['8', '9', '10', '11', '12', '13', '14']);
    cleanupContainers();
  });
});

describe('render/week: 装飾', () => {
  it('土曜と日曜に印が付く', () => {
    const { db } = makeFilledDb();
    const cols = pickAll(draw(db), '.week__col');
    expect(cols[5].classList.contains('is-saturday')).toBeTruthy();
    expect(cols[6].classList.contains('is-sunday')).toBeTruthy();
    expect(cols[0].classList.contains('is-saturday')).toBeFalsy();
    cleanupContainers();
  });

  it('きょうに印が付く', () => {
    const { db } = makeFilledDb();
    const cols = pickAll(draw(db, { today: D.wed }), '.week__col');
    expect(cols[2].classList.contains('is-today')).toBeTruthy();
    expect(cols.filter((col) => col.classList.contains('is-today'))).toHaveLength(1);
    cleanupContainers();
  });

  it('週の外がきょうなら印は付かない', () => {
    const { db } = makeFilledDb();
    const cols = pickAll(draw(db, { today: D.mon + 30 }), '.week__col');
    expect(cols.filter((col) => col.classList.contains('is-today'))).toHaveLength(0);
    cleanupContainers();
  });

  it('空の日に is-empty が付く', () => {
    const { db } = makeFilledDb();
    const cols = pickAll(draw(db), '.week__col');
    expect(cols[0].classList.contains('is-empty')).toBeFalsy();
    expect(cols[4].classList.contains('is-empty')).toBeTruthy();
    cleanupContainers();
  });

  it('空の日には点線が入る', () => {
    const { db } = makeFilledDb();
    const cols = pickAll(draw(db), '.week__col');
    expect(cols[4].querySelector('.week__blank')).toBeTruthy();
    expect(cols[0].querySelector('.week__blank')).toBeNull();
    cleanupContainers();
  });

  it('上限まで置くと data-count が 10 になる（CSS が縮める合図）', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cell = pickAll(draw(db), '.week__cell')[0];
    expect(cell.dataset.count).toBe(String(MAX_PER_DAY));
    expect(pickAll(cell, '.token')).toHaveLength(MAX_PER_DAY);
    cleanupContainers();
  });

  it('data-count は 0 から上限まで正しく出る', () => {
    const { db, kid, school } = makeDb();
    for (let n = 0; n <= MAX_PER_DAY; n++) {
      if (n > 0) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
      const cell = pickAll(draw(db), '.week__cell')[0];
      expect(cell.dataset.count).toBe(String(n));
    }
    cleanupContainers();
  });

  it('いっぱいの日に is-full が付く', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cols = pickAll(draw(db), '.week__col');
    expect(cols[0].classList.contains('is-full')).toBeTruthy();
    cleanupContainers();
  });
});

describe('render/week: トークン', () => {
  it('置いたぶんだけ丸が出る', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.week__cell');
    expect(pickAll(cells[0], '.token')).toHaveLength(2);
    expect(pickAll(cells[1], '.token')).toHaveLength(1);
    expect(pickAll(cells[4], '.token')).toHaveLength(0);
    cleanupContainers();
  });

  it('絵文字とラベルが出る', () => {
    const { db } = makeFilledDb();
    const token = pick(draw(db), '.week__cell .token');
    expect(pick(token, '.token__emoji').textContent).toBe('🏫');
    expect(pick(token, '.token__label').textContent).toBe('ようちえん');
    cleanupContainers();
  });

  it('ラベルを隠す設定が効く', () => {
    const { db } = makeFilledDb();
    const container = draw(db, { showLabels: false });
    expect(container.querySelector('.token__label')).toBeNull();
    cleanupContainers();
  });

  it('色が CSS 変数として乗る', () => {
    const { db } = makeFilledDb();
    const token = pick(draw(db), '.week__cell .token');
    expect(token.dataset.color).toBe('sage');
    expect(token.style.getPropertyValue('--token-color')).toBe('var(--c-sage)');
    cleanupContainers();
  });

  it('チェックマークは出ない（「できた」機能は廃止）', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const token = pick(draw(db), '.token');
    expect(token.classList.contains('is-done')).toBeFalsy();
    expect(token.querySelector('.token__check')).toBeNull();
    cleanupContainers();
  });

  it('ゴミばこモードで選んだものには 🗑 が付く', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const container = makeContainer();
    renderWeek(db, { ...view(), trashPicks: new Set([id]) }, container);
    const token = pick(container, '.token');
    expect(token.classList.contains('is-picked')).toBeTruthy();
    expect(pick(token, '.token__pick').textContent).toBe('🗑');
    cleanupContainers();
  });

  it('slot の順に並ぶ', () => {
    const { db } = makeFilledDb();
    const slots = pickAll(draw(db), '.week__cell .token').map((node) => node.dataset.slot);
    expect(slots.slice(0, 2)).toEqual(['0', '1']);
    cleanupContainers();
  });

  it('ドラッグ元の印が付く', () => {
    const { db } = makeFilledDb();
    const token = pick(draw(db), '.week__cell .token');
    expect(token.dataset.dragSource).toBe('placed');
    expect(Number(token.dataset.placeId)).toBeGreaterThan(0);
    cleanupContainers();
  });
});

describe('render/week: ドロップ先の情報', () => {
  it('セルに kidId と day が入る', () => {
    const { db, kid } = makeFilledDb();
    const cells = pickAll(draw(db, { kidId: kid }), '.week__cell');
    expect(cells[0].dataset.dropTarget).toBe('day');
    expect(Number(cells[0].dataset.kidId)).toBe(kid);
    expect(Number(cells[0].dataset.day)).toBe(D.mon);
    expect(Number(cells[6].dataset.day)).toBe(D.sun);
    cleanupContainers();
  });

  it('セルはタップ用のドラッグ元にもなる', () => {
    const { db } = makeFilledDb();
    expect(pick(draw(db), '.week__cell').dataset.dragSource).toBe('day');
    cleanupContainers();
  });

  it('個数が data-count に入る', () => {
    const { db } = makeFilledDb();
    const counts = pickAll(draw(db), '.week__cell').map((cell) => cell.dataset.count);
    expect(counts).toEqual(['2', '1', '0', '1', '0', '0', '0']);
    cleanupContainers();
  });

  it('読み上げ用のラベルが付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.week__cell');
    expect(cells[0].getAttribute('aria-label')).toContain('ようちえん');
    expect(cells[4].getAttribute('aria-label')).toContain('よていなし');
    cleanupContainers();
  });
});

describe('render/week: 子どもの切り替えと再描画', () => {
  it('別の子には別の予定が出る', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    expect(pickAll(draw(db, { kidId: kidA }), '.token')).toHaveLength(1);
    expect(pickAll(draw(db, { kidId: kidB }), '.token')).toHaveLength(0);
    cleanupContainers();
  });

  it('同じ状態で 2 回描くと同じ DOM になる', () => {
    const { db } = makeFilledDb();
    const container = makeContainer();
    renderWeek(db, view(), container);
    const first = container.innerHTML;
    renderWeek(db, view(), container);
    expect(container.innerHTML).toBe(first);
    cleanupContainers();
  });

  it('再描画で古いトークンが残らない', () => {
    const { db, kid, school } = makeFilledDb();
    const container = makeContainer();
    renderWeek(db, view(), container);
    const before = pickAll(container, '.token').length;
    placeSticker(db, { kidId: kid, day: D.fri, stickerId: school });
    renderWeek(db, view(), container);
    expect(pickAll(container, '.token')).toHaveLength(before + 1);
    cleanupContainers();
  });

  it('空の DB でも 7 列出る', () => {
    const { db } = makeDb();
    expect(pickAll(draw(db), '.week__col')).toHaveLength(7);
    expect(pickAll(draw(db), '.token')).toHaveLength(0);
    cleanupContainers();
  });
});

describe('render/week: 見出しの文字', () => {
  it('同じ月なら月の数字だけ', () => {
    expect(weekMonthText(view())).toBe('6');
  });

  it('月をまたぐと 2 つ出る', () => {
    expect(weekMonthText(view({ anchorDay: D.jun30 }))).toBe('6・7');
  });

  it('期間の見出しが読める形になる', () => {
    expect(weekRangeText(view())).toBe('2026年6月15日 〜 21日');
  });

  it('月をまたぐ期間は月も出す', () => {
    expect(weekRangeText(view({ anchorDay: D.jun30 }))).toBe('2026年6月29日 〜 7月5日');
  });

  it('年をまたぐ期間は年も出す', () => {
    const view2027 = view({ anchorDay: 20818 });
    expect(weekRangeText(view2027)).toMatch(/2026年.*2027年/);
  });
});
