import { describe, it, expect } from './harness.js';
import {
  cleanupContainers,
  click,
  makeContainer,
  makeDb,
  makeTwoKidDb,
  pick,
  pickAll,
  type,
} from './fixtures.js';
import { openStickerEditor } from '../src/ui/editor-sticker.js';
import { EMOJI_CATEGORIES } from '../src/ui/emoji-catalog.js';
import { ALL_KIDS, MAX_LABEL_LEN, getSticker, graphemeLength, listStickers } from '../src/store/soa.js';

/**
 * @param {any} db
 * @param {object} [options]
 */
function open(db, options = {}) {
  const mount = makeContainer();
  const done = [];
  const deleted = [];
  const editor = openStickerEditor({
    db,
    mount,
    onDone: (id) => done.push(id),
    onDelete: (id) => deleted.push(id),
    ...options,
  });
  return { editor, mount, done, deleted };
}

describe('editor: 新規作成', () => {
  it('見出しが「つくる」になる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(pick(editor.panel, '.editor__title').textContent).toBe('マグネットをつくる');
    cleanupContainers();
  });

  it('削除ボタンは出ない', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(editor.panel.querySelector('[data-action="delete"]')).toBeNull();
    cleanupContainers();
  });

  it('カテゴリのタブが全部出る', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(pickAll(editor.panel, '[data-action="pick-category"]')).toHaveLength(EMOJI_CATEGORIES.length);
    cleanupContainers();
  });

  it('最初のカテゴリが選ばれている', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const active = pick(editor.panel, '[data-action="pick-category"].is-active');
    expect(active.dataset.categoryId).toBe(EMOJI_CATEGORIES[0].id);
    cleanupContainers();
  });

  it('カテゴリを切り替えると絵文字が変わる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const second = EMOJI_CATEGORIES[1];
    click(pick(editor.panel, `[data-category-id="${second.id}"]`));
    const emojis = pickAll(editor.panel, '[data-action="pick-emoji"]').map((node) => node.dataset.emoji);
    expect(emojis).toEqual(second.emojis);
    cleanupContainers();
  });

  it('絵文字を選ぶと印が付く', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    expect(editor.draft.emoji).toBe(EMOJI_CATEGORIES[0].emojis[0]);
    expect(pick(editor.panel, '[data-action="pick-emoji"].is-active')).toBeTruthy();
    cleanupContainers();
  });

  it('プレビューに絵文字が出る', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    expect(pick(editor.panel, '.editor__preview .token__emoji').textContent).toBe(
      EMOJI_CATEGORIES[0].emojis[0]
    );
    cleanupContainers();
  });

  it('自由入力の絵文字を受け付ける', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    type(pick(editor.panel, '.editor__emoji-input'), '🦖');
    expect(editor.draft.emoji).toBe('🦖');
    cleanupContainers();
  });

  it('自由入力に 2 文字入れたら 1 文字目を使う', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    type(pick(editor.panel, '.editor__emoji-input'), '🦖🐧');
    expect(editor.draft.emoji).toBe('🦖');
    cleanupContainers();
  });

  it('自由入力の maxlength は連結絵文字を切らない長さ', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__emoji-input');
    const family = '👨‍👩‍👧‍👦';
    expect(Number(input.getAttribute('maxlength'))).toBeGreaterThanOrEqual(family.length);
    type(input, family);
    expect(editor.draft.emoji).toBe(family);
    cleanupContainers();
  });

  it('ラベルを打つとプレビューに出る', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    type(pick(editor.panel, '.editor__label-input'), 'すいえい');
    expect(pick(editor.panel, '.editor__preview .token__label').textContent).toBe('すいえい');
    cleanupContainers();
  });

  it('色を選べる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pickAll(editor.panel, '[data-action="pick-color"]')[5]);
    expect(editor.draft.color).toBe(5);
    cleanupContainers();
  });

  it('色は 12 個ある', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(pickAll(editor.panel, '[data-action="pick-color"]')).toHaveLength(12);
    cleanupContainers();
  });

  it('子どもが 1 人なら対象の選択は出ない', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(editor.panel.querySelector('[data-action="pick-owner"]')).toBeNull();
    cleanupContainers();
  });

  it('子どもが 2 人なら対象を選べる', () => {
    const { db, kidA } = makeTwoKidDb();
    const { editor } = open(db);
    const owners = pickAll(editor.panel, '[data-action="pick-owner"]');
    expect(owners).toHaveLength(3);
    click(owners[1]);
    expect(editor.draft.kidId).toBe(kidA);
    cleanupContainers();
  });

  it('既定の対象は「みんな」', () => {
    const { db } = makeTwoKidDb();
    const { editor } = open(db);
    expect(editor.draft.kidId).toBe(ALL_KIDS);
    cleanupContainers();
  });

  it('kidId を渡すとその子が既定になる', () => {
    const { db, kidB } = makeTwoKidDb();
    const { editor } = open(db, { kidId: kidB });
    expect(editor.draft.kidId).toBe(kidB);
    cleanupContainers();
  });
});

