import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeTwoKidDb } from './fixtures.js';
import {
  ALL_KIDS,
  MAX_LABEL_LEN,
  MAX_STICKERS,
  addSticker,
  countPlacements,
  createDb,
  exists,
  getSticker,
  graphemeLength,
  listPlacements,
  listStickers,
  moveOrder,
  placeSticker,
  removeSticker,
  stickerVisibleTo,
  updateSticker,
} from '../src/store/soa.js';

describe('soa/sticker: 作成', () => {
  it('絵文字・ラベル・色・対象が保存される', () => {
    const { db, kid } = makeDb();
    const id = addSticker(db, { emoji: '🩰', label: 'バレエ', color: 10, kidId: kid });
    const sticker = getSticker(db, id);
    expect(sticker.id).toBe(id);
    expect(sticker.emoji).toBe('🩰');
    expect(sticker.label).toBe('バレエ');
    expect(sticker.color).toBe(10);
    expect(sticker.kidId).toBe(kid);
    assertInvariants(db);
  });

  it('絵文字が無いと作れない', () => {
    const { db } = makeDb();
    expect(addSticker(db, { emoji: '', label: 'なし' })).toBe(0);
    expect(addSticker(db, { label: 'なし' })).toBe(0);
    expect(addSticker(db, {})).toBe(0);
  });

  it('絵文字が 2 文字なら 1 文字目だけ使う', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '🏫🎹' });
    expect(getSticker(db, id).emoji).toBe('🏫');
  });

  it('ZWJ でつながった絵文字が壊れない', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '👨‍👩‍👧', label: 'かぞく' });
    expect(getSticker(db, id).emoji).toBe('👨‍👩‍👧');
    expect(graphemeLength(getSticker(db, id).emoji)).toBe(1);
  });

  it('肌の色つきの絵文字も壊れない', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '👍🏽' });
    expect(getSticker(db, id).emoji).toBe('👍🏽');
  });

  it('国旗も 1 文字として保存される', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '🇯🇵' });
    expect(getSticker(db, id).emoji).toBe('🇯🇵');
  });

  it('ラベルは省略できる', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '🎂' });
    expect(getSticker(db, id).label).toBe('');
  });

  it('長すぎるラベルは切られる', () => {
    const { db } = makeDb();
    const id = addSticker(db, { emoji: '🎂', label: 'あ'.repeat(30) });
    expect(graphemeLength(getSticker(db, id).label)).toBe(MAX_LABEL_LEN);
  });

  it('範囲外の色は拒否される', () => {
    const { db } = makeDb();
    expect(addSticker(db, { emoji: '🎂', color: 12 })).toBe(0);
    expect(addSticker(db, { emoji: '🎂', color: -1 })).toBe(0);
    expect(addSticker(db, { emoji: '🎂', color: 1.5 })).toBe(0);
  });

  it('色を省略すると 0', () => {
    const { db } = makeDb();
    expect(getSticker(db, addSticker(db, { emoji: '🎂' })).color).toBe(0);
  });

  it('居ない子を対象にはできない', () => {
    const { db } = makeDb();
    expect(addSticker(db, { emoji: '🎂', kidId: 999 })).toBe(0);
  });

  it('対象を省略すると「みんな」になる', () => {
    const { db } = makeDb();
    expect(getSticker(db, addSticker(db, { emoji: '🎂' })).kidId).toBe(ALL_KIDS);
  });

  it('order は追加順に増える', () => {
    const { db } = makeDb();
    const before = listStickers(db).length;
    const id = addSticker(db, { emoji: '🎂' });
    expect(getSticker(db, id).order).toBe(before);
  });

  it('上限まで作ったらそれ以上作れない', () => {
    const db = createDb();
    for (let i = 0; i < MAX_STICKERS; i++) expect(addSticker(db, { emoji: '⭐' })).toBeGreaterThan(0);
    expect(addSticker(db, { emoji: '⭐' })).toBe(0);
    expect(db.sticker.count).toBe(MAX_STICKERS);
  });
});

