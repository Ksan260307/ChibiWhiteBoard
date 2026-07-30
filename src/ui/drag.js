/**
 * タップ配置とドラッグ配置。
 *
 * 「指の動きの解釈」と「DOM いじり」を分ける:
 *   - dragReducer(state, event) は純関数。座標と種類だけを見て、次の状態と
 *     「やりたいこと(action)」を返す。テストはこれを直接叩く。
 *   - attachDrag() は Pointer Events を上の event に変換し、ゴースト要素を
 *     指に追従させるだけの薄い層。
 *
 * 操作の意図:
 *   タップ選択 → 日をタップ  … 子どもでも確実に置ける主動線
 *   ドラッグ                … 動かす（日→日）／捨てる（→ゴミ箱）
 *   日付セルを横にスワイプ  … 次・前の週（月）へ
 *   長押し                  … 編集（置き場） / まとめて消すモード（カレンダー上）
 */

import { closest } from '../util/dom.js';

/** これ以上動いたらドラッグ。指はわずかに動くので 0 にはできない。 */
export const DRAG_THRESHOLD = 8;
/** 長押しと判定するまでの時間 */
export const LONG_PRESS_MS = 550;
/** これ以上横に動かしたら「次の週へ」のスワイプ */
export const SWIPE_THRESHOLD = 56;
/** 横の動きが縦の何倍あればスワイプと見なすか（斜めの誤爆を防ぐ） */
export const SWIPE_RATIO = 1.4;

/**
 * @typedef {{kind:'tray', stickerId:number} | {kind:'placed', placeId:number} | {kind:'day', kidId:number, day:number}} DragSource
 * @typedef {{kind:'day', kidId:number, day:number} | {kind:'tray'} | {kind:'trash'}} DropTarget
 */

/**
 * @returns {any}
 */
export function createDragState() {
  return {
    phase: /** @type {'idle'|'pressing'|'dragging'|'swiping'} */ ('idle'),
    pointerId: /** @type {number|null} */ (null),
    source: /** @type {DragSource|null} */ (null),
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    moved: false,
    target: /** @type {DropTarget|null} */ (null),
    /** タップで選ばれている置き場のオブジェクト（ドラッグとは独立に保つ） */
    selectedStickerId: 0,
    /** ゴミ箱モード（置いたマグネットをまとめて消す）に入っているか */
    trashMode: false,
  };
}

function reset(state) {
  return {
    ...state,
    phase: 'idle',
    pointerId: null,
    source: null,
    moved: false,
    target: null,
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
  };
}

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * 指の操作を解釈する純関数。
 *
 * @param {any} state
 * @param {any} event
 * @returns {{state: any, actions: any[]}}
 */
