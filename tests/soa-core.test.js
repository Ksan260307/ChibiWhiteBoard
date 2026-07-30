import { describe, it, expect } from './harness.js';
import { assertInvariants, makeDb } from './fixtures.js';
import {
  ALL_KIDS,
  DEFAULT_STICKERS,
  MAX_LABEL_LEN,
  PALETTE,
  PALETTE_SIZE,
  SCHEMA_VERSION,
  TABLE_NAMES,
  TABLE_SPECS,
  WEEK_START_MONDAY,
  addKid,
  addSticker,
  allocRow,
  checkInvariants,
  clampColor,
  colorName,
  createDb,
  createDefaultDb,
  exists,
  freeRow,
  graphemeLength,
  growTable,
  isValidEmoji,
  liveRows,
  normalizeEmoji,
  normalizeKidName,
  normalizeLabel,
  rebuildIndex,
  removeSticker,
  rowOf,
  setBoardTitle,
  setShowLabels,
  setWeekStart,
  touch,
  truncateGraphemes,
  validateColor,
} from '../src/store/soa.js';

describe('soa: 空の DB', () => {
  it('スキーマ版と rev を持つ', () => {
    const db = createDb();
    expect(db.version).toBe(SCHEMA_VERSION);
    expect(db.rev).toBe(0);
  });

  it('3 つのテーブルが空で始まる', () => {
    const db = createDb();
    for (const name of TABLE_NAMES) {
      expect(db[name].count).toBe(0);
      expect(db[name].len).toBe(0);
      expect(db[name].cap).toBeGreaterThan(0);
    }
  });

  it('列は定義どおりの型で確保される', () => {
    const db = createDb();
    for (const name of TABLE_NAMES) {
      for (const [col, type] of Object.entries(TABLE_SPECS[name])) {
        const arr = db[name][col];
        if (type === 'i32') expect(arr).toBeInstanceOf(Int32Array);
        else if (type === 'u8') expect(arr).toBeInstanceOf(Uint8Array);
        else expect(Array.isArray(arr)).toBeTruthy();
      }
    }
  });

  it('列の長さは cap と揃う', () => {
    const db = createDb();
    for (const name of TABLE_NAMES) {
      for (const col of Object.keys(TABLE_SPECS[name])) {
        expect(db[name][col]).toHaveLength(db[name].cap);
      }
    }
  });

  it('フリーリストと採番が初期状態', () => {
    const db = createDb();
    expect(db.free).toEqual({ kid: [], sticker: [], place: [] });
    expect(db.nextId).toEqual({ kid: 1, sticker: 1, place: 1 });
  });

  it('設定の既定値', () => {
    const db = createDb();
    expect(db.settings.weekStart).toBe(WEEK_START_MONDAY);
    expect(db.settings.activeKidId).toBe(0);
    expect(db.settings.boardTitle).toBe('こんしゅうのよてい');
    expect(db.settings.showLabels).toBeTruthy();
  });

  it('派生インデックスが用意されている', () => {
    const db = createDb();
    expect(db.index.byId.kid).toBeInstanceOf(Map);
    expect(db.index.byKidDay).toBeInstanceOf(Map);
    expect(db.index.byKidDay.size).toBe(0);
  });

  it('空の DB は不変条件を満たす', () => {
    assertInvariants(createDb());
  });
});

