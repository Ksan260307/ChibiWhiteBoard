import { describe, it, expect } from './harness.js';
import { D, cleanupContainers, makeContainer, makeDb, makeFilledDb, makeTwoKidDb, pick, pickAll } from './fixtures.js';
import { MONTH_VISIBLE, monthMonthText, monthRangeText, renderMonth } from '../src/ui/board-month.js';
import { MAX_PER_DAY, placeSticker } from '../src/store/soa.js';
import { ymdToDay } from '../src/util/date.js';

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
  renderMonth(db, view(overrides), container);
  return container;
}

describe('render/month: 骨組み', () => {
  it('42 セルできる', () => {
    const { db } = makeFilledDb();
    expect(pickAll(draw(db), '.month__cell')).toHaveLength(42);
    cleanupContainers();
  });

  it('曜日の見出しが 7 個出る', () => {
    const { db } = makeFilledDb();
    const dow = pickAll(draw(db), '.month__dow-kanji').map((node) => node.textContent);
    expect(dow).toEqual(['月', '火', '水', '木', '金', '土', '日']);
    cleanupContainers();
  });

  it('見出しにふりがなも出る', () => {
    const { db } = makeFilledDb();
    const kana = pickAll(draw(db), '.month__dow-kana').map((node) => node.textContent);
    expect(kana[0]).toBe('げつ');
    expect(kana[6]).toBe('にち');
    cleanupContainers();
  });

  it('日曜はじまりにすると見出しが変わる', () => {
    const { db } = makeFilledDb();
    const dow = pickAll(draw(db, { weekStart: 0 }), '.month__dow-kanji').map((n) => n.textContent);
    expect(dow).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    cleanupContainers();
  });

  it('土日の見出しに印が付く', () => {
    const { db } = makeFilledDb();
    const dow = pickAll(draw(db), '.month__dow');
    expect(dow[5].classList.contains('is-saturday')).toBeTruthy();
    expect(dow[6].classList.contains('is-sunday')).toBeTruthy();
    cleanupContainers();
  });

  it('month クラスが付く', () => {
    const { db } = makeFilledDb();
    expect(draw(db).classList.contains('month')).toBeTruthy();
    cleanupContainers();
  });
});

describe('render/month: 日付とはみ出し', () => {
  it('2026年6月は 1 日から始まる', () => {
    const { db } = makeFilledDb();
    const dates = pickAll(draw(db), '.month__date').map((node) => node.textContent);
    expect(dates[0]).toBe('1');
    expect(dates[29]).toBe('30');
    cleanupContainers();
  });

  it('2026年6月は 30 セルが月内', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    expect(cells.filter((cell) => !cell.classList.contains('is-outside'))).toHaveLength(30);
    cleanupContainers();
  });

  it('2026年7月は前月が 2 日はみ出す', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db, { anchorDay: D.jul1 }), '.month__cell');
    expect(cells[0].classList.contains('is-outside')).toBeTruthy();
    expect(cells[1].classList.contains('is-outside')).toBeTruthy();
    expect(cells[2].classList.contains('is-outside')).toBeFalsy();
    expect(pick(cells[2], '.month__date').textContent).toBe('1');
    cleanupContainers();
  });

  it('翌月のはみ出しにも印が付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    expect(cells[30].classList.contains('is-outside')).toBeTruthy();
    expect(cells[41].classList.contains('is-outside')).toBeTruthy();
    cleanupContainers();
  });

  it('うるう年の 2 月も収まる', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db, { anchorDay: ymdToDay(2024, 2, 15) }), '.month__cell');
    expect(cells.filter((cell) => !cell.classList.contains('is-outside'))).toHaveLength(29);
    cleanupContainers();
  });

  it('土日のセルに印が付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    expect(cells[5].classList.contains('is-saturday')).toBeTruthy();
    expect(cells[6].classList.contains('is-sunday')).toBeTruthy();
    cleanupContainers();
  });

  it('きょうのセルに印が付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db, { today: D.wed }), '.month__cell');
    const marked = cells.filter((cell) => cell.classList.contains('is-today'));
    expect(marked).toHaveLength(1);
    expect(Number(marked[0].dataset.day)).toBe(D.wed);
    cleanupContainers();
  });

  it('月の外がきょうでも表示に出ていれば印が付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db, { anchorDay: D.jul1, today: D.jun30 }), '.month__cell');
    expect(cells[1].classList.contains('is-today')).toBeTruthy();
    cleanupContainers();
  });

  it('月をまたいで動かすと中身が変わる', () => {
    const { db } = makeFilledDb();
    const june = pickAll(draw(db), '.token').length;
    const july = pickAll(draw(db, { anchorDay: D.jul1 }), '.token').length;
    expect(june).toBe(4);
    expect(july).toBe(0);
    cleanupContainers();
  });
});

