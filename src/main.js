/**
 * 起動とイベント配線。
 *
 * ここは「状態を持って、描き直して、保存する」だけに徹する。
 * 判断のロジックは store/ と ui/drag.js に置いてある。
 */

import {
  DEFAULT_THEME,
  activeKidId,
  addKid,
  clearDay,
  getPlacement,
  isThemeId,
  listPlacements,
  listStickers,
  movePlacement,
  placeSticker,
  removePlacement,
  removePlacements,
  selectedStickerId,
  setActiveKid,
  setSelectedSticker,
  setViewMode,
} from './store/soa.js';
import { createPersistence, readCachedTheme, watchExternalChanges } from './store/persist.js';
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
  /** ゴミ箱モード（まとめて消す） */
  trashMode: false,
  /** 消す候補にした配置の id */
  trashPicks: /** @type {Set<number>} */ (new Set()),
};

/** @type {any} */
let db = null;
/** @type {ReturnType<typeof createPersistence>} */
let persistence = null;
/** @type {any} */
let dragController = null;
/** 直前に消した配置の写し（「もどす」用）。日や子どもをまたいでいてもよい。 */
let lastCleared = /** @type {any[]|null} */ (null);
let toastTimer = null;
/** 最後に描いたときの「きょう」。日付が変わったら描き直す。 */
let renderedToday = 0;

/* ------------------------------------------------------------------ *
 * テーマ
 * ------------------------------------------------------------------ */

/**
 * 配色を <html> に反映する。
 * @param {string} themeId
 */
function applyTheme(themeId) {
  document.documentElement.dataset.theme = isThemeId(themeId) ? themeId : DEFAULT_THEME;
}

// 復号を待たずに当てる（起動時に色がチラつかないように）
applyTheme(readCachedTheme() || DEFAULT_THEME);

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
    trashPicks: view.trashPicks,
  };
}