export function dragReducer(state, event) {
  const actions = [];
  switch (event.type) {
    case 'pointerdown': {
      // すでに 1 本の指が仕事をしているなら 2 本目は無視する
      if (state.phase !== 'idle' && state.pointerId !== event.pointerId) return { state, actions };
      if (!event.source) return { state, actions };
      return {
        state: {
          ...state,
          phase: 'pressing',
          pointerId: event.pointerId,
          source: event.source,
          startX: event.x,
          startY: event.y,
          x: event.x,
          y: event.y,
          moved: false,
          target: null,
        },
        actions,
      };
    }

    case 'pointermove': {
      if (state.phase === 'idle' || state.pointerId !== event.pointerId) return { state, actions };
      const dx = event.x - state.startX;
      const dy = event.y - state.startY;
      const moved = distance(event.x, event.y, state.startX, state.startY) > DRAG_THRESHOLD;
      // 日付セルは押しても持ち上げない（誤ドラッグ防止）。かわりに横スワイプを見る。
      const draggable = state.source && (state.source.kind === 'tray' || state.source.kind === 'placed');

      let phase = state.phase;
      if (moved && draggable) phase = 'dragging';
      else if (
        state.source &&
        state.source.kind === 'day' &&
        Math.abs(dx) > SWIPE_THRESHOLD &&
        Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO
      ) {
        phase = 'swiping';
      }

      return {
        state: {
          ...state,
          phase,
          x: event.x,
          y: event.y,
          dx,
          dy,
          moved: state.moved || moved,
          target: phase === 'dragging' ? event.target || null : state.target,
        },
        actions,
      };
    }

    case 'longpress': {
      if (state.phase !== 'pressing' || state.pointerId !== event.pointerId) return { state, actions };
      const source = state.source;
      if (source.kind === 'tray') {
        actions.push({ type: 'editSticker', stickerId: source.stickerId });
      } else if (source.kind === 'placed') {
        // すぐ消さずに「まとめて消す」モードへ。押したものを最初の候補にする。
        actions.push({ type: 'enterTrashMode', placeId: source.placeId });
        return { state: { ...reset(state), trashMode: true }, actions };
      } else if (source.kind === 'day') {
        actions.push({ type: 'requestClearDay', kidId: source.kidId, day: source.day });
      }
      return { state: reset(state), actions };
    }

    case 'pointerup': {
      if (state.phase === 'idle' || state.pointerId !== event.pointerId) return { state, actions };
      const source = state.source;
      const target = event.target || state.target || null;

      // 横スワイプ: 次 / 前の週（月）へ
      if (state.phase === 'swiping') {
        actions.push({ type: 'swipe', direction: state.dx < 0 ? 1 : -1 });
        return { state: reset(state), actions };
      }

      if (state.phase === 'pressing') {
        // タップ
        if (source.kind === 'tray') {
          if (state.selectedStickerId === source.stickerId) {
            actions.push({ type: 'deselect' });
            return { state: { ...reset(state), selectedStickerId: 0 }, actions };
          }
          actions.push({ type: 'selectSticker', stickerId: source.stickerId });
          return { state: { ...reset(state), selectedStickerId: source.stickerId }, actions };
        }
        if (source.kind === 'placed') {
          // ゴミ箱モード中だけ、タップで「消す候補」を出し入れする。
          // ふつうのタップでは何も起こさない（うっかり状態が変わらないように）。
          if (state.trashMode) actions.push({ type: 'toggleTrashPick', placeId: source.placeId });
          return { state: reset(state), actions };
        }
        // 日付セルのタップ
        if (state.selectedStickerId) {
          actions.push({
            type: 'place',
            stickerId: state.selectedStickerId,
            kidId: source.kidId,
            day: source.day,
          });
          // 選択は保ったまま。続けて別の日にも置ける。
          return { state: reset(state), actions };
        }
        actions.push({ type: 'openDay', kidId: source.kidId, day: source.day });
        return { state: reset(state), actions };
      }

      // ドラッグ終了
      if (!target) {
        actions.push({ type: 'cancelDrag' });
        return { state: reset(state), actions };
      }
      if (source.kind === 'tray') {
        if (target.kind === 'day') {
          actions.push({ type: 'place', stickerId: source.stickerId, kidId: target.kidId, day: target.day });
        } else if (target.kind === 'trash') {
          // 置き場のマグネットそのものを捨てる（作りかけの整理用）
          actions.push({ type: 'trashSticker', stickerId: source.stickerId });
        } else {
          actions.push({ type: 'cancelDrag' });
        }
        return { state: { ...reset(state), selectedStickerId: 0 }, actions };
      }
      if (source.kind === 'placed') {
        if (target.kind === 'day') {
          actions.push({ type: 'movePlacement', placeId: source.placeId, kidId: target.kidId, day: target.day });
        } else if (target.kind === 'trash') {
          actions.push({ type: 'removePlacement', placeId: source.placeId });
        } else {
          // 置き場に戻したときは「やめた」。消すのはゴミ箱だけにする。
          actions.push({ type: 'cancelDrag' });
        }
        return { state: reset(state), actions };
      }
      return { state: reset(state), actions };
    }

    case 'pointercancel': {
      if (state.phase === 'idle') return { state, actions };
      if (state.pointerId !== event.pointerId) return { state, actions };
      actions.push({ type: 'cancelDrag' });
      return { state: reset(state), actions };
    }

    case 'escape': {
      if (state.phase !== 'idle') actions.push({ type: 'cancelDrag' });
      if (state.selectedStickerId) actions.push({ type: 'deselect' });
      if (state.trashMode) actions.push({ type: 'exitTrashMode' });
      return { state: { ...reset(state), selectedStickerId: 0, trashMode: false }, actions };
    }

    case 'trashmode': {
      // 外（ゴミ箱ボタン）で切り替えたモードを、こちらの状態に合わせるだけ。
      // action は出さない（呼び出し側が既に処理しているため、往復させない）。
      const on = !!event.on;
      if (on === state.trashMode) return { state, actions };
      return { state: { ...state, trashMode: on }, actions };
    }

    case 'clearselection': {
      if (!state.selectedStickerId) return { state, actions };
      actions.push({ type: 'deselect' });
      return { state: { ...state, selectedStickerId: 0 }, actions };
    }

    case 'select': {
      // 外から（例えばオブジェクト作成直後に）選択させる
      const stickerId = Number(event.stickerId) || 0;
      return { state: { ...state, selectedStickerId: stickerId }, actions };
    }

    default:
      return { state, actions };
  }
}

