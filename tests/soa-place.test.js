import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeTwoKidDb } from './fixtures.js';
import {
  MAX_PER_DAY,
  clearDay,
  countPlacements,
  countsByDay,
  dayKey,
  exists,
  getPlacement,
  isDayFull,
  listPlacements,
  movePlacement,
  placeSticker,
  reflowSlots,
  removePlacement,
  reorderPlacement,
  setPlaceDone,
  togglePlaceDone,
} from '../src/store/soa.js';

describe('soa/place: 置く', () => {
  it('置くと id が返る', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(id).toBeGreaterThan(0);
    expect(countPlacements(db, kid, D.mon)).toBe(1);
    assertInvariants(db);
  });

  it('中身が読み出せる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const place = getPlacement(db, id);
    expect(place.kidId).toBe(kid);
    expect(place.day).toBe(D.mon);
    expect(place.stickerId).toBe(school);
    expect(place.slot).toBe(0);
    expect(place.done).toBeFalsy();
  });

  it('居ない子には置けない', () => {
    const { db, school } = makeDb();
    expect(placeSticker(db, { kidId: 999, day: D.mon, stickerId: school })).toBe(0);
  });

  it('無いオブジェクトは置けない', () => {
    const { db, kid } = makeDb();
    expect(placeSticker(db, { kidId: kid, day: D.mon, stickerId: 999 })).toBe(0);
  });

  it('見えないオブジェクトは置けない', () => {
    const { db, kidB, onlyA } = makeTwoKidDb();
    expect(placeSticker(db, { kidId: kidB, day: D.mon, stickerId: onlyA })).toBe(0);
  });

  it('日付が整数でないと置けない', () => {
    const { db, kid, school } = makeDb();
    expect(placeSticker(db, { kidId: kid, day: 1.5, stickerId: school })).toBe(0);
    expect(placeSticker(db, { kidId: kid, day: NaN, stickerId: school })).toBe(0);
    expect(placeSticker(db, { kidId: kid, day: '20619', stickerId: school })).toBe(0);
  });

  it('引数なしでも落ちない', () => {
    const { db } = makeDb();
    expect(placeSticker(db, {})).toBe(0);
    expect(placeSticker(db)).toBe(0);
  });

  it('負の日（1970年より前）にも置ける', () => {
    const { db, kid, school } = makeDb();
    expect(placeSticker(db, { kidId: kid, day: -100, stickerId: school })).toBeGreaterThan(0);
    assertInvariants(db);
  });

  it('同じ日に同じオブジェクトを 2 つ置ける', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(countPlacements(db, kid, D.mon)).toBe(2);
    assertInvariants(db);
  });

  it('slot は 0 から順に振られる', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    expect(listPlacements(db, kid, D.mon).map((item) => item.slot)).toEqual([0, 1, 2]);
  });

  it('slot を指定すると割り込める', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital, slot: 0 });
    expect(listPlacements(db, kid, D.mon).map((item) => item.stickerId)).toEqual([hospital, school, piano]);
    assertInvariants(db);
  });

  it('範囲外の slot は末尾扱いになる', () => {
    const { db, kid, school, piano } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano, slot: 99 });
    expect(listPlacements(db, kid, D.mon).map((item) => item.stickerId)).toEqual([school, piano]);
  });

  it('done を指定して置ける', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school, done: true });
    expect(getPlacement(db, id).done).toBeTruthy();
  });

  it('1 日の上限まで置ける', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) {
      expect(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school })).toBeGreaterThan(0);
    }
    expect(countPlacements(db, kid, D.mon)).toBe(MAX_PER_DAY);
    assertInvariants(db);
  });

  it('上限を超えると置けない', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school })).toBe(0);
    expect(countPlacements(db, kid, D.mon)).toBe(MAX_PER_DAY);
  });

  it('isDayFull が上限を教える', () => {
    const { db, kid, school } = makeDb();
    expect(isDayFull(db, kid, D.mon)).toBeFalsy();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(isDayFull(db, kid, D.mon)).toBeTruthy();
  });

  it('別の日は別に数える', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(placeSticker(db, { kidId: kid, day: D.tue, stickerId: school })).toBeGreaterThan(0);
  });

  it('別の子は別に数える', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    expect(placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared })).toBeGreaterThan(0);
    assertInvariants(db);
  });
});

