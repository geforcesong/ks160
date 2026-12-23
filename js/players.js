/* 昆山 160 分 - 牌搭子随机昵称生成与座位应用 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;

  // 昆山本地地名 + 常见姓氏 + 名字用字组合出“地域感”昵称，如「花桥老顾」「千灯阿强」
  const TOWNS = [
    '玉山', '周市', '巴城', '花桥', '千灯', '锦溪', '周庄',
    '张浦', '陆家', '石浦', '正仪', '蓬朗', '陆杨', '南港', '兵希'
  ];
  const SURNAMES = [
    '陈', '沈', '顾', '朱', '张', '王', '李', '刘', '杨', '黄',
    '吴', '徐', '孙', '胡', '姚', '陆', '金', '钱', '周', '唐',
    '夏', '严', '龚', '戴', '陶', '冯', '韩', '曹', '许', '袁',
    '倪', '汤', '苏', '叶', '程', '彭'
  ];
  const GIVEN_CHARS = [
    '芳', '明', '强', '华', '军', '平', '英', '珍', '敏', '娟',
    '杰', '涛', '峰', '斌', '燕', '霞', '玲', '刚', '勇', '辉',
    '静', '磊', '超', '伟', '丽', '雯', '浩', '宇', '婷', '怡',
    '萍', '健', '凯', '琴', '红', '梅', '兰', '松', '林', '波'
  ];

  const SEAT_IDS = [1, 2, 3];

  function pick(list, rnd) {
    return list[Math.floor(rnd() * list.length)];
  }

  // 从 constants 里的默认座位生成兜底名单（用于旧存档不带昵称的情况）
  function getDefaults() {
    return SEAT_IDS.map(i => ({
      name: C.SEATS[i].name,
      avatar: C.SEATS[i].avatar || C.SEATS[i].name.slice(-1)
    }));
  }

  // 生成一套三家昵称：名字不重复、头像字不重复，且尽量避开上一套
  function generate(avoidNames, rnd) {
    rnd = rnd || Math.random;
    const avoidKey = Array.isArray(avoidNames) && avoidNames.length ? avoidNames.join('|') : '';

    let roster;
    for (let attempt = 0; attempt < 30; attempt++) {
      roster = [];
      const usedNames = new Set();
      const usedAvatars = new Set();

      for (const seat of SEAT_IDS) {
        let entry = null;
        for (let tries = 0; tries < 80; tries++) {
          const town = pick(TOWNS, rnd);
          const surname = pick(SURNAMES, rnd);
          const given = pick(GIVEN_CHARS, rnd);
          const pattern = Math.floor(rnd() * 4);

          let nick;
          let avatar;
          if (pattern === 0) {
            nick = '老' + surname;
            avatar = surname;
          } else if (pattern === 1) {
            nick = '小' + surname;
            avatar = surname;
          } else if (pattern === 2) {
            nick = '阿' + given;
            avatar = given;
          } else {
            nick = surname + given;
            avatar = surname;
          }

          const name = town + nick;
          if (usedNames.has(name) || usedAvatars.has(avatar)) continue;
          entry = { name: name, avatar: avatar };
          break;
        }
        if (!entry) {
          // 极端情况下的兜底
          let idx = 1;
          let fallback;
          do {
            fallback = { name: C.SEATS[seat].name + idx, avatar: C.SEATS[seat].avatar || C.SEATS[seat].name.slice(-1) };
            idx++;
          } while (usedNames.has(fallback.name) || usedAvatars.has(fallback.avatar));
          entry = fallback;
        }
        usedNames.add(entry.name);
        usedAvatars.add(entry.avatar);
        roster.push(entry);
      }

      if (roster.map(r => r.name).join('|') !== avoidKey) break;
    }
    return roster;
  }

  // 归一化存档里的昵称数据；格式不合法返回 null
  function normalize(roster) {
    if (!Array.isArray(roster) || roster.length !== 3) return null;
    const out = [];
    for (let i = 0; i < 3; i++) {
      const item = roster[i];
      if (!item || typeof item.name !== 'string') return null;
      const name = item.name.trim().slice(0, 12);
      if (!name) return null;
      const avatar = typeof item.avatar === 'string' && item.avatar.trim()
        ? item.avatar.trim().slice(0, 2)
        : name.slice(-1);
      out.push({ name: name, avatar: avatar });
    }
    return out;
  }

  // 把昵称写入座位常量（全局所有提示、结算、回看都读取 C.SEATS，自动保持一致）
  function apply(roster) {
    SEAT_IDS.forEach((seat, idx) => {
      const item = roster[idx];
      if (!item) return;
      C.SEATS[seat].name = item.name;
      C.SEATS[seat].avatar = item.avatar;
    });
  }

  KS160.Players = {
    getDefaults,
    generate,
    normalize,
    apply
  };
})(window);
