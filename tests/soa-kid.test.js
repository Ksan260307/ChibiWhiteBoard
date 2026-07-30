import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeTwoKidDb } from './fixtures.js';
import {
  ALL_KIDS,
  MAX_KIDS,
  activeKidId,
  addKid,
  addSticker,
  compactOrder,
  countPlacements,
  createDb,
  exists,
  getKid,
  listKids,
  listStickers,
  moveOrder,
  placeSticker,
  removeKid,
  renameKid,
  setActiveKid,
  setKidColor,
} from '../src/store/soa.js';

describe('soa/kid: 追加', () => {
  it('追加すると id が返る', () => {
    const db = createDb();
    expect(addKid(db, { name: 'あお' })).toBe(1);
    expect(db.kid.count).toBe(1);
  });

  it('名前を省略すると連番の名前が入る', () => {
    const db = createDb();
    addKid(db, {});
    expect(db.kid.name[0]).toBe('こども1');
  });

  it('最初の子が表示対象になる', () => {
    const db = createDb();
    const id = addKid(db, { name: 'あお' });
    expect(db.settings.activeKidId).toBe(id);
  });

  it('2 人目では表示対象が変わらない', () => {
    const db = createDb();
    const first = addKid(db, { name: 'あお' });
    addKid(db, { name: 'はな' });
    expect(db.settings.activeKidId).toBe(first);
  });

  it('order は 0 から連番になる', () => {
    const db = createDb();
    addKid(db, { name: 'あ' });
    addKid(db, { name: 'い' });
    addKid(db, { name: 'う' });
    expect(listKids(db).map((kid) => kid.order)).toEqual([0, 1, 2]);
  });

  it('上限を超えると追加できない', () => {
    const db = createDb();
    for (let i = 0; i < MAX_KIDS; i++) expect(addKid(db, {})).toBeGreaterThan(0);
    expect(addKid(db, {})).toBe(0);
    expect(db.kid.count).toBe(MAX_KIDS);
  });

  it('色の指定が保存される', () => {
    const db = createDb();
    const id = addKid(db, { name: 'あお', color: 7 });
    expect(getKid(db, id).color).toBe(7);
  });

  it('変な色は丸められる', () => {
    const db = createDb();
    const id = addKid(db, { name: 'あお', color: 99 });
    expect(getKid(db, id).color).toBeLessThan(12);
  });
});

describe('soa/kid: 変更', () => {
  it('改名できる', () => {
    const { db, kid } = makeDb();
    expect(renameKid(db, kid, 'あおくん')).toBeTruthy();
    expect(getKid(db, kid).name).toBe('あおくん');
  });

  it('空の名前は拒否する', () => {
    const { db, kid } = makeDb();
    expect(renameKid(db, kid, '   ')).toBeFalsy();
    expect(getKid(db, kid).name).toBe('あお');
  });

  it('居ない子は改名できない', () => {
    const { db } = makeDb();
    expect(renameKid(db, 999, 'だれ')).toBeFalsy();
  });

  it('色を変えられる', () => {
    const { db, kid } = makeDb();
    expect(setKidColor(db, kid, 5)).toBeTruthy();
    expect(getKid(db, kid).color).toBe(5);
    expect(setKidColor(db, kid, 50)).toBeFalsy();
    expect(getKid(db, kid).color).toBe(5);
  });

  it('並び順を入れ替えられる', () => {
    const { db, kidA, kidB } = makeTwoKidDb();
    expect(moveOrder(db, 'kid', kidB, -1)).toBeTruthy();
    expect(listKids(db).map((kid) => kid.id)).toEqual([kidB, kidA]);
    assertInvariants(db);
  });

  it('端をさらに動かそうとすると失敗する', () => {
    const { db, kidA } = makeTwoKidDb();
    expect(moveOrder(db, 'kid', kidA, -1)).toBeFalsy();
    expect(listKids(db).map((kid) => kid.id)).toEqual([kidA, 2]);
  });

  it('compactOrder は連番に詰め直す', () => {
    const { db, kidA, kidB } = makeTwoKidDb();
    db.kid.order[0] = 50;
    db.kid.order[1] = 90;
    compactOrder(db, 'kid');
    expect(listKids(db).map((kid) => kid.order)).toEqual([0, 1]);
    expect(listKids(db).map((kid) => kid.id)).toEqual([kidA, kidB]);
  });
});