describe('render/month: トークン', () => {
  it('その日のぶんだけ小さい丸が出る', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    const monday = cells.find((cell) => Number(cell.dataset.day) === D.mon);
    expect(pickAll(monday, '.token')).toHaveLength(2);
    cleanupContainers();
  });

  it('小さいサイズで描かれる', () => {
    const { db } = makeFilledDb();
    expect(pick(draw(db), '.token').classList.contains('token--sm')).toBeTruthy();
    cleanupContainers();
  });

  it('ラベルは出さない', () => {
    const { db } = makeFilledDb();
    expect(draw(db).querySelector('.token__label')).toBeNull();
    cleanupContainers();
  });

  it(`${MONTH_VISIBLE} 個までしか出さず、残りは +n になる`, () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cells = pickAll(draw(db), '.month__cell');
    const monday = cells.find((cell) => Number(cell.dataset.day) === D.mon);
    expect(pickAll(monday, '.token')).toHaveLength(MONTH_VISIBLE);
    expect(pick(monday, '.month__more').textContent).toBe(`+${MAX_PER_DAY - MONTH_VISIBLE}`);
    cleanupContainers();
  });

  it('ちょうどの数なら +n は出ない', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MONTH_VISIBLE; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cells = pickAll(draw(db), '.month__cell');
    const monday = cells.find((cell) => Number(cell.dataset.day) === D.mon);
    expect(monday.querySelector('.month__more')).toBeNull();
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

  it('ゴミばこモードで選んだものには印が付く', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const container = makeContainer();
    renderMonth(db, { ...view(), trashPicks: new Set([id]) }, container);
    expect(pick(container, '.token').classList.contains('is-picked')).toBeTruthy();
    cleanupContainers();
  });

  it('空の日に is-empty が付く', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    const friday = cells.find((cell) => Number(cell.dataset.day) === D.fri);
    expect(friday.classList.contains('is-empty')).toBeTruthy();
    cleanupContainers();
  });
});

describe('render/month: ドロップ先と再描画', () => {
  it('セルに kidId と day が入る', () => {
    const { db, kid } = makeFilledDb();
    const cell = pick(draw(db, { kidId: kid }), '.month__cell');
    expect(cell.dataset.dropTarget).toBe('day');
    expect(Number(cell.dataset.kidId)).toBe(kid);
    expect(Number(cell.dataset.day)).toBe(D.jun1);
    cleanupContainers();
  });

  it('はみ出しのセルにも置ける', () => {
    const { db } = makeFilledDb();
    const cells = pickAll(draw(db), '.month__cell');
    expect(cells[41].dataset.dropTarget).toBe('day');
    cleanupContainers();
  });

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
    renderMonth(db, view(), container);
    const first = container.innerHTML;
    renderMonth(db, view(), container);
    expect(container.innerHTML).toBe(first);
    cleanupContainers();
  });

  it('1 日に上限まで置いてもセルからはみ出さない', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cells = pickAll(draw(db), '.month__cell');
    const monday = cells.find((cell) => Number(cell.dataset.day) === D.mon);
    expect(pickAll(monday, '.token')).toHaveLength(MONTH_VISIBLE);
    expect(pick(monday, '.month__more').textContent).toBe(`+${MAX_PER_DAY - MONTH_VISIBLE}`);
    expect(Number(monday.dataset.count)).toBe(MAX_PER_DAY);
    cleanupContainers();
  });

  it('隠れた分は日をタップして週表示で見る想定（count が残る）', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const cells = pickAll(draw(db), '.month__cell');
    const monday = cells.find((cell) => Number(cell.dataset.day) === D.mon);
    expect(monday.dataset.dragSource).toBe('day');
    expect(monday.getAttribute('aria-label')).toContain(`${MAX_PER_DAY}件`);
    cleanupContainers();
  });

  it('予定が空でも 42 セル出る', () => {
    const { db } = makeDb();
    expect(pickAll(draw(db), '.month__cell')).toHaveLength(42);
    expect(pickAll(draw(db), '.token')).toHaveLength(0);
    cleanupContainers();
  });
});

describe('render/month: 見出しの文字', () => {
  it('月の数字を返す', () => {
    expect(monthMonthText(view())).toBe('6');
    expect(monthMonthText(view({ anchorDay: D.jul1 }))).toBe('7');
  });

  it('年月の見出しを返す', () => {
    expect(monthRangeText(view())).toBe('2026年6月');
    expect(monthRangeText(view({ anchorDay: ymdToDay(2027, 1, 5) }))).toBe('2027年1月');
  });
});
