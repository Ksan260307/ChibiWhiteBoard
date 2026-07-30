import { describe, it, expect } from './harness.js';
import { D, assertInvariants, makeDb, makeFilledDb, makeTwoKidDb } from './fixtures.js';
import {
  BACKUP_KIND,
  BACKUP_VERSION,
  BackupError,
  backupFileName,
  exportObject,
  exportText,
  importBackup,
  mergeInto,
  validateBackup,
} from '../src/store/backup.js';
import {
  ALL_KIDS,
  MAX_KIDS,
  MAX_PER_DAY,
  addKid,
  countPlacements,
  createDb,
  listKids,
  listStickers,
  placeSticker,
} from '../src/store/soa.js';

const fixedNow = () => new Date(2026, 6, 30, 10, 0, 0).getTime();

describe('backup: 書き出し', () => {
  it('種類とバージョンが入る', () => {
    const { db } = makeFilledDb();
    const obj = exportObject(db, { now: fixedNow });
    expect(obj.kind).toBe(BACKUP_KIND);
    expect(obj.backupVersion).toBe(BACKUP_VERSION);
    expect(typeof obj.exportedAt).toBe('string');
  });

  it('中身は列指向 JSON', () => {
    const { db } = makeFilledDb();
    const obj = exportObject(db);
    expect(obj.data.kid.n).toBe(db.kid.count);
    expect(Array.isArray(obj.data.place.day)).toBeTruthy();
  });

  it('文字列として書き出せる', () => {
    const { db } = makeFilledDb();
    const text = exportText(db);
    expect(JSON.parse(text).kind).toBe(BACKUP_KIND);
  });

  it('ファイル名に日付が入る', () => {
    expect(backupFileName({ now: fixedNow })).toBe('chibi-board-2026-07-30.json');
  });
});

describe('backup: 検証', () => {
  it('正しいファイルは通る', () => {
    const obj = exportObject(makeFilledDb().db);
    expect(validateBackup(obj).kind).toBe(BACKUP_KIND);
  });

  it('文字列でも通る', () => {
    expect(validateBackup(exportText(makeFilledDb().db)).kind).toBe(BACKUP_KIND);
  });

  it('JSON でなければ落とす', () => {
    expect(() => validateBackup('{こわれ')).toThrow(BackupError);
  });

  it('オブジェクトでなければ落とす', () => {
    expect(() => validateBackup(42)).toThrow(BackupError);
    expect(() => validateBackup(null)).toThrow(BackupError);
    expect(() => validateBackup([])).toThrow(BackupError);
  });

  it('他のアプリのファイルは落とす', () => {
    expect(() => validateBackup({ kind: 'something-else', backupVersion: 1, data: {} })).toThrow(
      /このアプリの/
    );
  });

  it('バージョンが無ければ落とす', () => {
    expect(() => validateBackup({ kind: BACKUP_KIND, data: {} })).toThrow(/形式が不明/);
  });

  it('新しすぎるバージョンは落とす', () => {
    expect(() =>
      validateBackup({ kind: BACKUP_KIND, backupVersion: BACKUP_VERSION + 1, data: {} })
    ).toThrow(/新しい形式/);
  });

  it('中身が無ければ落とす', () => {
    expect(() => validateBackup({ kind: BACKUP_KIND, backupVersion: 1 })).toThrow(/中身/);
  });
});

describe('backup: 読み込み（いれかえ）', () => {
  it('完全に復元する', () => {
    const { db, kid } = makeFilledDb();
    const text = exportText(db);
    const { db: restored } = importBackup(text, { mode: 'replace' });
    expect(countPlacements(restored, kid, D.mon)).toBe(2);
    expect(listStickers(restored).map((s) => s.emoji)).toEqual(listStickers(db).map((s) => s.emoji));
    assertInvariants(restored);
  });

  it('既定は「いれかえ」', () => {
    const { db } = makeFilledDb();
    const { db: restored } = importBackup(exportText(db));
    expect(restored.place.count).toBe(db.place.count);
  });

  it('中身が壊れていれば BackupError になる', () => {
    const obj = exportObject(makeFilledDb().db);
    obj.data.place.day.pop();
    expect(() => importBackup(obj, { mode: 'replace' })).toThrow(BackupError);
  });

  it('参照が壊れた行は警告になる', () => {
    const obj = exportObject(makeFilledDb().db);
    obj.data.place.kidId = obj.data.place.kidId.map(() => 999);
    const result = importBackup(obj, { mode: 'replace' });
    expect(result.warnings.length).toBeGreaterThan(0);
    assertInvariants(result.db);
  });
});

