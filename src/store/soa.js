/**
 * 内部データは SoA（Structure of Arrays）形式で保持する。
 *
 * 1 レコード = 1 オブジェクトではなく、「列ごとに 1 本の配列」を持つ。
 * 固定幅の列は TypedArray、文字列の列は通常配列。
 *
 *   db.place.day     -> Int32Array  [ 20618, 20619, 20619, ... ]
 *   db.place.slot    -> Int32Array  [     0,     0,     1, ... ]
 *
 * 行の削除は詰め直さず `alive = 0` にしてフリーリストへ返し、次の追加で
 * その行を再利用する。これで行インデックスが動かないので、派生インデックス
 * （id → 行、(子ども,日) → 行の集合）を素朴に保てる。
 *
 * 用語:
 *   cap   … 列配列の容量
 *   len   … 使用済みスロットの上限（削除済みを含む。走査は 0..len-1）
 *   count … 生存行の数
 */

import { weekdayOf } from '../util/date.js';

/**
 * 保存形式のバージョン。
 *   v1 … 置いたマグネットは sticker を参照して見た目を決めていた
 *   v2 … 置いた時点の見た目（絵文字・なまえ・色）を place 側に写して持つ
 *        （置き場のマグネットを直しても、すでに置いたものは変わらない）
 *   v3 … 「できた！」の印（done）を廃止し、列も落とした
 */
export const SCHEMA_VERSION = 3;

/** sticker.kidId がこの値なら「みんな」（全員のボードに出る） */
export const ALL_KIDS = 0;

/** 1 日に置ける最大数 */
export const MAX_PER_DAY = 10;
/** ラベルの最大文字数（書記素） */
export const MAX_LABEL_LEN = 12;
/** 子どもの最大人数 */
export const MAX_KIDS = 6;
/** オブジェクトの最大数 */
export const MAX_STICKERS = 60;
/** 子どもの名前の最大文字数 */
export const MAX_KID_NAME_LEN = 8;

/** くすみカラー。CSS の --c-<name> と 1:1 で対応する。 */
export const PALETTE = [
  'rose',
  'terracotta',
  'apricot',
  'butter',
  'sage',
  'mint',
  'teal',
  'sky',
  'blue',
  'lavender',
  'mauve',
  'taupe',
];
export const PALETTE_SIZE = PALETTE.length;

/** 週のはじまり */
export const WEEK_START_SUNDAY = 0;
export const WEEK_START_MONDAY = 1;

/** 表示モード */
export const VIEW_WEEK = 'week';
export const VIEW_MONTH = 'month';
export const VIEW_MODES = [VIEW_WEEK, VIEW_MONTH];

/**
 * 画面全体のテーマ。id は CSS の [data-theme="..."] と 1:1 で対応する。
 * swatch は設定画面の見本に出す色（--accent と同じ）。
 */
export const THEMES = [
  { id: 'beige', name: 'ベージュ' },
  { id: 'sakura', name: 'さくら' },
  { id: 'sky', name: 'そら' },
  { id: 'sage', name: 'わかば' },
  { id: 'lavender', name: 'すみれ' },
  { id: 'cream', name: 'クリーム' },
  { id: 'mint', name: 'ミント' },
  { id: 'gray', name: 'グレー' },
  { id: 'terracotta', name: 'あんず' },
  { id: 'mocha', name: 'モカ' },
];
export const DEFAULT_THEME = THEMES[0].id;

/** テーマ id として使えるか */
export function isThemeId(value) {
  return typeof value === 'string' && THEMES.some((theme) => theme.id === value);
}

/**
 * 各テーブルの列定義。'i32' | 'u8' | 'str'
 * serialize / grow / reset はすべてこの定義から機械的に導く。
 */
export const TABLE_SPECS = {
  kid: {
    id: 'i32',
    name: 'str',
    color: 'u8',
    order: 'i32',
    alive: 'u8',
  },
  sticker: {
    id: 'i32',
    emoji: 'str',
    label: 'str',
    color: 'u8',
    kidId: 'i32',
    order: 'i32',
    alive: 'u8',
  },
  place: {
    id: 'i32',
    kidId: 'i32',
    day: 'i32',
    /** どの置き場マグネットから置いたか（見た目には使わない。並びや判定の手がかり） */
    stickerId: 'i32',
    slot: 'i32',
    /* --- ここから下は「置いたときの見た目」の写し --- */
    emoji: 'str',
    label: 'str',
    color: 'u8',
    alive: 'u8',
  },
};

/** v1 で place に無かった列（読み込み時に sticker から埋める） */
export const PLACE_SNAPSHOT_COLS = ['emoji', 'label', 'color'];

export const TABLE_NAMES = /** @type {const} */ (['kid', 'sticker', 'place']);

const INITIAL_CAP = 8;

/* ------------------------------------------------------------------ *
 * 低レベル: 列の確保と拡張
 * ------------------------------------------------------------------ */

/**
 * @param {'i32'|'u8'|'str'} type
 * @param {number} cap
 */
function allocCol(type, cap) {
  if (type === 'i32') return new Int32Array(cap);
  if (type === 'u8') return new Uint8Array(cap);
  return new Array(cap).fill('');
}

/**
 * @param {'i32'|'u8'|'str'} type
 * @param {Int32Array|Uint8Array|string[]} old
 * @param {number} cap
 */
function growCol(type, old, cap) {
  if (type === 'str') {
    const next = new Array(cap).fill('');
    for (let i = 0; i < old.length; i++) next[i] = old[i];
    return next;
  }
  const next = allocCol(type, cap);
  next.set(/** @type {any} */ (old));
  return next;
}

