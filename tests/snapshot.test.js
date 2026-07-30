/**
 * 「置いたマグネットは、置いたときの姿を持ち続ける」ことのテスト。
 *
 * 置き場のマグネットを直しても、すでにカレンダーに置いたものは変わらない
 * （カレンダーは記録なので、あとから勝手に書き換わってはいけない）。
 */

import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeFilledDb, makeTwoKidDb } from './fixtures.js';
import {
  PLACE_SNAPSHOT_COLS,
  SCHEMA_VERSION,
  TABLE_SPECS,
  addSticker,
  checkInvariants,
  countPlacements,
  createDefaultDb,
  getPlacement,
  listPlacements,
  movePlacement,
  placeSticker,
  removePlacement,
  removePlacements,
  removeSticker,
  updateSticker,
} from '../src/store/soa.js';
import { MIGRATION_NOTE, fromJSON, realWarnings, toJSON } from '../src/store/serialize.js';
import { exportText, importBackup, mergeInto } from '../src/store/backup.js';

describe('snapshot: 置いたときの姿を持つ', () => {
  it('place に見た目の列がある', () => {
    for (const col of PLACE_SNAPSHOT_COLS) {
      expect(TABLE_SPECS.place[col]).toBeTruthy();
    }
    expect(TABLE_SPECS.place.emoji).toBe('str');
    expect(TABLE_SPECS.place.label).toBe('str');
    expect(TABLE_SPECS.place.color).toBe('u8');
  });

  it('置くと置き場の見た目が写される', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const place = getPlacement(db, id);
    expect(place.emoji).toBe('🏫');
    expect(place.label).toBe('ようちえん');
    expect(place.color).toBe(4);
    assertInvariants(db);
  });

  it('なまえを変えても、置いた分は変わらない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん' });
    expect(getPlacement(db, id).label).toBe('ようちえん');
    expect(listPlacements(db, kid, D.mon)[0].label).toBe('ようちえん');
    assertInvariants(db);
  });

  it('絵文字を変えても、置いた分は変わらない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { emoji: '🏢' });
    expect(getPlacement(db, id).emoji).toBe('🏫');
    assertInvariants(db);
  });

  it('色を変えても、置いた分は変わらない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { color: 11 });
    expect(getPlacement(db, id).color).toBe(4);
    assertInvariants(db);
  });

  it('直したあとに置いた分は新しい姿になる', () => {
    const { db, kid, school } = makeDb();
    const before = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん', color: 2 });
    const after = placeSticker(db, { kidId: kid, day: D.tue, stickerId: school });
    expect(getPlacement(db, before).label).toBe('ようちえん');
    expect(getPlacement(db, after).label).toBe('ほいくえん');
    expect(getPlacement(db, after).color).toBe(2);
    assertInvariants(db);
  });

  it('同じ日に古い姿と新しい姿が並ぶ', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん' });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(listPlacements(db, kid, D.mon).map((item) => item.label)).toEqual(['ようちえん', 'ほいくえん']);
    assertInvariants(db);
  });

  it('動かしても姿は変わらない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん' });
    movePlacement(db, id, { day: D.fri });
    expect(getPlacement(db, id).label).toBe('ようちえん');
    assertInvariants(db);
  });

  it('別の子へ動かしても姿は変わらない', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    const id = placeSticker(db, { kidId: kidA, day: D.mon, stickerId: shared });
    updateSticker(db, shared, { emoji: '🏢' });
    movePlacement(db, id, { kidId: kidB });
    expect(getPlacement(db, id).emoji).toBe('🏫');
    assertInvariants(db);
  });

  it('見た目を明示して置ける（もどす用）', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, {
      kidId: kid,
      day: D.mon,
      stickerId: school,
      emoji: '🎂',
      label: 'たんじょうび',
      color: 9,
    });
    const place = getPlacement(db, id);
    expect(place.emoji).toBe('🎂');
    expect(place.label).toBe('たんじょうび');
    expect(place.color).toBe(9);
    assertInvariants(db);
  });

  it('明示した見た目も正規化される', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, {
      kidId: kid,
      day: D.mon,
      stickerId: school,
      emoji: '🎂🎁',
      label: '  ながい  なまえ  ',
      color: 99,
    });
    const place = getPlacement(db, id);
    expect(place.emoji).toBe('🎂');
    expect(place.label).toBe('ながい なまえ');
    expect(place.color).toBeLessThan(12);
  });

  it('ラベルが空のマグネットでも置ける', () => {
    const { db, kid } = makeDb();
    const plain = addSticker(db, { emoji: '⭐' });
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: plain });
    expect(getPlacement(db, id).label).toBe('');
    assertInvariants(db);
  });

  it('checkInvariants は姿が欠けた行に気づく', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    db.place.emoji[getPlacement(db, id).row] = '';
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });

  it('置き場のマグネットを消すと、置いた分も消える（これまでどおり）', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    removeSticker(db, school);
    expect(countPlacements(db, kid, D.mon)).toBe(0);
    assertInvariants(db);
  });
});

