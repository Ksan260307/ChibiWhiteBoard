/**
 * テスト用の道具箱。
 */

import { AssertionError, expect } from './harness.js';
import {
  ALL_KIDS,
  addKid,
  addSticker,
  checkInvariants,
  createDb,
  placeSticker,
} from '../src/store/soa.js';
import { ymdToDay } from '../src/util/date.js';

/**
 * 基準の週: 2026-06-15(月) 〜 2026-06-21(日)
 * 2026-06-15 の epoch day は 20619。
 */
export const D = {
  mon: ymdToDay(2026, 6, 15),
  tue: ymdToDay(2026, 6, 16),
  wed: ymdToDay(2026, 6, 17),
  thu: ymdToDay(2026, 6, 18),
  fri: ymdToDay(2026, 6, 19),
  sat: ymdToDay(2026, 6, 20),
  sun: ymdToDay(2026, 6, 21),
  nextMon: ymdToDay(2026, 6, 22),
  prevSun: ymdToDay(2026, 6, 14),
  jun1: ymdToDay(2026, 6, 1),
  jun30: ymdToDay(2026, 6, 30),
  jul1: ymdToDay(2026, 7, 1),
  jul31: ymdToDay(2026, 7, 31),
};

/**
 * SoA の不変条件を検査して、崩れていたら落とす。
 * @param {any} db
 * @param {string} [note]
 */
export function assertInvariants(db, note = '') {
  const problems = checkInvariants(db);
  if (problems.length) {
    throw new AssertionError(`不変条件が崩れています${note ? `（${note}）` : ''}:\n - ${problems.join('\n - ')}`);
  }
}

/**
 * 子ども 1 人 + オブジェクト 3 つの小さな DB。
 * @returns {{db: any, kid: number, school: number, piano: number, hospital: number}}
 */
export function makeDb() {
  const db = createDb();
  const kid = addKid(db, { name: 'あお', color: 0 });
  const school = addSticker(db, { emoji: '🏫', label: 'ようちえん', color: 4, kidId: ALL_KIDS });
  const piano = addSticker(db, { emoji: '🎹', label: 'ピアノ', color: 9, kidId: ALL_KIDS });
  const hospital = addSticker(db, { emoji: '🏥', label: 'びょういん', color: 0, kidId: kid });
  return { db, kid, school, piano, hospital };
}

/**
 * 子ども 2 人。共有オブジェクトと専用オブジェクトを持つ。
 */
export function makeTwoKidDb() {
  const db = createDb();
  const kidA = addKid(db, { name: 'あお', color: 0 });
  const kidB = addKid(db, { name: 'はな', color: 5 });
  const shared = addSticker(db, { emoji: '🏫', label: 'ようちえん', color: 4, kidId: ALL_KIDS });
  const onlyA = addSticker(db, { emoji: '🎹', label: 'ピアノ', color: 9, kidId: kidA });
  const onlyB = addSticker(db, { emoji: '🩰', label: 'バレエ', color: 10, kidId: kidB });
  return { db, kidA, kidB, shared, onlyA, onlyB };
}

/**
 * 1 週間ぶん適当に埋めた DB。
 */
export function makeFilledDb() {
  const base = makeDb();
  placeSticker(base.db, { kidId: base.kid, day: D.mon, stickerId: base.school });
  placeSticker(base.db, { kidId: base.kid, day: D.mon, stickerId: base.piano });
  placeSticker(base.db, { kidId: base.kid, day: D.tue, stickerId: base.school });
  placeSticker(base.db, { kidId: base.kid, day: D.thu, stickerId: base.hospital });
  return base;
}

/**
 * 制御できる偽タイマー。
 */
export function createFakeClock(startMs = 1_780_000_000_000) {
  let nowMs = startMs;
  let sequence = 1;
  /** @type {Map<number, {at: number, fn: Function}>} */
  const timers = new Map();

  return {
    now: () => nowMs,
    setTimeout(fn, ms) {
      const handle = sequence++;
      timers.set(handle, { at: nowMs + Math.max(0, ms || 0), fn });
      return handle;
    },
    clearTimeout(handle) {
      timers.delete(handle);
    },
    /** ms 進めて、期限が来たタイマーを発火する */
    tick(ms) {
      nowMs += ms;
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= nowMs).sort((a, b) => a[1].at - b[1].at);
      for (const [handle, timer] of due) {
        timers.delete(handle);
        timer.fn();
      }
      return due.length;
    },
    get pending() {
      return timers.size;
    },
  };
}

/**
 * 暗号化しない偽 cipher（persist のテスト用）。
 */
export function createFakeCipher(options = {}) {
  const prefix = options.prefix ?? 'fake.';
  return {
    mode: options.mode || 'encrypted',
    reason: options.reason,
    // テスト中に切り替えられるよう、フラグは戻り値の上に置く
    failEncrypt: !!options.failEncrypt,
    failDecrypt: !!options.failDecrypt,
    cleared: false,
    calls: { encrypt: 0, decrypt: 0 },
    async encrypt(text) {
      this.calls.encrypt += 1;
      if (this.failEncrypt) throw new Error('暗号化に失敗しました（テスト）');
      return prefix + text;
    },
    async decrypt(text) {
      this.calls.decrypt += 1;
      if (this.failDecrypt) throw new Error('復号に失敗しました（テスト）');
      if (!String(text).startsWith(prefix)) throw new Error('形式が違います');
      return String(text).slice(prefix.length);
    },
    async clearKey() {
      this.cleared = true;
    },
  };
}

/**
 * DOM を描くための捨てコンテナ。テストの後で必ず消す。
 * @returns {HTMLElement}
 */
export function makeContainer() {
  const node = document.createElement('div');
  node.className = 'test-container';
  document.body.appendChild(node);
  containers.push(node);
  return node;
}

/** @type {HTMLElement[]} */
const containers = [];

/** 作った捨てコンテナを全部片付ける */
export function cleanupContainers() {
  while (containers.length) {
    const node = containers.pop();
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }
  for (const node of document.querySelectorAll('.modal')) node.remove();
}

/**
 * click() を投げる。無い要素なら分かるように落とす。
 * @param {HTMLElement|null} node
 */
export function click(node) {
  if (!node) throw new AssertionError('クリック対象が見つかりません');
  node.click();
  return node;
}

/**
 * セレクタで引く。無ければ落とす。
 * @param {ParentNode} root
 * @param {string} selector
 * @returns {HTMLElement}
 */
export function pick(root, selector) {
  const node = root.querySelector(selector);
  if (!node) throw new AssertionError(`見つかりません: ${selector}`);
  return /** @type {HTMLElement} */ (node);
}

/**
 * @param {ParentNode} root
 * @param {string} selector
 * @returns {HTMLElement[]}
 */
export function pickAll(root, selector) {
  return Array.from(root.querySelectorAll(selector));
}

/**
 * input に値を入れて input イベントを起こす。
 * @param {HTMLInputElement} input
 * @param {string} value
 */
export function type(input, value) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}

/**
 * input に値を入れて change イベントを起こす。
 * @param {HTMLInputElement} input
 * @param {string} value
 */
export function changeValue(input, value) {
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input;
}

/** 再現性のある擬似乱数（?seed= で固定できる） */
export function createRandom(seed = 12345) {
  let state = seed >>> 0 || 1;
  return function next() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

export { expect };
