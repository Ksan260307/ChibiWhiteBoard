/**
 * localStorage への保存と読み込み。
 *
 * - 保存はデバウンス（既定 400ms）。連続操作でも書き込みは 1 回。
 * - 中身は crypto.js で暗号化する。localStorage には暗号文しか入らない。
 * - 読めなかったときは**絶対に消さない**。`chibi-board/state.broken.<日時>`
 *   に退避してから、空のボードで起動する。
 *
 * 副作用（ストレージ・時計・タイマー）はすべて注入できる。テストは偽物を渡す。
 */

import { createCipher } from './crypto.js';
import { createDefaultDb } from './soa.js';
import { fromJSON, realWarnings, stringify } from './serialize.js';

export const STATE_KEY = 'chibi-board/state';
export const BROKEN_PREFIX = 'chibi-board/state.broken.';
/**
 * テーマ id だけは平文でも持っておく。
 * 復号を待たずに配色を当てられるので、起動時に白い画面がチラつかない。
 * （秘密ではない情報なので暗号化しない）
 */
export const THEME_KEY = 'chibi-board/theme';
export const SAVE_DEBOUNCE_MS = 400;

/**
 * localStorage と同じ形のメモリ実装。
 * テスト用と、localStorage が使えない環境のフォールバック用。
 * @param {{quota?: number}} [options] quota を超える setItem は QuotaExceededError を投げる
 */
export function createMemoryStorage(options = {}) {
  const map = new Map();
  const quota = options.quota ?? Infinity;
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(String(k)) ? map.get(String(k)) : null;
    },
    setItem(k, v) {
      const next = new Map(map);
      next.set(String(k), String(v));
      let total = 0;
      for (const [key, value] of next) total += key.length + value.length;
      if (total > quota) {
        const error = new Error('容量が足りません');
        error.name = 'QuotaExceededError';
        throw error;
      }
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(String(k));
    },
    clear() {
      map.clear();
    },
    /** テスト用 */
    _map: map,
  };
}

/**
 * localStorage が触れるか確かめる。Safari のプライベートモードでは投げることがある。
 */
export function probeLocalStorage() {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return null;
    const probe = '__chibi_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch (error) {
    return null;
  }
}

function isQuotaError(error) {
  if (!error) return false;
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error.code === 22 ||
    error.code === 1014
  );
}

/**
 * @typedef {object} LoadResult
 * @property {any} db
 * @property {'new'|'loaded'|'recovered'} status
 * @property {string[]} warnings
 * @property {'encrypted'|'plain'} mode
 * @property {string|null} message ユーザーに見せる一言（無ければ null）
 * @property {string|null} brokenKey 退避先のキー（退避したときだけ）
 */

/**
 * 永続化オブジェクトを作る。
 *
 * @param {object} [options]
 * @param {Storage|ReturnType<typeof createMemoryStorage>} [options.storage]
 * @param {any} [options.cipher] crypto.js の createCipher() の戻り値、またはそれを返す関数
 * @param {any} [options.keyStore]
 * @param {() => number} [options.now]
 * @param {number} [options.debounceMs]
 * @param {(fn: () => void, ms: number) => any} [options.setTimeout]
 * @param {(handle: any) => void} [options.clearTimeout]
 * @param {(error: Error) => void} [options.onError]
 * @param {string} [options.key]
 */
