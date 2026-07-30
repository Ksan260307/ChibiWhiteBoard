/**
 * ローカル保存の暗号化。
 *
 * 方式:
 *   - AES-GCM 256bit。鍵は WebCrypto で生成し、**extractable: false** にする。
 *   - 鍵は CryptoKey オブジェクトのまま IndexedDB に置く（構造化クローンで保存できる）。
 *     取り出し不可なので、鍵のバイト列はどこにも現れない。
 *   - localStorage には暗号文だけを "v1.<iv>.<ct>" の形で入れる。
 *
 * 限界（README にも明記）:
 *   同一オリジンの JavaScript からは復号できる。これは端末を覗かれたときに
 *   平文が読まれるのを防ぐための暗号化であり、端末を渡した相手からデータを
 *   守るものではない。
 */

export const KEY_DB_NAME = 'chibi-board-key';
export const KEY_STORE_NAME = 'keys';
export const KEY_RECORD_ID = 'dataKey';

export const CIPHER_PREFIX = 'v1.';
export const PLAIN_PREFIX = 'p1.';

export class CryptoError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CryptoError';
  }
}

/** WebCrypto の subtle が使えるか（file:// や古い環境では使えない） */
export function hasWebCrypto() {
  return (
    typeof crypto !== 'undefined' &&
    !!crypto.subtle &&
    typeof crypto.subtle.generateKey === 'function' &&
    typeof crypto.getRandomValues === 'function'
  );
}

/** IndexedDB が使えるか */
export function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

/* ------------------------------------------------------------------ *
 * Base64
 * ------------------------------------------------------------------ */

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toBase64(bytes) {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(text);
}

/**
 * @param {string} text
 * @returns {Uint8Array}
 */
export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/* ------------------------------------------------------------------ *
 * 鍵の保管
 * ------------------------------------------------------------------ */

/**
 * @typedef {object} KeyStore
 * @property {() => Promise<CryptoKey|null>} get
 * @property {(key: CryptoKey) => Promise<void>} set
 * @property {() => Promise<void>} clear
 */

/**
 * IndexedDB を開く。
 * @returns {Promise<IDBDatabase>}
 */
function openKeyDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const idb = request.result;
      if (!idb.objectStoreNames.contains(KEY_STORE_NAME)) idb.createObjectStore(KEY_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new CryptoError('IndexedDB を開けません'));
    request.onblocked = () => reject(new CryptoError('IndexedDB がブロックされています'));
  });
}

/**
 * @param {IDBDatabase} idb
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} work
 */