describe('soa: 行の確保と解放', () => {
  it('allocRow は 0 から順に行を返す', () => {
    const db = createDb();
    expect(allocRow(db, 'place')).toBe(0);
    expect(allocRow(db, 'place')).toBe(1);
    expect(db.place.len).toBe(2);
    expect(db.place.count).toBe(2);
  });

  it('確保した行は alive になる', () => {
    const db = createDb();
    const row = allocRow(db, 'place');
    expect(db.place.alive[row]).toBe(1);
  });

  it('freeRow で count が減り len は変わらない', () => {
    const db = createDb();
    const row = allocRow(db, 'place');
    allocRow(db, 'place');
    freeRow(db, 'place', row);
    expect(db.place.count).toBe(1);
    expect(db.place.len).toBe(2);
    expect(db.place.alive[row]).toBe(0);
  });

  it('freeRow した行はフリーリストに入る', () => {
    const db = createDb();
    const row = allocRow(db, 'place');
    freeRow(db, 'place', row);
    expect(db.free.place).toEqual([row]);
  });

  it('フリーリストの行が再利用される', () => {
    const db = createDb();
    allocRow(db, 'place');
    const row = allocRow(db, 'place');
    freeRow(db, 'place', row);
    expect(allocRow(db, 'place')).toBe(row);
    expect(db.free.place).toHaveLength(0);
  });

  it('再利用した行に前の値が残らない', () => {
    const db = createDb();
    const row = allocRow(db, 'place');
    db.place.id[row] = 99;
    db.place.day[row] = 12345;
    db.place.color[row] = 7;
    freeRow(db, 'place', row);
    const again = allocRow(db, 'place');
    expect(again).toBe(row);
    expect(db.place.id[row]).toBe(0);
    expect(db.place.day[row]).toBe(0);
    expect(db.place.color[row]).toBe(0);
  });

  it('文字列の列も消える', () => {
    const db = createDb();
    const row = allocRow(db, 'sticker');
    db.sticker.emoji[row] = '🎹';
    db.sticker.label[row] = 'ピアノ';
    freeRow(db, 'sticker', row);
    expect(db.sticker.emoji[row]).toBe('');
    expect(db.sticker.label[row]).toBe('');
  });

  it('死んでいる行をもう一度 freeRow しても壊れない', () => {
    const db = createDb();
    const row = allocRow(db, 'place');
    expect(freeRow(db, 'place', row)).toBeTruthy();
    expect(freeRow(db, 'place', row)).toBeFalsy();
    expect(db.free.place).toHaveLength(1);
  });

  it('liveRows は生きている行だけ返す', () => {
    const db = createDb();
    const a = allocRow(db, 'place');
    const b = allocRow(db, 'place');
    const c = allocRow(db, 'place');
    freeRow(db, 'place', b);
    expect(liveRows(db, 'place')).toEqual([a, c]);
  });
});

describe('soa: 容量の拡張', () => {
  it('cap を超えると倍になる', () => {
    const db = createDb();
    const first = db.sticker.cap;
    for (let i = 0; i < first + 1; i++) allocRow(db, 'sticker');
    expect(db.sticker.cap).toBe(first * 2);
  });

  it('拡張しても既存の値が保たれる', () => {
    const db = createDb();
    for (let i = 0; i < db.place.cap; i++) {
      const row = allocRow(db, 'place');
      db.place.day[row] = 1000 + i;
    }
    const before = Array.from(db.place.day.subarray(0, db.place.len));
    allocRow(db, 'place');
    expect(Array.from(db.place.day.subarray(0, before.length))).toEqual(before);
  });

  it('拡張しても列の型が変わらない', () => {
    const db = createDb();
    for (let i = 0; i < 40; i++) allocRow(db, 'place');
    expect(db.place.day).toBeInstanceOf(Int32Array);
    expect(db.place.color).toBeInstanceOf(Uint8Array);
    expect(Array.isArray(db.sticker.label)).toBeTruthy();
  });

  it('拡張後も列の長さは cap と揃う', () => {
    const db = createDb();
    for (let i = 0; i < 40; i++) allocRow(db, 'place');
    for (const col of Object.keys(TABLE_SPECS.place)) {
      expect(db.place[col]).toHaveLength(db.place.cap);
    }
  });

  it('growTable は必要なければ何もしない', () => {
    const db = createDb();
    const cap = db.place.cap;
    growTable(db.place, TABLE_SPECS.place, 1);
    expect(db.place.cap).toBe(cap);
  });

  it('growTable は一気に大きくもできる', () => {
    const db = createDb();
    growTable(db.place, TABLE_SPECS.place, 300);
    expect(db.place.cap).toBeGreaterThanOrEqual(300);
    expect(db.place.day).toHaveLength(db.place.cap);
  });

  it('文字列の列は拡張後も空文字で埋まる', () => {
    const db = createDb();
    growTable(db.sticker, TABLE_SPECS.sticker, 20);
    expect(db.sticker.label[19]).toBe('');
  });
});

