/**
 * 起動とイベント配線。
 *
 * ここは「状態を持って、描き直して、保存する」だけに徹する。
 * 判断のロジックは store/ と ui/drag.js に置いてある。
 */

import {
  activeKidId,
  addKid,
  clearDay,
  listPlacements,
  listStickers,
  movePlacement,
  placeSticker,
  removePlacement,
  setActiveKid,
  togglePlaceDone,
} from './store/soa.js';
import { createPersistence } from './store/persist.js';
import { renderKids } from './ui/kids.js';
import { renderTray } from './ui/tray.js';
import { renderWeek, weekMonthText, weekRangeText } from './ui/board-week.js';
import { monthMonthText, monthRangeText, renderMonth } from './ui/board-month.js';
import { attachDrag } from './ui/drag.js';
import { cloneForGhost } from './ui/token.js';
import { openStickerEditor } from './ui/editor-sticker.js';
import { openSettings } from './ui/settings.js';
import { addMonths, todayDay } from './util/date.js';
import { el, qs } from './util/dom.js';

const dom = {
  app: qs('.app'),
  monthTag: qs('#month-tag'),
  kids: qs('#kids'),
  range: qs('#range'),
  board: qs('#board'),
  boardTitle: qs('#board-title-text'),
  tray: qs('#tray'),
  banner: qs('#banner'),
  toast: qs('#toast'),
  modeBtn: qs('#btn-mode'),
};

const view = {
  mode: /** @type {'week'|'month'} */ ('week'),
  anchorDay: todayDay(),
  kidId: 0,
  selectedStickerId: 0,
};

/** @type {any} */
let db = null;
/** @type {ReturnType<typeof createPersistence>} */
let persistence = null;
/** @type {any} */
let dragController = null;
/** 直前に長押しで空にした日（もどす用） */
let lastCleared = null;
let toastTimer = null;

/* ------------------------------------------------------------------ *
 * 描画
 * ------------------------------------------------------------------ */

function boardView() {
  return {
    anchorDay: view.anchorDay,
    kidId: view.kidId,
    weekStart: db.settings.weekStart,
    today: todayDay(),
    showLabels: db.settings.showLabels,
    selectedStickerId: view.selectedStickerId,
  };
}

function render() {
  view.kidId = activeKidId(db);
  const bv = boardView();

  renderKids(db, { kidId: view.kidId }, dom.kids);

  dom.board.className = 'board__view';
  if (view.mode === 'week') renderWeek(db, bv, dom.board);
  else renderMonth(db, bv, dom.board);

  renderTray(
    db,
    { kidId: view.kidId, selectedStickerId: view.selectedStickerId, showLabels: db.settings.showLabels },
    dom.tray
  );

  const monthText = view.mode === 'week' ? weekMonthText(bv) : monthMonthText(bv);
  dom.monthTag.querySelector('.monthtag__num').textContent = monthText;
  dom.range.textContent = view.mode === 'week' ? weekRangeText(bv) : monthRangeText(bv);
  dom.modeBtn.textContent = view.mode === 'week' ? 'つき' : 'しゅう';
  dom.boardTitle.textContent = view.mode === 'week' ? db.settings.boardTitle : 'こんげつのよてい';
}

function save() {
  if (persistence) persistence.scheduleSave(db);
}

/* ------------------------------------------------------------------ *
 * お知らせ
 * ------------------------------------------------------------------ */

/**
 * @param {string} message
 * @param {{label: string, onClick: () => void}} [action]
 */
function toast(message, action) {
  if (toastTimer) clearTimeout(toastTimer);
  dom.toast.textContent = '';
  dom.toast.appendChild(el('span', { text: message }));
  if (action) {
    dom.toast.appendChild(
      el('button', { type: 'button', class: 'toast__action', text: action.label, on: { click: action.onClick } })
    );
  }
  dom.toast.hidden = false;
  toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, action ? 6000 : 2400);
}

/**
 * @param {string} message
 */
function banner(message) {
  dom.banner.textContent = '';
  dom.banner.appendChild(el('span', { text: message }));
  dom.banner.appendChild(
    el('button', {
      type: 'button',
      class: 'toast__action',
      text: 'とじる',
      on: {
        click: () => {
          dom.banner.hidden = true;
        },
      },
    })
  );
  dom.banner.hidden = false;
}

/* ------------------------------------------------------------------ *
 * ドラッグ / タップの結果を DB に反映する
 * ------------------------------------------------------------------ */

/**
 * @param {any} action
 */
function handleAction(action) {
  switch (action.type) {
    case 'selectSticker':
      view.selectedStickerId = action.stickerId;
      render();
      break;

    case 'deselect':
      view.selectedStickerId = 0;
      render();
      break;

    case 'place': {
      const id = placeSticker(db, {
        kidId: action.kidId,
        day: action.day,
        stickerId: action.stickerId,
      });
      if (!id) {
        toast('この日は もういっぱいです');
      } else {
        save();
      }
      render();
      break;
    }

    case 'movePlacement': {
      if (!movePlacement(db, action.placeId, { kidId: action.kidId, day: action.day })) {
        toast('ここには うつせません');
      } else {
        save();
      }
      render();
      break;
    }

    case 'removePlacement':
      if (removePlacement(db, action.placeId)) save();
      render();
      break;

    case 'toggleDone':
      if (togglePlaceDone(db, action.placeId)) save();
      render();
      break;

    case 'editSticker':
      openEditor(action.stickerId);
      break;

    case 'openDay':
      if (view.mode === 'month') {
        view.mode = 'week';
        view.anchorDay = action.day;
        render();
      }
      break;

    case 'requestClearDay': {
      const items = listPlacements(db, action.kidId, action.day);
      if (items.length === 0) break;
      lastCleared = {
        kidId: action.kidId,
        day: action.day,
        items: items.map((item) => ({ stickerId: item.stickerId, done: item.done })),
      };
      clearDay(db, action.kidId, action.day);
      save();
      render();
      toast(`${items.length}こ けしました`, { label: 'もどす', onClick: undoClear });
      break;
    }

    case 'cancelDrag':
      render();
      break;

    default:
      break;
  }
}