/**
 * テーブルを作る。
 * @param {Record<string, 'i32'|'u8'|'str'>} spec
 * @param {number} [cap]
 */
function makeTable(spec, cap = INITIAL_CAP) {
  /** @type {any} */
  const table = { cap, len: 0, count: 0 };
  for (const [name, type] of Object.entries(spec)) {
    table[name] = allocCol(type, cap);
  }
  return table;
}

/**
 * 容量を needed 以上にする（倍々）。既存の値は保持される。
 * @param {any} table
 * @param {Record<string, 'i32'|'u8'|'str'>} spec
 * @param {number} needed
 */
export function growTable(table, spec, needed) {
  if (needed <= table.cap) return table;
  let cap = table.cap || INITIAL_CAP;
  while (cap < needed) cap *= 2;
  for (const [name, type] of Object.entries(spec)) {
    table[name] = growCol(type, table[name], cap);
  }
  table.cap = cap;
  return table;
}

/**
 * 行の全列を初期値に戻す（前の行の残骸を消す）。
 * @param {any} table
 * @param {Record<string, 'i32'|'u8'|'str'>} spec
 * @param {number} row
 */
function resetRow(table, spec, row) {
  for (const [name, type] of Object.entries(spec)) {
    table[name][row] = type === 'str' ? '' : 0;
  }
}

/**
 * 行を 1 つ確保する。フリーリストがあれば再利用。
 * @param {any} db
 * @param {'kid'|'sticker'|'place'} name
 * @returns {number} 行インデックス
 */
export function allocRow(db, name) {
  const table = db[name];
  const spec = TABLE_SPECS[name];
  const free = db.free[name];
  let row;
  if (free.length > 0) {
    row = free.pop();
  } else {
    row = table.len;
    growTable(table, spec, row + 1);
    table.len = row + 1;
  }
  resetRow(table, spec, row);
  table.alive[row] = 1;
  table.count += 1;
  return row;
}

/**
 * 行を解放する。呼ぶ前に派生インデックスから外しておくこと。
 * @param {any} db
 * @param {'kid'|'sticker'|'place'} name
 * @param {number} row
 */
export function freeRow(db, name, row) {
  const table = db[name];
  if (!table.alive[row]) return false;
  resetRow(table, TABLE_SPECS[name], row);
  table.count -= 1;
  db.free[name].push(row);
  return true;
}

/* ------------------------------------------------------------------ *
 * DB の生成と派生インデックス
 * ------------------------------------------------------------------ */

/**
 * @returns {any} 空の DB
 */
export function createDb() {
  const db = {
    version: SCHEMA_VERSION,
    rev: 0,
    kid: makeTable(TABLE_SPECS.kid),
    sticker: makeTable(TABLE_SPECS.sticker),
    place: makeTable(TABLE_SPECS.place),
    free: { kid: [], sticker: [], place: [] },
    nextId: { kid: 1, sticker: 1, place: 1 },
    settings: {
      weekStart: WEEK_START_MONDAY,
      activeKidId: 0,
      boardTitle: 'こんしゅうのよてい',
      showLabels: true,
      theme: DEFAULT_THEME,
      /** 週/月のどちらを開いていたか */
      viewMode: VIEW_WEEK,
      /** 置き場で選んでいたマグネット（0 = なし） */
      selectedStickerId: 0,
      /** 次にマグネットを作るときの既定の色 */
      lastColor: 0,
    },
    index: null,
  };
  rebuildIndex(db);
  return db;
}

/** (kidId, day) → インデックスのキー */
export function dayKey(kidId, day) {
  return `${kidId}:${day}`;
}

/**
 * 派生インデックスを配列から作り直す。保存はしない。
 * @param {any} db
 */
export function rebuildIndex(db) {
  const byId = { kid: new Map(), sticker: new Map(), place: new Map() };
  const byKidDay = new Map();
  for (const name of TABLE_NAMES) {
    const table = db[name];
    for (let row = 0; row < table.len; row++) {
      if (!table.alive[row]) continue;
      byId[name].set(table.id[row], row);
    }
  }
  const place = db.place;
  for (let row = 0; row < place.len; row++) {
    if (!place.alive[row]) continue;
    const key = dayKey(place.kidId[row], place.day[row]);
    let list = byKidDay.get(key);
    if (!list) byKidDay.set(key, (list = []));
    list.push(row);
  }
  db.index = { byId, byKidDay };
  return db;
}

/** 変更があったことを記録する（保存と再描画の判定用） */
export function touch(db) {
  db.rev += 1;
  return db;
}

/**
 * id → 行インデックス。無ければ -1。
 * @param {any} db
 * @param {'kid'|'sticker'|'place'} name
 * @param {number} id
 */
export function rowOf(db, name, id) {
  const row = db.index.byId[name].get(id);
  if (row === undefined) return -1;
  if (!db[name].alive[row]) return -1;
  return row;
}

/**
 * @param {any} db
 * @param {'kid'|'sticker'|'place'} name
 * @param {number} id
 */
export function exists(db, name, id) {
  return rowOf(db, name, id) >= 0;
}

/**
 * 生存行のインデックスを順に返す。
 * @param {any} db
 * @param {'kid'|'sticker'|'place'} name
 * @returns {number[]}
 */
export function liveRows(db, name) {
  const table = db[name];
  const out = [];
  for (let row = 0; row < table.len; row++) if (table.alive[row]) out.push(row);
  return out;
}

/* ------------------------------------------------------------------ *
 * 入力の正規化・検証
 * ------------------------------------------------------------------ */

const segmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
    : null;