describe('soa: id と索引', () => {
  it('id は 1 から増えていく', () => {
    const db = createDb();
    const a = addKid(db, { name: 'あ' });
    const b = addKid(db, { name: 'い' });
    expect(a).toBe(1);
    expect(b).toBe(2);
    expect(db.nextId.kid).toBe(3);
  });

  it('削除しても id は再利用されない', () => {
    const { db, piano } = makeDb();
    removeSticker(db, piano);
    const next = addSticker(db, { emoji: '🎻' });
    expect(next).toBeGreaterThan(piano);
  });

  it('rowOf は id から行を引く', () => {
    const { db, school } = makeDb();
    const row = rowOf(db, 'sticker', school);
    expect(row).toBeGreaterThanOrEqual(0);
    expect(db.sticker.id[row]).toBe(school);
  });

  it('無い id は -1', () => {
    const { db } = makeDb();
    expect(rowOf(db, 'sticker', 9999)).toBe(-1);
    expect(rowOf(db, 'kid', 0)).toBe(-1);
  });

  it('消した id は exists で偽になる', () => {
    const { db, piano } = makeDb();
    expect(exists(db, 'sticker', piano)).toBeTruthy();
    removeSticker(db, piano);
    expect(exists(db, 'sticker', piano)).toBeFalsy();
  });

  it('rebuildIndex は配列から索引を作り直す', () => {
    const { db, school } = makeDb();
    db.index.byId.sticker.clear();
    db.index.byKidDay.clear();
    rebuildIndex(db);
    expect(rowOf(db, 'sticker', school)).toBeGreaterThanOrEqual(0);
    assertInvariants(db);
  });

  it('touch は rev を進める', () => {
    const db = createDb();
    const before = db.rev;
    touch(db);
    expect(db.rev).toBe(before + 1);
  });

  it('更新すると rev が動く', () => {
    const { db, kid, school } = makeDb();
    const before = db.rev;
    addSticker(db, { emoji: '🎻', kidId: kid });
    expect(db.rev).toBeGreaterThan(before);
    expect(school).toBeGreaterThan(0);
  });
});

describe('soa: 文字列の正規化', () => {
  it('書記素の数を数える', () => {
    expect(graphemeLength('あ')).toBe(1);
    expect(graphemeLength('ようちえん')).toBe(5);
    expect(graphemeLength('')).toBe(0);
    expect(graphemeLength(null)).toBe(0);
  });

  it('絵文字 1 個は 1 文字と数える', () => {
    expect(graphemeLength('🏫')).toBe(1);
    expect(graphemeLength('👨‍👩‍👧')).toBe(1);
    expect(graphemeLength('🇯🇵')).toBe(1);
    expect(graphemeLength('👍🏽')).toBe(1);
    expect(graphemeLength('❤️')).toBe(1);
  });

  it('絵文字 2 個は 2 と数える', () => {
    expect(graphemeLength('🏫🎹')).toBe(2);
    expect(graphemeLength('👨‍👩‍👧🎹')).toBe(2);
  });

  it('truncateGraphemes は絵文字を割らない', () => {
    expect(truncateGraphemes('🏫🎹🏥', 2)).toBe('🏫🎹');
    expect(truncateGraphemes('👨‍👩‍👧🎹', 1)).toBe('👨‍👩‍👧');
    expect(truncateGraphemes('あいう', 5)).toBe('あいう');
  });

  it('normalizeLabel は前後の空白を落とす', () => {
    expect(normalizeLabel('  ピアノ  ')).toBe('ピアノ');
    expect(normalizeLabel('ピ  アノ')).toBe('ピ アノ');
    expect(normalizeLabel('ピ\nアノ')).toBe('ピ アノ');
  });

  it('normalizeLabel は長すぎるラベルを切る', () => {
    const long = 'あ'.repeat(MAX_LABEL_LEN + 5);
    expect(graphemeLength(normalizeLabel(long))).toBe(MAX_LABEL_LEN);
  });

  it('normalizeLabel は文字列以外を空にする', () => {
    expect(normalizeLabel(null)).toBe('');
    expect(normalizeLabel(123)).toBe('');
    expect(normalizeLabel(undefined)).toBe('');
  });

  it('normalizeKidName は 8 文字までにする', () => {
    expect(normalizeKidName(' あおくん ')).toBe('あおくん');
    expect(graphemeLength(normalizeKidName('あ'.repeat(20)))).toBe(8);
  });

  it('isValidEmoji は見た目 1 文字だけ通す', () => {
    expect(isValidEmoji('🏫')).toBeTruthy();
    expect(isValidEmoji('👨‍👩‍👧')).toBeTruthy();
    expect(isValidEmoji('あ')).toBeTruthy();
    expect(isValidEmoji('🏫🎹')).toBeFalsy();
    expect(isValidEmoji('')).toBeFalsy();
    expect(isValidEmoji('   ')).toBeFalsy();
    expect(isValidEmoji(null)).toBeFalsy();
  });

  it('normalizeEmoji は先頭 1 文字を採る', () => {
    expect(normalizeEmoji('🏫🎹')).toBe('🏫');
    expect(normalizeEmoji(' 🏫 ')).toBe('🏫');
    expect(normalizeEmoji('')).toBe('');
    expect(normalizeEmoji(42)).toBe('');
  });
});