describe('soa/sticker: 更新', () => {
  it('絵文字を変えられる', () => {
    const { db, piano } = makeDb();
    expect(updateSticker(db, piano, { emoji: '🎻' })).toBeTruthy();
    expect(getSticker(db, piano).emoji).toBe('🎻');
  });

  it('空の絵文字には変えられない', () => {
    const { db, piano } = makeDb();
    expect(updateSticker(db, piano, { emoji: '  ' })).toBeFalsy();
    expect(getSticker(db, piano).emoji).toBe('🎹');
  });

  it('ラベルを変えられる（空にもできる）', () => {
    const { db, piano } = makeDb();
    updateSticker(db, piano, { label: 'ピアノきょうしつ' });
    expect(getSticker(db, piano).label).toBe('ピアノきょうしつ');
    updateSticker(db, piano, { label: '' });
    expect(getSticker(db, piano).label).toBe('');
  });

  it('色を変えられる', () => {
    const { db, piano } = makeDb();
    expect(updateSticker(db, piano, { color: 3 })).toBeTruthy();
    expect(getSticker(db, piano).color).toBe(3);
  });

  it('範囲外の色では更新が失敗する', () => {
    const { db, piano } = makeDb();
    expect(updateSticker(db, piano, { color: 99 })).toBeFalsy();
    expect(getSticker(db, piano).color).toBe(9);
  });

  it('居ないオブジェクトは更新できない', () => {
    const { db } = makeDb();
    expect(updateSticker(db, 999, { label: 'x' })).toBeFalsy();
  });

  it('対象を「みんな」から特定の子に変えられる', () => {
    const { db, kidA, shared } = makeTwoKidDb();
    expect(updateSticker(db, shared, { kidId: kidA })).toBeTruthy();
    expect(getSticker(db, shared).kidId).toBe(kidA);
  });

  it('対象を絞ると他の子の予定が消える', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared });
    updateSticker(db, shared, { kidId: kidA });
    expect(countPlacements(db, kidA, D.mon)).toBe(1);
    expect(countPlacements(db, kidB, D.mon)).toBe(0);
    assertInvariants(db);
  });

  it('居ない子を対象にはできない', () => {
    const { db, piano } = makeDb();
    expect(updateSticker(db, piano, { kidId: 999 })).toBeFalsy();
  });

  it('複数の項目を一度に更新できる', () => {
    const { db, piano } = makeDb();
    updateSticker(db, piano, { emoji: '🎺', label: 'トランペット', color: 2 });
    const sticker = getSticker(db, piano);
    expect([sticker.emoji, sticker.label, sticker.color]).toEqual(['🎺', 'トランペット', 2]);
  });

  it('並び順を入れ替えられる', () => {
    const { db, school, piano } = makeDb();
    expect(moveOrder(db, 'sticker', piano, -1)).toBeTruthy();
    const ids = listStickers(db).map((sticker) => sticker.id);
    expect(ids[0]).toBe(piano);
    expect(ids[1]).toBe(school);
    assertInvariants(db);
  });
});

describe('soa/sticker: 見える範囲', () => {
  it('「みんな」は全員に見える', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    expect(stickerVisibleTo(db, shared, kidA)).toBeTruthy();
    expect(stickerVisibleTo(db, shared, kidB)).toBeTruthy();
  });

  it('専用は本人だけに見える', () => {
    const { db, kidA, kidB, onlyA } = makeTwoKidDb();
    expect(stickerVisibleTo(db, onlyA, kidA)).toBeTruthy();
    expect(stickerVisibleTo(db, onlyA, kidB)).toBeFalsy();
  });

  it('居ないオブジェクトは誰にも見えない', () => {
    const { db, kidA } = makeTwoKidDb();
    expect(stickerVisibleTo(db, 999, kidA)).toBeFalsy();
  });

  it('listStickers に子どもを渡すと絞られる', () => {
    const { db, kidA, kidB, shared, onlyA, onlyB } = makeTwoKidDb();
    expect(listStickers(db, kidA).map((s) => s.id)).toEqual([shared, onlyA]);
    expect(listStickers(db, kidB).map((s) => s.id)).toEqual([shared, onlyB]);
  });

  it('listStickers を引数なしで呼ぶと全部返る', () => {
    const { db } = makeTwoKidDb();
    expect(listStickers(db)).toHaveLength(3);
  });

  it('listStickers は order 順', () => {
    const { db, kidA } = makeTwoKidDb();
    const orders = listStickers(db, kidA).map((s) => s.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });
});

describe('soa/sticker: 削除', () => {
  it('消せる', () => {
    const { db, piano } = makeDb();
    expect(removeSticker(db, piano)).toBeTruthy();
    expect(exists(db, 'sticker', piano)).toBeFalsy();
    assertInvariants(db);
  });

  it('居ないオブジェクトの削除は失敗する', () => {
    const { db } = makeDb();
    expect(removeSticker(db, 999)).toBeFalsy();
  });

  it('カレンダー上の分も消える', () => {
    const { db, kid, piano } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    placeSticker(db, { kidId: kid, day: D.tue, stickerId: piano });
    removeSticker(db, piano);
    expect(db.place.count).toBe(0);
    assertInvariants(db);
  });

  it('他のオブジェクトの予定は残る', () => {
    const { db, kid, school, piano } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    removeSticker(db, piano);
    const items = listPlacements(db, kid, D.mon);
    expect(items).toHaveLength(1);
    expect(items[0].stickerId).toBe(school);
    expect(items[0].slot).toBe(0);
    assertInvariants(db);
  });

  it('削除後 order が詰まる', () => {
    const { db, school, piano, hospital } = makeDb();
    removeSticker(db, piano);
    expect(listStickers(db).map((s) => s.order)).toEqual([0, 1]);
    expect(listStickers(db).map((s) => s.id)).toEqual([school, hospital]);
    assertInvariants(db);
  });

  it('行が再利用される', () => {
    const { db, piano } = makeDb();
    const row = getSticker(db, piano).row;
    const len = db.sticker.len;
    removeSticker(db, piano);
    const next = addSticker(db, { emoji: '🎻' });
    expect(getSticker(db, next).row).toBe(row);
    expect(db.sticker.len).toBe(len);
  });
});
