/* 昆山 160 分 - 全局常量与配置 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});

  const SUITS = ['spade', 'heart', 'club', 'diamond'];
  const SUIT_META = {
    spade:   { symbol: '♠', name: '黑桃', color: 'black', order: 0 },
    heart:   { symbol: '♥', name: '红桃', color: 'red',   order: 1 },
    club:    { symbol: '♣', name: '梅花', color: 'black', order: 2 },
    diamond: { symbol: '♦', name: '方块', color: 'red',   order: 3 },
    joker:   { symbol: '★', name: '王',   color: 'joker', order: -1 }
  };

  // 昆山 160 分使用 4 副牌去掉 2、3、4，共 10 个普通点数 + 大小王 = 42 * 4 = 168 张
  const RANKS = ['5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const RANK_VALUE = {
    '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
    '10': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
    'SJ': 100, 'BJ': 101
  };

  const LEVEL_ORDER = ['5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  const CARD_POINTS = {
    '5': 5,
    '10': 10,
    'K': 10
  };

  const DECK_COUNT = 4;
  const HAND_SIZE = 40;
  const BOTTOM_SIZE = 8;
  const TOTAL_CARDS = 168;
  const TOTAL_POINTS = 400;
  const WIN_THRESHOLD = 160;

  // 座位定义：0 南(玩家), 1 东(对手), 2 北(队友), 3 西(对手) — 逆时针 0 -> 1 -> 2 -> 3
  const SEATS = [
    { id: 0, key: 'south', name: '你',       avatar: '我', title: '南家', team: 0, isHuman: true  },
    { id: 1, key: 'east',  name: '周市老陈', avatar: '陈', title: '东家', team: 1, isHuman: false },
    { id: 2, key: 'north', name: '玉山阿芳', avatar: '芳', title: '北家(队友)', team: 0, isHuman: false },
    { id: 3, key: 'west',  name: '巴城老沈', avatar: '沈', title: '西家', team: 1, isHuman: false }
  ];

  // 速度档位（毫秒）
  // dealStep: 每发一张牌的间隔；milestonePause: 每发满 10 张的看牌停顿；declarePause: 出现亮主机会时的思考停顿
  const SPEED_CONFIG = {
    slow:   { dealStep: 100, milestonePause: 900, declarePause: 1500, aiThink: 950, trickPause: 1850, label: '舒缓' },
    normal: { dealStep: 65,  milestonePause: 550, declarePause: 1000, aiThink: 560, trickPause: 1250, label: '标准' },
    fast:   { dealStep: 28,  milestonePause: 200, declarePause: 420,  aiThink: 240, trickPause: 720,  label: '疾速' }
  };

  const STORAGE_KEY = 'ks160_save_v1';

  KS160.CONST = {
    SUITS,
    SUIT_META,
    RANKS,
    RANK_VALUE,
    LEVEL_ORDER,
    CARD_POINTS,
    DECK_COUNT,
    HAND_SIZE,
    BOTTOM_SIZE,
    TOTAL_CARDS,
    TOTAL_POINTS,
    WIN_THRESHOLD,
    SEATS,
    SPEED_CONFIG,
    STORAGE_KEY
  };
})(window);