// 不可視文字はコードポイントから組み立てる（ソース上で見えないと壊しやすいため）
const ZWJ = String.fromCodePoint(0x200d);
const SKIN_TONES = new Set([0x1f3fb, 0x1f3fc, 0x1f3fd, 0x1f3fe, 0x1f3ff].map((c) => String.fromCodePoint(c)));
/** 異体字セレクタ(FE0E/FE0F) と 合成用囲みキーキャップ(20E3) */
const MODIFIERS = new Set([0xfe0e, 0xfe0f, 0x20e3].map((c) => String.fromCodePoint(c)));

function isRegionalIndicator(cp) {
  const code = cp.codePointAt(0);
  return code >= 0x1f1e6 && code <= 0x1f1ff;
}

function isCombining(cp) {
  if (MODIFIERS.has(cp)) return true;
  if (SKIN_TONES.has(cp)) return true;
  const code = cp.codePointAt(0);
  return code >= 0xe0020 && code <= 0xe007f; // タグ文字（サブディビジョン旗）
}

/**
 * 書記素（見た目1文字）の数。Intl.Segmenter が無い環境向けの近似も持つ。
 * 👨‍👩‍👧 のような ZWJ 連結や 🇯🇵 のような旗を 1 と数える。
 * @param {string} text
 */
export function graphemeLength(text) {
  if (typeof text !== 'string' || text === '') return 0;
  if (segmenter) {
    let n = 0;
    for (const _ of segmenter.segment(text)) n += 1;
    return n;
  }
  const cps = Array.from(text);
  let n = 0;
  let i = 0;
  while (i < cps.length) {
    n += 1;
    const head = cps[i];
    i += 1;
    if (isRegionalIndicator(head) && i < cps.length && isRegionalIndicator(cps[i])) i += 1;
    while (i < cps.length) {
      if (cps[i] === ZWJ) {
        i += 2; // ZWJ とその次の絵文字をまとめて食べる
        continue;
      }
      if (isCombining(cps[i])) {
        i += 1;
        continue;
      }
      break;
    }
  }
  return n;
}

/**
 * 書記素単位で切り詰める。
 * @param {string} text
 * @param {number} max
 */
export function truncateGraphemes(text, max) {
  if (graphemeLength(text) <= max) return text;
  if (segmenter) {
    let out = '';
    let n = 0;
    for (const seg of segmenter.segment(text)) {
      if (n >= max) break;
      out += seg.segment;
      n += 1;
    }
    return out;
  }
  return Array.from(text).slice(0, max).join('');
}

/**
 * ラベルの正規化。前後の空白を落とし、連続空白を1つにし、長さを丸める。
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeLabel(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return truncateGraphemes(cleaned, MAX_LABEL_LEN);
}

/**
 * 子どもの名前の正規化。
 * @param {unknown} value
 */
export function normalizeKidName(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return truncateGraphemes(cleaned, MAX_KID_NAME_LEN);
}

/**
 * 絵文字として受け付けられるか（見た目1文字であること）。
 * @param {unknown} value
 */
export function isValidEmoji(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed === '') return false;
  return graphemeLength(trimmed) === 1;
}

/**
 * 絵文字の正規化。1文字目だけを採る。空なら '' を返す。
 * @param {unknown} value
 */
export function normalizeEmoji(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '') return '';
  return truncateGraphemes(trimmed, 1);
}

/**
 * パレット外の色番号を弾く。
 * @param {unknown} value
 * @returns {number} 0..PALETTE_SIZE-1、不正なら -1
 */
export function validateColor(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) return -1;
  if (value < 0 || value >= PALETTE_SIZE) return -1;
  return value;
}

/**
 * 色番号を範囲内に丸める。
 * @param {unknown} value
 */
export function clampColor(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const i = Math.trunc(n);
  if (i < 0) return 0;
  if (i >= PALETTE_SIZE) return PALETTE_SIZE - 1;
  return i;
}

/** 色番号 → CSS 変数名 */
export function colorName(index) {
  return PALETTE[clampColor(index)];
}

function isValidDay(value) {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 4000000;
}

/* ------------------------------------------------------------------ *
 * 子ども
 * ------------------------------------------------------------------ */

/**
 * @param {any} db
 * @param {{name?: string, color?: number}} [input]
 * @returns {number} 新しい id（追加できなければ 0）
 */
export function addKid(db, input = {}) {
  if (db.kid.count >= MAX_KIDS) return 0;
  const name = normalizeKidName(input.name) || `こども${db.kid.count + 1}`;
  // order は行を確保する前に決める（確保した行自身を数えてしまわないように）
  const order = nextOrder(db, 'kid');
  const row = allocRow(db, 'kid');
  const id = db.nextId.kid++;
  db.kid.id[row] = id;
  db.kid.name[row] = name;
  db.kid.color[row] = clampColor(input.color ?? (db.kid.count - 1) % PALETTE_SIZE);
  db.kid.order[row] = order;
  db.index.byId.kid.set(id, row);
  if (db.settings.activeKidId === 0) db.settings.activeKidId = id;
  touch(db);
  return id;
}

/**
 * order の最大値 + 1
 * @param {any} db
 * @param {'kid'|'sticker'} name
 */
function nextOrder(db, name) {
  const table = db[name];
  let max = -1;
  for (let row = 0; row < table.len; row++) {
    if (!table.alive[row]) continue;
    if (table.order[row] > max) max = table.order[row];
  }
  return max + 1;
}

/**
 * @param {any} db
 * @param {number} id
 * @param {string} name
 */