describe('editor: 保存', () => {
  it('絵文字が無いと保存できず注意が出る', () => {
    const { db } = makeDb();
    const before = db.sticker.count;
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="save"]'));
    expect(db.sticker.count).toBe(before);
    expect(pick(editor.panel, '.editor__error').textContent).toMatch(/アイコン/);
    expect(done).toHaveLength(0);
    expect(editor.root.parentNode).toBeTruthy();
    cleanupContainers();
  });

  it('絵文字を選べば保存できる', () => {
    const { db } = makeDb();
    const before = db.sticker.count;
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    type(pick(editor.panel, '.editor__label-input'), 'すいえい');
    click(pickAll(editor.panel, '[data-action="pick-color"]')[6]);
    click(pick(editor.panel, '[data-action="save"]'));
    expect(db.sticker.count).toBe(before + 1);
    expect(done).toHaveLength(1);
    const created = getSticker(db, done[0]);
    expect(created.label).toBe('すいえい');
    expect(created.color).toBe(6);
    cleanupContainers();
  });

  it('保存するとモーダルが閉じる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    click(pick(editor.panel, '[data-action="save"]'));
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('選んだ対象が保存される', () => {
    const { db, kidB } = makeTwoKidDb();
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    click(pick(editor.panel, `[data-action="pick-owner"][data-kid-id="${kidB}"]`));
    click(pick(editor.panel, '[data-action="save"]'));
    expect(getSticker(db, done[0]).kidId).toBe(kidB);
    cleanupContainers();
  });

  it('選んだ色を覚えて次の既定になる', () => {
    const { db } = makeDb();
    const first = open(db);
    click(pick(first.editor.panel, '[data-action="pick-emoji"]'));
    click(pickAll(first.editor.panel, '[data-action="pick-color"]')[8]);
    click(pick(first.editor.panel, '[data-action="save"]'));
    expect(db.settings.lastColor).toBe(8);

    const second = open(db);
    expect(second.editor.draft.color).toBe(8);
    expect(pickAll(second.editor.panel, '[data-action="pick-color"]')[8].classList.contains('is-active')).toBeTruthy();
    cleanupContainers();
  });

  it('編集のときは覚えた色ではなく今の色から始まる', () => {
    const { db, piano } = makeDb();
    db.settings.lastColor = 3;
    const { editor } = open(db, { stickerId: piano });
    expect(editor.draft.color).toBe(9);
    cleanupContainers();
  });

  it('保存しなければ色は覚えない', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pickAll(editor.panel, '[data-action="pick-color"]')[7]);
    click(pick(editor.panel, '[data-action="cancel"]'));
    expect(db.settings.lastColor).toBe(0);
    cleanupContainers();
  });

  it('ラベルは前後の空白が落ちる', () => {
    const { db } = makeDb();
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    type(pick(editor.panel, '.editor__label-input'), '  たいそう  ');
    click(pick(editor.panel, '[data-action="save"]'));
    expect(getSticker(db, done[0]).label).toBe('たいそう');
    cleanupContainers();
  });
});

