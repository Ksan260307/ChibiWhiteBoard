import { describe, it, expect } from './harness.js';
import { D } from './fixtures.js';
import {
  DRAG_THRESHOLD,
  SWIPE_THRESHOLD,
  createDragState,
  dragReducer,
  parseSource,
  parseTarget,
  sameTarget,
} from '../src/ui/drag.js';

const TRAY = (stickerId) => ({ kind: 'tray', stickerId });
const PLACED = (placeId) => ({ kind: 'placed', placeId });
const DAY = (kidId, day) => ({ kind: 'day', kidId, day });
const TRASH = { kind: 'trash' };

/** イベント列を流して最後の状態と全 action を返す */
function play(events, initial = createDragState()) {
  let state = initial;
  const actions = [];
  for (const event of events) {
    const result = dragReducer(state, event);
    state = result.state;
    actions.push(...result.actions);
  }
  return { state, actions };
}

const down = (x, y, source, pointerId = 1) => ({ type: 'pointerdown', pointerId, x, y, source });
const move = (x, y, target = null, pointerId = 1) => ({ type: 'pointermove', pointerId, x, y, target });
const up = (x, y, target = null, pointerId = 1) => ({ type: 'pointerup', pointerId, x, y, target });

describe('drag: 初期状態', () => {
  it('何も持っていない', () => {
    const state = createDragState();
    expect(state.phase).toBe('idle');
    expect(state.source).toBeNull();
    expect(state.selectedStickerId).toBe(0);
  });

  it('知らないイベントは無視する', () => {
    const state = createDragState();
    const result = dragReducer(state, { type: 'なにか' });
    expect(result.state).toBe(state);
    expect(result.actions).toHaveLength(0);
  });

  it('ドラッグ元が無い pointerdown は無視する', () => {
    const { state } = play([down(0, 0, null)]);
    expect(state.phase).toBe('idle');
  });
});

describe('drag: タップ選択', () => {
  it('置き場のタップで選択される', () => {
    const { state, actions } = play([down(10, 10, TRAY(5)), up(10, 10)]);
    expect(actions).toEqual([{ type: 'selectSticker', stickerId: 5 }]);
    expect(state.selectedStickerId).toBe(5);
    expect(state.phase).toBe('idle');
  });

  it('同じものをもう一度タップすると解除される', () => {
    const { state, actions } = play([
      down(10, 10, TRAY(5)),
      up(10, 10),
      down(10, 10, TRAY(5)),
      up(10, 10),
    ]);
    expect(actions[1]).toEqual({ type: 'deselect' });
    expect(state.selectedStickerId).toBe(0);
  });

  it('別のものをタップすると選択が移る', () => {
    const { state, actions } = play([
      down(10, 10, TRAY(5)),
      up(10, 10),
      down(50, 10, TRAY(7)),
      up(50, 10),
    ]);
    expect(actions[1]).toEqual({ type: 'selectSticker', stickerId: 7 });
    expect(state.selectedStickerId).toBe(7);
  });

  it('選択してから日をタップすると置く', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      up(10, 10),
      down(200, 200, DAY(1, D.mon)),
      up(200, 200),
    ]);
    expect(actions[1]).toEqual({ type: 'place', stickerId: 5, kidId: 1, day: D.mon });
  });

  it('置いたあとも選択は残る（続けて置ける）', () => {
    const { state, actions } = play([
      down(10, 10, TRAY(5)),
      up(10, 10),
      down(200, 200, DAY(1, D.mon)),
      up(200, 200),
      down(300, 200, DAY(1, D.tue)),
      up(300, 200),
    ]);
    expect(state.selectedStickerId).toBe(5);
    expect(actions.filter((a) => a.type === 'place')).toHaveLength(2);
  });

  it('何も選んでいないで日をタップすると openDay', () => {
    const { actions } = play([down(200, 200, DAY(1, D.mon)), up(200, 200)]);
    expect(actions).toEqual([{ type: 'openDay', kidId: 1, day: D.mon }]);
  });

  it('置いたものをタップしても何も起こらない', () => {
    const { actions } = play([down(200, 200, PLACED(3)), up(200, 200)]);
    expect(actions).toHaveLength(0);
  });

  it('外から選択を差し込める', () => {
    const { state } = play([{ type: 'select', stickerId: 9 }]);
    expect(state.selectedStickerId).toBe(9);
  });

  it('clearselection で解除される', () => {
    const { state, actions } = play([{ type: 'select', stickerId: 9 }, { type: 'clearselection' }]);
    expect(state.selectedStickerId).toBe(0);
    expect(actions).toEqual([{ type: 'deselect' }]);
  });

  it('選択が無いときの clearselection は何もしない', () => {
    const { actions } = play([{ type: 'clearselection' }]);
    expect(actions).toHaveLength(0);
  });
});