describe('soa/place: 読み出し', () => {
  it('listPlacements は slot 順', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    reorderPlacement(db, b, 0);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([b, a]);
  });

  it('オブジェクトの絵文字とラベルが混ざって返る', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const item = listPlacements(db, kid, D.mon)[0];
    expect(item.emoji).toBe('🏫');
    expect(item.label).toBe('ようちえん');
    expect(item.color).toBe(4);
  });

  it('何も無い日は空配列', () => {
    const { db, kid } = makeDb();
    expect(listPlacements(db, kid, D.sun)).toEqual([]);
    expect(countPlacements(db, kid, D.sun)).toBe(0);
  });

  it('居ない子で引いても空', () => {
    const { db } = makeDb();
    expect(listPlacements(db, 999, D.mon)).toEqual([]);
  });

  it('居ない配置は null', () => {
    const { db } = makeDb();
    expect(getPlacement(db, 999)).toBeNull();
  });

  it('子どもをまたいで混ざらない', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared });
    placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared });
    expect(countPlacements(db, kidA, D.mon)).toBe(1);
    expect(countPlacements(db, kidB, D.mon)).toBe(2);
  });

  it('countsByDay は期間内の個数を返す', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.wed, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.jul1, stickerId: school });
    const counts = countsByDay(db, kid, D.mon, D.sun);
    expect(counts.get(D.mon)).toBe(2);
    expect(counts.get(D.wed)).toBe(1);
    expect(counts.has(D.jul1)).toBeFalsy();
  });

  it('countsByDay は境界を含む', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.sun, stickerId: school });
    const counts = countsByDay(db, kid, D.mon, D.sun);
    expect(counts.size).toBe(2);
  });

  it('dayKey は子どもと日で決まる', () => {
    expect(dayKey(1, 20619)).toBe('1:20619');
    expect(dayKey(2, 20619)).toBe('2:20619');
  });
});

describe('soa/place: 完了フラグ', () => {
  it('トグルできる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(togglePlaceDone(db, id)).toBeTruthy();
    expect(getPlacement(db, id).done).toBeTruthy();
    togglePlaceDone(db, id);
    expect(getPlacement(db, id).done).toBeFalsy();
  });

  it('明示的に設定できる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    setPlaceDone(db, id, true);
    expect(getPlacement(db, id).done).toBeTruthy();
    setPlaceDone(db, id, true);
    expect(getPlacement(db, id).done).toBeTruthy();
    setPlaceDone(db, id, false);
    expect(getPlacement(db, id).done).toBeFalsy();
  });

  it('居ない配置には効かない', () => {
    const { db } = makeDb();
    expect(togglePlaceDone(db, 999)).toBeFalsy();
  });

  it('完了フラグは listPlacements に出る', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    togglePlaceDone(db, id);
    expect(listPlacements(db, kid, D.mon)[0].done).toBeTruthy();
  });

  it('完了は他の配置に影響しない', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    togglePlaceDone(db, a);
    const items = listPlacements(db, kid, D.mon);
    expect(items[0].done).toBeTruthy();
    expect(items[1].done).toBeFalsy();
  });
});

describe('soa/place: 消す', () => {
  it('消せる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(removePlacement(db, id)).toBeTruthy();
    expect(exists(db, 'place', id)).toBeFalsy();
    expect(countPlacements(db, kid, D.mon)).toBe(0);
    assertInvariants(db);
  });

  it('居ない配置は消せない', () => {
    const { db } = makeDb();
    expect(removePlacement(db, 999)).toBeFalsy();
  });

  it('真ん中を消すと slot が詰まる', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    const c = placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    removePlacement(db, b);
    const items = listPlacements(db, kid, D.mon);
    expect(items.map((item) => item.id)).toEqual([a, c]);
    expect(items.map((item) => item.slot)).toEqual([0, 1]);
    assertInvariants(db);
  });

  it('全部消すと索引からも消える', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    removePlacement(db, id);
    expect(db.index.byKidDay.has(dayKey(kid, D.mon))).toBeFalsy();
    assertInvariants(db);
  });

  it('消したあと同じ日にまた置ける', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    removePlacement(db, id);
    const next = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(next).toBeGreaterThan(id);
    expect(getPlacement(db, next).slot).toBe(0);
    assertInvariants(db);
  });

  it('行が再利用される', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const row = getPlacement(db, id).row;
    removePlacement(db, id);
    const next = placeSticker(db, { kidId: kid, day: D.tue, stickerId: school });
    expect(getPlacement(db, next).row).toBe(row);
    expect(db.place.len).toBe(1);
    assertInvariants(db);
  });

  it('clearDay はその日だけ空にする', () => {
    const { db, kid, school, piano } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    placeSticker(db, { kidId: kid, day: D.tue, stickerId: school });
    expect(clearDay(db, kid, D.mon)).toBe(2);
    expect(countPlacements(db, kid, D.mon)).toBe(0);
    expect(countPlacements(db, kid, D.tue)).toBe(1);
    assertInvariants(db);
  });

  it('空の日の clearDay は 0 を返す', () => {
    const { db, kid } = makeDb();
    expect(clearDay(db, kid, D.mon)).toBe(0);
  });

  it('clearDay は他の子に影響しない', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared });
    clearDay(db, kidA, D.mon);
    expect(countPlacements(db, kidB, D.mon)).toBe(1);
    assertInvariants(db);
  });
});

