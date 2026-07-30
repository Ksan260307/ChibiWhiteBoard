import { describe, it, expect } from './harness.js';
import {
  cleanupContainers,
  changeValue,
  click,
  makeContainer,
  makeDb,
  makeFilledDb,
  makeTwoKidDb,
  pick,
  pickAll,
} from './fixtures.js';
import { renderTray } from '../src/ui/tray.js';
import { renderKids } from '../src/ui/kids.js';
import { openSettings } from '../src/ui/settings.js';
import { renderToken, cloneForGhost, labelBucket } from '../src/ui/token.js';
import { ALL_EMOJI, EMOJI_CATEGORIES, DEFAULT_CATEGORY_ID, getCategory } from '../src/ui/emoji-catalog.js';
import { exportText } from '../src/store/backup.js';
import {
  ALL_KIDS,
  MAX_KIDS,
  MAX_PER_DAY,
  MAX_STICKERS,
  THEMES,
  addKid,
  addSticker,
  createDb,
  graphemeLength,
  isValidEmoji,
  listKids,
  listStickers,
  setTheme,
} from '../src/store/soa.js';

/* ================================================================ *
 * token
 * ================================================================ */

describe('token: 見た目', () => {
  it('絵文字とラベルが入る', () => {
    const node = renderToken({ emoji: '🏫', label: 'ようちえん', color: 4 });
    expect(pick(node, '.token__emoji').textContent).toBe('🏫');
    expect(pick(node, '.token__label').textContent).toBe('ようちえん');
  });

  it('色が CSS 変数になる', () => {
    const node = renderToken({ emoji: '🏫', color: 7 });
    expect(node.dataset.color).toBe('sky');
    expect(node.style.getPropertyValue('--token-color')).toBe('var(--c-sky)');
  });

  it('サイズのクラスが付く', () => {
    expect(renderToken({ emoji: '🏫', size: 'lg' }).classList.contains('token--lg')).toBeTruthy();
    expect(renderToken({ emoji: '🏫', size: 'sm' }).classList.contains('token--sm')).toBeTruthy();
    expect(renderToken({ emoji: '🏫' }).classList.contains('token--md')).toBeTruthy();
  });

  it('ラベルを隠せる', () => {
    expect(renderToken({ emoji: '🏫', label: 'x', showLabel: false }).querySelector('.token__label')).toBeNull();
  });

  it('ラベルが空なら要素も出ない', () => {
    expect(renderToken({ emoji: '🏫', label: '' }).querySelector('.token__label')).toBeNull();
  });

  it('done を渡してもチェックは出ない（廃止した機能）', () => {
    const node = renderToken({ emoji: '🏫', done: true });
    expect(node.classList.contains('is-done')).toBeFalsy();
    expect(node.querySelector('.token__check')).toBeNull();
  });

  it('選択中の印', () => {
    expect(renderToken({ emoji: '🏫', selected: true }).classList.contains('is-selected')).toBeTruthy();
  });

  it('ボタンとしても作れる', () => {
    const node = renderToken({ emoji: '🏫', tag: 'button', selected: true });
    expect(node.tagName).toBe('BUTTON');
    expect(node.getAttribute('type')).toBe('button');
    expect(node.getAttribute('aria-pressed')).toBe('true');
  });

  it('読み上げラベルはラベル優先', () => {
    expect(renderToken({ emoji: '🏫', label: 'ようちえん' }).getAttribute('aria-label')).toBe('ようちえん');
    expect(renderToken({ emoji: '🏫' }).getAttribute('aria-label')).toBe('🏫');
  });

  it('読み上げに余計な言葉が付かない', () => {
    expect(renderToken({ emoji: '🏫', label: 'ようちえん', done: true }).getAttribute('aria-label')).toBe(
      'ようちえん'
    );
  });

  it('dataset を足せる', () => {
    const node = renderToken({ emoji: '🏫', dataset: { dragSource: 'tray', stickerId: 5 } });
    expect(node.dataset.dragSource).toBe('tray');
    expect(node.dataset.stickerId).toBe('5');
  });

  it('ゴースト用の複製はドラッグ元の印を落とす', () => {
    const node = renderToken({ emoji: '🏫', selected: true, dataset: { dragSource: 'tray', stickerId: 5 } });
    const ghost = cloneForGhost(node);
    expect(ghost.dataset.dragSource).toBe(undefined);
    expect(ghost.classList.contains('is-selected')).toBeFalsy();
    expect(pick(ghost, '.token__emoji').textContent).toBe('🏫');
  });
});

