import { describe, it, expect } from './harness.js';
import { D, assertInvariants, createFakeCipher, createFakeClock, makeFilledDb } from './fixtures.js';
import {
  BROKEN_PREFIX,
  STATE_KEY,
  createMemoryStorage,
  createPersistence,
  listBrokenKeys,
  probeLocalStorage,
} from '../src/store/persist.js';
import { createCipher, createMemoryKeyStore, isCipherText } from '../src/store/crypto.js';
import { stringify } from '../src/store/serialize.js';
import { countPlacements, listStickers, placeSticker, setWeekStart } from '../src/store/soa.js';

/**
 * 偽ストレージ・偽 cipher・偽タイマーで組んだ永続化。
 */
function setup(options = {}) {
  const storage = options.storage || createMemoryStorage();
  const cipher = options.cipher || createFakeCipher();
  const clock = createFakeClock();
  const errors = [];
  const persistence = createPersistence({
    storage,
    cipher,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    debounceMs: options.debounceMs ?? 400,
    onError: (error) => errors.push(error),
  });
  return { storage, cipher, clock, persistence, errors };
}

describe('persist: メモリストレージ', () => {
  it('localStorage と同じように使える', () => {
    const storage = createMemoryStorage();
    storage.setItem('a', '1');
    expect(storage.getItem('a')).toBe('1');
    expect(storage.length).toBe(1);
    expect(storage.key(0)).toBe('a');
    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();
  });

  it('無いキーは null', () => {
    expect(createMemoryStorage().getItem('nope')).toBeNull();
  });

  it('容量を超えると QuotaExceededError を投げる', () => {
    const storage = createMemoryStorage({ quota: 10 });
    expect(() => storage.setItem('key', 'あ'.repeat(50))).toThrow();
    try {
      storage.setItem('key', 'あ'.repeat(50));
    } catch (error) {
      expect(error.name).toBe('QuotaExceededError');
    }
  });

  it('probeLocalStorage はこのブラウザの localStorage を返す', () => {
    expect(probeLocalStorage()).toBe(localStorage);
  });
});

describe('persist: 初回起動', () => {
  it('何も無ければ初期データを返す', async () => {
    const { persistence } = setup();
    const result = await persistence.load();
    expect(result.status).toBe('new');
    expect(result.db.kid.count).toBe(1);
    expect(listStickers(result.db).length).toBeGreaterThan(0);
    assertInvariants(result.db);
  });

  it('空文字が入っていても初回扱い', async () => {
    const { storage, persistence } = setup();
    storage.setItem(STATE_KEY, '');
    expect((await persistence.load()).status).toBe('new');
  });

  it('mode を報告する', async () => {
    const { persistence } = setup();
    expect((await persistence.load()).mode).toBe('encrypted');
  });

  it('平文モードなら理由を伝える', async () => {
    const { persistence } = setup({
      cipher: createFakeCipher({ mode: 'plain', reason: 'テストの理由' }),
    });
    const result = await persistence.load();
    expect(result.mode).toBe('plain');
    expect(result.message).toBe('テストの理由');
  });
});

describe('persist: 保存と読み込み', () => {
  it('保存したものを読み戻せる', async () => {
    const { db, kid } = makeFilledDb();
    const { storage, cipher, persistence } = setup();
    await persistence.saveNow(db);
    const again = createPersistence({ storage, cipher });
    const result = await again.load();
    expect(result.status).toBe('loaded');
    expect(countPlacements(result.db, kid, D.mon)).toBe(2);
    assertInvariants(result.db);
  });

  it('保存した中身は cipher を通っている', async () => {
    const { db } = makeFilledDb();
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(storage.getItem(STATE_KEY).startsWith('fake.')).toBeTruthy();
  });

  it('本物の暗号を使うと localStorage に平文が残らない', async () => {
    const { db } = makeFilledDb();
    const storage = createMemoryStorage();
    const cipher = await createCipher({
      keyStore: createMemoryKeyStore(),
      allowPlainFallback: false,
    });
    const persistence = createPersistence({ storage, cipher });
    expect(await persistence.saveNow(db)).toBeTruthy();
    const raw = storage.getItem(STATE_KEY);
    expect(raw.includes('ようちえん')).toBeFalsy();
    expect(raw.includes('🏫')).toBeFalsy();
    expect(isCipherText(raw)).toBeTruthy();
  });

  it('本物の暗号でも読み戻せる', async () => {
    const { db, kid } = makeFilledDb();
    const storage = createMemoryStorage();
    const keyStore = createMemoryKeyStore();
    await createPersistence({ storage, cipher: () => createCipher({ keyStore }) }).saveNow(db);
    const result = await createPersistence({
      storage,
      cipher: () => createCipher({ keyStore }),
    }).load();
    expect(result.status).toBe('loaded');
    expect(countPlacements(result.db, kid, D.mon)).toBe(2);
    assertInvariants(result.db);
  });

  it('設定も保存される', async () => {
    const { db } = makeFilledDb();
    setWeekStart(db, 0);
    const { storage, cipher, persistence } = setup();
    await persistence.saveNow(db);
    const result = await createPersistence({ storage, cipher }).load();
    expect(result.db.settings.weekStart).toBe(0);
  });

  it('保存は暗号化を通る', async () => {
    const { db } = makeFilledDb();
    const { cipher, persistence } = setup();
    await persistence.saveNow(db);
    expect(cipher.calls.encrypt).toBe(1);
  });

  it('保存の回数を数えている', async () => {
    const { db } = makeFilledDb();
    const { persistence } = setup();
    await persistence.saveNow(db);
    await persistence.saveNow(db);
    expect(persistence.stats.writes).toBe(2);
  });

  it('上書き保存される', async () => {
    const { db, kid, school } = makeFilledDb();
    const { storage, cipher, persistence } = setup();
    await persistence.saveNow(db);
    placeSticker(db, { kidId: kid, day: D.fri, stickerId: school });
    await persistence.saveNow(db);
    const result = await createPersistence({ storage, cipher }).load();
    expect(countPlacements(result.db, kid, D.fri)).toBe(1);
  });
});

