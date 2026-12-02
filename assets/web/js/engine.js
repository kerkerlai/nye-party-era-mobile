/**
 * 《跨年英雄紀元 2026 ➜ 2027》核心規則與正向榮譽結算引擎 (engine.js)
 * 涵蓋：
 *   - 雙環平衡配對秘密大腿(×0.5)／二腿(×0.3)演算法
 *   - 盲榜個人原始積分與排名計算 ＋ 1/3 終局翻盤結算
 *   - 排程自動切換場景狀態機 (Auto-Scheduler)
 *   - 隱藏任務每日抽卡/重抽鎖定 ＋ 雙重認證(當事人+見證人)自動派分
 *   - Party Game 參賽(3次) vs 場邊免費應援預測(3次)獨立上限 ＋ 正向榮譽加分結算
 *   - 全自動里程碑徽章＆終局四大王冠徽章（並列同獲）
 *   - 每日 08:00 額度重置與新隱藏任務自動派發
 */

(function () {
  const CFG = window.PARTY_CONFIG;

  /**
   * 密碼學等級無偏差真隨機整數 [min, max] (Rejection Sampling)
   */
  function cryptoRandomInt(min, max) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    const range = hi - lo + 1;
    if (range <= 1) return lo;
    if (window.crypto && window.crypto.getRandomValues) {
      const maxUnbiased = Math.floor(0x100000000 / range) * range - 1;
      const buf = new Uint32Array(1);
      while (true) {
        window.crypto.getRandomValues(buf);
        if (buf[0] <= maxUnbiased) {
          return lo + (buf[0] % range);
        }
      }
    }
    return lo + Math.floor(Math.random() * range);
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = cryptoRandomInt(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const WEEK_CHARS = ["日", "一", "二", "三", "四", "五", "六"];

  /**
   * 統一以台灣時間 (UTC+8, Asia/Taipei) 解析無時區時間字串，確保全球瀏覽器／伺服器秒數 100% 一致
   */
  function parseTaipeiMs(str) {
    if (!str) return 0;
    const s = String(str).trim();
    if (/Z$|[+-]\d{2}:?\d{2}$/.test(s)) {
      return Date.parse(s) || 0;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
      return Date.parse(`${s}:00+08:00`) || 0;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) {
      return Date.parse(`${s}+08:00`) || 0;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return Date.parse(`${s}T00:00:00+08:00`) || 0;
    }
    return Date.parse(s) || 0;
  }

  function taipeiParts(ms) {
    const d = new Date(ms + 8 * 3600 * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const wk = WEEK_CHARS[d.getUTCDay()];
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mi = String(d.getUTCMinutes()).padStart(2, "0");
    const ss = String(d.getUTCSeconds()).padStart(2, "0");
    return { yyyy, mm, dd, wk, hh, mi, ss, dateKey: `${yyyy}-${mm}-${dd}`, isoLocal: `${yyyy}-${mm}-${dd}T${hh}:${mi}` };
  }

  function formatShortDateWeek(ms) {
    const p = taipeiParts(ms);
    return `${p.mm}/${p.dd} (${p.wk})`;
  }

  function formatDateTimeFriendly(ms) {
    const p = taipeiParts(ms);
    return `${p.yyyy}/${p.mm}/${p.dd} (${p.wk}) ${p.hh}:${p.mi}`;
  }

  function formatFullClock(ms) {
    const p = taipeiParts(ms);
    return `${p.yyyy}/${p.mm}/${p.dd} (${p.wk}) ${p.hh}:${p.mi}:${p.ss}`;
  }

  function getEffectiveNowMs(globalCfg, serverNowMs) {
    const offsetMin = Number(globalCfg?.timeTravelOffsetMinutes) || 0;
    return serverNowMs + offsetMin * 60000;
  }

  function getNormalizedSlots(schedule, globalCfg) {
    const schedOffsetMs = (Number(globalCfg?.scheduleOffsetMinutes) || 0) * 60000;
    const base = schedule && schedule.length ? schedule : CFG.DEFAULT_SCHEDULE;
    const mapped = base
      .map((s) => {
        // 🎆 跨年煙火午夜盛典 (nye_gift) 綁定真實午夜 00:00，絕不因正向「順延排程」而被推遲錯過跨年！
        const slotOff = s.scene === "nye_gift" && schedOffsetMs > 0 ? 0 : schedOffsetMs;
        return {
          ...s,
          startMs: parseTaipeiMs(s.start) + slotOff,
          endMs: parseTaipeiMs(s.end) + slotOff,
        };
      })
      .sort((a, b) => a.startMs - b.startMs);
    // 若正向順延導致前一段時段（如分享篇）尾巴蓋到跨年煙火起點，將前一段結束時間切齊跨年煙火起點避免搶時段！
    for (let i = 0; i < mapped.length - 1; i++) {
      if (mapped[i + 1].scene === "nye_gift" && mapped[i].endMs > mapped[i + 1].startMs) {
        mapped[i].endMs = Math.max(mapped[i].startMs, mapped[i + 1].startMs);
      }
    }
    return mapped;
  }

  function getScheduleDateRangeLabel(schedule, globalCfg) {
    const slots = getNormalizedSlots(schedule, globalCfg);
    if (!slots.length) return "派對專屬";
    const pStart = taipeiParts(slots[0].startMs);
    const pEnd = taipeiParts(slots[slots.length - 1].endMs);
    return `${pStart.yyyy}/${pStart.mm}/${pStart.dd} ～ ${pEnd.yyyy}/${pEnd.mm}/${pEnd.dd}`;
  }

  /**
   * 依據排程實際日期與台灣時間每日早上 08:00 換日線動態計算當下派對日（零 Hardcode 日期！）
   */
  function computeNaturalPartyDayKey(nowMs, schedule, globalCfg) {
    const slots = getNormalizedSlots(schedule, globalCfg);
    if (!slots.length) {
      return taipeiParts(nowMs - 8 * 3600 * 1000).dateKey;
    }
    const firstDateKey = taipeiParts(slots[0].startMs).dateKey;
    const lastDateKey = taipeiParts(slots[slots.length - 1].endMs).dateKey;
    const startDayMs = parseTaipeiMs(`${firstDateKey}T00:00`);
    const endDayMs = parseTaipeiMs(`${lastDateKey}T00:00`);

    const dayKeys = [];
    for (let ms = startDayMs; ms <= endDayMs + 1000; ms += 86400000) {
      dayKeys.push(taipeiParts(ms).dateKey);
    }
    let currentKey = dayKeys[0] || firstDateKey;
    for (let i = 1; i < dayKeys.length; i++) {
      const eightAmMs = parseTaipeiMs(`${dayKeys[i]}T08:00`);
      if (nowMs >= eightAmMs) {
        currentKey = dayKeys[i];
      }
    }
    return currentKey;
  }

  function round1(num) {
    return Math.round(num * 10) / 10;
  }

  function fmtPt(num) {
    const r = round1(num);
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }

  /**
   * 雙環平衡配對演算法：
   * 對任意 N >= 3 位玩家洗牌成單一環 P：
   *   P[i] 的大腿 = P[(i+1) % N]
   *   P[i] 的二腿 = P[(i+2) % N]
   * 保證：
   *   1. 絕不抽到自己、大腿與二腿絕不重複
   *   2. 現場每個人都「剛好是 1 個人的大腿 + 另 1 個人的二腿」！
   */
  function generateBalancedThighPairs(playerIds) {
    const ids = shuffle(playerIds.filter(Boolean));
    const n = ids.length;
    const result = {};
    if (n === 0) return result;
    if (n === 1) {
      result[ids[0]] = { thigh_id: null, second_thigh_id: null };
      return result;
    }
    if (n === 2) {
      result[ids[0]] = { thigh_id: ids[1], second_thigh_id: null };
      result[ids[1]] = { thigh_id: ids[0], second_thigh_id: null };
      return result;
    }
    for (let i = 0; i < n; i++) {
      result[ids[i]] = {
        thigh_id: ids[(i + 1) % n],
        second_thigh_id: ids[(i + 2) % n],
      };
    }
    return result;
  }

  /**
   * 遲到者單獨補抽秘密大腿／二腿（絕不更動既有玩家的配對！優先挑目前被抱最少次的 2 位不同夥伴）
   */
  function assignSingleLatecomerThighs(targetId, allPlayers, existingThighId = null) {
    const others = (allPlayers || []).filter((p) => p && p.id && p.id !== targetId);
    if (others.length === 0) return { thigh_id: null, second_thigh_id: null };

    const primaryCount = {};
    const secondaryCount = {};
    others.forEach((p) => {
      primaryCount[p.id] = 0;
      secondaryCount[p.id] = 0;
    });
    (allPlayers || []).forEach((p) => {
      if (!p || p.id === targetId) return;
      if (p.thigh_id && primaryCount[p.id === targetId ? "" : p.thigh_id] !== undefined) {
        primaryCount[p.thigh_id] += 1;
      }
      if (p.second_thigh_id && secondaryCount[p.second_thigh_id] !== undefined) {
        secondaryCount[p.second_thigh_id] += 1;
      }
    });

    const pickLeast = (pool, countMap) => {
      if (!pool.length) return null;
      let minVal = Infinity;
      pool.forEach((p) => {
        const c = countMap[p.id] || 0;
        if (c < minVal) minVal = c;
      });
      const tied = pool.filter((p) => (countMap[p.id] || 0) === minVal);
      return tied[cryptoRandomInt(0, tied.length - 1)].id;
    };

    const validExisting =
      existingThighId && others.some((p) => p.id === existingThighId) ? existingThighId : null;
    const thighId = validExisting || pickLeast(others, primaryCount);
    const secondPool = others.filter((p) => p.id !== thighId);
    const secondThighId = secondPool.length > 0 ? pickLeast(secondPool, secondaryCount) : null;
    return { thigh_id: thighId, second_thigh_id: secondThighId };
  }

  /**
   * 依據時間排程表與 GM 設定解析當前場景（統一支援模擬時間 Offset 與動態排程）
   */
  function resolveScene(globalCfg, schedule, effectiveNowMs) {
    const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
    const slots = getNormalizedSlots(schedule, g);
    const launchAtMs = slots.length ? slots[0].startMs : 0;
    const viewerSlot = slots.find((s) => s.scene === "viewer") || null;

    if (g.seasonStatus === "settled") {
      return {
        scene: "viewer",
        label: "🏆 Viewer 最終結算模式",
        shortLabel: shortSceneLabel("viewer", g),
        activeSlot: viewerSlot,
        nextSlot: null,
        launchAtMs,
        viewerSlot,
        isAuto: false,
      };
    }
    const rawOverride = g.sceneOverride === "trial" ? "auto" : g.sceneOverride;
    if (rawOverride && rawOverride !== "auto") {
      return {
        scene: rawOverride,
        label: sceneLabel(rawOverride, g),
        shortLabel: shortSceneLabel(rawOverride, g),
        activeSlot: null,
        nextSlot: slots.find((s) => s.startMs > effectiveNowMs) || null,
        launchAtMs,
        viewerSlot,
        isAuto: false,
      };
    }

    // 在第一段排程開始時間之前，自動處於「活動暖身與行前準備階段」（開放暖身練習大廳供體驗）
    if (slots.length > 0 && effectiveNowMs < slots[0].startMs) {
      return {
        scene: "pre_event",
        label: sceneLabel("pre_event", g),
        shortLabel: shortSceneLabel("pre_event", g),
        activeSlot: null,
        nextSlot: slots[0],
        launchAtMs,
        viewerSlot,
        isAuto: true,
      };
    }

    const active = slots.find((s) => effectiveNowMs >= s.startMs && effectiveNowMs < s.endMs) || null;
    const next = slots.find((s) => s.startMs > effectiveNowMs) || null;

    if (active) {
      return {
        scene: active.scene,
        label: sceneLabel(active.scene, g),
        shortLabel: shortSceneLabel(active.scene, g),
        activeSlot: active,
        nextSlot: next,
        launchAtMs,
        viewerSlot,
        isAuto: true,
      };
    }
    if (slots.length > 0 && effectiveNowMs >= slots[slots.length - 1].endMs) {
      const lastScene = slots[slots.length - 1].scene || "party";
      return {
        scene: lastScene,
        label: sceneLabel(lastScene, g),
        shortLabel: shortSceneLabel(lastScene, g),
        activeSlot: null,
        nextSlot: null,
        launchAtMs,
        viewerSlot,
        isAuto: true,
      };
    }
    // 活動期間內之時段空檔，預設開放自由 Party Game
    return {
      scene: "party",
      label: sceneLabel("party", g),
      shortLabel: shortSceneLabel("party", g),
      activeSlot: null,
      nextSlot: next,
      launchAtMs,
      viewerSlot,
      isAuto: true,
    };
  }

  function sceneLabel(scene, globalCfg) {
    const hhPct = Math.round(
      (Number(globalCfg?.happyHourBonusRate ?? CFG.DEFAULTS.happyHourBonusRate) || 0.5) * 100
    );
    switch (scene) {
      case "pre_event":
      case "pre_checkin":
        return "⏳ 行前報到倒數";
      case "dining":
        return "☕ Rest 休息時段";
      case "party":
        return "🎲 Party Game 自由賽桌";
      case "happy_hour":
        return `🔥 限時加成 Party Game (+${hhPct}%)`;
      case "theme":
        return "🎪 主題遊戲全員集合";
      case "nye_gift":
        return "🎆 跨年煙火 ＆ 新年簽到禮";
      case "viewer":
        return "🏆 Viewer 終局結算模式";
      default:
        return scene;
    }
  }

  function shortSceneLabel(scene, globalCfg) {
    const hhPct = Math.round(
      (Number(globalCfg?.happyHourBonusRate ?? CFG.DEFAULTS.happyHourBonusRate) || 0.5) * 100
    );
    switch (scene) {
      case "pre_event":
      case "pre_checkin":
        return "⏳ 行前倒數";
      case "dining":
        return "☕ Rest 休息";
      case "party":
        return "🎲 自由賽桌";
      case "happy_hour":
        return `🔥 +${hhPct}%加成`;
      case "theme":
        return "🎪 主題遊戲";
      case "nye_gift":
        return "🎆 跨年倒數";
      case "viewer":
        return "🏆 頒獎典禮";
      default:
        return sceneLabel(scene, globalCfg);
    }
  }

  /**
   * 計算每位玩家的：
   *  - baseScore (原始積分)
   *  - rawRank (原始積分私密排名)
   *  - interactionSet (互動過的不同朋友集合)
   *  - finalScore & finalRank (加計大腿×0.5 + 二腿×0.3 後之總決賽分數與排名)
   */
  function computeScoreboard(players, ledger, tables, claims, claimApprovals) {
    const scoreMap = {};
    const playerMap = {};
    const interactions = {};

    (players || []).forEach((p) => {
      playerMap[p.id] = p;
      scoreMap[p.id] = 0;
      interactions[p.id] = new Set();
    });

    (ledger || []).forEach((entry) => {
      if (scoreMap[entry.player_id] !== undefined) {
        scoreMap[entry.player_id] += Number(entry.delta) || 0;
      }
    });

    // 統計同桌互動過的不同朋友（排除純新手測試局 is_test_run、中途棄權者與 AI 陪練員）
    (tables || []).forEach((t) => {
      if (t.status !== "finished" || t.is_test_run) return;
      const pids = (t.participants || [])
        .filter((x) => !x.forfeited)
        .map((x) => x.id)
        .filter((id) => interactions[id]);
      for (let i = 0; i < pids.length; i++) {
        for (let j = i + 1; j < pids.length; j++) {
          interactions[pids[i]].add(pids[j]);
          interactions[pids[j]].add(pids[i]);
        }
      }
    });

    // 統計透過隱藏任務／互助卡認證互動過的不同朋友（含 approvals_snapshot 快照回退）
    const approvalsByClaim = {};
    (claimApprovals || []).forEach((ca) => {
      (approvalsByClaim[ca.claim_id] = approvalsByClaim[ca.claim_id] || []).push(ca.approver_id);
    });
    (claims || []).forEach((c) => {
      if (c.status !== "approved") return;
      const a = c.applicant_id;
      if (!interactions[a]) return;
      if (c.target_id && interactions[c.target_id] && c.target_id !== a) {
        interactions[a].add(c.target_id);
        interactions[c.target_id].add(a);
      }
      const witnessList =
        approvalsByClaim[c.id] && approvalsByClaim[c.id].length > 0
          ? approvalsByClaim[c.id]
          : (c.approvals_snapshot || []).map((s) => s.approver_id);
      witnessList.forEach((w) => {
        if (interactions[w] && w !== a) {
          interactions[a].add(w);
          interactions[w].add(a);
        }
      });
    });

    // 計算原始排名 (Competition ranking: 1, 2, 2, 4)
    const sortedRaw = [...(players || [])].sort(
      (a, b) => (scoreMap[b.id] || 0) - (scoreMap[a.id] || 0)
    );
    const rawRankMap = {};
    sortedRaw.forEach((p, idx) => {
      if (idx > 0 && scoreMap[p.id] === scoreMap[sortedRaw[idx - 1].id]) {
        rawRankMap[p.id] = rawRankMap[sortedRaw[idx - 1].id];
      } else {
        rawRankMap[p.id] = idx + 1;
      }
    });

    // 計算終局大腿／二腿加總分數（防迴圈：嚴格只乘對方的原始積分 baseScore！）
    const finalStats = (players || []).map((p) => {
      const own = scoreMap[p.id] || 0;
      const t1 = p.thigh_id && scoreMap[p.thigh_id] !== undefined ? scoreMap[p.thigh_id] : 0;
      const t2 =
        p.second_thigh_id && scoreMap[p.second_thigh_id] !== undefined
          ? scoreMap[p.second_thigh_id]
          : 0;
      const thighBonus = round1(t1 * 0.5);
      const secondBonus = round1(t2 * 0.3);
      const finalScore = round1(own + thighBonus + secondBonus);
      return {
        player: p,
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        room: p.room,
        baseScore: own,
        rawRank: rawRankMap[p.id] || 1,
        thighId: p.thigh_id,
        thighName: p.thigh_id && playerMap[p.thigh_id] ? playerMap[p.thigh_id].name : "未抽取",
        thighBase: t1,
        thighBonus,
        secondThighId: p.second_thigh_id,
        secondThighName:
          p.second_thigh_id && playerMap[p.second_thigh_id]
            ? playerMap[p.second_thigh_id].name
            : "未抽取",
        secondThighBase: t2,
        secondBonus,
        finalScore,
        interactionCount: interactions[p.id] ? interactions[p.id].size : 0,
      };
    });

    finalStats.sort(
      (a, b) =>
        b.finalScore - a.finalScore ||
        b.interactionCount - a.interactionCount ||
        b.baseScore - a.baseScore
    );
    finalStats.forEach((item, idx) => {
      if (idx > 0 && item.finalScore === finalStats[idx - 1].finalScore) {
        item.finalRank = finalStats[idx - 1].finalRank;
      } else {
        item.finalRank = idx + 1;
      }
    });

    const byId = {};
    finalStats.forEach((s) => {
      byId[s.id] = s;
    });

    return {
      totalPlayers: (players || []).length,
      byId,
      sortedFinal: finalStats,
      sortedRaw: sortedRaw.map((p) => byId[p.id]),
    };
  }

  /**
   * 統計某玩家今日在指定 Party Game 的「計分參賽次數」與「場邊應援預測次數」（排除新手測試局 is_test_run）
   */
  function getDailyGameUsage(playerId, gameType, dayKey, tables, cheers) {
    let playCount = 0;
    (tables || []).forEach((t) => {
      if (t.is_test_run) return;
      if (t.day_key !== dayKey || t.game_type !== gameType) return;
      if (t.status === "cancelled") return;
      const me = (t.participants || []).find((p) => p.id === playerId);
      if (me && me.isScoring) playCount += 1;
    });

    const cancelledTableIds = new Set(
      (tables || []).filter((t) => t.status === "cancelled").map((t) => t.id)
    );
    let cheerCount = 0;
    (cheers || []).forEach((c) => {
      if (c.day_key !== dayKey || c.game_type !== gameType) return;
      if (c.status === "refunded" || c.status === "cancelled") return;
      if (cancelledTableIds.has(c.table_id)) return;
      if (c.supporter_id === playerId) cheerCount += 1;
    });

    return { playCount, cheerCount };
  }

  /**
   * 統計某玩家是否已使用過該款遊戲的「1 次新手免費測試機會」（包含自己開房或加入別人的測試房；取消的賽桌不計入，跨日永不重置）
   */
  function getTestHostUsage(playerId, gameType, tables, playerObj = null) {
    if (!playerId || !gameType) return 0;
    if (playerObj && Array.isArray(playerObj.tested_games) && playerObj.tested_games.includes(gameType)) {
      return 1;
    }
    let used = 0;
    (tables || []).forEach((t) => {
      if (!t.is_test_run || t.is_warmup || t.status === "cancelled" || t.game_type !== gameType) return;
      const inRoom =
        t.host_id === playerId ||
        (t.participants || []).some((p) => p.id === playerId && !p.forfeited);
      if (inRoom) used += 1;
    });
    return used;
  }

  /**
   * 抽 3 張個人隱藏任務卡（排除該玩家已達成過的任務）
   */
  function drawMissionCards(banks, completedCardIds = [], count = 3) {
    const pool = (banks && banks.chillMissions) || window.DEFAULT_QUESTION_BANKS.chillMissions;
    const doneSet = new Set(completedCardIds);
    const available = pool.filter((m) => !doneSet.has(m.id));
    const source = available.length >= count ? available : pool;
    return shuffle(source)
      .slice(0, count)
      .map((c) => ({ ...c, claimed: false }));
  }

  /**
   *  awarding idempotent ledger + badge helper
   */
  async function awardBadgeOnce(badgeId, badgeCode, playerId, points, title, detail, dayKey, extraMeta = null) {
    const inserted = await window.PartyDB.upsert(
      "badges_awarded",
      [
        {
          id: badgeId,
          badge_code: badgeCode,
          player_id: playerId,
          points,
          title,
          detail,
          day_key: dayKey || "2026-12-31",
        },
      ],
      { ignoreDuplicates: true }
    );
    let badgeOwnerMatches = Boolean(inserted && inserted.length > 0);
    if (!badgeOwnerMatches) {
      // 若另一台手機先搶到同一把唯一徽章鍵（如破冰先鋒），務必先確認既有得主就是本人，絕不可把帳本分數發給落敗者！
      try {
        const existing = await window.PartyDB.select(
          "badges_awarded",
          `id=eq.${encodeURIComponent(badgeId)}`,
          { forceNetwork: true }
        );
        badgeOwnerMatches = Boolean(
          existing && existing[0] && existing[0].player_id === playerId
        );
      } catch (_) {
        badgeOwnerMatches = false;
      }
    }
    if (!badgeOwnerMatches) {
      return false;
    }
    const meta = extraMeta && typeof extraMeta === "object"
      ? { badgeCode, detail, ...extraMeta }
      : { badgeCode, detail };
    const ledgerIns = await window.PartyDB.upsert(
      "ledger",
      [
        {
          id: `badge_${badgeId}`,
          player_id: playerId,
          delta: points,
          category: "badge",
          reason: `🎖️ 解鎖徽章【${title}】`,
          day_key: dayKey || "2026-12-31",
          meta,
        },
      ],
      { ignoreDuplicates: true }
    );
    return Boolean((inserted && inserted.length > 0) || (ledgerIns && ledgerIns.length > 0));
  }

  /**
   * 即時檢查並自動頒發「遊戲里程碑 / 歡樂互助章」(100% 自動、免投票)
   */
  async function evaluateRealtimeAutoBadges(snapshot, effectiveDayKey = "") {
    const { players, tables, cheers, claims, claimApprovals, badgesAwarded, globalCfg, schedule } = snapshot;
    const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
    const dayKey =
      effectiveDayKey ||
      (g.manualDayOverride && g.activeDayKey
        ? g.activeDayKey
        : computeNaturalPartyDayKey(
            getEffectiveNowMs(g, window.PartyDB?.serverNowMs || Date.now()),
            schedule,
            g
          )) ||
      g.activeDayKey ||
      "2026-12-31";
    const existingIds = new Set((badgesAwarded || []).map((b) => b.id));
    const activePlayerIds = new Set((players || []).map((p) => p.id));
    const totalPlayers = (players || []).length;
    let awardedAny = false;

    // 1. 🚀 破冰先鋒：當日第一個完賽正式賽桌的桌長 (+25 PT，排除測試局、桌長棄權局與已刪帳幽靈帳號，依實際完賽時間 finished_at 唯一判定)
    const pioneerAlreadyToday = (badgesAwarded || []).some(
      (b) => b.badge_code === "fun_pioneer" && (b.day_key === dayKey || String(b.id).startsWith(`fun_pioneer_${dayKey}`))
    );
    const finishedToday = (tables || [])
      .filter((t) => {
        if (t.status !== "finished" || t.is_test_run || t.day_key !== dayKey || !t.host_id) return false;
        if (t.host_forfeited) return false;
        if (!activePlayerIds.has(t.host_id)) return false;
        const hostEntry = (t.participants || []).find((p) => p.id === t.host_id);
        return !(hostEntry && hostEntry.forfeited);
      })
      .sort((a, b) =>
        String(a.finished_at || a.updated_at || a.created_at).localeCompare(
          String(b.finished_at || b.updated_at || b.created_at)
        )
      );
    if (!pioneerAlreadyToday && finishedToday.length > 0) {
      const firstHost = finishedToday[0].host_id;
      const bid = `fun_pioneer_${dayKey}`;
      if (!existingIds.has(bid)) {
        if (await awardBadgeOnce(
          bid,
          "fun_pioneer",
          firstHost,
          25,
          "破冰先鋒",
          `${dayKey} 第一桌完賽桌長`,
          dayKey
        )) awardedAny = true;
      }
    }

    // 2. 🥂 雨露均霑：與 >=8 位不同朋友同桌玩過 Party Game (彩排 <=6 人時自動調整門檻為 N-1)
    const mingleThreshold =
      totalPlayers >= 9 ? 8 : Math.max(2, totalPlayers - 1);
    const coPlayMap = {};
    (players || []).forEach((p) => (coPlayMap[p.id] = new Set()));
    (tables || []).forEach((t) => {
      if (t.status !== "finished" || t.is_test_run) return;
      const pids = (t.participants || []).filter((x) => !x.forfeited).map((x) => x.id);
      pids.forEach((a) => {
        pids.forEach((b) => {
          if (a !== b && coPlayMap[a] && coPlayMap[b]) coPlayMap[a].add(b);
        });
      });
    });
    for (const p of players || []) {
      if (totalPlayers >= 3 && coPlayMap[p.id].size >= mingleThreshold) {
        const bid = `mile_mingle_${p.id}`;
        if (!existingIds.has(bid)) {
          if (await awardBadgeOnce(
            bid,
            "mile_mingle",
            p.id,
            40,
            "雨露均霑",
            `已與 ${coPlayMap[p.id].size} 位不同朋友同桌對戰`,
            dayKey
          )) awardedAny = true;
        }
      }
    }

    // 3. 🕯️ 反指標冥燈：場邊應援預測連續未中 5 次 (+25 PT)
    const cheersByPlayer = {};
    (cheers || [])
      .filter((c) => c.status === "won" || c.status === "lost")
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .forEach((c) => {
        (cheersByPlayer[c.supporter_id] = cheersByPlayer[c.supporter_id] || []).push(c);
      });
    for (const [pid, list] of Object.entries(cheersByPlayer)) {
      if (!activePlayerIds.has(pid)) continue;
      let streak = 0;
      let hit5 = false;
      for (const c of list) {
        if (c.status === "lost") {
          streak += 1;
          if (streak >= 5) hit5 = true;
        } else {
          streak = 0;
        }
      }
      if (hit5) {
        const bid = `fun_jinx_${pid}`;
        if (!existingIds.has(bid)) {
          if (await awardBadgeOnce(
            bid,
            "fun_jinx",
            pid,
            25,
            "反指標冥燈",
            "場邊應援預測連續未中 5 次鼓勵補貼",
            dayKey
          )) awardedAny = true;
        }
      }
    }

    // 4. ⚖️ 最佳公證人：擔任見證人累計滿 5 次 (+25 PT，含 approvals_snapshot 快照回退防漏計)
    const approvedClaims = (claims || []).filter((c) => c.status === "approved");
    const approvedClaimMap = {};
    approvedClaims.forEach((c) => {
      approvedClaimMap[c.id] = c;
    });
    const seenApprovalPair = new Set();
    const witnessCount = {};
    (claimApprovals || []).forEach((ca) => {
      const clm = approvedClaimMap[ca.claim_id];
      if (clm && ca.role !== "target" && ca.approver_id !== clm.target_id && ca.approver_id !== clm.applicant_id) {
        const pairKey = `${ca.claim_id}::${ca.approver_id}`;
        if (!seenApprovalPair.has(pairKey)) {
          seenApprovalPair.add(pairKey);
          witnessCount[ca.approver_id] = (witnessCount[ca.approver_id] || 0) + 1;
        }
      }
    });
    approvedClaims.forEach((c) => {
      (c.approvals_snapshot || []).forEach((s) => {
        if (s.role !== "target" && s.approver_id !== c.target_id && s.approver_id !== c.applicant_id) {
          const pairKey = `${c.id}::${s.approver_id}`;
          if (!seenApprovalPair.has(pairKey)) {
            seenApprovalPair.add(pairKey);
            witnessCount[s.approver_id] = (witnessCount[s.approver_id] || 0) + 1;
          }
        }
      });
    });
    for (const [pid, cnt] of Object.entries(witnessCount)) {
      if (!activePlayerIds.has(pid)) continue;
      if (cnt >= 5) {
        const bid = `fun_notary_${pid}`;
        if (!existingIds.has(bid)) {
          if (await awardBadgeOnce(
            bid,
            "fun_notary",
            pid,
            25,
            "最佳公證人",
            `熱心見證滿 ${cnt} 次`,
            dayKey
          )) awardedAny = true;
        }
      }
    }
    return awardedAny;
  }

  /**
   * 計算數字順風耳 3～8 人階梯基礎獎勵：3人+20, 4人+30, 5人+45, 6人+60, 7人+80, 8人+100 PT
   */
  function getItoBaseNetProfit(playerCount) {
    if (playerCount >= 8) return 100;
    if (playerCount === 7) return 80;
    if (playerCount === 6) return 60;
    if (playerCount === 5) return 45;
    if (playerCount === 4) return 30;
    return 20;
  }

  /**
   * Party Game 賽桌結算（100% 純正向團康榮譽加分制 — 免門票、零倒扣、純榮譽累加！）：
   *  1. 滿 3 次之陪玩選手 (isScoring === false)：全程 0 分（純陪玩同樂）！
   *  2. 未滿 3 次之計分選手 (isScoring === true)：
   *     - 免費參賽不預扣任何積分
   *     - 獲勝選手依本桌參賽規模領取正向勝利榮譽積分（Happy Hour 額外 ×1.5）
   *     - 完賽未獲勝（且未棄權）之選手領取 +5 PT 完賽參與鼓勵分；平手和局每人領 +10 PT
   *  3. 場邊免費應援預測：完全免費不扣分、不綁反方對家！預測命中本局贏家直接獲 +10 PT，未命中 0 PT（全員並列無勝負則標記 tie 不計勝負）！
   */
  async function settlePartyTable(table, winnerIds, allCheers, globalCfg, opts = null) {
    if (globalCfg?.seasonStatus === "settled" || globalCfg?.seasonStatus === "settling") {
      return { skipped: true, reason: "season_settled" };
    }
    // 單鍵輕量複查雲端即時 seasonStatus (~400B)，防止終局結算已啟動瞬間由 SSE 延遲手機寫入總榜造成皇冠與總分不一致！
    const liveCfgRows = await window.PartyDB.select("config", "key=eq.global", {
      forceNetwork: true,
    }).catch(() => null);
    const liveCfg = liveCfgRows && liveCfgRows[0] && liveCfgRows[0].value ? liveCfgRows[0].value : null;
    if (liveCfg && (liveCfg.seasonStatus === "settled" || liveCfg.seasonStatus === "settling")) {
      return { skipped: true, reason: "season_settled" };
    }
    const incomingWinList = Array.isArray(winnerIds) ? [...winnerIds] : [];
    const expectedProposed =
      opts && Array.isArray(opts.expectedProposedWinners) && opts.expectedProposedWinners.length > 0
        ? [...opts.expectedProposedWinners].sort().join(",")
        : "";
    const srvNow = window.PartyDB.serverNowMs;

    // 🔒 第一階段：用雲端 CAS 鎖原子搶下結算權 (reward_locked + settling_at 20秒逾時自癒)，先維持 settling 狀態，等帳本與應援寫完後最後一刻才翻轉為 finished！
    const tx = await window.PartyDB.transactRow("tables", table.id, (cur) => {
      if (!cur || cur.status === "finished" || cur.status === "cancelled") {
        return undefined;
      }
      if (cur.reward_locked) {
        const lockAge =
          srvNow -
          (Number(cur.settling_at) ||
            Date.parse(cur.finished_at || cur.updated_at || "") ||
            0);
        if (cur.status !== "settling" || lockAge < 20000) {
          return undefined;
        }
      }
      const hasCommittedWinners = Array.isArray(cur.winner_ids) && cur.winner_ids.length > 0;
      // 若為 GM 強制補算未確認提報，必須驗證場上仍停在 settling 且提報贏家未遭玩家重選或改動
      if (expectedProposed && !hasCommittedWinners) {
        const curProp = Array.isArray(cur.proposed_winners)
          ? [...cur.proposed_winners].sort().join(",")
          : "";
        if (cur.status !== "settling" || curProp !== expectedProposed) {
          return undefined;
        }
      }
      const mergedGs = { ...(table.game_state || {}), ...(cur.game_state || {}) };
      const curParts = cur.participants || table.participants || [];
      const activeParts = curParts.filter((p) => !p.forfeited);
      const forfeitedIds = new Set(curParts.filter((p) => p.forfeited).map((p) => p.id));
      // 優先採用伺服器已原子鎖定的 cur.winner_ids（防 GM 補算或過期呼叫覆寫剛棄權／剛改提報的新勝負）
      const rawWins =
        Array.isArray(cur.winner_ids) && cur.winner_ids.length > 0
          ? cur.winner_ids
          : incomingWinList;
      let normalizedWinners = [...new Set(rawWins)].filter((id) => !forfeitedIds.has(id));
      if (normalizedWinners.length === 0) {
        normalizedWinners = ["__pvp_tie__"];
      }
      // 防刷分保護：電玩派對擂台若把「場上全部在場選手」都勾為贏家，視同全員平手和局
      if (
        cur.game_type === "switch_free" &&
        activeParts.length >= 2 &&
        activeParts.every((p) => normalizedWinners.includes(p.id))
      ) {
        normalizedWinners = ["__pvp_tie__"];
      }
      cur.game_state = mergedGs;
      cur.reward_locked = true;
      cur.settling_at = srvNow;
      cur.status = cur.is_test_run ? "finished" : "settling";
      cur.winner_ids = normalizedWinners;
      cur.proposed_winners = null;
      cur.finished_at = cur.finished_at || new Date(srvNow).toISOString();
      return cur;
    });

    const finalTable = tx.snapshot || table;
    if (!tx.committed || !finalTable) {
      return;
    }

    // 🧪 若為新手免費練習局 (is_test_run)，0 分直接完賽，同時清掉暫存作答不留垃圾！
    if (finalTable.is_test_run) {
      window.PartyDB.remove(
        "theme_responses",
        `session_id=eq.${encodeURIComponent(finalTable.id)}`
      ).catch(() => {});
      return;
    }

    try {
      // 強制從雲端重抓最新該桌應援預測，確保開賽前最後 0.5 秒的預測 100% 計入！
      let freshCheers = allCheers || [];
      try {
        const netCheers = await window.PartyDB.select(
          "cheers",
          `table_id=eq.${encodeURIComponent(finalTable.id)}`,
          { forceNetwork: true }
        );
        if (Array.isArray(netCheers)) freshCheers = netCheers;
      } catch (_) {}

      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const dayKey = finalTable.day_key || g.activeDayKey;
      const winSet = new Set(finalTable.winner_ids || incomingWinList || []);
      const participants = finalTable.participants || [];
      const scoringPlayers = participants.filter((p) => p.isScoring);
      const actualWinners = participants.filter((p) => !p.forfeited && winSet.has(p.id));
      const scoringWinners = actualWinners.filter((p) => p.isScoring);

      const unitPts = Number(finalTable.entry_pts) || Number(g.partyEntryPts) || 15;
      const partPts = Number(g.partyPartPts ?? 5);
      const tiePts = Number(g.partyTiePts ?? 10);
      const cheerBonus = Number(finalTable.cheer_pts) || Number(g.partyCheerPts ?? 10);
      const hhRate = finalTable.is_happy_hour ? Number(g.happyHourBonusRate ?? 0.5) : 0;
      const hhMult = 1 + hhRate;
      const ledgerBatch = [];

      // 選手正向榮譽積分發放（僅對 isScoring 選手發放；陪玩選手輸贏皆 0 分；全程無任何負分扣款！）
      if (scoringPlayers.length > 0) {
        if (winSet.has("__pvp_tie__")) {
          for (const sp of scoringPlayers.filter((p) => !p.forfeited)) {
            if (tiePts > 0) {
              ledgerBatch.push({
                id: `table_tie_${finalTable.id}_${sp.id}`,
                player_id: sp.id,
                delta: tiePts,
                category: "party_win",
                reason: `⚖️ 賽桌平手完賽獎勵【${finalTable.title}】`,
                day_key: dayKey,
                meta: { tableId: finalTable.id, gameType: finalTable.game_type },
              });
            }
          }
        } else {
          const isItoCoop = finalTable.game_type === "ito_numbers";
          const isSoulCoop2 = finalTable.game_type === "soul_sync_2v2" && participants.length === 2;
          const winnerIdSet = new Set(
            !winSet.has("__coop_fail__") ? scoringWinners.map((w) => w.id) : []
          );

          if (!winSet.has("__coop_fail__") && scoringWinners.length > 0) {
            if (isItoCoop) {
              const pCnt = participants.length;
              const baseNet = getItoBaseNetProfit(pCnt);
              const reward = Math.round(baseNet * hhMult);
              for (const w of scoringWinners) {
                ledgerBatch.push({
                  id: `table_win_${finalTable.id}_${w.id}`,
                  player_id: w.id,
                  delta: reward,
                  category: "party_win",
                  reason: `🏆 數字順風耳 ${pCnt}人合作過關獎勵【+${reward} PT】`,
                  day_key: dayKey,
                  meta: { tableId: finalTable.id, gameType: finalTable.game_type },
                });
              }
            } else if (isSoulCoop2) {
              const hits = Number(finalTable.game_state?.scores?.team_A) || 5;
              const baseReward = hits >= 7 ? 40 : 25;
              const reward = Math.round(baseReward * hhMult);
              for (const w of scoringWinners) {
                ledgerBatch.push({
                  id: `table_win_${finalTable.id}_${w.id}`,
                  player_id: w.id,
                  delta: reward,
                  category: "party_win",
                  reason: `💞 靈魂默契(${hits}/8題)${hits >= 7 ? "大滿貫" : "過關"}獎勵【+${reward} PT】`,
                  day_key: dayKey,
                  meta: { tableId: finalTable.id, gameType: finalTable.game_type },
                });
              }
            } else {
              const cappedCount = Math.min(8, Math.max(2, participants.length));
              const baseHonorPool = Math.max(30, cappedCount * unitPts);
              const totalHonorPool = Math.round(baseHonorPool * hhMult);
              const winnerCount = Math.max(1, actualWinners.length);
              const minPerWinner =
                finalTable.game_type === "number_bomb" && participants.length === 3
                  ? Math.round(25 * hhMult)
                  : Math.round(20 * hhMult);
              const perWinnerReward = Math.max(
                minPerWinner,
                Math.floor(totalHonorPool / winnerCount)
              );
              const shareNote = winnerCount > 1 ? `（${winnerCount}人並列獲勝）` : "";
              for (const w of scoringWinners) {
                ledgerBatch.push({
                  id: `table_win_${finalTable.id}_${w.id}`,
                  player_id: w.id,
                  delta: perWinnerReward,
                  category: "party_win",
                  reason: `🏆 賽桌奪冠獎勵【${finalTable.title}】${shareNote}${hhRate > 0 ? " (含限時加成!)" : ""}`,
                  day_key: dayKey,
                  meta: { tableId: finalTable.id, gameType: finalTable.game_type },
                });
              }
            }
          }

          // 完賽未獲勝（且未中途棄權）之計分選手發放完賽參與鼓勵分 (+5 PT)
          if (partPts > 0) {
            for (const sp of scoringPlayers) {
              if (!sp.forfeited && !winnerIdSet.has(sp.id)) {
                ledgerBatch.push({
                  id: `table_part_${finalTable.id}_${sp.id}`,
                  player_id: sp.id,
                  delta: partPts,
                  category: "party_play",
                  reason: `👏 賽桌完賽參與鼓勵【${finalTable.title}】`,
                  day_key: dayKey,
                  meta: { tableId: finalTable.id, gameType: finalTable.game_type },
                });
              }
            }
          }
        }
      }

      // 場邊免費應援預測結算（0 扣分、過濾對象退桌或 2p↔4p 模式變動之失效預測退還不計額度；先寫帳本再翻狀態，且重試補算亦涵蓋已標記 won 卻漏寫帳本的紀錄！）
      const cheerStatusUpdates = [];
      const partIdSet = new Set(participants.map((p) => p.id));
      const alreadyWonCheers = (freshCheers || []).filter(
        (c) => c.table_id === finalTable.id && c.status === "won" && !partIdSet.has(c.supporter_id)
      );
      for (const wc of alreadyWonCheers) {
        ledgerBatch.push({
          id: `chr_win_${wc.id}`,
          player_id: wc.supporter_id,
          delta: Number(wc.reward_pts) || cheerBonus,
          category: "cheer_win",
          reason: `📣 場邊應援預測命中獎勵【${finalTable.title}】`,
          day_key: dayKey,
          meta: { tableId: finalTable.id, cheerId: wc.id },
        });
      }

      const tableCheers = (freshCheers || []).filter(
        (c) => c.table_id === finalTable.id && c.status === "locked"
      );
      if (tableCheers.length > 0) {
        const validCheers = [];
        const invalidCheers = [];
        tableCheers.forEach((c) => {
          // 嚴格禁止本桌參賽選手同時領取自己的應援預測（封死雙重套利／打假球漏洞）
          if (!partIdSet.has(c.supporter_id) && isValidCheerPickForTable(c.pick_key, finalTable)) {
            validCheers.push(c);
          } else {
            invalidCheers.push(c);
          }
        });
        invalidCheers.forEach((c) => {
          cheerStatusUpdates.push({ id: c.id, status: "refunded", reward_pts: 0 });
        });
        if (validCheers.length > 0) {
          const isTieMatch = winSet.has("__pvp_tie__");
          const activeNonForfeit = participants.filter((p) => !p.forfeited);
          const allActiveWon =
            finalTable.game_type !== "ito_numbers" &&
            !(finalTable.game_type === "soul_sync_2v2" && participants.length <= 2) &&
            activeNonForfeit.length >= 2 &&
            actualWinners.length >= activeNonForfeit.length;
          const winningCheers =
            isTieMatch || allActiveWon
              ? []
              : validCheers.filter((c) => isWinningCheerPick(c.pick_key, winSet, finalTable));

          if (isTieMatch || allActiveWon) {
            validCheers.forEach((c) => {
              cheerStatusUpdates.push({ id: c.id, status: "refunded", reward_pts: 0 });
            });
          } else {
            validCheers.forEach((c) => {
              const won = winningCheers.some((wc) => wc.id === c.id);
              cheerStatusUpdates.push({
                id: c.id,
                status: won ? "won" : "lost",
                reward_pts: won ? cheerBonus : 0,
              });
            });
            for (const wc of winningCheers) {
              ledgerBatch.push({
                id: `chr_win_${wc.id}`,
                player_id: wc.supporter_id,
                delta: cheerBonus,
                category: "cheer_win",
                reason: `📣 場邊應援預測命中獎勵【${finalTable.title}】`,
                day_key: dayKey,
                meta: { tableId: finalTable.id, cheerId: wc.id },
              });
            }
          }
        }
      }

      if (ledgerBatch.length > 0) {
        await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
      }
      if (cheerStatusUpdates.length > 0) {
        await Promise.all(
          cheerStatusUpdates.map((u) =>
            window.PartyDB.update("cheers", `id=eq.${encodeURIComponent(u.id)}`, {
              status: u.status,
              reward_pts: u.reward_pts,
            })
          )
        );
      }

      // 💞 補漏保護：靈魂默契 8 題達 6 題以上於結算階段一併冪等頒發【靈魂雙胞胎 +40 PT】，避免最後提交者斷網補算時漏發（排除棄權隊伍／選手）！
      if (finalTable.game_type === "soul_sync_2v2" && !finalTable.is_test_run) {
        const sc = finalTable.game_state?.scores || {};
        const teamA = participants.filter((p) => (p.team || "team_A") === "team_A");
        const teamB = participants.filter((p) => p.team === "team_B");
        if (teamA.length === 2 && teamA.every((p) => !p.forfeited) && Number(sc.team_A) >= 6) {
          for (const m of teamA) {
            if (m.isScoring && !m.forfeited && !String(m.id).startsWith("bot_")) {
              await awardBadgeOnce(
                `mile_twins_${m.id}`,
                "mile_twins",
                m.id,
                40,
                "靈魂雙胞胎",
                `2v2 靈魂默契 8 題命中 ${sc.team_A} 題`,
                dayKey
              );
            }
          }
        }
        if (teamB.length === 2 && teamB.every((p) => !p.forfeited) && Number(sc.team_B) >= 6) {
          for (const m of teamB) {
            if (m.isScoring && !m.forfeited && !String(m.id).startsWith("bot_")) {
              await awardBadgeOnce(
                `mile_twins_${m.id}`,
                "mile_twins",
                m.id,
                40,
                "靈魂雙胞胎",
                `2v2 靈魂默契 8 題命中 ${sc.team_B} 題`,
                dayKey
              );
            }
          }
        }
      }

      // 🧹 賽桌結算完畢後清理該桌所有暫存作答／觀戰紀錄（戰果均已保存於 tables.game_state，徹底防止 theme_responses 無限膨脹耗流量！）
      window.PartyDB.remove(
        "theme_responses",
        `session_id=eq.${encodeURIComponent(finalTable.id)}`
      ).catch(() => {});

      // 🔒 第二階段：帳本與應援全數落盤後，再翻轉為 finished，確保所有連線手機收到完賽彈窗瞬間已有完整分數！
      await window.PartyDB.transactRow("tables", finalTable.id, (cur) => {
        if (!cur || cur.status === "cancelled") return undefined;
        cur.status = "finished";
        cur.reward_locked = true;
        cur.settling_at = 0;
        return cur;
      });
    } catch (err) {
      // 若寫入中途異常，僅在仍持有同一 settling_at 鎖時才釋放 reward_locked，避免誤解接管者的結算鎖
      await window.PartyDB.transactRow("tables", finalTable.id, (cur) => {
        if (!cur || cur.status === "finished" || cur.status === "cancelled") return undefined;
        if (Number(cur.settling_at) !== srvNow) return undefined;
        cur.reward_locked = false;
        cur.settling_at = 0;
        return cur;
      }).catch(() => {});
      throw err;
    }
  }

  function isValidCheerPickForTable(pickKey, table) {
    const parts = table.participants || [];
    const isCoopTable =
      table.game_type === "ito_numbers" ||
      (table.game_type === "soul_sync_2v2" && parts.length <= 2);
    if (isCoopTable) {
      return pickKey === "coop_pass" || pickKey === "coop_fail";
    }
    if (table.game_type === "soul_sync_2v2") {
      return pickKey === "team_A" || pickKey === "team_B";
    }
    return parts.some((p) => p.id === pickKey);
  }

  function isWinningCheerPick(pickKey, winSet, table) {
    if (winSet.has("__pvp_tie__")) return false;
    if (!isValidCheerPickForTable(pickKey, table)) return false;
    const parts = table.participants || [];
    const isCoopTable =
      table.game_type === "ito_numbers" ||
      (table.game_type === "soul_sync_2v2" && parts.length <= 2);
    if (isCoopTable) {
      if (pickKey === "coop_pass") return !winSet.has("__coop_fail__") && winSet.size > 0;
      if (pickKey === "coop_fail") return winSet.has("__coop_fail__");
      return false;
    }
    if (table.game_type === "soul_sync_2v2" && (pickKey === "team_A" || pickKey === "team_B")) {
      const teamMembers = parts.filter((p) => p.team === pickKey);
      return teamMembers.length > 0 && teamMembers.some((p) => winSet.has(p.id));
    }
    return winSet.has(pickKey);
  }

  /**
   * ☀️ 每日 08:00 早安刷新：
   *  更新 activeDayKey（重置每日 3 次參賽與 3 次免費預測額度），並為所有玩家發放新一天的 3 張隱藏任務！
   */
  async function executeDailyMorningRefresh(newDayKey, snapshot, opts = {}) {
    const baseCfg = snapshot.globalCfg || CFG.DEFAULTS;
    const forceSyncDay = Boolean(opts.forceSyncDay);
    const cfgTx = await window.PartyDB.transactRow("config", "global", (cur) => {
      const curVal = (cur && cur.value) || baseCfg;
      if (curVal.seasonStatus === "settled" || curVal.seasonStatus === "settling") {
        return undefined;
      }
      if (!opts.manual && !forceSyncDay && curVal.activeDayKey && curVal.activeDayKey >= newDayKey) {
        return undefined;
      }
      if (forceSyncDay && curVal.activeDayKey === newDayKey && !curVal.manualDayOverride) {
        return undefined;
      }
      const nextVal = {
        ...CFG.DEFAULTS,
        ...curVal,
        activeDayKey: newDayKey,
        manualDayOverride:
          opts.manual !== undefined ? Boolean(opts.manual) : false,
      };
      return { key: "global", value: nextVal };
    });
    if (!opts.manual && !opts.ensureMissions && !cfgTx.committed) {
      return { toppedUpCount: 0, skipped: true };
    }

    const [freshPlayers, freshClaims, freshMissions] = await Promise.all([
      window.PartyDB.select("players", "order=joined_at.asc", { forceNetwork: true }).catch(() => snapshot.players || []),
      window.PartyDB.select("claims", "", { forceNetwork: true }).catch(() => snapshot.claims || []),
      window.PartyDB.select("missions", "", { forceNetwork: true }).catch(() => snapshot.missions || []),
    ]);

    const questionBanks = snapshot.questionBanks || window.DEFAULT_QUESTION_BANKS;
    for (const p of freshPlayers || []) {
      const mid = `${p.id}_${newDayKey}`;
      const already = (freshMissions || []).find((m) => m.id === mid);
      if (!already) {
        const completedCardIds = (freshClaims || [])
          .filter((c) => c.applicant_id === p.id && c.claim_type === "hidden_mission" && c.mission_card_id && c.status !== "rejected")
          .map((c) => c.mission_card_id);
        const cards = drawMissionCards(questionBanks, completedCardIds, 3);
        await window.PartyDB.upsert(
          "missions",
          [
            {
              id: mid,
              player_id: p.id,
              day_key: newDayKey,
              cards,
              rerolls_used: 0,
              locked: false,
            },
          ],
          { ignoreDuplicates: true }
        );
      }
    }

    return { toppedUpCount: 0 };
  }

  /**
   * 🏆 1/3 終局一鍵結算（Freeze & Reveal — 雲端原子鎖防 16 支手機同時搶發錯王冠！）：
   *  1. 先搶下 config/global 的 seasonStatus: active -> settling 原子鎖，僅 1 台手機執行結算
   *  2. 強制從雲端重撈最新全表，再統計並頒發 4 大【結算唯一王冠徽章 (+80 PT)】
   *  3. 將 seasonStatus 鎖定為 'settled'、sceneOverride 設為 'viewer'
   */
  async function executeFinalSettlement(snapshot) {
    const srvNow = window.PartyDB.serverNowMs;
    const lockTx = await window.PartyDB.transactRow("config", "global", (cur) => {
      const curVal = (cur && cur.value) || snapshot.globalCfg || CFG.DEFAULTS;
      if (curVal.seasonStatus === "settled") {
        return undefined;
      }
      if (curVal.seasonStatus === "settling") {
        const lockAge = srvNow - (Number(curVal.settlingAt) || 0);
        if (curVal.settlingAt && lockAge < 30000) {
          return undefined;
        }
      }
      return {
        key: "global",
        value: { ...CFG.DEFAULTS, ...curVal, seasonStatus: "settling", settlingAt: srvNow },
      };
    });
    if (!lockTx.committed) {
      return { skipped: true };
    }

    try {
      const [
        netCfgRows,
        netPlayers,
        netLedger,
        netTables,
        netCheers,
        netClaims,
        netApprovals,
      ] = await Promise.all([
        window.PartyDB.select("config", "", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("players", "order=joined_at.asc", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("ledger", "order=created_at.desc", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("tables", "order=created_at.desc", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("cheers", "order=created_at.desc", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("claims", "order=created_at.desc", { forceNetwork: true }).catch(() => null),
        window.PartyDB.select("claim_approvals", "", { forceNetwork: true }).catch(() => null),
      ]);

      const cfgMap = {};
      (netCfgRows || []).forEach((r) => (cfgMap[r.key] = r.value));
      const globalCfg = { ...CFG.DEFAULTS, ...(snapshot.globalCfg || {}), ...(cfgMap.global || {}) };
      const schedule =
        cfgMap.schedule && cfgMap.schedule.length ? cfgMap.schedule : snapshot.schedule;
      const players = Array.isArray(netPlayers) ? netPlayers : snapshot.players || [];
      const ledger = Array.isArray(netLedger) ? netLedger : snapshot.ledger || [];
      const tables = Array.isArray(netTables) ? netTables : snapshot.tables || [];
      const cheers = Array.isArray(netCheers) ? netCheers : snapshot.cheers || [];
      const claims = Array.isArray(netClaims) ? netClaims : snapshot.claims || [];
      const claimApprovals = Array.isArray(netApprovals) ? netApprovals : snapshot.claimApprovals || [];

      const preBoard = computeScoreboard(players, ledger, tables, claims, claimApprovals);
      const normSlots = getNormalizedSlots(schedule, globalCfg);
      const lastSlotDate = normSlots.length
        ? taipeiParts(normSlots[normSlots.length - 1].startMs).dateKey
        : "2027-01-03";
      const dayKey = globalCfg?.activeDayKey || lastSlotDate;

      // Helper: 選出最高指標第 1 名（主指標並列第一者全部共享王冠！）
      function pickCrownWinners(candidates) {
        const valid = candidates.filter((c) => c.metric > 0);
        if (!valid.length) return [];
        valid.sort((a, b) => b.metric - a.metric);
        const top = valid[0];
        return valid.filter((c) => c.metric === top.metric);
      }

      // 1. 👑 社交恐怖分子
      const socialCands = (players || []).map((p) => ({
        id: p.id,
        metric: preBoard.byId[p.id] ? preBoard.byId[p.id].interactionCount : 0,
        breadth: preBoard.byId[p.id] ? preBoard.byId[p.id].interactionCount : 0,
        lastAt: p.joined_at || "",
      }));
      for (const w of pickCrownWinners(socialCands)) {
        await awardBadgeOnce(
          `crown_social_${w.id}`,
          "crown_social",
          w.id,
          80,
          "社交恐怖分子",
          `互動遍及 ${w.metric} 位夥伴奪冠`,
          dayKey
        );
      }

      // 2. 👑 電玩大魔王（排除新手測試局）
      const switchStats = {};
      (tables || [])
        .filter((t) => t.status === "finished" && !t.is_test_run && t.game_type === "switch_free")
        .forEach((t) => {
          (t.winner_ids || []).forEach((wid) => {
            const part = (t.participants || []).find((x) => x.id === wid);
            if (part && part.isScoring) {
              const cur = switchStats[wid] || { count: 0, lastAt: "" };
              cur.count += 1;
              cur.lastAt = t.updated_at || t.created_at || "";
              switchStats[wid] = cur;
            }
          });
        });
      const switchCands = (players || []).map((p) => ({
        id: p.id,
        metric: switchStats[p.id] ? switchStats[p.id].count : 0,
        breadth: 0,
        lastAt: "",
      }));
      for (const w of pickCrownWinners(switchCands)) {
        await awardBadgeOnce(
          `crown_switch_${w.id}`,
          "crown_switch",
          w.id,
          80,
          "電玩大魔王",
          `電玩派對擂台奪冠 ${w.metric} 場稱霸`,
          dayKey
        );
      }

      // 3. 👑 神預言家 (至少參與 3 場已揭曉應援預測；若全場無人滿 3 場則放寬為至少 1 場以支援快速彩排)
      const resolvedByPlayer = {};
      (cheers || [])
        .filter((c) => c.status === "won" || c.status === "lost")
        .forEach((c) => {
          const cur = resolvedByPlayer[c.supporter_id] || { won: 0, total: 0, lastAt: "" };
          cur.total += 1;
          if (c.status === "won") {
            cur.won += 1;
            cur.lastAt = c.created_at || "";
          }
          resolvedByPlayer[c.supporter_id] = cur;
        });
      const has3 = (players || []).some((p) => {
        const st = resolvedByPlayer[p.id];
        return st && st.total >= 3 && st.won > 0;
      });
      const minCheers = has3 ? 3 : 1;
      const prophetCands = (players || []).map((p) => {
        const st = resolvedByPlayer[p.id];
        const rate = st && st.total >= minCheers && st.won > 0 ? round1((st.won / st.total) * 100) : 0;
        return {
          id: p.id,
          metric: rate,
          breadth: preBoard.byId[p.id] ? preBoard.byId[p.id].interactionCount : 0,
          lastAt: st ? st.lastAt : "",
        };
      });
      for (const w of pickCrownWinners(prophetCands)) {
        await awardBadgeOnce(
          `crown_prophet_${w.id}`,
          "crown_prophet",
          w.id,
          80,
          "神預言家",
          `場邊應援預測命中率 ${w.metric}% 第 1 名`,
          dayKey
        );
      }

      // 4. 👑 王牌特務 (隱藏任務完成數第 1 名)
      const agentStats = {};
      (claims || [])
        .filter((c) => c.status === "approved" && c.claim_type === "hidden_mission")
        .forEach((c) => {
          const cur = agentStats[c.applicant_id] || { count: 0, lastAt: "" };
          cur.count += 1;
          cur.lastAt = c.created_at || "";
          agentStats[c.applicant_id] = cur;
        });
      const agentCands = (players || []).map((p) => ({
        id: p.id,
        metric: agentStats[p.id] ? agentStats[p.id].count : 0,
        breadth: preBoard.byId[p.id] ? preBoard.byId[p.id].interactionCount : 0,
        lastAt: agentStats[p.id] ? agentStats[p.id].lastAt : "",
      }));
      for (const w of pickCrownWinners(agentCands)) {
        await awardBadgeOnce(
          `crown_agent_${w.id}`,
          "crown_agent",
          w.id,
          80,
          "王牌特務",
          `累計破獲 ${w.metric} 件隱藏任務第 1 名`,
          dayKey
        );
      }

      // 永久凍結全服轉為 Viewer 模式（驗證仍持有同一 settlingAt 鎖，避免逾時後被重置彩排或接管時遭舊請求誤覆寫！）
      await window.PartyDB.transactRow("config", "global", (cur) => {
        const curVal = (cur && cur.value) || null;
        if (!curVal || curVal.seasonStatus !== "settling" || Number(curVal.settlingAt) !== srvNow) {
          return undefined;
        }
        return {
          key: "global",
          value: {
            ...CFG.DEFAULTS,
            ...curVal,
            seasonStatus: "settled",
            settlingAt: 0,
            sceneOverride: "viewer",
            ceremonyStage: Number(curVal.ceremonyStage) || 1,
          },
        };
      });
      return { settled: true };
    } catch (err) {
      await window.PartyDB.transactRow("config", "global", (cur) => {
        const curVal = (cur && cur.value) || null;
        if (!curVal || curVal.seasonStatus !== "settling" || Number(curVal.settlingAt) !== srvNow) {
          return undefined;
        }
        return { key: "global", value: { ...curVal, seasonStatus: "active", settlingAt: 0 } };
      }).catch(() => {});
      throw err;
    }
  }

  window.PartyEngine = {
    cryptoRandomInt,
    shuffle,
    round1,
    fmtPt,
    parseTaipeiMs,
    taipeiParts,
    formatShortDateWeek,
    formatDateTimeFriendly,
    formatFullClock,
    getEffectiveNowMs,
    getNormalizedSlots,
    getScheduleDateRangeLabel,
    computeNaturalPartyDayKey,
    generateBalancedThighPairs,
    assignSingleLatecomerThighs,
    isValidCheerPickForTable,
    resolveScene,
    sceneLabel,
    shortSceneLabel,
    computeScoreboard,
    getDailyGameUsage,
    getTestHostUsage,
    getItoBaseNetProfit,
    drawMissionCards,
    awardBadgeOnce,
    evaluateRealtimeAutoBadges,
    settlePartyTable,
    executeDailyMorningRefresh,
    executeFinalSettlement,
  };
})();