describe('drag: しきい値', () => {
  it('しきい値以下の動きはタップ扱い', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      move(10 + DRAG_THRESHOLD - 1, 10),
      up(10 + DRAG_THRESHOLD - 1, 10),
    ]);
    expect(actions).toEqual([{ type: 'selectSticker', stickerId: 5 }]);
  });

  it('しきい値を超えるとドラッグになる', () => {
    const { state } = play([down(10, 10, TRAY(5)), move(10 + DRAG_THRESHOLD + 1, 10)]);
    expect(state.phase).toBe('dragging');
    expect(state.moved).toBeTruthy();
  });

  it('斜めの動きも距離で判定する', () => {
    const { state } = play([down(0, 0, TRAY(5)), move(7, 7)]);
    expect(state.phase).toBe('dragging');
  });

  it('日付セルは動かしてもドラッグにならない', () => {
    const { state } = play([down(10, 10, DAY(1, D.mon)), move(200, 200)]);
    expect(state.phase).toBe('pressing');
  });

  it('ドラッグ中は座標が更新される', () => {
    const { state } = play([down(10, 10, TRAY(5)), move(120, 140)]);
    expect(state.x).toBe(120);
    expect(state.y).toBe(140);
  });

  it('押していないときの pointermove は無視する', () => {
    const { state } = play([move(100, 100)]);
    expect(state.phase).toBe('idle');
  });
});

describe('drag: ドラッグして置く', () => {
  it('置き場から日へドロップすると置く', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.wed)),
      up(200, 200, DAY(1, D.wed)),
    ]);
    expect(actions).toEqual([{ type: 'place', stickerId: 5, kidId: 1, day: D.wed }]);
  });

  it('ドロップで置くと選択は解除される', () => {
    const { state } = play([
      { type: 'select', stickerId: 5 },
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.wed)),
      up(200, 200, DAY(1, D.wed)),
    ]);
    expect(state.selectedStickerId).toBe(0);
  });

  it('置き場から置き場へのドロップは何もしない', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      move(60, 10, { kind: 'tray' }),
      up(60, 10, { kind: 'tray' }),
    ]);
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('どこでもない場所へのドロップは何もしない', () => {
    const { actions } = play([down(10, 10, TRAY(5)), move(400, 400, null), up(400, 400, null)]);
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('pointerup に target が無ければ直前の hover を使う', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.thu)),
      up(200, 200, null),
    ]);
    expect(actions).toEqual([{ type: 'place', stickerId: 5, kidId: 1, day: D.thu }]);
  });
});

describe('drag: 置いたものを動かす', () => {
  it('別の日へドロップすると移動', () => {
    const { actions } = play([
      down(100, 100, PLACED(3)),
      move(300, 100, DAY(1, D.fri)),
      up(300, 100, DAY(1, D.fri)),
    ]);
    expect(actions).toEqual([{ type: 'movePlacement', placeId: 3, kidId: 1, day: D.fri }]);
  });

  it('置き場へ戻しても消えない（やめた扱い）', () => {
    const { actions } = play([
      down(100, 100, PLACED(3)),
      move(100, 500, { kind: 'tray' }),
      up(100, 500, { kind: 'tray' }),
    ]);
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('ゴミ箱へ落とすと消える', () => {
    const { actions } = play([
      down(100, 100, PLACED(3)),
      move(100, 500, TRASH),
      up(100, 500, TRASH),
    ]);
    expect(actions).toEqual([{ type: 'removePlacement', placeId: 3 }]);
  });

  it('どこでもない場所へのドロップは何もしない', () => {
    const { actions } = play([down(100, 100, PLACED(3)), move(400, 400, null), up(400, 400, null)]);
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('動かしても選択状態は変わらない', () => {
    const { state } = play([
      { type: 'select', stickerId: 5 },
      down(100, 100, PLACED(3)),
      move(300, 100, DAY(1, D.fri)),
      up(300, 100, DAY(1, D.fri)),
    ]);
    expect(state.selectedStickerId).toBe(5);
  });
});

describe('drag: 長押し', () => {
  it('置き場の長押しは編集', () => {
    const { actions, state } = play([down(10, 10, TRAY(5)), { type: 'longpress', pointerId: 1 }]);
    expect(actions).toEqual([{ type: 'editSticker', stickerId: 5 }]);
    expect(state.phase).toBe('idle');
  });

  it('置いたものの長押しは「まとめて消す」モードに入る（すぐ消さない）', () => {
    const { actions, state } = play([down(10, 10, PLACED(3)), { type: 'longpress', pointerId: 1 }]);
    expect(actions).toEqual([{ type: 'enterTrashMode', placeId: 3 }]);
    expect(state.trashMode).toBeTruthy();
    expect(state.phase).toBe('idle');
  });

  it('日の長押しはその日を空にする要求', () => {
    const { actions } = play([down(10, 10, DAY(1, D.mon)), { type: 'longpress', pointerId: 1 }]);
    expect(actions).toEqual([{ type: 'requestClearDay', kidId: 1, day: D.mon }]);
  });

  it('ドラッグ中の長押しは無視される', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.mon)),
      { type: 'longpress', pointerId: 1 },
    ]);
    expect(actions).toHaveLength(0);
  });

  it('長押しのあと pointerup が来ても二重に起きない', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      { type: 'longpress', pointerId: 1 },
      up(10, 10),
    ]);
    expect(actions).toHaveLength(1);
  });

  it('別の指の長押しは無視される', () => {
    const { actions } = play([down(10, 10, TRAY(5)), { type: 'longpress', pointerId: 2 }]);
    expect(actions).toHaveLength(0);
  });
});