export function renameKid(db, id, name) {
  const row = rowOf(db, 'kid', id);
  if (row < 0) return false;
  const normalized = normalizeKidName(name);
  if (normalized === '') return false;
  db.kid.name[row] = normalized;
  touch(db);
  return true;
}

/**
 * @param {any} db
 * @param {number} id
 * @param {number} color
 */
export function setKidColor(db, id, color) {
  const row = rowOf(db, 'kid', id);
  if (row < 0) return false;
  if (validateColor(color) < 0) return false;
  db.kid.color[row] = color;
  touch(db);
  return true;
}

/**
 * 子どもを消す。紐づく配置と、その子専用のオブジェクトも一緒に消える。
 * 最後の 1 人は消せない。
 * @param {any} db
 * @param {number} id
 */
export function removeKid(db, id) {
  const row = rowOf(db, 'kid', id);
  if (row < 0) return false;
  if (db.kid.count <= 1) return false;

  for (const placeRow of liveRows(db, 'place')) {
    if (db.place.kidId[placeRow] === id) removePlacement(db, db.place.id[placeRow]);
  }
  for (const stickerRow of liveRows(db, 'sticker')) {
    if (db.sticker.kidId[stickerRow] === id) removeSticker(db, db.sticker.id[stickerRow]);
  }

  db.index.byId.kid.delete(id);
  freeRow(db, 'kid', row);
  compactOrder(db, 'kid');

  if (db.settings.activeKidId === id) {
    const kids = listKids(db);
    db.settings.activeKidId = kids.length ? kids[0].id : 0;
  }
  touch(db);
  return true;
}

/**
 * order を 0..n-1 の連番に詰め直す。
 * @param {any} db
 * @param {'kid'|'sticker'} name
 */
export function compactOrder(db, name) {
  const table = db[name];
  const rows = liveRows(db, name).sort((a, b) => table.order[a] - table.order[b] || table.id[a] - table.id[b]);
  rows.forEach((row, i) => {
    table.order[row] = i;
  });
  return rows.length;
}

/**
 * 並び順を 1 つ動かす。
 * @param {any} db
 * @param {'kid'|'sticker'} name
 * @param {number} id
 * @param {number} delta -1 で前へ、+1 で後ろへ
 */
export function moveOrder(db, name, id, delta) {
  const table = db[name];
  const row = rowOf(db, name, id);
  if (row < 0) return false;
  compactOrder(db, name);
  const rows = liveRows(db, name).sort((a, b) => table.order[a] - table.order[b]);
  const at = rows.indexOf(row);
  const to = at + Math.sign(delta);
  if (to < 0 || to >= rows.length) return false;
  const other = rows[to];
  const tmp = table.order[row];
  table.order[row] = table.order[other];
  table.order[other] = tmp;
  touch(db);
  return true;
}

/**
 * 子ども一覧（order 順）。
 * @param {any} db
 * @returns {Array<{row:number,id:number,name:string,color:number,order:number}>}
 */
export function listKids(db) {
  const t = db.kid;
  return liveRows(db, 'kid')
    .sort((a, b) => t.order[a] - t.order[b] || t.id[a] - t.id[b])
    .map((row) => ({
      row,
      id: t.id[row],
      name: t.name[row],
      color: t.color[row],
      order: t.order[row],
    }));
}

/**
 * @param {any} db
 * @param {number} id
 */
export function getKid(db, id) {
  const row = rowOf(db, 'kid', id);
  if (row < 0) return null;
  return {
    row,
    id,
    name: db.kid.name[row],
    color: db.kid.color[row],
    order: db.kid.order[row],
  };
}

/**
 * 表示中の子ども。無ければ先頭。
 * @param {any} db
 */
export function activeKidId(db) {
  const current = db.settings.activeKidId;
  if (current && exists(db, 'kid', current)) return current;
  const kids = listKids(db);
  return kids.length ? kids[0].id : 0;
}

/**
 * @param {any} db
 * @param {number} id
 */
export function setActiveKid(db, id) {
  if (!exists(db, 'kid', id)) return false;
  db.settings.activeKidId = id;
  touch(db);
  return true;
}

/* ------------------------------------------------------------------ *
 * オブジェクト（丸いマグネット）
 * ------------------------------------------------------------------ */

/**
 * @param {any} db
 * @param {{emoji: string, label?: string, color?: number, kidId?: number}} input
 * @returns {number} 新しい id（作れなければ 0）
 */
export function addSticker(db, input) {
  if (db.sticker.count >= MAX_STICKERS) return 0;
  const emoji = normalizeEmoji(input && input.emoji);
  if (emoji === '') return 0;
  const kidId = input.kidId ?? ALL_KIDS;
  if (kidId !== ALL_KIDS && !exists(db, 'kid', kidId)) return 0;
  if (input.color !== undefined && validateColor(input.color) < 0) return 0;

  const order = nextOrder(db, 'sticker');
  const row = allocRow(db, 'sticker');
  const id = db.nextId.sticker++;
  db.sticker.id[row] = id;
  db.sticker.emoji[row] = emoji;
  db.sticker.label[row] = normalizeLabel(input.label);
  db.sticker.color[row] = clampColor(input.color ?? 0);
  db.sticker.kidId[row] = kidId;
  db.sticker.order[row] = order;
  db.index.byId.sticker.set(id, row);
  touch(db);
  return id;
}

/**
 * @param {any} db
 * @param {number} id
 * @param {{emoji?: string, label?: string, color?: number, kidId?: number}} patch
 */