describe('soa/place: 動かす', () => {
  it('別の日へ動かせる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(movePlacement(db, id, { day: D.wed })).toBeTruthy();
    expect(countPlacements(db, kid, D.mon)).toBe(0);
    expect(countPlacements(db, kid, D.wed)).toBe(1);
    assertInvariants(db);
  });

  it('移動先の slot は末尾になる', () => {
    const { db, kid, school, piano } = makeDb();
    const sitting = placeSticker(db, { kidId: kid, day: D.wed, stickerId: school });
    const moving = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    movePlacement(db, moving, { day: D.wed });
    expect(listPlacements(db, kid, D.wed).map((item) => item.id)).toEqual([sitting, moving]);
    expect(getPlacement(db, moving).slot).toBe(1);
    assertInvariants(db);
  });

  it('移動元の slot が詰まる', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    const c = placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    movePlacement(db, b, { day: D.tue });
    expect(listPlacements(db, kid, D.mon).map((item) => [item.id, item.slot])).toEqual([
      [a, 0],
      [c, 1],
    ]);
    assertInvariants(db);
  });

  it('別の子へ動かせる（共有オブジェクト）', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    const id = placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    expect(movePlacement(db, id, { kidId: kidB })).toBeTruthy();
    expect(countPlacements(db, kidA, D.mon)).toBe(0);
    expect(countPlacements(db, kidB, D.mon)).toBe(1);
    assertInvariants(db);
  });

  it('専用オブジェクトは他の子へ動かせない', () => {
    const { db, kidA, kidB, onlyA } = makeTwoKidDb();
    const id = placeSticker(db, { kidId: kidA, day: D.mon, stickerId: onlyA });
    expect(movePlacement(db, id, { kidId: kidB })).toBeFalsy();
    expect(countPlacements(db, kidA, D.mon)).toBe(1);
    assertInvariants(db);
  });

  it('いっぱいの日へは動かせない', () => {
    const { db, kid, school, piano } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.wed, stickerId: school });
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    expect(movePlacement(db, id, { day: D.wed })).toBeFalsy();
    expect(countPlacements(db, kid, D.mon)).toBe(1);
    assertInvariants(db);
  });

  it('自分の日がいっぱいでも同じ日の並べ替えはできる', () => {
    const { db, kid, school } = makeDb();
    const ids = [];
    for (let i = 0; i < MAX_PER_DAY; i++) ids.push(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school }));
    expect(movePlacement(db, ids[MAX_PER_DAY - 1], { slot: 0 })).toBeTruthy();
    expect(listPlacements(db, kid, D.mon)[0].id).toBe(ids[MAX_PER_DAY - 1]);
    assertInvariants(db);
  });

  it('居ない配置は動かせない', () => {
    const { db } = makeDb();
    expect(movePlacement(db, 999, { day: D.mon })).toBeFalsy();
  });

  it('居ない子へは動かせない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(movePlacement(db, id, { kidId: 999 })).toBeFalsy();
  });

  it('変な日付へは動かせない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(movePlacement(db, id, { day: 1.5 })).toBeFalsy();
    expect(getPlacement(db, id).day).toBe(D.mon);
  });

  it('同じ日への移動は何も変えない', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    expect(movePlacement(db, a, { day: D.mon })).toBeTruthy();
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([a, b]);
    assertInvariants(db);
  });

  it('reorderPlacement で上へ動かせる', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    const c = placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    reorderPlacement(db, c, 0);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([c, a, b]);
    assertInvariants(db);
  });

  it('reorderPlacement で下へ動かせる', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    const c = placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    reorderPlacement(db, a, 2);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([b, c, a]);
    assertInvariants(db);
  });

  it('範囲外の slot は端に丸められる', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    reorderPlacement(db, a, 99);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([b, a]);
    reorderPlacement(db, a, -5);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([a, b]);
    assertInvariants(db);
  });

  it('居ない配置の並べ替えは失敗する', () => {
    const { db } = makeDb();
    expect(reorderPlacement(db, 999, 0)).toBeFalsy();
  });

  it('移動先を指定した slot に割り込める', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.wed, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.wed, stickerId: piano });
    const moving = placeSticker(db, { kidId: kid, day: D.mon, stickerId: hospital });
    movePlacement(db, moving, { day: D.wed, slot: 0 });
    expect(listPlacements(db, kid, D.wed).map((item) => item.id)).toEqual([moving, a, b]);
    assertInvariants(db);
  });
});