describe('persist: デバウンス', () => {
  it('すぐには書かない', () => {
    const { db } = makeFilledDb();
    const { persistence, storage } = setup();
    persistence.scheduleSave(db);
    expect(storage.getItem(STATE_KEY)).toBeNull();
    expect(persistence.hasPending).toBeTruthy();
  });

  it('時間が経つと 1 回だけ書く', async () => {
    const { db } = makeFilledDb();
    const { persistence, clock } = setup();
    persistence.scheduleSave(db);
    persistence.scheduleSave(db);
    persistence.scheduleSave(db);
    expect(persistence.stats.saves).toBe(0);
    clock.tick(400);
    await persistence.flush();
    expect(persistence.stats.writes).toBe(1);
  });

  it('間隔が空けばそれぞれ書く', async () => {
    const { db } = makeFilledDb();
    const { persistence, clock } = setup();
    persistence.scheduleSave(db);
    clock.tick(400);
    persistence.scheduleSave(db);
    clock.tick(400);
    await persistence.flush();
    expect(persistence.stats.writes).toBe(2);
  });

  it('cancel すると書かれない', async () => {
    const { db } = makeFilledDb();
    const { persistence, clock, storage } = setup();
    persistence.scheduleSave(db);
    persistence.cancel();
    clock.tick(1000);
    await persistence.flush();
    expect(storage.getItem(STATE_KEY)).toBeNull();
    expect(persistence.hasPending).toBeFalsy();
  });

  it('flush は待っている保存をすぐ書く', async () => {
    const { db } = makeFilledDb();
    const { persistence, storage } = setup();
    persistence.scheduleSave(db);
    await persistence.flush();
    expect(storage.getItem(STATE_KEY)).toBeTruthy();
    expect(persistence.hasPending).toBeFalsy();
  });

  it('何も待っていない flush は何もしない', async () => {
    const { persistence } = setup();
    await persistence.flush();
    expect(persistence.stats.writes).toBe(0);
  });

  it('saveNow は予約を取り消してから書く', async () => {
    const { db } = makeFilledDb();
    const { persistence, clock } = setup();
    persistence.scheduleSave(db);
    await persistence.saveNow(db);
    clock.tick(1000);
    await persistence.flush();
    expect(persistence.stats.writes).toBe(1);
  });
});