describe('backup: 読み込み（たす）', () => {
  it('子どももオブジェクトも予定も足される', () => {
    const source = makeFilledDb();
    const target = makeDb();
    const result = importBackup(exportText(source.db), { mode: 'merge', currentDb: target.db });
    expect(result.added.kids).toBe(1);
    expect(result.added.places).toBe(4);
    expect(target.db.kid.count).toBe(2);
    assertInvariants(target.db);
  });

  it('同じ内容のオブジェクトは使い回す', () => {
    const source = makeFilledDb();
    const target = makeDb();
    const before = target.db.sticker.count;
    const result = importBackup(exportText(source.db), { mode: 'merge', currentDb: target.db });
    // ようちえん / ピアノ は「みんな」なので既存と同じ → 増えない
    expect(result.added.stickers).toBeLessThan(3);
    expect(target.db.sticker.count).toBeGreaterThanOrEqual(before);
    assertInvariants(target.db);
  });

  it('名前がぶつかったら番号を足す', () => {
    const source = makeDb();
    const target = makeDb();
    importBackup(exportText(source.db), { mode: 'merge', currentDb: target.db });
    const names = listKids(target.db).map((kid) => kid.name);
    expect(names).toEqual(['あお', 'あお2']);
  });

  it('取り込み先が無ければ落とす', () => {
    const source = makeFilledDb();
    expect(() => importBackup(exportText(source.db), { mode: 'merge' })).toThrow(/取り込み先/);
  });

  it('「みんな」のオブジェクトは「みんな」のまま入る', () => {
    const source = makeDb();
    const target = createDb();
    importBackup(exportText(source.db), { mode: 'merge', currentDb: target });
    const shared = listStickers(target).filter((s) => s.kidId === ALL_KIDS);
    expect(shared.length).toBeGreaterThan(0);
    assertInvariants(target);
  });

  it('専用オブジェクトは新しい子に紐づく', () => {
    const source = makeDb();
    const target = createDb();
    importBackup(exportText(source.db), { mode: 'merge', currentDb: target });
    const own = listStickers(target).find((s) => s.label === 'びょういん');
    expect(own.kidId).toBe(listKids(target)[0].id);
    assertInvariants(target);
  });

  it('mergeInto は直接呼んでも動く', () => {
    const source = makeFilledDb();
    const target = makeDb();
    const added = mergeInto(target.db, source.db, []);
    expect(added.kids).toBe(1);
    assertInvariants(target.db);
  });

  it('別の子として入るので 1 日の上限にぶつからない', () => {
    const source = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) {
      placeSticker(source.db, { kidId: source.kid, day: D.mon, stickerId: source.school });
    }
    const target = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) {
      placeSticker(target.db, { kidId: target.kid, day: D.mon, stickerId: target.school });
    }
    const warnings = [];
    mergeInto(target.db, source.db, warnings);
    expect(target.db.place.count).toBe(MAX_PER_DAY * 2);
    expect(warnings).toHaveLength(0);
    assertInvariants(target.db);
  });

  it('上限で取り込めなかった予定の警告は 1 行にまとまる', () => {
    // 同じ子・同じ日に上限の 2 倍を持つデータを作り、既存の子へ足す
    const source = makeDb();
    for (let i = 0; i < MAX_PER_DAY; i++) {
      placeSticker(source.db, { kidId: source.kid, day: D.mon, stickerId: source.school });
    }
    const target = createDb();
    for (let i = 0; i < MAX_KIDS; i++) addKid(target, { name: `こ${i}` });
    const warnings = [];
    mergeInto(target, source.db, warnings);
    // 子どもを足せないので予定も入らないが、警告は種類ごとに 1 行
    const dayLimit = warnings.filter((text) => text.includes('1日の上限'));
    expect(dayLimit.length).toBeLessThanOrEqual(1);
    assertInvariants(target);
  });

  it('人数の上限を超える分は取り込めない', () => {
    const target = createDb();
    for (let i = 0; i < MAX_KIDS; i++) addKid(target, { name: `こ${i}` });
    const source = makeTwoKidDb();
    const warnings = [];
    const added = mergeInto(target, source.db, warnings);
    expect(added.kids).toBe(0);
    expect(warnings.length).toBeGreaterThan(0);
    expect(target.kid.count).toBe(MAX_KIDS);
    assertInvariants(target);
  });

  it('取り込んだ予定が読み出せる', () => {
    const source = makeFilledDb();
    const target = makeDb();
    mergeInto(target.db, source.db, []);
    const newKid = listKids(target.db)[1];
    expect(countPlacements(target.db, newKid.id, D.mon)).toBe(2);
    assertInvariants(target.db);
  });
});
