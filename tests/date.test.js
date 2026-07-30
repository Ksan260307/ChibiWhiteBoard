import { describe, it, expect } from './harness.js';
import {
  DAY_MS,
  MONTH_CELLS,
  WEEKDAY_KANA,
  WEEKDAY_KANJI,
  addDays,
  addMonths,
  dayToYmd,
  daysInMonth,
  endOfMonth,
  formatYmd,
  fromDay,
  isLeapYear,
  isSaturday,
  isSunday,
  monthGrid,
  parseYmd,
  sameMonth,
  speakLabel,
  startOfMonth,
  startOfWeek,
  todayDay,
  toDay,
  weekDays,
  weekMonthLabel,
  weekdayLabel,
  weekdayOf,
  ymdToDay,
} from '../src/util/date.js';

describe('date: epoch day の変換', () => {
  it('1970-01-01 は 0 日', () => {
    expect(ymdToDay(1970, 1, 1)).toBe(0);
  });

  it('2026-06-15 は 20619 日', () => {
    expect(ymdToDay(2026, 6, 15)).toBe(20619);
  });

  it('epoch 前の日付は負になる', () => {
    expect(ymdToDay(1969, 12, 31)).toBe(-1);
  });

  it('toDay は Date のローカル年月日だけを見る', () => {
    expect(toDay(new Date(2026, 5, 15, 23, 59, 59))).toBe(20619);
  });

  it('同じ日の 00:00 と 23:59 は同じ epoch day', () => {
    expect(toDay(new Date(2026, 5, 15, 0, 0, 0))).toBe(toDay(new Date(2026, 5, 15, 23, 59, 59)));
  });

  it('fromDay はローカルの 00:00 を返す', () => {
    const date = fromDay(20619);
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(5);
    expect(date.getDate()).toBe(15);
    expect(date.getHours()).toBe(0);
  });

  it('toDay と fromDay は往復する', () => {
    for (let day = 20000; day < 20050; day++) expect(toDay(fromDay(day))).toBe(day);
  });

  it('dayToYmd と ymdToDay は往復する', () => {
    const { y, m, d } = dayToYmd(20619);
    expect([y, m, d]).toEqual([2026, 6, 15]);
    expect(ymdToDay(y, m, d)).toBe(20619);
  });

  it('DAY_MS は 86400000', () => {
    expect(DAY_MS).toBe(86400000);
  });

  it('todayDay は与えた時刻の日を返す', () => {
    const ms = new Date(2026, 5, 15, 12, 0, 0).getTime();
    expect(todayDay(ms)).toBe(20619);
  });
});

describe('date: 曜日', () => {
  it('1970-01-01 は木曜(4)', () => {
    expect(weekdayOf(0)).toBe(4);
  });

  it('2026-06-15 は月曜(1)', () => {
    expect(weekdayOf(20619)).toBe(1);
  });

  it('負の日でも 0..6 に収まる', () => {
    for (let day = -20; day < 0; day++) {
      const w = weekdayOf(day);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(6);
    }
  });

  it('7 日進むと同じ曜日', () => {
    expect(weekdayOf(20619)).toBe(weekdayOf(20619 + 7));
  });

  it('漢字とふりがなは 7 個ずつで日曜はじまり', () => {
    expect(WEEKDAY_KANJI).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    expect(WEEKDAY_KANA).toEqual(['にち', 'げつ', 'か', 'すい', 'もく', 'きん', 'ど']);
  });

  it('weekdayLabel が漢字とふりがなを返す', () => {
    expect(weekdayLabel(20619)).toEqual({ index: 1, kanji: '月', kana: 'げつ' });
  });

  it('土曜と日曜を見分ける', () => {
    expect(isSaturday(ymdToDay(2026, 6, 20))).toBeTruthy();
    expect(isSunday(ymdToDay(2026, 6, 21))).toBeTruthy();
    expect(isSaturday(20619)).toBeFalsy();
    expect(isSunday(20619)).toBeFalsy();
  });

  it('speakLabel は読み上げ用の文になる', () => {
    expect(speakLabel(20619)).toBe('6月15日（月）');
  });
});