/* ------------------------------------------------------------------ *
 * DOM ↔ 状態機械のつなぎ
 * ------------------------------------------------------------------ */

/**
 * 要素からドラッグ元を読む。
 * @param {Element|null} node
 * @returns {DragSource|null}
 */
export function parseSource(node) {
  const host = closest(node, '[data-drag-source]');
  if (!host) return null;
  const kind = host.dataset.dragSource;
  if (kind === 'tray') {
    const stickerId = Number(host.dataset.stickerId);
    return stickerId ? { kind: 'tray', stickerId } : null;
  }
  if (kind === 'placed') {
    const placeId = Number(host.dataset.placeId);
    return placeId ? { kind: 'placed', placeId } : null;
  }
  if (kind === 'day') {
    const kidId = Number(host.dataset.kidId);
    const day = Number(host.dataset.day);
    if (!kidId || !Number.isFinite(day)) return null;
    return { kind: 'day', kidId, day };
  }
  return null;
}

/**
 * 要素からドロップ先を読む。
 * @param {Element|null} node
 * @returns {DropTarget|null}
 */
export function parseTarget(node) {
  const host = closest(node, '[data-drop-target]');
  if (!host) return null;
  const kind = host.dataset.dropTarget;
  if (kind === 'day') {
    const kidId = Number(host.dataset.kidId);
    const day = Number(host.dataset.day);
    if (!kidId || !Number.isFinite(day)) return null;
    return { kind: 'day', kidId, day };
  }
  if (kind === 'tray') return { kind: 'tray' };
  if (kind === 'trash') return { kind: 'trash' };
  return null;
}

/**
 * Pointer Events を状態機械につなぐ。
 *
 * @param {HTMLElement} root
 * @param {{
 *   onAction: (action: any, state: any) => void,
 *   onStateChange?: (state: any) => void,
 *   makeGhost?: (source: DragSource) => HTMLElement|null,
 *   hitTest?: (x: number, y: number) => DropTarget|null,
 *   onSwipeMove?: (dx: number) => void,
 *   longPressMs?: number,
 * }} handlers
 */