function render() {
  view.kidId = activeKidId(db);
  view.selectedStickerId = selectedStickerId(db);
  // 消えてしまった配置が候補に残っていると個数が合わなくなる
  for (const id of view.trashPicks) {
    if (!getPlacement(db, id)) view.trashPicks.delete(id);
  }
  renderedToday = todayDay();
  applyTheme(db.settings.theme);
  const bv = boardView();

  renderKids(db, { kidId: view.kidId }, dom.kids);

  dom.board.className = 'board__view';
  if (view.mode === 'week') renderWeek(db, bv, dom.board);
  else renderMonth(db, bv, dom.board);

  renderTray(
    db,
    {
      kidId: view.kidId,
      selectedStickerId: view.selectedStickerId,
      showLabels: db.settings.showLabels,
      trashMode: view.trashMode,
      trashCount: view.trashPicks.size,
    },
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

/**
 * 置き場の選択を DB に持たせる（次に開いたときも選び直さなくていい）。
 * ドラッグの状態機械にも同じ値を渡して食い違いを防ぐ。
 * @param {number} id
 */
function setSelection(id) {
  setSelectedSticker(db, id);
  if (dragController) dragController.dispatch({ type: 'select', stickerId: selectedStickerId(db) });
  save();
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
  // 中身が無いお知らせは出さない（空の丸が浮いて見えるだけなので）
  if (!message && !action) {
    dom.toast.hidden = true;
    dom.toast.textContent = '';
    return;
  }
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
  if (!message) {
    dom.banner.hidden = true;
    dom.banner.textContent = '';
    return;
  }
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
      setSelection(action.stickerId);
      render();
      break;

    case 'deselect':
      setSelection(0);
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

    case 'removePlacement': {
      // ゴミ箱に落とした 1 個。もどせるようにしておく。
      const item = getPlacement(db, action.placeId);
      if (item && removePlacement(db, action.placeId)) {
        lastCleared = [snapshotOf(item)];
        view.trashPicks.delete(action.placeId);
        save();
        toast('1こ すてました', { label: 'もどす', onClick: undoClear });
      }
      render();
      break;
    }

    case 'trashSticker':
      // 置き場のマグネットをゴミ箱へ = 作りかけの整理。確認のため編集画面を開く。
      openEditor(action.stickerId);
      break;

    case 'enterTrashMode':
      view.trashMode = true;
      if (action.placeId) view.trashPicks.add(action.placeId);
      render();
      break;

    case 'exitTrashMode':
      exitTrashMode();
      break;

    case 'toggleTrashPick':
      if (view.trashPicks.has(action.placeId)) view.trashPicks.delete(action.placeId);
      else view.trashPicks.add(action.placeId);
      render();
      break;

    case 'swipe':
      step(action.direction);
      break;

    case 'editSticker':
      openEditor(action.stickerId);
      break;

    case 'openDay':
      // 月表示で日をタップ → その週の週表示へ（「+n」で隠れた分もここで見える）
      if (view.mode === 'month') {
        setMode('week');
        view.anchorDay = action.day;
        render();
      }
      break;

    case 'requestClearDay': {
      const items = listPlacements(db, action.kidId, action.day);
      if (items.length === 0) break;
      lastCleared = items.map(snapshotOf);
      clearDay(db, action.kidId, action.day);
      for (const item of items) view.trashPicks.delete(item.id);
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

/**
 * 「もどす」用に、見た目まで含めて写しておく。
 * @param {any} item listPlacements / getPlacement の戻り
 */
function snapshotOf(item) {
  return {
    kidId: item.kidId,
    day: item.day,
    stickerId: item.stickerId,
    slot: item.slot,
    emoji: item.emoji,
    label: item.label,
    color: item.color,
  };
}

function undoClear() {
  if (!lastCleared) return;
  // 元の並び順に戻す（slot の小さいほうから入れ直す）
  const items = [...lastCleared].sort((a, b) => a.slot - b.slot);
  for (const item of items) {
    placeSticker(db, {
      kidId: item.kidId,
      day: item.day,
      stickerId: item.stickerId,
        slot: item.slot,
      // 消したときの見た目のまま戻す（置き場が変わっていても影響を受けない）
      emoji: item.emoji,
      label: item.label,
      color: item.color,
    });
  }
  lastCleared = null;
  save();
  render();
  dom.toast.hidden = true;
}

/** ゴミ箱モードを抜ける */
function exitTrashMode() {
  view.trashMode = false;
  view.trashPicks.clear();
  if (dragController) dragController.dispatch({ type: 'trashmode', on: false });
  render();
}

/** 選んだ分をまとめて消す */
function deleteTrashPicks() {
  const ids = [...view.trashPicks];
  if (ids.length === 0) {
    toast('けすものを えらんでね');
    return;
  }
  // もどせるように、消す前に見た目ごと控える（日や子どもをまたいでいても戻せる）
  lastCleared = ids
    .map((id) => getPlacement(db, id))
    .filter(Boolean)
    .map(snapshotOf);

  const removed = removePlacements(db, ids);
  view.trashPicks.clear();
  view.trashMode = false;
  if (dragController) dragController.dispatch({ type: 'trashmode', on: false });
  save();
  render();
  toast(`${removed}こ すてました`, { label: 'もどす', onClick: undoClear });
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
      setSelection(id);
      render();
    },
    onDelete: () => {
      setSelection(0);
      render();
    },
  });
}

function openSettingsPanel() {
  openSettings({
    db,
    storageMode: persistence ? persistence.mode : 'unknown',
    onTheme: applyTheme,
    onChange: () => {
      save();
      render();
    },
    onReplaceDb: (next) => {
      db = next;
      adoptDb();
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

/**
 * 表示モードを変える。次に開いたときも同じ画面から始まる。
 * @param {'week'|'month'} mode
 */
function setMode(mode) {
  view.mode = mode;
  setViewMode(db, mode);
  save();
}

/**
 * 読み込んだ / 差し替えた DB を画面の状態に取り込む。
 */
function adoptDb() {
  view.kidId = activeKidId(db);
  view.selectedStickerId = selectedStickerId(db);
  view.mode = db.settings.viewMode === 'month' ? 'month' : 'week';
  // 中身が入れ替わったら、消す候補は意味を失うので捨てる
  view.trashMode = false;
  view.trashPicks.clear();
  applyTheme(db.settings.theme);
  if (dragController) {
    dragController.dispatch({ type: 'select', stickerId: view.selectedStickerId });
    dragController.dispatch({ type: 'trashmode', on: false });
  }
}

function onClick(event) {
  const node = event.target.closest && event.target.closest('[data-action]');
  if (!node) return;
  const action = node.dataset.action;

  if (action === 'trash-can') {
    if (view.trashMode) deleteTrashPicks();
    else {
      view.trashMode = true;
      if (dragController) dragController.dispatch({ type: 'trashmode', on: true });
      render();
      toast('けしたいマグネットを タップしてね');
    }
    return;
  }
  if (action === 'trash-delete') {
    deleteTrashPicks();
    return;
  }
  if (action === 'trash-exit') {
    exitTrashMode();
    return;
  }

  if (action === 'prev') step(-1);
  else if (action === 'next') step(1);
  else if (action === 'today') {
    view.anchorDay = todayDay();
    render();
  } else if (action === 'mode') {
    setMode(view.mode === 'week' ? 'month' : 'week');
    render();
  } else if (action === 'settings') openSettingsPanel();
  else if (action === 'add-sticker') openEditor();
  else if (action === 'add-kid') {
    const id = addKid(db, {});
    if (id) {
      setActiveKid(db, id);
      setSelection(0);
      save();
      render();
      toast('こどもを ふやしました。なまえは せっていから かえられます');
    } else {
      toast('これいじょう ふやせません');
    }
  } else if (action === 'select-kid') {
    const kidId = Number(node.dataset.kidId);
    if (setActiveKid(db, kidId)) {
      setSelection(0);
      render();
    }
  }
}

/* ------------------------------------------------------------------ *
 * 起動
 * ------------------------------------------------------------------ */

/**
 * 保存されている内容を読み直して画面に反映する。
 * 自分の保存直後には呼ばれない（storage イベントは他のウィンドウの書き込みだけ）。
 */
let reloading = false;
async function reloadIfChanged() {
  if (!persistence || reloading) return;
  if (persistence.hasPending) return; // 自分の変更が未保存なら上書きしない
  // ドラッグ中に描き直すと、つまんでいた要素が消えて指を追えなくなる
  if (dragController && dragController.state.phase !== 'idle') return;
  reloading = true;
  try {
    const result = await persistence.load();
    if (result.status === 'loaded') {
      db = result.db;
      adoptDb();
      render();
    }
  } catch (error) {
    /* 読めなければ今の画面のまま続ける */
  } finally {
    reloading = false;
  }
}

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
  adoptDb();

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
    onSwipeMove: (dx) => {
      // 指の動きに少しだけ付いてくる（めくれる感じ）
      const follow = Math.max(-40, Math.min(40, dx * 0.25));
      dom.board.style.transform = dx === 0 ? '' : `translateX(${follow}px)`;
      dom.board.style.transition = dx === 0 ? 'transform 0.18s ease' : 'none';
    },
  });
  // 保存されていた選択を状態機械へ引き継ぐ
  dragController.dispatch({ type: 'select', stickerId: selectedStickerId(db) });

  document.addEventListener('click', onClick);

  // 置き場の空きスペースを触ったら選択解除
  dom.tray.addEventListener('pointerdown', (event) => {
    if (event.target === dom.tray || event.target.classList.contains('tray__scroll')) {
      if (view.selectedStickerId) {
        setSelection(0);
        render();
      }
    }
  });

  // アプリを閉じる / 隠れるときに取りこぼさない
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      persistence.flush();
      return;
    }
    // 戻ってきたとき: 別のウィンドウで変えられているかもしれないので読み直し、
    // 裏で向きが変わっていることもあるので測り直す
    reloadIfChanged();
    render();
  });
  window.addEventListener('pagehide', () => persistence.flush());

  // 別のウィンドウ / タブが保存したら自動で読み込む
  watchExternalChanges({
    onChange: () => reloadIfChanged(),
  });

  // 画面の向きや大きさが変わったら、マグネットの大きさを測り直す。
  // requestAnimationFrame は裏に回っていると呼ばれないので、タイマーで待つ。
  let resizeTimer = 0;
  const onResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      render();
    }, 120);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  // 文字が読み込まれると行の高さが変わるので、そのあと測り直す
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => render());

  // 日付が変わったら「きょう」の位置を直す
  setInterval(() => {
    if (renderedToday !== todayDay()) render();
  }, 30000);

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