describe('date: 週', () => {
  it('月曜はじまりでは月曜がそのまま週頭', () => {
    expect(startOfWeek(20619, 1)).toBe(20619);
  });

  it('月曜はじまりで日曜は前の月曜に寄る', () => {
    expect(startOfWeek(ymdToDay(2026, 6, 21), 1)).toBe(20619);
  });

  it('日曜はじまりでは月曜は前の日曜に寄る', () => {
    expect(startOfWeek(20619, 0)).toBe(ymdToDay(2026, 6, 14));
  });

  it('日曜はじまりで日曜はそのまま週頭', () => {
    expect(startOfWeek(ymdToDay(2026, 6, 21), 0)).toBe(ymdToDay(2026, 6, 21));
  });

  it('weekDays は 7 日連続で返す', () => {
    const days = weekDays(ymdToDay(2026, 6, 18), 1);
    expect(days).toHaveLength(7);
    expect(days[0]).toBe(20619);
    expect(days[6]).toBe(20619 + 6);
    for (let i = 1; i < 7; i++) expect(days[i] - days[i - 1]).toBe(1);
  });

  it('週の並びは月火水木金土日になる', () => {
    const kanji = weekDays(20619, 1).map((day) => weekdayLabel(day).kanji);
    expect(kanji).toEqual(['月', '火', '水', '木', '金', '土', '日']);
  });

  it('日曜はじまりの並びは日月火水木金土', () => {
    const kanji = weekDays(20619, 0).map((day) => weekdayLabel(day).kanji);
    expect(kanji).toEqual(['日', '月', '火', '水', '木', '金', '土']);
  });

  it('週内のどの日を渡しても同じ 7 日になる', () => {
    const base = weekDays(20619, 1);
    for (let i = 0; i < 7; i++) expect(weekDays(20619 + i, 1)).toEqual(base);
  });

  it('月をまたぐ週の見出しは 2 つの月を出す', () => {
    expect(weekMonthLabel(weekDays(ymdToDay(2026, 6, 30), 1))).toBe('6〜7');
    expect(weekMonthLabel(weekDays(20619, 1))).toBe('6');
  });

  it('addDays は素直に足す', () => {
    expect(addDays(20619, 7)).toBe(20626);
    expect(addDays(20619, -7)).toBe(20612);
  });
});

describe('date: 月', () => {
  it('うるう年を判定する', () => {
    expect(isLeapYear(2024)).toBeTruthy();
    expect(isLeapYear(2025)).toBeFalsy();
    expect(isLeapYear(2000)).toBeTruthy();
    expect(isLeapYear(2100)).toBeFalsy();
  });

  it('2024年2月は29日、2026年2月は28日', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2100, 2)).toBe(28);
  });

  it('各月の日数が正しい', () => {
    expect([1, 3, 5, 7, 8, 10, 12].map((m) => daysInMonth(2026, m))).toEqual([31, 31, 31, 31, 31, 31, 31]);
    expect([4, 6, 9, 11].map((m) => daysInMonth(2026, m))).toEqual([30, 30, 30, 30]);
  });

  it('2024-02-29 が存在する', () => {
    expect(dayToYmd(ymdToDay(2024, 2, 29))).toEqual({ y: 2024, m: 2, d: 29 });
  });

  it('startOfMonth と endOfMonth', () => {
    expect(startOfMonth(20619)).toBe(ymdToDay(2026, 6, 1));
    expect(endOfMonth(20619)).toBe(ymdToDay(2026, 6, 30));
  });

  it('sameMonth は年も見る', () => {
    expect(sameMonth(ymdToDay(2026, 6, 1), ymdToDay(2026, 6, 30))).toBeTruthy();
    expect(sameMonth(ymdToDay(2026, 6, 30), ymdToDay(2026, 7, 1))).toBeFalsy();
    expect(sameMonth(ymdToDay(2025, 6, 15), ymdToDay(2026, 6, 15))).toBeFalsy();
  });

  it('addMonths が月をまたぐ', () => {
    expect(dayToYmd(addMonths(20619, 1))).toEqual({ y: 2026, m: 7, d: 15 });
    expect(dayToYmd(addMonths(20619, -1))).toEqual({ y: 2026, m: 5, d: 15 });
  });

  it('addMonths が年をまたぐ', () => {
    expect(dayToYmd(addMonths(ymdToDay(2026, 12, 15), 1))).toEqual({ y: 2027, m: 1, d: 15 });
    expect(dayToYmd(addMonths(ymdToDay(2026, 1, 15), -1))).toEqual({ y: 2025, m: 12, d: 15 });
  });

  it('addMonths は月末で丸める', () => {
    expect(dayToYmd(addMonths(ymdToDay(2026, 1, 31), 1))).toEqual({ y: 2026, m: 2, d: 28 });
    expect(dayToYmd(addMonths(ymdToDay(2024, 1, 31), 1))).toEqual({ y: 2024, m: 2, d: 29 });
    expect(dayToYmd(addMonths(ymdToDay(2026, 3, 31), -1))).toEqual({ y: 2026, m: 2, d: 28 });
  });

  it('addMonths を 12 回足すと 1 年後', () => {
    let day = ymdToDay(2026, 3, 10);
    for (let i = 0; i < 12; i++) day = addMonths(day, 1);
    expect(dayToYmd(day)).toEqual({ y: 2027, m: 3, d: 10 });
  });
});