export function attachDrag(root, handlers) {
  let state = createDragState();
  let ghost = null;
  let longPressTimer = null;
  /** @type {DropTarget|null} */
  let hoverTarget = null;

  const longPressMs = handlers.longPressMs ?? LONG_PRESS_MS;
  const hitTest =
    handlers.hitTest ||
    ((x, y) => {
      const under = document.elementFromPoint(x, y);
      return parseTarget(under);
    });

  function dispatch(event) {
    const result = dragReducer(state, event);
    const changed = result.state !== state;
    state = result.state;
    for (const action of result.actions) handlers.onAction(action, state);
    if (changed && handlers.onStateChange) handlers.onStateChange(state);
    return result;
  }

  function clearLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function removeGhost() {
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
    ghost = null;
  }

  function paintHover(target) {
    if (sameTarget(hoverTarget, target)) return;
    hoverTarget = target;
    for (const node of root.querySelectorAll('.is-drop-hover')) node.classList.remove('is-drop-hover');
    if (!target) return;
    const selector =
      target.kind === 'day'
        ? `[data-drop-target="day"][data-kid-id="${target.kidId}"][data-day="${target.day}"]`
        : `[data-drop-target="${target.kind}"]`;
    const node = root.querySelector(selector) || document.querySelector(selector);
    if (node) node.classList.add('is-drop-hover');
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const source = parseSource(event.target);
    if (!source) return;
    const before = state.phase;
    dispatch({ type: 'pointerdown', pointerId: event.pointerId, x: event.clientX, y: event.clientY, source });
    if (state.phase === 'pressing' && before === 'idle') {
      try {
        event.target.setPointerCapture?.(event.pointerId);
      } catch (error) {
        /* 対応していない環境は無視 */
      }
      clearLongPress();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        dispatch({ type: 'longpress', pointerId: event.pointerId });
        removeGhost();
        paintHover(null);
      }, longPressMs);
    }
  }

  function onPointerMove(event) {
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;
    const target = hitTest(event.clientX, event.clientY);
    const wasDragging = state.phase === 'dragging';
    dispatch({ type: 'pointermove', pointerId: event.pointerId, x: event.clientX, y: event.clientY, target });

    // 横スワイプ中は、めくれている感じが出るように少しだけ画面を寄せる
    if (state.phase === 'swiping') {
      clearLongPress();
      if (handlers.onSwipeMove) handlers.onSwipeMove(state.dx);
      event.preventDefault();
      return;
    }

    if (state.phase !== 'dragging') return;
    if (!wasDragging) {
      clearLongPress();
      root.classList.add('is-dragging');
      if (state.source.kind === 'placed') root.classList.add('is-dragging-placed');
      if (handlers.makeGhost) {
        ghost = handlers.makeGhost(state.source);
        if (ghost) {
          ghost.classList.add('drag-ghost');
          document.body.appendChild(ghost);
        }
      }
    }
    if (ghost) {
      ghost.style.left = `${event.clientX}px`;
      ghost.style.top = `${event.clientY}px`;
    }
    paintHover(target);
    event.preventDefault();
  }

  function endGesture() {
    clearLongPress();
    removeGhost();
    paintHover(null);
    root.classList.remove('is-dragging', 'is-dragging-placed');
    if (handlers.onSwipeMove) handlers.onSwipeMove(0);
  }

  function onPointerUp(event) {
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;
    clearLongPress();
    const target = state.phase === 'dragging' ? hitTest(event.clientX, event.clientY) : null;
    dispatch({ type: 'pointerup', pointerId: event.pointerId, x: event.clientX, y: event.clientY, target });
    endGesture();
  }

  function onPointerCancel(event) {
    clearLongPress();
    dispatch({ type: 'pointercancel', pointerId: event.pointerId });
    endGesture();
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape') return;
    clearLongPress();
    dispatch({ type: 'escape' });
    endGesture();
  }

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerup', onPointerUp);
  root.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);

  return {
    get state() {
      return state;
    },
    dispatch,
    destroy() {
      endGesture();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}

/**
 * @param {DropTarget|null} a
 * @param {DropTarget|null} b
 */
export function sameTarget(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'day' && b.kind === 'day') return a.kidId === b.kidId && a.day === b.day;
  return true;
}