describe('token: ゴミ箱モードの選択', () => {
  it('選ばれていると印と札が付く', () => {
    const node = renderToken({ emoji: '🏫', label: 'ようちえん', picked: true });
    expect(node.classList.contains('is-picked')).toBeTruthy();
    expect(pick(node, '.token__pick').textContent).toBe('🗑');
    expect(node.getAttribute('aria-label')).toBe('ようちえん（けす）');
  });

  it('選択中は「けす」だけを読み上げる', () => {
    const node = renderToken({ emoji: '🏫', label: 'ようちえん', picked: true });
    expect(node.getAttribute('aria-label')).toBe('ようちえん（けす）');
    expect(renderToken({ emoji: '🏫', picked: true }).getAttribute('aria-label')).toBe('🏫（けす）');
  });

  it('選ばれていなければ印は無い', () => {
    const node = renderToken({ emoji: '🏫', label: 'ようちえん' });
    expect(node.classList.contains('is-picked')).toBeFalsy();
    expect(node.querySelector('.token__pick')).toBeNull();
  });
});

describe('token: 長いなまえ', () => {
  it('長さで段階が変わる', () => {
    expect(labelBucket(0)).toBe('short');
    expect(labelBucket(4)).toBe('short');
    expect(labelBucket(5)).toBe('mid');
    expect(labelBucket(6)).toBe('mid');
    expect(labelBucket(7)).toBe('long');
    expect(labelBucket(8)).toBe('long');
    expect(labelBucket(9)).toBe('xlong');
    expect(labelBucket(12)).toBe('xlong');
  });

  it('data 属性に段階が入る', () => {
    expect(renderToken({ emoji: '🏫', label: 'ピアノ' }).dataset.labelLen).toBe('short');
    expect(renderToken({ emoji: '🏫', label: 'ようちえん' }).dataset.labelLen).toBe('mid');
    expect(renderToken({ emoji: '🏫', label: 'えのきょうしつ' }).dataset.labelLen).toBe('long');
    expect(renderToken({ emoji: '🏫', label: 'あいうえおかきくけ' }).dataset.labelLen).toBe('xlong');
  });

  it('絵文字入りのなまえも書記素で数える', () => {
    expect(renderToken({ emoji: '🏫', label: '🎂🎁🌈' }).dataset.labelLen).toBe('short');
  });

  it('なまえが無いときは short', () => {
    expect(renderToken({ emoji: '🏫' }).dataset.labelLen).toBe('short');
  });
});

/* ================================================================ *
 * emoji カタログ
 * ================================================================ */