export function updateSticker(db, id, patch) {
  const row = rowOf(db, 'sticker', id);
  if (row < 0) return false;
  if (patch.emoji !== undefined) {
    const emoji = normalizeEmoji(patch.emoji);
    if (emoji === '') return false;
    db.sticker.emoji[row] = emoji;
  }
  if (patch.label !== undefined) db.sticker.label[row] = normalizeLabel(patch.label);
  if (patch.color !== undefined) {
    if (validateColor(patch.color) < 0) return false;
    db.sticker.color[row] = patch.color;
  }
  if (patch.kidId !== undefined) {
    if (patch.kidId !== ALL_KIDS && !exists(db, 'kid', patch.kidId)) return false;
    db.sticker.kidId[row] = patch.kidId;
    // 対象外になった配置を落とす
    if (patch.kidId !== ALL_KIDS) {
      for (const placeRow of liveRows(db, 'place')) {
        if (db.place.stickerId[placeRow] === id && db.place.kidId[placeRow] !== patch.kidId) {
          removePlacement(db, db.place.id[placeRow]);
        }
      }
    }
  }
  touch(db);
  return true;
}

/**
 * オブジェクトを消す。カレンダーに置かれている分も消える。
 * @param {any} db
 * @param {number} id
 */
export function removeSticker(db, id) {
  const row = rowOf(db, 'sticker', id);
  if (row < 0) return false;
  for (const placeRow of liveRows(db, 'place')) {
    if (db.place.stickerId[placeRow] === id) removePlacement(db, db.place.id[placeRow]);
  }
  db.index.byId.sticker.delete(id);
  freeRow(db, 'sticker', row);
  compactOrder(db, 'sticker');
  if (db.settings.selectedStickerId === id) db.settings.selectedStickerId = 0;
  touch(db);
  return true;
}

/**
 * その子のボードに出るオブジェクトか。
 * @param {any} db
 * @param {number} stickerId
 * @param {number} kidId
 */
export function stickerVisibleTo(db, stickerId, kidId) {
  const row = rowOf(db, 'sticker', stickerId);
  if (row < 0) return false;
  const owner = db.sticker.kidId[row];
  return owner === ALL_KIDS || owner === kidId;
}

/**
 * オブジェクト一覧（order 順）。kidId を渡すとその子に見えるものだけ。
 * @param {any} db
 * @param {number} [kidId]
 */
export function listStickers(db, kidId) {
  const t = db.sticker;
  return liveRows(db, 'sticker')
    .filter((row) => kidId === undefined || t.kidId[row] === ALL_KIDS || t.kidId[row] === kidId)
    .sort((a, b) => t.order[a] - t.order[b] || t.id[a] - t.id[b])
    .map((row) => ({
      row,
      id: t.id[row],
      emoji: t.emoji[row],
      label: t.label[row],
      color: t.color[row],
      kidId: t.kidId[row],
      order: t.order[row],
    }));
}

/**
 * @param {any} db
 * @param {number} id
 */
export function getSticker(db, id) {
  const row = rowOf(db, 'sticker', id);
  if (row < 0) return null;
  return {
    row,
    id,
    emoji: db.sticker.emoji[row],
    label: db.sticker.label[row],
    color: db.sticker.color[row],
    kidId: db.sticker.kidId[row],
    order: db.sticker.order[row],
  };
}

/* ------------------------------------------------------------------ *
 * 配置（カレンダーに置かれたマグネット）
 * ------------------------------------------------------------------ */

/**
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 * @returns {number[]} 行インデックス（slot 順）
 */
function dayRows(db, kidId, day) {
  const list = db.index.byKidDay.get(dayKey(kidId, day));
  if (!list) return [];
  const t = db.place;
  return list.filter((row) => t.alive[row]).sort((a, b) => t.slot[a] - t.slot[b] || t.id[a] - t.id[b]);
}

/**
 * @param {any} db
 * @param {number} row
 */
function indexPlace(db, row) {
  const key = dayKey(db.place.kidId[row], db.place.day[row]);
  let list = db.index.byKidDay.get(key);
  if (!list) db.index.byKidDay.set(key, (list = []));
  if (!list.includes(row)) list.push(row);
}

/**
 * @param {any} db
 * @param {number} row
 * @param {number} kidId
 * @param {number} day
 */
function unindexPlace(db, row, kidId, day) {
  const key = dayKey(kidId, day);
  const list = db.index.byKidDay.get(key);
  if (!list) return;
  const at = list.indexOf(row);
  if (at >= 0) list.splice(at, 1);
  if (list.length === 0) db.index.byKidDay.delete(key);
}

/**
 * 1 日ぶんの slot を 0..n-1 に詰め直す。
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 */
export function reflowSlots(db, kidId, day) {
  const rows = dayRows(db, kidId, day);
  rows.forEach((row, i) => {
    db.place.slot[row] = i;
  });
  return rows.length;
}

/**
 * カレンダーに置く。
 * @param {any} db
 * @param {{kidId: number, day: number, stickerId: number, slot?: number, emoji?: string, label?: string, color?: number}} input
 * @returns {number} 新しい id（置けなければ 0）
 */
