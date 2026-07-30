/**
 * 日付ユーティリティ。
 *
 * アプリ内では日付を「epoch day」= 1970-01-01 からの日数（整数）で持つ。
 * タイムゾーンや夏時間で1日ズレる事故を防ぐため、Date との変換は必ずこの
 * モジュールを経由すること。ローカルの暦の y/m/d だけを見て UTC 換算するので、
 * どの地域で開いても「その人の6月13日」は同じ整数になる。
 */

export const DAY_MS = 86400000;

/** 0=日曜 ... 6=土曜 */
export const WEEKDAY_KANJI = ['日', '月', '火', '水', '木', '金', '土'];
/** ふりがな（写真のボードと同じ並び） */
export const WEEKDAY_KANA = ['にち', 'げつ', 'か', 'すい', 'もく', 'きん', 'ど'];

/** 月表示のセル数（6行 × 7列） */
export const MONTH_CELLS = 42;

/**
 * ローカル暦の日付 → epoch day
 * @param {Date} date
 * @returns {number}
 */
export function toDay(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

/**
 * epoch day → ローカル暦の 00:00 の Date
 * @param {number} day
 * @returns {Date}
 */
export function fromDay(day) {
  const utc = new Date(day * DAY_MS);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

/**
 * 年月日（月は 1-12）→ epoch day
 * @param {number} y
 * @param {number} m 1-12
 * @param {number} d
 * @returns {number}
 */
export function ymdToDay(y, m, d) {
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

/**
 * epoch day → { y, m (1-12), d }
 * @param {number} day
 */
export function dayToYmd(day) {
  const utc = new Date(day * DAY_MS);
  return { y: utc.getUTCFullYear(), m: utc.getUTCMonth() + 1, d: utc.getUTCDate() };
}

/**
 * 曜日。0=日曜 ... 6=土曜。1970-01-01 は木曜(4)。
 * @param {number} day
 * @returns {number}
 */
export function weekdayOf(day) {
  return (((day + 4) % 7) + 7) % 7;
}

/**
 * 今日の epoch day
 * @param {number} [nowMs]
 */
export function todayDay(nowMs = Date.now()) {
  return toDay(new Date(nowMs));
}

/**
 * @param {number} day
 * @param {number} n
 */
export function addDays(day, n) {
  return day + n;
}

/** うるう年 */
export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/**
 * その月の日数
 * @param {number} y
 * @param {number} m 1-12
 */
export function daysInMonth(y, m) {
  const table = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (m === 2 && isLeapYear(y)) return 29;
  return table[m - 1];
}

/**
 * 月を加減算する。日は月末で丸める（1/31 の +1ヶ月 → 2/28）。
 * @param {number} day
 * @param {number} n
 */
export function addMonths(day, n) {
  const { y, m, d } = dayToYmd(day);
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return ymdToDay(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/**
 * 週の初日。
 * @param {number} day
 * @param {number} weekStart 0=日曜はじまり, 1=月曜はじまり
 */
export function startOfWeek(day, weekStart = 1) {
  const w = weekdayOf(day);
  return day - (((w - weekStart) % 7) + 7) % 7;
}

/**
 * 週の 7 日分。
 * @param {number} anchorDay 週内のどの日でもよい
 * @param {number} weekStart
 * @returns {number[]}
 */
export function weekDays(anchorDay, weekStart = 1) {
  const first = startOfWeek(anchorDay, weekStart);
  const out = new Array(7);
  for (let i = 0; i < 7; i++) out[i] = first + i;
  return out;
}

/** 月の初日の epoch day */
export function startOfMonth(day) {
  const { y, m } = dayToYmd(day);
  return ymdToDay(y, m, 1);
}

/** 月の末日の epoch day */
export function endOfMonth(day) {
  const { y, m } = dayToYmd(day);
  return ymdToDay(y, m, daysInMonth(y, m));
}

/**
 * 同じ月か
 * @param {number} a
 * @param {number} b
 */
export function sameMonth(a, b) {
  const x = dayToYmd(a);
  const y = dayToYmd(b);
  return x.y === y.y && x.m === y.m;
}

/**
 * 月表示用の 6×7 グリッド。前月・翌月のはみ出し日も埋める。
 * @param {number} anchorDay 月内のどの日でもよい
 * @param {number} weekStart
 * @returns {{days: number[], inMonth: boolean[], year: number, month: number}}
 */
export function monthGrid(anchorDay, weekStart = 1) {
  const { y, m } = dayToYmd(anchorDay);
  const first = ymdToDay(y, m, 1);
  const gridStart = startOfWeek(first, weekStart);
  const days = new Array(MONTH_CELLS);
  const inMonth = new Array(MONTH_CELLS);
  for (let i = 0; i < MONTH_CELLS; i++) {
    const d = gridStart + i;
    days[i] = d;
    inMonth[i] = sameMonth(d, first);
  }
  return { days, inMonth, year: y, month: m };
}

/**
 * 週表示のヘッダ用に、曜日の漢字とふりがなを返す。
 * @param {number} day
 */
export function weekdayLabel(day) {
  const w = weekdayOf(day);
  return { index: w, kanji: WEEKDAY_KANJI[w], kana: WEEKDAY_KANA[w] };
}

/** 土曜か */
export function isSaturday(day) {
  return weekdayOf(day) === 6;
}

/** 日曜か */
export function isSunday(day) {
  return weekdayOf(day) === 0;
}

/**
 * 'YYYY-MM-DD'
 * @param {number} day
 */
export function formatYmd(day) {
  const { y, m, d } = dayToYmd(day);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * 'YYYY-MM-DD' → epoch day。形式が違えば null。
 * @param {string} text
 * @returns {number|null}
 */
export function parseYmd(text) {
  if (typeof text !== 'string') return null;
  const m = /^(-?\d{1,6})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12) return null;
  if (d < 1 || d > daysInMonth(y, mo)) return null;
  return ymdToDay(y, mo, d);
}

/**
 * 「6月13日（げつ）」のような読み上げ用ラベル。
 * @param {number} day
 */
export function speakLabel(day) {
  const { m, d } = dayToYmd(day);
  return `${m}月${d}日（${weekdayLabel(day).kanji}）`;
}

/**
 * 週の表示見出し。同じ月なら「6月」、月をまたぐなら「6月〜7月」。
 * @param {number[]} days
 */
export function weekMonthLabel(days) {
  if (!days.length) return '';
  const a = dayToYmd(days[0]);
  const b = dayToYmd(days[days.length - 1]);
  return a.m === b.m ? `${a.m}` : `${a.m}〜${b.m}`;
}