describe('drag: 中断と多点タッチ', () => {
  it('pointercancel でドラッグが消える', () => {
    const { state, actions } = play([
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.mon)),
      { type: 'pointercancel', pointerId: 1 },
    ]);
    expect(state.phase).toBe('idle');
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('pointercancel でも選択は残る', () => {
    const { state } = play([
      { type: 'select', stickerId: 5 },
      down(10, 10, PLACED(3)),
      { type: 'pointercancel', pointerId: 1 },
    ]);
    expect(state.selectedStickerId).toBe(5);
  });

  it('何もしていない pointercancel は無害', () => {
    const { actions } = play([{ type: 'pointercancel', pointerId: 1 }]);
    expect(actions).toHaveLength(0);
  });

  it('2 本目の指は無視される', () => {
    const { state } = play([down(10, 10, TRAY(5)), down(100, 100, TRAY(7), 2)]);
    expect(state.source).toEqual(TRAY(5));
    expect(state.pointerId).toBe(1);
  });

  it('2 本目の指の pointermove は無視される', () => {
    const { state } = play([down(10, 10, TRAY(5)), move(200, 200, DAY(1, D.mon), 2)]);
    expect(state.phase).toBe('pressing');
  });

  it('2 本目の指の pointerup は無視される', () => {
    const { state, actions } = play([down(10, 10, TRAY(5)), up(10, 10, null, 2)]);
    expect(state.phase).toBe('pressing');
    expect(actions).toHaveLength(0);
  });

  it('Escape でドラッグと選択が消える', () => {
    const { state, actions } = play([
      { type: 'select', stickerId: 5 },
      down(10, 10, TRAY(5)),
      move(200, 200, DAY(1, D.mon)),
      { type: 'escape' },
    ]);
    expect(state.phase).toBe('idle');
    expect(state.selectedStickerId).toBe(0);
    expect(actions.map((a) => a.type)).toEqual(['cancelDrag', 'deselect']);
  });

  it('Escape は何もない状態でも安全', () => {
    const { actions } = play([{ type: 'escape' }]);
    expect(actions).toHaveLength(0);
  });

  it('中断してから普通に操作できる', () => {
    const { actions } = play([
      down(10, 10, TRAY(5)),
      { type: 'pointercancel', pointerId: 1 },
      down(10, 10, TRAY(5)),
      up(10, 10),
    ]);
    expect(actions[1]).toEqual({ type: 'selectSticker', stickerId: 5 });
  });

  it('reducer は元の状態を書き換えない', () => {
    const state = createDragState();
    dragReducer(state, down(10, 10, TRAY(5)));
    expect(state.phase).toBe('idle');
    expect(state.source).toBeNull();
  });
});

