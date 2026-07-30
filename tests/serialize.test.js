import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeFilledDb, makeTwoKidDb } from './fixtures.js';
import {
  SerializeError,
  cloneDb,
  fromJSON,
  stringify,
  toJSON,
} from '../src/store/serialize.js';
import {
  ALL_KIDS,
  MAX_PER_DAY,
  SCHEMA_VERSION,
  TABLE_NAMES,
  addSticker,
  countPlacements,
  createDb,
  createDefaultDb,
  exists,
  getSticker,
  listKids,
  listPlacements,
  listStickers,
  placeSticker,
  removePlacement,
  removeSticker,
  setWeekStart,
} from '../src/store/soa.js';

describe('serialize: 書き出し', () => {
  it('列指向の形になる', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    expect(json.v).toBe(SCHEMA_VERSION);
    for (const name of TABLE_NAMES) {
      expect(typeof json[name].n).toBe('number');
      expect(Array.isArray(json[name].id)).toBeTruthy();
      expect(json[name].id).toHaveLength(json[name].n);
    }
  });

  it('alive 列は書き出さない', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    for (const name of TABLE_NAMES) expect(json[name].alive).toBe(undefined);
  });

  it('生存行の数と n が一致する', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    expect(json.kid.n).toBe(db.kid.count);
    expect(json.sticker.n).toBe(db.sticker.count);
    expect(json.place.n).toBe(db.place.count);
  });

  it('削除済みの行は書き出されない', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    removePlacement(db, a);
    const json = toJSON(db);
    expect(json.place.n).toBe(1);
    expect(json.place.id).toHaveLength(1);
  });

  it('設定と採番も書き出す', () => {
    const { db } = makeFilledDb();
    setWeekStart(db, 0);
    const json = toJSON(db);
    expect(json.settings.weekStart).toBe(0);
    expect(json.nextId.place).toBe(db.nextId.place);
  });

  it('フリーリストと索引は書き出さない', () => {
    const { db, piano } = makeDb();
    removeSticker(db, piano);
    const json = toJSON(db);
    expect(json.free).toBe(undefined);
    expect(json.index).toBe(undefined);
  });

  it('JSON.stringify できる', () => {
    const { db } = makeFilledDb();
    const text = stringify(db);
    expect(typeof text).toBe('string');
    expect(JSON.parse(text).v).toBe(SCHEMA_VERSION);
  });

  it('文字列の列は文字列として出る', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    for (const value of json.sticker.emoji) expect(typeof value).toBe('string');
  });
});

describe('serialize: 読み込み', () => {
  it('往復で全部戻る', () => {
    const { db } = makeFilledDb();
    const back = fromJSON(toJSON(db));
    expect(listKids(back).map((kid) => kid.name)).toEqual(listKids(db).map((kid) => kid.name));
    expect(listStickers(back).map((s) => s.emoji)).toEqual(listStickers(db).map((s) => s.emoji));
    expect(back.place.count).toBe(db.place.count);
    assertInvariants(back);
  });

  it('配置の内容が保たれる', () => {
    const { db, kid, school } = makeFilledDb();
    const back = fromJSON(toJSON(db));
    const before = listPlacements(db, kid, D.mon);
    const after = listPlacements(back, kid, D.mon);
    expect(after.map((item) => [item.stickerId, item.slot, item.label])).toEqual(
      before.map((item) => [item.stickerId, item.slot, item.label])
    );
    expect(school).toBeGreaterThan(0);
  });

  it('古い done 列が入っていても無視して読める', () => {
    const { db, kid } = makeFilledDb();
    const json = toJSON(db);
    json.place.done = json.place.id.map(() => 1);
    const back = fromJSON(json);
    expect(back.place.count).toBe(db.place.count);
    expect('done' in listPlacements(back, kid, D.mon)[0]).toBeFalsy();
    assertInvariants(back);
  });

  it('JSON 文字列も直接読める', () => {
    const { db } = makeFilledDb();
    const back = fromJSON(stringify(db));
    expect(back.place.count).toBe(db.place.count);
  });

  it('読み込んだ DB は行が連続している', () => {
    const { db, kid, school, piano } = makeDb();
    const a = placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.tue, stickerId: piano });
    removePlacement(db, a);
    const back = fromJSON(toJSON(db));
    expect(back.place.len).toBe(back.place.count);
    expect(back.free.place).toHaveLength(0);
    assertInvariants(back);
  });

  it('索引が作り直される', () => {
    const { db, kid } = makeFilledDb();
    const back = fromJSON(toJSON(db));
    expect(countPlacements(back, kid, D.mon)).toBe(2);
    assertInvariants(back);
  });

  it('rev は 0 に戻る', () => {
    const { db } = makeFilledDb();
    expect(fromJSON(toJSON(db)).rev).toBe(0);
  });

  it('空の DB も往復する', () => {
    const back = fromJSON(toJSON(createDb()));
    expect(back.kid.count).toBe(0);
    expect(back.sticker.count).toBe(0);
    expect(back.place.count).toBe(0);
    assertInvariants(back);
  });

  it('初期データも往復する', () => {
    const db = createDefaultDb();
    const back = fromJSON(toJSON(db));
    expect(back.sticker.count).toBe(db.sticker.count);
    expect(back.settings.activeKidId).toBe(db.settings.activeKidId);
    assertInvariants(back);
  });

  it('cloneDb は独立した複製を作る', () => {
    const { db, kid, school } = makeFilledDb();
    const copy = cloneDb(db);
    placeSticker(copy, { kidId: kid, day: D.fri, stickerId: school });
    expect(countPlacements(copy, kid, D.fri)).toBe(1);
    expect(countPlacements(db, kid, D.fri)).toBe(0);
  });

  it('大量データでも往復する', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < 400; i++) {
      placeSticker(db, { kidId: kid, day: D.mon + Math.floor(i / MAX_PER_DAY), stickerId: school });
    }
    const back = fromJSON(toJSON(db));
    expect(back.place.count).toBe(db.place.count);
    expect(back.place.count).toBe(400);
    assertInvariants(back);
  });
});