describe('editor: 長いなまえの扱い', () => {
  it('残り文字数が出る', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(pick(editor.panel, '.editor__counter').textContent).toBe(`0 / ${MAX_LABEL_LEN}`);
    type(pick(editor.panel, '.editor__label-input'), 'ようちえん');
    expect(pick(editor.panel, '.editor__counter').textContent).toBe(`5 / ${MAX_LABEL_LEN}`);
    cleanupContainers();
  });

  it('上限に達すると数え表示が警告色になる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    type(pick(editor.panel, '.editor__label-input'), 'あ'.repeat(MAX_LABEL_LEN));
    const counter = pick(editor.panel, '.editor__counter');
    expect(counter.textContent).toBe(`${MAX_LABEL_LEN} / ${MAX_LABEL_LEN}`);
    expect(counter.classList.contains('is-full')).toBeTruthy();
    cleanupContainers();
  });

  it('上限を超えた入力はその場で切られる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    type(input, 'あ'.repeat(MAX_LABEL_LEN + 8));
    expect(graphemeLength(input.value)).toBe(MAX_LABEL_LEN);
    expect(editor.draft.label).toBe(input.value);
    cleanupContainers();
  });

  it('切ったときは理由を出す', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(pick(editor.panel, '.editor__label-note').hidden).toBeTruthy();
    type(pick(editor.panel, '.editor__label-input'), 'あ'.repeat(MAX_LABEL_LEN + 3));
    const note = pick(editor.panel, '.editor__label-note');
    expect(note.hidden).toBeFalsy();
    expect(note.textContent).toContain(`${MAX_LABEL_LEN}文字`);
    cleanupContainers();
  });

  it('短くし直すと理由が消える', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    type(input, 'あ'.repeat(MAX_LABEL_LEN + 3));
    type(input, 'ピアノ');
    expect(pick(editor.panel, '.editor__label-note').hidden).toBeTruthy();
    cleanupContainers();
  });

  it('絵文字入りのなまえも書記素で数える', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    type(input, '🎂🎁🌈');
    expect(pick(editor.panel, '.editor__counter').textContent).toBe(`3 / ${MAX_LABEL_LEN}`);
    expect(input.value).toBe('🎂🎁🌈');
    cleanupContainers();
  });

  it('打っている途中の空白は消えない（つづけて入力できる）', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    type(input, 'ピアノ ');
    expect(input.value).toBe('ピアノ ');
    type(input, 'ピアノ きょう');
    expect(input.value).toBe('ピアノ きょう');
    cleanupContainers();
  });

  it('改行やタブは空白 1 つにする', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    type(input, 'ピアノ\tきょうしつ');
    expect(input.value).toBe('ピアノ きょうしつ');
    cleanupContainers();
  });

  it('保存のときに前後の空白は落ちる', () => {
    const { db } = makeDb();
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    type(pick(editor.panel, '.editor__label-input'), ' ピアノ ');
    click(pick(editor.panel, '[data-action="save"]'));
    expect(getSticker(db, done[0]).label).toBe('ピアノ');
    cleanupContainers();
  });

  it('maxlength は書記素の制限より広めに取る（絵文字で早く止まらない）', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    const input = pick(editor.panel, '.editor__label-input');
    expect(Number(input.getAttribute('maxlength'))).toBeGreaterThan(MAX_LABEL_LEN);
    cleanupContainers();
  });

  it('長いなまえで保存しても上限までに収まる', () => {
    const { db } = makeDb();
    const { editor, done } = open(db);
    click(pick(editor.panel, '[data-action="pick-emoji"]'));
    type(pick(editor.panel, '.editor__label-input'), 'あ'.repeat(30));
    click(pick(editor.panel, '[data-action="save"]'));
    expect(graphemeLength(getSticker(db, done[0]).label)).toBe(MAX_LABEL_LEN);
    cleanupContainers();
  });

  it('プレビューの段階も長さで変わる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    type(pick(editor.panel, '.editor__label-input'), 'ピアノ');
    expect(pick(editor.panel, '.editor__preview .token').dataset.labelLen).toBe('short');
    type(pick(editor.panel, '.editor__label-input'), 'あ'.repeat(MAX_LABEL_LEN));
    expect(pick(editor.panel, '.editor__preview .token').dataset.labelLen).toBe('xlong');
    cleanupContainers();
  });
});

