/**
 * 《跨年英雄紀元》7 大主題遊戲全員同步引擎 (themeGames.js)
 * GM 打開手機即可當 Host 開房，且系統採用「自動盲抽防破梗設計」讓 GM 自己也能一起下場猜謎抓鬼！
 */

(function () {
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escJsAttr(str) {
    return String(str ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  const THEME_LIST = [
    {
      id: "share_2026_2027",
      icon: "🌟",
      name: "跨年英雄紀元・分享篇",
      sub: "2026 回顧 & 2027 展望盲猜 (+10/+20 PT，題主 +15 PT)",
      rules: [
        "Round 1 猜【2026 回顧】，Round 2 猜【2027 展望】。",
        "每題同時盲猜：① 故事主人是誰？ ② 哪個選項才是「真實細節」？",
        "🤫 題主本人請跟著隨便點選防破梗；開獎後分享 1 分鐘真實故事。"
      ],
      scoring: [
        "🎁 題主固定獲分享獎 +15 PT；猜題者猜中主人 +10、猜中真細節 +10（雙殺 +20 PT）。"
      ],
      achievements: ["🔮【讀心神探 +40 PT】：單輪總命中率達 70% 以上自動獲得。"]
    },
    {
      id: "poll_minority",
      icon: "🗳️",
      name: "匿名靈魂爆料派對",
      sub: "匿名指認現場夥伴（可投自己），命中最高票 +15 PT",
      rules: [
        "每題匿名投給 1 位最符合的夥伴（可投自己）。",
        "開票僅公布前 3 高票，不公開誰投誰；Host 可隨時插播現場內梗題。"
      ],
      scoring: [
        "🗳️ 投給當題最高票得主（含並列第 1）者，每人 +15 PT。"
      ]
    },
    {
      id: "wavelength",
      icon: "📡",
      name: "心電頻率同步",
      sub: "發訊員口頭暗示刻度，全員拉 0～100 滑桿猜靶心 (+15~50 PT)",
      rules: [
        "每輪隨機指派 1 位【🎙️ 發訊員】看秘密刻度（5～95），口頭舉例暗示（禁說數字）。",
        "其餘玩家拉動 0～100 滑桿鎖定猜測，全員鎖定後開獎。"
      ],
      scoring: [
        "🎯 猜題誤差 ±4 內 +50 PT、±5～10 得 +30 PT、±11～18 得 +15 PT。",
        "🎙️ 發訊員依進圈（±18 內）人數比例獲最高 +50 PT 助攻分。"
      ]
    },
    {
      id: "undercover",
      icon: "🕵️",
      name: "誰是臥底",
      sub: "自動盲抽平民／臥底／白板，發言推理投票抓內鬼 (+20~90 PT)",
      rules: [
        "系統依人數自動發詞（5人以上含無詞白板），Host 也可一起下場玩。",
        "依序各講一句話形容（禁講詞面字、禁照抄），講完投票出局最高票（平票重投）。",
        "內鬼全出局 ➜ 平民勝；存活內鬼 ≥ 存活平民（或剩 2 人未抓完）➜ 內鬼勝。"
      ],
      scoring: [
        "🛡️ 平民勝：存活 +40／出局 +20 PT；😈 內鬼勝：存活臥底 +70（出局 +35）、存活白板 +90（出局 +30）PT。",
        "🎯 平民每次正式開票投中臥底或白板皆記錄 +5 PT，於本局結束揭曉身分時一併入帳（不提前劇透）。"
      ],
      achievements: ["🕵️【影帝級臥底 +40 PT】：擔任臥底或白板且存活獲勝自動獲得。"]
    },
    {
      id: "find_figurine",
      icon: "🏃‍♂️",
      name: "實體小人攻防戰",
      sub: "A/B 隊上下半場攻守計時，勝隊全員 +100 PT",
      rules: [
        "隨機平分 A/B 隊，上下半場攻守交換（上半 A 藏 B 找，下半 B 藏 A 找）。",
        "藏匿限公共區且須露出 1/3 身體（禁藏私人物品／馬桶／高處）。",
        "每找到 1 隻拍傳群組相簿並打勾按「✅ 打卡收繳計時」鎖定秒數。"
      ],
      scoring: [
        "⚖️ 先比尋獲總隻數，同數比最後一隻收繳耗時短者勝；勝隊每人 +100 PT、完賽隊 +40 PT（雙方均 0 隻皆 +40 PT；同數同秒雙雙 +100 PT）。"
      ],
      achievements: ["🔍【神探夏洛克 +40 PT】：獲勝隊伍全員自動獲得。"]
    },
    {
      id: "physical_6stages",
      icon: "🏓",
      name: "實體六關紅藍大對抗",
      sub: "隨機分紅藍兩隊，6 關獨立結算（每關勝隊 +30 PT）",
      rules: [
        "隨機平分紅藍兩隊（奇數時少人隊自動抽 1 位代表可多上場 1 次）。",
        "共比 6 道實體關卡，每關結束由 Host 點選勝隊即時發分。"
      ],
      scoring: [
        "💰 6 關獨立計分，每贏一關全隊每人 +30 PT（6 關全勝最高 +180 PT）。"
      ]
    },
    {
      id: "nye_checkin",
      icon: "🎆",
      name: "跨年煙火倒數 ＆ 新年簽到禮",
      sub: "全場同步跨年煙火倒數，歸零領簽到禮 (+50 PT)",
      rules: [
        "全場手機自動對時倒數，歸零綻放煙火並解鎖簽到按鈕。"
      ],
      scoring: [
        "🎉 點擊領取每人固定 +50 PT（限領 1 次）。"
      ]
    },
  ];

  const PHYSICAL_STAGES = [
    { no: 1, title: "🎯 指定彈跳碗", prop: "乒乓球、大碗", rule: "限時 3 分鐘接力：第 1 棒桌彈 1 下碰碗即過，下一棒變彈 2 下、3 下遞增（失敗換棒重試同下數），推進最多下者勝（+30 PT）。" },
    { no: 2, title: "📏 懸崖桌上冰壺", prop: "配重紙杯、桌緣分數線", rule: "桌尾貼 +10／+30／懸崖 +50 分區（掉落 0 分）。兩隊各 5 棒交替推杯（可撞走敵杯），總分高者勝（+30 PT）。" },
    { no: 3, title: "🍾 立水瓶快手搶球", prop: "1/3 水寶特瓶×2、乒乓球×1", rule: "BO5 搶 3 勝：雙方面對面甩立水瓶，先立穩者才准搶中央乒乓球（+30 PT）。" },
    { no: 4, title: "⭕ 九宮格乒乓連線", prop: "3×3 紙杯陣、雙色球", rule: "BO3 搶 2 勝：接力投球進 3×3 紙杯玩 OOXX，先連成一線拿 1 局（+30 PT）。" },
    { no: 5, title: "📐 盲拉捲尺精準王", prop: "捲尺×1", rule: "共 5 題：刻度朝下盲拉指定長度（如 68cm），5 題總誤差最小隊勝（+30 PT）。" },
    { no: 6, title: "⚖️ 人體電子秤重王", prop: "料理電子秤×1（遮螢幕）", rule: "BO3 搶 2 勝：公布目標克數，45 秒抓現場物品湊重（禁放手機），誤差小者拿 1 點（+30 PT）。" },
  ];

  const ThemeGamesUI = {
    selectedThemeToOpen: "share_2026_2027",
    _lastSyncedSlotId: "",
    _lastShareStepKey: "",
    _lastWlStepKey: "",
    localShareOwnerPick: "",
    localShareFactPick: -1,
    editingShareStepKey: "",
    ucCustomCounts: {}, // sessionId -> { spy, blank }

    ensureThemeActionAllowed(ctx, opts = {}) {
      const sc = ctx?.sceneInfo?.scene;
      const g = ctx?.globalCfg || {};
      if (g.seasonStatus === "settled" || g.seasonStatus === "settling" || sc === "viewer") {
        window.PartyApp.toast("🏆 賽季已進入終局頒獎模式，無法再進行遊戲操作！");
        return false;
      }
      if (sc === "dining") {
        window.PartyApp.toast("☕ 目前為 Rest 休息時段，暫停主題遊戲操作喔！");
        return false;
      }
      if (!opts.allowPreEvent && (sc === "pre_event" || sc === "pre_checkin")) {
        window.PartyApp.toast("⏳ 活動尚未正式開跑，敬請期待開賽揭曉！");
        return false;
      }
      return true;
    },

    async isSeasonActiveLive(ctx) {
      const g = ctx?.globalCfg || {};
      if (g.seasonStatus === "settled" || g.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 賽季已進入終局頒獎模式，無法再發放分數！");
        return false;
      }
      const rows = await window.PartyDB.select("config", "key=eq.global", {
        forceNetwork: true,
      }).catch(() => null);
      const liveG = rows && rows[0] && rows[0].value ? rows[0].value : null;
      if (liveG && (liveG.seasonStatus === "settled" || liveG.seasonStatus === "settling")) {
        window.PartyApp.toast("🏆 賽季已進入終局頒獎模式，無法再發放分數！");
        await window.PartyApp.refreshAll();
        return false;
      }
      return true;
    },

    getDefaultUndercoverCounts(n) {
      if (n <= 4) return { spy: 1, blank: 0 };
      if (n <= 6) return { spy: 1, blank: 1 };
      if (n <= 8) return { spy: 2, blank: 1 };
      if (n <= 11) return { spy: 2, blank: 2 };
      if (n <= 14) return { spy: 3, blank: 2 };
      return { spy: 4, blank: 2 };
    },

    getEffectiveUndercoverCounts(sessionId, n) {
      const def = this.getDefaultUndercoverCounts(n);
      const custom = this.ucCustomCounts[sessionId];
      let spy = custom && Number.isFinite(custom.spy) ? custom.spy : def.spy;
      let blank = custom && Number.isFinite(custom.blank) ? custom.blank : def.blank;
      // 嚴格確保內鬼總數 (臥底+白板) < 平民數，避免配出首輪必敗局！
      const maxBad = Math.max(1, Math.floor((n - 1) / 2));
      spy = Math.max(0, Math.min(maxBad, spy));
      blank = Math.max(0, Math.min(maxBad - spy, blank));
      if (spy + blank < 1) spy = 1;
      return { spy, blank, civ: Math.max(0, n - spy - blank) };
    },

    adjustUndercoverCounts(sessionId, field, delta, n) {
      const cur = this.getEffectiveUndercoverCounts(sessionId, n);
      const next = { spy: cur.spy, blank: cur.blank };
      next[field] = Math.max(0, next[field] + delta);
      const maxBad = Math.max(1, Math.floor((n - 1) / 2));
      if (next.spy + next.blank > maxBad) {
        window.PartyApp.toast(`內鬼總數必須少於平民（目前 ${n} 人局最多 ${maxBad} 位臥底＋白板）`);
        return;
      }
      if (next.spy + next.blank < 1) {
        window.PartyApp.toast("至少需有 1 位臥底或白板！");
        return;
      }
      this.ucCustomCounts[sessionId] = next;
      window.PartyApp.render();
    },

    renderRoomParticipantsBar(session, ctx) {
      if (!session || session.theme_type === "nye_checkin") return "";
      const { me, players } = ctx;
      const playerMap = {};
      (players || []).forEach((p) => (playerMap[p.id] = p));
      const partIds = session.participants || [];
      const partSet = new Set(partIds);
      const joinedList = partIds.map((id) => playerMap[id] || { id, name: id });
      const notJoinedList = (players || []).filter((p) => !partSet.has(p.id));
      const amJoined = Boolean(me && partSet.has(me.id));

      return `
        <div class="theme-roster-bar">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="sub-label" style="margin:0;">👥 房間名單（已加入 ${joinedList.length} / ${(players || []).length} 人）</span>
            <span class="q-tag ${amJoined ? "q-ok" : "q-lock"}">${amJoined ? "✅ 你已加入" : "⏳ 你尚未加入"}</span>
          </div>
          <div class="part-chips">
            ${
              joinedList.length > 0
                ? joinedList
                    .map((p) => {
                      const isMe = me && p.id === me.id;
                      const isHostPlayer = session.host_id === p.id;
                      return `<span class="part-chip ${isMe ? "scoring" : ""}" style="${isMe ? "border-color:#fbbf24;background:rgba(251,191,36,0.18);" : ""}">
                        <span>${isHostPlayer ? "👑 " : ""}${esc(p.name)}${isMe ? "（我）" : ""}</span>
                      </span>`;
                    })
                    .join("")
                : `<span class="muted-xs">尚無夥伴加入</span>`
            }
          </div>
          ${
            notJoinedList.length > 0
              ? `<div class="muted-xs" style="margin-top:6px;">⏳ 尚未加入：${notJoinedList.map((p) => esc(p.name)).join("、")}</div>`
              : `<div class="muted-xs" style="margin-top:6px;color:#6ee7b7;">🎉 全員皆已加入房間！</div>`
          }
        </div>
      `;
    },
    shareRankScope: "all", // all | 2026 | 2027
    localSliderVal: 50,
    editingWlStepKey: "",
    checkedFigKeys: new Set(),
    figurineTimerHandle: null,
    nyeTimerHandle: null,

    getDynamicThemeList(globalCfg) {
      const g = { ...(window.PARTY_CONFIG?.DEFAULTS || {}), ...(globalCfg || {}) };
      const evTitle = g.eventTitle || "跨年英雄紀元";
      const lbA = g.shareLabelA || "2026 回顧";
      const lbB = g.shareLabelB || "2027 展望";
      const giftPts = Number(g.nyeGiftPoints) || 50;
      return THEME_LIST.map((item) => {
        if (item.id === "share_2026_2027") {
          return {
            ...item,
            name: `${evTitle}・分享篇`,
            sub: `${lbA} & ${lbB}兩輪盲猜 (+10/+20 PT，題主 +15 PT)`,
            rules: [
              `分兩輪進行：Round 1 猜大家預填的【${lbA}】，Round 2 猜【${lbB}】。`,
              item.rules[1],
              item.rules[2],
            ],
          };
        }
        if (item.id === "nye_checkin") {
          return {
            ...item,
            sub: `全場手機依排程時間同步煙火倒數，歸零解鎖新年簽到禮 (+${giftPts} PT)`,
            scoring: [`🎉 點擊領取新年簽到禮的在場每位夥伴，人人固定入帳新年開運積分 +${giftPts} PT（每人限領 1 次）！`],
          };
        }
        return item;
      });
    },

    toggleFigLineCheck(fullKey, checked) {
      if (checked) this.checkedFigKeys.add(fullKey);
      else this.checkedFigKeys.delete(fullKey);
    },

    getActiveSession(themeSessions) {
      return (themeSessions || [])
        .filter((s) => s.status !== "finished")
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
    },

    renderThemeRuleBox(meta, collapsible = true, defaultOpen = false, detailKey = "") {
      if (!meta) return "";
      const inner = `
        <div class="rule-block-inner">
          <div class="cyan-text" style="font-weight:800;margin-bottom:3px;">🎯 玩法規則：</div>
          <ul class="rule-ul">
            ${(meta.rules || []).map((r) => `<li>${esc(r)}</li>`).join("")}
          </ul>
          <div class="gold-text" style="font-weight:800;margin:7px 0 3px;">💰 計分方式：</div>
          <ul class="rule-ul">
            ${(meta.scoring || []).map((s) => `<li>${esc(s)}</li>`).join("")}
          </ul>
          ${
            (meta.achievements || []).length
              ? `<div class="rule-achv-line"><b>🏅 專屬成就：</b>${(meta.achievements || []).map((a) => esc(a)).join("<br>")}</div>`
              : ""
          }
        </div>
      `;
      if (!collapsible) {
        return `<div class="rule-guide-box" style="text-align:left;">${inner}</div>`;
      }
      return `
        <details class="rule-guide-box" style="text-align:left;" ${detailKey ? `data-detail-key="${esc(detailKey)}"` : ""} ${defaultOpen ? "open" : ""}>
          <summary>📖 查看【${esc(meta.name)}】玩法＆計分規則</summary>
          ${inner}
        </details>
      `;
    },

    renderStage(ctx) {
      const { me, isGmUnlocked, themeSessions, sceneInfo, globalCfg } = ctx;
      const dynThemes = this.getDynamicThemeList(globalCfg);
      const slotId = sceneInfo.activeSlot?.id || "";
      const slotTheme = sceneInfo.activeSlot?.themeType || "";
      if (slotId && slotId !== this._lastSyncedSlotId) {
        this._lastSyncedSlotId = slotId;
        if (slotTheme && dynThemes.some((t) => t.id === slotTheme)) {
          this.selectedThemeToOpen = slotTheme;
        }
      }

      // 🎆 跨年煙火簽到時段 (nye_gift) 擁有最高舞台優先權：即使上一場主題房（如分享篇）忘了按結束，全員 23:55 照樣準時進入跨年倒數與 +50 PT 簽到禮！
      const active = this.getActiveSession(themeSessions);

      if (sceneInfo.scene === "nye_gift" && (!active || active.theme_type !== "nye_checkin")) {
        const gmOldBar =
          active && isGmUnlocked
            ? `<div class="section-card" style="margin-top:10px;border-color:rgba(251,191,36,0.45);">
                 <div class="muted-xs" style="margin-bottom:6px;color:#fde047;">👑 GM 提醒：上一場主題房尚在開啟狀態，目前已自動優先顯示跨年倒數，避免影響午夜煙火。</div>
                 <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.confirmCloseSession('${escJsAttr(active.id)}')">
                   🚪 關閉上一場未結束的主題房
                 </button>
               </div>`
            : "";
        return `${this.renderNyeCheckinStandalone(ctx)}${gmOldBar}`;
      }

      if (!active) {
        const pickedMeta = dynThemes.find((t) => t.id === this.selectedThemeToOpen) || dynThemes[0];
        return `
          <div class="section-card" style="text-align:center;padding:22px 16px;">
            <div style="font-size:40px;margin-bottom:6px;">🎪</div>
            <h3 style="margin-bottom:6px;">主題遊戲集合時間！</h3>
            <p class="muted-sm">請聽 Host 號召準備加入房間，全場手機將同步連線開玩！</p>
            ${
              isGmUnlocked
                ? `<div class="gm-host-launcher" style="margin-top:14px;text-align:left;">
                    <div class="sub-label">👑 GM Host 快速開房器（點選查看規則並開房）：</div>
                    <div class="create-game-list">
                      ${dynThemes
                        .map(
                          (t) => `<div class="create-game-item ${this.selectedThemeToOpen === t.id ? "active" : ""}"
                                     onclick="ThemeGamesUI.selectedThemeToOpen='${t.id}';PartyApp.render();">
                            <b>${t.icon} ${esc(t.name)}</b>
                            <div class="muted-xs">${esc(t.sub)}</div>
                          </div>`
                        )
                        .join("")}
                    </div>
                    <div style="margin-top:10px;">
                      ${this.renderThemeRuleBox(pickedMeta, false)}
                    </div>
                    <button class="btn btn-gold" style="width:100%;margin-top:12px;" onclick="ThemeGamesUI.openThemeSession()">
                      🚪 開啟【${esc(pickedMeta.name)}】房間號召全員加入！
                    </button>
                  </div>`
                : `<div class="muted-xs" style="margin:10px 0 12px;">（等待 Host 開啟本場主題房間…可先點下方預覽各主題遊戲規則與計分！）</div>
                   <div style="text-align:left;">
                     ${dynThemes.map((t) => this.renderThemeRuleBox(t, true, false, `theme-preview-${t.id}`)).join("")}
                   </div>`
            }
          </div>
        `;
      }

      const isHost = active.host_id === me.id || isGmUnlocked;
      const joined = (active.participants || []).includes(me.id);
      const meta = dynThemes.find((x) => x.id === active.theme_type) || dynThemes[0];
      const st = active.state || {};
      const isLobbyPhase =
        active.status === "lobby" ||
        (active.theme_type === "wavelength" && !st.prompt) ||
        (active.theme_type === "undercover" && !st.roles) ||
        (active.theme_type === "find_figurine" && !st.teamA) ||
        (active.theme_type === "physical_6stages" && !st.redTeam);

      const ruleDetailKey = `theme-rule-${active.id}-${isLobbyPhase ? "lobby" : "play"}`;

      return `
        <div class="theme-stage-card">
          <div class="table-header">
            <span class="scene-pill pill-pink">${meta.icon} ${esc(meta.name)}</span>
            ${
              isHost
                ? `<button class="btn btn-ghost btn-sm" style="min-height:34px;padding:5px 12px;" onclick="ThemeGamesUI.confirmCloseSession('${active.id}')">結束本場</button>`
                : ""
            }
          </div>

          ${
            active.theme_type === "nye_checkin"
              ? ""
              : `<div style="margin:8px 0 10px;">
                  ${
                    !joined
                      ? this.renderThemeRuleBox(meta, false)
                      : this.renderThemeRuleBox(meta, true, false, ruleDetailKey)
                  }
                </div>`
          }

          ${this.renderRoomParticipantsBar(active, ctx)}

          ${
            !joined && active.theme_type !== "nye_checkin"
              ? `<div style="text-align:center;padding:10px 8px 6px 8px;">
                  <button type="button" class="btn btn-gold" style="width:100%;font-size:17px;padding:14px;" onclick="ThemeGamesUI.joinSession('${active.id}')">
                    🚪 我看懂規則了・點擊加入主題房間！
                  </button>
                </div>`
              : this.renderActiveThemeBody(active, ctx, isHost)
          }
        </div>
      `;
    },

    renderActiveThemeBody(session, ctx, isHost) {
      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));

      switch (session.theme_type) {
        case "share_2026_2027":
          return this.renderShareGame(session, ctx, isHost, playerMap);
        case "poll_minority":
          return this.renderPollMinority(session, ctx, isHost, playerMap);
        case "wavelength":
          return this.renderWavelength(session, ctx, isHost, playerMap);
        case "undercover":
          return this.renderUndercover(session, ctx, isHost, playerMap);
        case "find_figurine":
          return this.renderFindFigurine(session, ctx, isHost, playerMap);
        case "physical_6stages":
          return this.renderPhysical6(session, ctx, isHost, playerMap);
        case "nye_checkin":
          return this.renderNyeCheckinSession(session, ctx, isHost);
        default:
          return `<div>未知主題類型</div>`;
      }
    },

    // ==================== 1. 🌟 跨年英雄紀元・分享篇 ====================
    renderShareGame(session, ctx, isHost, playerMap) {
      const { me, themeResponses, globalCfg } = ctx;
      const g = { ...(window.PARTY_CONFIG?.DEFAULTS || {}), ...(globalCfg || {}) };
      const lbA = g.shareLabelA || "2026 回顧";
      const lbB = g.shareLabelB || "2027 展望";
      const st = session.state || {};
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);

      if (session.status === "lobby") {
        const ready2026 = joinedPlayers.filter((p) => p.share_2026?.story && p.share_2026?.trueFact).length;
        const ready2027 = joinedPlayers.filter((p) => p.share_2027?.story && p.share_2027?.trueFact).length;
        const myMissing =
          !me.share_2026?.story ||
          !me.share_2026?.trueFact ||
          !me.share_2027?.story ||
          !me.share_2027?.trueFact;

        return `
          <div class="mini-game-box">
            <div class="q-title">🌟 集合大廳（${joinedPlayers.length} 人）</div>
            <div class="muted-xs">${esc(lbA)}已填：${ready2026}/${joinedPlayers.length} ｜ ${esc(lbB)}已填：${ready2027}/${joinedPlayers.length}</div>
            <div class="part-chips" style="margin:10px 0;">
              ${joinedPlayers
                .map((p) => {
                  const ok = Boolean(
                    p.share_2026?.story &&
                      p.share_2026?.trueFact &&
                      p.share_2027?.story &&
                      p.share_2027?.trueFact
                  );
                  return `<span class="part-chip ${ok ? "scoring" : "fun-only"}">
                    <span>${esc(p.name)}</span>
                    <small style="color:${ok ? "#6ee7b7" : "#fcd34d"};">${ok ? "✅已填" : "⏳待填"}</small>
                  </span>`;
                })
                .join("")}
            </div>
            ${
              myMissing
                ? `<div class="toast-inline">⚠️ 尚未填完分享卡，請至「🏠 個人主頁 ➜ 個人資料填寫」補填。</div>`
                : ""
            }
            ${
              isHost
                ? `<div class="grid-2-btns" style="margin-top:12px;">
                    <button class="btn btn-gold" onclick="ThemeGamesUI.startShareRound('${session.id}', '2026')">▶️ Round 1 (${esc(lbA)})</button>
                    <button class="btn btn-primary" onclick="ThemeGamesUI.startShareRound('${session.id}', '2027')">▶️ Round 2 (${esc(lbB)})</button>
                  </div>`
                : `<div class="muted-xs">等待 Host 開局…</div>`
            }
          </div>
        `;
      }

      const items = st.items || [];
      const idx = st.idx || 0;
      const cur = items[idx];
      if (!cur) {
        return this.renderShareDetectiveLeaderboard(session, ctx, isHost, playerMap, lbA, lbB);
      }

      const stepKey = `${st.year}_${idx}`;
      const fullStepTag = `${session.id}_${stepKey}_${cur.ownerId || ""}`;
      if (this._lastShareStepKey !== fullStepTag) {
        this._lastShareStepKey = fullStepTag;
        this.localShareOwnerPick = "";
        this.localShareFactPick = -1;
        this.editingShareStepKey = "";
      }
      const resps = (themeResponses || []).filter(
        (r) => r.session_id === session.id && r.step_key === stepKey
      );
      const frozenHistEntry = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
        (h) => h.stepKey === stepKey
      );
      const answeredSet = new Set(resps.map((r) => r.player_id));
      const waitingNames = joinedPlayers
        .filter((p) => !answeredSet.has(p.id))
        .map((p) => esc(p.name));
      const myResp = resps.find((r) => r.player_id === me.id);
      const isEditingShare = this.editingShareStepKey === stepKey;
      const isStoryOwner = cur.ownerId === me.id;
      const isOwnerBlocked = Boolean(
        window.PartyApp.isPlayerBlocked && window.PartyApp.isPlayerBlocked(cur.ownerId)
      );
      const isStepHidden = this.isShareStepHidden(session.id, stepKey, cur.ownerId);
      const isMasked = isOwnerBlocked || isStepHidden;
      const displayStory = isMasked ? "🚫 [已隱藏此題封鎖或不當內容]" : cur.story;
      const displayOptions = (cur.options || []).map((opt) =>
        isMasked ? "[已隱藏選項]" : opt
      );

      return `
        <div class="mini-game-box">
          <div class="ss-top">
            <span class="badge-pill">Round ${st.year === "2026" ? `1：${esc(lbA)}` : `2：${esc(lbB)}`} (${idx + 1}/${items.length})</span>
            <span class="q-tag ${resps.length >= joinedPlayers.length ? "q-ok" : "q-cheer"}">🔒 已鎖定 ${resps.length}/${joinedPlayers.length}</span>
          </div>
          ${
            !st.revealed && waitingNames.length > 0
              ? `<div class="part-chips" style="margin-top:6px;">
                   ${waitingNames
                     .map(
                       (nm) => `<span class="part-chip fun-only" style="padding:2px 8px;"><span>⏳ ${nm}</span></span>`
                     )
                     .join("")}
                 </div>`
              : ""
          }

          <div class="story-quote">「${esc(displayStory)}」</div>
          ${
            !isStoryOwner && !isMasked
              ? `<div style="display:flex;justify-content:flex-end;margin-top:4px;">
                   <button type="button" class="btn-copy" style="font-size:11px;opacity:0.8;" onclick="ThemeGamesUI.reportShareItem('${escJsAttr(session.id)}','${escJsAttr(stepKey)}')">🚩 檢舉／隱藏此題不當內容</button>
                 </div>`
              : ""
          }

          ${
            isStoryOwner && !st.revealed
              ? `<div class="stealth-owner-hint">🤫 你的題目！請隨便點選裝忙防破梗（固定獲 +15 PT 分享獎）</div>`
              : ""
          }

          ${
            !st.revealed
              ? myResp && !isEditingShare
                ? `<div class="locked-cheer-msg" style="text-align:center;">
                     <div>🔒 已鎖定（猜：<b>${esc(playerMap[myResp.payload?.ownerPick]?.name || "?")}</b> ／ 細節 <b>${["A", "B", "C", "D"][myResp.payload?.factPick] || "?"}</b>）</div>
                     <button type="button" class="btn btn-ghost btn-xs" style="margin-top:8px;border-color:rgba(251,191,36,0.55);color:#fde047;"
                       onclick="ThemeGamesUI.beginEditShareGuess('${escJsAttr(stepKey)}','${escJsAttr(myResp.payload?.ownerPick || "")}',${Number(myResp.payload?.factPick ?? -1)})">
                       ↺ 開獎前修改
                     </button>
                   </div>`
                : `
                  <div class="sub-label">Step 1：猜故事主人 (+10 PT)</div>
                  <div class="owner-pick-grid">
                    ${joinedPlayers
                      .map(
                        (p) => `<button class="chip-select ${this.localShareOwnerPick === p.id ? "selected" : ""}" title="${esc(p.name)}"
                          onclick="ThemeGamesUI.localShareOwnerPick='${escJsAttr(p.id)}';PartyApp.render();">
                          ${esc(p.name)}
                        </button>`
                      )
                      .join("")}
                  </div>

                  <div class="sub-label" style="margin-top:10px;">Step 2：猜哪個是真實細節 (+10 PT)</div>
                  <div class="opt-grid">
                    ${displayOptions
                      .map(
                        (opt, oIdx) => `<button class="opt-btn ${this.localShareFactPick === oIdx ? "selected" : ""}"
                          onclick="ThemeGamesUI.localShareFactPick=${oIdx};PartyApp.render();">
                          <b>${["A", "B", "C", "D"][oIdx]}.</b> ${esc(opt)}
                        </button>`
                      )
                      .join("")}
                  </div>

                  <div style="display:flex;gap:8px;margin-top:12px;">
                    ${
                      myResp
                        ? `<button type="button" class="btn btn-ghost btn-sm" onclick="ThemeGamesUI.editingShareStepKey='';ThemeGamesUI.localShareOwnerPick='';ThemeGamesUI.localShareFactPick=-1;PartyApp.render();">取消</button>`
                        : ""
                    }
                    <button class="btn btn-gold" style="flex:1;"
                      ${!this.localShareOwnerPick || this.localShareFactPick < 0 ? "disabled" : ""}
                      onclick="ThemeGamesUI.submitShareGuess('${escJsAttr(session.id)}','${escJsAttr(stepKey)}')">
                      ✅ ${myResp ? "更新鎖定" : "鎖定送出猜測"}
                    </button>
                  </div>
                `
              : `
                <div class="reveal-card">
                  <div style="font-size:18px;font-weight:800;color:#fbbf24;">
                    🎉 真相揭曉！故事主人是：【${esc(playerMap[cur.ownerId]?.name || cur.ownerId)}】（獲得分享獎 +15 PT）
                  </div>
                  <div style="margin-top:6px;color:#6ee7b7;font-weight:700;">
                    ✅ 真實細節是：${["A", "B", "C", "D"][cur.trueIdx]}. ${esc(displayOptions[cur.trueIdx])}
                  </div>
                  <div class="muted-xs" style="margin-top:8px;">
                    本題雙殺 +20 PT 神探：${
                      (frozenHistEntry
                        ? (Array.isArray(frozenHistEntry.guesses) ? frozenHistEntry.guesses : [])
                            .filter((g) => g.pts >= 20)
                            .map((g) => esc(playerMap[g.playerId]?.name || ""))
                        : resps
                            .filter(
                              (r) =>
                                r.player_id !== cur.ownerId &&
                                r.payload.ownerPick === cur.ownerId &&
                                r.payload.factPick === cur.trueIdx
                            )
                            .map((r) => esc(playerMap[r.player_id]?.name || ""))
                      )
                        .filter(Boolean)
                        .join("、") || "無（太會藏啦！）"
                    }
                  </div>
                </div>
              `
          }

          ${
            isHost
              ? `<div class="host-row" style="margin-top:12px;">
                  ${
                    !st.revealed
                      ? `<button class="btn btn-primary" onclick="ThemeGamesUI.confirmRevealShareItem('${session.id}')">📣 全員選完・同步公布答案！</button>`
                      : `<button class="btn btn-gold" onclick="ThemeGamesUI.nextShareItem('${session.id}')">${idx + 1 >= items.length ? "🏆 查看本輪神探風雲榜" : "➡️ 下一位英雄的題目"}</button>`
                  }
                </div>`
              : ""
          }
        </div>
      `;
    },

    isShareStepHidden(sessionId, stepKey, ownerId = "") {
      try {
        const raw = localStorage.getItem("nye_hidden_share_keys");
        const arr = raw ? JSON.parse(raw) : [];
        if (ownerId) {
          return arr.includes(`${sessionId}_${stepKey}_${ownerId}`);
        }
        return arr.includes(`${sessionId}_${stepKey}`);
      } catch (_) {
        return false;
      }
    },

    async reportShareItem(sessionId, stepKey) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const st = s?.state || {};
      const cur = (st.items || [])[st.idx || 0];
      if (!ctx.me || !cur) return;
      try {
        const raw = localStorage.getItem("nye_hidden_share_keys");
        const set = new Set(raw ? JSON.parse(raw) : []);
        set.add(`${sessionId}_${stepKey}_${cur.ownerId || ""}`);
        localStorage.setItem("nye_hidden_share_keys", JSON.stringify([...set]));
      } catch (_) {}
      const targetPlayer = (ctx.players || []).find((p) => p.id === cur.ownerId);
      await window.PartyDB.upsert("theme_responses", [
        {
          id: `ugc_rep_${ctx.me.id}_${sessionId}_${stepKey}`,
          session_id: "ugc_reports",
          step_key: "report",
          player_id: ctx.me.id,
          payload: {
            targetId: cur.ownerId,
            targetName: targetPlayer?.name || cur.ownerId,
            reporterName: ctx.me.name,
            reportedAt: new Date().toISOString(),
          },
        },
      ]);
      window.PartyApp.toast("✅ 已在本機隱藏本題內容，並通知主辦人審核！");
      await window.PartyApp.refreshAll();
    },

    beginEditShareGuess(stepKey, ownerPick, factPick) {
      this.editingShareStepKey = stepKey;
      this.localShareOwnerPick = ownerPick || "";
      this.localShareFactPick = Number.isFinite(factPick) ? factPick : -1;
      window.PartyApp.render();
    },

    renderShareDetectiveLeaderboard(session, ctx, isHost, playerMap, lbA, lbB) {
      const { themeResponses, badgesAwarded } = ctx;
      const st = session.state || {};
      const roundsByYear = { ...(st.roundsByYear || {}) };
      if (st.year && Array.isArray(st.items) && !roundsByYear[st.year]) {
        roundsByYear[st.year] = st.items;
      }
      const has2026 = Array.isArray(roundsByYear["2026"]) && roundsByYear["2026"].length > 0;
      const has2027 = Array.isArray(roundsByYear["2027"]) && roundsByYear["2027"].length > 0;
      const scope =
        has2026 && has2027
          ? this.shareRankScope || "all"
          : has2027
          ? "2027"
          : "2026";
      const yearsToCount =
        scope === "all"
          ? ["2026", "2027"].filter((y) => Array.isArray(roundsByYear[y]))
          : [scope].filter((y) => Array.isArray(roundsByYear[y]));

      const sessResps = (themeResponses || []).filter((r) => r.session_id === session.id);
      const histByStep = {};
      (Array.isArray(st.roundHistory) ? st.roundHistory : []).forEach((h) => {
        if (h && h.stepKey) histByStep[h.stepKey] = h;
      });
      const mindReaders = new Set(
        (badgesAwarded || [])
          .filter((b) => b.badge_code === "mile_mindreader")
          .map((b) => b.player_id)
      );

      const stats = (session.participants || []).map((pid) => {
        const pl = playerMap[pid] || { id: pid, name: pid };
        let ownerHits = 0;
        let factHits = 0;
        let doubleKills = 0;
        let questionsGuessed = 0;

        yearsToCount.forEach((yr) => {
          (roundsByYear[yr] || []).forEach((item, i) => {
            if (!item || item.ownerId === pid) return;
            questionsGuessed += 1;
            const sk = `${yr}_${i}`;
            const frozen = histByStep[sk];
            let ownerPick = "";
            let factPick = -1;
            if (frozen) {
              const fg = (Array.isArray(frozen.guesses) ? frozen.guesses : []).find((g) => g.playerId === pid);
              if (!fg) return;
              ownerPick = fg.ownerPick;
              factPick = fg.factPick;
            } else {
              const r = sessResps.find((x) => x.step_key === sk && x.player_id === pid);
              if (!r || !r.payload) return;
              ownerPick = r.payload.ownerPick;
              factPick = r.payload.factPick;
            }
            const hitOwner = ownerPick === item.ownerId;
            const hitFact = Number(factPick) === Number(item.trueIdx);
            if (hitOwner) ownerHits += 1;
            if (hitFact) factHits += 1;
            if (hitOwner && hitFact) doubleKills += 1;
          });
        });

        const totalHits = ownerHits + factHits;
        const possibleHits = questionsGuessed * 2;
        const accuracyRatio = possibleHits > 0 ? totalHits / possibleHits : 0;
        const accuracyPct = possibleHits > 0 ? Math.round(accuracyRatio * 100) : 0;
        const dkRatio = questionsGuessed > 0 ? doubleKills / questionsGuessed : 0;
        const guessPts = totalHits * 10;
        return {
          pid,
          name: pl.name || pid,
          ownerHits,
          factHits,
          doubleKills,
          questionsGuessed,
          totalHits,
          possibleHits,
          accuracyRatio,
          accuracyPct,
          dkRatio,
          guessPts,
          hasBadge: mindReaders.has(pid),
        };
      });

      // 以「命中率 %」優先排名（同命中率再比雙殺率，確保有填分享卡少猜自己 1 題的玩家 100% 公平，不被未填卡者多猜 1 題壓過！）
      stats.sort((a, b) => {
        if (Math.abs(b.accuracyRatio - a.accuracyRatio) > 1e-9) {
          return b.accuracyRatio - a.accuracyRatio;
        }
        if (Math.abs(b.dkRatio - a.dkRatio) > 1e-9) {
          return b.dkRatio - a.dkRatio;
        }
        return b.guessPts - a.guessPts;
      });

      // 計算並列名次（同命中率＆同雙殺率並列同名次，第 1 名全給皇冠！）
      let curRank = 1;
      stats.forEach((row, i) => {
        if (
          i > 0 &&
          (Math.abs(row.accuracyRatio - stats[i - 1].accuracyRatio) > 1e-9 ||
            Math.abs(row.dkRatio - stats[i - 1].dkRatio) > 1e-9)
        ) {
          curRank = i + 1;
        }
        row.rank = curRank;
      });
      const topScore = stats.length > 0 ? stats[0].totalHits : 0;
      const topChampions = topScore > 0 ? stats.filter((s) => s.rank === 1) : [];

      return `
        <div class="mini-game-box">
          <div style="text-align:center;margin-bottom:10px;">
            <div style="font-size:32px;line-height:1.1;">🕵️‍♂️🔮👑</div>
            <h3 style="color:#fde047;margin:6px 0 3px;">
              ${
                !(has2026 && has2027)
                  ? st.year === "2027"
                    ? `Round 2【${esc(lbB)}】神探中場風雲榜`
                    : `Round 1【${esc(lbA)}】神探中場風雲榜`
                  : "《跨年分享篇》終極讀心神探總排名"
              }
            </h3>
            <div class="muted-xs">依「命中率 %」優先排名（猜中主人 +10 ／ 猜中真實細節 +10；單輪命中率 ≥70% 解鎖讀心神探 +40 PT）</div>
          </div>

          ${
            has2026 && has2027
              ? `<div class="gm-nav" style="justify-content:center;margin-bottom:10px;">
                   <button type="button" class="chip-btn ${scope === "all" ? "active" : ""}" onclick="ThemeGamesUI.shareRankScope='all';PartyApp.render();">🏆 兩輪總合榜</button>
                   <button type="button" class="chip-btn ${scope === "2026" ? "active" : ""}" onclick="ThemeGamesUI.shareRankScope='2026';PartyApp.render();">📘 Round 1 (${esc(lbA)})</button>
                   <button type="button" class="chip-btn ${scope === "2027" ? "active" : ""}" onclick="ThemeGamesUI.shareRankScope='2027';PartyApp.render();">🚀 Round 2 (${esc(lbB)})</button>
                 </div>`
              : ""
          }

          ${
            topChampions.length > 0
              ? `<div class="poll-crown-banner" style="margin-bottom:10px;">
                   <div class="muted-xs" style="color:#fde047;font-weight:800;">👑 最強讀心神探冠軍（${topChampions.length > 1 ? `${topChampions.length} 人並列第 1` : "獨占鰲頭"}）</div>
                   <div class="poll-tied-chips" style="justify-content:center;margin-top:6px;">
                     ${topChampions
                       .map(
                         (c) => `<span class="crown-winner-chip">👑 ${esc(c.name)} (+${c.guessPts} PT・命中 ${c.accuracyPct}%)</span>`
                       )
                       .join("")}
                   </div>
                 </div>`
              : ""
          }

          <div style="display:flex;flex-direction:column;gap:6px;">
            ${stats
              .map((r) => {
                const isChamp = r.rank === 1 && r.guessPts > 0;
                const rankBadge = isChamp
                  ? "👑 #1"
                  : r.rank === 2
                  ? "🥈 #2"
                  : r.rank === 3
                  ? "🥉 #3"
                  : `#${r.rank}`;
                return `
                  <div class="detective-rank-row ${isChamp ? "champ" : ""}">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
                      <span class="det-rank-num">${rankBadge}</span>
                      <div style="min-width:0;flex:1;">
                        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                          <b>${esc(r.name)}</b>
                          ${r.hasBadge ? `<span class="q-tag q-ok">🔮 讀心神探</span>` : ""}
                        </div>
                        <div class="muted-xs">
                          猜中主人 ${r.ownerHits} ｜ 真實細節 ${r.factHits} ｜ 🔥雙殺 ${r.doubleKills} 題（命中率 ${r.accuracyPct}%）
                        </div>
                      </div>
                    </div>
                    <div style="text-align:right;white-space:nowrap;">
                      <div class="gold-text" style="font-size:15px;font-weight:900;">命中 ${r.accuracyPct}%</div>
                      <div class="muted-xs">+${r.guessPts} PT</div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>

          ${
            isHost && !has2027
              ? `<button class="btn btn-gold" style="width:100%;margin-top:14px;" onclick="ThemeGamesUI.startShareRound('${session.id}', '2027')">
                   🚀 繼續進入 Round 2：猜大家的【${esc(lbB)}】！
                 </button>`
              : isHost && !has2026
              ? `<button class="btn btn-gold" style="width:100%;margin-top:14px;" onclick="ThemeGamesUI.startShareRound('${session.id}', '2026')">
                   🚀 補玩 Round 1：猜大家的【${esc(lbA)}】！
                 </button>`
              : isHost
              ? `<button class="btn btn-secondary btn-sm" style="width:100%;margin-top:14px;" onclick="ThemeGamesUI.confirmCloseSession('${session.id}')">
                   🏁 圓滿結束《分享篇》返回主題大廳
                 </button>`
              : ""
          }
        </div>
      `;
    },

    // ==================== 2. 🗳️ 匿名靈魂爆料派對 ====================
    renderPollMinority(session, ctx, isHost, playerMap) {
      const { me, themeResponses, questionBanks } = ctx;
      const banks = questionBanks || window.DEFAULT_QUESTION_BANKS;
      const st = session.state || { subMode: "poll", qIdx: 0, revealed: false };
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);
      const list = banks.pollQuestions || [];
      const qPos = (st.qIdx || 0) % Math.max(1, list.length);
      const qRealIdx = Array.isArray(st.order) && st.order.length === list.length ? st.order[qPos] : qPos;
      const curQ = st.customQ || list[qRealIdx] || { q: "在場誰最會帶氣氛？" };
      const stepKey = `poll_${st.roundSeq || 0}`;
      const resps = (themeResponses || []).filter(
        (r) => r.session_id === session.id && r.step_key === stepKey
      );
      const pollWaitNames = joinedPlayers
        .filter((p) => !resps.some((r) => r.player_id === p.id))
        .map((p) => esc(p.name));
      const myResp = resps.find((r) => r.player_id === me.id);

      return `
        <div class="mini-game-box">
          <div class="ss-top">
            <span class="badge-pill">🗳️ 匿名指認（命中最高票 +15 PT）</span>
            <span class="q-tag ${resps.length >= joinedPlayers.length ? "q-ok" : "q-cheer"}">🗳️ 已投 ${resps.length}/${joinedPlayers.length}</span>
          </div>
          ${
            !st.revealed && pollWaitNames.length > 0
              ? `<div class="part-chips" style="margin-top:6px;">
                   ${pollWaitNames
                     .map((nm) => `<span class="part-chip fun-only" style="padding:2px 8px;"><span>⏳ ${nm}</span></span>`)
                     .join("")}
                 </div>`
              : ""
          }

          <div class="q-title" style="margin:10px 0;">${esc(curQ.q)}</div>

          ${
            !st.revealed
              ? `<div>
                   ${
                     myResp
                       ? `<div class="my-cheer-tag" style="margin-bottom:8px;text-align:center;">
                            ✅ 已投：<b>${esc(playerMap[myResp.payload?.pick]?.name || "夥伴")}</b>（開票前點下方可改票）
                          </div>`
                       : `<div class="muted-xs" style="margin-bottom:6px;">點選 1 位最符合的夥伴（可投自己，開票前可改票）：</div>`
                   }
                   <div class="owner-pick-grid">
                     ${joinedPlayers
                       .map(
                         (p) => `<button class="chip-select ${myResp?.payload?.pick === p.id ? "selected" : ""}" title="${esc(p.name)}" onclick="ThemeGamesUI.submitPollVote('${session.id}','${stepKey}','${p.id}')">
                           ${myResp?.payload?.pick === p.id ? "✅ " : ""}${esc(p.name)}${p.id === me.id ? "（我）" : ""}
                         </button>`
                       )
                       .join("")}
                   </div>
                 </div>`
              : (() => {
                  const frozenPoll = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
                    (h) => h.stepKey === stepKey
                  );
                  return this.renderPollRevealResult(
                    resps,
                    playerMap,
                    frozenPoll ? (Array.isArray(frozenPoll.tally) ? frozenPoll.tally : []) : null
                  );
                })()
          }

          ${
            isHost
              ? `<div class="gm-inline-bar" style="margin-top:14px;">
                  <div class="host-row">
                    ${
                      !st.revealed
                        ? `<button class="btn btn-gold" onclick="ThemeGamesUI.confirmRevealPoll('${session.id}')">📣 截止並開票派分！</button>`
                        : `<button class="btn btn-gold" onclick="ThemeGamesUI.nextPoll('${session.id}')">➡️ 推送下一題</button>`
                    }
                  </div>
                  <details style="margin-top:8px;">
                    <summary class="muted-xs" style="cursor:pointer;">✏️ Host 現場臨時插播一題（剛發生的民宿內梗！）</summary>
                    <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
                      <div class="muted-xs">💡 範例：剛剛誰吃火鍋最認真？／誰昨天最早睡著？</div>
                      <input id="live-custom-q" class="input-dark" placeholder="輸入臨時插播題目…">
                      <button class="btn btn-primary btn-xs" onclick="ThemeGamesUI.pushLiveCustomPoll('${session.id}')">📢 立即插播推送此題</button>
                    </div>
                  </details>
                </div>`
              : ""
          }
        </div>
      `;
    },

    renderPollRevealResult(resps, playerMap, frozenTallyList = null) {
      const tally = {};
      if (Array.isArray(frozenTallyList)) {
        frozenTallyList.forEach((item) => {
          if (item && item.pid && Number(item.cnt) > 0) {
            tally[item.pid] = Number(item.cnt);
          }
        });
      } else {
        resps.forEach((r) => {
          const tid = r.payload?.pick;
          if (!tid) return;
          tally[tid] = (tally[tid] || 0) + 1;
        });
      }
      // 依得票數分組（同票的人合併擺在一起，第 1 高票全員都給 👑 皇冠！）
      const byCount = new Map();
      Object.entries(tally).forEach(([pid, cnt]) => {
        if (!byCount.has(cnt)) byCount.set(cnt, []);
        byCount.get(cnt).push(pid);
      });
      const tiers = [...byCount.entries()]
        .sort((a, b) => b[0] - a[0])
        .slice(0, 3);
      const topVotes = tiers.length ? tiers[0][0] : 0;

      return `
        <div class="reveal-card">
          <div style="font-weight:800;color:#fbbf24;margin-bottom:8px;">📊 匿名票選結果揭曉（不公開誰投誰）：</div>
          ${
            tiers.length === 0
              ? `<div class="muted-sm">本題無人投票</div>`
              : tiers
                  .map(([cnt, pids], tierIdx) => {
                    if (tierIdx === 0) {
                      return `
                        <div class="poll-crown-banner">
                          <div style="font-size:13px;font-weight:800;color:#fde047;margin-bottom:6px;">
                            👑 最高票第 1 名（${cnt} 票${pids.length > 1 ? `・${pids.length} 人並列冠軍！` : ""}）
                          </div>
                          <div class="poll-tied-chips">
                            ${pids
                              .map(
                                (pid) => `<span class="crown-winner-chip">👑 ${esc(playerMap[pid]?.name || pid)}</span>`
                              )
                              .join("")}
                          </div>
                        </div>
                      `;
                    }
                    const medal = tierIdx === 1 ? "🥈 第 2 高票" : "🥉 第 3 高票";
                    return `
                      <div class="poll-tier-row">
                        <span class="muted-xs" style="font-weight:800;min-width:86px;">${medal}（${cnt} 票）</span>
                        <div class="poll-tied-chips">
                          ${pids
                            .map(
                              (pid) => `<span class="part-chip">${esc(playerMap[pid]?.name || pid)}</span>`
                            )
                            .join("")}
                        </div>
                      </div>
                    `;
                  })
                  .join("")
          }
          ${
            topVotes > 0
              ? `<div class="muted-xs" style="margin-top:8px;">🎉 凡投給最高票（${topVotes} 票）得主者，皆已自動入帳 +15 PT！</div>`
              : ""
          }
        </div>
      `;
    },

    // ==================== 3. 📡 心電頻率同步 ====================
    renderWavelength(session, ctx, isHost, playerMap) {
      const { me, themeResponses } = ctx;
      const st = session.state || {};
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);
      if (!st.prompt) {
        return `
          <div class="mini-game-box" style="text-align:center;">
            <p class="muted-sm">已入房 ${joinedPlayers.length} 人，準備測試全場腦波頻率！</p>
            ${
              isHost
                ? `<button class="btn btn-gold" style="margin-top:10px;" onclick="ThemeGamesUI.nextWavelength('${session.id}')">📡 抽出第 1 位發訊員 ＆ 光譜題</button>`
                : ""
            }
          </div>
        `;
      }

      const presenter = playerMap[st.presenterId] || { name: st.presenterId };
      const isPresenter = st.presenterId === me.id;
      const stepKey = `wl_${st.roundSeq || 1}`;
      const fullWlTag = `${session.id}_${stepKey}`;
      if (this._lastWlStepKey !== fullWlTag) {
        this._lastWlStepKey = fullWlTag;
        this.localSliderVal = 50;
        this.editingWlStepKey = "";
      }
      const resps = (themeResponses || []).filter(
        (r) => r.session_id === session.id && r.step_key === stepKey
      );
      const myResp = resps.find((r) => r.player_id === me.id);
      const expectedGuessers = joinedPlayers.filter((p) => p.id !== st.presenterId).length;
      const frozenWlEntry = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
        (h) => h.stepKey === stepKey
      );

      return `
        <div class="mini-game-box">
          <div class="ss-top">
            <span class="badge-pill">🎙️ 本輪發訊員：${esc(presenter.name)}</span>
            <span class="muted-xs">已給分：${resps.filter((r) => r.player_id !== st.presenterId).length}/${expectedGuessers} 人</span>
          </div>

          <div class="spectrum-3col">
            <div class="spec-col spec-low">
              <div class="spec-tag">最小端 0</div>
              <div class="spec-txt">${esc(st.prompt.left)}</div>
            </div>
            <div class="spec-col spec-mid">
              <div class="spec-tag">📡 頻率刻度</div>
              <div class="spec-mid-hint">0 ◀──▶ 100<br>口頭舉例禁講數字</div>
            </div>
            <div class="spec-col spec-high">
              <div class="spec-tag">最大端 100</div>
              <div class="spec-txt">${esc(st.prompt.right)}</div>
            </div>
          </div>

          ${
            isPresenter
              ? `<div class="peek-card revealed" style="margin:10px 0;">
                  <span class="peek-secret">🎯 你的目標刻度是：<b style="font-size:26px;color:#fbbf24;">${st.target}</b>（請口頭講一句話提示大家，禁止講數字！）</span>
                </div>`
              : !st.revealed
              ? myResp && this.editingWlStepKey !== stepKey
                ? `<div class="locked-cheer-msg" style="text-align:center;">
                     <div>✅ 你已鎖定刻度 <b>${myResp.payload.val}</b>！等待全員送出開獎…</div>
                     <button type="button" class="btn btn-ghost btn-xs" style="margin-top:8px;border-color:rgba(251,191,36,0.55);color:#fde047;"
                       onclick="ThemeGamesUI.localSliderVal=${Number.isFinite(Number(myResp.payload.val)) ? Number(myResp.payload.val) : 50};ThemeGamesUI.editingWlStepKey='${stepKey}';PartyApp.render();">
                       ↺ 開獎前修改刻度
                     </button>
                   </div>`
                : `<div class="slider-box">
                    <div style="text-align:center;font-size:24px;font-weight:900;color:#38bdf8;" id="wl-val-label">${this.localSliderVal}</div>
                    <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#94a3b8;margin-bottom:3px;gap:8px;">
                      <span>◀ 0 最小端</span>
                      <span>最大端 100 ▶</span>
                    </div>
                    <input type="range" min="0" max="100" value="${this.localSliderVal}" class="party-slider"
                      oninput="ThemeGamesUI.localSliderVal=Number(this.value);document.getElementById('wl-val-label').textContent=this.value;">
                    <div style="display:flex;gap:8px;margin-top:10px;">
                      ${
                        myResp
                          ? `<button type="button" class="btn btn-ghost btn-sm" onclick="ThemeGamesUI.editingWlStepKey='';PartyApp.render();">取消</button>`
                          : ""
                      }
                      <button class="btn btn-gold" style="flex:1;" onclick="ThemeGamesUI.submitWavelength('${session.id}','${stepKey}')">
                        🎯 ${myResp ? "更新鎖定刻度" : "鎖定我的刻度猜測"}
                      </button>
                    </div>
                  </div>`
              : ""
          }

          ${
            st.revealed
              ? (() => {
                  const guessList = frozenWlEntry
                    ? (Array.isArray(frozenWlEntry.guesses) ? frozenWlEntry.guesses : []).map((g) => ({
                        player_id: g.playerId,
                        payload: { val: g.val },
                        diff: g.diff,
                      }))
                    : resps
                        .filter((r) => r.player_id !== st.presenterId)
                        .map((r) => ({
                          ...r,
                          diff: Math.abs(Number(r.payload.val) - st.target),
                        }))
                        .sort((a, b) => a.diff - b.diff);
                  const bestDiff = guessList.length ? guessList[0].diff : 999;
                  const within18 =
                    st.lastWithin18 !== undefined
                      ? st.lastWithin18
                      : guessList.filter((r) => r.diff <= 18).length;
                  const roomGuessers =
                    st.lastTotalGuessers !== undefined
                      ? st.lastTotalGuessers
                      : Math.max(
                          guessList.length,
                          (session.participants || []).filter((pid) => pid !== st.presenterId).length,
                          1
                        );
                  const hostBonus =
                    st.lastHostBonus !== undefined
                      ? st.lastHostBonus
                      : within18 > 0
                      ? Math.round((50 * within18) / roomGuessers)
                      : 0;
                  return `<div class="reveal-card">
                    <div style="font-size:20px;font-weight:900;color:#fbbf24;">🎯 靶心正解：${st.target}</div>
                    <div class="cb-row-3col" style="margin-top:6px;">
                      <span class="cb-cell-main">🎙️ 發訊員 ${esc(presenter.name)}</span>
                      <span class="cb-block-mid st-cyan">進圈 ${within18}/${roomGuessers}</span>
                      <span class="cb-block-stat ${hostBonus > 0 ? "st-gold" : "st-wait"}">+${hostBonus} PT</span>
                    </div>
                    <div style="margin-top:8px;display:flex;flex-direction:column;gap:5px;">
                      ${guessList
                        .map((r) => {
                          const pts = r.diff <= 4 ? 50 : r.diff <= 10 ? 30 : r.diff <= 18 ? 15 : 0;
                          const isTop = r.diff === bestDiff && pts > 0;
                          const nm = playerMap[r.player_id]?.name || r.player_id;
                          return `<div class="cb-row-3col">
                            <span class="cb-cell-main" title="${esc(nm)}">${isTop ? "👑 " : ""}${esc(nm)}</span>
                            <span class="cb-block-mid">猜 ${r.payload.val} (差${r.diff})</span>
                            <span class="cb-block-stat ${pts > 0 ? "st-gold" : "st-wait"}">+${pts} PT</span>
                          </div>`;
                        })
                        .join("")}
                    </div>
                  </div>`;
                })()
              : ""
          }

          ${
            isHost
              ? `<div class="host-row" style="margin-top:12px;">
                  ${
                    !st.revealed
                      ? `<button class="btn btn-gold" onclick="ThemeGamesUI.confirmRevealWavelength('${session.id}')">📣 開獎結算本輪！</button>`
                      : `<button class="btn btn-gold" onclick="ThemeGamesUI.nextWavelength('${session.id}')">➡️ 下一輪（換下一位發訊員）</button>`
                  }
                </div>`
              : ""
          }
        </div>
      `;
    },

    // ==================== 4. 🕵️ 誰是臥底 ====================
    renderUndercover(session, ctx, isHost, playerMap) {
      const { me, themeResponses, ledger } = ctx;
      const st = session.state || {};
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);

      if (!st.roles) {
        const n = joinedPlayers.length;
        const counts = this.getEffectiveUndercoverCounts(session.id, Math.max(3, n));
        return `
          <div class="mini-game-box" style="text-align:center;">
            <div class="q-title">🕵️ 誰是臥底準備室（已加入 ${n} 人）</div>
            <p class="muted-sm">系統依參賽人數自動配置「平民／臥底／白板」（平民與臥底皆只看到詞語、不知自己身分；白板沒有詞），Host 也能一起抽牌抓鬼！</p>
            <div class="toast-inline" style="margin:10px 0;text-align:left;">
              <div style="font-weight:800;color:#fde047;margin-bottom:4px;">🃏 本場人數配置（目前 ${n} 人）：</div>
              <div class="muted-sm">
                🛡️ 平民：<b>${n >= 3 ? counts.civ : "--"}</b> 人 ｜
                😈 臥底：<b>${n >= 3 ? counts.spy : "--"}</b> 人 ｜
                ⬜ 白板：<b>${n >= 3 ? counts.blank : "--"}</b> 人
              </div>
              ${
                isHost && n >= 3
                  ? `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;align-items:center;">
                       <span class="muted-xs">😈 臥底：
                         <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustUndercoverCounts('${session.id}','spy',-1,${n})">－</button>
                         <b> ${counts.spy} </b>
                         <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustUndercoverCounts('${session.id}','spy',1,${n})">＋</button>
                       </span>
                       <span class="muted-xs">⬜ 白板：
                         <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustUndercoverCounts('${session.id}','blank',-1,${n})">－</button>
                         <b> ${counts.blank} </b>
                         <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustUndercoverCounts('${session.id}','blank',1,${n})">＋</button>
                       </span>
                     </div>`
                  : ""
              }
            </div>
            ${
              isHost
                ? `<button class="btn btn-gold" style="margin-top:6px;width:100%;" ${n < 3 ? "disabled" : ""} onclick="ThemeGamesUI.dealUndercover('${session.id}')">
                    🃏 自動發詞開局（至少 3 人）
                  </button>`
                : ""
            }
          </div>
        `;
      }

      const myRole = st.roles[me.id];
      const aliveIds = st.aliveIds || [];
      const allRoleIds = Object.keys(st.roles || {});
      const eliminatedIds = allRoleIds.filter((id) => !aliveIds.includes(id));
      const amAlive = aliveIds.includes(me.id);
      const stepKey = `uc_vote_${st.gameSeq || 1}_${st.voteRound || 1}`;
      const resps = (themeResponses || []).filter(
        (r) => r.session_id === session.id && r.step_key === stepKey && aliveIds.includes(r.player_id)
      );
      const votedIdSet = new Set(resps.map((r) => r.player_id));
      const myVote = resps.find((r) => r.player_id === me.id);
      const startIdx = Math.max(0, aliveIds.indexOf(st.speakerStartId));
      const speakChain = aliveIds.map((_, i) => aliveIds[(startIdx + i) % aliveIds.length]);
      const spyTotal = allRoleIds.filter((id) => st.roles[id]?.type === "spy").length;
      const blankTotal = allRoleIds.filter((id) => st.roles[id]?.type === "blank").length;
      const curHistory = (st.roundHistory || []).filter((h) => h.gameSeq === (st.gameSeq || 1));

      // g: 遊戲結束時公布全員身分卡片
      let revealIdentitiesHtml = "";
      if (st.gameOver) {
        const roleRank = { spy: 0, blank: 1, civilian: 2 };
        const sortedIds = [...allRoleIds].sort(
          (a, b) => (roleRank[st.roles[a]?.type] ?? 9) - (roleRank[st.roles[b]?.type] ?? 9)
        );
        const ghCur = (Array.isArray(st.gameHistory) ? st.gameHistory : []).find(
          (g) => g.gameSeq === st.gameSeq
        );
        const gameLedgersByPid = {};
        (ledger || [])
          .filter(
            (l) =>
              l.meta?.sessionId === session.id &&
              (l.id?.startsWith(`uc_end_${session.id}_${st.gameSeq}_`) ||
                l.id?.startsWith(`uc_snipe_${session.id}_elim_${st.gameSeq}_`))
          )
          .forEach((l) => {
            gameLedgersByPid[l.player_id] = (gameLedgersByPid[l.player_id] || 0) + (Number(l.delta) || 0);
          });
        const computeUcGainFromState = (pid, rType, aliveFlag) => {
          if (ghCur?.abortedByDelete) return gameLedgersByPid[pid] || 0;
          if (gameLedgersByPid[pid] > 0) return gameLedgersByPid[pid];
          let side = 0;
          if (ghCur?.outcome === "civilian_win" && rType === "civilian") {
            side = aliveFlag ? 40 : 20;
          } else if (ghCur?.outcome === "spy_win" && (rType === "spy" || rType === "blank")) {
            side = rType === "blank" ? (aliveFlag ? 90 : 30) : aliveFlag ? 70 : 35;
          }
          const snipe =
            rType === "civilian"
              ? (Array.isArray(st.pendingSnipes) ? st.pendingSnipes : []).filter(
                  (sn) => sn.voterId === pid
                ).length * 5
              : 0;
          return side + snipe;
        };

        revealIdentitiesHtml = `
          <div class="reveal-card" style="margin-top:10px;text-align:left;">
            <div style="font-size:16px;font-weight:900;color:#fde047;margin-bottom:6px;">🃏 全員身分大公開</div>
            <div class="muted-xs" style="margin-bottom:8px;">
              🛡️ 平民詞：<b style="color:#6ee7b7;">${esc(st.civWord || "")}</b> ｜
              😈 臥底詞：<b style="color:#fda4af;">${esc(st.spyWord || "")}</b>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${sortedIds
                .map((pid) => {
                  const r = st.roles[pid];
                  const pl = playerMap[pid] || { name: pid };
                  const isAlive = aliveIds.includes(pid);
                  const ptGain = computeUcGainFromState(pid, r?.type, isAlive);
                  const roleBadge =
                    r.type === "spy"
                      ? `<span class="q-tag q-lock" style="background:rgba(244,63,94,0.22);color:#fda4af;border-color:rgba(244,63,94,0.5);">😈 臥底</span>`
                      : r.type === "blank"
                      ? `<span class="q-tag q-cheer">⬜ 白板</span>`
                      : `<span class="q-tag q-ok">🛡️ 平民</span>`;
                  return `<div class="history-row" style="font-size:12.5px;gap:8px;align-items:center;">
                    <div style="min-width:0;flex:1;">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <b>${esc(pl.name)}</b>
                        ${roleBadge}
                        <span class="muted-xs">${isAlive ? "✨存活" : "👻出局"}</span>
                      </div>
                      <div class="muted-xs" style="margin-top:2px;">詞語：<b>${r.type === "blank" ? "（無詞）" : esc(r.word)}</b></div>
                    </div>
                    <b class="${ptGain > 0 ? "gold-text" : "muted-xs"}" style="flex-shrink:0;">${ptGain > 0 ? `+${ptGain} PT` : "0 PT"}</b>
                  </div>`;
                })
                .join("")}
            </div>
            ${
              curHistory.length > 0
                ? `<details style="margin-top:10px;">
                     <summary class="muted-xs" style="cursor:pointer;color:#7dd3fc;font-weight:700;">📜 展開本局各輪發言順序 ＆ 投票紀錄（共 ${curHistory.length} 輪）▾</summary>
                     <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
                       ${curHistory
                         .map((h) => {
                           const spk = (h.speakOrder || []).map((id, i) => `${i + 1}.${esc(playerMap[id]?.name || id)}`).join(" ➜ ");
                           const voteLines = (h.votes || [])
                             .map((v) => `${esc(playerMap[v.voterId]?.name || v.voterId)} ➜ ${esc(playerMap[v.targetId]?.name || v.targetId)}`)
                             .join("、");
                           return `<div class="toast-inline" style="font-size:11.5px;line-height:1.55;">
                             <div><b>第 ${h.round} 輪</b>${h.tied ? "（⚖️ 平手重投）" : h.eliminatedId ? `（淘汰：<b>${esc(playerMap[h.eliminatedId]?.name || h.eliminatedId)}</b>）` : ""}</div>
                             <div class="muted-xs">🎙️ 順序：${spk || "--"}</div>
                             <div class="muted-xs">🗳️ 投票：${voteLines || "無人投票"}</div>
                           </div>`;
                         })
                         .join("")}
                     </div>
                   </details>`
                : ""
            }
          </div>
        `;
      }

      return `
        <div class="mini-game-box">
          <div class="uc-config-line muted-xs">
            <span style="white-space:nowrap;">🃏 本局配置：</span>
            <span style="white-space:nowrap;">😈 臥底 <b>${spyTotal}</b> 人</span>
            <span style="white-space:nowrap;">＋ ⬜ 白板 <b>${blankTotal}</b> 人</span>
            <span style="white-space:nowrap;">＋ 🛡️ 平民 <b>${Math.max(0, allRoleIds.length - spyTotal - blankTotal)}</b> 人</span>
          </div>

          ${
            myRole
              ? `<div class="peek-card" onclick="this.classList.toggle('revealed')">
                  <span class="peek-hint">🙈 點擊翻開偷看你的本局秘密詞（看完記得蓋回！）</span>
                  <span class="peek-secret">
                    ${
                      myRole.type === "blank"
                        ? "⬜ 你抽到【白板（沒有詞）】！請仔細聽別人描述跟著混過去！"
                        : `🔑 你的詞語是：<b style="font-size:22px;color:#fbbf24;">${esc(myRole.word)}</b>`
                    }
                  </span>
                </div>`
              : ""
          }

          <!-- f(1): 發言順序 ＋ 投票順序／進度獨立顯示，主持人就算陣亡出局也全程看得到！ -->
          <div class="toast-inline" style="margin:10px 0;background:rgba(15,23,42,0.85);border-color:rgba(251,191,36,0.35);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="muted-xs">🎙️ 第 ${st.voteRound || 1} 輪發言 ＆ 投票順序：</span>
              ${
                !st.gameOver
                  ? `<span class="q-tag ${resps.length >= aliveIds.length ? "q-ok" : "q-cheer"}">🗳️ 已投 ${resps.length}/${aliveIds.length}</span>`
                  : `<span class="q-tag q-ok">🏁 本局結束</span>`
              }
            </div>
            <div style="color:#fde047;font-weight:800;font-size:13px;line-height:1.5;">${speakChain
              .map((id, idx) => {
                const nm = esc(playerMap[id]?.name || id);
                const vMark = st.gameOver ? "" : votedIdSet.has(id) ? "✅" : "⏳";
                return `${idx + 1}.${nm}${vMark}`;
              })
              .join(" ➜ ")}</div>
            ${
              eliminatedIds.length > 0
                ? `<div class="muted-xs" style="margin-top:4px;">👻 已出局：${eliminatedIds.map((id) => esc(playerMap[id]?.name || id)).join("、")}</div>`
                : ""
            }
          </div>

          ${st.lastResultMsg ? `<div class="reveal-card" style="margin-bottom:10px;">${esc(st.lastResultMsg)}</div>` : ""}

          ${revealIdentitiesHtml}

          ${
            !st.gameOver && amAlive
              ? `<div>
                  ${
                    myVote
                      ? `<div class="my-cheer-tag" style="margin-bottom:8px;text-align:center;">
                           ✅ 已投：<b>${esc(playerMap[myVote.payload?.targetId]?.name || "")}</b>（${resps.length}/${aliveIds.length} 已投，開票前可改票）
                         </div>`
                      : `<div class="sub-label">🗳️ 投票指認內鬼（平民正式開票投中臥底／白板 +5 PT）：</div>`
                  }
                  <div class="owner-pick-grid">
                    ${speakChain
                      .filter((id) => id !== me.id)
                      .map(
                        (id) => `<button class="chip-select ${myVote?.payload?.targetId === id ? "selected" : ""}" title="${esc(playerMap[id]?.name || id)}" onclick="ThemeGamesUI.voteUndercover('${session.id}','${stepKey}','${id}')">
                          ${myVote?.payload?.targetId === id ? "✅ " : "🗳️ "}${esc(playerMap[id]?.name || id)}
                        </button>`
                      )
                      .join("")}
                  </div>
                </div>`
              : !st.gameOver && !amAlive && myRole
              ? `<div class="locked-cheer-msg" style="text-align:center;margin-top:8px;">
                   👻 你已出局，請旁觀推理勿透露詞語${isHost ? "（上方仍可查看發言順序與即時投票進度控場）" : ""}
                 </div>`
              : !st.gameOver && !myRole
              ? `<div class="locked-cheer-msg" style="text-align:center;margin-top:8px;">
                   👀 你已加入房間！本局已發牌進行中，請先旁觀推理，下一局重發時會自動幫你配牌！
                 </div>`
              : ""
          }

          ${
            isHost
              ? `<div class="host-row" style="margin-top:12px;">
                  ${
                    !st.gameOver
                      ? `<button class="btn btn-gold" onclick="ThemeGamesUI.confirmTallyUndercover('${session.id}')">⚖️ 截止開票淘汰（${resps.length}/${aliveIds.length} 已投）！</button>`
                      : `<button class="btn btn-gold" onclick="ThemeGamesUI.dealUndercover('${session.id}')">🔄 再來一局（換新詞重發）</button>`
                  }
                </div>`
              : ""
          }
        </div>
      `;
    },

    // ==================== 5. 🏃‍♂️ 1/1 尋找真實小人雙隊攻防戰 ====================
    renderFindFigurine(session, ctx, isHost, playerMap) {
      const { me, themeResponses } = ctx;
      const st = session.state || {};
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);
      const teamA = Array.isArray(st.teamA) ? st.teamA : [];
      const teamB = Array.isArray(st.teamB) ? st.teamB : [];

      if (!st.teamsInitialized && teamA.length === 0 && teamB.length === 0) {
        return `
          <div class="mini-game-box">
            <div class="q-title">🏃‍♂️《實體小人雙隊攻防戰》</div>
            <p class="muted-sm">目前已加入 ${joinedPlayers.length} 人，設定好時間與小人數量後點擊隨機分隊開戰。</p>
            ${
              isHost
                ? `<div class="grid-2-btns" style="margin-top:10px;">
                    <div>
                      <label class="sub-label">⏱️ 找尋時間上限 (分鐘)</label>
                      <input type="number" id="fig-limit-min" class="input-dark" value="15" min="2" max="60">
                    </div>
                    <div>
                      <label class="sub-label">🪆 真實小人數量 (隻)</label>
                      <input type="number" id="fig-total-cnt" class="input-dark" value="5" min="1" max="15">
                    </div>
                  </div>
                  <button class="btn btn-gold" style="width:100%;margin-top:12px;" ${joinedPlayers.length < 2 ? "disabled" : ""} onclick="ThemeGamesUI.initFigurineTeams('${session.id}')">
                    🎲 隨機平分 A / B 兩隊開戰！
                  </button>`
                : `<div class="muted-xs" style="margin-top:8px;">等待 GM 設定搜尋時間並隨機分隊…</div>`
            }
          </div>
        `;
      }

      const half = st.half || 1; // 1: A藏B找, 2: B藏A找, 3: 完賽總結
      if (half === 3) {
        return `
          <div class="reveal-card">
            <h3>🏆 尋找小人・攻防總結算</h3>
            <div class="cb-team-vs" style="margin:10px 0;">
              <div class="cb-team-card team-a">
                <div class="cb-team-head"><span style="color:#7dd3fc;">🅰️ A 隊</span><span class="cb-team-score">${st.resA?.found || 0}/${st.totalCount} 隻</span></div>
                <div class="muted-xs">耗時 ${((st.resA?.elapsedMs || 0) / 1000).toFixed(1)}s</div>
              </div>
              <div class="cb-vs-pill">VS</div>
              <div class="cb-team-card team-b">
                <div class="cb-team-head"><span style="color:#fde047;">🅱️ B 隊</span><span class="cb-team-score">${st.resB?.found || 0}/${st.totalCount} 隻</span></div>
                <div class="muted-xs">耗時 ${((st.resB?.elapsedMs || 0) / 1000).toFixed(1)}s</div>
              </div>
            </div>
            <div style="font-size:17px;font-weight:900;color:#fbbf24;">${esc(st.winnerBanner || "")}</div>
          </div>
        `;
      }

      const hiderTeam = half === 1 ? teamA : teamB;
      const searcherTeam = half === 1 ? teamB : teamA;
      const amSearcher = searcherTeam.includes(me.id);
      const stepPrefix = `fig_h${half}_`;
      const foundResps = (themeResponses || []).filter(
        (r) => r.session_id === session.id && r.step_key.startsWith(stepPrefix)
      );
      const foundMap = {};
      foundResps.forEach((r) => {
        foundMap[r.step_key] = r;
      });

      const limitMs = (st.limitMin || 15) * 60000;
      const elapsedMs = st.searchStartedAt
        ? Math.min(limitMs, Math.max(0, window.PartyDB.serverNowMs - st.searchStartedAt))
        : 0;
      const remainSec = Math.max(0, Math.ceil((limitMs - elapsedMs) / 1000));

      return `
        <div class="mini-game-box">
          <div class="ss-top">
            <span class="badge-pill">${half === 1 ? "上半場：A藏 ➜ B找" : "下半場：B藏 ➜ A找"}</span>
            <span class="gold-text">已尋獲 ${foundResps.length} / ${st.totalCount} 隻</span>
          </div>
          <div class="cb-team-vs">
            <div class="cb-team-card team-a">
              <div class="cb-team-head">
                <span style="color:#7dd3fc;">🅰️ A隊</span>
                <span class="q-tag ${half === 2 ? "q-ok" : "q-muted"}">${half === 1 ? "🙈 藏匿方" : "🔍 搜尋方"}</span>
              </div>
              <div class="cb-team-members">${teamA.map((id) => esc(playerMap[id]?.name)).join(" · ") || "（尚無隊員）"}</div>
            </div>
            <div class="cb-vs-pill">VS</div>
            <div class="cb-team-card team-b">
              <div class="cb-team-head">
                <span style="color:#fde047;">🅱️ B隊</span>
                <span class="q-tag ${half === 1 ? "q-ok" : "q-muted"}">${half === 1 ? "🔍 搜尋方" : "🙈 藏匿方"}</span>
              </div>
              <div class="cb-team-members">${teamB.map((id) => esc(playerMap[id]?.name)).join(" · ") || "（尚無隊員）"}</div>
            </div>
          </div>

          ${
            !st.searchStartedAt
              ? isHost
                ? `<div class="gm-inline-bar" style="margin-top:10px;text-align:left;">
                    <div class="sub-label">👑 Host (GM) 專屬控時面板（一般玩家看不到此設定，只會等待開始）：</div>
                    <div class="grid-2-btns" style="margin-top:6px;">
                      <div>
                        <label class="muted-xs">⏱️ 本半場搜尋時間 (分鐘)</label>
                        <input type="number" id="fig-half-limit-min" class="input-dark" value="${Number(st.limitMin) || 15}" min="1" max="60">
                      </div>
                      <div>
                        <label class="muted-xs">🗺️ 方位提示（選填）</label>
                        <input type="text" id="fig-clue-note" class="input-dark" placeholder="例：客廳x2、餐廳x3" value="${esc(st.clueNote || "")}">
                      </div>
                    </div>
                    <button class="btn btn-gold" style="width:100%;margin-top:10px;" onclick="ThemeGamesUI.startFigurineTimer('${session.id}')">
                      🚀 小人藏好了！啟動搜尋倒數計時器！
                    </button>
                  </div>`
                : `<div class="locked-cheer-msg" style="text-align:center;margin-top:12px;padding:16px 12px;">
                    <div style="font-size:24px;margin-bottom:4px;">⏳</div>
                    <div><b>分隊完成！請依現場指示準備（${half === 1 ? "A隊藏小人、B隊先迴避" : "B隊藏小人、A隊先迴避"}）</b></div>
                    <div class="muted-xs" style="margin-top:4px;">等待 Host (GM) 按下開始後，畫面將自動同步顯示搜尋倒數計時！</div>
                  </div>`
              : `<div>
                  ${
                    foundResps.length >= st.totalCount
                      ? `<div class="reveal-card" style="margin-bottom:8px;padding:10px;border-color:#10b981;">
                           <div style="font-size:16px;font-weight:900;color:#6ee7b7;">🎉 本半場 ${st.totalCount} 隻小人全數尋獲！</div>
                           <div class="muted-xs" style="margin-top:2px;">請 Host 點擊下方結算本半場！</div>
                         </div>`
                      : `<div id="fig-live-timer" class="timer-giant" data-started="${st.searchStartedAt}" data-limit-min="${st.limitMin || 15}">${Math.floor(remainSec / 60)}:${String(remainSec % 60).padStart(2, "0")}</div>
                         <div class="muted-xs" style="text-align:center;margin-bottom:6px;">⏱️ 本半場限時 ${st.limitMin} 分鐘（全場同步倒數中）</div>`
                  }
                  ${st.clueNote ? `<div class="toast-inline">🗺️ 方位提示：${esc(st.clueNote)}</div>` : ""}
                  <div class="fig-slots-grid">
                    ${Array.from({ length: st.totalCount }, (_, i) => i + 1)
                      .map((num) => {
                        const key = `${stepPrefix}${num}`;
                        const fullChkKey = `${session.id}_${key}`;
                        const found = foundMap[key];
                        const isChecked = this.checkedFigKeys.has(fullChkKey);
                        return `<div class="fig-slot ${found ? "found" : ""}">
                          <div><b>🪆 小人 #${num}</b></div>
                          ${
                            found
                              ? `<div class="gold-text" style="font-size:12px;">✅ ${(found.payload.elapsedMs / 1000).toFixed(1)}s 尋獲 (${esc(playerMap[found.player_id]?.name || (found.player_id === "__team__" ? "隊友" : "夥伴"))})</div>
                                 <div class="muted-xs" style="margin-top:2px;">📸 已傳群組相簿打卡</div>`
                              : amSearcher && remainSec > 0
                              ? `<label class="fig-line-chk">
                                   <input type="checkbox" id="fig-chk-${key}" ${isChecked ? "checked" : ""} onchange="ThemeGamesUI.toggleFigLineCheck('${fullChkKey}', this.checked)">
                                   <span>已拍照傳群組相簿</span>
                                 </label>
                                 <button class="btn btn-primary btn-xs" style="margin-top:5px;width:100%;" onclick="ThemeGamesUI.checkInFigurine('${session.id}','${key}')">
                                   ✅ 打卡收繳計時
                                 </button>`
                              : `<span class="muted-xs">尚未尋獲</span>`
                          }
                        </div>`;
                      })
                      .join("")}
                  </div>
                  ${
                    isHost
                      ? `<div class="gm-inline-bar" style="margin-top:12px;">
                          <div class="host-row" style="justify-content:space-between;margin-bottom:8px;">
                            <span class="muted-xs">⏱️ Host 即時調整倒數時間：</span>
                            <div style="display:flex;gap:6px;">
                              <button class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustFigurineTime('${session.id}', -1)">-1 分鐘</button>
                              <button class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustFigurineTime('${session.id}', 1)">+1 分鐘</button>
                              <button class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.adjustFigurineTime('${session.id}', 3)">+3 分鐘</button>
                            </div>
                          </div>
                          <button class="btn btn-gold" style="width:100%;" onclick="ThemeGamesUI.confirmFinishFigurineHalf('${session.id}')">
                            ${half === 1 ? "⏭️ 結算上半場・進入下半場攻守交換！" : "🏆 結算上下半場總勝負並派發獎勵！"}
                          </button>
                        </div>`
                      : ""
                  }
                </div>`
          }
        </div>
      `;
    },

    // ==================== 6. 🏓 實體六關紅藍雙隊大對抗 ====================
    renderPhysical6(session, ctx, isHost, playerMap) {
      const st = session.state || {};
      const joinedPlayers = (session.participants || []).map((id) => playerMap[id]).filter(Boolean);
      const redTeam = Array.isArray(st.redTeam) ? st.redTeam : [];
      const blueTeam = Array.isArray(st.blueTeam) ? st.blueTeam : [];

      if (!st.teamsInitialized && redTeam.length === 0 && blueTeam.length === 0) {
        return `
          <div class="mini-game-box" style="text-align:center;">
            <div class="q-title">🏓《實體六關・紅藍雙隊大對抗》</div>
            <p class="muted-sm">已加入 ${joinedPlayers.length} 人。隨機平均分紅藍兩隊，共 6 關分開計分，每贏一關全隊隊員立刻 +30 PT！</p>
            ${
              isHost
                ? `<button class="btn btn-gold" style="margin-top:12px;" ${joinedPlayers.length < 2 ? "disabled" : ""} onclick="ThemeGamesUI.initPhysicalTeams('${session.id}')">
                    🎲 隨機平均分紅隊 vs 藍隊！
                  </button>`
                : ""
            }
          </div>
        `;
      }

      const stageWinners = st.stageWinners || {};
      const redWins = Object.values(stageWinners).filter((w) => w === "red").length;
      const blueWins = Object.values(stageWinners).filter((w) => w === "blue").length;

      return `
        <div class="mini-game-box">
          <div class="cb-team-vs" style="margin-bottom:8px;">
            <div class="cb-team-card team-red">
              <div class="cb-team-head">
                <span style="color:#fda4af;">🔴 紅隊</span>
                <span class="cb-team-score">${redWins} 勝</span>
              </div>
              <div class="cb-team-members">${redTeam.map((id) => esc(playerMap[id]?.name)).join(" · ") || "（尚無隊員）"}</div>
            </div>
            <div class="cb-vs-pill">VS</div>
            <div class="cb-team-card team-blue">
              <div class="cb-team-head">
                <span style="color:#7dd3fc;">🔵 藍隊</span>
                <span class="cb-team-score">${blueWins} 勝</span>
              </div>
              <div class="cb-team-members">${blueTeam.map((id) => esc(playerMap[id]?.name)).join(" · ") || "（尚無隊員）"}</div>
            </div>
          </div>
          ${
            st.doubleRepId
              ? `<div class="muted-xs" style="margin-bottom:8px;color:#fde047;">✨ 奇數平衡代表：<b>${esc(playerMap[st.doubleRepId]?.name)}</b>（代表賽可上場 2 次）</div>`
              : ""
          }

          <div class="stages-list">
            ${PHYSICAL_STAGES.map((sg) => {
              const win = stageWinners[sg.no];
              return `
                <div class="stage-item">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <b>第 ${sg.no} 關｜${esc(sg.title)}</b>
                    <span class="badge-pill">${
                      win === "red" ? "🔴 紅隊勝 (+30)" : win === "blue" ? "🔵 藍隊勝 (+30)" : "待開賽"
                    }</span>
                  </div>
                  <div class="muted-xs" style="margin:4px 0;">🧰 道具：${esc(sg.prop)}</div>
                  <div class="muted-xs stage-rule-txt">${esc(sg.rule)}</div>
                  ${
                    isHost && !win
                      ? `<div class="grid-2-btns" style="margin-top:6px;">
                          <button class="btn btn-rose btn-xs" onclick="ThemeGamesUI.confirmAwardPhysicalStage('${session.id}', ${sg.no}, 'red')">🔴 判定紅隊贏 (+30 PT)</button>
                          <button class="btn btn-cyan btn-xs" onclick="ThemeGamesUI.confirmAwardPhysicalStage('${session.id}', ${sg.no}, 'blue')">🔵 判定藍隊贏 (+30 PT)</button>
                        </div>`
                      : ""
                  }
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    },

    // ==================== 7. 🎆 2027 跨年倒數煙火 ＆ 新年簽到禮 ====================
    renderNyeCheckinStandalone(ctx) {
      return this.renderNyeCheckinCore(ctx, null, ctx.isGmUnlocked);
    },

    renderNyeCheckinSession(session, ctx, isHost) {
      return this.renderNyeCheckinCore(ctx, session, isHost);
    },

    getDynamicNyeTargetMs(ctx) {
      const slots = window.PartyEngine.getNormalizedSlots(ctx.schedule, ctx.globalCfg);
      const giftSlot = slots.find((s) => s.scene === "nye_gift");
      if (giftSlot) {
        // 若時段橫跨午夜 00:00（例如 23:55~00:15），精準取該午夜 00:00；否則取時段開始後 5 分鐘（或不超過結束時間）
        const endDateKey = window.PartyEngine.taipeiParts(giftSlot.endMs).dateKey;
        const midnightMs = window.PartyEngine.parseTaipeiMs(`${endDateKey}T00:00`);
        if (midnightMs >= giftSlot.startMs && midnightMs <= giftSlot.endMs) {
          return midnightMs;
        }
        return Math.min(giftSlot.endMs, giftSlot.startMs + 5 * 60000);
      }
      return window.PartyEngine.parseTaipeiMs("2027-01-01T00:00");
    },

    renderNyeCheckinCore(ctx, session, isHost) {
      const { me, ledger, globalCfg } = ctx;
      const g = { ...window.PARTY_CONFIG.DEFAULTS, ...(globalCfg || {}) };
      const pts = Number(g.nyeGiftPoints) || 50;
      const nowEff = window.PartyEngine.getEffectiveNowMs(g, window.PartyDB.serverNowMs);
      const targetMs =
        (session && session.state && session.state.targetMs) ||
        this.getDynamicNyeTargetMs(ctx);
      const remainMs = targetMs - nowEff;
      const isMidnight = remainMs <= 0;
      const claimedRow = (ledger || []).find((l) => l.id === `nye2027_checkin_${me.id}`);
      const claimed = Boolean(claimedRow);
      const claimedPts = claimedRow ? Number(claimedRow.delta) || pts : pts;

      // 若另一台手機搶先點領取觸發 SSE 重繪導致 #nye-live-timer 提前消失，進入午夜後 60 秒內仍自動觸發一次煙火與鞭炮！
      if (isMidnight && remainMs > -60000 && window.PartyApp?.triggerNyeMidnightFireworksOnce) {
        window.PartyApp.triggerNyeMidnightFireworksOnce(targetMs);
      }

      const secLeft = Math.max(0, Math.ceil(remainMs / 1000));
      return `
        <div class="nye-fireworks-card">
          <div class="firework-sparkle">🎆 ✨ 🎇 🥂 🎆</div>
          <h2 style="color:#fde047;margin:6px 0;">跨年煙火午夜盛典</h2>
          ${
            !isMidnight
              ? `<div id="nye-live-timer" class="timer-giant" style="font-size:44px;" data-target-ms="${targetMs}">${
                  secLeft > 3600
                    ? `倒數 ${Math.floor(secLeft / 3600)}h ${Math.floor((secLeft % 3600) / 60)}m`
                    : `${Math.floor(secLeft / 60)}:${String(secLeft % 60).padStart(2, "0")}`
                }</div>
                 <p class="muted-sm">倒數歸零瞬間（預計 ${esc(window.PartyEngine.formatDateTimeFriendly(targetMs))}），全場手機同步綻放煙火並解鎖新年開運簽到禮！</p>`
              : `<div style="font-size:26px;font-weight:900;color:#fff;margin:8px 0;">🎉 HAPPY NEW YEAR！🎉</div>
                 ${
                   claimed
                     ? `<div style="display:flex;flex-direction:column;align-items:center;gap:10px;">
                          <div class="my-cheer-tag" style="display:inline-block;padding:10px 18px;font-size:16px;">🎉 已領取新年開運簽到禮 +${claimedPts} PT！新年快樂！</div>
                          <button type="button" class="btn btn-secondary btn-xs" onclick="ThemeGamesUI.replayFireworks()">
                            🎆 再放一次跨年煙火＆慶典特效！
                          </button>
                        </div>`
                     : `<button class="btn btn-nyegift" onclick="ThemeGamesUI.claimNyeGift()">
                          🎉 點擊領取新年開運簽到禮 (+${pts} PT)
                        </button>`
                 }`
          }
        </div>
      `;
    },

    // ==================== 主題遊戲 Actions ====================
    async openThemeSession() {
      return window.PartyDB.withLock("open_theme_session", async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        // 先將舊主題房標記結束
        for (const old of ctx.themeSessions || []) {
          if (old.status !== "finished") {
            await window.PartyDB.update("theme_sessions", `id=eq.${encodeURIComponent(old.id)}`, {
              status: "finished",
            });
            window.PartyDB.remove("theme_responses", `session_id=eq.${encodeURIComponent(old.id)}`).catch(() => {});
          }
        }
        const sid = `thm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        let initState = {};
        if (this.selectedThemeToOpen === "nye_checkin") {
          initState = { targetMs: this.getDynamicNyeTargetMs(ctx) };
        } else if (this.selectedThemeToOpen === "poll_minority") {
          const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
          const total = (banks.pollQuestions || []).length;
          initState = {
            subMode: "poll",
            qIdx: 0,
            roundSeq: 0,
            order: total > 0 ? window.PartyEngine.shuffle([...Array(total).keys()]) : [],
            revealed: false,
          };
        }
        await window.PartyDB.upsert("theme_sessions", [
          {
            id: sid,
            theme_type: this.selectedThemeToOpen,
            status: "lobby",
            host_id: ctx.me.id,
            participants: [ctx.me.id],
            state: initState,
          },
        ]);
        // 若當前排程已經在 theme / nye_gift，保持自動排程不覆寫！僅在非主題時段臨時開房才以原子 CAS 切換（絕不蓋掉終局結算鎖）
        const g = { ...window.PARTY_CONFIG.DEFAULTS, ...(ctx.globalCfg || {}) };
        let didSwitchToTheme = false;
        if (
          g.seasonStatus === "active" &&
          ctx.sceneInfo.scene !== "theme" &&
          ctx.sceneInfo.scene !== "nye_gift"
        ) {
          const cfgTx = await window.PartyDB.transactRow("config", "global", (cur) => {
            const curVal = { ...window.PARTY_CONFIG.DEFAULTS, ...((cur && cur.value) || g) };
            if (curVal.seasonStatus === "settled" || curVal.seasonStatus === "settling") return undefined;
            return {
              key: "global",
              value: { ...curVal, sceneOverride: "theme" },
            };
          });
          if (!cfgTx.committed) {
            await window.PartyDB.update("theme_sessions", `id=eq.${encodeURIComponent(sid)}`, {
              status: "finished",
            }).catch(() => {});
            window.PartyApp.toast("🏆 賽季已進入終局頒獎模式，已取消開啟主題房！");
            await window.PartyApp.refreshAll();
            return;
          }
          didSwitchToTheme = true;
        }
        const dynThemes = this.getDynamicThemeList(ctx.globalCfg);
        const thmMeta = dynThemes.find((x) => x.id === this.selectedThemeToOpen);
        window.PartyDB.pushNotifEvent({
          kind: "theme_open",
          actorId: ctx.me.id,
          title: `🎭 主題遊戲已開啟！`,
          body: `【${thmMeta?.name || "全體主題遊戲"}】正在集結中，快點進遊戲舞台參加！`,
          payload: didSwitchToTheme
            ? { action: "open_stage", sessionId: sid, scene: "theme" }
            : { action: "open_stage", sessionId: sid },
          dedupBucket: "themes",
          dedupKey: sid,
        });
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    async joinSession(sessionId) {
      return window.PartyDB.withLock(`join_thm_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
        let joinedNow = false;
        let autoAssignedTeam = "";
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          autoAssignedTeam = "";
          if (!cur || cur.status === "finished") return undefined;
          const set = new Set(cur.participants || []);
          let dirty = false;
          if (!set.has(ctx.me.id)) {
            set.add(ctx.me.id);
            cur.participants = [...set];
            joinedNow = true;
            dirty = true;
          }
          // 遲到者自動補進分隊（小人攻防戰／實體六關），並於六關奇偶變化時自動重算雙打代表！
          const st = cur.state ? { ...cur.state } : {};
          const figReady = st.teamsInitialized || Array.isArray(st.teamA) || Array.isArray(st.teamB);
          const physReady = st.teamsInitialized || Array.isArray(st.redTeam) || Array.isArray(st.blueTeam);
          if (cur.theme_type === "find_figurine" && figReady && (st.half || 1) < 3) {
            const tA = Array.isArray(st.teamA) ? [...st.teamA] : [];
            const tB = Array.isArray(st.teamB) ? [...st.teamB] : [];
            if (!tA.includes(ctx.me.id) && !tB.includes(ctx.me.id)) {
              const pickA = tA.length < tB.length || (tA.length === tB.length && Math.random() < 0.5);
              if (pickA) {
                tA.push(ctx.me.id);
                autoAssignedTeam = "🅰️ A 隊";
              } else {
                tB.push(ctx.me.id);
                autoAssignedTeam = "🅱️ B 隊";
              }
              st.teamA = tA;
              st.teamB = tB;
              st.teamsInitialized = true;
              cur.state = st;
              dirty = true;
            }
          } else if (cur.theme_type === "physical_6stages" && physReady) {
            const rT = Array.isArray(st.redTeam) ? [...st.redTeam] : [];
            const bT = Array.isArray(st.blueTeam) ? [...st.blueTeam] : [];
            if (!rT.includes(ctx.me.id) && !bT.includes(ctx.me.id)) {
              const pickRed = rT.length < bT.length || (rT.length === bT.length && Math.random() < 0.5);
              if (pickRed) {
                rT.push(ctx.me.id);
                autoAssignedTeam = "🔴 紅隊";
              } else {
                bT.push(ctx.me.id);
                autoAssignedTeam = "🔵 藍隊";
              }
              st.redTeam = rT;
              st.blueTeam = bT;
              st.teamsInitialized = true;
              if (rT.length === bT.length) {
                st.doubleRepId = null;
              } else {
                const smaller = rT.length < bT.length ? rT : bT;
                if (!smaller.includes(st.doubleRepId)) {
                  st.doubleRepId = smaller.length > 0 ? window.PartyEngine.shuffle(smaller)[0] : null;
                }
              }
              cur.state = st;
              dirty = true;
            }
          }
          return dirty ? cur : undefined;
        });
        window.PartyFX.haptic("medium");
        if (autoAssignedTeam) {
          window.PartyApp.toast(`✅ 已加入主題房間並自動分入【${autoAssignedTeam}】！`);
        } else if (joinedNow) {
          window.PartyApp.toast("✅ 已加入主題房間！");
        }
        await window.PartyApp.refreshAll();
      });
    },

    confirmCloseSession(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const dynThemes = this.getDynamicThemeList(ctx.globalCfg);
      const meta = dynThemes.find((x) => x.id === s?.theme_type);
      const title = meta ? `【${meta.name}】` : "目前的主題房間";
      window.PartyApp.confirmModal(
        "🚪 結束本場主題遊戲？",
        `確定要結束進行中的${title}嗎？\n結束後全員會返回主題遊戲集合頁（已發放的積分會保留）。`,
        "🚪 確定結束本場",
        () => this.closeSession(sessionId),
        true
      );
    },

    confirmTallyUndercover(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      if (!s || !s.state || s.state.gameOver) return;
      const st = s.state;
      const expectedSeq = st.gameSeq || 1;
      const expectedRound = st.voteRound || 1;
      const aliveIds = st.aliveIds || [];
      const stepKey = `uc_vote_${expectedSeq}_${expectedRound}`;
      const resps = (ctx.themeResponses || []).filter(
        (r) => r.session_id === sessionId && r.step_key === stepKey && aliveIds.includes(r.player_id)
      );
      const missing = Math.max(0, aliveIds.length - resps.length);
      if (missing === 0) {
        this.tallyUndercover(sessionId, expectedSeq, expectedRound);
        return;
      }
      window.PartyApp.confirmModal(
        "⚖️ 尚有人未完成投票",
        `目前只有 ${resps.length} / ${aliveIds.length} 人投完票（還有 ${missing} 人未投）。\n確定要提前截止並開票淘汰嗎？`,
        "⚖️ 確定提前開票",
        () => this.tallyUndercover(sessionId, expectedSeq, expectedRound),
        false
      );
    },

    confirmRevealWavelength(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      if (!s || !s.state || s.state.revealed) return;
      const st = s.state;
      const expectedSeq = st.roundSeq || 1;
      const stepKey = `wl_${expectedSeq}`;
      const expected = (s.participants || []).filter((pid) => pid !== st.presenterId).length;
      const resps = (ctx.themeResponses || []).filter(
        (r) => r.session_id === sessionId && r.step_key === stepKey && r.player_id !== st.presenterId
      );
      const missing = Math.max(0, expected - resps.length);
      if (missing === 0) {
        this.revealWavelength(sessionId, expectedSeq);
        return;
      }
      window.PartyApp.confirmModal(
        "📣 尚有人未送出猜測",
        `目前 ${resps.length} / ${expected} 人已鎖定刻度（還有 ${missing} 人未作答）。\n確定要提前開獎結算本輪嗎？`,
        "📣 確定提前開獎",
        () => this.revealWavelength(sessionId, expectedSeq),
        false
      );
    },

    confirmRevealPoll(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      if (!s || !s.state || s.state.revealed) return;
      const st = s.state;
      const expectedSeq = st.roundSeq || 0;
      const stepKey = `poll_${expectedSeq}`;
      const expected = (s.participants || []).length;
      const resps = (ctx.themeResponses || []).filter(
        (r) => r.session_id === sessionId && r.step_key === stepKey
      );
      const missing = Math.max(0, expected - resps.length);
      if (missing === 0) {
        this.revealPoll(sessionId, expectedSeq);
        return;
      }
      window.PartyApp.confirmModal(
        "📣 尚有人未投票",
        `目前 ${resps.length} / ${expected} 人已投票（還有 ${missing} 人未投）。\n確定要提前截止並開票派分嗎？`,
        "📣 確定提前開票",
        () => this.revealPoll(sessionId, expectedSeq),
        false
      );
    },

    confirmRevealShareItem(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      if (!s || !s.state || s.state.revealed) return;
      const st = s.state;
      const stepKey = `${st.year}_${st.idx || 0}`;
      const expected = (s.participants || []).length;
      const resps = (ctx.themeResponses || []).filter(
        (r) => r.session_id === sessionId && r.step_key === stepKey
      );
      const missing = Math.max(0, expected - resps.length);
      if (missing === 0) {
        this.revealShareItem(sessionId, stepKey);
        return;
      }
      window.PartyApp.confirmModal(
        "📣 尚有人未鎖定答案",
        `目前 ${resps.length} / ${expected} 人已作答（還有 ${missing} 人未鎖定）。\n確定要提前同步公布本題答案嗎？`,
        "📣 確定提前公布",
        () => this.revealShareItem(sessionId, stepKey),
        false
      );
    },

    confirmAwardPhysicalStage(sessionId, stageNo, winnerTeam) {
      const teamLabel = winnerTeam === "red" ? "🔴 紅隊" : "🔵 藍隊";
      window.PartyApp.confirmModal(
        `🏆 判定第 ${stageNo} 關勝負`,
        `確定判定第 ${stageNo} 關由【${teamLabel}】獲勝嗎？\n按確定後將立即發放該隊全員每人 +30 PT！`,
        `✅ 確認 ${teamLabel} 獲勝`,
        () => this.awardPhysicalStage(sessionId, stageNo, winnerTeam),
        false
      );
    },

    confirmFinishFigurineHalf(sessionId) {
      const ctx = window.PartyApp.getContext();
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const half = s?.state?.half || 1;
      const requireTimer = Boolean(s?.state?.searchStartedAt);
      window.PartyApp.confirmModal(
        half === 1 ? "⏭️ 結束上半場？" : "🏆 結算上下半場總勝負？",
        half === 1
          ? "確定要結束上半場並進入下半場攻守交換嗎？"
          : "確定要結束下半場並立即結算雙方成績與派發積分嗎？",
        half === 1 ? "⏭️ 確定換場" : "🏆 確定結算派分",
        () => this.finishFigurineHalf(sessionId, half, { requireTimer }),
        false
      );
    },

    async closeSession(sessionId) {
      await window.PartyDB.update("theme_sessions", `id=eq.${encodeURIComponent(sessionId)}`, {
        status: "finished",
      });
      // 結束主題房後順手清理該房的暫存作答紀錄（結算細節已永久凍存於 roundHistory），替 10GB 免費額度瘦身！
      window.PartyDB.remove("theme_responses", `session_id=eq.${encodeURIComponent(sessionId)}`).catch(() => {});
      await window.PartyApp.refreshAll();
    },

    // --- 分享篇 ---
    async startShareRound(sessionId, year) {
      return window.PartyDB.withLock(`start_share_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const [freshSessions, freshPlayers] = await Promise.all([
          window.PartyDB.select("theme_sessions", `id=eq.${encodeURIComponent(sessionId)}`, {
            forceNetwork: true,
          }),
          window.PartyDB.select("players", "order=joined_at.asc", { forceNetwork: true }),
        ]);
        const s = (freshSessions && freshSessions[0]) || (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!s || s.status === "finished") return;
        const playerList = Array.isArray(freshPlayers) && freshPlayers.length ? freshPlayers : ctx.players || [];
        const field = year === "2026" ? "share_2026" : "share_2027";
        const items = [];
        for (const pid of window.PartyEngine.shuffle(s.participants || [])) {
          const p = playerList.find((x) => x.id === pid);
          const card = p && p[field];
          if (card && card.story && card.trueFact) {
            const fakes = (card.fakeFacts || ["假的細節一", "假的細節二", "假的細節三"]).slice(0, 3);
            const tagged = [
              { text: card.trueFact, isTrue: true },
              ...fakes.map((f) => ({ text: f, isTrue: false })),
            ];
            const mixed = window.PartyEngine.shuffle(tagged);
            items.push({
              ownerId: pid,
              story: card.story,
              options: mixed.map((m) => m.text),
              trueIdx: mixed.findIndex((m) => m.isTrue),
            });
          }
        }
        if (items.length === 0) {
          window.PartyApp.toast("目前入房玩家尚未填寫分享卡！請先至個人主頁填寫。");
          return;
        }
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished") return undefined;
          const prevRounds = (cur.state && cur.state.roundsByYear) || {};
          // 若同一年份已在進行中或已玩過，拒絕覆寫
          if (
            (cur.state?.year === year && Array.isArray(cur.state?.items) && cur.state.items.length > 0) ||
            (Array.isArray(prevRounds[year]) && prevRounds[year].length > 0)
          ) {
            return undefined;
          }
          // 若另一年份正在進行中（尚未播完進入風雲榜），拒絕快速連點跨年蓋掉正在玩的輪次！
          if (
            cur.status === "active" &&
            Array.isArray(cur.state?.items) &&
            cur.state.items.length > 0 &&
            (cur.state.idx || 0) < cur.state.items.length
          ) {
            return undefined;
          }
          const nextRoundsByYear = { ...prevRounds };
          // 僅在切換新年份時把前一年已完賽題組歸檔至 roundsByYear（避免當前年同時存兩份浪費流量！）
          if (cur.state?.year && cur.state.year !== year && Array.isArray(cur.state.items) && cur.state.items.length > 0) {
            nextRoundsByYear[cur.state.year] = cur.state.items;
          }
          const prevShareHist = Array.isArray(cur.state?.roundHistory) ? cur.state.roundHistory : [];
          cur.status = "active";
          cur.state = {
            year,
            items,
            roundsByYear: nextRoundsByYear,
            roundHistory: prevShareHist,
            idx: 0,
            revealed: false,
          };
          return cur;
        });
        if (tx.committed) {
          this.editingShareStepKey = "";
          const archived = tx.snapshot?.state?.roundsByYear || {};
          const otherYr = year === "2026" ? "2027" : "2026";
          this.shareRankScope =
            Array.isArray(archived[otherYr]) && archived[otherYr].length > 0 ? "all" : year;
        }
        await window.PartyApp.refreshAll();
      });
    },

    async submitShareGuess(sessionId, stepKey) {
      return window.PartyDB.withLock(`sub_share_${sessionId}_${stepKey}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
        const ownerPick = this.localShareOwnerPick;
        const factPick = this.localShareFactPick;
        if (!ownerPick || factPick < 0) {
          window.PartyApp.toast("請先點選故事主人與真實細節後再送出喔！");
          return;
        }
        const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        const st = s?.state || {};
        const curStep = `${st.year}_${st.idx || 0}`;
        if (!s || s.status === "finished" || st.revealed || stepKey !== curStep) {
          window.PartyApp.toast("⚠️ 本題已開獎或已切換下一題，無法再送出猜測囉！");
          await window.PartyApp.refreshAll();
          return;
        }
        await window.PartyDB.upsert("theme_responses", [
          {
            id: `${sessionId}_${stepKey}_${ctx.me.id}`,
            session_id: sessionId,
            step_key: stepKey,
            player_id: ctx.me.id,
            payload: {
              ownerPick,
              factPick,
            },
          },
        ]);
        this.editingShareStepKey = "";
        this.localShareOwnerPick = "";
        this.localShareFactPick = -1;
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    async revealShareItem(sessionId, expectedStepKey = null) {
      return window.PartyDB.withLock(`rev_share_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!localS || localS.state?.revealed) return;
        const preSt = localS.state || {};
        const stepKey = `${preSt.year}_${preSt.idx || 0}`;
        if (expectedStepKey && stepKey !== expectedStepKey) {
          await window.PartyApp.refreshAll();
          return;
        }
        const resps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(sessionId)}&step_key=eq.${encodeURIComponent(stepKey)}`,
          { forceNetwork: true }
        );

        let curItem = null;
        let guessLog = [];
        let stSnap = null;
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished" || !cur.state || cur.state.revealed) return undefined;
          const st = { ...cur.state };
          const expectedKey = `${st.year}_${st.idx || 0}`;
          if (expectedKey !== stepKey) return undefined;
          const item = (st.items || [])[st.idx || 0];
          if (!item) return undefined;
          curItem = item;
          guessLog = [];
          for (const r of resps || []) {
            if (r.player_id === item.ownerId) continue;
            let pts = 0;
            if (r.payload?.ownerPick === item.ownerId) pts += 10;
            if (r.payload?.factPick === item.trueIdx) pts += 10;
            guessLog.push({
              playerId: r.player_id,
              ownerPick: r.payload?.ownerPick || "",
              factPick: r.payload?.factPick,
              pts,
            });
          }
          const prevHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          st.roundHistory = [
            ...prevHist.filter((h) => h.stepKey !== stepKey),
            {
              stepKey,
              year: st.year,
              idx: st.idx || 0,
              story: item.story,
              ownerId: item.ownerId,
              trueOption: (item.options || [])[item.trueIdx] || "",
              guesses: guessLog,
            },
          ];
          st.revealed = true;
          cur.state = st;
          stSnap = st;
          return cur;
        });
        if (!tx.committed || !curItem || !stSnap) {
          await window.PartyApp.refreshAll();
          return;
        }

        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey || "2026-12-31";
        const activePlayerIds = new Set((ctx.players || []).map((p) => p.id));
        const ledgerBatch = [];
        if (activePlayerIds.size === 0 || activePlayerIds.has(curItem.ownerId)) {
          ledgerBatch.push({
            id: `share_owner_${sessionId}_${stepKey}_${curItem.ownerId}`,
            player_id: curItem.ownerId,
            delta: 15,
            category: "theme",
            reason: `🌟 分享篇(${stSnap.year})誠意分享獎`,
            day_key: dayKey,
            meta: { sessionId, themeType: "share_2026_2027", stepKey },
          });
        }
        for (const g of guessLog) {
          if (g.pts > 0 && (activePlayerIds.size === 0 || activePlayerIds.has(g.playerId))) {
            ledgerBatch.push({
              id: `share_guess_${sessionId}_${stepKey}_${g.playerId}`,
              player_id: g.playerId,
              delta: g.pts,
              category: "theme",
              reason: `🌟 分享篇(${stSnap.year})猜中獎勵`,
              day_key: dayKey,
              meta: { sessionId, themeType: "share_2026_2027", stepKey },
            });
          }
        }
        if (ledgerBatch.length > 0) {
          await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
        }

        // 若剛剛揭曉的是本輪最後一題，當下立即自動判定【🔮 讀心神探 +40 PT】，避免 Host 直接按「結束本場」漏發！
        if ((stSnap.idx || 0) + 1 >= (stSnap.items || []).length && (stSnap.items || []).length >= 2) {
          await this.evaluateShareMindreader(sessionId, stSnap, tx.snapshot?.participants || [], dayKey);
        }
        window.PartyFX.playTone("win");
        await window.PartyApp.refreshAll();
      });
    },

    async evaluateShareMindreader(sessionId, st, participants, dayKey) {
      if (!st || (st.items || []).length < 2) return;
      const histByStep = {};
      (Array.isArray(st.roundHistory) ? st.roundHistory : []).forEach((h) => {
        if (h && h.stepKey) histByStep[h.stepKey] = h;
      });
      const needFallback = (st.items || []).some((_, i) => !histByStep[`${st.year}_${i}`]);
      const allResps = needFallback
        ? await window.PartyDB.select("theme_responses", `session_id=eq.${encodeURIComponent(sessionId)}`, {
            forceNetwork: true,
          })
        : [];
      const winners = [];
      for (const pid of participants || []) {
        let hits = 0;
        let possible = 0;
        (st.items || []).forEach((item, i) => {
          if (item.ownerId === pid) return;
          possible += 2;
          const sk = `${st.year}_${i}`;
          const frozen = histByStep[sk];
          if (frozen) {
            const fg = (Array.isArray(frozen.guesses) ? frozen.guesses : []).find((g) => g.playerId === pid);
            if (fg) {
              if (fg.ownerPick === item.ownerId) hits += 1;
              if (fg.factPick === item.trueIdx) hits += 1;
            }
          } else {
            const r = allResps.find((x) => x.step_key === sk && x.player_id === pid);
            if (r) {
              if (r.payload.ownerPick === item.ownerId) hits += 1;
              if (r.payload.factPick === item.trueIdx) hits += 1;
            }
          }
        });
        if (possible >= 2 && hits / possible >= 0.7) {
          winners.push({ pid, pct: Math.round((hits / possible) * 100) });
        }
      }
      await Promise.all(
        winners.map((w) =>
          window.PartyEngine.awardBadgeOnce(
            `mile_mindreader_${w.pid}`,
            "mile_mindreader",
            w.pid,
            40,
            "讀心神探",
            `${st.year} 分享篇命中率達 ${w.pct}%`,
            dayKey
          )
        )
      );
    },

    async nextShareItem(sessionId) {
      return window.PartyDB.withLock(`next_share_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        const preYear = localS?.state?.year || "";
        const preIdx = localS?.state ? (localS.state.idx || 0) : null;
        this.editingShareStepKey = "";
        this.localShareOwnerPick = "";
        this.localShareFactPick = -1;
        let finalCheckSnap = null;
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          finalCheckSnap = null;
          if (!cur || cur.status === "finished" || !cur.state || !cur.state.revealed) return undefined;
          if (preYear && cur.state.year !== preYear) return undefined;
          if (preIdx !== null && (cur.state.idx || 0) !== preIdx) return undefined;
          const st = { ...cur.state };
          const nextIdx = (st.idx || 0) + 1;
          if (nextIdx >= (st.items || []).length && (st.items || []).length >= 2) {
            finalCheckSnap = { st: { ...st }, participants: cur.participants || [] };
          }
          st.idx = nextIdx;
          st.revealed = false;
          cur.state = st;
          return cur;
        });
        if (tx.committed && finalCheckSnap) {
          const dayKey = window.PartyApp.getEffectiveDayKey
            ? window.PartyApp.getEffectiveDayKey(ctx)
            : ctx.globalCfg?.activeDayKey || "2026-12-31";
          await this.evaluateShareMindreader(
            sessionId,
            finalCheckSnap.st,
            finalCheckSnap.participants,
            dayKey
          );
        }
        await window.PartyApp.refreshAll();
      });
    },

    // --- 匿名爆料 & 少數決 ---
    async submitPollVote(sessionId, stepKey, pick) {
      const ctx = window.PartyApp.getContext();
      if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const st = s?.state || {};
      const curStep = `poll_${st.roundSeq || 0}`;
      if (!s || s.status === "finished" || st.revealed || stepKey !== curStep) {
        window.PartyApp.toast("⚠️ 本題已開票或已換題，無法再投票囉！");
        await window.PartyApp.refreshAll();
        return;
      }
      await window.PartyDB.upsert("theme_responses", [
        {
          id: `${sessionId}_${stepKey}_${ctx.me.id}`,
          session_id: sessionId,
          step_key: stepKey,
          player_id: ctx.me.id,
          payload: { pick },
        },
      ]);
      window.PartyFX.haptic("medium");
      await window.PartyApp.refreshAll();
    },

    async revealPoll(sessionId, expectedSeq = null) {
      return window.PartyDB.withLock(`rev_poll_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!localS || localS.state?.revealed) return;
        const preSeq = localS.state?.roundSeq || 0;
        if (expectedSeq != null && preSeq !== expectedSeq) {
          await window.PartyApp.refreshAll();
          return;
        }
        const stepKey = `poll_${preSeq}`;
        const resps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(sessionId)}&step_key=eq.${encodeURIComponent(stepKey)}`,
          { forceNetwork: true }
        );
        const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
        const pList = banks.pollQuestions || [];
        const activePlayerIds = new Set((ctx.players || []).map((p) => p.id));
        const validResps = (resps || []).filter(
          (r) => activePlayerIds.size === 0 || activePlayerIds.has(r.player_id)
        );
        const tally = {};
        validResps.forEach((r) => {
          if (r.payload?.pick && (activePlayerIds.size === 0 || activePlayerIds.has(r.payload.pick))) {
            tally[r.payload.pick] = (tally[r.payload.pick] || 0) + 1;
          }
        });
        const sortedTally = Object.entries(tally)
          .sort((a, b) => b[1] - a[1])
          .map(([pid, cnt]) => ({ pid, cnt }));
        const maxV = Math.max(0, ...Object.values(tally));
        const topIds = new Set(
          maxV > 0
            ? Object.entries(tally)
                .filter(([, cnt]) => cnt === maxV)
                .map(([id]) => id)
            : []
        );
        const hitPlayerIds = validResps
          .filter((r) => topIds.has(r.payload?.pick))
          .map((r) => r.player_id);

        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished" || cur.state?.revealed) return undefined;
          const st = { subMode: "poll", qIdx: 0, roundSeq: 0, ...(cur.state || {}) };
          if ((st.roundSeq || 0) !== preSeq) return undefined;
          const qPos = (st.qIdx || 0) % Math.max(1, pList.length);
          const qRealIdx = Array.isArray(st.order) && st.order.length === pList.length ? st.order[qPos] : qPos;
          const curQObj = st.customQ || pList[qRealIdx] || { q: "匿名爆料投票" };
          const prevPollHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          st.roundHistory = [
            ...prevPollHist.filter((h) => h.stepKey !== stepKey),
            {
              stepKey,
              roundSeq: (st.roundSeq || 0) + 1,
              question: curQObj.q || "",
              tally: sortedTally,
              hitPlayerIds,
              totalVotes: validResps.length,
            },
          ];
          st.revealed = true;
          cur.status = "active";
          cur.state = st;
          return cur;
        });
        if (!tx.committed) {
          await window.PartyApp.refreshAll();
          return;
        }

        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey || "2026-12-31";
        if (maxV > 0) {
          const ledgerBatch = [];
          for (const r of validResps) {
            if (topIds.has(r.payload?.pick)) {
              ledgerBatch.push({
                id: `poll_hit_${sessionId}_${stepKey}_${r.player_id}`,
                player_id: r.player_id,
                delta: 15,
                category: "theme",
                reason: "🗳️ 匿名爆料命中全場最高票共識",
                day_key: dayKey,
                meta: { sessionId, themeType: "poll_minority", stepKey },
              });
            }
          }
          if (ledgerBatch.length > 0) {
            await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
          }
        }
        window.PartyFX.playTone("win");
        await window.PartyApp.refreshAll();
      });
    },

    async pushLiveCustomPoll(sessionId) {
      return window.PartyDB.withLock(`custom_poll_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const inp = document.getElementById("live-custom-q");
        const q = inp?.value.trim() || "";
        if (!q) {
          window.PartyApp.toast("請輸入插播題目內容！");
          return;
        }
        if (window.PartyApp.containsObjectionableText?.(q)) {
          window.PartyApp.toast("🚫 插播題目包含不雅或違規字詞，請修改後再發送！");
          return;
        }
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished") return undefined;
          const st = cur.state || { qIdx: 0, roundSeq: 0 };
          const prevPollHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          cur.status = "active";
          cur.state = {
            subMode: "poll",
            qIdx: st.qIdx || 0,
            order: st.order,
            roundSeq: (st.roundSeq || 0) + 1,
            customQ: { q },
            revealed: false,
            roundHistory: prevPollHist,
          };
          return cur;
        });
        if (inp) {
          inp.value = "";
          delete inp.dataset.dirty;
        }
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    async nextPoll(sessionId) {
      return window.PartyDB.withLock(`next_poll_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        const preSeq = localS?.state ? (localS.state.roundSeq ?? -1) : null;
        const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
        const total = (banks.pollQuestions || []).length;
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished") return undefined;
          const st = cur.state || { subMode: "poll", qIdx: -1, roundSeq: -1 };
          if (preSeq !== null && (st.roundSeq ?? -1) !== preSeq) return undefined;
          const prevPollHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          const nextIdx = (st.qIdx ?? -1) + 1;
          let order = Array.isArray(st.order) && st.order.length === total ? st.order : null;
          if (!order || (total > 0 && nextIdx % total === 0)) {
            order = window.PartyEngine.shuffle([...Array(total).keys()]);
            const prevLast =
              Array.isArray(st.order) && st.order.length === total ? st.order[total - 1] : 0;
            if (total > 1 && order[nextIdx % total] === prevLast) {
              order.push(order.shift());
            }
          }
          cur.status = "active";
          cur.state = {
            subMode: "poll",
            qIdx: nextIdx,
            order,
            roundSeq: (st.roundSeq ?? -1) + 1,
            customQ: null,
            revealed: false,
            roundHistory: prevPollHist,
          };
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    // --- Wavelength ---
    async nextWavelength(sessionId) {
      return window.PartyDB.withLock(`next_wl_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        const preSeq = localS?.state ? (localS.state.roundSeq || 0) : null;
        const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
        let tooFew = false;
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          tooFew = false;
          if (!cur || cur.status === "finished") return undefined;
          const st = cur.state || {};
          if (preSeq !== null && (st.roundSeq || 0) !== preSeq) return undefined;
          const prevWlHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          const parts = cur.participants || [];
          if (parts.length < 2) {
            tooFew = true;
            return undefined;
          }
          const nextRound = (st.roundSeq || 0) + 1;
          const prevUsedPresenters = Array.isArray(st.usedPresenterIds) ? st.usedPresenterIds : [];
          const unusedPresenters = parts.filter((id) => !prevUsedPresenters.includes(id));
          let presenterPool = unusedPresenters.length > 0 ? unusedPresenters : parts;
          if (unusedPresenters.length === 0 && parts.length > 1 && st.presenterId) {
            presenterPool = parts.filter((id) => id !== st.presenterId);
          }
          const presenterId = window.PartyEngine.shuffle(presenterPool)[0] || parts[0];
          const nextUsedPresenters =
            unusedPresenters.length > 0 ? [...prevUsedPresenters, presenterId] : [presenterId];

          const allPrompts = banks.wavelengthPrompts || [];
          const prevUsedPrompts = Array.isArray(st.usedPromptIds) ? st.usedPromptIds : [];
          const unusedPrompts = allPrompts.filter((p) => !prevUsedPrompts.includes(p.id || p.left));
          const promptPool = unusedPrompts.length > 0 ? unusedPrompts : allPrompts;
          const prompt = window.PartyEngine.shuffle(promptPool)[0] || { left: "冷門", right: "熱門" };
          const pKey = prompt.id || prompt.left;
          const nextUsedPrompts =
            unusedPrompts.length > 0 ? [...prevUsedPrompts, pKey] : [pKey];
          const target = Math.floor(Math.random() * 91) + 5; // 5 ~ 95

          cur.status = "active";
          cur.state = {
            roundSeq: nextRound,
            presenterId,
            prompt,
            target,
            revealed: false,
            usedPresenterIds: nextUsedPresenters,
            usedPromptIds: nextUsedPrompts,
            roundHistory: prevWlHist,
          };
          return cur;
        });
        if (tooFew) {
          window.PartyApp.toast("📡 至少需要 2 位玩家加入房間才能開始心電頻率同步喔！");
          return;
        }
        this.localSliderVal = 50;
        this.editingWlStepKey = "";
        await window.PartyApp.refreshAll();
      });
    },

    async submitWavelength(sessionId, stepKey) {
      const ctx = window.PartyApp.getContext();
      if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const st = s?.state || {};
      const curStep = `wl_${st.roundSeq || 1}`;
      if (!s || s.status === "finished" || st.revealed || stepKey !== curStep) {
        window.PartyApp.toast("⚠️ 本輪已開獎或已換輪，無法再送出刻度囉！");
        await window.PartyApp.refreshAll();
        return;
      }
      if (st.presenterId === ctx.me.id) {
        window.PartyApp.toast("🎙️ 本輪你是發訊員，不能自己猜刻度喔！");
        return;
      }
      await window.PartyDB.upsert("theme_responses", [
        {
          id: `${sessionId}_${stepKey}_${ctx.me.id}`,
          session_id: sessionId,
          step_key: stepKey,
          player_id: ctx.me.id,
          payload: { val: this.localSliderVal },
        },
      ]);
      this.editingWlStepKey = "";
      window.PartyFX.haptic("medium");
      await window.PartyApp.refreshAll();
    },

    async revealWavelength(sessionId, expectedSeq = null) {
      return window.PartyDB.withLock(`rev_wl_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!localS || !localS.state || localS.state.revealed) return;
        const preSeq = localS.state.roundSeq || 1;
        if (expectedSeq != null && preSeq !== expectedSeq) {
          await window.PartyApp.refreshAll();
          return;
        }
        const stepKey = `wl_${preSeq}`;
        const resps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(sessionId)}&step_key=eq.${encodeURIComponent(stepKey)}`,
          { forceNetwork: true }
        );

        let wlGuesses = [];
        let hostBonus = 0;
        let within18 = 0;
        let totalRoomGuessers = 1;
        let presenterId = "";
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished" || !cur.state || cur.state.revealed || (cur.state.roundSeq || 1) !== preSeq) {
            return undefined;
          }
          const st = { ...cur.state };
          presenterId = st.presenterId;
          const guessers = (resps || []).filter((r) => r.player_id !== st.presenterId);
          totalRoomGuessers = Math.max(
            guessers.length,
            (cur.participants || []).filter((pid) => pid !== st.presenterId).length,
            1
          );
          within18 = 0;
          wlGuesses = [];
          for (const r of guessers) {
            const diff = Math.abs(Number(r.payload.val) - st.target);
            if (diff <= 18) within18 += 1;
            const pts = diff <= 4 ? 50 : diff <= 10 ? 30 : diff <= 18 ? 15 : 0;
            wlGuesses.push({ playerId: r.player_id, val: Number(r.payload.val), diff, pts });
          }
          hostBonus = within18 > 0 ? Math.round((50 * within18) / totalRoomGuessers) : 0;
          st.lastWithin18 = within18;
          st.lastTotalGuessers = totalRoomGuessers;
          st.lastHostBonus = hostBonus;
          const prevWlHist = Array.isArray(st.roundHistory) ? st.roundHistory : [];
          st.roundHistory = [
            ...prevWlHist.filter((h) => h.stepKey !== stepKey),
            {
              stepKey,
              roundSeq: st.roundSeq || 1,
              prompt: st.prompt || {},
              presenterId: st.presenterId,
              target: st.target,
              hostBonus,
              guesses: wlGuesses.sort((a, b) => a.diff - b.diff),
            },
          ];
          st.revealed = true;
          cur.state = st;
          return cur;
        });
        if (!tx.committed) {
          await window.PartyApp.refreshAll();
          return;
        }

        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey || "2026-12-31";
        const activePlayerIds = new Set((ctx.players || []).map((p) => p.id));
        const ledgerBatch = [];
        for (const g of wlGuesses) {
          if (g.pts > 0 && (activePlayerIds.size === 0 || activePlayerIds.has(g.playerId))) {
            ledgerBatch.push({
              id: `wl_guess_${sessionId}_${stepKey}_${g.playerId}`,
              player_id: g.playerId,
              delta: g.pts,
              category: "theme",
              reason: `📡 頻率同步命中靶圈 (誤差 ${g.diff})`,
              day_key: dayKey,
              meta: { sessionId, themeType: "wavelength", stepKey },
            });
          }
        }
        if (hostBonus > 0 && presenterId && (activePlayerIds.size === 0 || activePlayerIds.has(presenterId))) {
          ledgerBatch.push({
            id: `wl_host_${sessionId}_${stepKey}_${presenterId}`,
            player_id: presenterId,
            delta: hostBonus,
            category: "theme",
            reason: `📡 頻率同步發訊員神引導助攻 (${within18}/${totalRoomGuessers}人進得分圈)`,
            day_key: dayKey,
            meta: { sessionId, themeType: "wavelength", stepKey },
          });
        }
        if (ledgerBatch.length > 0) {
          await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
        }
        window.PartyFX.playTone("win");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 誰是臥底 ---
    async dealUndercover(sessionId) {
      return window.PartyDB.withLock(`deal_uc_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        const preSeq = localS?.state ? (localS.state.gameSeq || 0) : null;
        const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
        const allPairs = banks.undercoverPairs || [];
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished") return undefined;
          if (cur.state?.roles && !cur.state?.gameOver) return undefined;
          if (preSeq !== null && (cur.state?.gameSeq || 0) !== preSeq) return undefined;
          const parts = window.PartyEngine.shuffle(cur.participants || []);
          const n = parts.length;
          if (n < 3) return undefined;
          const prevUsedPairs = Array.isArray(cur.state?.usedPairIds) ? cur.state.usedPairIds : [];
          const unusedPairs = allPairs.filter((pr) => !prevUsedPairs.includes(pr.id || pr.civilian));
          const pairPool = unusedPairs.length > 0 ? unusedPairs : allPairs;
          const pair = window.PartyEngine.shuffle(pairPool)[0] || { civilian: "豆漿", spy: "米漿" };
          const pairKey = pair.id || pair.civilian;
          const nextUsedPairs = unusedPairs.length > 0 ? [...prevUsedPairs, pairKey] : [pairKey];
          const flip = Math.random() < 0.5;
          const civWord = flip ? pair.civilian : pair.spy;
          const spyWord = flip ? pair.spy : pair.civilian;

          const counts = this.getEffectiveUndercoverCounts(sessionId, n);
          const spyCount = counts.spy;
          const blankCount = counts.blank;

          const roles = {};
          parts.forEach((pid, idx) => {
            if (idx < spyCount) {
              roles[pid] = { type: "spy", word: spyWord };
            } else if (idx < spyCount + blankCount) {
              roles[pid] = { type: "blank", word: "" };
            } else {
              roles[pid] = { type: "civilian", word: civWord };
            }
          });

          // 🎲 發言順序獨立再次洗牌！徹底杜絕臥底／白板連號排在一起的順序洩漏！
          const shuffledAlive = window.PartyEngine.shuffle([...parts]);
          const nonBlankIds = shuffledAlive.filter((id) => roles[id].type !== "blank");
          const speakerStartId = window.PartyEngine.shuffle(nonBlankIds)[0] || shuffledAlive[0];
          const prevSeq = (cur.state && cur.state.gameSeq) || 0;
          const prevRoundHist = Array.isArray(cur.state?.roundHistory) ? cur.state.roundHistory : [];
          const prevGameHist = Array.isArray(cur.state?.gameHistory) ? cur.state.gameHistory : [];

          cur.status = "active";
          cur.state = {
            gameSeq: prevSeq + 1,
            voteRound: 1,
            roles,
            civWord,
            spyWord,
            aliveIds: shuffledAlive,
            speakerStartId,
            gameOver: false,
            lastResultMsg: "",
            pendingSnipes: [],
            usedPairIds: nextUsedPairs,
            roundHistory: prevRoundHist,
            gameHistory: prevGameHist,
          };
          return cur;
        });
        if (tx.committed) {
          window.PartyFX.playTone("bell");
        }
        await window.PartyApp.refreshAll();
      });
    },

    async voteUndercover(sessionId, stepKey, targetId) {
      const ctx = window.PartyApp.getContext();
      if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const st = s?.state || {};
      const curStep = `uc_vote_${st.gameSeq || 1}_${st.voteRound || 1}`;
      const aliveIds = st.aliveIds || [];
      if (!s || s.status === "finished" || st.gameOver || stepKey !== curStep || !aliveIds.includes(ctx.me.id)) {
        window.PartyApp.toast("⚠️ 本輪已開票或無法投票囉！");
        await window.PartyApp.refreshAll();
        return;
      }
      await window.PartyDB.upsert("theme_responses", [
        {
          id: `${sessionId}_${stepKey}_${ctx.me.id}`,
          session_id: sessionId,
          step_key: stepKey,
          player_id: ctx.me.id,
          payload: { targetId },
        },
      ]);
      window.PartyFX.haptic("medium");
      await window.PartyApp.refreshAll();
    },

    async tallyUndercover(sessionId, expectedSeq = null, expectedRound = null) {
      return window.PartyDB.withLock(`tally_uc_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!localS || !localS.state || localS.state.gameOver) return;
        const preSeq = localS.state.gameSeq || 1;
        const preRound = localS.state.voteRound || 1;
        if ((expectedSeq != null && preSeq !== expectedSeq) || (expectedRound != null && preRound !== expectedRound)) {
          await window.PartyApp.refreshAll();
          return;
        }
        const stepKey = `uc_vote_${preSeq}_${preRound}`;
        const resps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(sessionId)}&step_key=eq.${encodeURIComponent(stepKey)}`,
          { forceNetwork: true }
        );
        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey ||
            window.PartyEngine.taipeiParts(window.PartyDB.serverNowMs).dateKey;
        const playerMap = {};
        (ctx.players || []).forEach((p) => (playerMap[p.id] = p));
        const activePlayerIds = new Set((ctx.players || []).map((p) => p.id));

        let finalOutcome = "";
        let ledgerBatch = [];
        let spyBadgeWinners = [];

        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          finalOutcome = "";
          ledgerBatch = [];
          spyBadgeWinners = [];
          if (
            !cur ||
            cur.status === "finished" ||
            !cur.state ||
            cur.state.gameOver ||
            (cur.state.gameSeq || 1) !== preSeq ||
            (cur.state.voteRound || 1) !== preRound
          ) {
            return undefined;
          }
          const st = { ...cur.state };
          const aliveIdsBefore = [...(st.aliveIds || [])];
          const startIdx = Math.max(0, aliveIdsBefore.indexOf(st.speakerStartId));
          const speakOrder = aliveIdsBefore.map((_, i) => aliveIdsBefore[(startIdx + i) % aliveIdsBefore.length]);
          const aliveSet = new Set(aliveIdsBefore);
          const validResps = (resps || []).filter(
            (r) =>
              aliveSet.has(r.player_id) &&
              r.payload?.targetId &&
              aliveSet.has(r.payload.targetId) &&
              r.player_id !== r.payload.targetId
          );

          const tally = {};
          for (const r of validResps) {
            const tid = r.payload.targetId;
            tally[tid] = (tally[tid] || 0) + 1;
          }

          const roundNum = st.voteRound || 1;
          const roundVotes = validResps.map((r) => ({
            voterId: r.player_id,
            targetId: r.payload.targetId,
          }));
          const tallyList = Object.entries(tally)
            .sort((a, b) => b[1] - a[1])
            .map(([pid, cnt]) => ({ pid, cnt }));

          const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
          if (sorted.length === 0 || (sorted.length > 1 && sorted[0][1] === sorted[1][1])) {
            const topCnt = sorted.length > 0 ? sorted[0][1] : 0;
            const tiedNames = sorted
              .filter((x) => x[1] === topCnt)
              .map((x) => playerMap[x[0]]?.name || x[0])
              .join("、");
            st.roundHistory = [
              ...(Array.isArray(st.roundHistory) ? st.roundHistory : []),
              {
                gameSeq: st.gameSeq || 1,
                round: roundNum,
                stepKey,
                speakOrder,
                votes: roundVotes,
                tally: tallyList,
                tied: true,
                eliminatedId: null,
                snipers: [],
              },
            ];
            st.voteRound = roundNum + 1;
            st.lastResultMsg = tiedNames
              ? `⚖️ 最高票平手（${tiedNames} 各 ${topCnt} 票）！請平票者各補述一句話，重新投票！（平票重投不計識破分）`
              : "⚖️ 尚未有人送出有效投票，請重新投票！";
            cur.state = st;
            return cur;
          }

          // 🕵️ 正式淘汰開票時，先記錄平民識破臥底／白板名單至 pendingSnipes，等本局結束 (gameOver) 揭曉身分時再統一批次入帳（徹底杜絕遊戲中途看帳本破梗！）
          const elimStageKey = `elim_${st.gameSeq || 1}_${aliveSet.size}`;
          const snipers = [];
          const pendingSnipes = Array.isArray(st.pendingSnipes) ? [...st.pendingSnipes] : [];
          for (const r of validResps) {
            const tid = r.payload.targetId;
            const voterRole = st.roles[r.player_id]?.type;
            const targetRole = st.roles[tid]?.type;
            if (voterRole === "civilian" && (targetRole === "spy" || targetRole === "blank")) {
              snipers.push({ voterId: r.player_id, targetId: tid, targetRole });
              pendingSnipes.push({
                id: `uc_snipe_${sessionId}_${elimStageKey}_${r.player_id}`,
                voterId: r.player_id,
                targetId: tid,
                targetRole,
                stepKey,
              });
            }
          }
          st.pendingSnipes = pendingSnipes;

          const outId = sorted[0][0];
          const outName = playerMap[outId]?.name || outId;
          const voteSummaryStr = tallyList
            .map((x) => `${playerMap[x.pid]?.name || x.pid} ${x.cnt}票`)
            .join("、");
          st.roundHistory = [
            ...(Array.isArray(st.roundHistory) ? st.roundHistory : []),
            {
              gameSeq: st.gameSeq || 1,
              round: roundNum,
              stepKey,
              speakOrder,
              votes: roundVotes,
              tally: tallyList,
              tied: false,
              eliminatedId: outId,
              snipers,
            },
          ];

          // 若目前起始發言人被淘汰，平滑移交給發言順序的下一位存活者（不重置回陣列 0 號）
          const nextAlive = aliveIdsBefore.filter((id) => id !== outId);
          if (st.speakerStartId === outId && nextAlive.length > 0) {
            const nextSpeaker =
              speakOrder.find((id) => id !== outId && nextAlive.includes(id)) || nextAlive[0];
            st.speakerStartId = nextSpeaker;
          }
          st.aliveIds = nextAlive;

          const aliveBad = st.aliveIds.filter((id) => st.roles[id]?.type !== "civilian");
          const aliveGood = st.aliveIds.filter((id) => st.roles[id]?.type === "civilian");

          ledgerBatch = [];
          spyBadgeWinners = [];
          finalOutcome = "";

          if (aliveBad.length === 0) {
            finalOutcome = "civilian_win";
            st.gameOver = true;
            st.lastResultMsg = `🎉 ${outName} 出局（票數：${voteSummaryStr}）！所有臥底與白板全滅，【平民陣營獲勝】！（各輪識破 +5 PT 已一併結算入帳）`;
            st.gameHistory = [
              ...(Array.isArray(st.gameHistory) ? st.gameHistory : []).filter((g) => g.gameSeq !== (st.gameSeq || 1)),
              {
                gameSeq: st.gameSeq || 1,
                outcome: "civilian_win",
                civWord: st.civWord,
                spyWord: st.spyWord,
                roles: st.roles,
                aliveIds: [...st.aliveIds],
              },
            ];
            for (const [pid, r] of Object.entries(st.roles)) {
              if (r.type === "civilian" && (activePlayerIds.size === 0 || activePlayerIds.has(pid))) {
                const pts = st.aliveIds.includes(pid) ? 40 : 20;
                ledgerBatch.push({
                  id: `uc_end_${sessionId}_${st.gameSeq}_${pid}`,
                  player_id: pid,
                  delta: pts,
                  category: "theme",
                  reason: `🕵️ 誰是臥底平民獲勝 (${st.aliveIds.includes(pid) ? "存活" : "躺贏"})`,
                  day_key: dayKey,
                  meta: { sessionId, themeType: "undercover", outcome: "civilian_win", gameSeq: st.gameSeq || 1 },
                });
              }
            }
          } else if (aliveBad.length >= aliveGood.length || st.aliveIds.length <= 2) {
            finalOutcome = "spy_win";
            st.gameOver = true;
            st.lastResultMsg = `😈 ${outName} 出局（票數：${voteSummaryStr}）！存活人數達警戒線，【臥底＆白板陣營大獲全勝】！（各輪識破 +5 PT 已一併結算入帳）`;
            st.gameHistory = [
              ...(Array.isArray(st.gameHistory) ? st.gameHistory : []).filter((g) => g.gameSeq !== (st.gameSeq || 1)),
              {
                gameSeq: st.gameSeq || 1,
                outcome: "spy_win",
                civWord: st.civWord,
                spyWord: st.spyWord,
                roles: st.roles,
                aliveIds: [...st.aliveIds],
              },
            ];
            for (const [pid, r] of Object.entries(st.roles)) {
              if (
                (r.type === "spy" || r.type === "blank") &&
                (activePlayerIds.size === 0 || activePlayerIds.has(pid))
              ) {
                const alive = st.aliveIds.includes(pid);
                const pts = r.type === "blank" ? (alive ? 90 : 30) : alive ? 70 : 35;
                ledgerBatch.push({
                  id: `uc_end_${sessionId}_${st.gameSeq}_${pid}`,
                  player_id: pid,
                  delta: pts,
                  category: "theme",
                  reason: `🕵️ 誰是臥底內鬼陣營獲勝 (${r.type === "blank" ? "白板" : "臥底"})`,
                  day_key: dayKey,
                  meta: { sessionId, themeType: "undercover", outcome: "spy_win", gameSeq: st.gameSeq || 1 },
                });
                if (alive) spyBadgeWinners.push(pid);
              }
            }
          } else {
            st.voteRound = roundNum + 1;
            st.lastResultMsg = `📢 ${outName} 被投票淘汰出局（票數：${voteSummaryStr}）！場上仍有內鬼，請繼續下一輪描述與投票！`;
          }

          if (st.gameOver) {
            // 統一批次結算本局各輪累積的平民識破臥底／白板 +5 PT！
            for (const sn of st.pendingSnipes || []) {
              if (activePlayerIds.size === 0 || activePlayerIds.has(sn.voterId)) {
                ledgerBatch.push({
                  id: sn.id,
                  player_id: sn.voterId,
                  delta: 5,
                  category: "theme",
                  reason: `🕵️ 誰是臥底投票精準識破${sn.targetRole === "blank" ? "白板" : "臥底"} (+5 PT)`,
                  day_key: dayKey,
                  meta: { sessionId, themeType: "undercover", stepKey: sn.stepKey, gameSeq: st.gameSeq || 1 },
                });
              }
            }
          }
          cur.state = st;
          return cur;
        });

        if (!tx.committed) {
          await window.PartyApp.refreshAll();
          return;
        }
        if (ledgerBatch.length > 0) {
          await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
        }
        if (spyBadgeWinners.length > 0) {
          await Promise.all(
            spyBadgeWinners.map((pid) =>
              window.PartyEngine.awardBadgeOnce(
                `mile_spy_${pid}`,
                "mile_spy",
                pid,
                40,
                "影帝級臥底",
                "誰是臥底擔任內鬼存活獲勝",
                dayKey
              )
            )
          );
        }
        if (finalOutcome) {
          window.PartyFX.playTone("win");
        }
        await window.PartyApp.refreshAll();
      });
    },

    // --- 1/1 尋找真實小人 ---
    async initFigurineTeams(sessionId) {
      return window.PartyDB.withLock(`init_fig_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const rawLim = Number(document.getElementById("fig-limit-min")?.value);
        const rawCnt = Number(document.getElementById("fig-total-cnt")?.value);
        const limitMin = Math.max(1, Math.min(60, Math.round(Number.isFinite(rawLim) && rawLim > 0 ? rawLim : 15)));
        const totalCount = Math.max(1, Math.min(15, Math.round(Number.isFinite(rawCnt) && rawCnt > 0 ? rawCnt : 5)));
        let tooFew = false;
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          tooFew = false;
          if (!cur || cur.status === "finished" || cur.state?.teamsInitialized) return undefined;
          const parts = cur.participants || [];
          if (parts.length < 2) {
            tooFew = true;
            return undefined;
          }
          const shuffled = window.PartyEngine.shuffle(parts);
          const mid = Math.ceil(shuffled.length / 2);
          cur.status = "active";
          cur.state = {
            teamsInitialized: true,
            limitMin,
            totalCount,
            teamA: shuffled.slice(0, mid),
            teamB: shuffled.slice(mid),
            half: 1,
            searchStartedAt: 0,
            clueNote: "",
          };
          return cur;
        });
        if (tooFew) {
          window.PartyApp.toast("🏃‍♂️ 至少需要 2 位玩家加入房間才能平分 A/B 兩隊喔！");
          return;
        }
        await window.PartyApp.refreshAll();
      });
    },

    async startFigurineTimer(sessionId) {
      return window.PartyDB.withLock(`start_fig_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        const note = document.getElementById("fig-clue-note")?.value.trim() || "";
        if (note && window.PartyApp.containsObjectionableText?.(note)) {
          window.PartyApp.toast("⚠️ 方位提示含不適當字詞，請修改後再開始！");
          return;
        }
        const rawCustom = Number(document.getElementById("fig-half-limit-min")?.value);
        let notHost = false;
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          notHost = false;
          if (!cur || cur.status === "finished" || !cur.state || cur.state.searchStartedAt) return undefined;
          const isHost = cur.host_id === ctx.me?.id || ctx.isGmUnlocked;
          if (!isHost) {
            notHost = true;
            return undefined;
          }
          const fallbackMin = Number(cur.state.limitMin) || 15;
          const chosen = Number.isFinite(rawCustom) && rawCustom > 0 ? rawCustom : fallbackMin;
          const limitMin = Math.max(1, Math.min(60, Math.round(chosen)));
          cur.state = {
            ...cur.state,
            limitMin,
            clueNote: note,
            searchStartedAt: window.PartyDB.serverNowMs,
          };
          return cur;
        });
        if (notHost) {
          window.PartyApp.toast("僅限本場 Host (GM) 可以啟動搜尋計時器喔！");
          return;
        }
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    async adjustFigurineTime(sessionId, deltaMin) {
      return window.PartyDB.withLock(`adj_fig_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        let nextMin = 15;
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          if (!cur || cur.status === "finished" || !cur.state || (cur.state.half || 1) >= 3) return undefined;
          const isHost = cur.host_id === ctx.me?.id || ctx.isGmUnlocked;
          if (!isHost) return undefined;
          nextMin = Math.max(1, Math.min(90, (Number(cur.state.limitMin) || 15) + deltaMin));
          cur.state = { ...cur.state, limitMin: nextMin };
          return cur;
        });
        if (tx.committed) {
          window.PartyApp.toast(`⏱️ 已調整本半場搜尋時間上限為 ${nextMin} 分鐘！`);
        }
        await window.PartyApp.refreshAll();
      });
    },

    async checkInFigurine(sessionId, stepKey) {
      const ctx = window.PartyApp.getContext();
      if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
      const s = (ctx.themeSessions || []).find((x) => x.id === sessionId);
      const st = s?.state || {};
      const half = st.half || 1;
      if (!s || s.status === "finished" || !st.searchStartedAt || half >= 3 || !String(stepKey).startsWith(`fig_h${half}_`)) return;
      const searcherTeam = half === 1 ? (Array.isArray(st.teamB) ? st.teamB : []) : (Array.isArray(st.teamA) ? st.teamA : []);
      if (!searcherTeam.includes(ctx.me.id)) {
        window.PartyApp.toast("🔍 僅限本半場搜尋方隊員可以打卡收繳小人喔！");
        return;
      }
      const limitMs = (Number(st.limitMin) || 15) * 60000;
      const rawElapsed = window.PartyDB.serverNowMs - st.searchStartedAt;
      if (rawElapsed > limitMs + 1500) {
        window.PartyApp.toast("⏰ 本半場搜尋時間已結束，無法再打卡囉！");
        await window.PartyApp.refreshAll();
        return;
      }
      const fullChkKey = `${sessionId}_${stepKey}`;
      const chk = document.getElementById(`fig-chk-${stepKey}`);
      const isChecked = Boolean(chk?.checked) || this.checkedFigKeys.has(fullChkKey);
      if (!isChecked) {
        window.PartyApp.toast("📸 請先拍照傳至派對群組相簿，並勾選「已拍照傳群組相簿」再按打卡！");
        return;
      }
      const elapsedMs = Math.min(limitMs, Math.max(100, rawElapsed));
      await window.PartyDB.upsert(
        "theme_responses",
        [
          {
            id: `${sessionId}_${stepKey}`,
            session_id: sessionId,
            step_key: stepKey,
            player_id: ctx.me.id,
            payload: { elapsedMs, lineAlbumChecked: true },
          },
        ],
        { ignoreDuplicates: true }
      );
      this.checkedFigKeys.delete(fullChkKey);
      window.PartyFX.playTone("win");
      await window.PartyApp.refreshAll();
    },

    async finishFigurineHalf(sessionId, expectedHalf = null, opts = {}) {
      return window.PartyDB.withLock(`fin_fig_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const localS = (ctx.themeSessions || []).find((x) => x.id === sessionId);
        if (!localS || !localS.state || localS.state.half === 3) return;
        const preHalf = localS.state.half || 1;
        if (expectedHalf != null && preHalf !== expectedHalf) {
          await window.PartyApp.refreshAll();
          return;
        }
        const allResps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(sessionId)}`,
          { forceNetwork: true }
        );
        const halfResps = (allResps || []).filter((r) => r.step_key.startsWith(`fig_h${preHalf}_`));
        const found = halfResps.length;

        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey ||
            window.PartyEngine.taipeiParts(window.PartyDB.serverNowMs).dateKey;

        let ledgerBatch = [];
        let badgeWinners = [];
        let finishedMatch = false;

        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          ledgerBatch = [];
          badgeWinners = [];
          finishedMatch = false;
          if (!cur || cur.status === "finished" || !cur.state || (cur.state.half || 1) !== preHalf || cur.state.half === 3) {
            return undefined;
          }
          if (opts && opts.requireTimer && !cur.state.searchStartedAt) {
            return undefined;
          }
          const st = { ...cur.state };
          const teamA = Array.isArray(st.teamA) ? st.teamA : [];
          const teamB = Array.isArray(st.teamB) ? st.teamB : [];
          const maxElapsed = halfResps.reduce(
            (m, r) => Math.max(m, Number(r.payload.elapsedMs) || 0),
            found === 0 ? (Number(st.limitMin) || 15) * 60000 : 0
          );

          if (preHalf === 1) {
            st.resB = { found, elapsedMs: maxElapsed };
            st.half = 2;
            st.searchStartedAt = 0;
            st.clueNote = "";
          } else {
            finishedMatch = true;
            st.resA = { found, elapsedMs: maxElapsed };
            st.half = 3;
            const resB = st.resB || { found: 0, elapsedMs: (Number(st.limitMin) || 15) * 60000 };
            const bothZero = st.resA.found === 0 && resB.found === 0;
            const isExactTie =
              !bothZero && st.resA.found === resB.found && st.resA.elapsedMs === resB.elapsedMs;
            const aWin =
              !bothZero &&
              (st.resA.found > resB.found ||
                (st.resA.found === resB.found && st.resA.elapsedMs < resB.elapsedMs));
            const winTeam = bothZero
              ? []
              : isExactTie
              ? [...teamA, ...teamB]
              : aWin
              ? teamA
              : teamB;
            const loseTeam = bothZero
              ? [...teamA, ...teamB]
              : isExactTie
              ? []
              : aWin
              ? teamB
              : teamA;
            st.winnerBanner = bothZero
              ? "😅 雙隊本場皆未尋獲小人！全員發放完賽參與獎勵 +40 PT！"
              : isExactTie
              ? "👑 雙隊尋獲數與秒數完全並列第 1！全場共同獲勝每人 +100 PT！"
              : `${aWin ? "👑 🅰️ A 隊" : "👑 🅱️ B 隊"} 最快完成搜查獲勝！全隊每人 +100 PT ＆ 解鎖【神探夏洛克】！`;

            ledgerBatch = [];
            badgeWinners = [];
            for (const pid of winTeam) {
              ledgerBatch.push({
                id: `fig_win_${sessionId}_${pid}`,
                player_id: pid,
                delta: 100,
                category: "theme",
                reason: "🏃‍♂️ 尋找真實小人最快獲勝隊伍獎勵",
                day_key: dayKey,
                meta: { sessionId, themeType: "find_figurine", outcome: "win" },
              });
              if (!isExactTie || st.resA.found > 0) {
                badgeWinners.push(pid);
              }
            }
            for (const pid of loseTeam) {
              ledgerBatch.push({
                id: `fig_part_${sessionId}_${pid}`,
                player_id: pid,
                delta: 40,
                category: "theme",
                reason: "🏃‍♂️ 尋找真實小人完賽參與獎勵",
                day_key: dayKey,
                meta: { sessionId, themeType: "find_figurine", outcome: "participate" },
              });
            }
          }
          cur.state = st;
          return cur;
        });

        if (!tx.committed) {
          await window.PartyApp.refreshAll();
          return;
        }
        if (ledgerBatch.length > 0) {
          await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
        }
        if (badgeWinners.length > 0) {
          await Promise.all(
            badgeWinners.map((pid) =>
              window.PartyEngine.awardBadgeOnce(
                `mile_sherlock_${pid}`,
                "mile_sherlock",
                pid,
                40,
                "神探夏洛克",
                "尋找真實小人獲勝隊員",
                dayKey
              )
            )
          );
        }
        if (finishedMatch) window.PartyFX.playTone("win");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 1/2 實體六關 ---
    async initPhysicalTeams(sessionId) {
      return window.PartyDB.withLock(`init_phys_${sessionId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        let tooFew = false;
        await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          tooFew = false;
          if (!cur || cur.status === "finished" || cur.state?.teamsInitialized) return undefined;
          const parts = cur.participants || [];
          if (parts.length < 2) {
            tooFew = true;
            return undefined;
          }
          const shuffled = window.PartyEngine.shuffle(parts);
          const mid = Math.ceil(shuffled.length / 2);
          const redTeam = shuffled.slice(0, mid);
          const blueTeam = shuffled.slice(mid);
          const doubleRepId =
            redTeam.length !== blueTeam.length && blueTeam.length > 0
              ? window.PartyEngine.shuffle(blueTeam)[0]
              : null;
          cur.status = "active";
          cur.state = { teamsInitialized: true, redTeam, blueTeam, doubleRepId, stageWinners: {} };
          return cur;
        });
        if (tooFew) {
          window.PartyApp.toast("🏓 至少需要 2 位玩家加入房間才能平分紅藍兩隊喔！");
          return;
        }
        await window.PartyApp.refreshAll();
      });
    },

    async awardPhysicalStage(sessionId, stageNo, teamColor) {
      return window.PartyDB.withLock(`phys6_${sessionId}_s${stageNo}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        let awardedWinners = null;
        const tx = await window.PartyDB.transactRow("theme_sessions", sessionId, (cur) => {
          awardedWinners = null;
          if (!cur || cur.status === "finished" || !cur.state) return undefined;
          const cleanWinners = {};
          Object.entries(cur.state.stageWinners || {}).forEach(([k, v]) => {
            if (v === "red" || v === "blue") cleanWinners[k] = v;
          });
          const st = { ...cur.state, stageWinners: cleanWinners };
          if (st.stageWinners[stageNo]) return undefined;
          st.stageWinners[stageNo] = teamColor;
          awardedWinners = teamColor === "red"
            ? (Array.isArray(st.redTeam) ? st.redTeam : [])
            : (Array.isArray(st.blueTeam) ? st.blueTeam : []);
          cur.state = st;
          return cur;
        });
        if (!tx.committed || !awardedWinners) {
          await window.PartyApp.refreshAll();
          return;
        }

        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey ||
            window.PartyEngine.taipeiParts(window.PartyDB.serverNowMs).dateKey;
        const stageMeta = PHYSICAL_STAGES.find((x) => x.no === stageNo);
        const ledgerBatch = (awardedWinners || []).map((pid) => ({
          id: `phys6_${sessionId}_s${stageNo}_${pid}`,
          player_id: pid,
          delta: 30,
          category: "theme",
          reason: `🏓 實體對抗第${stageNo}關【${stageMeta?.title || ""}】獲勝`,
          day_key: dayKey,
          meta: { sessionId, themeType: "physical_6stages", stageNo, teamColor },
        }));
        if (ledgerBatch.length > 0) {
          await window.PartyDB.upsert("ledger", ledgerBatch, { ignoreDuplicates: true });
        }

        window.PartyFX.playTone("win");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 2027 跨年煙火簽到禮 ---
    async triggerMockCountdown() {
      return window.PartyDB.withLock("open_theme_session", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensureThemeActionAllowed(ctx)) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const sid = `thm_nye_${Date.now()}`;
        for (const old of ctx.themeSessions || []) {
          if (old.status !== "finished") {
            await window.PartyDB.update("theme_sessions", `id=eq.${encodeURIComponent(old.id)}`, {
              status: "finished",
            });
            window.PartyDB.remove("theme_responses", `session_id=eq.${encodeURIComponent(old.id)}`).catch(() => {});
          }
        }
        await window.PartyDB.upsert("theme_sessions", [
          {
            id: sid,
            theme_type: "nye_checkin",
            status: "active",
            host_id: ctx.me.id,
            participants: (ctx.players || []).map((p) => p.id),
            state: {
              targetMs:
                window.PartyEngine.getEffectiveNowMs(ctx.globalCfg, window.PartyDB.serverNowMs) + 8000,
            },
          },
        ]);
        window.PartyDB.pushNotifEvent({
          kind: "theme_open",
          actorId: ctx.me.id,
          title: "🎆 跨年煙火 8 秒倒數開始！",
          body: "快打開 App 一起倒數看煙火並領取新年簽到禮！",
          payload: { action: "open_stage", sessionId: sid, scene: "theme" },
          dedupBucket: "themes",
          dedupKey: sid,
        });
        await window.PartyApp.refreshAll();
      });
    },

    replayFireworks() {
      window.PartyFX.playFirecrackers();
      window.PartyFX.launchFireworksShow({ celebration: true, durationMs: 3800 });
    },

    async claimNyeGift() {
      return window.PartyDB.withLock("claim_nye_gift", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me) return;
        if (!(await this.isSeasonActiveLive(ctx))) return;
        const g = { ...window.PARTY_CONFIG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (g.seasonStatus === "settled" || g.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算，無法再領取簽到禮！");
          return;
        }
        if (g.nyeGiftEnabled === false) {
          window.PartyApp.toast("🔒 新年開運簽到禮目前未開放！");
          return;
        }
        const effNow = window.PartyEngine.getEffectiveNowMs(g, window.PartyDB.serverNowMs);
        const activeNyeSess = (ctx.themeSessions || []).find(
          (s) => s.status !== "finished" && s.theme_type === "nye_checkin"
        );
        const targetMs =
          (activeNyeSess && activeNyeSess.state && activeNyeSess.state.targetMs) ||
          this.getDynamicNyeTargetMs(ctx);
        if (effNow < targetMs - 500) {
          window.PartyApp.toast("⏳ 還沒到跨年午夜 00:00，倒數歸零即可領取！");
          return;
        }
        const pts = Number(g.nyeGiftPoints) || 50;
        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : g.activeDayKey ||
            window.PartyEngine.taipeiParts(window.PartyDB.serverNowMs).dateKey;
        const inserted = await window.PartyDB.upsert(
          "ledger",
          [
            {
              id: `nye2027_checkin_${ctx.me.id}`,
              player_id: ctx.me.id,
              delta: pts,
              category: "nye_gift",
              reason: `🎉 《${g.eventTitle || "跨年英雄紀元"}》午夜煙火開運簽到禮`,
              day_key: dayKey,
            },
          ],
          { ignoreDuplicates: true }
        );
        if (!inserted || inserted.length === 0) {
          window.PartyApp.toast("🎉 你已經領取過新年開運簽到禮囉！");
          await window.PartyApp.refreshAll();
          return inserted;
        }
        // 播放喜慶音效 ＋ 全螢幕繽紛煙火與慶典特效 ＋ 簽到賀卡！
        window.PartyFX.playFirecrackers();
        window.PartyFX.launchFireworksShow({ celebration: true, durationMs: 4200 });
        if (window.PartyApp.showNyeGiftSplash) {
          window.PartyApp.showNyeGiftSplash(pts, g.eventTitle || "跨年英雄紀元");
        } else {
          window.PartyApp.toast(`🎉 新年快樂！成功領取 +${pts} PT 開運簽到禮！`);
        }
        await window.PartyApp.refreshAll();
        return inserted;
      });
    },
  };

  ThemeGamesUI.THEME_LIST = THEME_LIST;
  ThemeGamesUI.PHYSICAL_STAGES = PHYSICAL_STAGES;
  window.ThemeGamesUI = ThemeGamesUI;
})();