function undoClear() {
  if (!lastCleared) return;
  for (const item of lastCleared.items) {
    placeSticker(db, {
      kidId: lastCleared.kidId,
      day: lastCleared.day,
      stickerId: item.stickerId,
      done: item.done,
    });
  }
  lastCleared = null;
  save();
  render();
  dom.toast.hidden = true;
}

/* ------------------------------------------------------------------ *
 * モーダル
 * ------------------------------------------------------------------ */

/**
 * @param {number} [stickerId]
 */
function openEditor(stickerId) {
  openStickerEditor({
    db,
    stickerId,
    kidId: view.kidId,
    onDone: (id) => {
      view.selectedStickerId = id;
      if (dragController) dragController.dispatch({ type: 'select', stickerId: id });
      save();
      render();
    },
    onDelete: () => {
      view.selectedStickerId = 0;
      if (dragController) dragController.dispatch({ type: 'select', stickerId: 0 });
      save();
      render();
    },
  });
}

function openSettingsPanel() {
  openSettings({
    db,
    storageMode: persistence ? persistence.mode : 'unknown',
    onChange: () => {
      save();
      render();
    },
    onReplaceDb: (next) => {
      db = next;
      view.selectedStickerId = 0;
      view.kidId = activeKidId(db);
      if (persistence) persistence.saveNow(db);
      render();
    },
    onClearAll: async () => {
      if (!persistence) return;
      await persistence.clearAll({ includeBroken: true, includeKey: true });
      location.reload();
    },
  });
}

/* ------------------------------------------------------------------ *
 * ボタン
 * ------------------------------------------------------------------ */

function step(delta) {
  view.anchorDay =
    view.mode === 'week' ? view.anchorDay + delta * 7 : addMonths(view.anchorDay, delta);
  render();
}

function onClick(event) {
  const node = event.target.closest && event.target.closest('[data-action]');
  if (!node) return;
  const action = node.dataset.action;

  if (action === 'prev') step(-1);
  else if (action === 'next') step(1);
  else if (action === 'today') {
    view.anchorDay = todayDay();
    render();
  } else if (action === 'mode') {
    view.mode = view.mode === 'week' ? 'month' : 'week';
    render();
  } else if (action === 'settings') openSettingsPanel();
  else if (action === 'add-sticker') openEditor();
  else if (action === 'add-kid') {
    const id = addKid(db, {});
    if (id) {
      setActiveKid(db, id);
      view.selectedStickerId = 0;
      save();
      render();
      toast('こどもを ふやしました。なまえは せっていから かえられます');
    } else {
      toast('これいじょう ふやせません');
    }
  } else if (action === 'select-kid') {
    const kidId = Number(node.dataset.kidId);
    if (setActiveKid(db, kidId)) {
      view.selectedStickerId = 0;
      if (dragController) dragController.dispatch({ type: 'select', stickerId: 0 });
      save();
      render();
    }
  }
}

/* ------------------------------------------------------------------ *
 * 起動
 * ------------------------------------------------------------------ */

function makeGhost(source) {
  const selector =
    source.kind === 'tray'
      ? `[data-drag-source="tray"][data-sticker-id="${source.stickerId}"]`
      : `[data-drag-source="placed"][data-place-id="${source.placeId}"]`;
  const node = document.querySelector(selector);
  return node ? cloneForGhost(/** @type {HTMLElement} */ (node)) : null;
}

async function boot() {
  persistence = createPersistence({
    onError: (error) => toast(error.message || '保存できませんでした'),
  });

  const result = await persistence.load();
  db = result.db;
  view.kidId = activeKidId(db);

  if (result.status === 'new') await persistence.saveNow(db);
  if (result.status === 'recovered' || result.message) {
    banner(result.message || '');
  }
  if (result.mode === 'plain') {
    banner(
      'この環境では暗号化できないため、平文で保存しています。https:// で開くと暗号化されます。'
    );
  }

  render();

  dragController = attachDrag(dom.app, {
    onAction: handleAction,
    makeGhost,
  });

  document.addEventListener('click', onClick);

  // 置き場の空きスペースを触ったら選択解除
  dom.tray.addEventListener('pointerdown', (event) => {
    if (event.target === dom.tray || event.target.classList.contains('tray__scroll')) {
      if (view.selectedStickerId) {
        view.selectedStickerId = 0;
        dragController.dispatch({ type: 'select', stickerId: 0 });
        render();
      }
    }
  });

  // アプリを閉じる / 隠れるときに取りこぼさない
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistence.flush();
  });
  window.addEventListener('pagehide', () => persistence.flush());

  // 日付が変わったら「きょう」の位置を直す
  setInterval(() => {
    const today = todayDay();
    if (boardView().today !== today) render();
  }, 60000);

  if (listStickers(db, view.kidId).length === 0) {
    toast('＋ から マグネットを つくってね');
  }

  registerServiceWorker();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    return; // file:// や http:// では登録できない
  }
  navigator.serviceWorker.register('sw.js').catch(() => {
    /* オフライン対応が使えなくてもアプリは動く */
  });
}

boot().catch((error) => {
  banner(`起動に失敗しました: ${error.message}`);
});