export function placeSticker(db, input) {
  const { kidId, day, stickerId } = input || {};
  if (!exists(db, 'kid', kidId)) return 0;
  if (!isValidDay(day)) return 0;
  if (!stickerVisibleTo(db, stickerId, kidId)) return 0;
  const existing = dayRows(db, kidId, day);
  if (existing.length >= MAX_PER_DAY) return 0;

  const row = allocRow(db, 'place');
  const id = db.nextId.place++;
  db.place.id[row] = id;
  db.place.kidId[row] = kidId;
  db.place.day[row] = day;
  db.place.stickerId[row] = stickerId;

  // 置いた瞬間の見た目を写し取る。あとで置き場のマグネットを直しても、
  // すでに置いたものは変わらない（カレンダーは記録なので勝手に変わってはいけない）。
  const source = rowOf(db, 'sticker', stickerId);
  db.place.emoji[row] = input.emoji !== undefined ? normalizeEmoji(input.emoji) : db.sticker.emoji[source];
  db.place.label[row] = input.label !== undefined ? normalizeLabel(input.label) : db.sticker.label[source];
  db.place.color[row] =
    input.color !== undefined ? clampColor(input.color) : db.sticker.color[source];

  db.index.byId.place.set(id, row);

  const wanted = input.slot;
  if (typeof wanted === 'number' && Number.isInteger(wanted) && wanted >= 0 && wanted < existing.length) {
    // 割り込み。後ろを 1 つずらす。
    for (const other of existing) {
      if (db.place.slot[other] >= wanted) db.place.slot[other] += 1;
    }
    db.place.slot[row] = wanted;
  } else {
    db.place.slot[row] = existing.length;
  }
  indexPlace(db, row);
  reflowSlots(db, kidId, day);
  touch(db);
  return id;
}

/**
 * 別の日（や別の子ども）へ動かす。
 * @param {any} db
 * @param {number} id
 * @param {{day?: number, kidId?: number, slot?: number}} target
 */
export function movePlacement(db, id, target) {
  const row = rowOf(db, 'place', id);
  if (row < 0) return false;
  const fromKid = db.place.kidId[row];
  const fromDay = db.place.day[row];
  const toKid = target.kidId ?? fromKid;
  const toDay = target.day ?? fromDay;
  if (!isValidDay(toDay)) return false;
  if (!exists(db, 'kid', toKid)) return false;
  if (!stickerVisibleTo(db, db.place.stickerId[row], toKid)) return false;

  const sameCell = toKid === fromKid && toDay === fromDay;
  if (!sameCell && dayRows(db, toKid, toDay).length >= MAX_PER_DAY) return false;

  if (!sameCell) {
    unindexPlace(db, row, fromKid, fromDay);
    db.place.kidId[row] = toKid;
    db.place.day[row] = toDay;
    indexPlace(db, row);
  }

  const rows = dayRows(db, toKid, toDay);
  const wanted = target.slot;
  if (typeof wanted === 'number' && Number.isInteger(wanted)) {
    const clamped = Math.max(0, Math.min(wanted, rows.length - 1));
    const others = rows.filter((r) => r !== row);
    others.splice(clamped, 0, row);
    others.forEach((r, i) => {
      db.place.slot[r] = i;
    });
  } else if (!sameCell) {
    db.place.slot[row] = rows.length - 1;
  }

  reflowSlots(db, toKid, toDay);
  if (!sameCell) reflowSlots(db, fromKid, fromDay);
  touch(db);
  return true;
}

/**
 * 同じ日の中で順番を変える。
 * @param {any} db
 * @param {number} id
 * @param {number} slot
 */
export function reorderPlacement(db, id, slot) {
  const row = rowOf(db, 'place', id);
  if (row < 0) return false;
  return movePlacement(db, id, { slot });
}

/**
 * @param {any} db
 * @param {number} id
 */
export function removePlacement(db, id) {
  const row = rowOf(db, 'place', id);
  if (row < 0) return false;
  const kidId = db.place.kidId[row];
  const day = db.place.day[row];
  unindexPlace(db, row, kidId, day);
  db.index.byId.place.delete(id);
  freeRow(db, 'place', row);
  reflowSlots(db, kidId, day);
  touch(db);
  return true;
}

/**
 * 1 日ぶんの配置（slot 順）。置いたときの絵文字・ラベル・色も一緒に返す。
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 * @returns {Array<{row:number,id:number,stickerId:number,slot:number,emoji:string,label:string,color:number,day:number,kidId:number}>}
 */
export function listPlacements(db, kidId, day) {
  const p = db.place;
  return dayRows(db, kidId, day).map((row) => ({
    row,
    id: p.id[row],
    kidId: p.kidId[row],
    day: p.day[row],
    stickerId: p.stickerId[row],
    slot: p.slot[row],
    // 見た目は置いたときの写しを使う（置き場の今の状態は見ない）
    emoji: p.emoji[row],
    label: p.label[row],
    color: p.color[row],
  }));
}

/**
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 */
export function countPlacements(db, kidId, day) {
  return dayRows(db, kidId, day).length;
}

/**
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 */
export function isDayFull(db, kidId, day) {
  return countPlacements(db, kidId, day) >= MAX_PER_DAY;
}

/**
 * @param {any} db
 * @param {number} id
 */
export function getPlacement(db, id) {
  const row = rowOf(db, 'place', id);
  if (row < 0) return null;
  return {
    row,
    id,
    kidId: db.place.kidId[row],
    day: db.place.day[row],
    stickerId: db.place.stickerId[row],
    slot: db.place.slot[row],
    emoji: db.place.emoji[row],
    label: db.place.label[row],
    color: db.place.color[row],
  };
}

/**
 * まとめて消す（ゴミ箱でえらんだ分）。
 * @param {any} db
 * @param {Iterable<number>} ids
 * @returns {number} 消せた数
 */
export function removePlacements(db, ids) {
  let removed = 0;
  for (const id of ids) {
    if (removePlacement(db, id)) removed += 1;
  }
  return removed;
}

/**
 * その日をまるごと空にする。
 * @param {any} db
 * @param {number} kidId
 * @param {number} day
 * @returns {number} 消した数
 */