describe('soa/kid: 表示対象', () => {
  it('切り替えられる', () => {
    const { db, kidB } = makeTwoKidDb();
    expect(setActiveKid(db, kidB)).toBeTruthy();
    expect(activeKidId(db)).toBe(kidB);
  });

  it('居ない子には切り替えられない', () => {
    const { db, kidA } = makeTwoKidDb();
    expect(setActiveKid(db, 999)).toBeFalsy();
    expect(activeKidId(db)).toBe(kidA);
  });

  it('設定が壊れていても先頭の子を返す', () => {
    const { db, kidA } = makeTwoKidDb();
    db.settings.activeKidId = 999;
    expect(activeKidId(db)).toBe(kidA);
  });

  it('誰も居なければ 0', () => {
    expect(activeKidId(createDb())).toBe(0);
  });
});

describe('soa/kid: 削除', () => {
  it('2 人以上いれば消せる', () => {
    const { db, kidB } = makeTwoKidDb();
    expect(removeKid(db, kidB)).toBeTruthy();
    expect(exists(db, 'kid', kidB)).toBeFalsy();
    expect(db.kid.count).toBe(1);
    assertInvariants(db);
  });

  it('最後の 1 人は消せない', () => {
    const { db, kid } = makeDb();
    expect(removeKid(db, kid)).toBeFalsy();
    expect(db.kid.count).toBe(1);
  });

  it('居ない子の削除は失敗する', () => {
    const { db } = makeDb();
    expect(removeKid(db, 999)).toBeFalsy();
  });

  it('その子の予定も消える', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    placeSticker(db, { kidId: kidB, day: D.mon, stickerId: shared });
    removeKid(db, kidB);
    expect(countPlacements(db, kidA, D.mon)).toBe(1);
    expect(db.place.count).toBe(1);
    assertInvariants(db);
  });

  it('その子専用のオブジェクトも消える', () => {
    const { db, kidB, onlyB, shared } = makeTwoKidDb();
    removeKid(db, kidB);
    expect(exists(db, 'sticker', onlyB)).toBeFalsy();
    expect(exists(db, 'sticker', shared)).toBeTruthy();
    assertInvariants(db);
  });

  it('「みんな」のオブジェクトは残る', () => {
    const { db, kidB } = makeTwoKidDb();
    removeKid(db, kidB);
    const shared = listStickers(db).filter((sticker) => sticker.kidId === ALL_KIDS);
    expect(shared.length).toBeGreaterThan(0);
  });

  it('表示中の子を消すと別の子に移る', () => {
    const { db, kidA, kidB } = makeTwoKidDb();
    setActiveKid(db, kidA);
    removeKid(db, kidA);
    expect(activeKidId(db)).toBe(kidB);
    assertInvariants(db);
  });

  it('削除後に追加すると order が詰まっている', () => {
    const db = createDb();
    const a = addKid(db, { name: 'あ' });
    const b = addKid(db, { name: 'い' });
    addKid(db, { name: 'う' });
    removeKid(db, b);
    addKid(db, { name: 'え' });
    expect(listKids(db).map((kid) => kid.order)).toEqual([0, 1, 2]);
    expect(listKids(db)[0].id).toBe(a);
    assertInvariants(db);
  });

  it('削除した行が再利用される', () => {
    const db = createDb();
    addKid(db, { name: 'あ' });
    const b = addKid(db, { name: 'い' });
    const rowOfB = 1;
    removeKid(db, b);
    const c = addKid(db, { name: 'う' });
    expect(db.kid.id[rowOfB]).toBe(c);
    expect(db.kid.len).toBe(2);
  });

  it('専用オブジェクトが消えるとその予定も消える', () => {
    const { db, kidB, onlyB } = makeTwoKidDb();
    placeSticker(db, { kidId: kidB, day: D.wed, stickerId: onlyB });
    expect(db.place.count).toBe(1);
    removeKid(db, kidB);
    expect(db.place.count).toBe(0);
    assertInvariants(db);
  });

  it('たくさん追加・削除しても健全なまま', () => {
    const db = createDb();
    const ids = [];
    for (let i = 0; i < MAX_KIDS; i++) ids.push(addKid(db, { name: `こ${i}` }));
    addSticker(db, { emoji: '🏫', kidId: ids[2] });
    for (let i = 0; i < MAX_KIDS - 1; i++) removeKid(db, ids[i]);
    expect(db.kid.count).toBe(1);
    assertInvariants(db);
  });
});