describe('drag: 横スワイプで週をめくる', () => {
  it('日付セルを横に動かすとスワイプになる', () => {
    const { state } = play([down(500, 300, DAY(1, D.mon)), move(500 - SWIPE_THRESHOLD - 10, 305)]);
    expect(state.phase).toBe('swiping');
  });

  it('左へスワイプすると次へ', () => {
    const { actions } = play([
      down(500, 300, DAY(1, D.mon)),
      move(400, 302),
      up(400, 302),
    ]);
    expect(actions).toEqual([{ type: 'swipe', direction: 1 }]);
  });

  it('右へスワイプすると前へ', () => {
    const { actions } = play([
      down(400, 300, DAY(1, D.mon)),
      move(500, 302),
      up(500, 302),
    ]);
    expect(actions).toEqual([{ type: 'swipe', direction: -1 }]);
  });

  it('しきい値に届かない横移動はタップのまま', () => {
    const { actions } = play([
      down(500, 300, DAY(1, D.mon)),
      move(500 - SWIPE_THRESHOLD + 5, 300),
      up(500 - SWIPE_THRESHOLD + 5, 300),
    ]);
    expect(actions).toEqual([{ type: 'openDay', kidId: 1, day: D.mon }]);
  });

  it('縦に動かしてもスワイプにならない', () => {
    const { state, actions } = play([
      down(500, 300, DAY(1, D.mon)),
      move(505, 300 + SWIPE_THRESHOLD + 40),
      up(505, 300 + SWIPE_THRESHOLD + 40),
    ]);
    expect(state.phase).toBe('idle');
    expect(actions).toEqual([{ type: 'openDay', kidId: 1, day: D.mon }]);
  });

  it('斜めすぎる動きはスワイプにしない', () => {
    const { actions } = play([
      down(500, 300, DAY(1, D.mon)),
      move(400, 400),
      up(400, 400),
    ]);
    expect(actions.map((a) => a.type)).toEqual(['openDay']);
  });

  it('スワイプすると日をタップした扱いにはならない', () => {
    const { actions } = play([
      { type: 'select', stickerId: 5 },
      down(500, 300, DAY(1, D.mon)),
      move(380, 300),
      up(380, 300),
    ]);
    expect(actions).toEqual([{ type: 'swipe', direction: 1 }]);
    expect(actions.some((a) => a.type === 'place')).toBeFalsy();
  });

  it('置き場のマグネットからはスワイプしない（ドラッグになる）', () => {
    const { state } = play([down(500, 300, TRAY(5)), move(380, 300)]);
    expect(state.phase).toBe('dragging');
  });

  it('置いたマグネットからもスワイプしない', () => {
    const { state } = play([down(500, 300, PLACED(3)), move(380, 300)]);
    expect(state.phase).toBe('dragging');
  });

  it('スワイプ中の pointercancel は何も起こさない', () => {
    const { state, actions } = play([
      down(500, 300, DAY(1, D.mon)),
      move(380, 300),
      { type: 'pointercancel', pointerId: 1 },
    ]);
    expect(state.phase).toBe('idle');
    expect(actions).toEqual([{ type: 'cancelDrag' }]);
  });

  it('dx / dy が記録される', () => {
    const { state } = play([down(500, 300, DAY(1, D.mon)), move(380, 310)]);
    expect(state.dx).toBe(-120);
    expect(state.dy).toBe(10);
  });

  it('スワイプ後は状態が片付く', () => {
    const { state } = play([down(500, 300, DAY(1, D.mon)), move(380, 300), up(380, 300)]);
    expect(state.dx).toBe(0);
    expect(state.source).toBeNull();
  });
});

