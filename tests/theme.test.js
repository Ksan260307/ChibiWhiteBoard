import { describe, it, expect } from './harness.js';
import { D, assertInvariants, createFakeCipher, createFakeClock, makeDb, makeFilledDb } from './fixtures.js';
import {
  DEFAULT_THEME,
  MAX_PER_DAY,
  THEMES,
  VIEW_MODES,
  VIEW_MONTH,
  VIEW_WEEK,
  createDb,
  createDefaultDb,
  isThemeId,
  placeSticker,
  removeSticker,
  selectedStickerId,
  setLastColor,
  setSelectedSticker,
  setTheme,
  setViewMode,
} from '../src/store/soa.js';
import { fromJSON, toJSON } from '../src/store/serialize.js';
import {
  STATE_KEY,
  THEME_KEY,
  createMemoryStorage,
  createPersistence,
  listBrokenKeys,
  readCachedTheme,
  watchExternalChanges,
} from '../src/store/persist.js';

describe('theme: 一覧', () => {
  it('10 種類ある', () => {
    expect(THEMES).toHaveLength(10);
  });

  it('id が重複していない', () => {
    const ids = THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('id は CSS で使える文字だけ', () => {
    for (const theme of THEMES) expect(theme.id).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it('どれにも名前がある', () => {
    for (const theme of THEMES) expect(theme.name.length).toBeGreaterThan(0);
  });

  it('名前が重複していない', () => {
    const names = THEMES.map((theme) => theme.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('既定テーマは一覧の先頭', () => {
    expect(DEFAULT_THEME).toBe(THEMES[0].id);
    expect(isThemeId(DEFAULT_THEME)).toBeTruthy();
  });

  it('isThemeId は知らない値を弾く', () => {
    expect(isThemeId('nope')).toBeFalsy();
    expect(isThemeId('')).toBeFalsy();
    expect(isThemeId(null)).toBeFalsy();
    expect(isThemeId(0)).toBeFalsy();
  });

  it('CSS にすべてのテーマの定義がある', async () => {
    const css = await fetch('../assets/css/app.css').then((res) => res.text());
    for (const theme of THEMES) {
      if (theme.id === DEFAULT_THEME) continue; // 既定は :root に入っている
      expect(css.includes(`[data-theme='${theme.id}']`)).toBeTruthy();
    }
  });

  it('どのテーマも配色を全部そろえている', async () => {
    const css = await fetch('../assets/css/app.css').then((res) => res.text());
    const needed = ['--bg', '--board', '--frame', '--line', '--ink', '--accent', '--glow-1'];
    for (const theme of THEMES) {
      if (theme.id === DEFAULT_THEME) continue;
      const at = css.indexOf(`[data-theme='${theme.id}']`);
      const block = css.slice(at, css.indexOf('}', at));
      for (const name of needed) expect(block.includes(`${name}:`)).toBeTruthy();
    }
  });
});

describe('theme: 設定として持つ', () => {
  it('既定はベージュ', () => {
    expect(createDb().settings.theme).toBe(DEFAULT_THEME);
  });

  it('変えられる', () => {
    const db = createDb();
    expect(setTheme(db, 'mint')).toBeTruthy();
    expect(db.settings.theme).toBe('mint');
  });

  it('知らないテーマは拒否される', () => {
    const db = createDb();
    expect(setTheme(db, 'rainbow')).toBeFalsy();
    expect(db.settings.theme).toBe(DEFAULT_THEME);
  });

  it('すべてのテーマに設定できる', () => {
    const db = createDb();
    for (const theme of THEMES) {
      expect(setTheme(db, theme.id)).toBeTruthy();
      expect(db.settings.theme).toBe(theme.id);
    }
    assertInvariants(db);
  });

  it('変えると rev が動く（保存の対象になる）', () => {
    const db = createDb();
    const before = db.rev;
    setTheme(db, 'sky');
    expect(db.rev).toBeGreaterThan(before);
  });
});

describe('settings: 表示モードを覚える', () => {
  it('既定は週表示', () => {
    expect(createDb().settings.viewMode).toBe(VIEW_WEEK);
    expect(VIEW_MODES).toEqual([VIEW_WEEK, VIEW_MONTH]);
  });

  it('月表示にできる', () => {
    const db = createDb();
    expect(setViewMode(db, VIEW_MONTH)).toBeTruthy();
    expect(db.settings.viewMode).toBe('month');
  });

  it('変な値は拒否される', () => {
    const db = createDb();
    expect(setViewMode(db, 'year')).toBeFalsy();
    expect(setViewMode(db, 0)).toBeFalsy();
    expect(db.settings.viewMode).toBe(VIEW_WEEK);
  });
});

describe('settings: 選んだマグネットを覚える', () => {
  it('既定は選択なし', () => {
    expect(createDb().settings.selectedStickerId).toBe(0);
    expect(selectedStickerId(createDb())).toBe(0);
  });

  it('選べる', () => {
    const { db, piano } = makeDb();
    expect(setSelectedSticker(db, piano)).toBeTruthy();
    expect(selectedStickerId(db)).toBe(piano);
    assertInvariants(db);
  });

  it('0 で解除できる', () => {
    const { db, piano } = makeDb();
    setSelectedSticker(db, piano);
    expect(setSelectedSticker(db, 0)).toBeTruthy();
    expect(selectedStickerId(db)).toBe(0);
  });

  it('無いマグネットは選べない', () => {
    const { db } = makeDb();
    expect(setSelectedSticker(db, 999)).toBeFalsy();
    expect(selectedStickerId(db)).toBe(0);
  });

  it('選んでいたマグネットを消すと選択も外れる', () => {
    const { db, piano } = makeDb();
    setSelectedSticker(db, piano);
    removeSticker(db, piano);
    expect(db.settings.selectedStickerId).toBe(0);
    expect(selectedStickerId(db)).toBe(0);
    assertInvariants(db);
  });

  it('別のマグネットを消しても選択は残る', () => {
    const { db, piano, school } = makeDb();
    setSelectedSticker(db, piano);
    removeSticker(db, school);
    expect(selectedStickerId(db)).toBe(piano);
    assertInvariants(db);
  });

  it('壊れた値が入っていても getter は 0 を返す', () => {
    const { db } = makeDb();
    db.settings.selectedStickerId = 12345;
    expect(selectedStickerId(db)).toBe(0);
  });
});

describe('settings: 最後に使った色を覚える', () => {
  it('既定は 0', () => {
    expect(createDb().settings.lastColor).toBe(0);
  });

  it('覚えられる', () => {
    const db = createDb();
    expect(setLastColor(db, 7)).toBeTruthy();
    expect(db.settings.lastColor).toBe(7);
  });

  it('範囲外は拒否される', () => {
    const db = createDb();
    expect(setLastColor(db, 12)).toBeFalsy();
    expect(setLastColor(db, -1)).toBeFalsy();
    expect(db.settings.lastColor).toBe(0);
  });
});

describe('theme: 保存と読み込み', () => {
  it('往復する', () => {
    const { db } = makeFilledDb();
    setTheme(db, 'terracotta');
    setViewMode(db, VIEW_MONTH);
    setLastColor(db, 8);
    setSelectedSticker(db, db.sticker.id[0]);
    const back = fromJSON(toJSON(db));
    expect(back.settings.theme).toBe('terracotta');
    expect(back.settings.viewMode).toBe('month');
    expect(back.settings.lastColor).toBe(8);
    expect(back.settings.selectedStickerId).toBe(db.sticker.id[0]);
    assertInvariants(back);
  });

  it('知らないテーマは既定に戻す', () => {
    const json = toJSON(makeFilledDb().db);
    json.settings.theme = 'rainbow';
    expect(fromJSON(json).settings.theme).toBe(DEFAULT_THEME);
  });

  it('テーマが無ければ既定になる', () => {
    const json = toJSON(makeFilledDb().db);
    delete json.settings.theme;
    expect(fromJSON(json).settings.theme).toBe(DEFAULT_THEME);
  });

  it('変な表示モードは週表示に戻す', () => {
    const json = toJSON(makeFilledDb().db);
    json.settings.viewMode = 'year';
    expect(fromJSON(json).settings.viewMode).toBe(VIEW_WEEK);
  });

  it('消えたマグネットを指す選択は 0 になる', () => {
    const json = toJSON(makeFilledDb().db);
    json.settings.selectedStickerId = 9999;
    const back = fromJSON(json);
    expect(back.settings.selectedStickerId).toBe(0);
    assertInvariants(back);
  });

  it('範囲外の lastColor は丸められる', () => {
    const json = toJSON(makeFilledDb().db);
    json.settings.lastColor = 99;
    expect(fromJSON(json).settings.lastColor).toBeLessThan(12);
  });

  it('初期データもテーマを持っている', () => {
    const db = createDefaultDb();
    expect(isThemeId(db.settings.theme)).toBeTruthy();
    assertInvariants(db);
  });

  it('checkInvariants が壊れたテーマに気づく', async () => {
    const { checkInvariants } = await import('../src/store/soa.js');
    const db = createDb();
    db.settings.theme = 'rainbow';
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });

  it('checkInvariants が壊れた表示モードに気づく', async () => {
    const { checkInvariants } = await import('../src/store/soa.js');
    const db = createDb();
    db.settings.viewMode = 'year';
    expect(checkInvariants(db).length).toBeGreaterThan(0);
  });
});

describe('persist: テーマの平文控え', () => {
  function setup(options = {}) {
    const storage = options.storage || createMemoryStorage();
    const clock = createFakeClock();
    const persistence = createPersistence({
      storage,
      cipher: createFakeCipher(),
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
    });
    return { storage, persistence, clock };
  }

  it('保存すると平文のテーマも書かれる', async () => {
    const { db } = makeFilledDb();
    setTheme(db, 'mint');
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(storage.getItem(THEME_KEY)).toBe('mint');
  });

  it('readCachedTheme で復号なしに読める', async () => {
    const { db } = makeFilledDb();
    setTheme(db, 'sakura');
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(readCachedTheme(storage)).toBe('sakura');
  });

  it('何も無ければ null', () => {
    expect(readCachedTheme(createMemoryStorage())).toBeNull();
  });

  it('ストレージが投げても null で済む', () => {
    const storage = createMemoryStorage();
    storage.getItem = () => {
      throw new Error('だめ');
    };
    expect(readCachedTheme(storage)).toBeNull();
  });

  it('平文控えは本体の暗号文とは別のキー', async () => {
    const { db } = makeFilledDb();
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(THEME_KEY === STATE_KEY).toBeFalsy();
    expect(storage.getItem(STATE_KEY).startsWith('fake.')).toBeTruthy();
  });

  it('全消しでテーマの控えも消える', async () => {
    const { db } = makeFilledDb();
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    await persistence.clearAll();
    expect(storage.getItem(THEME_KEY)).toBeNull();
  });

  it('テーマの控えは壊れデータ一覧に混ざらない', async () => {
    const { db } = makeFilledDb();
    const { storage, persistence } = setup();
    await persistence.saveNow(db);
    expect(listBrokenKeys(storage)).toHaveLength(0);
  });

  it('容量が足りなくても本体の保存は成功する', async () => {
    const { db } = makeFilledDb();
    const storage = createMemoryStorage();
    const original = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (key === THEME_KEY) {
        const error = new Error('いっぱい');
        error.name = 'QuotaExceededError';
        throw error;
      }
      original(key, value);
    };
    const { persistence } = setup({ storage });
    expect(await persistence.saveNow(db)).toBeTruthy();
    expect(storage.getItem(STATE_KEY)).toBeTruthy();
  });
});

describe('persist: ほかのウィンドウの変更を拾う', () => {
  /** storage イベントを流せる偽ウィンドウ */
  function fakeWindow() {
    return new EventTarget();
  }

  it('同じキーの変更で呼ばれる', () => {
    const target = fakeWindow();
    let called = 0;
    watchExternalChanges({ target, onChange: () => (called += 1) });
    target.dispatchEvent(Object.assign(new Event('storage'), { key: STATE_KEY }));
    expect(called).toBe(1);
  });

  it('別のキーでは呼ばれない', () => {
    const target = fakeWindow();
    let called = 0;
    watchExternalChanges({ target, onChange: () => (called += 1) });
    target.dispatchEvent(Object.assign(new Event('storage'), { key: 'ほかのアプリ/setting' }));
    expect(called).toBe(0);
  });

  it('clear()（key = null）でも呼ばれる', () => {
    const target = fakeWindow();
    let called = 0;
    watchExternalChanges({ target, onChange: () => (called += 1) });
    target.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
    expect(called).toBe(1);
  });

  it('監視するキーを変えられる', () => {
    const target = fakeWindow();
    let called = 0;
    watchExternalChanges({ target, key: 'べつのキー', onChange: () => (called += 1) });
    target.dispatchEvent(Object.assign(new Event('storage'), { key: 'べつのキー' }));
    target.dispatchEvent(Object.assign(new Event('storage'), { key: STATE_KEY }));
    expect(called).toBe(1);
  });

  it('解除すると呼ばれなくなる', () => {
    const target = fakeWindow();
    let called = 0;
    const stop = watchExternalChanges({ target, onChange: () => (called += 1) });
    stop();
    target.dispatchEvent(Object.assign(new Event('storage'), { key: STATE_KEY }));
    expect(called).toBe(0);
  });

  it('イベントの中身が渡ってくる', () => {
    const target = fakeWindow();
    let seen = null;
    watchExternalChanges({ target, onChange: (event) => (seen = event) });
    target.dispatchEvent(Object.assign(new Event('storage'), { key: STATE_KEY, newValue: 'v1.x' }));
    expect(seen.newValue).toBe('v1.x');
  });

  it('別のウィンドウが書いた内容をそのまま読み戻せる', async () => {
    const storage = createMemoryStorage();
    const cipher = createFakeCipher();
    const first = createPersistence({ storage, cipher });
    const { db, kid, school } = makeFilledDb();
    await first.saveNow(db);

    // 「別のウィンドウ」が 1 件足して保存
    const second = createPersistence({ storage, cipher });
    const loaded = (await second.load()).db;
    placeSticker(loaded, { kidId: kid, day: D.fri, stickerId: school });
    await second.saveNow(loaded);

    // こちら側が読み直すと反映されている
    const again = await first.load();
    expect(again.status).toBe('loaded');
    expect(again.db.place.count).toBe(db.place.count + 1);
    assertInvariants(again.db);
  });
});

describe('1 日の上限', () => {
  it('10 個まで置ける', () => {
    expect(MAX_PER_DAY).toBe(10);
  });

  it('ちょうど 10 個置ける', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < 10; i++) {
      expect(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school })).toBeGreaterThan(0);
    }
    expect(db.place.count).toBe(10);
    assertInvariants(db);
  });

  it('11 個目は置けない', () => {
    const { db, kid, school } = makeDb();
    for (let i = 0; i < 10; i++) placeSticker(db, { kidId: kid, day: D.mon, stickerId: school });
    expect(placeSticker(db, { kidId: kid, day: D.mon, stickerId: school })).toBe(0);
    expect(db.place.count).toBe(10);
  });
});