describe('soa/place: slot の詰め直し', () => {
  it('reflowSlots は 0..n-1 にする', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    db.place.slot[getPlacement(db, a).row] = 40;
    db.place.slot[getPlacement(db, b).row] = 90;
    expect(reflowSlots(db, kid, D.mon)).toBe(2);
    expect(listPlacements(db, kid, D.mon).map((item) => item.slot)).toEqual([0, 1]);
    assertInvariants(db);
  });

  it('reflowSlots は順序を保つ', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    db.place.slot[getPlacement(db, a).row] = 5;
    db.place.slot[getPlacement(db, b).row] = 1;
    reflowSlots(db, kid, D.mon);
    expect(listPlacements(db, kid, D.mon).map((item) => item.id)).toEqual([b, a]);
  });

  it('空の日でも落ちない', () => {
    const { db, kid } = makeDb();
    expect(reflowSlots(db, kid, D.mon)).toBe(0);
  });

  it('たくさん置いて消しても slot は連番のまま', () => {
    const { db, kid, school } = makeDb();
    const ids = [];
    for (let i = 0; i < MAX_PER_DAY; i++) ids.push(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school }));
    removePlacement(db, ids[0]);
    removePlacement(db, ids[3]);
    removePlacement(db, ids[MAX_PER_DAY - 1]);
    const slots = listPlacements(db, kid, D.mon).map((item) => item.slot);
    const remaining = MAX_PER_DAY - 3;
    expect(slots).toEqual(Array.from({ length: remaining }, (_, i) => i));
    assertInvariants(db);
  });
});

describe('soa/place: 索引の整合（連続操作）', () => {
  it('置く・動かす・消すを繰り返しても崩れない', () => {
    const { db, kid, school, piano, hospital } = makeDb();
    const days = [D.mon, D.tue, D.wed, D.thu, D.fri];
    const stickers = [school, piano, hospital];
    const ids = [];
    for (let round = 0; round < 12; round++) {
      const id = placeSticker(db, {
        kidId: kid,
        day: days[round % days.length],
        stickerId: stickers[round % stickers.length],
      });
      if (id) ids.push(id);
      assertInvariants(db, `置く ${round}`);
    }
    for (let i = 0; i < ids.length; i += 2) {
      movePlacement(db, ids[i], { day: days[(i + 2) % days.length] });
      assertInvariants(db, `動かす ${i}`);
    }
    for (let i = 0; i < ids.length; i += 3) {
      removePlacement(db, ids[i]);
      assertInvariants(db, `消す ${i}`);
    }
    for (const day of days) reflowSlots(db, kid, day);
    assertInvariants(db, '最後');
  });

  it('2 人の子で交互に操作しても混ざらない', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    const a = [];
    const b = [];
    for (let i = 0; i < 5; i++) {
      a.push(placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared }));
      b.push(placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared }));
      assertInvariants(db, `交互 ${i}`);
    }
    expect(countPlacements(db, kidA, D.mon)).toBe(5);
    expect(countPlacements(db, kidB, D.mon)).toBe(5);
    removePlacement(db, a[2]);
    expect(countPlacements(db, kidA, D.mon)).toBe(4);
    expect(countPlacements(db, kidB, D.mon)).toBe(5);
    assertInvariants(db);
  });

  it('同じ日を空にしてまた埋めても索引が残らない', () => {
    const { db, kid, school } = makeDb();
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
      expect(clearDay(db, kid, D.mon)).toBe(4);
      expect(db.index.byKidDay.has(dayKey(kid, D.mon))).toBeFalsy();
      assertInvariants(db, `周回 ${round}`);
    }
  });
});
