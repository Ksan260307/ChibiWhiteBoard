/**
 * SoA ⇄ 列指向 JSON の変換。
 *
 * 保存形式も SoA のまま（列 = 配列）。生存行だけを詰め直して書き出すので、
 * 読み込み直後はフリーリストが空・行インデックスが連続になる。
 *
 *   {
 *     "v": 1,
 *     "settings": { ... },
 *     "nextId": { "kid": 2, "sticker": 11, "place": 4 },
 *     "kid":   { "n": 1, "id": [1], "name": ["こども"], "color": [0], "order": [0] },
 *     "place": { "n": 2, "id": [1,2], "kidId": [1,1], "day": [20618,20619], ... }
 *   }
 *
 * 構造がおかしい（列の長さが違う等）ときは SerializeError を投げる。
 * 参照が壊れている（居ない子どもを指す配置など）ときは、その行だけ捨てて
 * warnings に理由を残し、残りを読み込む。データ全損よりマシなので。
 */

import {
  ALL_KIDS,
  DEFAULT_THEME,
  MAX_PER_DAY,
  PALETTE_SIZE,
  PLACE_SNAPSHOT_COLS,
  SCHEMA_VERSION,
  TABLE_NAMES,
  TABLE_SPECS,
  VIEW_MODES,
  VIEW_WEEK,
  WEEK_START_MONDAY,
  WEEK_START_SUNDAY,
  allocRow,
  compactOrder,
  createDb,
  dayKey,
  isThemeId,
  normalizeEmoji,
  normalizeKidName,
  normalizeLabel,
  rebuildIndex,
  reflowSlots,
} from './soa.js';

export class SerializeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SerializeError';
  }
}

/**
 * 「古い形式から持ち上げた」という覚え書きに付ける印。
 *
 * 行を捨てた警告と混ぜると「読み飛ばしました」と誤って伝わるので、
 * 受け取る側（persist.js）がこの印で見分けられるようにしておく。
 */
export const MIGRATION_NOTE = 'migrated:';

/**
 * 実際に行を捨てた警告だけを取り出す。
 * @param {string[]} warnings
 */
export function realWarnings(warnings) {
  return warnings.filter((text) => !String(text).startsWith(MIGRATION_NOTE));
}

/** alive は保存しない（生存行だけを書くので常に 1） */
function persistedCols(name) {
  return Object.keys(TABLE_SPECS[name]).filter((col) => col !== 'alive');
}

/**
 * SoA → プレーンオブジェクト（JSON.stringify できる形）
 * @param {any} db
 */
export function toJSON(db) {
  /** @type {any} */
  const out = {
    v: SCHEMA_VERSION,
    settings: {
      weekStart: db.settings.weekStart,
      activeKidId: db.settings.activeKidId,
      boardTitle: db.settings.boardTitle,
      showLabels: !!db.settings.showLabels,
      theme: db.settings.theme,
      viewMode: db.settings.viewMode,
      selectedStickerId: db.settings.selectedStickerId,
      lastColor: db.settings.lastColor,
    },
    nextId: { kid: db.nextId.kid, sticker: db.nextId.sticker, place: db.nextId.place },
  };

  for (const name of TABLE_NAMES) {
    const table = db[name];
    const spec = TABLE_SPECS[name];
    const cols = persistedCols(name);
    /** @type {any} */
    const bucket = { n: 0 };
    for (const col of cols) bucket[col] = [];
    for (let row = 0; row < table.len; row++) {
      if (!table.alive[row]) continue;
      for (const col of cols) {
        bucket[col].push(spec[col] === 'str' ? String(table[col][row]) : table[col][row]);
      }
      bucket.n += 1;
    }
    out[name] = bucket;
  }
  return out;
}

