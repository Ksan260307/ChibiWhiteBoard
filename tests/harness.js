/**
 * 極小テストフレームワーク。npm もビルドも使わない。
 *
 *   describe('だれ', () => {
 *     it('なにをする', () => { expect(1 + 1).toBe(2); });
 *   });
 *
 * 非同期テストは async 関数を渡せばよい（await される）。
 * 結果は window.__RESULTS__ に入るので、ブラウザ自動操作から読み取れる。
 */

/** @type {{suite: string, name: string, fn: Function, only: boolean}[]} */
const queue = [];
let currentSuite = '(root)';
let onlyMode = false;

/**
 * @param {string} name
 * @param {() => void} body
 */
export function describe(name, body) {
  const parent = currentSuite;
  currentSuite = parent === '(root)' ? name : `${parent} › ${name}`;
  body();
  currentSuite = parent;
}

/**
 * @param {string} name
 * @param {() => void|Promise<void>} fn
 */
export function it(name, fn) {
  queue.push({ suite: currentSuite, name, fn, only: false });
}

/**
 * 1 件だけ走らせたいとき（デバッグ用）。
 * @param {string} name
 * @param {() => void|Promise<void>} fn
 */
it.only = function itOnly(name, fn) {
  onlyMode = true;
  queue.push({ suite: currentSuite, name, fn, only: true });
};

/** 数えるだけで中身は走らせない */
it.skip = function itSkip() {};

export class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssertionError';
  }
}

function show(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'bigint') return `${value}n`;
  if (value instanceof Map) return `Map(${value.size})`;
  if (value instanceof Set) return `Set(${value.size})`;
  if (ArrayBuffer.isView(value)) return `${value.constructor.name}[${Array.from(/** @type {any} */ (value)).join(',')}]`;
  if (Array.isArray(value)) return `[${value.map(show).join(', ')}]`;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch (error) {
      return String(value);
    }
  }
  return String(value);
}

/**
 * 深い等値比較（配列・TypedArray・プレーンオブジェクト・Map・Set）。
 */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;

  const aTyped = ArrayBuffer.isView(a);
  const bTyped = ArrayBuffer.isView(b);
  if (aTyped || bTyped) {
    const x = Array.from(/** @type {any} */ (a));
    const y = Array.from(/** @type {any} */ (b));
    return x.length === y.length && x.every((value, i) => value === y[i]);
  }

  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
  }

  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [key, value] of a) {
      if (!b.has(key) || !deepEqual(value, b.get(key))) return false;
    }
    return true;
  }

  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const value of a) if (!b.has(value)) return false;
    return true;
  }

  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]));
}

/**
 * @param {any} actual
 */
export function expect(actual) {
  return {
    toBe(wanted) {
      if (actual !== wanted) throw new AssertionError(`${show(wanted)} を期待したが ${show(actual)} だった`);
    },
    toEqual(wanted) {
      if (!deepEqual(actual, wanted)) {
        throw new AssertionError(`${show(wanted)} と等しいことを期待したが ${show(actual)} だった`);
      }
    },
    toBeTruthy() {
      if (!actual) throw new AssertionError(`真を期待したが ${show(actual)} だった`);
    },
    toBeFalsy() {
      if (actual) throw new AssertionError(`偽を期待したが ${show(actual)} だった`);
    },
    toBeNull() {
      if (actual !== null) throw new AssertionError(`null を期待したが ${show(actual)} だった`);
    },
    toBeGreaterThan(n) {
      if (!(actual > n)) throw new AssertionError(`${show(actual)} が ${show(n)} より大きいことを期待した`);
    },
    toBeGreaterThanOrEqual(n) {
      if (!(actual >= n)) throw new AssertionError(`${show(actual)} が ${show(n)} 以上であることを期待した`);
    },
    toBeLessThan(n) {
      if (!(actual < n)) throw new AssertionError(`${show(actual)} が ${show(n)} より小さいことを期待した`);
    },
    toBeLessThanOrEqual(n) {
      if (!(actual <= n)) throw new AssertionError(`${show(actual)} が ${show(n)} 以下であることを期待した`);
    },
    toHaveLength(n) {
      const length = actual == null ? undefined : actual.length;
      if (length !== n) throw new AssertionError(`長さ ${n} を期待したが ${show(length)} だった`);
    },
    toContain(item) {
      const ok = typeof actual === 'string' ? actual.includes(item) : Array.from(actual || []).includes(item);
      if (!ok) throw new AssertionError(`${show(actual)} が ${show(item)} を含むことを期待した`);
    },
    toBeInstanceOf(type) {
      if (!(actual instanceof type)) {
        throw new AssertionError(`${type.name} のインスタンスを期待したが ${show(actual)} だった`);
      }
    },
    toMatch(re) {
      if (!re.test(String(actual))) throw new AssertionError(`${show(actual)} が ${re} に一致することを期待した`);
    },
    /** @param {RegExp|string} [message] */
    toThrow(message) {
      if (typeof actual !== 'function') throw new AssertionError('関数を渡してください');
      let thrown = null;
      try {
        actual();
      } catch (error) {
        thrown = error;
      }
      if (!thrown) throw new AssertionError('例外が投げられることを期待した');
      if (message instanceof RegExp && !message.test(thrown.message)) {
        throw new AssertionError(`例外メッセージ ${show(thrown.message)} が ${message} に一致することを期待した`);
      }
      if (typeof message === 'string' && !thrown.message.includes(message)) {
        throw new AssertionError(`例外メッセージ ${show(thrown.message)} が ${show(message)} を含むことを期待した`);
      }
      return thrown;
    },
    async toReject(message) {
      let thrown = null;
      try {
        await (typeof actual === 'function' ? actual() : actual);
      } catch (error) {
        thrown = error;
      }
      if (!thrown) throw new AssertionError('Promise が reject されることを期待した');
      if (message instanceof RegExp && !message.test(thrown.message)) {
        throw new AssertionError(`例外メッセージ ${show(thrown.message)} が ${message} に一致することを期待した`);
      }
      return thrown;
    },
  };
}

/**
 * 全部走らせる。
 * @param {{filter?: string, onProgress?: (done: number, total: number) => void}} [options]
 */
export async function run(options = {}) {
  const filter = options.filter ? options.filter.toLowerCase() : '';
  const targets = queue.filter((entry) => {
    if (onlyMode && !entry.only) return false;
    if (!filter) return true;
    return `${entry.suite} ${entry.name}`.toLowerCase().includes(filter);
  });

  const results = [];
  let passed = 0;
  let failed = 0;
  const started = performance.now();

  for (let i = 0; i < targets.length; i++) {
    const entry = targets[i];
    const t0 = performance.now();
    try {
      await entry.fn();
      passed += 1;
      results.push({ suite: entry.suite, name: entry.name, ok: true, ms: performance.now() - t0 });
    } catch (error) {
      failed += 1;
      results.push({
        suite: entry.suite,
        name: entry.name,
        ok: false,
        ms: performance.now() - t0,
        error: error && error.message ? error.message : String(error),
        stack: error && error.stack ? String(error.stack).split('\n').slice(0, 4).join('\n') : '',
      });
    }
    if (options.onProgress) options.onProgress(i + 1, targets.length);
  }

  return {
    total: targets.length,
    registered: queue.length,
    passed,
    failed,
    ms: performance.now() - started,
    results,
  };
}

/** 登録済みの件数（走らせる前に知りたいとき） */
export function registeredCount() {
  return queue.length;
}