describe('snapshot: まとめて消す', () => {
  it('複数の id をまとめて消せる', () => {
    const { db, kid, school } = makeDb();
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school }));
    expect(removePlacements(db, [ids[0], ids[2], ids[4]])).toBe(3);
    expect(countPlacements(db, kid, D.mon)).toBe(2);
    assertInvariants(db);
  });

  it('残ったものの slot は詰め直される', () => {
    const { db, kid, school } = makeDb();
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school }));
    removePlacements(db, [ids[1], ids[3]]);
    expect(listPlacements(db, kid, D.mon).map((item) => item.slot)).toEqual([0, 1, 2]);
    assertInvariants(db);
  });

  it('無い id は数えない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(removePlacements(db, [id, 999, id])).toBe(1);
    assertInvariants(db);
  });

  it('空でも安全', () => {
    const { db } = makeFilledDb();
    expect(removePlacements(db, [])).toBe(0);
    assertInvariants(db);
  });

  it('Set を渡せる', () => {
    const { db, kid, school } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(removePlacements(db, new Set([a, b]))).toBe(2);
    assertInvariants(db);
  });

  it('別の日をまたいで消せる', () => {
    const { db, kid, school } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const b = placeSticker(db, { kidId: kid, day: D.fri, stickerId: school });
    expect(removePlacements(db, [a, b])).toBe(2);
    expect(db.place.count).toBe(0);
    assertInvariants(db);
  });
});