describe('emoji カタログ', () => {
  it('カテゴリが 6 つ以上ある', () => {
    expect(EMOJI_CATEGORIES.length).toBeGreaterThanOrEqual(6);
  });

  it('カテゴリ id が重複していない', () => {
    const ids = EMOJI_CATEGORIES.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('どのカテゴリにも名前と絵文字がある', () => {
    for (const category of EMOJI_CATEGORIES) {
      expect(category.name.length).toBeGreaterThan(0);
      expect(category.emojis.length).toBeGreaterThan(0);
    }
  });

  it('候補はすべて見た目 1 文字', () => {
    for (const emoji of ALL_EMOJI) {
      expect(isValidEmoji(emoji)).toBeTruthy();
      expect(graphemeLength(emoji)).toBe(1);
    }
  });

  it('カテゴリ内に重複がない', () => {
    for (const category of EMOJI_CATEGORIES) {
      expect(new Set(category.emojis).size).toBe(category.emojis.length);
    }
  });

  it('ALL_EMOJI は重複を畳んでいる', () => {
    expect(new Set(ALL_EMOJI).size).toBe(ALL_EMOJI.length);
    expect(ALL_EMOJI.length).toBeGreaterThan(50);
  });

  it('getCategory で引ける', () => {
    expect(getCategory(DEFAULT_CATEGORY_ID).id).toBe(DEFAULT_CATEGORY_ID);
    expect(getCategory('nope')).toBeNull();
  });
});

/* ================================================================ *
 * tray
 * ================================================================ */

function drawTray(db, view = {}) {
  const container = makeContainer();
  renderTray(db, { kidId: 1, ...view }, container);
  return container;
}

describe('tray: 置き場', () => {
  it('オブジェクトが並ぶ', () => {
    const { db, kid } = makeDb();
    expect(pickAll(drawTray(db, { kidId: kid }), '.tray__item')).toHaveLength(3);
    cleanupContainers();
  });

  it('末尾に ＋ ボタンがある', () => {
    const { db } = makeDb();
    const scroll = pick(drawTray(db), '.tray__scroll');
    expect(scroll.lastElementChild.dataset.action).toBe('add-sticker');
    expect(scroll.lastElementChild.textContent).toBe('＋');
    cleanupContainers();
  });

  it('ドロップ先の印が付く', () => {
    const { db } = makeDb();
    expect(drawTray(db).dataset.dropTarget).toBe('tray');
    cleanupContainers();
  });

  it('各トークンにドラッグ元の印が付く', () => {
    const { db, kid, school } = makeDb();
    const first = pick(drawTray(db, { kidId: kid }), '.tray__item');
    expect(first.dataset.dragSource).toBe('tray');
    expect(Number(first.dataset.stickerId)).toBe(school);
    cleanupContainers();
  });

  it('選択中のものに印が付く', () => {
    const { db, kid, piano } = makeDb();
    const container = drawTray(db, { kidId: kid, selectedStickerId: piano });
    const selected = pickAll(container, '.tray__item.is-selected');
    expect(selected).toHaveLength(1);
    expect(Number(selected[0].dataset.stickerId)).toBe(piano);
    expect(selected[0].getAttribute('aria-pressed')).toBe('true');
    cleanupContainers();
  });

  it('その子に見えるものだけ出る', () => {
    const { db, kidA, kidB } = makeTwoKidDb();
    expect(pickAll(drawTray(db, { kidId: kidA }), '.tray__item')).toHaveLength(2);
    expect(pickAll(drawTray(db, { kidId: kidB }), '.tray__item')).toHaveLength(2);
    cleanupContainers();
  });

  it('「みんな」のものは全員のタブに出る', () => {
    const { db, kidA, kidB, shared } = makeTwoKidDb();
    for (const kidId of [kidA, kidB]) {
      const ids = pickAll(drawTray(db, { kidId }), '.tray__item').map((n) => Number(n.dataset.stickerId));
      expect(ids).toContain(shared);
    }
    cleanupContainers();
  });

  it('0 個ならヒントが出る', () => {
    const db = createDb();
    addKid(db, { name: 'あお' });
    const container = drawTray(db);
    expect(pickAll(container, '.tray__item')).toHaveLength(0);
    expect(pick(container, '.tray__hint').textContent).toMatch(/つくって/);
    cleanupContainers();
  });

  it('上限まで作ると ＋ が押せなくなる', () => {
    const db = createDb();
    const kid = addKid(db, { name: 'あお' });
    for (let i = 0; i < MAX_STICKERS; i++) addSticker(db, { emoji: '⭐' });
    const add = pick(drawTray(db, { kidId: kid }), '[data-action="add-sticker"]');
    expect(add.hasAttribute('disabled')).toBeTruthy();
    cleanupContainers();
  });

  it('ラベルを隠す設定が効く', () => {
    const { db, kid } = makeDb();
    expect(drawTray(db, { kidId: kid, showLabels: false }).querySelector('.token__label')).toBeNull();
    cleanupContainers();
  });

  it('再描画しても増殖しない', () => {
    const { db, kid } = makeDb();
    const container = makeContainer();
    renderTray(db, { kidId: kid }, container);
    renderTray(db, { kidId: kid }, container);
    expect(pickAll(container, '.tray__item')).toHaveLength(3);
    cleanupContainers();
  });
});

/* ================================================================ *
 * kids タブ
 * ================================================================ */

function drawKids(db, kidId) {
  const container = makeContainer();
  renderKids(db, { kidId }, container);
  return container;
}

describe('tray: ゴミ箱', () => {
  it('ゴミ箱がドロップ先として置かれている', () => {
    const { db, kid } = makeDb();
    const zone = pick(drawTray(db, { kidId: kid }), '.trash');
    expect(zone.dataset.dropTarget).toBe('trash');
    cleanupContainers();
  });

  it('ふつうのときは案内だけ出る', () => {
    const { db, kid } = makeDb();
    const container = drawTray(db, { kidId: kid });
    expect(pick(container, '.trash__hint').textContent).toBe('ゴミばこ');
    expect(container.querySelector('.trash__mode')).toBeNull();
    expect(container.querySelector('.trash.is-mode')).toBeNull();
    cleanupContainers();
  });

  it('ゴミ箱の押しボタンがある', () => {
    const { db, kid } = makeDb();
    const can = pick(drawTray(db, { kidId: kid }), '[data-action="trash-can"]');
    expect(can.textContent).toBe('🗑');
    expect(can.getAttribute('aria-label')).toContain('ゴミばこ');
    cleanupContainers();
  });

  it('モードに入ると数と「けす」「やめる」が出る', () => {
    const { db, kid } = makeDb();
    const container = drawTray(db, { kidId: kid, trashMode: true, trashCount: 3 });
    expect(container.classList.contains('is-trash-mode')).toBeTruthy();
    expect(pick(container, '.trash').classList.contains('is-mode')).toBeTruthy();
    expect(pick(container, '.trash__count').textContent).toBe('3こ');
    expect(pick(container, '[data-action="trash-delete"]').textContent).toBe('けす');
    expect(pick(container, '[data-action="trash-exit"]').textContent).toBe('やめる');
    cleanupContainers();
  });

  it('0 個のときは「けす」が押せない', () => {
    const { db, kid } = makeDb();
    const container = drawTray(db, { kidId: kid, trashMode: true, trashCount: 0 });
    expect(pick(container, '[data-action="trash-delete"]').hasAttribute('disabled')).toBeTruthy();
    expect(pick(container, '.trash').classList.contains('is-armed')).toBeFalsy();
    cleanupContainers();
  });

  it('1 個以上えらぶと構えの見た目になる', () => {
    const { db, kid } = makeDb();
    const container = drawTray(db, { kidId: kid, trashMode: true, trashCount: 1 });
    expect(pick(container, '.trash').classList.contains('is-armed')).toBeTruthy();
    expect(pick(container, '[data-action="trash-delete"]').hasAttribute('disabled')).toBeFalsy();
    cleanupContainers();
  });

  it('モード中の読み上げは個数を伝える', () => {
    const { db, kid } = makeDb();
    const can = pick(drawTray(db, { kidId: kid, trashMode: true, trashCount: 2 }), '[data-action="trash-can"]');
    expect(can.getAttribute('aria-label')).toBe('えらんだ 2こ を けす');
    cleanupContainers();
  });

  it('ゴミ箱はマグネットの並びの外側にある（横スクロールで隠れない）', () => {
    const { db, kid } = makeDb();
    const container = drawTray(db, { kidId: kid });
    expect(pick(container, '.trash').parentElement).toBe(container);
    expect(container.querySelector('.tray__scroll .trash')).toBeNull();
    cleanupContainers();
  });

  it('再描画で増えない', () => {
    const { db, kid } = makeDb();
    const container = makeContainer();
    renderTray(db, { kidId: kid }, container);
    renderTray(db, { kidId: kid, trashMode: true, trashCount: 1 }, container);
    expect(pickAll(container, '.trash')).toHaveLength(1);
    cleanupContainers();
  });
});

describe('kids: タブ', () => {
  it('人数ぶんのタブが出る', () => {
    const { db, kidA } = makeTwoKidDb();
    expect(pickAll(drawKids(db, kidA), '.kids__tab')).toHaveLength(2);
    cleanupContainers();
  });

  it('名前が出る', () => {
    const { db, kidA } = makeTwoKidDb();
    const names = pickAll(drawKids(db, kidA), '.kids__tab').map((node) => node.textContent);
    expect(names).toEqual(['あお', 'はな']);
    cleanupContainers();
  });

  it('表示中のタブに印が付く', () => {
    const { db, kidB } = makeTwoKidDb();
    const active = pickAll(drawKids(db, kidB), '.kids__tab.is-active');
    expect(active).toHaveLength(1);
    expect(Number(active[0].dataset.kidId)).toBe(kidB);
    expect(active[0].getAttribute('aria-selected')).toBe('true');
    cleanupContainers();
  });

  it('タブの色が乗る', () => {
    const { db, kidA } = makeTwoKidDb();
    const tab = pick(drawKids(db, kidA), '.kids__tab');
    expect(tab.style.getPropertyValue('--tab-color')).toBe('var(--c-rose)');
    cleanupContainers();
  });

  it('1 人のときは is-single が付く', () => {
    const { db, kid } = makeDb();
    expect(drawKids(db, kid).classList.contains('is-single')).toBeTruthy();
    cleanupContainers();
  });

  it('ふやすボタンが出る', () => {
    const { db, kid } = makeDb();
    expect(pick(drawKids(db, kid), '[data-action="add-kid"]')).toBeTruthy();
    cleanupContainers();
  });

  it('上限に達するとふやすボタンが消える', () => {
    const db = createDb();
    for (let i = 0; i < MAX_KIDS; i++) addKid(db, { name: `こ${i}` });
    expect(drawKids(db, 1).querySelector('[data-action="add-kid"]')).toBeNull();
    cleanupContainers();
  });

  it('role が tablist になる', () => {
    const { db, kid } = makeDb();
    expect(drawKids(db, kid).getAttribute('role')).toBe('tablist');
    cleanupContainers();
  });

  it('再描画しても増殖しない', () => {
    const { db, kidA } = makeTwoKidDb();
    const container = makeContainer();
    renderKids(db, { kidId: kidA }, container);
    renderKids(db, { kidId: kidA }, container);
    expect(pickAll(container, '.kids__tab')).toHaveLength(2);
    cleanupContainers();
  });
});

/* ================================================================ *
 * settings
 * ================================================================ */

function openPanel(db, options = {}) {
  const mount = makeContainer();
  const changes = [];
  const panel = openSettings({
    db,
    mount,
    onChange: () => changes.push(1),
    ...options,
  });
  return { panel, changes, mount };
}

describe('settings: テーマカラー', () => {
  it('10 種類の見本が出る', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    expect(pickAll(panel.panel, '[data-action="pick-theme"]')).toHaveLength(THEMES.length);
    cleanupContainers();
  });

  it('見本に名前が入っている', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    const names = pickAll(panel.panel, '.settings__theme-name').map((n) => n.textContent);
    expect(names).toEqual(THEMES.map((theme) => theme.name));
    cleanupContainers();
  });

  it('見本のボタン自身に data-theme が付く（色が実物と一致する）', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    const ids = pickAll(panel.panel, '[data-action="pick-theme"]').map((n) => n.getAttribute('data-theme'));
    expect(ids).toEqual(THEMES.map((theme) => theme.id));
    cleanupContainers();
  });

  it('いまのテーマに印が付く', () => {
    const { db } = makeFilledDb();
    setTheme(db, 'mint');
    const { panel } = openPanel(db);
    const active = pickAll(panel.panel, '.settings__theme.is-active');
    expect(active).toHaveLength(1);
    expect(active[0].dataset.value).toBe('mint');
    expect(active[0].getAttribute('aria-pressed')).toBe('true');
    cleanupContainers();
  });

  it('選ぶと DB が変わる', () => {
    const { db } = makeFilledDb();
    const { panel, changes } = openPanel(db);
    click(pick(panel.panel, '[data-action="pick-theme"][data-value="sakura"]'));
    expect(db.settings.theme).toBe('sakura');
    expect(changes.length).toBeGreaterThan(0);
    cleanupContainers();
  });

  it('選ぶと onTheme が呼ばれる', () => {
    const { db } = makeFilledDb();
    const seen = [];
    const { panel } = openPanel(db, { onTheme: (id) => seen.push(id) });
    click(pick(panel.panel, '[data-action="pick-theme"][data-value="sky"]'));
    expect(seen).toEqual(['sky']);
    cleanupContainers();
  });

  it('どのテーマも選べる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    for (const theme of THEMES) {
      click(pick(panel.panel, `[data-action="pick-theme"][data-value="${theme.id}"]`));
      expect(db.settings.theme).toBe(theme.id);
    }
    cleanupContainers();
  });

  it('選び直すと印が移る', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    click(pick(panel.panel, '[data-action="pick-theme"][data-value="gray"]'));
    expect(pick(panel.panel, '.settings__theme.is-active').dataset.value).toBe('gray');
    click(pick(panel.panel, '[data-action="pick-theme"][data-value="mocha"]'));
    expect(pick(panel.panel, '.settings__theme.is-active').dataset.value).toBe('mocha');
    cleanupContainers();
  });
});