function runKeyTx(idb, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(KEY_STORE_NAME, mode);
    const request = work(tx.objectStore(KEY_STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * 本番用の鍵置き場（IndexedDB）。
 * @returns {KeyStore}
 */
export function createIdbKeyStore() {
  /** @type {Promise<IDBDatabase>|null} */
  let handle = null;
  const db = () => {
    if (!handle) {
      // 失敗した Promise を握り続けると、その後ずっと開けなくなる。
      // 一度きりの失敗なら次の呼び出しでやり直せるように捨てる。
      handle = openKeyDb().catch((error) => {
        handle = null;
        throw error;
      });
    }
    return handle;
  };
  return {
    async get() {
      const idb = await db();
      const value = await runKeyTx(idb, 'readonly', (store) => store.get(KEY_RECORD_ID));
      return value instanceof CryptoKey ? value : null;
    },
    async set(key) {
      const idb = await db();
      await runKeyTx(idb, 'readwrite', (store) => store.put(key, KEY_RECORD_ID));
    },
    async clear() {
      const idb = await db();
      await runKeyTx(idb, 'readwrite', (store) => store.delete(KEY_RECORD_ID));
    },
  };
}

/**
 * テスト用のメモリ鍵置き場。
 * @returns {KeyStore}
 */
export function createMemoryKeyStore() {
  /** @type {CryptoKey|null} */
  let stored = null;
  return {
    async get() {
      return stored;
    },
    async set(key) {
      stored = key;
    },
    async clear() {
      stored = null;
    },
  };
}

/**
 * 取り出し不可な AES-GCM 鍵を作る。
 * @returns {Promise<CryptoKey>}
 */
export function generateKey() {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/**
 * 鍵を取り出す。無ければ作って保存する。
 * @param {KeyStore} keyStore
 * @returns {Promise<CryptoKey>}
 */
export async function getOrCreateKey(keyStore) {
  if (!hasWebCrypto()) throw new CryptoError('WebCrypto が使えません');
  const existing = await keyStore.get();
  if (existing) return existing;
  const key = await generateKey();
  await keyStore.set(key);
  return key;
}

/* ------------------------------------------------------------------ *
 * 暗号化・復号
 * ------------------------------------------------------------------ */

/** 文字列が暗号文の形をしているか */
export function isCipherText(text) {
  return typeof text === 'string' && text.startsWith(CIPHER_PREFIX);
}

/** 文字列が（フォールバックの）平文保存か */
export function isPlainText(text) {
  return typeof text === 'string' && text.startsWith(PLAIN_PREFIX);
}

/**
 * @param {string} plain
 * @param {CryptoKey} key
 * @returns {Promise<string>} "v1.<iv base64>.<ciphertext base64>"
 */
export async function encryptString(plain, key) {
  if (typeof plain !== 'string') throw new CryptoError('文字列ではありません');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plain));
  return `${CIPHER_PREFIX}${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`;
}

/**
 * @param {string} payload
 * @param {CryptoKey} key
 * @returns {Promise<string>}
 */
export async function decryptString(payload, key) {
  if (!isCipherText(payload)) throw new CryptoError('暗号文の形式ではありません');
  const parts = payload.slice(CIPHER_PREFIX.length).split('.');
  if (parts.length !== 2) throw new CryptoError('暗号文の形式が壊れています');
  let iv;
  let cipher;
  try {
    iv = fromBase64(parts[0]);
    cipher = fromBase64(parts[1]);
  } catch (error) {
    throw new CryptoError('Base64 として読めません');
  }
  if (iv.length !== 12) throw new CryptoError('IV の長さが不正です');
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  } catch (error) {
    throw new CryptoError('復号に失敗しました（鍵違いか改竄）');
  }
  return decoder.decode(plain);
}

/**
 * 暗号化できない環境向けの包み（平文）。中身が読めることを明示するため接頭辞を付ける。
 * @param {string} plain
 */
export function wrapPlain(plain) {
  return PLAIN_PREFIX + plain;
}

/**
 * @param {string} payload
 */
export function unwrapPlain(payload) {
  if (!isPlainText(payload)) throw new CryptoError('平文形式ではありません');
  return payload.slice(PLAIN_PREFIX.length);
}

/**
 * 暗号化の入口。使える手段を自動で選ぶ。
 *
 * @param {{keyStore?: KeyStore, allowPlainFallback?: boolean}} [options]
 * @returns {Promise<{mode:'encrypted'|'plain', encrypt:(s:string)=>Promise<string>, decrypt:(s:string)=>Promise<string>, clearKey:()=>Promise<void>, reason?: string}>}
 */
export async function createCipher(options = {}) {
  const allowPlain = options.allowPlainFallback !== false;
  const keyStore = options.keyStore || (hasIndexedDb() ? createIdbKeyStore() : createMemoryKeyStore());

  if (hasWebCrypto()) {
    try {
      const key = await getOrCreateKey(keyStore);
      return {
        mode: 'encrypted',
        encrypt: (text) => encryptString(text, key),
        decrypt: (text) => decryptString(text, key),
        clearKey: () => keyStore.clear(),
      };
    } catch (error) {
      if (!allowPlain) throw error;
      return plainCipher(`鍵を用意できませんでした: ${error.message}`);
    }
  }
  if (!allowPlain) throw new CryptoError('WebCrypto が使えません');
  return plainCipher('この環境では暗号化が使えません（http:// や古いブラウザ）');
}

/**
 * @param {string} reason
 */
function plainCipher(reason) {
  return {
    mode: /** @type {'plain'} */ ('plain'),
    reason,
    async encrypt(text) {
      return wrapPlain(text);
    },
    async decrypt(text) {
      if (isPlainText(text)) return unwrapPlain(text);
      if (isCipherText(text)) throw new CryptoError('暗号化されたデータを復号できません（鍵が無い）');
      return text;
    },
    async clearKey() {},
  };
}