describe('date: 月表示グリッド', () => {
  it('いつでも 42 セル', () => {
    expect(MONTH_CELLS).toBe(42);
    for (let m = 1; m <= 12; m++) {
      const grid = monthGrid(ymdToDay(2026, m, 10), 1);
      expect(grid.days).toHaveLength(42);
      expect(grid.inMonth).toHaveLength(42);
    }
  });

  it('セルは 1 日ずつ連続している', () => {
    const grid = monthGrid(20619, 1);
    for (let i = 1; i < 42; i++) expect(grid.days[i] - grid.days[i - 1]).toBe(1);
  });

  it('先頭は週のはじまりの曜日になる', () => {
    expect(weekdayOf(monthGrid(ymdToDay(2026, 7, 10), 1).days[0])).toBe(1);
    expect(weekdayOf(monthGrid(ymdToDay(2026, 7, 10), 0).days[0])).toBe(0);
  });

  it('2026年7月（水はじまり）は前月が 2 日はみ出す', () => {
    const grid = monthGrid(ymdToDay(2026, 7, 10), 1);
    expect(grid.inMonth[0]).toBeFalsy();
    expect(grid.inMonth[1]).toBeFalsy();
    expect(grid.inMonth[2]).toBeTruthy();
    expect(dayToYmd(grid.days[2])).toEqual({ y: 2026, m: 7, d: 1 });
  });

  it('2026年6月（月はじまり・30日）は先頭がぴったり合う', () => {
    const grid = monthGrid(20619, 1);
    expect(grid.inMonth[0]).toBeTruthy();
    expect(dayToYmd(grid.days[0])).toEqual({ y: 2026, m: 6, d: 1 });
    expect(grid.inMonth.filter(Boolean)).toHaveLength(30);
  });

  it('月内セルの数はその月の日数と一致する', () => {
    for (let m = 1; m <= 12; m++) {
      const grid = monthGrid(ymdToDay(2026, m, 10), 1);
      expect(grid.inMonth.filter(Boolean).length).toBe(daysInMonth(2026, m));
    }
  });

  it('year と month を返す', () => {
    const grid = monthGrid(ymdToDay(2026, 7, 20), 1);
    expect(grid.year).toBe(2026);
    expect(grid.month).toBe(7);
  });

  it('月内のどの日を渡しても同じグリッドになる', () => {
    const base = monthGrid(ymdToDay(2026, 7, 1), 1);
    expect(monthGrid(ymdToDay(2026, 7, 31), 1).days).toEqual(base.days);
  });

  it('うるう年の 2 月も 42 セルに収まる', () => {
    const grid = monthGrid(ymdToDay(2024, 2, 1), 1);
    expect(grid.inMonth.filter(Boolean)).toHaveLength(29);
  });
});

describe('date: 文字列', () => {
  it('formatYmd はゼロ埋めする', () => {
    expect(formatYmd(20619)).toBe('2026-06-15');
    expect(formatYmd(ymdToDay(2026, 1, 2))).toBe('2026-01-02');
  });

  it('parseYmd は往復する', () => {
    expect(parseYmd('2026-06-15')).toBe(20619);
    expect(parseYmd(formatYmd(12345))).toBe(12345);
  });

  it('parseYmd は変な文字列を null にする', () => {
    expect(parseYmd('2026-6-15')).toBeNull();
    expect(parseYmd('2026/06/15')).toBeNull();
    expect(parseYmd('2026-13-01')).toBeNull();
    expect(parseYmd('2026-02-30')).toBeNull();
    expect(parseYmd('')).toBeNull();
    expect(parseYmd(null)).toBeNull();
  });

  it('parseYmd はうるう日を通す', () => {
    expect(parseYmd('2024-02-29')).toBe(ymdToDay(2024, 2, 29));
    expect(parseYmd('2026-02-29')).toBeNull();
  });
});