describe('settings: 設定パネル', () => {
  it('自動保存のことが書いてある', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    expect(panel.panel.textContent).toContain('自動で 保存');
    expect(panel.panel.textContent).toContain(`${MAX_PER_DAY}こまで`);
    cleanupContainers();
  });

  it('週のはじまりを変えられる', () => {
    const { db } = makeFilledDb();
    const { panel, changes } = openPanel(db);
    click(pick(panel.panel, '[data-action="week-start"][data-value="0"]'));
    expect(db.settings.weekStart).toBe(0);
    expect(changes.length).toBeGreaterThan(0);
    cleanupContainers();
  });

  it('いま選ばれている方に印が付く', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    const active = pick(panel.panel, '[data-action="week-start"].is-active');
    expect(active.dataset.value).toBe('1');
    cleanupContainers();
  });

  it('ラベル表示を切り替えられる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    click(pick(panel.panel, '[data-action="show-labels"][data-value="0"]'));
    expect(db.settings.showLabels).toBeFalsy();
    cleanupContainers();
  });

  it('子どもの一覧が出る', () => {
    const { db } = makeTwoKidDb();
    const { panel } = openPanel(db);
    const names = pickAll(panel.panel, '.settings__kid-name').map((input) => input.value);
    expect(names).toEqual(['あお', 'はな']);
    cleanupContainers();
  });

  it('名前を書き換えられる', () => {
    const { db, kid } = makeDb();
    const { panel } = openPanel(db);
    changeValue(pick(panel.panel, '.settings__kid-name'), 'あおくん');
    expect(listKids(db)[0].name).toBe('あおくん');
    expect(kid).toBeGreaterThan(0);
    cleanupContainers();
  });

  it('子どもをふやせる', () => {
    const { db } = makeDb();
    const { panel } = openPanel(db);
    click(pick(panel.panel, '[data-action="add-kid"]'));
    expect(db.kid.count).toBe(2);
    cleanupContainers();
  });

  it('1 人のときは削除ボタンが出ない', () => {
    const { db } = makeDb();
    const { panel } = openPanel(db);
    expect(panel.panel.querySelector('[data-action="remove-kid"]')).toBeNull();
    cleanupContainers();
  });

  it('子どもの削除は 2 回押しで確認する', () => {
    const { db, kidB } = makeTwoKidDb();
    const { panel } = openPanel(db);
    const button = pick(panel.panel, `[data-action="remove-kid"][data-kid-id="${kidB}"]`);
    click(button);
    expect(db.kid.count).toBe(2);
    const armed = pick(panel.panel, `[data-action="remove-kid"][data-kid-id="${kidB}"]`);
    expect(armed.textContent).toBe('ほんとうにけす');
    click(armed);
    expect(db.kid.count).toBe(1);
    cleanupContainers();
  });

  it('全消しは 2 回押しで確認する', () => {
    const { db } = makeFilledDb();
    let cleared = 0;
    const { panel } = openPanel(db, { onClearAll: () => (cleared += 1) });
    click(pick(panel.panel, '[data-action="clear-all"]'));
    expect(cleared).toBe(0);
    const armed = pick(panel.panel, '[data-action="clear-all"]');
    expect(armed.textContent).toBe('ほんとうに ぜんぶけす');
    click(armed);
    expect(cleared).toBe(1);
    cleanupContainers();
  });

  it('暗号化の状態を説明する', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db, { storageMode: 'plain' });
    expect(panel.panel.textContent).toContain('暗号化できない状態');
    cleanupContainers();
  });

  it('暗号化されているときはそう書く', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db, { storageMode: 'encrypted' });
    expect(panel.panel.textContent).toContain('AES-GCM');
    cleanupContainers();
  });

  it('取り込みモードを選べる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    click(pick(panel.panel, '[data-action="import-mode"][data-value="replace"]'));
    expect(panel.state.importMode).toBe('replace');
    cleanupContainers();
  });

  it('バックアップを「たす」で取り込める', () => {
    const source = makeFilledDb();
    const target = makeDb();
    const { panel } = openPanel(target.db);
    expect(panel.importText(exportText(source.db), 'merge')).toBeTruthy();
    expect(target.db.kid.count).toBe(2);
    expect(panel.panel.textContent).toContain('よみこみました');
    cleanupContainers();
  });

  it('バックアップを「いれかえ」で取り込める', () => {
    const source = makeFilledDb();
    const target = makeDb();
    let replaced = null;
    const { panel } = openPanel(target.db, { onReplaceDb: (next) => (replaced = next) });
    expect(panel.importText(exportText(source.db), 'replace')).toBeTruthy();
    expect(replaced).toBeTruthy();
    expect(replaced.place.count).toBe(4);
    cleanupContainers();
  });

  it('壊れたファイルは注意が出る', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    expect(panel.importText('{こわれてる', 'merge')).toBeFalsy();
    expect(pick(panel.panel, '.settings__error').textContent.length).toBeGreaterThan(0);
    cleanupContainers();
  });

  it('別のアプリのファイルは断る', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    expect(panel.importText(JSON.stringify({ kind: 'other', backupVersion: 1, data: {} }), 'merge')).toBeFalsy();
    expect(pick(panel.panel, '.settings__error').textContent).toContain('このアプリの');
    cleanupContainers();
  });

  it('× で閉じる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    click(pick(panel.panel, '.settings__close'));
    expect(panel.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('背景タップで閉じる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    click(pick(panel.root, '.modal__backdrop'));
    expect(panel.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('Escape で閉じる', () => {
    const { db } = makeFilledDb();
    const { panel } = openPanel(db);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(panel.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('取り込んだあとも一覧が正しい', () => {
    const source = makeDb();
    const target = makeDb();
    const { panel } = openPanel(target.db);
    panel.importText(exportText(source.db), 'merge');
    expect(listStickers(target.db).filter((s) => s.kidId === ALL_KIDS).length).toBeGreaterThan(0);
    cleanupContainers();
  });
});