describe('snapshot: 保存形式 v2 と v1 からの移行', () => {
  it('スキーマは v3', () => {
    expect(SCHEMA_VERSION).toBe(3);
    expect(toJSON(makeFilledDb().db).v).toBe(3);
  });

  it('書き出しに done 列は無い', () => {
    expect(toJSON(makeFilledDb().db).place.done).toBe(undefined);
  });

  it('書き出しに見た目の列が入る', () => {
    const json = toJSON(makeFilledDb().db);
    for (const col of PLACE_SNAPSHOT_COLS) {
      expect(Array.isArray(json.place[col])).toBeTruthy();
      expect(json.place[col]).toHaveLength(json.place.n);
    }
  });

  it('往復しても姿が保たれる', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん', emoji: '🏢', color: 1 });
    const back = fromJSON(toJSON(db));
    const place = getPlacement(back, id);
    expect(place.label).toBe('ようちえん');
    expect(place.emoji).toBe('🏫');
    expect(place.color).toBe(4);
    assertInvariants(back);
  });

  /** v1 相当（place に見た目の列が無く、done がある）のデータを作る */
  function makeV1Json() {
    const json = toJSON(makeFilledDb().db);
    json.v = 1;
    for (const col of PLACE_SNAPSHOT_COLS) delete json.place[col];
    json.place.done = json.place.id.map(() => 0);
    return json;
  }

  it('v2 のデータ（done 付き）も読める', () => {
    const json = toJSON(makeFilledDb().db);
    json.v = 2;
    json.place.done = json.place.id.map(() => 1);
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(back.place.count).toBe(4);
    expect(realWarnings(warnings)).toHaveLength(0);
    assertInvariants(back);
  });

  it('v1 のデータが読める', () => {
    const warnings = [];
    const back = fromJSON(makeV1Json(), warnings);
    expect(back.place.count).toBe(4);
    expect(warnings.some((text) => text.includes('古い形式'))).toBeTruthy();
    assertInvariants(back);
  });

  it('v1 の見た目は sticker から埋められる', () => {
    const back = fromJSON(makeV1Json());
    const kid = back.kid.id[0];
    const items = listPlacements(back, kid, D.mon);
    expect(items.map((item) => item.emoji)).toEqual(['🏫', '🎹']);
    expect(items.map((item) => item.label)).toEqual(['ようちえん', 'ピアノ']);
    expect(items[0].color).toBe(4);
    assertInvariants(back);
  });

  it('v1 から読んだあとは、直しても置いた分が変わらない', () => {
    const back = fromJSON(makeV1Json());
    const kid = back.kid.id[0];
    const school = listPlacements(back, kid, D.mon)[0].stickerId;
    updateSticker(back, school, { label: 'ほいくえん' });
    expect(listPlacements(back, kid, D.mon)[0].label).toBe('ようちえん');
    assertInvariants(back);
  });

  it('v1 で色が範囲外でも丸められる', () => {
    const json = makeV1Json();
    json.sticker.color = json.sticker.color.map(() => 99);
    const back = fromJSON(json);
    for (const row of [0, 1]) expect(back.place.color[row]).toBeLessThan(12);
    assertInvariants(back);
  });

  it('v1 で絵文字が空の sticker を指す配置は捨てる', () => {
    const json = makeV1Json();
    json.sticker.emoji[0] = '';
    const warnings = [];
    const back = fromJSON(json, warnings);
    // ようちえんの sticker が落ちるので、その配置も落ちる
    expect(back.place.count).toBeLessThan(4);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('v2 のデータで見た目が欠けていても sticker から補う', () => {
    const json = toJSON(makeFilledDb().db);
    json.place.emoji = json.place.emoji.map(() => '');
    const back = fromJSON(json);
    expect(back.place.count).toBe(4);
    expect(listPlacements(back, back.kid.id[0], D.mon)[0].emoji).toBe('🏫');
    assertInvariants(back);
  });

  it('移行の覚え書きは「読み飛ばし」と混ざらない', () => {
    const warnings = [];
    fromJSON(makeV1Json(), warnings);
    expect(warnings.length).toBeGreaterThan(0);
    expect(realWarnings(warnings)).toHaveLength(0);
    expect(warnings[0].startsWith(MIGRATION_NOTE)).toBeTruthy();
  });

  it('本当に捨てた行は「読み飛ばし」に数える', () => {
    const json = makeV1Json();
    json.place.kidId = json.place.kidId.map(() => 999);
    const warnings = [];
    fromJSON(json, warnings);
    expect(realWarnings(warnings).length).toBeGreaterThan(0);
  });

  it('v1 から読んでも「読み飛ばしました」とは言わない', async () => {
    const { createMemoryStorage, createPersistence } = await import('../src/store/persist.js');
    const { createFakeCipher } = await import('./fixtures.js');
    const storage = createMemoryStorage();
    const cipher = createFakeCipher();
    storage.setItem('chibi-board/state', `fake.${JSON.stringify(makeV1Json())}`);
    const result = await createPersistence({ storage, cipher }).load();
    expect(result.status).toBe('loaded');
    expect(result.message).toBeNull();
    expect(result.db.place.count).toBe(4);
    assertInvariants(result.db);
  });

  it('未来のバージョンはやはり読めない', () => {
    const json = toJSON(makeFilledDb().db);
    json.v = SCHEMA_VERSION + 1;
    expect(() => fromJSON(json)).toThrow(/新しいバージョン/);
  });

  it('バックアップも姿ごと往復する', () => {
    const { db, kid, school } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    updateSticker(db, school, { label: 'ほいくえん' });
    const { db: restored } = importBackup(exportText(db), { mode: 'replace' });
    expect(listPlacements(restored, kid, D.mon)[0].label).toBe('ようちえん');
    assertInvariants(restored);
  });

  it('バックアップを「たす」で取り込んでも姿が保たれる', () => {
    const source = makeDb();
    placeSticker(source.db, { kidId: source.kid, day: D.mon, stickerId: source.school });
    updateSticker(source.db, source.school, { label: 'ほいくえん', color: 1 });
    // 取り込み先には同じ絵文字・別のなまえのマグネットがある
    const target = makeDb();
    updateSticker(target.db, target.school, { label: 'がっこう' });
    mergeInto(target.db, source.db, []);
    const newKid = target.db.kid.id[1];
    const item = listPlacements(target.db, newKid, D.mon)[0];
    expect(item.label).toBe('ようちえん');
    expect(item.color).toBe(4);
    assertInvariants(target.db);
  });

  it('初期データも姿を持っている', () => {
    const db = createDefaultDb();
    const kid = db.kid.id[0];
    const sticker = db.sticker.id[0];
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: sticker });
    expect(getPlacement(db, id).emoji).toBe(db.sticker.emoji[0]);
    assertInvariants(db);
  });

  it('消して入れ直しても列が汚れない', () => {
    const { db, kid, school } = makeDb();
    const id = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school, label: 'ながいなまえ' });
    const row = getPlacement(db, id).row;
    removePlacement(db, id);
    expect(db.place.label[row]).toBe('');
    const next = placeSticker(db, { kidId: kid, day: D.tue, stickerId: school });
    expect(getPlacement(db, next).row).toBe(row);
    expect(getPlacement(db, next).label).toBe('ようちえん');
    assertInvariants(db);
  });
});
