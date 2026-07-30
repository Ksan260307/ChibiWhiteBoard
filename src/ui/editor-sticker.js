/**
 * オブジェクト（丸いマグネット）の作成・編集。
 *
 * DB の更新はこのモジュールの中で行い、終わったら onDone(id) を呼ぶ。
 * テストは mount にコンテナを渡して、ボタンを click() して DB を見るだけでよい。
 */

import {
  ALL_KIDS,
  MAX_LABEL_LEN,
  PALETTE,
  addSticker,
  clampColor,
  colorName,
  getSticker,
  graphemeLength,
  listKids,
  normalizeEmoji,
  normalizeLabel,
  removeSticker,
  setLastColor,
  truncateGraphemes,
  updateSticker,
} from '../store/soa.js';
import { clear, el, trapFocus } from '../util/dom.js';
import { DEFAULT_CATEGORY_ID, EMOJI_CATEGORIES } from './emoji-catalog.js';
import { renderToken } from './token.js';

/**
 * @param {object} options
 * @param {any} options.db
 * @param {HTMLElement} [options.mount] 既定は document.body
 * @param {number} [options.stickerId] 省略すると新規作成
 * @param {number} [options.kidId] 新規作成時の既定の対象
 * @param {(id: number) => void} [options.onDone]
 * @param {(id: number) => void} [options.onDelete]
 * @param {() => void} [options.onClose]
 */