describe('soa: 色', () => {
  it('パレットは 12 色', () => {
    expect(PALETTE).toHaveLength(12);
    expect(PALETTE_SIZE).toBe(12);
  });

  it('パレットに重複がない', () => {
    expect(new Set(PALETTE).size).toBe(PALETTE.length);
  });

  it('validateColor は範囲外を -1 にする', () => {
    expect(validateColor(0)).toBe(0);
    expect(validateColor(11)).toBe(11);
    expect(validateColor(12)).toBe(-1);
    expect(validateColor(-1)).toBe(-1);
    expect(validateColor(1.5)).toBe(-1);
    expect(validateColor('3')).toBe(-1);
  });

  it('clampColor は範囲に丸める', () => {
    expect(clampColor(-5)).toBe(0);
    expect(clampColor(99)).toBe(11);
    expect(clampColor(3.7)).toBe(3);
    expect(clampColor('bad')).toBe(0);
  });

  it('colorName は CSS 変数名になる', () => {
    expect(colorName(0)).toBe('rose');
    expect(colorName(4)).toBe('sage');
    expect(colorName(999)).toBe('taupe');
  });
});

describe('soa: 設定', () => {
  it('週のはじまりを変えられる', () => {
    const db = createDb();
    expect(setWeekStart(db, 0)).toBeTruthy();
    expect(db.settings.weekStart).toBe(0);
  });

  it('週のはじまりに変な値は入らない', () => {
    const db = createDb();
    expect(setWeekStart(db, 3)).toBeFalsy();
    expect(db.settings.weekStart).toBe(WEEK_START_MONDAY);
  });

  it('ラベル表示を切り替えられる', () => {
    const db = createDb();
    setShowLabels(db, false);
    expect(db.settings.showLabels).toBeFalsy();
    setShowLabels(db, true);
    expect(db.settings.showLabels).toBeTruthy();
  });

  it('ボードの題名を変えられる', () => {
    const db = createDb();
    expect(setBoardTitle(db, 'あしたのよてい')).toBeTruthy();
    expect(db.settings.boardTitle).toBe('あしたのよてい');
    expect(setBoardTitle(db, '   ')).toBeFalsy();
    expect(db.settings.boardTitle).toBe('あしたのよてい');
  });
});

describe('soa: 初期データ', () => {
  it('子ども 1 人と既定のオブジェクトが入る', () => {
    const db = createDefaultDb();
    expect(db.kid.count).toBe(1);
    expect(db.sticker.count).toBe(DEFAULT_STICKERS.length);
  });

  it('既定のオブジェクトは「みんな」のもの', () => {
    const db = createDefaultDb();
    for (const row of liveRows(db, 'sticker')) expect(db.sticker.kidId[row]).toBe(ALL_KIDS);
  });

  it('表示中の子どもが設定される', () => {
    const db = createDefaultDb();
    expect(db.settings.activeKidId).toBeGreaterThan(0);
    expect(exists(db, 'kid', db.settings.activeKidId)).toBeTruthy();
  });

  it('名前を指定できる', () => {
    const db = createDefaultDb({ kidName: 'はなちゃん' });
    expect(db.kid.name[0]).toBe('はなちゃん');
  });

  it('rev は 0 から始まる', () => {
    expect(createDefaultDb().rev).toBe(0);
  });

  it('不変条件を満たす', () => {
    assertInvariants(createDefaultDb());
  });

  it('既定のオブジェクトはすべて絵文字 1 文字＋ラベル付き', () => {
    for (const sticker of DEFAULT_STICKERS) {
      expect(isValidEmoji(sticker.emoji)).toBeTruthy();
      expect(sticker.label.length).toBeGreaterThan(0);
      expect(validateColor(sticker.color)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('soa: 不変条件チェック自体', () => {
  it('健全な DB では問題ゼロ', () => {
    const { db } = makeDb();
    expect(checkInvariants(db)).toHaveLength(0);
  });

  it('count を壊すと気づく', () => {
    const { db } = makeDb();
    db.sticker.count = 99;
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });

  it('id を重複させると気づく', () => {
    const { db, school, piano } = makeDb();
    db.sticker.id[rowOf(db, 'sticker', piano)] = school;
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });

  it('索引を壊すと気づく', () => {
    const { db } = makeDb();
    db.index.byId.sticker.clear();
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });

  it('フリーリストに生きた行を混ぜると気づく', () => {
    const { db } = makeDb();
    db.free.sticker.push(0);
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });
});
