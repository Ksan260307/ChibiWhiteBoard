/**
 * 設定パネル。週のはじまり・ラベル表示・子どもの管理・バックアップ・全消し。
 *
 * 破壊的な操作（子どもを消す / 全部消す）は 2 度押しで確認する。
 * window.confirm は使わない（iPad の全画面表示で出ないことがあり、テストもしにくい）。
 */

import {
  MAX_KIDS,
  MAX_PER_DAY,
  THEMES,
  WEEK_START_MONDAY,
  WEEK_START_SUNDAY,
  addKid,
  colorName,
  listKids,
  removeKid,
  renameKid,
  setShowLabels,
  setTheme,
  setWeekStart,
} from '../store/soa.js';
import { BackupError, downloadBackup, importBackup, readFileText } from '../store/backup.js';
import { clear, el, trapFocus } from '../util/dom.js';

/**
 * @param {object} options
 * @param {any} options.db
 * @param {HTMLElement} [options.mount]
 * @param {'encrypted'|'plain'|'unknown'} [options.storageMode]
 * @param {(db?: any) => void} [options.onChange] DB が変わったとき（保存と再描画のため）
 * @param {(themeId: string) => void} [options.onTheme] テーマが変わったとき（<html> に反映するため）
 * @param {(db: any) => void} [options.onReplaceDb] 読み込みで DB を入れ替えたとき
 * @param {() => Promise<void>|void} [options.onClearAll]
 * @param {() => void} [options.onClose]
 */
