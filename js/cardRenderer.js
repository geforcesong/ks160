/* 昆山 160 分 - 高精度矢量 SVG 真实扑克牌面渲染器 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});

  // 真实扑克牌传统点阵坐标（100 x 144 视口内的中间花色区）
  // [x, y, flip]
  const PIP_LAYOUTS = {
    '5': [
      [34, 38, false], [66, 38, false],
      [50, 72, false],
      [34, 106, true], [66, 106, true]
    ],
    '6': [
      [34, 36, false], [66, 36, false],
      [34, 72, false], [66, 72, false],
      [34, 108, true], [66, 108, true]
    ],
    '7': [
      [34, 36, false], [66, 36, false],
      [50, 54, false],
      [34, 72, false], [66, 72, false],
      [34, 108, true], [66, 108, true]
    ],
    '8': [
      [34, 36, false], [66, 36, false],
      [50, 54, false],
      [34, 72, false], [66, 72, false],
      [50, 90, true],
      [34, 108, true], [66, 108, true]
    ],
    '9': [
      [34, 34, false], [66, 34, false],
      [34, 58, false], [66, 58, false],
      [50, 72, false],
      [34, 86, true],  [66, 86, true],
      [34, 110, true], [66, 110, true]
    ],
    '10': [
      [34, 34, false], [66, 34, false],
      [50, 47, false],
      [34, 60, false], [66, 60, false],
      [34, 84, true],  [66, 84, true],
      [50, 97, true],
      [34, 110, true], [66, 110, true]
    ]
  };

  // 四种花色的矢量路径（中心在 0,0，范围约 -10..10）
  function suitPath(suit) {
    switch (suit) {
      case 'spade':
        return '<path d="M0,-10 C3.5,-5 9.5,-0.8 9.5,3.4 C9.5,6.8 6.8,8.7 4.1,8.7 C2.3,8.7 1.1,7.8 0.5,6.8 C0.7,8.8 1.6,10.2 3.3,10.8 L-3.3,10.8 C-1.6,10.2 -0.7,8.8 -0.5,6.8 C-1.1,7.8 -2.3,8.7 -4.1,8.7 C-6.8,8.7 -9.5,6.8 -9.5,3.4 C-9.5,-0.8 -3.5,-5 0,-10 Z"/>';
      case 'heart':
        return '<path d="M0,10 C-1,8.4 -9.5,2.8 -9.5,-3.1 C-9.5,-7.1 -6.6,-9.6 -3.5,-9.6 C-1.5,-9.6 -0.3,-8.3 0,-6.9 C0.3,-8.3 1.5,-9.6 3.5,-9.6 C6.6,-9.6 9.5,-7.1 9.5,-3.1 C9.5,2.8 1,8.4 0,10 Z"/>';
      case 'diamond':
        return '<path d="M0,-10.5 L8.6,0 L0,10.5 L-8.6,0 Z"/>';
      case 'club':
        return '<path d="M0,-10 C2.9,-10 5,-7.8 5,-5.1 C5,-3.4 4,-2 2.6,-1.2 C4,-1.8 5.2,-2 6.2,-1.6 C8.4,-0.8 9.7,1.4 9.2,3.8 C8.7,6.3 6.3,7.9 3.8,7.4 C2.3,7.1 1.1,6.2 0.5,5.1 C0.8,7.7 1.7,9.6 3.4,10.5 L-3.4,10.5 C-1.7,9.6 -0.8,7.7 -0.5,5.1 C-1.1,6.2 -2.3,7.1 -3.8,7.4 C-6.3,7.9 -8.7,6.3 -9.2,3.8 C-9.7,1.4 -8.4,-0.8 -6.2,-1.6 C-5.2,-2 -4,-1.8 -2.6,-1.2 C-4,-2 -5,-3.4 -5,-5.1 C-5,-7.8 -2.9,-10 0,-10 Z"/>';
      default:
        return '';
    }
  }

  function suitColor(suit) {
    return (suit === 'heart' || suit === 'diamond') ? '#c81e2b' : '#1b2028';
  }

  function renderPip(suit, x, y, scale, flip) {
    const rot = flip ? ' rotate(180)' : '';
    return `<g transform="translate(${x},${y}) scale(${scale})${rot}" fill="${suitColor(suit)}">${suitPath(suit)}</g>`;
  }

  // 渲染古典 J / Q / K 皇家牌面（双头对称风格）
  function renderCourtArt(rank, suit) {
    const mainColor = suitColor(suit);
    const accent = (suit === 'heart' || suit === 'diamond') ? '#1e4273' : '#b5242d';
    const gold = '#d4a13e';
    const goldLight = '#f6dc93';

    let emblem = '';
    if (rank === 'K') {
      // 国王：五尖皇冠 + 交叉权杖/宝剑
      emblem = `
        <g transform="translate(50, 72)">
          <path d="M-19,20 L-19,-4 L-11,4 L0,-14 L11,4 L19,-4 L19,20 Z" fill="${gold}" stroke="#7b5514" stroke-width="1.3"/>
          <rect x="-20" y="18" width="40" height="6" rx="2" fill="${accent}" stroke="#7b5514" stroke-width="1"/>
          <circle cx="0" cy="-16" r="2.7" fill="${mainColor}"/>
          <circle cx="-19" cy="-6" r="2.2" fill="${goldLight}"/>
          <circle cx="19" cy="-6" r="2.2" fill="${goldLight}"/>
          <circle cx="-8" cy="11" r="2.2" fill="${mainColor}"/>
          <circle cx="0" cy="11" r="2.6" fill="${goldLight}"/>
          <circle cx="8" cy="11" r="2.2" fill="${mainColor}"/>
          <line x1="-14" y1="-26" x2="14" y2="-26" stroke="${gold}" stroke-width="1.6"/>
          <line x1="-14" y1="30" x2="14" y2="30" stroke="${gold}" stroke-width="1.6"/>
        </g>`;
    } else if (rank === 'Q') {
      // 皇后：优雅三瓣冠冕 + 玫瑰菱纹
      emblem = `
        <g transform="translate(50, 72)">
          <path d="M-17,16 C-19,4 -16,-6 -11,-12 L-5,2 L0,-17 L5,2 L11,-12 C16,-6 19,4 17,16 Z" fill="${gold}" stroke="#7b5514" stroke-width="1.2"/>
          <ellipse cx="0" cy="19" rx="18" ry="4" fill="${mainColor}" stroke="${gold}" stroke-width="1.2"/>
          <circle cx="0" cy="-19" r="3" fill="${accent}" stroke="${goldLight}" stroke-width="1"/>
          <circle cx="-11" cy="-14" r="2.2" fill="${mainColor}"/>
          <circle cx="11" cy="-14" r="2.2" fill="${mainColor}"/>
          <path d="M0,1 L5,7 L0,13 L-5,7 Z" fill="${accent}"/>
        </g>`;
    } else {
      // 侍从 J：骑士盾牌 + 羽饰头盔轮廓
      emblem = `
        <g transform="translate(50, 72)">
          <path d="M0,-20 L16,-12 L14,8 C12,18 5,23 0,26 C-5,23 -12,18 -14,8 L-16,-12 Z" fill="${accent}" stroke="${gold}" stroke-width="2"/>
          <path d="M0,-14 L10,-9 L9,6 C7.5,13 3,17 0,19 C-3,17 -7.5,13 -9,6 L-10,-9 Z" fill="${goldLight}" opacity="0.24"/>
          <line x1="0" y1="-19" x2="0" y2="25" stroke="${gold}" stroke-width="1.5"/>
          <line x1="-14" y1="-2" x2="14" y2="-2" stroke="${gold}" stroke-width="1.5"/>
          <circle cx="0" cy="-2" r="4.2" fill="${mainColor}" stroke="${gold}" stroke-width="1.2"/>
        </g>`;
    }

    return `
      <rect x="22" y="23" width="56" height="98" rx="4" fill="#faf4e4" stroke="${gold}" stroke-width="1.3"/>
      <rect x="25" y="26" width="50" height="92" rx="2.5" fill="none" stroke="${accent}" stroke-width="0.7" stroke-dasharray="2.5 1.8" opacity="0.65"/>
      <path d="M25,40 L39,26 M75,40 L61,26 M25,104 L39,118 M75,104 L61,118" stroke="${gold}" stroke-width="1" opacity="0.8"/>
      ${renderPip(suit, 33, 38, 0.72, false)}
      ${renderPip(suit, 67, 106, 0.72, true)}
      ${emblem}
      <text x="50" y="42" text-anchor="middle" font-family="Georgia, serif" font-size="11" font-weight="700" fill="${accent}" opacity="0.85">${rank}</text>
      <text x="50" y="109" text-anchor="middle" font-family="Georgia, serif" font-size="11" font-weight="700" fill="${accent}" opacity="0.85" transform="rotate(180 50 105)">${rank}</text>
    `;
  }

  // 渲染精绘 Ace（黑桃 A 特别华丽）
  function renderAceArt(suit) {
    const color = suitColor(suit);
    if (suit === 'spade') {
      return `
        <g transform="translate(50, 72)">
          <circle cx="0" cy="0" r="26" fill="none" stroke="#d6b468" stroke-width="1.1" stroke-dasharray="3 2"/>
          <circle cx="0" cy="0" r="22" fill="#f7f0df" stroke="#1b2028" stroke-width="0.8" opacity="0.65"/>
          <g transform="scale(2.15)" fill="${color}">${suitPath('spade')}</g>
          <path d="M0,-8 L3.2,0 L0,6 L-3.2,0 Z" fill="#f7dc94" opacity="0.88"/>
        </g>`;
    }
    return `
      <g transform="translate(50, 72)">
        <circle cx="0" cy="0" r="23" fill="none" stroke="${color}" stroke-width="0.7" opacity="0.2"/>
        <g transform="scale(2.25)" fill="${color}">${suitPath(suit)}</g>
      </g>`;
  }

  // 渲染大王 / 小王
  function renderJokerSVG(isBig, isTrumpBadge) {
    const primary = isBig ? '#c81e2b' : '#1d324d';
    const secondary = isBig ? '#d99a26' : '#5f7c9e';
    const hatLeft = isBig ? '#d93232' : '#2d4b73';
    const hatRight = isBig ? '#1f64b0' : '#43556b';
    const hatMid = isBig ? '#e2aa2d' : '#7b93b0';
    const label = isBig ? '大王' : '小王';
    const letters = ['J', 'O', 'K', 'E', 'R'];

    const sideTextLeft = letters.map((ch, idx) =>
      `<text x="11.5" y="${22 + idx * 10.5}" text-anchor="middle" font-family="Georgia, serif" font-size="10.5" font-weight="800" fill="${primary}">${ch}</text>`
    ).join('');

    const sideTextRight = letters.map((ch, idx) =>
      `<text x="88.5" y="${124 - idx * 10.5}" text-anchor="middle" font-family="Georgia, serif" font-size="10.5" font-weight="800" fill="${primary}" transform="rotate(180 88.5 ${121 - idx * 10.5})">${ch}</text>`
    ).join('');

    const trumpSeal = isTrumpBadge ? renderTrumpSeal(true) : '';

    return `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="2" width="96" height="140" rx="8" fill="#fefcf6" stroke="${secondary}" stroke-width="1.2"/>
      <rect x="19" y="16" width="62" height="112" rx="6" fill="${isBig ? '#fdf6e7' : '#f3f6fa'}" stroke="${secondary}" stroke-width="1"/>
      ${sideTextLeft}
      ${sideTextRight}
      <g transform="translate(50, 74)">
        <!-- 宫廷小丑三叉帽 -->
        <path d="M-21,-6 C-26,-20 -18,-31 -6,-26 C-10,-19 -9,-12 -4,-7 Z" fill="${hatLeft}" stroke="#222" stroke-width="0.9"/>
        <path d="M21,-6 C26,-20 18,-31 6,-26 C10,-19 9,-12 4,-7 Z" fill="${hatRight}" stroke="#222" stroke-width="0.9"/>
        <path d="M-10,-8 C-9,-28 0,-36 0,-36 C0,-36 9,-28 10,-8 Z" fill="${hatMid}" stroke="#222" stroke-width="0.9"/>
        <circle cx="-20" cy="-24" r="3.4" fill="${secondary}"/>
        <circle cx="20" cy="-24" r="3.4" fill="${secondary}"/>
        <circle cx="0" cy="-37" r="3.8" fill="${primary}"/>
        <!-- 脸部与微笑 -->
        <ellipse cx="0" cy="4" rx="14" ry="15" fill="#fff8ec" stroke="${primary}" stroke-width="1.2"/>
        <circle cx="-5" cy="1" r="1.7" fill="#1d2430"/>
        <circle cx="5" cy="1" r="1.7" fill="#1d2430"/>
        <path d="M-6,8 Q0,14 6,8" fill="none" stroke="${primary}" stroke-width="1.5" stroke-linecap="round"/>
        <!-- 宫廷花领 -->
        <path d="M-18,17 L-10,24 L-4,18 L0,26 L4,18 L10,24 L18,17 L13,31 L-13,31 Z" fill="${primary}" stroke="${secondary}" stroke-width="0.9"/>
        <text x="0" y="45" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11" font-weight="800" fill="${primary}">${label}</text>
      </g>
      ${trumpSeal}
    </svg>`;
  }

  function renderTrumpSeal(isJoker) {
    const x = isJoker ? 11.5 : 13;
    const y = isJoker ? 84 : 56;
    return `
      <g transform="translate(${x}, ${y})">
        <circle cx="0" cy="0" r="7.2" fill="#f7dc94" stroke="#9e6d18" stroke-width="1.1"/>
        <text x="0" y="3.1" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="8.6" font-weight="800" fill="#5e3704">主</text>
      </g>`;
  }

  // 生成单张正面 SVG（带缓存键提高 40 张手牌重绘性能）
  const svgCache = new Map();

  function getCardFaceSVG(card, options) {
    const isTrump = !!(options && options.isTrump);
    const isLevel = !!(options && options.isLevel);
    const cacheKey = `${card.suit}_${card.rank}_${isTrump ? 1 : 0}_${isLevel ? 1 : 0}`;
    if (svgCache.has(cacheKey)) {
      return svgCache.get(cacheKey);
    }

    let svg = '';
    if (card.suit === 'joker') {
      svg = renderJokerSVG(card.rank === 'BJ', isTrump);
    } else {
      const color = suitColor(card.suit);
      const rankStr = card.rank;
      const isTen = rankStr === '10';
      const fontSize = isTen ? 16.5 : 19;
      const letterSpacing = isTen ? '-1.4' : '0';

      let centerArt = '';
      if (PIP_LAYOUTS[rankStr]) {
        centerArt = PIP_LAYOUTS[rankStr]
          .map(([x, y, flip]) => renderPip(card.suit, x, y, 0.92, flip))
          .join('');
      } else if (rankStr === 'A') {
        centerArt = renderAceArt(card.suit);
      } else {
        centerArt = renderCourtArt(rankStr, card.suit);
      }

      // 分牌淡金微光角标（5 / 10 / K），帮玩家一眼识别分牌（避开左侧“主”印章）
      const isPointCard = rankStr === '5' || rankStr === '10' || rankStr === 'K';
      const bgFill = isLevel ? '#fff9e8' : '#fefcf6';
      const borderColor = isLevel ? '#d5a13a' : (isTrump ? '#ccb27b' : '#e4dccb');

      const pointDot = isPointCard
        ? `<circle cx="13" cy="${isTrump ? 70 : 54}" r="2.8" fill="#e5a928" opacity="0.88"/>`
        : '';

      svg = `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg">
        <rect x="1.5" y="1.5" width="97" height="141" rx="8" fill="${bgFill}" stroke="${borderColor}" stroke-width="${isLevel ? 1.8 : 1}"/>
        <!-- 左上角标 -->
        <text x="13" y="23" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" font-weight="800" letter-spacing="${letterSpacing}" fill="${color}">${rankStr}</text>
        ${renderPip(card.suit, 13, 37, 0.68, false)}
        ${pointDot}
        <!-- 右下角标（倒置） -->
        <g transform="rotate(180 50 72)">
          <text x="13" y="23" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" font-weight="800" letter-spacing="${letterSpacing}" fill="${color}">${rankStr}</text>
          ${renderPip(card.suit, 13, 37, 0.68, false)}
        </g>
        <!-- 牌面中心花色/人像 -->
        ${centerArt}
        ${isTrump ? renderTrumpSeal() : ''}
      </svg>`;
    }

    svgCache.set(cacheKey, svg);
    return svg;
  }

  // 经典复古菱格纹牌背 SVG
  const CARD_BACK_SVG = `<svg viewBox="0 0 100 144" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="ksBackPattern" width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M6 0 L12 6 L6 12 L0 6 Z" fill="none" stroke="#e4c279" stroke-width="0.7" opacity="0.45"/>
        <circle cx="6" cy="6" r="1.2" fill="#f3d998" opacity="0.55"/>
      </pattern>
    </defs>
    <rect x="1.5" y="1.5" width="97" height="141" rx="8" fill="#fdfaf2"/>
    <rect x="6" y="6" width="88" height="132" rx="5" fill="#7c1824"/>
    <rect x="9" y="9" width="82" height="126" rx="4" fill="url(#ksBackPattern)" stroke="#e4c279" stroke-width="1.2"/>
    <rect x="13" y="13" width="74" height="118" rx="3" fill="none" stroke="#f5dc99" stroke-width="0.6" opacity="0.7"/>
    <g transform="translate(50, 72)">
      <path d="M0,-22 L17,0 L0,22 L-17,0 Z" fill="#5e1019" stroke="#f0cf80" stroke-width="1.4"/>
      <text x="0" y="4.5" text-anchor="middle" font-family="Georgia, serif" font-size="11" font-weight="800" fill="#f7dc94">160</text>
    </g>
  </svg>`;

  function createCardElement(card, options) {
    const el = document.createElement('div');
    el.className = 'poker-card';
    if (options && options.back) {
      el.classList.add('card-back');
      el.innerHTML = CARD_BACK_SVG;
      return el;
    }
    el.dataset.cardId = String(card.id);
    el.innerHTML = getCardFaceSVG(card, options);
    return el;
  }

  KS160.CardRenderer = {
    getCardFaceSVG,
    createCardElement,
    CARD_BACK_SVG
  };
})(window);