/** JSON 文字列に */
export function stringify(db) {
  return JSON.stringify(toJSON(db));
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

/**
 * テーブル 1 つ分の構造検査。
 * @param {any} raw
 * @param {'kid'|'sticker'|'place'} name
 */
function checkTable(raw, name) {
  if (!isPlainObject(raw)) throw new SerializeError(`${name}: テーブルがありません`);
  const n = raw.n;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) {
    throw new SerializeError(`${name}.n が不正です: ${JSON.stringify(n)}`);
  }
  for (const col of persistedCols(name)) {
    const arr = raw[col];
    if (!Array.isArray(arr)) throw new SerializeError(`${name}.${col} が配列ではありません`);
    if (arr.length !== n) {
      throw new SerializeError(`${name}.${col} の長さ ${arr.length} が n=${n} と一致しません`);
    }
  }
  return n;
}

/**
 * 未来のバージョンは読めない。過去のバージョンはここで今の形に持ち上げる。
 * @param {any} raw
 * @param {string[]} warnings
 */
function migrate(raw, warnings) {
  const version = raw.v === undefined ? 0 : toInt(raw.v);
  if (version > SCHEMA_VERSION) {
    throw new SerializeError(
      `新しいバージョンのデータです（v${version}）。アプリを更新してください。`
    );
  }
  if (version < SCHEMA_VERSION) {
    warnings.push(`${MIGRATION_NOTE} 古い形式(v${version})から読み込みました`);
    if (version < 2) upgradePlaceSnapshot(raw);
    // v3 で done 列を廃止。余分な列は checkTable が無視するので、消す作業は要らない。
  }
  return raw;
}

/**
 * v1 → v2: place に「置いたときの見た目」の列が無いので、
 * その時点で参照していた sticker の値を写して埋める。
 *
 * v1 では見た目は常に sticker 由来だったので、これで見え方は変わらない。
 * @param {any} raw
 */
function upgradePlaceSnapshot(raw) {
  const place = raw.place;
  if (!isPlainObject(place)) return;
  const n = toInt(place.n);
  const stickers = isPlainObject(raw.sticker) ? raw.sticker : { n: 0, id: [], emoji: [], label: [], color: [] };

  /** @type {Map<number, {emoji: string, label: string, color: number}>} */
  const look = new Map();
  const stickerN = toInt(stickers.n);
  for (let i = 0; i < stickerN; i++) {
    look.set(toInt((stickers.id || [])[i]), {
      emoji: String((stickers.emoji || [])[i] ?? ''),
      label: String((stickers.label || [])[i] ?? ''),
      color: toInt((stickers.color || [])[i]),
    });
  }

  for (const col of PLACE_SNAPSHOT_COLS) {
    if (Array.isArray(place[col])) continue; // すでにある（部分的に新しい形式）
    place[col] = new Array(n);
    for (let i = 0; i < n; i++) {
      const source = look.get(toInt((place.stickerId || [])[i]));
      place[col][i] = source ? source[col] : col === 'color' ? 0 : '';
    }
  }
}

/**
 * 列指向 JSON → SoA
 * @param {any} raw
 * @param {string[]} [warnings] 捨てた行の理由がここに入る
 * @returns {any} db
 */