export function clearDay(db, kidId, day) {
  const rows = dayRows(db, kidId, day);
  let n = 0;
  for (const row of rows) {
    if (removePlacement(db, db.place.id[row])) n += 1;
  }
  return n;
}

/**
 * 期間内で配置がある日を返す（月表示のドット用）。
 * @param {any} db
 * @param {number} kidId
 * @param {number} fromDay
 * @param {number} toDay
 * @returns {Map<number, number>} day → 個数
 */
export function countsByDay(db, kidId, fromDay, toDay) {
  const out = new Map();
  const p = db.place;
  for (let row = 0; row < p.len; row++) {
    if (!p.alive[row]) continue;
    if (p.kidId[row] !== kidId) continue;
    const day = p.day[row];
    if (day < fromDay || day > toDay) continue;
    out.set(day, (out.get(day) || 0) + 1);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 設定
 * ------------------------------------------------------------------ */

/**
 * @param {any} db
 * @param {number} weekStart 0=日曜 1=月曜
 */
export function setWeekStart(db, weekStart) {
  if (weekStart !== WEEK_START_SUNDAY && weekStart !== WEEK_START_MONDAY) return false;
  db.settings.weekStart = weekStart;
  touch(db);
  return true;
}

/**
 * @param {any} db
 * @param {boolean} show
 */
export function setShowLabels(db, show) {
  db.settings.showLabels = !!show;
  touch(db);
  return true;
}

/**
 * 画面全体のテーマを変える。
 * @param {any} db
 * @param {string} themeId
 */
export function setTheme(db, themeId) {
  if (!isThemeId(themeId)) return false;
  db.settings.theme = themeId;
  touch(db);
  return true;
}

/**
 * 週表示 / 月表示のどちらを開いているか。次に開いたときも同じ画面から始める。
 * @param {any} db
 * @param {'week'|'month'} mode
 */
export function setViewMode(db, mode) {
  if (!VIEW_MODES.includes(mode)) return false;
  db.settings.viewMode = mode;
  touch(db);
  return true;
}

/**
 * 置き場で選んでいるマグネット。0 で選択なし。
 * @param {any} db
 * @param {number} stickerId
 */
export function setSelectedSticker(db, stickerId) {
  const id = Number(stickerId) || 0;
  if (id !== 0 && !exists(db, 'sticker', id)) return false;
  db.settings.selectedStickerId = id;
  touch(db);
  return true;
}

/**
 * 選択中のマグネット。消されていたら 0 を返す。
 * @param {any} db
 */
export function selectedStickerId(db) {
  const id = db.settings.selectedStickerId;
  return id && exists(db, 'sticker', id) ? id : 0;
}

/**
 * 最後に使った色を覚えておく（次に作るマグネットの既定色）。
 * @param {any} db
 * @param {number} color
 */
export function setLastColor(db, color) {
  if (validateColor(color) < 0) return false;
  db.settings.lastColor = color;
  touch(db);
  return true;
}

/**
 * @param {any} db
 * @param {string} title
 */
export function setBoardTitle(db, title) {
  const normalized = typeof title === 'string' ? truncateGraphemes(title.trim(), 16) : '';
  if (normalized === '') return false;
  db.settings.boardTitle = normalized;
  touch(db);
  return true;
}

/* ------------------------------------------------------------------ *
 * 初期データ
 * ------------------------------------------------------------------ */

/** 写真のボードを再現した初期セット */
export const DEFAULT_STICKERS = [
  { emoji: '🏫', label: 'ようちえん', color: 4 },
  { emoji: '🎹', label: 'ピアノ', color: 9 },
  { emoji: '🏥', label: 'びょういん', color: 0 },
  { emoji: '🌈', label: 'おでかけ', color: 7 },
  { emoji: '🤸', label: 'たいそう', color: 3 },
  { emoji: '🏊', label: 'スイミング', color: 6 },
  { emoji: '📚', label: 'としょかん', color: 11 },
  { emoji: '🎨', label: 'えのきょうしつ', color: 1 },
  { emoji: '⚽', label: 'サッカー', color: 5 },
  { emoji: '😴', label: 'おやすみ', color: 10 },
];

/**
 * 初回起動用の DB。
 * @param {{kidName?: string}} [options]
 */
export function createDefaultDb(options = {}) {
  const db = createDb();
  addKid(db, { name: options.kidName || 'こども', color: 0 });
  for (const sticker of DEFAULT_STICKERS) addSticker(db, { ...sticker, kidId: ALL_KIDS });
  db.rev = 0;
  return db;
}

/* ------------------------------------------------------------------ *
 * 不変条件チェック（テストと開発時の自己診断）
 * ------------------------------------------------------------------ */

/**
 * SoA の整合性を検査する。問題があれば説明文の配列を返す（空なら健全）。
 * @param {any} db
 * @returns {string[]}
 */
export function checkInvariants(db) {
  const problems = [];

  for (const name of TABLE_NAMES) {
    const table = db[name];
    const spec = TABLE_SPECS[name];
    if (table.len > table.cap) problems.push(`${name}: len(${table.len}) > cap(${table.cap})`);
    for (const [col, type] of Object.entries(spec)) {
      const arr = table[col];
      if (!arr) {
        problems.push(`${name}.${col}: 列が無い`);
        continue;
      }
      if (arr.length !== table.cap) {
        problems.push(`${name}.${col}: 長さ ${arr.length} が cap ${table.cap} と違う`);
      }
      if (type === 'i32' && !(arr instanceof Int32Array)) problems.push(`${name}.${col}: Int32Array でない`);
      if (type === 'u8' && !(arr instanceof Uint8Array)) problems.push(`${name}.${col}: Uint8Array でない`);
      if (type === 'str' && !Array.isArray(arr)) problems.push(`${name}.${col}: 文字列配列でない`);
    }

    let alive = 0;
    const seenIds = new Set();
    for (let row = 0; row < table.len; row++) {
      if (!table.alive[row]) continue;
      alive += 1;
      const id = table.id[row];
      if (id <= 0) problems.push(`${name}[${row}]: id が ${id}`);
      if (seenIds.has(id)) problems.push(`${name}: id ${id} が重複`);
      seenIds.add(id);
      if (id >= db.nextId[name]) problems.push(`${name}: id ${id} が nextId ${db.nextId[name]} 以上`);
    }
    if (alive !== table.count) problems.push(`${name}: count ${table.count} だが生存行は ${alive}`);

    const free = db.free[name];
    for (const row of free) {
      if (row < 0 || row >= table.len) problems.push(`${name}: フリーリストの行 ${row} が範囲外`);
      else if (table.alive[row]) problems.push(`${name}: フリーリストに生存行 ${row} が混ざっている`);
    }
    if (new Set(free).size !== free.length) problems.push(`${name}: フリーリストに重複がある`);

    // id インデックスの整合
    const idIndex = db.index.byId[name];
    for (const row of liveRows(db, name)) {
      const mapped = idIndex.get(table.id[row]);
      if (mapped !== row) problems.push(`${name}: id ${table.id[row]} のインデックスが ${mapped}（期待 ${row}）`);
    }
  }

  // order の連番性（0..n-1 である必要はないが、重複は不可）
  for (const name of ['kid', 'sticker']) {
    const table = db[name];
    const orders = liveRows(db, name).map((row) => table.order[row]);
    if (new Set(orders).size !== orders.length) problems.push(`${name}: order が重複している`);
  }

  // 参照整合
  for (const row of liveRows(db, 'sticker')) {
    const owner = db.sticker.kidId[row];
    if (owner !== ALL_KIDS && !exists(db, 'kid', owner)) {
      problems.push(`sticker ${db.sticker.id[row]}: 居ない子ども ${owner} を指している`);
    }
    if (db.sticker.emoji[row] === '') problems.push(`sticker ${db.sticker.id[row]}: 絵文字が空`);
  }
  for (const row of liveRows(db, 'place')) {
    const id = db.place.id[row];
    if (!exists(db, 'kid', db.place.kidId[row])) problems.push(`place ${id}: 居ない子ども`);
    if (!exists(db, 'sticker', db.place.stickerId[row])) problems.push(`place ${id}: 無いオブジェクト`);
    else if (!stickerVisibleTo(db, db.place.stickerId[row], db.place.kidId[row])) {
      problems.push(`place ${id}: その子に見えないオブジェクトが置かれている`);
    }
    // 見た目の写しが欠けていると空の丸が出てしまう
    if (db.place.emoji[row] === '') problems.push(`place ${id}: 絵文字の写しが空`);
    if (validateColor(db.place.color[row]) < 0) problems.push(`place ${id}: 色の写しが不正`);
  }

  // (kidId, day) インデックスと配列の一致
  const expected = new Map();
  for (const row of liveRows(db, 'place')) {
    const key = dayKey(db.place.kidId[row], db.place.day[row]);
    if (!expected.has(key)) expected.set(key, []);
    expected.get(key).push(row);
  }
  for (const [key, rows] of expected) {
    const actual = db.index.byKidDay.get(key);
    if (!actual) {
      problems.push(`byKidDay: ${key} が無い`);
      continue;
    }
    const a = [...rows].sort((x, y) => x - y).join(',');
    const b = [...actual].filter((r) => db.place.alive[r]).sort((x, y) => x - y).join(',');
    if (a !== b) problems.push(`byKidDay[${key}]: ${b} だが期待は ${a}`);
  }
  for (const [key, rows] of db.index.byKidDay) {
    if (rows.length === 0) problems.push(`byKidDay[${key}]: 空の配列が残っている`);
    if (!expected.has(key) && rows.some((r) => db.place.alive[r])) {
      problems.push(`byKidDay[${key}]: 余分なエントリ`);
    }
  }

  // slot が 0..n-1 の連番になっているか
  for (const [key, rows] of expected) {
    const slots = rows.map((row) => db.place.slot[row]).sort((a, b) => a - b);
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] !== i) {
        problems.push(`slot[${key}]: ${slots.join(',')} は 0..${slots.length - 1} の連番でない`);
        break;
      }
    }
  }

  // 設定
  const ws = db.settings.weekStart;
  if (ws !== WEEK_START_SUNDAY && ws !== WEEK_START_MONDAY) problems.push(`settings.weekStart が ${ws}`);
  if (db.settings.activeKidId !== 0 && !exists(db, 'kid', db.settings.activeKidId)) {
    problems.push(`settings.activeKidId ${db.settings.activeKidId} は居ない`);
  }
  if (!isThemeId(db.settings.theme)) problems.push(`settings.theme が ${db.settings.theme}`);
  if (!VIEW_MODES.includes(db.settings.viewMode)) problems.push(`settings.viewMode が ${db.settings.viewMode}`);
  if (db.settings.selectedStickerId !== 0 && !exists(db, 'sticker', db.settings.selectedStickerId)) {
    problems.push(`settings.selectedStickerId ${db.settings.selectedStickerId} は無い`);
  }
  if (validateColor(db.settings.lastColor) < 0) problems.push(`settings.lastColor が ${db.settings.lastColor}`);

  return problems;
}

/** 曜日を再エクスポート（UI から date.js を二重に読まないため） */
export { weekdayOf };