export function openSettings(options) {
  let db = options.db;
  const mount = options.mount || document.body;
  const state = {
    confirmKidId: 0,
    confirmClear: false,
    importMode: /** @type {'replace'|'merge'} */ ('merge'),
    message: '',
    error: '',
  };

  const panel = el('div', {
    class: 'modal__panel settings',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'せってい',
  });
  const backdrop = el('div', { class: 'modal__backdrop', dataset: { action: 'close' } });
  const root = el('div', { class: 'modal' }, backdrop, panel);
  const releaseFocus = trapFocus(panel);

  function changed() {
    if (options.onChange) options.onChange(db);
  }

  function close() {
    releaseFocus();
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChangeEvent);
    window.removeEventListener('keydown', onKeyDown);
    if (root.parentNode) root.parentNode.removeChild(root);
    if (options.onClose) options.onClose();
  }

  /**
   * バックアップの文字列を取り込む。テストからも呼べるように外に出しておく。
   * @param {string} text
   * @param {'replace'|'merge'} mode
   */
  function importText(text, mode = state.importMode) {
    try {
      const result = importBackup(text, { mode, currentDb: db });
      if (mode === 'replace') {
        db = result.db;
        if (options.onReplaceDb) options.onReplaceDb(result.db);
      }
      const added = result.added;
      state.error = '';
      state.message = added
        ? `よみこみました（こども${added.kids}・マグネット${added.stickers}・よてい${added.places}）`
        : 'よみこみました';
      if (result.warnings.length) state.message += `／よみとばし ${result.warnings.length}件`;
      changed();
      paint();
      return true;
    } catch (error) {
      state.message = '';
      state.error = error instanceof BackupError ? error.message : `よみこめませんでした: ${error.message}`;
      paint();
      return false;
    }
  }

  async function onFilePicked(file) {
    if (!file) return;
    try {
      const text = await readFileText(file);
      importText(text);
    } catch (error) {
      state.error = error.message;
      paint();
    }
  }

  function onChangeEvent(event) {
    const target = /** @type {HTMLInputElement} */ (event.target);
    if (target.classList.contains('settings__file')) {
      onFilePicked(target.files && target.files[0]);
      return;
    }
    if (target.classList.contains('settings__kid-name')) {
      const kidId = Number(target.dataset.kidId);
      if (renameKid(db, kidId, target.value)) {
        changed();
        paint();
      }
    }
  }

  function onClick(event) {
    const node = /** @type {HTMLElement} */ (event.target).closest('[data-action]');
    if (!node || !root.contains(node)) return;
    const action = node.dataset.action;

    if (action === 'close') {
      close();
      return;
    }
    if (action === 'pick-theme') {
      if (setTheme(db, node.dataset.value)) {
        if (options.onTheme) options.onTheme(node.dataset.value);
        changed();
        paint();
      }
      return;
    }
    if (action === 'week-start') {
      setWeekStart(db, Number(node.dataset.value));
      changed();
      paint();
      return;
    }
    if (action === 'show-labels') {
      setShowLabels(db, node.dataset.value === '1');
      changed();
      paint();
      return;
    }
    if (action === 'add-kid') {
      if (addKid(db, {})) {
        changed();
        paint();
      }
      return;
    }
    if (action === 'remove-kid') {
      const kidId = Number(node.dataset.kidId);
      if (state.confirmKidId !== kidId) {
        state.confirmKidId = kidId;
        paint();
        return;
      }
      state.confirmKidId = 0;
      if (removeKid(db, kidId)) {
        changed();
      } else {
        state.error = 'ひとりめは けせません';
      }
      paint();
      return;
    }
    if (action === 'export') {
      downloadBackup(db);
      state.message = 'かきだしました';
      paint();
      return;
    }
    if (action === 'import-mode') {
      state.importMode = node.dataset.value === 'replace' ? 'replace' : 'merge';
      paint();
      return;
    }
    if (action === 'pick-file') {
      const input = panel.querySelector('.settings__file');
      if (input) input.click();
      return;
    }
    if (action === 'clear-all') {
      if (!state.confirmClear) {
        state.confirmClear = true;
        paint();
        return;
      }
      state.confirmClear = false;
      if (options.onClearAll) options.onClearAll();
      close();
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  function section(title, ...children) {
    return el(
      'section',
      { class: 'settings__section' },
      el('h3', { class: 'settings__heading', text: title }),
      ...children
    );
  }

  function toggleRow(action, value, current, label) {
    return el('button', {
      type: 'button',
      class: `settings__choice${String(value) === String(current) ? ' is-active' : ''}`,
      'aria-pressed': String(value) === String(current) ? 'true' : 'false',
      dataset: { action, value },
      text: label,
    });
  }

  function paint() {
    clear(panel);
    panel.appendChild(
      el(
        'div',
        { class: 'settings__top' },
        el('h2', { class: 'settings__title', text: 'せってい' }),
        el('button', {
          type: 'button',
          class: 'settings__close',
          dataset: { action: 'close' },
          'aria-label': 'とじる',
          text: '×',
        })
      )
    );

    if (state.message) panel.appendChild(el('p', { class: 'settings__note', role: 'status', text: state.message }));
    if (state.error) panel.appendChild(el('p', { class: 'settings__error', role: 'alert', text: state.error }));

    const themes = el('div', { class: 'settings__themes' });
    for (const theme of THEMES) {
      const active = db.settings.theme === theme.id;
      themes.appendChild(
        el(
          'button',
          {
            type: 'button',
            class: `settings__theme${active ? ' is-active' : ''}`,
            // ボタン自身に data-theme を付けると、中の色がそのテーマの変数になる
            'data-theme': theme.id,
            'aria-pressed': active ? 'true' : 'false',
            dataset: { action: 'pick-theme', value: theme.id },
          },
          el(
            'span',
            { class: 'settings__theme-chips', 'aria-hidden': 'true' },
            el('span', { class: 'settings__theme-chip settings__theme-chip--board' }),
            el('span', { class: 'settings__theme-chip settings__theme-chip--frame' }),
            el('span', { class: 'settings__theme-chip settings__theme-chip--accent' })
          ),
          el('span', { class: 'settings__theme-name', text: theme.name })
        )
      );
    }
    panel.appendChild(section('テーマカラー', themes));

    panel.appendChild(
      section(
        'しゅうのはじまり',
        el(
          'div',
          { class: 'settings__choices' },
          toggleRow('week-start', WEEK_START_MONDAY, db.settings.weekStart, '月ようび'),
          toggleRow('week-start', WEEK_START_SUNDAY, db.settings.weekStart, '日ようび')
        )
      )
    );

    panel.appendChild(
      section(
        'なまえの ひょうじ',
        el(
          'div',
          { class: 'settings__choices' },
          toggleRow('show-labels', '1', db.settings.showLabels ? '1' : '0', 'だす'),
          toggleRow('show-labels', '0', db.settings.showLabels ? '1' : '0', 'ださない')
        )
      )
    );

    const kids = listKids(db);
    const kidList = el('ul', { class: 'settings__kids' });
    for (const kid of kids) {
      kidList.appendChild(
        el(
          'li',
          { class: 'settings__kid' },
          el('span', {
            class: 'settings__kid-dot',
            style: { '--dot': `var(--c-${colorName(kid.color)})` },
            'aria-hidden': 'true',
          }),
          el('input', {
            class: 'settings__kid-name',
            type: 'text',
            value: kid.name,
            maxlength: '8',
            'aria-label': `${kid.name} のなまえ`,
            dataset: { kidId: kid.id },
          }),
          kids.length > 1
            ? el('button', {
                type: 'button',
                class: `settings__kid-remove${state.confirmKidId === kid.id ? ' is-armed' : ''}`,
                dataset: { action: 'remove-kid', kidId: kid.id },
                text: state.confirmKidId === kid.id ? 'ほんとうにけす' : 'けす',
              })
            : null
        )
      );
    }
    panel.appendChild(
      section(
        'こども',
        kidList,
        kids.length < MAX_KIDS
          ? el('button', { type: 'button', class: 'btn', dataset: { action: 'add-kid' }, text: 'こどもをふやす' })
          : null
      )
    );

    panel.appendChild(
      section(
        'バックアップ',
        el('p', {
          class: 'settings__desc',
          text: `予定は かえるたびに 自動で 保存され、つぎに ひらいたとき 自動で よみこまれます（1日に おけるのは ${MAX_PER_DAY}こまで）。データは この iPad の中だけに 暗号化して 入っているので、機種変更や 初期化で 消えます。ときどき ファイルに 書き出してください。`,
        }),
        el(
          'div',
          { class: 'settings__row' },
          el('button', { type: 'button', class: 'btn', dataset: { action: 'export' }, text: 'ファイルに かきだす' }),
          el('button', { type: 'button', class: 'btn', dataset: { action: 'pick-file' }, text: 'ファイルから よみこむ' })
        ),
        el(
          'div',
          { class: 'settings__choices' },
          toggleRow('import-mode', 'merge', state.importMode, 'いまのデータに たす'),
          toggleRow('import-mode', 'replace', state.importMode, 'いれかえる')
        ),
        el('input', { class: 'settings__file', type: 'file', accept: 'application/json,.json', hidden: true })
      )
    );

    panel.appendChild(
      section(
        'この iPad のデータ',
        el('p', {
          class: 'settings__desc',
          text:
            options.storageMode === 'plain'
              ? 'いまは 暗号化できない状態で 保存しています（https:// で ひらくと 暗号化されます）。'
              : 'AES-GCM で 暗号化して 保存しています。かぎは この端末の中だけに あり、取り出せません。',
        }),
        el('button', {
          type: 'button',
          class: `btn btn--danger${state.confirmClear ? ' is-armed' : ''}`,
          dataset: { action: 'clear-all' },
          text: state.confirmClear ? 'ほんとうに ぜんぶけす' : 'ぜんぶ けす',
        })
      )
    );
  }

  paint();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChangeEvent);
  window.addEventListener('keydown', onKeyDown);
  mount.appendChild(root);

  return { root, panel, close, importText, state };
}