export function openStickerEditor(options) {
  const db = options.db;
  const mount = options.mount || document.body;
  const editing = options.stickerId ? getSticker(db, options.stickerId) : null;

  const draft = {
    emoji: editing ? editing.emoji : '',
    label: editing ? editing.label : '',
    // 新規作成のときは、前回えらんだ色から始める
    color: editing ? editing.color : clampColor(db.settings.lastColor),
    kidId: editing ? editing.kidId : options.kidId ?? ALL_KIDS,
    categoryId: DEFAULT_CATEGORY_ID,
    confirmDelete: false,
    error: '',
  };
  /** 文字数の上限で切ったことを知らせているか */
  let overLimit = false;

  const panel = el('div', {
    class: 'modal__panel editor',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': editing ? 'マグネットをなおす' : 'マグネットをつくる',
  });
  const backdrop = el('div', { class: 'modal__backdrop', dataset: { action: 'cancel' } });
  const root = el('div', { class: 'modal' }, backdrop, panel);

  const releaseFocus = trapFocus(panel);

  function close() {
    releaseFocus();
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    window.removeEventListener('keydown', onKeyDown);
    if (root.parentNode) root.parentNode.removeChild(root);
    if (options.onClose) options.onClose();
  }

  function save() {
    const emoji = normalizeEmoji(draft.emoji);
    if (emoji === '') {
      draft.error = 'アイコンをえらんでね';
      paint();
      return;
    }
    const payload = {
      emoji,
      label: normalizeLabel(draft.label),
      color: draft.color,
      kidId: draft.kidId,
    };
    let id = 0;
    if (editing) {
      id = updateSticker(db, editing.id, payload) ? editing.id : 0;
    } else {
      id = addSticker(db, payload);
    }
    if (!id) {
      draft.error = 'ほぞんできませんでした（いっぱいかも）';
      paint();
      return;
    }
    // 次に作るときも同じ色から始められるように覚えておく
    setLastColor(db, draft.color);
    close();
    if (options.onDone) options.onDone(id);
  }

  function doDelete() {
    if (!editing) return;
    if (!draft.confirmDelete) {
      draft.confirmDelete = true;
      paint();
      return;
    }
    const id = editing.id;
    removeSticker(db, id);
    close();
    if (options.onDelete) options.onDelete(id);
  }

  function onClick(event) {
    const target = /** @type {HTMLElement} */ (event.target).closest('[data-action]');
    if (!target || !root.contains(target)) return;
    const action = target.dataset.action;
    if (action === 'cancel') {
      close();
      return;
    }
    if (action === 'save') {
      save();
      return;
    }
    if (action === 'delete') {
      doDelete();
      return;
    }
    if (action === 'pick-category') {
      draft.categoryId = target.dataset.categoryId;
      paint();
      return;
    }
    if (action === 'pick-emoji') {
      draft.emoji = target.dataset.emoji;
      draft.error = '';
      paint();
      return;
    }
    if (action === 'pick-color') {
      draft.color = Number(target.dataset.color);
      paint();
      return;
    }
    if (action === 'pick-owner') {
      draft.kidId = Number(target.dataset.kidId);
      paint();
    }
  }

  function onInput(event) {
    const target = /** @type {HTMLInputElement} */ (event.target);
    if (target.classList.contains('editor__emoji-input')) {
      const emoji = normalizeEmoji(target.value);
      if (emoji !== '') {
        draft.emoji = emoji;
        draft.error = '';
        paintPreview();
      }
      return;
    }
    if (target.classList.contains('editor__label-input')) {
      // maxlength は UTF-16 の数なので、絵文字入りだと数がずれる。
      // 書記素で数え直して、超えた分はその場で切る（黙って消えるより分かりやすい）。
      //
      // 入力中は空白を詰めない。詰めると「ピアノ 」と打った直後に空白が消えて
      // 「ピアノ きょうしつ」と打てなくなる。整えるのは保存のときだけ。
      const oneLine = target.value.replace(/[\r\n\t]+/g, ' ');
      const capped = truncateGraphemes(oneLine, MAX_LABEL_LEN);
      overLimit = graphemeLength(oneLine) > MAX_LABEL_LEN;
      if (capped !== target.value) target.value = capped;
      draft.label = capped;
      paintPreview();
      paintCounter();
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  /** ラベルの残り文字数を出す（入力中に全体は作り直さない） */
  function paintCounter() {
    const counter = panel.querySelector('.editor__counter');
    if (!counter) return;
    const used = graphemeLength(draft.label);
    counter.textContent = `${used} / ${MAX_LABEL_LEN}`;
    counter.classList.toggle('is-full', used >= MAX_LABEL_LEN);
    const note = panel.querySelector('.editor__label-note');
    if (note) note.hidden = !overLimit;
  }

  /** プレビューだけ差し替える（入力中に全体を作り直すとフォーカスが飛ぶ） */
  function paintPreview() {
    const holder = panel.querySelector('.editor__preview');
    if (!holder) return;
    clear(holder);
    holder.appendChild(
      renderToken({
        emoji: draft.emoji || '？',
        label: normalizeLabel(draft.label),
        color: draft.color,
        size: 'lg',
      })
    );
  }

  function paint() {
    clear(panel);

    panel.appendChild(
      el(
        'div',
        { class: 'editor__top' },
        el('div', { class: 'editor__preview' }),
        el(
          'div',
          { class: 'editor__title-box' },
          el('h2', { class: 'editor__title', text: editing ? 'マグネットをなおす' : 'マグネットをつくる' }),
          draft.error ? el('p', { class: 'editor__error', role: 'alert', text: draft.error }) : null
        )
      )
    );

    /* --- アイコン --- */
    const cats = el('div', { class: 'editor__cats', role: 'tablist', 'aria-label': 'アイコンのしゅるい' });
    for (const category of EMOJI_CATEGORIES) {
      cats.appendChild(
        el('button', {
          type: 'button',
          role: 'tab',
          class: `editor__cat${category.id === draft.categoryId ? ' is-active' : ''}`,
          'aria-selected': category.id === draft.categoryId ? 'true' : 'false',
          dataset: { action: 'pick-category', categoryId: category.id },
          text: category.name,
        })
      );
    }

    const current = EMOJI_CATEGORIES.find((c) => c.id === draft.categoryId) || EMOJI_CATEGORIES[0];
    const grid = el('div', { class: 'editor__emojis' });
    for (const emoji of current.emojis) {
      grid.appendChild(
        el('button', {
          type: 'button',
          class: `editor__emoji${emoji === draft.emoji ? ' is-active' : ''}`,
          'aria-pressed': emoji === draft.emoji ? 'true' : 'false',
          'aria-label': emoji,
          dataset: { action: 'pick-emoji', emoji },
          text: emoji,
        })
      );
    }

    panel.appendChild(
      el(
        'section',
        { class: 'editor__section' },
        el('h3', { class: 'editor__heading', text: 'アイコン' }),
        cats,
        grid,
        el(
          'label',
          { class: 'editor__field' },
          el('span', { class: 'editor__field-name', text: 'じぶんでいれる' }),
          el('input', {
            class: 'editor__emoji-input',
            type: 'text',
            inputmode: 'text',
            // 👨‍👩‍👧‍👦 のような連結絵文字は 11 コード単位あるので、短く切らない
            maxlength: '32',
            placeholder: '🐶',
            value: draft.emoji,
          })
        )
      )
    );

    /* --- なまえ --- */
    panel.appendChild(
      el(
        'section',
        { class: 'editor__section' },
        el(
          'div',
          { class: 'editor__label-head' },
          el('h3', { class: 'editor__heading', text: 'なまえ' }),
          el('span', { class: 'editor__counter', 'aria-live': 'polite' })
        ),
        el('input', {
          class: 'editor__label-input',
          type: 'text',
          // 絵文字を混ぜても足りるように少し多めに取り、実際の制限は入力時に書記素で見る
          maxlength: String(MAX_LABEL_LEN * 4),
          placeholder: 'ようちえん',
          value: draft.label,
        }),
        el('p', {
          class: 'editor__label-note',
          role: 'status',
          hidden: !overLimit,
          text: `なまえは ${MAX_LABEL_LEN}文字までです`,
        })
      )
    );

    /* --- いろ --- */
    const colors = el('div', { class: 'editor__colors' });
    for (let i = 0; i < PALETTE.length; i++) {
      colors.appendChild(
        el('button', {
          type: 'button',
          class: `editor__color${i === draft.color ? ' is-active' : ''}`,
          style: { '--swatch': `var(--c-${colorName(i)})` },
          'aria-pressed': i === draft.color ? 'true' : 'false',
          'aria-label': PALETTE[i],
          dataset: { action: 'pick-color', color: i },
        })
      );
    }
    panel.appendChild(
      el(
        'section',
        { class: 'editor__section' },
        el('h3', { class: 'editor__heading', text: 'いろ' }),
        colors
      )
    );

    /* --- だれの --- */
    const kids = listKids(db);
    if (kids.length > 1) {
      const owners = el('div', { class: 'editor__owners' });
      owners.appendChild(
        el('button', {
          type: 'button',
          class: `editor__owner${draft.kidId === ALL_KIDS ? ' is-active' : ''}`,
          'aria-pressed': draft.kidId === ALL_KIDS ? 'true' : 'false',
          dataset: { action: 'pick-owner', kidId: ALL_KIDS },
          text: 'みんな',
        })
      );
      for (const kid of kids) {
        owners.appendChild(
          el('button', {
            type: 'button',
            class: `editor__owner${draft.kidId === kid.id ? ' is-active' : ''}`,
            'aria-pressed': draft.kidId === kid.id ? 'true' : 'false',
            dataset: { action: 'pick-owner', kidId: kid.id },
            text: kid.name,
          })
        );
      }
      panel.appendChild(
        el(
          'section',
          { class: 'editor__section' },
          el('h3', { class: 'editor__heading', text: 'だれの' }),
          owners
        )
      );
    }

    /* --- ボタン --- */
    panel.appendChild(
      el(
        'footer',
        { class: 'editor__footer' },
        editing
          ? el('button', {
              type: 'button',
              class: `btn btn--danger${draft.confirmDelete ? ' is-armed' : ''}`,
              dataset: { action: 'delete' },
              text: draft.confirmDelete ? 'ほんとうにけす' : 'けす',
            })
          : null,
        el('span', { class: 'editor__spacer' }),
        el('button', { type: 'button', class: 'btn', dataset: { action: 'cancel' }, text: 'やめる' }),
        el('button', { type: 'button', class: 'btn btn--primary', dataset: { action: 'save' }, text: 'できた' })
      )
    );

    paintPreview();
    paintCounter();
  }

  paint();
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  window.addEventListener('keydown', onKeyDown);
  mount.appendChild(root);

  const focusTarget = panel.querySelector('.editor__emoji, .btn--primary');
  if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();

  return { root, panel, close, draft, save };
}
