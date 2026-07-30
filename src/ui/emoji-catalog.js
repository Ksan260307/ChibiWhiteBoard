/**
 * 絵文字ピッカーの候補。
 *
 * 「探させない」のが目的なので、子どもの予定に出てくるものだけを厳選して並べる。
 * ここに無いものは iPad のキーボードから直接入力できる（自由入力欄）。
 */

export const EMOJI_CATEGORIES = [
  {
    id: 'often',
    name: 'よくつかう',
    emojis: ['🏫', '🎒', '🎹', '🏥', '🌈', '🤸', '🏊', '📚', '🎨', '⚽', '🚗', '🎂'],
  },
  {
    id: 'lesson',
    name: 'ならいごと',
    emojis: [
      '🎹',
      '🎻',
      '🎺',
      '🥁',
      '🩰',
      '⚽',
      '⚾',
      '🏀',
      '🏸',
      '🎾',
      '🏊',
      '🤸',
      '🥋',
      '⛸️',
      '🎨',
      '🔤',
      '✏️',
      '🧮',
      '💻',
      '🧪',
    ],
  },
  {
    id: 'outing',
    name: 'おでかけ',
    emojis: [
      '🌈',
      '🛝',
      '🎡',
      '🎢',
      '🎪',
      '🐘',
      '🦁',
      '🐧',
      '🐠',
      '🌳',
      '⛰️',
      '🏖️',
      '🚗',
      '🚃',
      '🚌',
      '✈️',
      '🛍️',
      '🎬',
      '🏛️',
      '🍿',
    ],
  },
  {
    id: 'life',
    name: 'せいかつ',
    emojis: [
      '🏫',
      '🎒',
      '🏥',
      '💉',
      '🦷',
      '💊',
      '✂️',
      '🛁',
      '🪥',
      '🧺',
      '🧹',
      '🛏️',
      '😴',
      '⏰',
      '🚽',
      '👕',
    ],
  },
  {
    id: 'food',
    name: 'たべもの',
    emojis: ['🍙', '🍞', '🍎', '🍓', '🍰', '🍦', '🍪', '🍜', '🍕', '🍱', '🥕', '🥛'],
  },
  {
    id: 'event',
    name: 'きもち・おいわい',
    emojis: ['🎂', '🎉', '🎁', '⭐', '🌟', '❤️', '😊', '🙌', '👏', '💮', '🎄', '🎏', '🎎', '🌸'],
  },
];

/** 重複を除いた全候補 */
export const ALL_EMOJI = [...new Set(EMOJI_CATEGORIES.flatMap((category) => category.emojis))];

/**
 * @param {string} id
 */
export function getCategory(id) {
  return EMOJI_CATEGORIES.find((category) => category.id === id) || null;
}

/** 既定で開くカテゴリ */
export const DEFAULT_CATEGORY_ID = EMOJI_CATEGORIES[0].id;