describe('persist: 壊れたデータの救出', () => {
  it('復号できなければ退避して初期データで起動する', async () => {
    const { storage, persistence } = setup({ cipher: createFakeCipher({ failDecrypt: true }) });
    storage.setItem(STATE_KEY, 'fake.こわれてる');
    const result = await persistence.load();
    expect(result.status).toBe('recovered');
    expect(result.brokenKey).toMatch(/^chibi-board\/state\.broken\./);
    expect(storage.getItem(result.brokenKey)).toBe('fake.こわれてる');
    assertInvariants(result.db);
  });

  it('退避しても元のキーは消さない', async () => {
    const { storage, persistence } = setup({ cipher: createFakeCipher({ failDecrypt: true }) });
    storage.setItem(STATE_KEY, 'fake.こわれてる');
    await persistence.load();
    expect(storage.getItem(STATE_KEY)).toBe('fake.こわれてる');
  });

  it('中身が JSON でなければ退避する', async () => {
    const { storage, persistence } = setup();
    storage.setItem(STATE_KEY, 'fake.{ぐちゃぐちゃ');
    const result = await persistence.load();
    expect(result.status).toBe('recovered');
    expect(result.message).toMatch(/壊れて/);
  });

  it('列の長さが違うデータも退避する', async () => {
    const { db } = makeFilledDb();
    const broken = JSON.parse(stringify(db));
    broken.place.day.pop();
    const { storage, persistence } = setup();
    storage.setItem(STATE_KEY, `fake.${JSON.stringify(broken)}`);
    expect((await persistence.load()).status).toBe('recovered');
  });

  it('退避キーを一覧できる', async () => {
    const { storage, persistence } = setup({ cipher: createFakeCipher({ failDecrypt: true }) });
    storage.setItem(STATE_KEY, 'fake.x');
    await persistence.load();
    const keys = listBrokenKeys(storage);
    expect(keys.length).toBe(1);
    expect(keys[0].startsWith(BROKEN_PREFIX)).toBeTruthy();
  });

  it('退避後もふつうに保存できる', async () => {
    const { storage, cipher, persistence } = setup({ cipher: createFakeCipher({ failDecrypt: true }) });
    storage.setItem(STATE_KEY, 'fake.x');
    const result = await persistence.load();
    cipher.failDecrypt = false;
    await persistence.saveNow(result.db);
    expect(storage.getItem(STATE_KEY)).toBeTruthy();
  });

  it('参照が壊れた行は読み飛ばして警告を出す', async () => {
    const { db } = makeFilledDb();
    const json = JSON.parse(stringify(db));
    json.place.kidId = json.place.kidId.map(() => 999);
    const { storage, persistence } = setup();
    storage.setItem(STATE_KEY, `fake.${JSON.stringify(json)}`);
    const result = await persistence.load();
    expect(result.status).toBe('loaded');
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.message).toMatch(/読み飛ばし/);
    assertInvariants(result.db);
  });
});

describe('persist: 失敗しても落ちない', () => {
  it('容量オーバーでも例外を投げない', async () => {
    const { db } = makeFilledDb();
    const storage = createMemoryStorage({ quota: 50 });
    const { persistence, errors } = setup({ storage });
    expect(await persistence.saveNow(db)).toBeFalsy();
    expect(errors.length).toBe(1);
    expect(errors[0].message).toMatch(/保存領域/);
    expect(persistence.stats.failures).toBe(1);
  });

  it('暗号化に失敗しても落ちない', async () => {
    const { db } = makeFilledDb();
    const { persistence, errors } = setup({ cipher: createFakeCipher({ failEncrypt: true }) });
    expect(await persistence.saveNow(db)).toBeFalsy();
    expect(errors.length).toBe(1);
    expect(persistence.lastError).toBeTruthy();
  });

  it('失敗のあと成功すれば lastError が消える', async () => {
    const { db } = makeFilledDb();
    const cipher = createFakeCipher({ failEncrypt: true });
    const { persistence } = setup({ cipher });
    await persistence.saveNow(db);
    cipher.failEncrypt = false;
    expect(await persistence.saveNow(db)).toBeTruthy();
    expect(persistence.lastError).toBeNull();
  });

  it('読み込みでストレージが投げても初期データで起動する', async () => {
    const storage = createMemoryStorage();
    storage.getItem = () => {
      throw new Error('読めません');
    };
    const { persistence, errors } = setup({ storage });
    const result = await persistence.load();
    expect(result.status).toBe('new');
    expect(errors.length).toBe(1);
  });
});

describe('persist: 全消し', () => {
  it('保存データを消せる', async () => {
    const { db } = makeFilledDb();
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(await persistence.clearAll()).toBeTruthy();
    expect(storage.getItem(STATE_KEY)).toBeNull();
  });

  it('退避データも消せる', async () => {
    const { storage, persistence } = setup({ cipher: createFakeCipher({ failDecrypt: true }) });
    storage.setItem(STATE_KEY, 'fake.x');
    await persistence.load();
    await persistence.clearAll({ includeBroken: true });
    expect(listBrokenKeys(storage)).toHaveLength(0);
  });

  it('鍵も消せる', async () => {
    const { db } = makeFilledDb();
    const { cipher, persistence } = setup();
    await persistence.saveNow(db);
    await persistence.clearAll({ includeKey: true });
    expect(cipher.cleared).toBeTruthy();
  });

  it('消した後は初回起動になる', async () => {
    const { db } = makeFilledDb();
    const { storage, cipher, persistence } = setup();
    await persistence.saveNow(db);
    await persistence.clearAll();
    expect((await createPersistence({ storage, cipher }).load()).status).toBe('new');
  });
});