describe('serialize: 採番の引き継ぎ', () => {
  it('nextId が引き継がれる', () => {
    const { db } = makeFilledDb();
    const back = fromJSON(toJSON(db));
    expect(back.nextId.place).toBe(db.nextId.place);
  });

  it('nextId が小さすぎても id が衝突しない', () => {
    const { db, kid, school } = makeFilledDb();
    const json = toJSON(db);
    json.nextId = { kid: 1, sticker: 1, place: 1 };
    const back = fromJSON(json);
    const id = placeSticker(back, { kidId: kid, day: D.fri, stickerId: school });
    expect(exists(back, 'place', id)).toBeTruthy();
    assertInvariants(back);
  });

  it('nextId が無くても補われる', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    delete json.nextId;
    const back = fromJSON(json);
    expect(back.nextId.sticker).toBeGreaterThan(db.sticker.count);
    assertInvariants(back);
  });
});

describe('serialize: 壊れた入力', () => {
  it('オブジェクトでなければ投げる', () => {
    expect(() => fromJSON(42)).toThrow();
    expect(() => fromJSON(null)).toThrow();
    expect(() => fromJSON([])).toThrow();
  });

  it('JSON として壊れていれば投げる', () => {
    expect(() => fromJSON('{ぐちゃぐちゃ')).toThrow(SerializeError);
  });

  it('列の長さが n と違えば投げる', () => {
    const json = toJSON(makeFilledDb().db);
    json.place.day.pop();
    expect(() => fromJSON(json)).toThrow(/長さ/);
  });

  it('列が配列でなければ投げる', () => {
    const json = toJSON(makeFilledDb().db);
    json.sticker.emoji = 'not-an-array';
    expect(() => fromJSON(json)).toThrow(/配列/);
  });

  it('n が負なら投げる', () => {
    const json = toJSON(makeFilledDb().db);
    json.kid.n = -1;
    expect(() => fromJSON(json)).toThrow();
  });

  it('未来のバージョンは投げる', () => {
    const json = toJSON(makeFilledDb().db);
    json.v = SCHEMA_VERSION + 1;
    expect(() => fromJSON(json)).toThrow(/新しいバージョン/);
  });

  it('古いバージョンは警告付きで読める', () => {
    const json = toJSON(makeFilledDb().db);
    json.v = 0;
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('テーブルが無くても空として読める', () => {
    const back = fromJSON({ v: SCHEMA_VERSION });
    expect(back.kid.count).toBe(0);
    assertInvariants(back);
  });

  it('余分なキーは無視される', () => {
    const json = toJSON(makeFilledDb().db);
    json.somethingElse = { weird: true };
    json.kid.unknownColumn = [1, 2, 3];
    const back = fromJSON(json);
    expect(back.kid.count).toBe(1);
    assertInvariants(back);
  });
});

describe('serialize: 参照の修復', () => {
  it('居ない子どもの予定は捨てる', () => {
    const { db, kid, school } = makeFilledDb();
    const json = toJSON(db);
    json.place.kidId = json.place.kidId.map(() => 999);
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(back.place.count).toBe(0);
    expect(warnings.length).toBeGreaterThan(0);
    expect(kid + school).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('無いオブジェクトの予定は捨てる', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    json.place.stickerId = json.place.stickerId.map(() => 777);
    const back = fromJSON(json, []);
    expect(back.place.count).toBe(0);
    assertInvariants(back);
  });

  it('その子に見えないオブジェクトの予定は捨てる', () => {
    const { db, kidA, kidB, onlyA } = makeTwoKidDb();
    placeSticker(db, { kidId: kidA, day: D.mon, stickerId: onlyA });
    const json = toJSON(db);
    const at = json.place.stickerId.indexOf(onlyA);
    json.place.kidId[at] = kidB;
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(back.place.count).toBe(0);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('居ない子を指すオブジェクトは「みんな」になる', () => {
    const { db, hospital } = makeDb();
    const json = toJSON(db);
    const at = json.sticker.id.indexOf(hospital);
    json.sticker.kidId[at] = 999;
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(getSticker(back, hospital).kidId).toBe(ALL_KIDS);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('絵文字が空のオブジェクトは捨てる', () => {
    const { db } = makeDb();
    const json = toJSON(db);
    json.sticker.emoji[0] = '';
    const back = fromJSON(json, []);
    expect(back.sticker.count).toBe(2);
    assertInvariants(back);
  });

  it('id が重複していたら後を捨てる', () => {
    const { db } = makeDb();
    const json = toJSON(db);
    json.sticker.id[1] = json.sticker.id[0];
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(back.sticker.count).toBe(2);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('id が 0 以下なら捨てる', () => {
    const { db } = makeDb();
    const json = toJSON(db);
    json.sticker.id[0] = 0;
    const back = fromJSON(json, []);
    expect(back.sticker.count).toBe(2);
    assertInvariants(back);
  });

  it('1 日の上限を超えた分は捨てる', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    const json = toJSON(db);
    // 手で 2 件足して上限を超えさせる
    const extra = 2;
    for (let i = 0; i < extra; i++) {
      json.place.n += 1;
      json.place.id.push(500 + i);
      json.place.kidId.push(kid);
      json.place.day.push(D.mon);
      json.place.stickerId.push(school);
      json.place.slot.push(MAX_PER_DAY + i);
      json.place.emoji.push('🏫');
      json.place.label.push('ようちえん');
      json.place.color.push(4);
    }
    const warnings = [];
    const back = fromJSON(json, warnings);
    expect(countPlacements(back, kid, D.mon)).toBe(MAX_PER_DAY);
    expect(warnings.length).toBeGreaterThan(0);
    assertInvariants(back);
  });

  it('slot がばらばらでも 0..n-1 に詰め直される', () => {
    const { db, kid, school, piano } = makeDb();
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    placeSticker(db, { kidId: kid, day: D.mon, stickerId: piano });
    const json = toJSON(db);
    json.place.slot = [70, 30];
    const back = fromJSON(json);
    expect(listPlacements(back, kid, D.mon).map((item) => item.slot)).toEqual([0, 1]);
    assertInvariants(back);
  });

  it('order がばらばらでも詰め直される', () => {
    const { db } = makeDb();
    const json = toJSON(db);
    json.sticker.order = [90, 10, 50];
    const back = fromJSON(json);
    expect(listStickers(back).map((s) => s.order)).toEqual([0, 1, 2]);
    assertInvariants(back);
  });

  it('設定が壊れていても既定値で読める', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    json.settings = { weekStart: 9, activeKidId: 999, boardTitle: '   ', showLabels: undefined };
    const back = fromJSON(json);
    expect(back.settings.weekStart).toBe(1);
    expect(exists(back, 'kid', back.settings.activeKidId)).toBeTruthy();
    expect(back.settings.boardTitle).toBe('こんしゅうのよてい');
    expect(back.settings.showLabels).toBeTruthy();
    assertInvariants(back);
  });

  it('設定そのものが無くても読める', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    delete json.settings;
    const back = fromJSON(json);
    expect(back.settings.weekStart).toBe(1);
    assertInvariants(back);
  });

  it('修復のあとも新しいオブジェクトを追加できる', () => {
    const { db } = makeFilledDb();
    const json = toJSON(db);
    json.sticker.emoji[0] = '';
    const back = fromJSON(json, []);
    const id = addSticker(back, { emoji: '🎂', label: 'たんじょうび' });
    expect(exists(back, 'sticker', id)).toBeTruthy();
    assertInvariants(back);
  });
});