describe('editor: 編集', () => {
  it('いまの値が入っている', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    expect(editor.draft.emoji).toBe('🎹');
    expect(editor.draft.label).toBe('ピアノ');
    expect(editor.draft.color).toBe(9);
    expect(pick(editor.panel, '.editor__label-input').value).toBe('ピアノ');
    cleanupContainers();
  });

  it('見出しが「なおす」になる', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    expect(pick(editor.panel, '.editor__title').textContent).toBe('マグネットをなおす');
    cleanupContainers();
  });

  it('保存すると上書きされる', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    type(pick(editor.panel, '.editor__label-input'), 'バイオリン');
    type(pick(editor.panel, '.editor__emoji-input'), '🎻');
    click(pick(editor.panel, '[data-action="save"]'));
    const sticker = getSticker(db, piano);
    expect(sticker.label).toBe('バイオリン');
    expect(sticker.emoji).toBe('🎻');
    expect(db.sticker.count).toBe(3);
    cleanupContainers();
  });

  it('やめると何も変わらない', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    type(pick(editor.panel, '.editor__label-input'), 'べつのなまえ');
    click(pick(editor.panel, '[data-action="cancel"]'));
    expect(getSticker(db, piano).label).toBe('ピアノ');
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('削除は 2 回押さないと消えない', () => {
    const { db, piano } = makeDb();
    const { editor, deleted } = open(db, { stickerId: piano });
    click(pick(editor.panel, '[data-action="delete"]'));
    expect(db.sticker.count).toBe(3);
    const armed = pick(editor.panel, '[data-action="delete"]');
    expect(armed.textContent).toBe('ほんとうにけす');
    expect(armed.classList.contains('is-armed')).toBeTruthy();
    click(armed);
    expect(db.sticker.count).toBe(2);
    expect(deleted).toEqual([piano]);
    cleanupContainers();
  });

  it('削除するとモーダルが閉じる', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    click(pick(editor.panel, '[data-action="delete"]'));
    click(pick(editor.panel, '[data-action="delete"]'));
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('消したオブジェクトは一覧から消える', () => {
    const { db, piano } = makeDb();
    const { editor } = open(db, { stickerId: piano });
    click(pick(editor.panel, '[data-action="delete"]'));
    click(pick(editor.panel, '[data-action="delete"]'));
    expect(listStickers(db).some((s) => s.id === piano)).toBeFalsy();
    expect(listStickers(db)).toHaveLength(2);
    cleanupContainers();
  });
});

describe('editor: 閉じ方', () => {
  it('背景をタップすると閉じる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    click(pick(editor.root, '.modal__backdrop'));
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('Escape で閉じる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('close() を呼んでも閉じる', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    editor.close();
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('閉じたあとの Escape は他に影響しない', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    editor.close();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(editor.root.parentNode).toBeNull();
    cleanupContainers();
  });

  it('onClose が呼ばれる', () => {
    const { db } = makeDb();
    let closed = 0;
    const { editor } = open(db, { onClose: () => (closed += 1) });
    editor.close();
    expect(closed).toBe(1);
    cleanupContainers();
  });

  it('モーダルには dialog の役割が付く', () => {
    const { db } = makeDb();
    const { editor } = open(db);
    expect(editor.panel.getAttribute('role')).toBe('dialog');
    expect(editor.panel.getAttribute('aria-modal')).toBe('true');
    cleanupContainers();
  });
});