describe('drag: ゴミ箱', () => {
  it('置き場のマグネットをゴミ箱へ落とすと整理の合図', () => {
    const { actions } = play([down(10, 10, TRAY(5)), move(100, 500, TRASH), up(100, 500, TRASH)]);
    expect(actions).toEqual([{ type: 'trashSticker', stickerId: 5 }]);
  });

  it('ゴミ箱モードでは置いたもののタップが「消す候補」の切り替えになる', () => {
    const { actions } = play(
      [down(100, 100, PLACED(3)), up(100, 100)],
      { ...createDragState(), trashMode: true }
    );
    expect(actions).toEqual([{ type: 'toggleTrashPick', placeId: 3 }]);
  });

  it('ふつうのタップでは何も起こらない（うっかり変わらない）', () => {
    const { actions, state } = play([down(100, 100, PLACED(3)), up(100, 100)]);
    expect(actions).toHaveLength(0);
    expect(state.phase).toBe('idle');
  });

  it('ゴミ箱モードでもドラッグして動かせる', () => {
    const { actions } = play(
      [down(100, 100, PLACED(3)), move(300, 100, DAY(1, D.fri)), up(300, 100, DAY(1, D.fri))],
      { ...createDragState(), trashMode: true }
    );
    expect(actions).toEqual([{ type: 'movePlacement', placeId: 3, kidId: 1, day: D.fri }]);
  });

  it('Escape でゴミ箱モードから出る', () => {
    const { state, actions } = play([{ type: 'trashmode', on: true }, { type: 'escape' }]);
    expect(state.trashMode).toBeFalsy();
    expect(actions).toEqual([{ type: 'exitTrashMode' }]);
  });

  it('外からモードを合わせるときは action を出さない（往復しない）', () => {
    const on = play([{ type: 'trashmode', on: true }]);
    expect(on.state.trashMode).toBeTruthy();
    expect(on.actions).toHaveLength(0);
    const off = play([{ type: 'trashmode', on: false }], on.state);
    expect(off.state.trashMode).toBeFalsy();
    expect(off.actions).toHaveLength(0);
  });

  it('同じ値なら状態も変えない', () => {
    const state = { ...createDragState(), trashMode: true };
    const result = dragReducer(state, { type: 'trashmode', on: true });
    expect(result.state).toBe(state);
  });

  it('ゴミ箱モードは長押しで入る', () => {
    const { state } = play([down(10, 10, PLACED(7)), { type: 'longpress', pointerId: 1 }]);
    expect(state.trashMode).toBeTruthy();
  });

  it('ゴミ箱モード中も置き場のタップは選択', () => {
    const { actions } = play([down(10, 10, TRAY(5)), up(10, 10)], {
      ...createDragState(),
      trashMode: true,
    });
    expect(actions).toEqual([{ type: 'selectSticker', stickerId: 5 }]);
  });

  it('ゴミ箱の当たり判定を DOM から読める', () => {
    const holder = document.createElement('div');
    holder.innerHTML = '<div data-drop-target="trash"><span>🗑</span></div>';
    expect(parseTarget(holder.firstElementChild)).toEqual(TRASH);
    expect(parseTarget(holder.querySelector('span'))).toEqual(TRASH);
  });

  it('sameTarget はゴミ箱も見分ける', () => {
    expect(sameTarget(TRASH, { kind: 'trash' })).toBeTruthy();
    expect(sameTarget(TRASH, { kind: 'tray' })).toBeFalsy();
    expect(sameTarget(TRASH, DAY(1, 5))).toBeFalsy();
  });
});

describe('drag: DOM からの読み取り', () => {
  function node(html) {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    return /** @type {HTMLElement} */ (holder.firstElementChild);
  }

  it('置き場のトークンを読める', () => {
    expect(parseSource(node('<div data-drag-source="tray" data-sticker-id="7"></div>'))).toEqual(
      TRAY(7)
    );
  });

  it('置かれたトークンを読める', () => {
    expect(parseSource(node('<div data-drag-source="placed" data-place-id="3"></div>'))).toEqual(
      PLACED(3)
    );
  });

  it('日付セルを読める', () => {
    expect(
      parseSource(node('<div data-drag-source="day" data-kid-id="1" data-day="20619"></div>'))
    ).toEqual(DAY(1, 20619));
  });

  it('子要素からでも親のドラッグ元を見つける', () => {
    const host = node('<div data-drag-source="tray" data-sticker-id="7"><span>x</span></div>');
    expect(parseSource(host.querySelector('span'))).toEqual(TRAY(7));
  });

  it('印の無い要素は null', () => {
    expect(parseSource(node('<div></div>'))).toBeNull();
    expect(parseSource(null)).toBeNull();
  });

  it('id が欠けていれば null', () => {
    expect(parseSource(node('<div data-drag-source="tray"></div>'))).toBeNull();
    expect(parseSource(node('<div data-drag-source="placed" data-place-id="0"></div>'))).toBeNull();
  });

  it('ドロップ先を読める', () => {
    expect(
      parseTarget(node('<div data-drop-target="day" data-kid-id="2" data-day="100"></div>'))
    ).toEqual(DAY(2, 100));
    expect(parseTarget(node('<div data-drop-target="tray"></div>'))).toEqual({ kind: 'tray' });
    expect(parseTarget(node('<div></div>'))).toBeNull();
  });

  it('day=0 のドロップ先も読める（1970-01-01）', () => {
    expect(
      parseTarget(node('<div data-drop-target="day" data-kid-id="2" data-day="0"></div>'))
    ).toEqual(DAY(2, 0));
  });

  it('sameTarget は種類と中身で比べる', () => {
    expect(sameTarget(null, null)).toBeTruthy();
    expect(sameTarget(DAY(1, 5), DAY(1, 5))).toBeTruthy();
    expect(sameTarget(DAY(1, 5), DAY(1, 6))).toBeFalsy();
    expect(sameTarget(DAY(1, 5), DAY(2, 5))).toBeFalsy();
    expect(sameTarget({ kind: 'tray' }, { kind: 'tray' })).toBeTruthy();
    expect(sameTarget(DAY(1, 5), { kind: 'tray' })).toBeFalsy();
    expect(sameTarget(null, DAY(1, 5))).toBeFalsy();
  });
});