export function createPersistence(options = {}) {
  const storage = options.storage || probeLocalStorage() || createMemoryStorage();
  const now = options.now || (() => Date.now());
  const debounceMs = options.debounceMs ?? SAVE_DEBOUNCE_MS;
  const setTimer = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimeout || ((handle) => clearTimeout(handle));
  const stateKey = options.key || STATE_KEY;
  const onError = options.onError || (() => {});

  /** @type {Promise<any>|null} */
  let cipherPromise = null;
  /** @type {any} */
  let timer = null;
  /** @type {any} */
  let pendingDb = null;
  let chain = Promise.resolve();

  const stats = { writes: 0, saves: 0, failures: 0 };
  /** @type {Error|null} */
  let lastError = null;
  /** @type {'encrypted'|'plain'|'unknown'} */
  let mode = 'unknown';

  function getCipher() {
    if (!cipherPromise) {
      const provided = options.cipher;
      cipherPromise = Promise.resolve(
        typeof provided === 'function'
          ? provided()
          : provided || createCipher({ keyStore: options.keyStore })
      ).then((cipher) => {
        mode = cipher.mode;
        return cipher;
      });
    }
    return cipherPromise;
  }

  function readRaw() {
    try {
      return storage.getItem(stateKey);
    } catch (error) {
      lastError = error;
      onError(error);
      return null;
    }
  }

  /**
   * 壊れたデータを退避する。元のキーはそのまま残す（次の保存で上書きされる）。
   * @param {string} raw
   */
  function stash(raw) {
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
    const brokenKey = `${BROKEN_PREFIX}${stamp}`;
    try {
      storage.setItem(brokenKey, raw);
      return brokenKey;
    } catch (error) {
      lastError = error;
      onError(error);
      return null;
    }
  }

  /**
   * @returns {Promise<LoadResult>}
   */
  async function load() {
    const cipher = await getCipher();
    const raw = readRaw();
    const base = { warnings: /** @type {string[]} */ ([]), mode: cipher.mode, brokenKey: null };

    if (raw === null || raw === '') {
      return {
        ...base,
        db: createDefaultDb(),
        status: 'new',
        message: cipher.mode === 'plain' ? cipher.reason || null : null,
      };
    }

    let text;
    try {
      text = await cipher.decrypt(raw);
    } catch (error) {
      const brokenKey = stash(raw);
      return {
        ...base,
        db: createDefaultDb(),
        status: 'recovered',
        brokenKey,
        message: `保存データを復号できませんでした。${
          brokenKey ? '元データは退避したので消えていません。' : ''
        }`,
      };
    }

    const warnings = [];
    try {
      const db = fromJSON(text, warnings);
      // 「古い形式から持ち上げた」は成功なので、お知らせには出さない
      const dropped = realWarnings(warnings);
      return {
        ...base,
        db,
        status: 'loaded',
        warnings,
        message: dropped.length ? `一部のデータを読み飛ばしました（${dropped.length}件）` : null,
      };
    } catch (error) {
      const brokenKey = stash(raw);
      return {
        ...base,
        db: createDefaultDb(),
        status: 'recovered',
        brokenKey,
        message: `保存データが壊れていました: ${error.message}${
          brokenKey ? '（元データは退避済み）' : ''
        }`,
      };
    }
  }

  /**
   * すぐ保存する。
   * @param {any} db
   * @returns {Promise<boolean>}
   */
  function saveNow(db) {
    cancel();
    return enqueue(db);
  }

  /**
   * @param {any} db
   */
  function enqueue(db) {
    chain = chain.then(() => write(db));
    return chain;
  }

  /**
   * @param {any} db
   * @returns {Promise<boolean>}
   */
  async function write(db) {
    stats.saves += 1;
    try {
      const cipher = await getCipher();
      const payload = await cipher.encrypt(stringify(db));
      storage.setItem(stateKey, payload);
      // 起動時の配色チラつき防止用の控え。失敗しても本体の保存は成功扱い。
      try {
        storage.setItem(THEME_KEY, String(db.settings.theme || ''));
      } catch (error) {
        /* 容量がなければ諦める */
      }
      stats.writes += 1;
      lastError = null;
      return true;
    } catch (error) {
      stats.failures += 1;
      lastError = error;
      if (isQuotaError(error)) {
        onError(new Error('端末の保存領域がいっぱいです。設定から古いデータを整理してください。'));
      } else {
        onError(error);
      }
      return false;
    }
  }

  /**
   * デバウンス付きで保存する。
   * @param {any} db
   */
  function scheduleSave(db) {
    pendingDb = db;
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      const target = pendingDb;
      pendingDb = null;
      if (target) enqueue(target);
    }, debounceMs);
  }

  /** 予約されている保存を取り消す（保存はしない） */
  function cancel() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    pendingDb = null;
  }

  /** 予約されている保存を今すぐ実行し、書き込み完了まで待つ */
  function flush() {
    const target = pendingDb;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    pendingDb = null;
    if (target) enqueue(target);
    return chain;
  }

  /**
   * 保存データを消す。鍵も消すので、退避データも復号できなくなる点に注意。
   * @param {{includeBroken?: boolean, includeKey?: boolean}} [opts]
   */
  async function clearAll(opts = {}) {
    cancel();
    try {
      storage.removeItem(stateKey);
      storage.removeItem(THEME_KEY);
      if (opts.includeBroken) {
        for (const key of listBrokenKeys(storage)) storage.removeItem(key);
      }
      if (opts.includeKey) {
        const cipher = await getCipher();
        await cipher.clearKey();
        cipherPromise = null;
      }
      return true;
    } catch (error) {
      lastError = error;
      onError(error);
      return false;
    }
  }

  return {
    load,
    saveNow,
    scheduleSave,
    flush,
    cancel,
    clearAll,
    stats,
    get lastError() {
      return lastError;
    },
    get mode() {
      return mode;
    },
    get hasPending() {
      return pendingDb !== null;
    },
    storage,
  };
}

/**
 * 復号を待たずに読める、平文で控えてあるテーマ id。
 * @param {Storage|ReturnType<typeof createMemoryStorage>} [storage]
 * @returns {string|null}
 */
export function readCachedTheme(storage) {
  const store = storage || probeLocalStorage();
  if (!store) return null;
  try {
    const value = store.getItem(THEME_KEY);
    return value ? value : null;
  } catch (error) {
    return null;
  }
}

/**
 * ほかのウィンドウ / タブがデータを書き換えたら知らせる。
 *
 * localStorage の `storage` イベントは「別のウィンドウが書いたとき」だけ飛ぶので、
 * 自分の保存でループすることはない。iPad で 2 つ開いても内容がずれない。
 *
 * @param {{key?: string, target?: EventTarget, onChange: (event: any) => void}} options
 * @returns {() => void} 解除する関数
 */
export function watchExternalChanges(options) {
  const key = options.key || STATE_KEY;
  const target = options.target || window;
  const handler = (event) => {
    // key === null は storage.clear() されたとき
    if (event.key !== null && event.key !== undefined && event.key !== key) return;
    options.onChange(event);
  };
  target.addEventListener('storage', handler);
  return () => target.removeEventListener('storage', handler);
}

/**
 * 退避された壊れデータのキー一覧（新しい順）。
 * @param {Storage|ReturnType<typeof createMemoryStorage>} storage
 * @returns {string[]}
 */
export function listBrokenKeys(storage) {
  const out = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && key.startsWith(BROKEN_PREFIX)) out.push(key);
  }
  return out.sort().reverse();
}