export function fromJSON(raw, warnings = []) {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      throw new SerializeError(`JSON として読めません: ${error.message}`);
    }
  }
  if (!isPlainObject(raw)) throw new SerializeError('オブジェクトではありません');
  migrate(raw, warnings);

  const kidRaw = raw.kid ?? { n: 0, id: [], name: [], color: [], order: [] };
  const stickerRaw = raw.sticker ?? { n: 0, id: [], emoji: [], label: [], color: [], kidId: [], order: [] };
  const placeRaw =
    raw.place ??
    { n: 0, id: [], kidId: [], day: [], stickerId: [], slot: [], emoji: [], label: [], color: [] };

  const kidN = checkTable(kidRaw, 'kid');
  const stickerN = checkTable(stickerRaw, 'sticker');
  const placeN = checkTable(placeRaw, 'place');

  const db = createDb();

  /* --- 子ども --- */
  const kidIds = new Set();
  for (let i = 0; i < kidN; i++) {
    const id = toInt(kidRaw.id[i]);
    if (id <= 0) {
      warnings.push(`kid[${i}]: id が不正なので捨てました`);
      continue;
    }
    if (kidIds.has(id)) {
      warnings.push(`kid[${i}]: id ${id} が重複しているので捨てました`);
      continue;
    }
    kidIds.add(id);
    const row = allocRow(db, 'kid');
    db.kid.id[row] = id;
    db.kid.name[row] = normalizeKidName(kidRaw.name[i]) || `こども${db.kid.count}`;
    db.kid.color[row] = clampIndex(kidRaw.color[i]);
    db.kid.order[row] = toInt(kidRaw.order[i]);
  }

  /* --- オブジェクト --- */
  const stickerIds = new Set();
  /** @type {Map<number, number>} stickerId → 持ち主の kidId */
  const stickerOwner = new Map();
  /** @type {Map<number, {emoji: string, color: number}>} 見た目の写しが欠けていたときの補完用 */
  const stickerLook = new Map();
  for (let i = 0; i < stickerN; i++) {
    const id = toInt(stickerRaw.id[i]);
    if (id <= 0 || stickerIds.has(id)) {
      warnings.push(`sticker[${i}]: id が不正/重複のため捨てました`);
      continue;
    }
    const emoji = normalizeEmoji(stickerRaw.emoji[i]);
    if (emoji === '') {
      warnings.push(`sticker[${i}]: 絵文字が空のため捨てました`);
      continue;
    }
    let kidId = toInt(stickerRaw.kidId[i]);
    if (kidId !== ALL_KIDS && !kidIds.has(kidId)) {
      warnings.push(`sticker[${i}]: 居ない子ども ${kidId} を指していたので「みんな」にしました`);
      kidId = ALL_KIDS;
    }
    stickerIds.add(id);
    stickerOwner.set(id, kidId);
    stickerLook.set(id, { emoji, color: clampIndex(stickerRaw.color[i]) });
    const row = allocRow(db, 'sticker');
    db.sticker.id[row] = id;
    db.sticker.emoji[row] = emoji;
    db.sticker.label[row] = normalizeLabel(stickerRaw.label[i]);
    db.sticker.color[row] = clampIndex(stickerRaw.color[i]);
    db.sticker.kidId[row] = kidId;
    db.sticker.order[row] = toInt(stickerRaw.order[i]);
  }

  /* --- 配置 --- */
  const placeIds = new Set();
  /** @type {Map<string, number>} 1 日あたりの個数 */
  const perDay = new Map();
  for (let i = 0; i < placeN; i++) {
    const id = toInt(placeRaw.id[i]);
    if (id <= 0 || placeIds.has(id)) {
      warnings.push(`place[${i}]: id が不正/重複のため捨てました`);
      continue;
    }
    const kidId = toInt(placeRaw.kidId[i]);
    const stickerId = toInt(placeRaw.stickerId[i]);
    if (!kidIds.has(kidId)) {
      warnings.push(`place[${i}]: 居ない子ども ${kidId} の予定なので捨てました`);
      continue;
    }
    if (!stickerIds.has(stickerId)) {
      warnings.push(`place[${i}]: 無いオブジェクト ${stickerId} の予定なので捨てました`);
      continue;
    }
    const owner = stickerOwner.get(stickerId);
    if (owner !== ALL_KIDS && owner !== kidId) {
      warnings.push(`place[${i}]: その子に見えないオブジェクトなので捨てました`);
      continue;
    }
    const day = toInt(placeRaw.day[i]);
    const key = dayKey(kidId, day);
    const used = perDay.get(key) || 0;
    if (used >= MAX_PER_DAY) {
      warnings.push(`place[${i}]: 1日の上限 ${MAX_PER_DAY} を超えたので捨てました`);
      continue;
    }
    // 見た目の写しが欠けていたら、いまの sticker から補う（空の丸を出さない）
    const snapshotEmoji = normalizeEmoji(placeRaw.emoji[i]) || stickerLook.get(stickerId).emoji;
    if (snapshotEmoji === '') {
      warnings.push(`place[${i}]: 絵文字が分からないので捨てました`);
      continue;
    }

    perDay.set(key, used + 1);
    placeIds.add(id);
    const row = allocRow(db, 'place');
    db.place.id[row] = id;
    db.place.kidId[row] = kidId;
    db.place.day[row] = day;
    db.place.stickerId[row] = stickerId;
    db.place.slot[row] = toInt(placeRaw.slot[i]);
    db.place.emoji[row] = snapshotEmoji;
    db.place.label[row] = normalizeLabel(placeRaw.label[i]);
    db.place.color[row] = clampIndex(
      placeRaw.color[i] === undefined ? stickerLook.get(stickerId).color : placeRaw.color[i]
    );
  }

  rebuildIndex(db);

  /* --- 並びと採番の整合 --- */
  compactOrder(db, 'kid');
  compactOrder(db, 'sticker');
  for (const key of [...db.index.byKidDay.keys()]) {
    const [kidId, day] = key.split(':').map(Number);
    reflowSlots(db, kidId, day);
  }

  db.nextId = {
    kid: nextIdFor(raw.nextId && raw.nextId.kid, kidIds),
    sticker: nextIdFor(raw.nextId && raw.nextId.sticker, stickerIds),
    place: nextIdFor(raw.nextId && raw.nextId.place, placeIds),
  };

  /* --- 設定 --- */
  const settings = isPlainObject(raw.settings) ? raw.settings : {};
  // 未指定(undefined)と 0（日曜はじまり）を混同しないこと
  const weekStart = settings.weekStart === undefined ? WEEK_START_MONDAY : toInt(settings.weekStart);
  db.settings.weekStart =
    weekStart === WEEK_START_SUNDAY || weekStart === WEEK_START_MONDAY ? weekStart : WEEK_START_MONDAY;
  const active = toInt(settings.activeKidId);
  db.settings.activeKidId = kidIds.has(active) ? active : firstKidId(db);
  db.settings.boardTitle =
    typeof settings.boardTitle === 'string' && settings.boardTitle.trim() !== ''
      ? settings.boardTitle.trim().slice(0, 16)
      : 'こんしゅうのよてい';
  db.settings.showLabels = settings.showLabels === undefined ? true : !!settings.showLabels;
  db.settings.theme = isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME;
  db.settings.viewMode = VIEW_MODES.includes(settings.viewMode) ? settings.viewMode : VIEW_WEEK;
  const selected = toInt(settings.selectedStickerId);
  db.settings.selectedStickerId = stickerIds.has(selected) ? selected : 0;
  db.settings.lastColor = clampIndex(settings.lastColor);

  db.rev = 0;
  return db;
}

/**
 * 保存されていた nextId が小さすぎると id が衝突するので、必ず max(id)+1 以上にする。
 * @param {unknown} stored
 * @param {Set<number>} ids
 */
function nextIdFor(stored, ids) {
  let max = 0;
  for (const id of ids) if (id > max) max = id;
  const wanted = toInt(stored);
  return Math.max(wanted, max + 1, 1);
}

function firstKidId(db) {
  for (let row = 0; row < db.kid.len; row++) if (db.kid.alive[row]) return db.kid.id[row];
  return 0;
}

function clampIndex(value) {
  const n = toInt(value);
  if (n < 0) return 0;
  if (n >= PALETTE_SIZE) return PALETTE_SIZE - 1;
  return n;
}

/**
 * DB の複製（保存形式を経由するので、フリーリストは畳まれる）。
 * @param {any} db
 */
export function cloneDb(db) {
  return fromJSON(toJSON(db));
}
