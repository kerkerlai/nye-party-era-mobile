/**
 * 《跨年英雄紀元》主辦人防劇透管理專區 (gmConsole.js)
 * 專為「身兼玩家的 GM」設計：
 *   - 遮蔽他人分數、秘密大腿名單、臥底底牌與 2026/2027 分享卡答案
 *   - 支援房間指派 (Assign Rooms)、自動排程設定、一鍵延後排程、題庫線上增刪改
 *   - 內建「4 人彩排模擬跨日 08:00 刷新」與「彩排結束一鍵無痕重置」
 */

(function () {
  const CFG = window.PARTY_CONFIG;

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

  const SCENE_OPTIONS = [
    { v: "dining", label: "☕ Rest 休息時段 (禁玩遊戲)" },
    { v: "party", label: "🎲 自由賽桌 (Party)" },
    { v: "happy_hour", label: "🔥 限時加成 (+50%)" },
    { v: "theme", label: "🎪 主題遊戲集合" },
    { v: "nye_gift", label: "🎆 跨年煙火簽到禮" },
    { v: "viewer", label: "🏆 終局結算開獎" },
  ];

  const GMConsole = {
    subTab: "control", // control | audit | players | schedule | banks | rehearsal
    bankCategory: "pollQuestions",
    playersFilter: "all", // all | unfilled | unassigned | untested
    manualTargetIds: new Set(),
    auditFilter: "all", // all | party | theme | mission | gm
    auditPlayerFilter: "",
    pickerState: null, // { idx, field: 'start'|'end', dateKey, hh, mi, chainNext }

    render(ctx) {
      const { isGmUnlocked } = ctx;
      if (!isGmUnlocked) {
        return `
          <div class="section-card" style="text-align:center;padding:28px 18px;">
            <div style="font-size:38px;margin-bottom:8px;">🎛️</div>
            <h3>GM 控場台（主辦人專屬）</h3>
            <p class="muted-sm" style="margin:8px 0 14px;">此區僅限活動主辦人控場使用（目前已為一般玩家視角）。主辦人請輸入密碼解鎖：</p>
            <div style="display:flex;gap:8px;max-width:280px;margin:0 auto;">
              <input type="password" id="gm-pin-input" class="input-dark" placeholder="請輸入主辦人控場密碼" onkeydown="if(event.key==='Enter') GMConsole.unlock()">
              <button class="btn btn-gold" onclick="GMConsole.unlock()">解鎖</button>
            </div>
          </div>
        `;
      }

      return `
        <div class="gm-shell">
          <div class="gm-logout-bar">
            <span>🎛️ <b>GM 控場模式</b></span>
            <button class="btn btn-ghost btn-xs gm-logout-pill" onclick="GMConsole.logoutGm()">🚪 登出 GM</button>
          </div>
          <div class="gm-nav gm-nav-grid">
            ${[
              { id: "control", label: "🎛️ 控場開賽" },
              { id: "audit", label: "💰 發分對帳" },
              { id: "players", label: "🛏️ 分房綠燈" },
              { id: "schedule", label: "⏰ 自動排程" },
              { id: "banks", label: "📝 題庫管理" },
              { id: "rehearsal", label: "🧪 彩排重置" },
            ]
              .map(
                (t) => `<button class="chip-btn ${this.subTab === t.id ? "active" : ""}"
                  onclick="GMConsole.subTab='${t.id}';PartyApp.render();">${t.label}</button>`
              )
              .join("")}
          </div>

          ${
            this.subTab === "control"
              ? this.renderControlTab(ctx)
              : this.subTab === "audit"
              ? this.renderAuditTab(ctx)
              : this.subTab === "players"
              ? this.renderPlayersTab(ctx)
              : this.subTab === "schedule"
              ? this.renderScheduleTab(ctx)
              : this.subTab === "banks"
              ? this.renderBanksTab(ctx)
              : this.renderRehearsalTab(ctx)
          }
        </div>
      `;
    },

    renderControlTab(ctx) {
      const { globalCfg, sceneInfo, players, tables, themeSessions, themeResponses } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const nowEff = window.PartyEngine.getEffectiveNowMs(g, window.PartyDB.serverNowMs);
      const isAuto = !g.sceneOverride || g.sceneOverride === "auto";
      const hhPct = Math.round((Number(g.happyHourBonusRate ?? 0.5) || 0.5) * 100);
      const viewerTimeLabel = sceneInfo.viewerSlot
        ? window.PartyEngine.formatDateTimeFriendly(sceneInfo.viewerSlot.startMs)
        : "排程最終時段";

      // 3 秒全場儀表板統計
      const isSettled = g.seasonStatus === "settled" || g.seasonStatus === "settling";
      const totalPlayers = (players || []).length;
      const filledShareCnt = (players || []).filter(
        (p) => p.share_2026?.story && p.share_2026?.trueFact && p.share_2027?.story && p.share_2027?.trueFact
      ).length;
      const unassignedRoomCnt = (players || []).filter((p) => !p.room).length;
      const activeTableCnt = (tables || []).filter(
        (t) => t.status === "open" || t.status === "playing" || t.status === "settling"
      ).length;
      const stuckTableCnt = isSettled
        ? 0
        : (tables || []).filter(
            (t) =>
              t.status === "settling" ||
              (t.status === "playing" && Boolean(window.PartyGamesUI?.detectPendingAutoSettle?.(t)))
          ).length;
      const activeThemeCnt = (themeSessions || []).filter((s) => s.status !== "finished").length;
      const ugcAlertCnt = (themeResponses || []).filter((r) => r.session_id === "ugc_reports").length;
      const alertTotal = stuckTableCnt + ugcAlertCnt;
      const curSlot = sceneInfo.activeSlot;
      const nextSlot = sceneInfo.nextSlot;
      const nextMinLeft = nextSlot ? Math.max(0, Math.ceil((nextSlot.startMs - nowEff) / 60000)) : 0;
      const nextHint = nextSlot
        ? `下一站 ${nextMinLeft >= 60 ? `${Math.floor(nextMinLeft / 60)}h${nextMinLeft % 60}m` : `${nextMinLeft}分`}後：${nextSlot.title}`
        : "已達最後時段";

      return `
        <div class="section-card">
          <div class="section-title">🚀 3 秒現場控場儀表板</div>
          <div class="gm-cockpit-grid">
            <div class="gm-cockpit-tile">
              <span class="gm-cockpit-label">${isSettled ? "🏆 已終局鎖定" : isAuto ? "⏰ 自動排程" : "🖐️ 手動覆寫"}｜<span class="live-sim-clock">${esc(window.PartyEngine.formatFullClock(nowEff))}</span></span>
              <span class="gm-cockpit-val gold-text">${esc(sceneInfo.shortLabel || sceneInfo.label)}</span>
              <span class="muted-xs" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(curSlot ? curSlot.title : nextHint)}</span>
            </div>
            <div class="gm-cockpit-tile" style="cursor:pointer;" onclick="GMConsole.subTab='players';GMConsole.playersFilter='${filledShareCnt < totalPlayers ? "unfilled" : unassignedRoomCnt > 0 ? "unassigned" : "all"}';PartyApp.render();">
              <span class="gm-cockpit-label">👥 報到 ＆ 準備綠燈 ▸</span>
              <span class="gm-cockpit-val">${totalPlayers} 人｜分享 ${filledShareCnt}/${totalPlayers}</span>
              <span class="muted-xs">${unassignedRoomCnt > 0 ? `🛏️ 尚有 ${unassignedRoomCnt} 人未分房` : "✅ 全員已分房"}</span>
            </div>
            <div class="gm-cockpit-tile">
              <span class="gm-cockpit-label">🎮 進行中房間</span>
              <span class="gm-cockpit-val">賽桌 ${activeTableCnt} ｜ 主題 ${activeThemeCnt}</span>
              <span class="muted-xs" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(nextHint)}</span>
            </div>
            <div class="gm-cockpit-tile ${alertTotal > 0 ? "alert" : ""}" ${ugcAlertCnt > 0 ? `style="cursor:pointer;" onclick="GMConsole.subTab='players';PartyApp.render();"` : ""}>
              <span class="gm-cockpit-label">🛡️ 異常狀態監控</span>
              <span class="gm-cockpit-val" style="color:${alertTotal > 0 ? "#fda4af" : "#6ee7b7"};">${alertTotal > 0 ? `⚠️ ${alertTotal} 件待處理` : "✅ 一切正常"}</span>
              <span class="muted-xs">${stuckTableCnt > 0 ? `卡住桌 ${stuckTableCnt}` : "零卡桌"} ｜ ${ugcAlertCnt > 0 ? `檢舉 ${ugcAlertCnt}` : "零檢舉"}</span>
            </div>
          </div>
          ${(Number(g.timeTravelOffsetMinutes) || 0) !== 0 ? `<div class="toast-inline" style="margin-bottom:10px;color:#fde047;">🧪 時光機 Offset 啟用中（目前為模擬時間，正式開跑前請歸零）</div>` : ""}

          ${
            g.seasonStatus !== "settled"
              ? `<div class="sub-label" style="margin-bottom:6px;">🎛️ 臨時切換場景（突發狀況用，按「回到排程」交還自動控場）：</div>
                <div class="cheer-btn-grid" style="margin-bottom:10px;">
                  ${[
                    { k: "auto", label: isAuto ? "⏰ 自動排程中" : "⏰ 回到排程" },
                    { k: "party", label: "🎲 Party Game" },
                    { k: "dining", label: "☕ Rest 休息" },
                    { k: "theme", label: "🎪 主題遊戲" },
                  ]
                    .map(
                      (m) => `<button class="btn ${(g.sceneOverride || "auto") === m.k ? "btn-gold" : "btn-secondary"} btn-sm ${!isAuto && m.k === "auto" ? "btn-return-auto" : ""}"
                        onclick="GMConsole.setSceneOverride('${m.k}')">${m.label}</button>`
                    )
                    .join("")}
                </div>`
              : `<div class="my-cheer-tag" style="margin-bottom:10px;">🏆 已完成最終結算（Viewer 頒獎典禮模式）</div>`
          }

          ${
            sceneInfo.scene === "theme" || sceneInfo.scene === "nye_gift"
              ? `<button class="btn btn-primary" style="width:100%;margin-bottom:10px;" onclick="PartyApp.switchTab('stage')">
                  🎤 前往「🎮 遊戲舞台」開啟主題房當 Host 一起玩！
                </button>`
              : ""
          }

          ${
            g.seasonStatus !== "settled"
              ? `<div class="sub-label" style="margin-top:6px;">⏱️ 現場聚餐／行程臨時順延（跨年煙火 23:55 不順延）：</div>
                <div class="host-row">
                  <button class="btn btn-secondary btn-xs" onclick="GMConsole.confirmOrShiftSchedule(-15)">⏪ 提前 15 分</button>
                  <button class="btn btn-secondary btn-xs" onclick="GMConsole.confirmOrShiftSchedule(15)">⏩ 順延 +15 分</button>
                  <button class="btn btn-secondary btn-xs" onclick="GMConsole.confirmOrShiftSchedule(30)">⏩ 順延 +30 分</button>
                  <button class="btn btn-ghost btn-xs" onclick="GMConsole.confirmOrShiftSchedule(0, true)">歸零 (${g.scheduleOffsetMinutes || 0}分)</button>
                </div>

                <details data-detail-key="gm-other-scenes" style="margin-top:12px;">
                  <summary class="muted-xs" style="cursor:pointer;color:#94a3b8;font-weight:700;">
                    🛠️ 其他場景（行前倒數保密／限時加成／跨年簽到禮）▾
                  </summary>
                  <div class="cheer-btn-grid" style="margin-top:8px;">
                    ${[
                      { k: "pre_event", label: "⏳ 行前倒數 (保密藏遊戲)" },
                      { k: "happy_hour", label: `🔥 限時加成 (+${hhPct}%)` },
                      { k: "nye_gift", label: "🎆 跨年煙火簽到禮" },
                    ]
                      .map(
                        (m) => `<button class="btn ${(g.sceneOverride || "auto") === m.k ? "btn-gold" : "btn-secondary"} btn-sm"
                          onclick="GMConsole.setSceneOverride('${m.k}')">${m.label}</button>`
                      )
                      .join("")}
                  </div>
                </details>`
              : ""
          }
        </div>

        ${this.renderActiveTablesRescueCard(ctx)}

        <!-- 折疊收攏：行前活動參數、單機鎖、通行碼與民宿設定（免去現場控場誤滑過長！） -->
        <div class="section-card" style="margin-top:14px;">
          <details data-detail-key="gm-params-drawer">
            <summary style="font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;color:#7dd3fc;">
              <span>⚙️ 活動參數、單機鎖、通行碼 ＆ 民宿百寶箱設定</span>
              <span class="rule-hint-pill">展開編輯 ▾</span>
            </summary>
            <div style="margin-top:12px;">
              <div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px dashed rgba(148,163,184,0.2);">
                <div class="sub-label" style="margin-top:0;">📱 角色單機綁定鎖（換機請至「🛏️ 分房綠燈」解綁）：</div>
                <button class="btn ${g.enforceDeviceLock ? "btn-gold" : "btn-secondary"} btn-sm" style="width:100%;" onclick="GMConsole.toggleDeviceLock()">
                  ${g.enforceDeviceLock ? "🔒 單機綁定鎖【已開啟】" : "🧪 彈性測試模式【未鎖定】"}
                </button>
              </div>

              <div style="margin-bottom:8px;">
                <label class="sub-label">🎉 活動主標題（全站動態連動）</label>
                <input type="text" id="cfg-event-title" class="input-dark" value="${esc(g.eventTitle || "跨年英雄紀元")}">
              </div>
              <div class="grid-2-btns" style="margin-bottom:6px;">
                <div>
                  <label class="sub-label">📘 分享卡 A 簡稱</label>
                  <input type="text" id="cfg-share-label-a" class="input-dark" value="${esc(g.shareLabelA || "2026 回顧")}">
                </div>
                <div>
                  <label class="sub-label">🚀 分享卡 B 簡稱</label>
                  <input type="text" id="cfg-share-label-b" class="input-dark" value="${esc(g.shareLabelB || "2027 展望")}">
                </div>
              </div>
              <div style="margin-bottom:6px;">
                <label class="sub-label">📘 分享卡 Part A 完整題目</label>
                <input type="text" id="cfg-share-prompt-a" class="input-dark" value="${esc(g.sharePromptA || "2026 年最值得分享的一件事")}">
              </div>
              <div style="margin-bottom:12px;">
                <label class="sub-label">🚀 分享卡 Part B 完整題目</label>
                <input type="text" id="cfg-share-prompt-b" class="input-dark" value="${esc(g.sharePromptB || "2027 年最想完成的一件事")}">
              </div>

              <div class="grid-2-btns">
                <div>
                  <label class="sub-label">🏆 賽桌勝利基數 (PT/人)</label>
                  <input type="number" id="cfg-play-entry" class="input-dark" value="${g.partyEntryPts}">
                </div>
                <div>
                  <label class="sub-label">📣 免費預測命中分 (PT)</label>
                  <input type="number" id="cfg-cheer-entry" class="input-dark" value="${g.partyCheerPts}">
                </div>
                <div>
                  <label class="sub-label">🎁 報到紀念積分 (PT)</label>
                  <input type="number" id="cfg-init-pts" class="input-dark" value="${g.initialPoints}">
                </div>
                <div>
                  <label class="sub-label">👏 賽桌完賽鼓勵分 (PT)</label>
                  <input type="number" id="cfg-part-pts" class="input-dark" value="${g.partyPartPts ?? 5}">
                </div>
                <div>
                  <label class="sub-label">🎲 同款每日計分上限(次)</label>
                  <input type="number" id="cfg-max-plays" class="input-dark" value="${g.maxScoringPlaysPerGamePerDay}">
                </div>
                <div>
                  <label class="sub-label">📣 同款每日應援上限(次)</label>
                  <input type="number" id="cfg-max-cheers" class="input-dark" value="${g.maxCheersPerGamePerDay}">
                </div>
                <div>
                  <label class="sub-label">🕵️ 隱藏任務單張分數(PT)</label>
                  <input type="number" id="cfg-mission-pts" class="input-dark" value="${g.hiddenMissionPoints}">
                </div>
                <div>
                  <label class="sub-label">🎆 跨年簽到禮分數(PT)</label>
                  <input type="number" id="cfg-nyegift-pts" class="input-dark" value="${g.nyeGiftPoints}">
                </div>
                <div>
                  <label class="sub-label">🔑 玩家登入通行 PIN 碼</label>
                  <input type="text" id="cfg-join-pin" class="input-dark" autocomplete="off" value="${esc(g.partyJoinPin || "1234")}">
                </div>
                <div>
                  <label class="sub-label">👑 GM 後台密碼（防旁窺遮蔽）</label>
                  <input type="password" id="cfg-gm-pin" class="input-dark" autocomplete="new-password" value="" placeholder="留空維持原密碼（欲更改再輸入）">
                </div>
                <div>
                  <label class="sub-label">📶 民宿 Wi-Fi 名稱</label>
                  <input type="text" id="cfg-wifi-ssid" class="input-dark" value="${esc(g.villaInfo?.wifiSsid || "")}">
                </div>
                <div>
                  <label class="sub-label">🔐 民宿 Wi-Fi 密碼</label>
                  <input type="text" id="cfg-wifi-pass" class="input-dark" value="${esc(g.villaInfo?.wifiPass || "")}">
                </div>
              </div>
              <div class="grid-2-btns" style="margin-top:8px;">
                <div>
                  <label class="sub-label">🚪 大門電子鎖密碼</label>
                  <input type="text" id="cfg-door-code" class="input-dark" value="${esc(g.villaInfo?.doorCode || "")}" placeholder="例：1231#">
                </div>
                <div>
                  <label class="sub-label">🗺️ Google Maps 導航網址</label>
                  <input type="text" id="cfg-villa-map" class="input-dark" value="${esc(g.villaInfo?.mapUrl || "")}" placeholder="https://maps.app.goo.gl/...">
                </div>
              </div>
              <div style="margin-top:8px;">
                <label class="sub-label">📍 民宿地址說明</label>
                <input type="text" id="cfg-villa-addr" class="input-dark" value="${esc(g.villaInfo?.address || "")}">
              </div>
              <div style="margin-top:8px;">
                <label class="sub-label">📢 民宿貼心公告提醒（顯示於玩家民宿卡下方）</label>
                <input type="text" id="cfg-villa-notes" class="input-dark" value="${esc(g.villaInfo?.notes || "")}">
              </div>
              <button class="btn btn-primary btn-sm" style="margin-top:12px;width:100%;" onclick="GMConsole.saveGlobalParams()">💾 儲存所有活動參數與民宿資訊</button>
            </div>
          </details>
        </div>

        <!-- 防手殘高風險區：與儲存按鈕完全隔離！ -->
        <div class="section-card" style="margin-top:14px;border-color:rgba(244,63,94,0.45);">
          <details data-detail-key="gm-danger-zone">
            <summary style="font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;color:#fda4af;">
              <span>⚠️ 高風險與終局操作（重抽全員大腿／提前結算）</span>
              <span class="rule-hint-pill">展開 ▾</span>
            </summary>
            <div style="margin-top:12px;display:flex;flex-direction:column;gap:12px;">
              ${
                g.seasonStatus === "settled"
                  ? `<div class="my-cheer-tag">✅ 已完成終局結算並永久鎖定（如需重新測試，請至「🧪 彩排重置」清空彩排資料）</div>`
                  : `<div>
                       <div class="muted-xs" style="margin-bottom:6px;">💡 遲到者登入時系統會自動獨立補抽大腿，<b>無須重抽全員</b>；僅開賽前測試或特殊需求才重抽：</div>
                       <button class="btn btn-secondary btn-sm" style="width:100%;" onclick="GMConsole.confirmLaunchSeason()">
                         🎲 重抽全員大腿配對 ＆ 補齊 ${g.initialPoints ?? 100} PT（${totalPlayers}人）
                       </button>
                     </div>
                     <div style="padding-top:10px;border-top:1px dashed rgba(244,63,94,0.35);">
                       <div class="muted-xs" style="margin-bottom:8px;">🏆 排程將於 <b>${esc(viewerTimeLabel)}</b> 自動執行終局結算；僅需提早開獎時再手動點擊（不可逆）：</div>
                       <button class="btn btn-rose btn-sm" style="width:100%;" onclick="GMConsole.triggerFinalSettlement()">
                         🖐️ 提前手動結算並公開總榜
                       </button>
                     </div>`
              }
            </div>
          </details>
        </div>
      `;
    },

    async updateGlobalConfig(mutatorFn) {
      return window.PartyDB.transactRow("config", "global", (cur) => {
        const base = { ...CFG.DEFAULTS, ...((cur && cur.value) || {}) };
        const nextVal = mutatorFn(base);
        if (nextVal === undefined) return undefined;
        return { key: "global", value: nextVal };
      });
    },

    renderActiveTablesRescueCard(ctx) {
      if (
        ctx.globalCfg?.seasonStatus === "settled" ||
        ctx.globalCfg?.seasonStatus === "settling"
      ) {
        return "";
      }
      const activeTables = (ctx.tables || []).filter(
        (t) => t.status === "open" || t.status === "playing" || t.status === "settling"
      );
      if (activeTables.length === 0) {
        return `
          <div class="section-card" style="margin-top:14px;padding:10px 14px;">
            <div class="muted-xs" style="display:flex;justify-content:space-between;align-items:center;">
              <span>🛠️ <b>進行中賽桌監控與急救</b></span>
              <span class="q-tag q-ok">目前無卡住或進行中的賽桌 ✅</span>
            </div>
          </div>
        `;
      }
      const statusLabel = {
        open: "⏳ 集結中",
        playing: "🔥 對戰中",
        settling: "⚖️ 結算／確認中",
      };
      return `
        <div class="section-card" style="margin-top:14px;border-color:rgba(251,191,36,0.45);">
          <div class="section-title">🛠️ 進行中賽桌監控與一鍵解鎖（${activeTables.length} 桌）</div>
          <p class="muted-xs" style="margin-bottom:8px;">
            若現場有玩家斷線導致賽桌卡在結算或無法解散，GM 可在此一鍵補完結算或強制取消（不扣分並清除該桌應援）。
          </p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${activeTables
              .map((t) => {
                const pendingSettle = Boolean(
                  t.status === "settling" ||
                    t.reward_locked ||
                    window.PartyGamesUI?.detectPendingAutoSettle?.(t)
                );
                const names = (t.participants || []).map((p) => p.name).join("、");
                return `
                  <div class="audit-card" style="padding:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                      <div style="font-weight:800;font-size:13.5px;">🎲 ${esc(t.title || t.game_type)}</div>
                      <span class="q-tag ${pendingSettle ? "q-lock" : "q-cheer"}">${statusLabel[t.status] || esc(t.status)}</span>
                    </div>
                    <div class="muted-xs" style="margin:4px 0 8px;">成員 (${(t.participants || []).length}人)：${esc(names || "—")}</div>
                    <div class="host-row">
                      ${
                        pendingSettle
                          ? `<button class="btn btn-gold btn-xs" onclick="GMConsole.forceRetryTableSettle('${escJsAttr(t.id)}')">🔄 強制補完結算</button>`
                          : ""
                      }
                      <button class="btn btn-rose btn-xs" onclick="GMConsole.confirmForceCancelTable('${escJsAttr(t.id)}')">🚫 強制取消賽桌</button>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    },

    confirmForceCancelTable(tableId) {
      const ctx = window.PartyApp.getContext();
      const tbl = (ctx.tables || []).find((t) => t.id === tableId);
      if (!tbl) return;
      window.PartyApp.confirmModal(
        "🚫 強制取消賽桌",
        `確定要強制取消【${tbl.title || tbl.game_type}】嗎？\n將標記賽桌為已取消並清除該桌所有場邊應援紀錄（不影響已入帳的其他局數）。`,
        "🚫 確定取消賽桌",
        () => this.forceCancelTable(tableId),
        true
      );
    },

    async forceCancelTable(tableId) {
      return window.PartyDB.withLock(`gm_cancel_tbl_${tableId}`, async () => {
        let lockedInFlight = false;
        const srvNow = window.PartyDB.serverNowMs;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          lockedInFlight = false;
          if (!cur || cur.status === "finished" || cur.status === "cancelled") return undefined;
          if (cur.reward_locked) {
            const lockAge = srvNow - (Number(cur.settling_at) || 0);
            if (cur.settling_at && lockAge < 20000) {
              lockedInFlight = true;
              return undefined;
            }
          }
          cur.status = "cancelled";
          cur.settling_at = 0;
          cur.reward_locked = false;
          cur.proposed_winners = null;
          cur.confirmed_by = [];
          return cur;
        });
        if (lockedInFlight) {
          window.PartyApp.toast("⏳ 該賽桌正在寫入結算中，請稍候 20 秒確認結果後再操作！");
          await window.PartyApp.refreshAll();
          return;
        }
        if (!tx.committed) {
          window.PartyApp.toast("ℹ️ 該賽桌已經結算或取消了！");
          await window.PartyApp.refreshAll();
          return;
        }
        const [freshCheers, freshLedger] = await Promise.all([
          window.PartyDB.select("cheers", `table_id=eq.${encodeURIComponent(tableId)}`, {
            forceNetwork: true,
          }).catch(() => []),
          window.PartyDB.select("ledger", "", { forceNetwork: true }).catch(() => []),
        ]);
        for (const c of freshCheers || []) {
          await window.PartyDB.remove("ledger", `id=eq.${encodeURIComponent(`chr_entry_${c.id}`)}`).catch(() => {});
          await window.PartyDB.remove("ledger", `id=eq.${encodeURIComponent(`chr_win_${c.id}`)}`).catch(() => {});
          await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
        }
        // 若先前寫入帳本後才卡死在 settling，強制取消時一併清掉該桌任何已寫入帳本紀錄
        const tableLedgers = (freshLedger || []).filter(
          (l) =>
            l.meta?.tableId === tableId ||
            String(l.id || "").startsWith(`table_win_${tableId}_`) ||
            String(l.id || "").startsWith(`table_part_${tableId}_`) ||
            String(l.id || "").startsWith(`table_tie_${tableId}_`)
        );
        for (const l of tableLedgers) {
          await window.PartyDB.remove("ledger", `id=eq.${encodeURIComponent(l.id)}`).catch(() => {});
        }
        window.PartyDB.remove("theme_responses", `session_id=eq.${encodeURIComponent(tableId)}`).catch(() => {});
        if (window.PartyGamesUI?.activeRoomTableId === tableId) {
          window.PartyGamesUI.activeRoomTableId = null;
          window.PartyGamesUI.stopActiveRoomTimers?.();
          document.getElementById("game-room-overlay")?.classList.add("hidden");
        }
        window.PartyFX.playTone("bell");
        window.PartyApp.toast("✅ 已強制取消該賽桌並清理相關應援與帳本！");
        await window.PartyApp.refreshAll();
      });
    },

    async forceRetryTableSettle(tableId) {
      if (window.PartyGamesUI?.retryStuckSettlement) {
        await window.PartyGamesUI.retryStuckSettlement(tableId, { allowGmUnconfirmed: true });
      }
    },

    formatShortTs(iso) {
      if (!iso) return "";
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return String(iso).slice(0, 16);
      const p = window.PartyEngine.taipeiParts(ms);
      return `${p.mm}/${p.dd} ${p.hh}:${p.mi}`;
    },

    // ==================== 💰 GM 手動發分補償 ＆ 全遊戲勝負對帳 Log ====================
    renderAuditTab(ctx) {
      const { players, ledger, tables, cheers, themeSessions, scoreboard } = ctx;
      const playerMap = {};
      (players || []).forEach((p) => (playerMap[p.id] = p));

      // 整理已歸屬到「賽桌 (tables)」或「主題遊戲 (theme_sessions)」的 ledger ID，避免獨立事件重複列印
      const tableLedgerMap = {};
      const sessionLedgerMap = {};
      const claimedLedgerIds = new Set();

      const allSessions = themeSessions || [];
      (ledger || []).forEach((l) => {
        const tid = l.meta?.tableId;
        if (tid) {
          (tableLedgerMap[tid] = tableLedgerMap[tid] || []).push(l);
          claimedLedgerIds.add(l.id);
          return;
        }
        let sid = l.meta?.sessionId || "";
        if (!sid && l.category === "theme") {
          const hit = allSessions.find((s) => String(l.id || "").includes(s.id));
          if (hit) sid = hit.id;
        }
        if (sid) {
          (sessionLedgerMap[sid] = sessionLedgerMap[sid] || []).push(l);
          claimedLedgerIds.add(l.id);
        }
      });

      // 組裝全遊戲與積分事件統一時間軸 (最新在最上面)
      const events = [];
      const rawPFilter = this.auditPlayerFilter || "";
      const pFilter = rawPFilter && playerMap[rawPFilter] ? rawPFilter : "";
      if (rawPFilter && !pFilter) this.auditPlayerFilter = "";
      const validManualCnt = (players || []).filter((p) => this.manualTargetIds.has(p.id)).length;

      // 1. Party Games 賽桌事件
      if (this.auditFilter === "all" || this.auditFilter === "party") {
        (tables || []).forEach((t) => {
          const tLedgers = tableLedgerMap[t.id] || [];
          const tCheers = (cheers || []).filter((c) => c.table_id === t.id);
          if (pFilter) {
            const inPart = (t.participants || []).some((p) => p.id === pFilter);
            const inCheer = tCheers.some((c) => c.supporter_id === pFilter);
            const inLed = tLedgers.some((l) => l.player_id === pFilter);
            if (!inPart && !inCheer && !inLed) return;
          }
          events.push({
            kind: "party",
            ts: t.updated_at || t.created_at || "",
            html: this.renderPartyAuditCard(t, tLedgers, tCheers, playerMap),
          });
        });
      }

      // 2. Theme Games 主題遊戲場次事件
      if (this.auditFilter === "all" || this.auditFilter === "theme") {
        allSessions.forEach((s) => {
          const sLedgers = sessionLedgerMap[s.id] || [];
          if (pFilter) {
            const inPart = (s.participants || []).includes(pFilter);
            const inLed = sLedgers.some((l) => l.player_id === pFilter);
            if (!inPart && !inLed) return;
          }
          events.push({
            kind: "theme",
            ts: s.updated_at || s.created_at || "",
            html: this.renderThemeAuditCard(s, sLedgers, playerMap),
          });
        });
      }

      // 3. 獨立積分事件（GM 手動發分、隱藏任務、神隊友打卡、自動徽章、跨年簽到禮、早上回血、初始分）
      (ledger || []).forEach((l) => {
        if (claimedLedgerIds.has(l.id)) return;
        if (pFilter && l.player_id !== pFilter) return;
        const isGm = l.category === "gm_adjust";
        if (this.auditFilter === "party" || this.auditFilter === "theme") return;
        if (this.auditFilter === "gm" && !isGm) return;
        if (this.auditFilter === "mission" && isGm) return;
        events.push({
          kind: isGm ? "gm" : "mission",
          ts: l.created_at || "",
          html: this.renderStandaloneAuditCard(l, playerMap),
        });
      });

      events.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));

      // 計算全員分類對帳表
      const summaryRows = (players || []).map((p) => {
        const pLeds = (ledger || []).filter((l) => l.player_id === p.id);
        const sumCat = (cats) =>
          pLeds
            .filter((l) => cats.includes(l.category))
            .reduce((acc, l) => acc + (Number(l.delta) || 0), 0);
        return {
          player: p,
          total: scoreboard.byId[p.id]?.baseScore || 0,
          initFloor: sumCat(["initial", "floor_topup", "topup"]),
          partyCheer: sumCat(["party_play", "party_entry", "party_win", "party_refund", "happy_bonus", "cheer_entry", "cheer_win", "cheer_refund"]),
          themeGift: sumCat(["theme", "nye_gift"]),
          missionBadge: sumCat(["mission", "badge"]),
          gmAdj: sumCat(["gm_adjust"]),
        };
      });

      return `
        <!-- 1. GM 手動直接發分／扣分補償面板 -->
        <div class="section-card" style="border-color:rgba(251,191,36,0.55);">
          <div class="section-title">🎁 GM 手動加減分</div>
          <p class="muted-xs" style="margin-bottom:10px;">
            勾選玩家即可直接加碼或補發 PT（同步寫入對帳 Log）：
          </p>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span class="sub-label" style="margin:0;">1. 勾選要發分／調整的玩家（已選 ${validManualCnt} 人）：</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-secondary btn-xs" onclick="GMConsole.selectAllManualTargets(true)">全選全員</button>
              <button type="button" class="btn btn-ghost btn-xs" onclick="GMConsole.selectAllManualTargets(false)">清空</button>
            </div>
          </div>
          <div class="owner-pick-grid" style="margin-bottom:10px;">
            ${(players || [])
              .map((p) => {
                const checked = this.manualTargetIds.has(p.id);
                return `<label class="chip-select ${checked ? "selected" : ""}" style="display:flex;align-items:center;gap:5px;cursor:pointer;">
                  <input type="checkbox" ${checked ? "checked" : ""} onchange="GMConsole.toggleManualTarget('${escJsAttr(p.id)}')">
                  <span>${esc(p.name)}</span>
                </label>`;
              })
              .join("") || `<span class="muted-xs">尚無已註冊玩家</span>`}
          </div>

          <label class="sub-label">2. 設定加減分數（正數為加分，負數如 -20 為扣分）：</label>
          <div class="part-chips" style="margin-bottom:8px;">
            ${[10, 20, 30, 50, 100, -10, -20]
              .map(
                (v) => `<button type="button" class="btn btn-secondary btn-xs" onclick="GMConsole.setQuickManualPts(${v})">${v > 0 ? `+${v}` : v} PT</button>`
              )
              .join("")}
          </div>
          <div class="field-hint">💡 原因範例：補償拔槍斷線 ／ 現場加碼獎勵</div>
          <div class="grid-2-btns" style="margin-bottom:10px;">
            <input type="number" id="gm-adj-pts" class="input-dark" value="20" placeholder="加減 PT（如 30）">
            <input type="text" id="gm-adj-reason" class="input-dark" placeholder="輸入發分原因…">
          </div>
          <button class="btn btn-gold" style="width:100%;" onclick="GMConsole.confirmSubmitManualPoints()">
            💸 立即發放／調整給 ${validManualCnt} 位玩家並寫入對帳 Log
          </button>
        </div>

        <!-- 2. 全員分類總分核對表（預設收合防誤看劇透，對帳時一鍵展開！） -->
        <div class="section-card" style="margin-top:14px;">
          <details data-detail-key="gm-audit-scoreboard">
            <summary style="font-weight:800;cursor:pointer;color:#fde047;">
              📊 展開【全員目前總分 ＆ 五大來源分類核對表】（共 ${players.length} 人）
            </summary>
            <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">
              ${summaryRows
                .map(
                  (r) => `<div class="audit-card" style="margin-bottom:0;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <b>${esc(r.player.name)}</b>
                      <span class="gold-text" style="font-weight:900;font-size:15px;">總計 ${window.PartyEngine.fmtPt(r.total)} PT</span>
                    </div>
                    <div class="muted-xs" style="margin-top:4px;">
                      報到分:${r.initFloor >= 0 ? `+${r.initFloor}` : r.initFloor} ｜
                      賽桌&應援:${r.partyCheer >= 0 ? `+${r.partyCheer}` : r.partyCheer} ｜
                      主題活動:${r.themeGift >= 0 ? `+${r.themeGift}` : r.themeGift} ｜
                      任務&徽章:${r.missionBadge >= 0 ? `+${r.missionBadge}` : r.missionBadge} ｜
                      GM調整:${r.gmAdj >= 0 ? `+${r.gmAdj}` : r.gmAdj}
                    </div>
                  </div>`
                )
                .join("")}
            </div>
          </details>
        </div>

        <!-- 3. 每個遊戲勝負 ＆ 積分變動完整對帳 Log（預設收合防劇透，需要核對再展開！） -->
        <div class="section-card" style="margin-top:14px;">
          <details data-detail-key="gm-audit-log">
            <summary style="font-weight:800;cursor:pointer;color:#7dd3fc;">
              📜 展開【全遊戲勝負 ＆ 積分變動對帳 Log】（共 ${events.length} 筆｜防劇透預設收合）
            </summary>
            <div style="margin-top:10px;">
              <div class="gm-filter-wrap" style="margin-bottom:8px;">
                ${[
                  { id: "all", label: "全部紀錄" },
                  { id: "party", label: "🎲 賽桌遊戲" },
                  { id: "theme", label: "🎪 主題遊戲" },
                  { id: "mission", label: "🎯 任務/打卡/簽到" },
                  { id: "gm", label: "🎛️ GM手動調整" },
                ]
                  .map(
                    (f) => `<button class="chip-btn ${this.auditFilter === f.id ? "active" : ""}"
                      onclick="GMConsole.auditFilter='${f.id}';PartyApp.render();">${f.label}</button>`
                  )
                  .join("")}
              </div>

              <div style="margin-bottom:10px;">
                <select class="input-dark" style="padding:7px 10px;" onchange="GMConsole.auditPlayerFilter=this.value;PartyApp.render();">
                  <option value="">👥 篩選玩家：顯示全體玩家（${players.length} 人）</option>
                  ${(players || [])
                    .map(
                      (p) => `<option value="${esc(p.id)}" ${this.auditPlayerFilter === p.id ? "selected" : ""}>🔍 只看【${esc(p.name)}】參與／加減分的紀錄</option>`
                    )
                    .join("")}
                </select>
              </div>

              <div style="max-height:540px;overflow-y:auto;">
                ${
                  events.length === 0
                    ? `<div class="muted-sm" style="text-align:center;padding:18px 0;">尚無符合篩選條件的遊戲或積分紀錄</div>`
                    : events.map((ev) => ev.html).join("")
                }
              </div>
            </div>
          </details>
        </div>
      `;
    },

    renderPartyAuditCard(table, tLedgers, tCheers, playerMap) {
      const gm = CFG.PARTY_GAMES.find((x) => x.id === table.game_type) || { icon: "🎲", name: table.game_type };
      const parts = table.participants || [];
      const wids = table.winner_ids || [];
      const isCoopFail = wids.includes("__coop_fail__");
      const isPvpTie = wids.includes("__pvp_tie__");
      const realWinIds = wids.filter((w) => w !== "__coop_fail__" && w !== "__pvp_tie__");
      const winSet = new Set(realWinIds);
      const gs = table.game_state || {};

      let statusLabel = "⚔️ 進行中";
      if (table.is_test_run) statusLabel = `🧪 測試局(${table.status === "finished" ? "完賽0分" : "進行中"})`;
      else if (table.status === "finished") statusLabel = "🏆 已結算";
      else if (table.status === "cancelled") statusLabel = "🚫 已取消";
      else if (table.status === "open") statusLabel = "⏳ 集結中";

      // 勝負與落敗名單
      let outcomeLine = "";
      if (table.status === "finished") {
        const isCoop =
          table.game_type === "ito_numbers" ||
          (table.game_type === "soul_sync_2v2" && parts.length <= 2);
        if (isCoop) {
          outcomeLine =
            !isCoopFail && realWinIds.length > 0
              ? `🎉 合作闖關成功：${parts.map((p) => p.name).join("、")}`
              : `💥 合作挑戰失敗：${parts.map((p) => p.name).join("、")}`;
        } else if (isPvpTie || realWinIds.length === 0) {
          outcomeLine = `⚖️ 平手握手言和：${parts.map((p) => p.name).join("、")}`;
        } else {
          const winners = parts.filter((p) => winSet.has(p.id)).map((p) => p.name);
          const losers = parts.filter((p) => !winSet.has(p.id)).map((p) => p.name);
          outcomeLine = `🏆 贏家：${winners.join("、") || "無"} ｜ 💀 落敗：${losers.join("、") || "無"}`;
        }
      } else {
        outcomeLine = `參賽者：${parts.map((p) => `${p.name}${p.isScoring ? "" : "(陪玩0分)"}`).join("、")}`;
      }

      // 賽況摘要
      let detailLine = "";
      if (table.game_type === "quick_draw" && gs.times && Object.keys(gs.times).length) {
        detailLine = Object.entries(gs.times)
          .map(([pid, v]) => `${playerMap[pid]?.name || pid}:${gs.mode === "blind10" ? `${(v / 1000).toFixed(3)}s` : v < 0 ? "偷跑" : `${v}ms`}`)
          .join("、");
      } else if (table.game_type === "number_bomb" && gs.lastLog) {
        detailLine = gs.lastLog;
      } else if (table.game_type === "rps_king" && gs.lastRoundMsg) {
        detailLine = gs.lastRoundMsg;
      } else if (
        table.game_type === "ito_numbers" &&
        (table.status === "finished" || gs.revealed) &&
        gs.proposedOrder?.length &&
        gs.secretNumbers
      ) {
        detailLine =
          "翻牌：" +
          gs.proposedOrder.map((pid) => `${playerMap[pid]?.name || pid}(${gs.secretNumbers[pid]})`).join("➜");
      } else if (table.game_type === "soul_sync_2v2" && gs.scores) {
        detailLine =
          parts.length <= 2
            ? `默契命中 ${gs.scores.team_A || 0} 題`
            : `A組 ${gs.scores.team_A || 0} 分 vs B組 ${gs.scores.team_B || 0} 分`;
      } else if (table.game_type === "five_seconds" && gs.scores) {
        detailLine = parts.map((p) => `${p.name}:${gs.scores[p.id] || 0}分`).join("、");
      }

      // 計算每位相關玩家（參賽者 + 應援者）在本桌的淨得／扣分
      const netByPlayer = {};
      const roleNoteByPlayer = {};
      parts.forEach((p) => {
        netByPlayer[p.id] = 0;
        roleNoteByPlayer[p.id] = table.is_test_run ? "測試0分" : p.isScoring ? "參賽" : "陪玩0分";
      });
      tCheers.forEach((c) => {
        if (netByPlayer[c.supporter_id] === undefined) netByPlayer[c.supporter_id] = 0;
        roleNoteByPlayer[c.supporter_id] = `應援(${c.pick_label})`;
      });
      tLedgers.forEach((l) => {
        netByPlayer[l.player_id] = (netByPlayer[l.player_id] || 0) + (Number(l.delta) || 0);
      });

      const chipsHtml = Object.entries(netByPlayer)
        .map(([pid, net]) => {
          const nm = playerMap[pid]?.name || parts.find((x) => x.id === pid)?.name || pid;
          const cls = net > 0 ? "pos" : net < 0 ? "neg" : "";
          const sign = net > 0 ? `+${net}` : `${net}`;
          const role = roleNoteByPlayer[pid] ? ` · ${roleNoteByPlayer[pid]}` : "";
          return `<span class="delta-chip ${cls}">${esc(nm)} ${sign} PT${esc(role)}</span>`;
        })
        .join("");

      return `
        <div class="audit-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <div>
              <span class="muted-xs">${esc(this.formatShortTs(table.updated_at || table.created_at))}</span>
              <b>${gm.icon} ${esc(table.title)}</b>
              ${table.is_happy_hour ? `<span class="hh-tag">+50%</span>` : ""}
            </div>
            <span class="q-tag ${table.status === "finished" ? "q-ok" : "q-muted"}">${esc(statusLabel)}</span>
          </div>
          <div style="font-size:13px;margin-top:4px;color:#fde047;">${esc(outcomeLine)}</div>
          ${detailLine ? `<div class="muted-xs" style="margin-top:2px;">📝 賽況：${esc(detailLine)}</div>` : ""}
          ${chipsHtml ? `<div class="audit-delta-chips">${chipsHtml}</div>` : ""}
        </div>
      `;
    },

    renderThemeAuditCard(session, sLedgers, playerMap) {
      const ctxCfg = window.PartyApp?.data?.globalCfg;
      const metaList = window.ThemeGamesUI?.getDynamicThemeList
        ? window.ThemeGamesUI.getDynamicThemeList(ctxCfg)
        : window.ThemeGamesUI?.THEME_LIST || [];
      const meta = metaList.find((x) => x.id === session.theme_type) || {
        icon: "🎪",
        name: session.theme_type,
      };
      const st = session.state || {};
      let summary = `參與人數：${(session.participants || []).length} 人`;
      if (session.theme_type === "undercover" && st.lastResultMsg) {
        summary = st.lastResultMsg;
      } else if (session.theme_type === "find_figurine" && st.winnerBanner) {
        summary = st.winnerBanner;
      } else if (session.theme_type === "physical_6stages" && st.stageWinners) {
        const sw = Object.entries(st.stageWinners)
          .filter(([, col]) => col === "red" || col === "blue")
          .map(([no, col]) => `第${no}關:${col === "red" ? "🔴紅勝" : "🔵藍勝"}`)
          .join("、");
        if (sw) summary = sw;
      }

      const netByPlayer = {};
      sLedgers.forEach((l) => {
        netByPlayer[l.player_id] = (netByPlayer[l.player_id] || 0) + (Number(l.delta) || 0);
      });
      const chipsHtml = Object.entries(netByPlayer)
        .map(([pid, net]) => {
          const nm = playerMap[pid]?.name || pid;
          const cls = net > 0 ? "pos" : net < 0 ? "neg" : "";
          return `<span class="delta-chip ${cls}">${esc(nm)} ${net > 0 ? `+${net}` : net} PT</span>`;
        })
        .join("");

      return `
        <div class="audit-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <div>
              <span class="muted-xs">${esc(this.formatShortTs(session.updated_at || session.created_at))}</span>
              <b>${meta.icon} 【主題】${esc(meta.name)}</b>
            </div>
            <span class="q-tag q-cheer">${session.status === "finished" ? "已結束" : "進行中"}</span>
          </div>
          <div class="muted-xs" style="margin-top:4px;color:#e2e8f0;">${esc(summary)}</div>
          ${
            chipsHtml
              ? `<div class="audit-delta-chips">${chipsHtml}</div>`
              : `<div class="muted-xs" style="margin-top:4px;">（本場尚無得分入帳紀錄）</div>`
          }
          ${
            sLedgers.length > 0
              ? `<details data-detail-key="audit-thm-${esc(session.id)}" style="margin-top:6px;">
                  <summary class="muted-xs" style="cursor:pointer;color:#7dd3fc;">▾ 展開本場逐題／逐關發分明細 (${sLedgers.length} 筆)</summary>
                  <div style="margin-top:4px;">
                    ${sLedgers
                      .map(
                        (l) => `<div class="history-row" style="font-size:12px;">
                          <span><b>${esc(playerMap[l.player_id]?.name || l.player_id)}</b> — ${esc(l.reason)}</span>
                          <b style="color:${l.delta >= 0 ? "#6ee7b7" : "#fda4af"};">${l.delta >= 0 ? `+${l.delta}` : l.delta} PT</b>
                        </div>`
                      )
                      .join("")}
                  </div>
                </details>`
              : ""
          }
        </div>
      `;
    },

    renderStandaloneAuditCard(l, playerMap) {
      const nm = playerMap[l.player_id]?.name || l.player_id;
      const isGm = l.category === "gm_adjust";
      const delta = Number(l.delta) || 0;
      const approvals = Array.isArray(l.meta?.approvals) ? l.meta.approvals : [];
      const voterTxt = approvals.length
        ? approvals
            .map((a) => {
              const anm = playerMap[a.approver_id]?.name || a.approver_name || a.approver_id;
              const roleTag = a.role === "target" ? "當事人" : "見證";
              return `${roleTag}:${anm}`;
            })
            .join("、")
        : "";
      return `
        <div class="audit-card clickable-row ${isGm ? "audit-gm" : ""}" onclick="PartyApp.openLedgerDetailModal('${escJsAttr(l.id)}')">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <span class="muted-xs">${esc(this.formatShortTs(l.meta?.approvedAt || l.created_at))}</span>
              <b>${esc(nm)}</b> — <span style="font-size:13px;">${esc(l.reason)}</span>
              ${voterTxt ? `<div class="muted-xs" style="margin-top:2px;color:#7dd3fc;">🗳️ 認證通過：${esc(voterTxt)}（點擊查看明細 ▸）</div>` : ""}
            </div>
            <span class="delta-chip ${delta >= 0 ? "pos" : "neg"}">${delta >= 0 ? `+${delta}` : delta} PT</span>
          </div>
        </div>
      `;
    },

    renderPlayersTab(ctx) {
      const { players, globalCfg, themeResponses } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const rooms = g.roomsList || CFG.DEFAULTS.roomsList;
      const ugcReports = (themeResponses || []).filter((r) => r.session_id === "ugc_reports");
      const allPs = players || [];
      const roomOcc = {};
      allPs.forEach((p) => {
        if (p.room) roomOcc[p.room] = (roomOcc[p.room] || 0) + 1;
      });
      const isFilled = (p) =>
        Boolean(p.share_2026?.story && p.share_2026?.trueFact && p.share_2027?.story && p.share_2027?.trueFact);
      const cntUnfilled = allPs.filter((p) => !isFilled(p)).length;
      const cntUnassigned = allPs.filter((p) => !p.room).length;
      const cntUntested = allPs.filter((p) => !p.push_tested).length;
      const activeFilter = this.playersFilter || "all";
      const filteredPs = allPs.filter((p) => {
        if (activeFilter === "unfilled") return !isFilled(p);
        if (activeFilter === "unassigned") return !p.room;
        if (activeFilter === "untested") return !p.push_tested;
        return true;
      });

      return `
        ${
          ugcReports.length > 0
            ? `<div class="section-card" style="margin-bottom:14px;border-color:rgba(251,113,133,0.6);">
                 <div class="section-title" style="color:#fda4af;">🚩 待處理不當內容檢舉 (${ugcReports.length} 則)</div>
                 ${ugcReports
                   .map(
                     (rep) => `<div class="history-row" style="flex-wrap:wrap;gap:6px;">
                       <span>檢舉對象：<b>${esc(rep.payload?.targetName || rep.payload?.targetId || "")}</b>（由 ${esc(rep.payload?.reporterName || "成員")} 回報）</span>
                       <div style="display:flex;gap:6px;">
                         <button class="btn btn-rose btn-xs" onclick="GMConsole.confirmDeletePlayer('${escJsAttr(rep.payload?.targetId || "")}')">🗑️ 移除該帳號</button>
                         <button class="btn btn-ghost btn-xs" onclick="GMConsole.dismissUgcReport('${escJsAttr(rep.id)}')">✅ 已處理結案</button>
                       </div>
                     </div>`
                   )
                   .join("")}
               </div>`
            : ""
        }
        <div class="section-card">
          <div class="section-title">🛏️ 玩家分房指派 ＆ 分享卡綠燈 (${allPs.length}人)</div>
          <div class="muted-xs" style="margin-bottom:8px;">🙈 防劇透：僅顯示已填狀態（✅/⏳），不顯示故事與分數。</div>
          <div class="gm-filter-wrap" style="margin-bottom:10px;">
            ${[
              { id: "all", label: `全部 (${allPs.length})` },
              { id: "unfilled", label: `未填分享卡 (${cntUnfilled})` },
              { id: "unassigned", label: `未分房 (${cntUnassigned})` },
              { id: "untested", label: `未測推播 (${cntUntested})` },
            ]
              .map(
                (f) => `<button type="button" class="btn ${activeFilter === f.id ? "btn-gold" : "btn-secondary"} btn-xs" onclick="GMConsole.playersFilter='${f.id}';PartyApp.render();">${f.label}</button>`
              )
              .join("")}
          </div>

          ${
            filteredPs.length === 0
              ? `<div class="muted-sm" style="text-align:center;padding:16px 0;">🎉 太棒了！此篩選項目全員皆已完成！</div>`
              : filteredPs
                  .map((p) => {
                    const ok26 = Boolean(p.share_2026 && p.share_2026.story && p.share_2026.trueFact);
                    const ok27 = Boolean(p.share_2027 && p.share_2027.story && p.share_2027.trueFact);
                    return `
                      <div class="gm-player-row gm-player-card">
                        <div class="gm-player-top">
                          <div style="min-width:0;flex:1;">
                            <b style="font-size:15px;">${esc(p.name)}</b> ${p.is_gm ? `<span class="hh-tag">GM</span>` : ""}${p.id === ctx.me?.id ? ` <span class="muted-xs">（你）</span>` : ""}
                          </div>
                          <select class="input-dark" style="width:168px;padding:7px 8px;flex-shrink:0;" onchange="GMConsole.assignRoom('${escJsAttr(p.id)}', this.value)">
                            <option value="">-- 指派房號 --</option>
                            ${
                              p.room && !rooms.some((r) => r.name === p.room)
                                ? `<option value="${esc(p.room)}" selected>${esc(p.room)}（舊房名）</option>`
                                : ""
                            }
                            ${rooms
                              .map((r) => {
                                const occ = roomOcc[r.name] || 0;
                                const capStr = r.capacity ? `${occ}/${r.capacity}人` : `${occ}人`;
                                return `<option value="${esc(r.name)}" ${p.room === r.name ? "selected" : ""}>${esc(r.name)} (${capStr})</option>`;
                              })
                              .join("")}
                          </select>
                        </div>
                        <div class="gm-player-pills">
                          <span class="q-tag ${ok26 ? "q-ok" : "q-muted"}">26回顧 ${ok26 ? "✅" : "⏳"}</span>
                          <span class="q-tag ${ok27 ? "q-ok" : "q-muted"}">27展望 ${ok27 ? "✅" : "⏳"}</span>
                          <span class="q-tag ${p.push_tested ? "q-ok" : "q-muted"}">推播 ${p.push_tested ? "✅" : "⏳"}</span>
                        </div>
                        <div class="gm-player-actions">
                          <div class="muted-xs" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            ${
                              p.bound_device_id
                                ? `<span style="color:#6ee7b7;font-weight:700;">🔒 已綁手機</span>
                                   <button class="btn btn-ghost btn-xs gm-touch-xs" onclick="GMConsole.unbindPlayerDevice('${escJsAttr(p.id)}')">🔓 解除綁定</button>`
                                : `<span>🔓 尚未綁定手機</span>`
                            }
                          </div>
                          ${
                            p.id === ctx.me?.id
                              ? ""
                              : `<button class="btn btn-danger btn-xs gm-del-subtle" onclick="GMConsole.confirmDeletePlayer('${escJsAttr(p.id)}')">🗑️ 刪除帳號</button>`
                          }
                        </div>
                      </div>
                    `;
                  })
                  .join("")
          }

          <div style="margin-top:14px;">
            <label class="sub-label">🏠 自訂房型清單（每行一間房名，儲存後上方下拉選單即更新）：</label>
            <textarea id="cfg-rooms-textarea" class="input-dark" rows="4">${esc(rooms.map((r) => r.name).join("\n"))}</textarea>
            <button class="btn btn-secondary btn-sm" style="margin-top:8px;width:100%;" onclick="GMConsole.saveRoomsList()">💾 更新房型清單</button>
          </div>
        </div>
      `;
    },

    renderScheduleTab(ctx) {
      const rawSlots = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const firstParts = window.PartyEngine.taipeiParts(
        window.PartyEngine.parseTaipeiMs(rawSlots[0]?.start || "2026-12-31T19:00")
      );
      const activeSlotId = ctx.sceneInfo?.activeSlot?.id || "";
      const dynThemeChoices = (
        window.ThemeGamesUI?.getDynamicThemeList
          ? window.ThemeGamesUI.getDynamicThemeList(ctx.globalCfg)
          : window.ThemeGamesUI?.THEME_LIST || []
      ).filter((x) => x.id !== "nye_checkin");

      // 依日期動態分組顯示（零 Hardcode 日期字串！）
      const groups = [];
      const groupMap = {};
      rawSlots.forEach((s, idx) => {
        const stMs = window.PartyEngine.parseTaipeiMs(s.start);
        const edMs = window.PartyEngine.parseTaipeiMs(s.end);
        const sp = window.PartyEngine.taipeiParts(stMs);
        const ep = window.PartyEngine.taipeiParts(edMs);
        const dKey = sp.dateKey;
        if (!groupMap[dKey]) {
          groupMap[dKey] = {
            dateKey: dKey,
            dayLabel: `${sp.yyyy}/${sp.mm}/${sp.dd} (週${sp.wk})`,
            items: [],
          };
          groups.push(groupMap[dKey]);
        }
        groupMap[dKey].items.push({ s, idx, sp, ep });
      });

      const schedOff = Number(ctx.globalCfg?.scheduleOffsetMinutes) || 0;
      return `
        <div class="section-card">
          <div class="section-title">⏰ 自動排程編輯器（點擊任一時段展開修改）</div>
          ${
            schedOff !== 0
              ? `<div class="toast-inline" style="margin-bottom:10px;border-color:rgba(251,191,36,0.55);color:#fde047;">
                   ⚠️ 目前控場台設有「整體排程偏移 <b>${schedOff > 0 ? `+${schedOff}` : schedOff} 分鐘</b>」，下方顯示為原始基準時間（跨年煙火時段不受正向順延影響）。
                   <button type="button" class="btn btn-ghost btn-xs" style="margin-top:6px;" onclick="GMConsole.confirmOrShiftSchedule(0, true)">↺ 歸零排程偏移</button>
                 </div>`
              : ""
          }

          <div class="gm-inline-bar" style="margin-bottom:12px;">
            <div class="sub-label" style="margin-top:0;">📅 一鍵平移開賽首日（保留各時段幾點幾分）：</div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:6px;">
              <input type="date" id="sch-base-date" class="input-dark" style="flex:1;" value="${esc(firstParts.dateKey)}">
              <button class="btn btn-primary btn-sm" onclick="GMConsole.confirmShiftAllScheduleBaseDate()">套用平移</button>
              <button class="btn btn-ghost btn-xs" onclick="GMConsole.confirmResetDefaultSchedule()">恢復預設</button>
            </div>
          </div>

          ${groups
            .map(
              (grp, gIdx) => `
              <div class="sched-day-group">
                <div class="sched-day-header">📅 Day ${gIdx + 1} ｜ ${esc(grp.dayLabel)}</div>
                ${grp.items
                  .map(({ s, idx, sp, ep }) => {
                    const crossDay = ep.dateKey !== sp.dateKey ? ` (+1日 ${ep.mm}/${ep.dd})` : "";
                    const isActive = activeSlotId && s.id === activeSlotId;
                    const slotKey = esc(s.id || `slot_${idx}`);
                    return `
                      <details class="sch-slot-details ${isActive ? "sch-slot-active" : ""}" data-detail-key="sch-slot-${slotKey}" ${isActive ? "open" : ""}>
                        <summary class="sch-slot-summary">
                          <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                              <span class="gold-text" style="font-size:13px;font-weight:800;">${sp.hh}:${sp.mi}–${ep.hh}:${ep.mi}</span>
                              ${isActive ? `<span class="hh-tag" style="margin-left:0;">▶ 進行中</span>` : ""}
                              <b style="font-size:13.5px;color:#f8fafc;">${esc(s.title)}</b>
                            </div>
                          </div>
                          <span class="rule-hint-pill" style="flex-shrink:0;">編輯 ▾</span>
                        </summary>

                        <div style="margin-top:10px;padding-top:8px;border-top:1px dashed rgba(148,163,184,0.2);">
                          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;">
                            <span class="muted-xs" style="font-weight:700;">時段 #${idx + 1}</span>
                            <div style="display:flex;gap:5px;">
                              <button type="button" class="btn btn-secondary btn-xs" style="padding:3px 8px;" onclick="GMConsole.insertScheduleSlotBefore(${idx})">
                                ➕ 上方插入
                              </button>
                              <button type="button" class="btn-icon" title="刪除此時段" onclick="GMConsole.confirmDeleteScheduleSlot(${idx})">🗑️</button>
                            </div>
                          </div>

                          <div class="time-range-row">
                            <button type="button" class="time-pick-btn" onclick="GMConsole.openFriendlyTimePicker(${idx}, 'start')">
                              <span>🟢 開始</span>
                              <span class="gold-text">${sp.mm}/${sp.dd} ${sp.hh}:${sp.mi} ▾</span>
                            </button>
                            <span class="muted-xs">➜</span>
                            <button type="button" class="time-pick-btn" onclick="GMConsole.openFriendlyTimePicker(${idx}, 'end')">
                              <span>🏁 結束</span>
                              <span class="cyan-text">${ep.hh}:${ep.mi}${esc(crossDay)} ▾</span>
                            </button>
                          </div>

                          <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap;">
                            <select class="input-dark" style="padding:7px 10px;flex:1;min-width:150px;" onchange="GMConsole.updateSlotField(${idx}, 'scene', this.value)">
                              ${SCENE_OPTIONS.map(
                                (opt) => `<option value="${opt.v}" ${s.scene === opt.v ? "selected" : ""}>${opt.label}</option>`
                              ).join("")}
                            </select>
                            ${
                              s.scene === "theme"
                                ? `<select class="input-dark" style="padding:7px 9px;flex:1;min-width:155px;border-color:rgba(236,72,153,0.45);" onchange="GMConsole.updateSlotField(${idx}, 'themeType', this.value)">
                                     <option value="" ${!s.themeType ? "selected" : ""}>🎪 預設主題：現場自由選</option>
                                     ${dynThemeChoices
                                       .map(
                                         (tc) => `<option value="${tc.id}" ${s.themeType === tc.id ? "selected" : ""}>${tc.icon} 預設：${esc(tc.name)}</option>`
                                       )
                                       .join("")}
                                   </select>`
                                : ""
                            }
                          </div>

                          <div style="margin-bottom:5px;">
                            <label class="muted-xs" style="display:block;margin-bottom:2px;">📌 行程主標題（大字）：</label>
                            <input type="text" id="sch-title-${slotKey}" class="input-dark" style="padding:7px 10px;" value="${esc(s.title)}" placeholder="輸入行程主標題" onchange="GMConsole.updateSlotField(${idx}, 'title', this.value, this.id)">
                          </div>
                          <div>
                            <label class="muted-xs" style="display:block;margin-bottom:2px;">📝 副標題補充說明（選填）：</label>
                            <input type="text" id="sch-desc-${slotKey}" class="input-dark" style="padding:6px 10px;color:#cbd5e1;" value="${esc(s.desc || "")}" placeholder="輸入補充說明（可留空）" onchange="GMConsole.updateSlotField(${idx}, 'desc', this.value, this.id)">
                          </div>
                        </div>
                      </details>
                    `;
                  })
                  .join("")}
              </div>
            `
            )
            .join("")}

          <button class="btn btn-secondary btn-sm" style="width:100%;margin-top:6px;" onclick="GMConsole.addScheduleSlot()">
            ➕ 新增一個排程時段
          </button>
        </div>
      `;
    },

    renderBanksTab(ctx) {
      const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
      const cats = [
        { k: "pollQuestions", label: "🗳️ 匿名爆料指認" },
        { k: "fiveSeconds", label: "⏱️ 8秒不詞窮" },
        { k: "itoThemes", label: "🔢 數字順風耳" },
        { k: "undercoverPairs", label: "🕵️ 誰是臥底詞組" },
        { k: "wavelengthPrompts", label: "📡 頻率同步光譜" },
        { k: "soulSync2v2", label: "🤝 2v2 靈魂默契" },
        { k: "chillMissions", label: "🕵️ 隱藏任務" },
      ];
      const list = banks[this.bankCategory] || [];

      return `
        <div class="section-card">
          <div class="section-title">📝 線上題庫新增與微調</div>
          <div class="gm-filter-wrap" style="margin-bottom:10px;">
            ${cats
              .map(
                (c) => `<button class="chip-btn ${this.bankCategory === c.k ? "active" : ""}"
                  onclick="GMConsole.switchBankCategory('${c.k}')">${c.label} (${(banks[c.k] || []).length})</button>`
              )
              .join("")}
          </div>

          <div class="bank-add-box">
            ${this.renderBankAddInputs(this.bankCategory)}
            <button class="btn btn-gold btn-sm" style="width:100%;margin-top:8px;" onclick="GMConsole.addBankItem()">➕ 新增至題庫最上方</button>
          </div>

          <div class="bank-list" data-scroll-key="bank-${this.bankCategory}" style="margin-top:12px;max-height:360px;overflow-y:auto;">
            ${list
              .map(
                (item, idx) => `<div class="history-row" style="align-items:flex-start;gap:8px;">
                  <span style="font-size:13px;"><b>#${idx + 1}</b> ${esc(this.formatBankItem(this.bankCategory, item))}</span>
                  <button class="btn-icon" onclick="GMConsole.confirmDeleteBankItem('${escJsAttr(item.id || String(idx))}')">🗑️</button>
                </div>`
              )
              .join("")}
          </div>
        </div>
      `;
    },

    renderBankAddInputs(cat) {
      if (cat === "pollQuestions") {
        return `<input id="bk-f1" class="input-dark" placeholder="輸入新爆料題（如：在場誰最會講幹話？）">`;
      }
      if (cat === "fiveSeconds") {
        return `<input id="bk-f1" class="input-dark" placeholder="輸入極簡主題（免寫「講出3個」，如：台灣手搖飲品牌）">`;
      }
      if (cat === "itoThemes") {
        return `
          <input id="bk-f1" class="input-dark" placeholder="主題名稱（如：荒島求生物品實用度）" style="margin-bottom:6px;">
          <div class="grid-2-btns">
            <input id="bk-f2" class="input-dark" placeholder="最小端 1（如：1：毫無用處）">
            <input id="bk-f3" class="input-dark" placeholder="最大端 100（如：100：救命神器）">
          </div>`;
      }
      if (cat === "undercoverPairs") {
        return `<div class="grid-2-btns">
          <input id="bk-f1" class="input-dark" placeholder="平民詞（如：豆漿）">
          <input id="bk-f2" class="input-dark" placeholder="臥底詞（如：米漿）">
        </div>`;
      }
      if (cat === "wavelengthPrompts") {
        return `<div class="grid-2-btns">
          <input id="bk-f1" class="input-dark" placeholder="0 左端極端詞">
          <input id="bk-f2" class="input-dark" placeholder="100 右端極端詞">
        </div>`;
      }
      if (cat === "soulSync2v2") {
        return `
          <input id="bk-f1" class="input-dark" placeholder="題目問題" style="margin-bottom:6px;">
          <div class="grid-2-btns">
            <input id="bk-o1" class="input-dark" placeholder="選項 A">
            <input id="bk-o2" class="input-dark" placeholder="選項 B">
            <input id="bk-o3" class="input-dark" placeholder="選項 C">
            <input id="bk-o4" class="input-dark" placeholder="選項 D">
          </div>`;
      }
      return `
        <div class="grid-2-btns" style="margin-bottom:6px;">
          <input id="bk-f1" class="input-dark" placeholder="任務代號（如：茶水天使）">
          <label style="display:flex;align-items:center;gap:6px;font-size:13px;"><input type="checkbox" id="bk-photo"> 需拍傳群組相簿</label>
        </div>
        <input id="bk-f2" class="input-dark" placeholder="任務說明內容">
      `;
    },

    formatBankItem(cat, item) {
      if (cat === "pollQuestions") return item.q;
      if (cat === "fiveSeconds") {
        return window.PartyGamesUI?.cleanFiveSecPrompt
          ? window.PartyGamesUI.cleanFiveSecPrompt(item.prompt)
          : item.prompt;
      }
      if (cat === "itoThemes") return `${item.title} [${item.low} ➔ ${item.high}]`;
      if (cat === "undercoverPairs") return `平民：${item.civilian} ／ 臥底：${item.spy}`;
      if (cat === "wavelengthPrompts") return `0 ${item.left} ◀──▶ 100 ${item.right}`;
      if (cat === "soulSync2v2") return `${item.q} (${(item.options || []).join("/")})`;
      return `【${item.tag}】${item.text}${item.needPhoto ? " 📸" : ""}`;
    },

    renderRehearsalTab(ctx) {
      const { globalCfg, schedule, sceneInfo } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const realNowMs = window.PartyDB.serverNowMs;
      const effNowMs = window.PartyEngine.getEffectiveNowMs(g, realNowMs);
      const offsetMin = Number(g.timeTravelOffsetMinutes) || 0;
      const offsetHrStr =
        offsetMin === 0
          ? "0 小時（與真實時間同步）"
          : `${offsetMin > 0 ? "+" : ""}${(offsetMin / 60).toFixed(offsetMin % 60 === 0 ? 0 : 2)} 小時（${offsetMin > 0 ? "+" : ""}${offsetMin} 分）`;

      // 動態計算排程中的每一天日期供快速跳日測試
      const normSlots = window.PartyEngine.getNormalizedSlots(schedule, g);
      const uniqueDays = [];
      if (normSlots.length) {
        const d0 = window.PartyEngine.parseTaipeiMs(`${window.PartyEngine.taipeiParts(normSlots[0].startMs).dateKey}T00:00`);
        const d1 = window.PartyEngine.parseTaipeiMs(`${window.PartyEngine.taipeiParts(normSlots[normSlots.length - 1].endMs).dateKey}T00:00`);
        for (let ms = d0; ms <= d1 + 1000; ms += 86400000) {
          uniqueDays.push(window.PartyEngine.taipeiParts(ms));
        }
      }

      return `
        <div class="section-card">
          <div class="section-title">🧪 彩排時光機</div>
          <p class="muted-xs" style="margin-bottom:10px;">
            快轉／倒退模擬時間，測試自動換場、跨日 08:00 重置與終局結算。
          </p>

          <div class="clock-compare-box">
            <div class="clock-row">
              <span class="muted-xs">🌐 目前真實時間：</span>
              <b class="live-real-clock">${esc(window.PartyEngine.formatFullClock(realNowMs))}</b>
            </div>
            <div class="clock-row" style="border-top:1px dashed rgba(148,163,184,0.18);margin-top:4px;padding-top:6px;">
              <span class="cyan-text" style="font-size:12.5px;font-weight:800;">🚀 模擬排程時間：</span>
              <b class="gold-text live-sim-clock" style="font-size:15px;">${esc(window.PartyEngine.formatFullClock(effNowMs))}</b>
            </div>
            <div class="clock-row">
              <span class="muted-xs">⏱️ 時間推進 Offset：</span>
              <span class="muted-xs">${esc(offsetHrStr)}</span>
            </div>
            <div class="clock-row" style="border-top:1px dashed rgba(148,163,184,0.18);margin-top:4px;padding-top:6px;">
              <span class="muted-xs">🎬 排程自動判定場景：</span>
              <b style="color:#6ee7b7;">${esc(sceneInfo.label)}${sceneInfo.activeSlot ? `（${esc(sceneInfo.activeSlot.title)}）` : ""}</b>
            </div>
          </div>

          <div class="sub-label">1. 時光機 Offset 快轉／倒退控制（全場連線手機同步快轉！）：</div>
          <div class="cheer-btn-grid" style="margin-bottom:8px;">
            <button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(-1440)">⏪ -1 天</button>
            <button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(1440)">⏩ +1 天</button>
            <button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(-60)">⏪ -1 小時</button>
            <button class="btn btn-gold btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(60)">⏩ +1 小時</button>
            <button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(-15)">⏪ -15 分鐘</button>
            <button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmOrShiftTimeTravel(15)">⏩ +15 分鐘</button>
          </div>
          <div class="grid-2-btns" style="margin-bottom:14px;">
            <button class="btn btn-primary btn-xs" onclick="GMConsole.jumpNearScheduleLaunch()">
              🎯 跳至「排程開賽前 20 秒」（測倒數開服）
            </button>
            <button class="btn btn-ghost btn-xs" onclick="GMConsole.confirmResetTimeTravel()">
              ↺ 歸零 Offset（回真實時間）
            </button>
          </div>

          <div class="sub-label">2. 依排程日期模擬跨日早上 08:00 刷新（重置每日計分 ${g.maxScoringPlaysPerGamePerDay} 次、預測 ${g.maxCheersPerGamePerDay} 次 ＋ 發放新任務）：</div>
          <div class="cheer-btn-grid" style="margin-bottom:14px;">
            ${uniqueDays
              .slice(1)
              .map(
                (dp, i) => `<button class="btn btn-secondary btn-sm" onclick="GMConsole.confirmSimulateMorning('${dp.dateKey}', 'Day ${i + 2} (${dp.mm}/${dp.dd} 08:00)')">☀️ 推進至 Day ${i + 2} (${dp.mm}/${dp.dd} 08:00)</button>`
              )
              .join("")}
          </div>

          <div class="sub-label">3. 模擬跨年午夜最後 8 秒煙火倒數 ＆ 新年簽到禮 (+${g.nyeGiftPoints} PT)：</div>
          <button class="btn btn-primary btn-sm" style="width:100%;margin-bottom:16px;" onclick="GMConsole.confirmSimulateMidnight()">
            🎆 全場跳轉跨年倒數 8 秒模擬
          </button>

          <hr style="border-color:rgba(148,163,184,0.2);margin:14px 0;">

          <div class="section-title" style="color:#fda4af;">🧹 彩排結束・一鍵恢復乾淨出廠狀態</div>
          <p class="muted-xs" style="margin-bottom:10px;">
            4 人彩排確認沒 Bug 後，按下方按鈕即可清空所有彩排分數、賽桌、任務與大腿綁定，並將時光機 Offset 歸零、恢復「⏰ 依排程自動切換」！
          </p>
          <div class="grid-2-btns">
            <button class="btn btn-rose btn-sm" onclick="GMConsole.resetRehearsal(false)">
              ↺ 清空測試紀錄（保留帳號&題庫）
            </button>
            <button class="btn btn-danger btn-sm" onclick="GMConsole.resetRehearsal(true)">
              🗑️ 連同彩排測試帳號一併清空
            </button>
          </div>
        </div>
      `;
    },

    // ==================== GM Actions ====================
    unlock() {
      const inp = document.getElementById("gm-pin-input");
      const norm = window.PartyApp.normalizePinCode
        ? (s) => window.PartyApp.normalizePinCode(s)
        : (s) => String(s || "").trim();
      const val = norm(inp ? inp.value : "");
      const ctx = window.PartyApp.getContext();
      const expected = norm(ctx.globalCfg?.gmPin || CFG.DEFAULT_GM_PIN);
      if (val && val === expected) {
        window.PartyApp.setGmUnlocked(true);
        window.PartyApp.toast("👑 GM 主控台已解鎖！");
      } else {
        window.PartyApp.toast("❌ 密碼錯誤，僅限活動主辦人進入！");
      }
    },

    logoutGm() {
      window.PartyApp.setGmUnlocked(false);
      window.PartyApp.switchTab("stage");
      window.PartyApp.toast("👤 已登出 GM 模式！現在看到的是 100% 一般玩家畫面");
    },

    confirmLaunchSeason() {
      const ctx = window.PartyApp.getContext();
      const cnt = (ctx.players || []).length;
      window.PartyApp.confirmModal(
        "🎲 重抽全員秘密大腿配對？",
        `確定要重新洗牌目前 ${cnt} 位玩家的【秘密大腿 ×0.5 ＆ 二腿 ×0.3】配對，並補齊尚未領取的初始積分嗎？\n⚠️ 若派對已進行中，所有人原本偷看到的大腿對象都會變更！`,
        "🎲 確定重抽配對",
        () => this.launchSeason(),
        true
      );
    },

    confirmResetDefaultSchedule() {
      window.PartyApp.confirmModal(
        "⏰ 恢復預設排程？",
        "確定要捨棄目前自訂的時段修改，全部還原回預設跨年排程嗎？",
        "⏰ 確定還原",
        () => this.resetDefaultSchedule(),
        true
      );
    },

    confirmDeleteScheduleSlot(idx) {
      const ctx = window.PartyApp.getContext();
      const rawSlots = ctx.schedule && ctx.schedule.length ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const slot = rawSlots[idx];
      const title = slot ? `【${slot.title || `時段 #${idx + 1}`}】` : `時段 #${idx + 1}`;
      window.PartyApp.confirmModal(
        "🗑️ 刪除此排程時段？",
        `確定要刪除 ${title} 嗎？刪除後全場行程表會立即同步更新。`,
        "🗑️ 確定刪除",
        () => this.deleteScheduleSlot(idx),
        true
      );
    },

    confirmSimulateMorning(dateKey, label) {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const targetMs = window.PartyEngine.parseTaipeiMs(`${dateKey}T08:01`);
      const nextOff = Math.round(((targetMs - window.PartyDB.serverNowMs) / 60000) * 100) / 100;
      const previewG = { ...curG, timeTravelOffsetMinutes: nextOff };
      const nextSc = window.PartyEngine.resolveScene(previewG, ctx.schedule, targetMs);
      const willSettle = nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer";
      window.PartyApp.confirmModal(
        willSettle ? "⚠️ 將立即觸發不可逆終局結算！" : "☀️ 切換模擬派對日？",
        willSettle
          ? `推進至 ${label || dateKey} (08:01) 後，系統將直接進入「🏆 終局頒獎典禮 (Viewer)」並永久鎖定總榜！確定繼續？`
          : `確定要將全場模擬時間推進至 ${label || dateKey}，並觸發 08:00 每日額度＆任務刷新嗎？`,
        willSettle ? "🏆 確定推進並結算" : "☀️ 確定推進",
        () => this.simulateMorning(dateKey),
        willSettle
      );
    },

    confirmResetTimeTravel() {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const previewG = { ...curG, timeTravelOffsetMinutes: 0 };
      const nextSc = window.PartyEngine.resolveScene(previewG, ctx.schedule, window.PartyDB.serverNowMs);
      const willSettle = nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer";
      window.PartyApp.confirmModal(
        willSettle ? "⚠️ 歸零後將立即觸發不可逆終局結算！" : "↺ 歸零時光機 Offset？",
        willSettle
          ? "真實時間目前已落入「🏆 終局頒獎典禮 (Viewer)」，歸零後將立刻永久鎖定總榜並公開所有人秘密大腿！確定歸零？"
          : "確定要將模擬時間 Offset 歸零，讓全場手機恢復同步真實時間嗎？",
        willSettle ? "🏆 確定歸零並結算" : "↺ 確定歸零",
        () => this.shiftTimeTravel(0, true, { requireNoViewer: !willSettle }),
        willSettle
      );
    },

    switchBankCategory(cat) {
      document.querySelectorAll(".bank-add-box [data-dirty]").forEach((el) => delete el.dataset.dirty);
      this.bankCategory = cat;
      window.PartyApp.render();
    },

    confirmDeleteBankItem(itemIdOrIdx) {
      const ctx = window.PartyApp.getContext();
      const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
      const cat = this.bankCategory;
      const list = banks[cat] || [];
      let idx = list.findIndex((x) => x && x.id === itemIdOrIdx);
      if (idx < 0 && typeof itemIdOrIdx === "number") idx = itemIdOrIdx;
      const item = list[idx];
      if (!item) return;
      const preview = this.formatBankItem(cat, item);
      window.PartyApp.confirmModal(
        "🗑️ 刪除題庫項目？",
        `確定要刪除第 #${idx + 1} 題嗎？\n「${preview}」`,
        "🗑️ 確定刪除",
        () => this.deleteBankItem(item.id || idx, cat),
        true
      );
    },

    confirmOrShiftTimeTravel(deltaMin) {
      const ctx = window.PartyApp.getContext();
      const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (g.seasonStatus === "settled" || g.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！若要重開彩排請清空紀錄。");
        return;
      }
      const nextCfg = {
        ...g,
        timeTravelOffsetMinutes: (Number(g.timeTravelOffsetMinutes) || 0) + deltaMin,
      };
      const nextEffMs = window.PartyEngine.getEffectiveNowMs(nextCfg, window.PartyDB.serverNowMs);
      const nextSc = window.PartyEngine.resolveScene(nextCfg, ctx.schedule, nextEffMs);
      if (nextSc.scene === "viewer") {
        window.PartyApp.confirmModal(
          "⚠️ 注意：即將跨入【終局結算開獎】時段！",
          `調至 ${window.PartyEngine.formatDateTimeFriendly(nextEffMs)} 會立刻觸發不可逆的【終局結算】，頒發四大王冠並永久鎖定賽季！\n確定要推進到終局結算嗎？`,
          "🏆 確定推進並結算",
          () => this.shiftTimeTravel(deltaMin, false, { requireNoViewer: false }),
          true
        );
        return;
      }
      this.shiftTimeTravel(deltaMin, false, { requireNoViewer: true });
    },

    confirmSimulateMidnight() {
      window.PartyApp.confirmModal(
        "🎆 啟動 8 秒跨年倒數彩排模擬？",
        "確定要讓全場連線手機立即跳轉至 8 秒跨年倒數模擬嗎？\n⚠️ 正式活動期間（尤其 12/31 晚上）請勿點擊以免提前放煙火！",
        "🎆 確定彩排模擬",
        () => this.simulateMidnight(),
        true
      );
    },

    async launchSeason() {
      return window.PartyDB.withLock("gm_launch_season", async () => {
        const ctx = window.PartyApp.getContext();
        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (g.seasonStatus === "settled" || g.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定，無法再重抽大腿！");
          return;
        }
        const players =
          (await window.PartyDB.select("players", "order=joined_at.asc", {
            forceNetwork: true,
          }).catch(() => null)) || ctx.players || [];
        if (players.length < 2) {
          window.PartyApp.toast("至少需要 2 位玩家登入後才能啟動配對（建議 4 人以上）！");
          return;
        }
        const normSlots = window.PartyEngine.getNormalizedSlots(ctx.schedule, g);
        const firstDayKey = normSlots.length
          ? window.PartyEngine.taipeiParts(normSlots[0].startMs).dateKey
          : "2026-12-31";
        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : g.activeDayKey || firstDayKey;
        const initPts = Number(g.initialPoints ?? 100);
        const pairs = window.PartyEngine.generateBalancedThighPairs(players.map((p) => p.id));

        for (const p of players) {
          const pr = pairs[p.id] || { thigh_id: null, second_thigh_id: null };
          await window.PartyDB.update("players", `id=eq.${encodeURIComponent(p.id)}`, {
            thigh_id: pr.thigh_id,
            second_thigh_id: pr.second_thigh_id,
          });
          await window.PartyDB.upsert(
            "ledger",
            [
              {
                id: `init_300_${p.id}`,
                player_id: p.id,
                delta: initPts,
                category: "initial",
                reason: `🎉 《${g.eventTitle || "跨年英雄紀元"}》報到紀念榮譽分`,
                day_key: dayKey,
              },
            ],
            { ignoreDuplicates: true }
          );
          const mid = `${p.id}_${dayKey}`;
          const cards = window.PartyEngine.drawMissionCards(ctx.questionBanks, [], 3);
          await window.PartyDB.upsert(
            "missions",
            [
              {
                id: mid,
                player_id: p.id,
                day_key: dayKey,
                cards,
                rerolls_used: 0,
                locked: false,
              },
            ],
            { ignoreDuplicates: true }
          );
        }

        await this.updateGlobalConfig((cur) => {
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") return undefined;
          return {
            ...cur,
            seasonStatus: "active",
            thighsInitialized: true,
            thighsInitState: "done",
            thighsInitAt: 0,
            activeDayKey: dayKey,
            manualDayOverride: false,
            sceneOverride: cur.sceneOverride === "trial" ? "auto" : cur.sceneOverride,
          };
        });
        window.PartyFX.playTone("win");
        window.PartyApp.toast(`🎉 已完成全員 ${initPts} PT 補齊與秘密大腿／二腿雙環配對！`);
        await window.PartyApp.refreshAll();
      });
    },

    async guardViewerTransition(previewCfg, previewSchedule, message, confirmLabel, onProceed, opts = {}) {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        if (opts.reRenderOnBlock) {
          window.PartyApp._lastMainHtml = "";
          window.PartyApp.render();
        }
        return false;
      }
      const effMs = window.PartyEngine.getEffectiveNowMs(previewCfg, window.PartyDB.serverNowMs);
      const nextSc = window.PartyEngine.resolveScene(previewCfg, previewSchedule, effMs);
      if (nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer") {
        if (opts.reRenderBeforeModal) {
          window.PartyApp._lastMainHtml = "";
          window.PartyApp.render();
        }
        window.PartyApp.confirmModal(
          "⚠️ 將立即觸發不可逆終局結算！",
          message,
          confirmLabel,
          onProceed,
          true
        );
        return false;
      }
      await onProceed();
      return true;
    },

    async setSceneOverride(mode, { skipViewerGuard = false } = {}) {
      if (!skipViewerGuard) {
        const ctx = window.PartyApp.getContext();
        const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！若要重新測試請至「🧪 彩排重置」清空資料。");
          return;
        }
        const previewG = { ...curG, seasonStatus: "active", sceneOverride: mode };
        const effMs = window.PartyEngine.getEffectiveNowMs(previewG, window.PartyDB.serverNowMs);
        const nextSc = window.PartyEngine.resolveScene(previewG, ctx.schedule, effMs);
        if (nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer") {
          window.PartyApp.confirmModal(
            "⚠️ 將立即觸發不可逆終局結算！",
            mode === "auto"
              ? "切回自動排程後，目前時間已落入「🏆 終局頒獎典禮 (Viewer)」，系統將立刻永久鎖定總榜並公開所有人秘密大腿！確定繼續？"
              : "切換至「🏆 終局頒獎典禮 (Viewer)」後，系統將立刻永久鎖定總榜並公開所有人秘密大腿！確定繼續？",
            "🏆 確定切換並結算",
            () => this.setSceneOverride(mode, { skipViewerGuard: true }),
            true
          );
          return;
        }
      }
      return window.PartyDB.withLock("gm_scene_override", async () => {
        const prevCtx = window.PartyApp.getContext();
        const prevG = { ...CFG.DEFAULTS, ...(prevCtx.globalCfg || {}) };
        const prevEffMs = window.PartyEngine.getEffectiveNowMs(prevG, window.PartyDB.serverNowMs);
        const prevScene = window.PartyEngine.resolveScene(prevG, prevCtx.schedule, prevEffMs).scene;

        let blocked = false;
        let nextG = null;
        await this.updateGlobalConfig((cur) => {
          blocked = false;
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") {
            blocked = true;
            return undefined;
          }
          nextG = { ...cur, seasonStatus: "active", sceneOverride: mode };
          return nextG;
        });
        if (blocked) {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！若要重新測試請至「🧪 彩排重置」清空資料。");
          return;
        }
        const gmCtx = window.PartyApp.getContext();
        const mergedNextG = { ...CFG.DEFAULTS, ...(nextG || gmCtx.globalCfg || {}), sceneOverride: mode };
        const nextEffMs = window.PartyEngine.getEffectiveNowMs(mergedNextG, window.PartyDB.serverNowMs);
        const nextSc = window.PartyEngine.resolveScene(mergedNextG, gmCtx.schedule, nextEffMs);
        // 僅在解析後場景真的改變時才寫入 /notif_feed（含「回到排程」切回遊戲時段，並帶 dedupBucket: "scenes" 防喚醒重複通知！）
        if (nextSc.scene && nextSc.scene !== prevScene) {
          window.PartyDB.pushNotifEvent({
            kind: "scene_switch",
            actorId: gmCtx.me?.id || "",
            title: `🎬 活動切換至【${nextSc.label}】`,
            body: "GM 已切換全場活動時段，快打開 App 查看最新舞台！",
            payload: { action: "open_stage", scene: nextSc.scene },
            dedupBucket: "scenes",
            dedupKey: nextSc.scene,
          });
        }
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    confirmOrShiftSchedule(deltaMin, reset = false) {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const nextOff = reset ? 0 : (Number(curG.scheduleOffsetMinutes) || 0) + deltaMin;
      const previewG = { ...curG, scheduleOffsetMinutes: nextOff };
      const effMs = window.PartyEngine.getEffectiveNowMs(previewG, window.PartyDB.serverNowMs);
      const nextSc = window.PartyEngine.resolveScene(previewG, ctx.schedule, effMs);
      if (nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer") {
        window.PartyApp.confirmModal(
          "⚠️ 將立即觸發不可逆終局結算！",
          `調整排程偏移至 ${nextOff} 分鐘後，系統將立刻進入「🏆 終局頒獎典禮 (Viewer)」，自動鎖定總榜並公開所有人秘密大腿，確定繼續？`,
          "🏆 確定調整並結算",
          () => this.shiftSchedule(deltaMin, reset, { requireNoViewer: false }),
          true
        );
        return;
      }
      this.shiftSchedule(deltaMin, reset, { requireNoViewer: true });
    },

    async shiftSchedule(deltaMin, reset = false, opts = {}) {
      return window.PartyDB.withLock("gm_time_ctrl", async () => {
        const ctx = window.PartyApp.getContext();
        let nextOff = 0;
        let blocked = false;
        let viewerBlocked = false;
        await this.updateGlobalConfig((cur) => {
          blocked = false;
          viewerBlocked = false;
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") {
            blocked = true;
            return undefined;
          }
          nextOff = reset ? 0 : (Number(cur.scheduleOffsetMinutes) || 0) + deltaMin;
          const next = { ...cur, scheduleOffsetMinutes: nextOff };
          if (opts?.requireNoViewer) {
            const prevEff = window.PartyEngine.getEffectiveNowMs(cur, window.PartyDB.serverNowMs);
            const prevSc = window.PartyEngine.resolveScene(cur, ctx.schedule, prevEff);
            const nextEff = window.PartyEngine.getEffectiveNowMs(next, window.PartyDB.serverNowMs);
            const nextSc = window.PartyEngine.resolveScene(next, ctx.schedule, nextEff);
            if (nextSc.scene === "viewer" && prevSc.scene !== "viewer") {
              viewerBlocked = true;
              return undefined;
            }
          }
          return next;
        });
        if (blocked) {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        if (viewerBlocked) {
          window.PartyApp.toast("⚠️ 此調整將直接跨入終局結算時段，請重新點擊確認！");
          await window.PartyApp.refreshAll();
          return;
        }
        window.PartyApp.toast(`排程時間偏移已設為 ${nextOff} 分鐘（跨年煙火不順延）`);
        await window.PartyApp.refreshAll();
      });
    },

    async shiftTimeTravel(deltaMin, reset = false, opts = {}) {
      return window.PartyDB.withLock("gm_time_ctrl", async () => {
        const ctx = window.PartyApp.getContext();
        let updatedCfg = null;
        let effMs = 0;
        let natDay = "2026-12-31";
        let blocked = false;
        let viewerBlocked = false;
        await this.updateGlobalConfig((cur) => {
          blocked = false;
          viewerBlocked = false;
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") {
            blocked = true;
            return undefined;
          }
          const next = {
            ...cur,
            timeTravelOffsetMinutes: reset ? 0 : (Number(cur.timeTravelOffsetMinutes) || 0) + deltaMin,
            manualDayOverride: false,
          };
          effMs = window.PartyEngine.getEffectiveNowMs(next, window.PartyDB.serverNowMs);
          if (opts?.requireNoViewer) {
            const prevEff = window.PartyEngine.getEffectiveNowMs(cur, window.PartyDB.serverNowMs);
            const prevSc = window.PartyEngine.resolveScene(cur, ctx.schedule, prevEff);
            const nextSc = window.PartyEngine.resolveScene(next, ctx.schedule, effMs);
            if (nextSc.scene === "viewer" && prevSc.scene !== "viewer") {
              viewerBlocked = true;
              return undefined;
            }
          }
          natDay = window.PartyEngine.computeNaturalPartyDayKey(effMs, ctx.schedule, next);
          next.activeDayKey = natDay;
          updatedCfg = next;
          return next;
        });
        if (blocked) {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        if (viewerBlocked || !updatedCfg) {
          if (viewerBlocked) {
            window.PartyApp.toast("⚠️ 此快轉將直接跨入終局結算時段，請重新點擊確認！");
          }
          await window.PartyApp.refreshAll();
          return;
        }
        const sc = window.PartyEngine.resolveScene(updatedCfg, ctx.schedule, effMs);
        if (sc.scene !== "pre_event" && sc.scene !== "pre_checkin" && sc.scene !== "viewer") {
          await window.PartyEngine.executeDailyMorningRefresh(
            natDay,
            { ...ctx, globalCfg: updatedCfg },
            { manual: false, forceSyncDay: true, ensureMissions: true }
          );
        }
        window.PartyApp.toast(`🚀 模擬時間已調至：${window.PartyEngine.formatDateTimeFriendly(effMs)}（活動日：${natDay}）`);
        await window.PartyApp.refreshAll();
      });
    },

    async jumpNearScheduleLaunch() {
      return window.PartyDB.withLock("gm_time_ctrl", async () => {
        const ctx = window.PartyApp.getContext();
        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (g.seasonStatus === "settled" || g.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算！如需彩排開賽倒數請先清空彩排。");
          return;
        }
        const slots = window.PartyEngine.getNormalizedSlots(ctx.schedule, g);
        if (!slots.length) return;
        const targetMs = slots[0].startMs - 20000; // 開賽前 20 秒
        const diffMin = Math.round(((targetMs - window.PartyDB.serverNowMs) / 60000) * 100) / 100;
        const firstDay = window.PartyEngine.taipeiParts(slots[0].startMs).dateKey;
        await this.updateGlobalConfig((cur) => {
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") return undefined;
          return {
            ...cur,
            timeTravelOffsetMinutes: diffMin,
            sceneOverride: "auto",
            seasonStatus: "active",
            manualDayOverride: false,
            activeDayKey: firstDay,
          };
        });
        window.PartyApp.toast("🎯 已跳轉至排程開賽前 20 秒！可切去「遊戲舞台」觀看倒數歸零自動開服！");
        await window.PartyApp.refreshAll();
      });
    },

    async toggleDeviceLock() {
      return window.PartyDB.withLock("gm_device_lock", async () => {
        let enabled = true;
        await this.updateGlobalConfig((cur) => {
          enabled = !cur.enforceDeviceLock;
          return { ...cur, enforceDeviceLock: enabled };
        });
        window.PartyApp.toast(
          enabled
            ? "🔒 已開啟【單機角色綁定鎖】！每個角色限綁定 1 台手機登入"
            : "🧪 已切換為【Web 測試彈性模式】！允許單機自由切換測試"
        );
        await window.PartyApp.refreshAll();
      });
    },

    async unbindPlayerDevice(playerId) {
      await window.PartyDB.update("players", `id=eq.${encodeURIComponent(playerId)}`, {
        bound_device_id: "",
      });
      window.PartyApp.toast("🔓 已解除該角色的裝置綁定！玩家可於新手機重新登入綁定");
      await window.PartyApp.refreshAll();
    },

    confirmDeletePlayer(playerId) {
      const ctx = window.PartyApp.getContext();
      const p = (ctx.players || []).find((x) => x.id === playerId);
      if (!p) {
        window.PartyApp.toast("ℹ️ 該帳號已不存在（若是檢舉紀錄，請直接點「已處理結案」）。");
        return;
      }
      if (playerId === ctx.me?.id) {
        window.PartyApp.toast("⚠️ 無法在此刪除自己目前的 GM 帳號，請至個人主頁管理。");
        return;
      }
      const inPlaying = (ctx.tables || []).some(
        (t) =>
          (t.status === "playing" || t.status === "settling") &&
          (t.participants || []).some((x) => x.id === playerId && !x.forfeited)
      );
      window.PartyApp.confirmModal(
        "🗑️ 刪除玩家帳號",
        `確定要永久刪除【${p.name}】嗎？\n將一併清除他的積分帳本、任務、徽章、認證申請與尚未開賽的賽桌／應援預測；被抽到他當秘密大腿的人會自動補抽新人選。${
          inPlaying ? "\n⚠️ 他目前正在對戰中，系統會先替他棄權。" : ""
        }\n此動作無法復原！`,
        "🗑️ 確定刪除",
        () => this.deletePlayerAccount(playerId),
        true
      );
    },

    async deletePlayerAccount(playerId, opts = {}) {
      return window.PartyDB.withLock(`del_player_${playerId}`, async () => {
        const ctx = window.PartyApp.getContext();
        const victim = (ctx.players || []).find((x) => x.id === playerId);
        const isSelf = playerId === ctx.me?.id;
        if (!victim || (isSelf && !opts.allowSelf)) return;
        const enc = encodeURIComponent(playerId);

        // 1. 進行中賽桌：共用 PartyGamesUI 統一退場結算器（完整支援 7 款遊戲、theme_responses 聯網開牌與 AI 接手）；集結中賽桌：移出或原子取消
        for (const t of ctx.tables || []) {
          const inTbl = (t.participants || []).some((x) => x.id === playerId);
          if (t.status === "open") {
            if (t.host_id === playerId) {
              const cancelTx = await window.PartyDB.transactRow("tables", t.id, (cur) => {
                if (!cur || cur.status !== "open") return undefined;
                cur.status = "cancelled";
                return cur;
              });
              if (cancelTx.committed) {
                const tCheers = (ctx.cheers || []).filter((c) => c.table_id === t.id);
                for (const c of tCheers) {
                  await window.PartyDB.remove("ledger", `id=eq.${encodeURIComponent(`chr_entry_${c.id}`)}`).catch(() => {});
                  await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
                }
              }
            } else if (inTbl) {
              await window.PartyDB.transactRow("tables", t.id, (cur) => {
                if (!cur || cur.status !== "open") return undefined;
                cur.participants = (cur.participants || []).filter((x) => x.id !== playerId);
                return cur;
              });
            }
          } else if (
            (t.status === "playing" || t.status === "settling") &&
            (t.participants || []).some((x) => x.id === playerId && !x.forfeited)
          ) {
            if (window.PartyGamesUI?.forfeitOrRemovePlayerFromTable) {
              await window.PartyGamesUI.forfeitOrRemovePlayerFromTable(
                t.id,
                playerId,
                victim.name,
                ctx,
                { reasonLog: `🗑️ ${victim.name} 帳號已移除`, skipRefresh: true, bypassSceneCheck: true }
              );
            }
          }
        }

        if (isSelf) {
          window.PartyApp._selfDeletingPlayerId = playerId;
          window.PartyApp.toast("⏳ 正在永久註銷帳號與清理紀錄，請稍候…");
        }
        try {
        // 1.5 先刪除玩家本體，再清理帳本與任務！確保其他在線手機收到 SSE 後不會趁清表空檔把 init_300 與今日任務重建成永久孤兒列！
        try {
          await window.PartyDB.remove("players", `id=eq.${enc}`);
        } catch (_) {
          window.PartyApp.toast("⚠️ 網路不穩，刪除帳號失敗，請重試！");
          return;
        }

        // 2. 清除應援預測、帳本、任務、徽章、殘留互動回覆與受影響的待認證申請
        const myCheers = (ctx.cheers || []).filter((c) => c.supporter_id === playerId);
        for (const c of myCheers) {
          await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
        }
        await window.PartyDB.remove("ledger", `player_id=eq.${enc}`).catch(() => {});
        await window.PartyDB.remove("missions", `player_id=eq.${enc}`).catch(() => {});
        await window.PartyDB.remove("badges_awarded", `player_id=eq.${enc}`).catch(() => {});
        // 清理該玩家的互動回覆，但保留《實體小人攻防戰》全隊共用打卡紀錄（fig_h* 改掛 __team__，避免洗掉全隊收繳進度！）
        const myResponses =
          (await window.PartyDB.select("theme_responses", `player_id=eq.${enc}`, {
            forceNetwork: true,
          }).catch(() => null)) || (ctx.themeResponses || []).filter((r) => r.player_id === playerId);
        for (const r of myResponses) {
          if (String(r.step_key || "").startsWith("fig_h")) {
            await window.PartyDB.update("theme_responses", `id=eq.${encodeURIComponent(r.id)}`, {
              player_id: "__team__",
            }).catch(() => {});
          } else {
            await window.PartyDB.remove("theme_responses", `id=eq.${encodeURIComponent(r.id)}`).catch(() => {});
          }
        }
        // 同步清除指向該帳號的 UGC 檢舉紀錄（payload.targetId === playerId）
        const relatedUgc = (ctx.themeResponses || []).filter(
          (r) => r.session_id === "ugc_reports" && r.payload?.targetId === playerId
        );
        for (const rep of relatedUgc) {
          await window.PartyDB.remove("theme_responses", `id=eq.${encodeURIComponent(rep.id)}`).catch(() => {});
        }
        // 同步清除進行中《誰是臥底》《多數決》《分享偵探》裡「別人投給／猜到被刪帳號」的懸空選票，避免計票漏失或顯示空白對象
        for (const s of ctx.themeSessions || []) {
          if (s.status === "finished") continue;
          if (
            s.theme_type !== "undercover" &&
            s.theme_type !== "poll_minority" &&
            s.theme_type !== "share_2026_2027"
          ) {
            continue;
          }
          const sResps =
            (await window.PartyDB.select(
              "theme_responses",
              `session_id=eq.${encodeURIComponent(s.id)}`,
              { forceNetwork: true }
            ).catch(() => null)) || (ctx.themeResponses || []).filter((r) => r.session_id === s.id);
          const shareActiveStep =
            s.theme_type === "share_2026_2027" &&
            !s.state?.revealed &&
            s.state?.year &&
            Number.isFinite(s.state?.idx)
              ? `${s.state.year}_${s.state.idx}`
              : "";
          for (const r of sResps) {
            if (r.player_id === playerId) continue;
            const hitTarget =
              (s.theme_type === "undercover" && r.payload?.targetId === playerId) ||
              (s.theme_type === "poll_minority" && r.payload?.pick === playerId) ||
              (s.theme_type === "share_2026_2027" &&
                shareActiveStep &&
                r.step_key === shareActiveStep &&
                r.payload?.ownerPick === playerId);
            if (hitTarget) {
              await window.PartyDB.remove("theme_responses", `id=eq.${encodeURIComponent(r.id)}`).catch(() => {});
            }
          }
        }
        const myClaims = (ctx.claims || []).filter((c) => c.applicant_id === playerId);
        for (const c of myClaims) {
          await window.PartyDB.remove("claim_approvals", `claim_id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
          await window.PartyDB.remove("claims", `id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
        }
        await window.PartyDB.remove("claim_approvals", `approver_id=eq.${enc}`).catch(() => {});
        // 清理他人待認證申請中指向被刪帳號的當事人／見證人（透過 CAS 確認仍為 pending，絕不誤刪剛通過的認證！）
        for (const c of ctx.claims || []) {
          if (c.status !== "pending" || c.applicant_id === playerId) continue;
          const isTarget = c.target_id === playerId;
          const wits = Array.isArray(c.witness_ids) ? c.witness_ids : [];
          const inWits = wits.includes(playerId);
          if (isTarget) {
            const delTx = await window.PartyDB.transactRow("claims", c.id, (cur) =>
              cur && cur.status === "pending" ? null : undefined
            ).catch(() => ({ committed: false }));
            if (delTx.committed) {
              await window.PartyDB.remove("claim_approvals", `claim_id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
            }
          } else if (inWits) {
            const nextWits = wits.filter((id) => id !== playerId);
            const needW =
              c.claim_type === "hidden_mission"
                ? Math.max(1, (Number(c.required_approvals) || 2) - 1)
                : Math.max(1, Number(c.required_approvals) || 1);
            if (nextWits.length < needW) {
              const delTx = await window.PartyDB.transactRow("claims", c.id, (cur) =>
                cur && cur.status === "pending" ? null : undefined
              ).catch(() => ({ committed: false }));
              if (delTx.committed) {
                await window.PartyDB.remove("claim_approvals", `claim_id=eq.${encodeURIComponent(c.id)}`).catch(() => {});
              }
            } else {
              await window.PartyDB.transactRow("claims", c.id, (cur) => {
                if (!cur || cur.status !== "pending") return undefined;
                cur.witness_ids = (cur.witness_ids || []).filter((id) => id !== playerId);
                return cur;
              }).catch(() => {});
            }
          }
        }

        // 3. 主題房移出參與名單（維持 roundsByYear[year] 為陣列、清理臥底 roles 與防誤播雷擊、重算六關雙倍代表！）
        for (const s of ctx.themeSessions || []) {
          if (s.status !== "finished" && (s.participants || []).includes(playerId)) {
            let shareClearedStepKey = "";
            let shareShouldEvalMindreader = false;
            const tx = await window.PartyDB.transactRow("theme_sessions", s.id, (cur) => {
              shareClearedStepKey = "";
              shareShouldEvalMindreader = false;
              if (!cur) return undefined;
              cur.participants = (cur.participants || []).filter((id) => id !== playerId);
              if (cur.state) {
                const st = { ...cur.state };
                if (cur.theme_type === "undercover" && Array.isArray(st.aliveIds)) {
                  const oldIdx = st.aliveIds.indexOf(playerId);
                  st.aliveIds = st.aliveIds.filter((id) => id !== playerId);
                  if (st.roles && typeof st.roles === "object") {
                    const nextRoles = { ...st.roles };
                    delete nextRoles[playerId];
                    st.roles = nextRoles;
                  }
                  if (st.speakerStartId === playerId && st.aliveIds.length > 0) {
                    st.speakerStartId = st.aliveIds[Math.max(0, oldIdx) % st.aliveIds.length];
                  }
                  if (!st.gameOver && st.roles && st.aliveIds.length > 0) {
                    const roleOf = (id) => (typeof st.roles[id] === "string" ? st.roles[id] : st.roles[id]?.type);
                    const badAlive = st.aliveIds.filter((id) => roleOf(id) === "spy" || roleOf(id) === "blank").length;
                    const goodAlive = st.aliveIds.filter((id) => roleOf(id) === "civilian" || roleOf(id) === "civ").length;
                    if (badAlive === 0 || badAlive >= goodAlive || (st.aliveIds.length <= 2 && badAlive > 0)) {
                      st.gameOver = true;
                      const outcome = badAlive === 0 ? "civilian_win" : "spy_win";
                      st.winnerSide = badAlive === 0 ? "civ" : "spy";
                      st.lastResultMsg = "（玩家帳號已移除，系統自動結束本局，請 Host 開新一局）";
                      const prevGh = Array.isArray(st.gameHistory) ? st.gameHistory : [];
                      if (!prevGh.some((g) => g.gameSeq === st.gameSeq)) {
                        st.gameHistory = [
                          ...prevGh,
                          {
                            gameSeq: st.gameSeq || 1,
                            outcome,
                            civWord: st.civWord || "",
                            spyWord: st.spyWord || "",
                            aliveIds: [...st.aliveIds],
                            roles: { ...st.roles },
                            abortedByDelete: true,
                          },
                        ];
                      }
                    }
                  }
                }
                if (cur.theme_type === "share_2026_2027" && Array.isArray(st.items)) {
                  const oldLen = st.items.length;
                  const curIdx = Number.isFinite(st.idx) ? st.idx : 0;
                  const wasLeaderboard = curIdx >= oldLen;
                  const deletedCurUnrevealed =
                    !wasLeaderboard && !st.revealed && st.items[curIdx]?.ownerId === playerId;
                  if (deletedCurUnrevealed && st.year) {
                    shareClearedStepKey = `${st.year}_${curIdx}`;
                  }
                  st.items = st.items.filter((it, idx) => {
                    if (it.ownerId !== playerId) return true;
                    if (idx < curIdx) return true;
                    if (idx === curIdx && st.revealed) return true;
                    return false;
                  });
                  if (wasLeaderboard) {
                    // 已經在結算風雲榜：絕不倒帶回最後一題！
                    st.idx = st.items.length;
                  } else if (st.idx >= st.items.length && st.items.length > 0) {
                    st.idx = st.items.length - 1;
                    st.revealed = true;
                    if (deletedCurUnrevealed) shareShouldEvalMindreader = true;
                  }
                  // 注意：roundsByYear[year] 必須保持為 Array（與 startShareRound 一致，不可寫成 Object 破壞風雲榜！）
                  if (st.roundsByYear && st.year && Array.isArray(st.roundsByYear[st.year])) {
                    st.roundsByYear = {
                      ...st.roundsByYear,
                      [st.year]: [...st.items],
                    };
                  }
                }
                if (cur.theme_type === "wavelength" && !st.revealed) {
                  if ((cur.participants || []).length < 2) {
                    cur.status = "lobby";
                    delete st.prompt;
                    delete st.target;
                    st.presenterId = null;
                  } else if (st.presenterId === playerId) {
                    st.presenterId = cur.participants[0] || null;
                  }
                }
                if (cur.theme_type === "find_figurine" && (st.half || 1) < 3) {
                  if (Array.isArray(st.teamA)) st.teamA = st.teamA.filter((id) => id !== playerId);
                  if (Array.isArray(st.teamB)) st.teamB = st.teamB.filter((id) => id !== playerId);
                }
                if (
                  cur.theme_type === "physical_6stages" &&
                  (st.teamsInitialized || Array.isArray(st.redTeam) || Array.isArray(st.blueTeam))
                ) {
                  const nextRed = Array.isArray(st.redTeam) ? st.redTeam.filter((id) => id !== playerId) : [];
                  const nextBlue = Array.isArray(st.blueTeam) ? st.blueTeam.filter((id) => id !== playerId) : [];
                  st.redTeam = nextRed;
                  st.blueTeam = nextBlue;
                  if (nextRed.length === nextBlue.length) {
                    st.doubleRepId = null;
                  } else {
                    const smaller = nextRed.length < nextBlue.length ? nextRed : nextBlue;
                    if (!st.doubleRepId || !smaller.includes(st.doubleRepId)) {
                      st.doubleRepId = smaller[0] || null;
                    }
                  }
                }
                cur.state = st;
              }
              return cur;
            }).catch(() => ({ committed: false }));
            // 若剛刪掉分享會正在進行的未揭曉題目，同步清掉該 step_key 的舊投票避免套用到遞補的下一個故事！
            if (tx?.committed && shareClearedStepKey) {
              await window.PartyDB.remove(
                "theme_responses",
                `session_id=eq.${encodeURIComponent(s.id)}&step_key=eq.${encodeURIComponent(shareClearedStepKey)}`
              ).catch(() => {});
            }
            if (
              tx?.committed &&
              shareShouldEvalMindreader &&
              tx.snapshot?.state &&
              window.ThemeGamesUI?.evaluateShareMindreader
            ) {
              const dayKey = window.PartyApp.getEffectiveDayKey
                ? window.PartyApp.getEffectiveDayKey(ctx)
                : ctx.globalCfg?.activeDayKey || "2026-12-31";
              await window.ThemeGamesUI.evaluateShareMindreader(
                s.id,
                tx.snapshot.state,
                tx.snapshot.participants || [],
                dayKey
              ).catch(() => {});
            }
          }
        }

        // 4. 玩家本體已於步驟 1.5 先行刪除（防止其他裝置重建孤兒帳本／任務）

        // 5. 被抽到他當大腿／二腿的玩家：從雲端重撈最新名單並只替受影響者補抽（終局結算中／已完成則鎖定不再重抽！）
        if (ctx.globalCfg?.seasonStatus !== "settled" && ctx.globalCfg?.seasonStatus !== "settling") {
          const freshPlayers =
            (await window.PartyDB.select("players", "order=joined_at.asc", {
              forceNetwork: true,
            }).catch(() => null)) || (ctx.players || []).filter((x) => x.id !== playerId);
          const survivors = freshPlayers.filter((x) => x.id !== playerId);
          for (let si = 0; si < survivors.length; si++) {
            const p = survivors[si];
            const patch = {};
            const pool = survivors.filter((c) => c.id !== p.id);
            let nextThigh = p.thigh_id;
            let nextSecond = p.second_thigh_id;
            if (nextThigh === playerId) {
              const pr = window.PartyEngine.assignSingleLatecomerThighs(
                p.id,
                survivors,
                nextSecond && nextSecond !== playerId ? nextSecond : null
              );
              const candidate =
                pr.second_thigh_id && pr.second_thigh_id !== nextSecond
                  ? pr.second_thigh_id
                  : pr.thigh_id && pr.thigh_id !== nextSecond
                  ? pr.thigh_id
                  : null;
              nextThigh = candidate;
              if (!nextThigh && nextSecond && nextSecond !== playerId && pool.some((c) => c.id === nextSecond)) {
                nextThigh = nextSecond;
                nextSecond = null;
                patch.second_thigh_id = null;
              }
              patch.thigh_id = nextThigh;
            }
            if (nextSecond === playerId || (nextSecond && nextSecond === nextThigh)) {
              const pr2 = window.PartyEngine.assignSingleLatecomerThighs(
                p.id,
                survivors,
                nextThigh || null
              );
              nextSecond = pr2.second_thigh_id && pr2.second_thigh_id !== nextThigh ? pr2.second_thigh_id : null;
              patch.second_thigh_id = nextSecond;
            }
            if (Object.keys(patch).length) {
              const uRes = await window.PartyDB.update(
                "players",
                `id=eq.${encodeURIComponent(p.id)}`,
                patch
              ).catch(() => null);
              if (uRes) survivors[si] = { ...p, ...patch };
            }
          }
        }
        } finally {
          if (isSelf && window.PartyApp._selfDeletingPlayerId === playerId) {
            window.PartyApp._selfDeletingPlayerId = "";
          }
        }

        this.manualTargetIds.delete(playerId);
        if (this.auditPlayerFilter === playerId) this.auditPlayerFilter = "";
        window.PartyFX.playTone("bell");
        if (isSelf) {
          window.PartyApp.logoutSwitchAccount();
          window.PartyApp.toast("🗑️ 已永久註銷並刪除你的帳號與全部相關資料！");
        } else {
          window.PartyApp.toast(`🗑️ 已刪除帳號【${victim.name}】並清理相關紀錄！`);
        }
        await window.PartyApp.refreshAll();
      });
    },

    async dismissUgcReport(reportId) {
      await window.PartyDB.remove("theme_responses", `id=eq.${encodeURIComponent(reportId)}`);
      window.PartyApp.toast("✅ 已結案移除該筆檢舉紀錄");
      await window.PartyApp.refreshAll();
    },

    async saveGlobalParams() {
      const ctx = window.PartyApp.getContext();
      const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      const txt = (id, fallback) => {
        const el = document.getElementById(id);
        if (!el) return fallback;
        return el.value.trim() || fallback;
      };
      const num = (id, minV, fallback) => {
        const el = document.getElementById(id);
        if (!el || String(el.value).trim() === "") return fallback;
        const v = Math.round(Number(el.value));
        return Number.isFinite(v) && v >= minV ? v : fallback;
      };

      g.eventTitle = txt("cfg-event-title", g.eventTitle || "跨年英雄紀元");
      g.shareLabelA = txt("cfg-share-label-a", g.shareLabelA || "2026 回顧");
      g.shareLabelB = txt("cfg-share-label-b", g.shareLabelB || "2027 展望");
      g.sharePromptA = txt("cfg-share-prompt-a", g.sharePromptA || "2026 年最值得分享的一件事");
      g.sharePromptB = txt("cfg-share-prompt-b", g.sharePromptB || "2027 年最想完成的一件事");

      g.partyEntryPts = num("cfg-play-entry", 5, g.partyEntryPts || 15);
      g.partyCheerPts = num("cfg-cheer-entry", 5, g.partyCheerPts || 10);
      g.initialPoints = num("cfg-init-pts", 0, g.initialPoints ?? 100);
      g.partyPartPts = num("cfg-part-pts", 0, g.partyPartPts ?? 5);
      g.maxScoringPlaysPerGamePerDay = num("cfg-max-plays", 1, g.maxScoringPlaysPerGamePerDay || 3);
      g.maxCheersPerGamePerDay = num("cfg-max-cheers", 1, g.maxCheersPerGamePerDay || 3);
      g.hiddenMissionPoints = num("cfg-mission-pts", 5, g.hiddenMissionPoints || 35);
      g.nyeGiftPoints = num("cfg-nyegift-pts", 5, g.nyeGiftPoints || 50);

      const newJoinPin = document.getElementById("cfg-join-pin")?.value.trim();
      if (newJoinPin) g.partyJoinPin = newJoinPin;
      const newPin = document.getElementById("cfg-gm-pin")?.value.trim();
      if (newPin) g.gmPin = newPin;

      g.villaInfo = {
        ...(g.villaInfo || {}),
        wifiSsid: document.getElementById("cfg-wifi-ssid")?.value.trim() ?? g.villaInfo?.wifiSsid ?? "",
        wifiPass: document.getElementById("cfg-wifi-pass")?.value.trim() ?? g.villaInfo?.wifiPass ?? "",
        doorCode: document.getElementById("cfg-door-code")?.value.trim() ?? g.villaInfo?.doorCode ?? "",
        mapUrl: document.getElementById("cfg-villa-map")?.value.trim() ?? g.villaInfo?.mapUrl ?? "",
        address: document.getElementById("cfg-villa-addr")?.value.trim() ?? g.villaInfo?.address ?? "",
        notes: document.getElementById("cfg-villa-notes")?.value.trim() ?? g.villaInfo?.notes ?? "",
      };

      return window.PartyDB.withLock("gm_save_params", async () => {
        let rotatedPinVer = null;
        if (newPin) window.PartyApp._rotatingGmPin = true;
        try {
          await this.updateGlobalConfig((cur) => {
            const prevPin = window.PartyApp.normalizePinCode
              ? window.PartyApp.normalizePinCode(cur.gmPin || CFG.DEFAULT_GM_PIN)
              : String(cur.gmPin || CFG.DEFAULT_GM_PIN).trim();
            // 未填新密碼時務必沿用伺服器最新 cur.gmPin，避免多台 GM 舊快取互蓋並誤升 gmPinVersion！
            const finalPin = newPin || cur.gmPin || CFG.DEFAULT_GM_PIN;
            const nextPinNorm = window.PartyApp.normalizePinCode
              ? window.PartyApp.normalizePinCode(finalPin)
              : String(finalPin).trim();
            const curPinVer = Number(cur.gmPinVersion) || 1;
            const nextPinVer = nextPinNorm && nextPinNorm !== prevPin ? curPinVer + 1 : curPinVer;
            rotatedPinVer = nextPinVer !== curPinVer ? nextPinVer : null;
            return {
              ...cur,
              eventTitle: g.eventTitle,
              shareLabelA: g.shareLabelA,
              shareLabelB: g.shareLabelB,
              sharePromptA: g.sharePromptA,
              sharePromptB: g.sharePromptB,
              partyEntryPts: g.partyEntryPts,
              partyCheerPts: g.partyCheerPts,
              initialPoints: g.initialPoints,
              partyPartPts: g.partyPartPts,
              maxScoringPlaysPerGamePerDay: g.maxScoringPlaysPerGamePerDay,
              maxCheersPerGamePerDay: g.maxCheersPerGamePerDay,
              hiddenMissionPoints: g.hiddenMissionPoints,
              nyeGiftPoints: g.nyeGiftPoints,
              partyJoinPin: g.partyJoinPin,
              gmPin: finalPin,
              gmPinVersion: nextPinVer,
              villaInfo: g.villaInfo,
            };
          });
          if (rotatedPinVer !== null && window.PartyApp.setGmUnlocked) {
            window.PartyApp.setGmUnlocked(true, rotatedPinVer);
          }
        } finally {
          window.PartyApp._rotatingGmPin = false;
        }
        document.querySelectorAll("[data-dirty]").forEach((el) => delete el.dataset.dirty);
        const livePinEl = document.getElementById("cfg-gm-pin");
        if (livePinEl) livePinEl.value = "";
        window.PartyApp.toast(
          rotatedPinVer !== null
            ? "✅ 全域參數與主辦人通行碼已更新（其他裝置須以新密碼重新解鎖）！"
            : "✅ 全域參數、活動標題、額度與民宿資訊已同步更新！"
        );
        await window.PartyApp.refreshAll();
      });
    },

    async assignRoom(playerId, roomName) {
      await window.PartyDB.update("players", `id=eq.${encodeURIComponent(playerId)}`, {
        room: roomName,
      });
      window.PartyApp.toast(`已指派房間：${roomName || "未分配"}`);
      await window.PartyApp.refreshAll();
    },

    async saveRoomsList() {
      return window.PartyDB.withLock("gm_save_rooms", async () => {
        const raw = document.getElementById("cfg-rooms-textarea")?.value || "";
        const seenNames = new Set();
        const names = [];
        raw
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((n) => {
            if (!seenNames.has(n)) {
              seenNames.add(n);
              names.push(n);
            }
          });
        if (names.length === 0) {
          window.PartyApp.toast("⚠️ 請至少輸入 1 間房名再儲存！");
          return;
        }
        await this.updateGlobalConfig((cur) => {
          const prevByName = {};
          (cur.roomsList || []).forEach((r) => {
            if (r && r.name) prevByName[r.name] = r;
          });
          const nextRooms = names.map((name, idx) => {
            const old = prevByName[name];
            const item = { id: `R${idx + 1}`, name };
            if (old && Number.isFinite(Number(old.capacity)) && Number(old.capacity) > 0) {
              item.capacity = Number(old.capacity);
            }
            if (old && old.floor) item.floor = old.floor;
            return item;
          });
          return { ...cur, roomsList: nextRooms };
        });
        const liveTa = document.getElementById("cfg-rooms-textarea");
        if (liveTa) {
          delete liveTa.dataset.dirty;
          liveTa.value = names.join("\n");
        }
        window.PartyApp.toast("✅ 房型清單已更新！");
        await window.PartyApp.refreshAll();
      });
    },

    // ==================== 友善時鐘排程選擇器 (Friendly Date & Time Picker) ====================
    openFriendlyTimePicker(idx, field) {
      const ctx = window.PartyApp.getContext();
      const slots = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const slot = slots[idx];
      if (!slot) return;
      const curMs = window.PartyEngine.parseTaipeiMs(field === "start" ? slot.start : slot.end);
      const parts = window.PartyEngine.taipeiParts(curMs);
      this.pickerState = {
        idx,
        field,
        dateKey: parts.dateKey,
        hh: parts.hh,
        mi: parts.mi,
        chainNext: field === "end" && idx + 1 < slots.length,
        slotTitle: slot.title,
      };
      this.renderFriendlyTimePickerModal();
    },

    renderFriendlyTimePickerModal() {
      const st = this.pickerState;
      if (!st) return;
      const ctx = window.PartyApp.getContext();
      const slots = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const firstDateKey = window.PartyEngine.taipeiParts(
        window.PartyEngine.parseTaipeiMs(slots[0]?.start || st.dateKey)
      ).dateKey;
      const baseDayMs = window.PartyEngine.parseTaipeiMs(`${firstDateKey}T00:00`);
      const quickDays = [0, 1, 2, 3].map((d) =>
        window.PartyEngine.taipeiParts(baseDayMs + d * 86400000)
      );

      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");

      const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
      const mins = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

      box.innerHTML = `
        <div class="modal-head">
          <h3>🕒 設定${st.field === "start" ? "開始" : "結束"}時間</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div class="toast-inline" style="margin-bottom:10px;">
          時段：<b>${esc(st.slotTitle)}</b><br>
          已選時間：<b class="gold-text" style="font-size:16px;">${esc(st.dateKey)} ${esc(st.hh)}:${esc(st.mi)}</b>
        </div>

        <label class="sub-label">1. 快速點選活動天數（或手動選擇其他日期）：</label>
        <div class="grid-2-btns" style="margin-bottom:6px;">
          ${quickDays
            .map(
              (dp, i) => `<button type="button" class="btn ${st.dateKey === dp.dateKey ? "btn-gold" : "btn-secondary"} btn-xs"
                onclick="GMConsole.pickTpDate('${dp.dateKey}')">
                Day ${i + 1} (${dp.mm}/${dp.dd} 週${dp.wk})
              </button>`
            )
            .join("")}
        </div>
        <input type="date" class="input-dark" style="margin-bottom:10px;padding:6px 10px;" value="${esc(st.dateKey)}" onchange="GMConsole.pickTpDate(this.value)">

        <label class="sub-label">2. 點選小時 (00 ～ 23)：</label>
        <div class="tp-hour-grid" style="margin-bottom:10px;">
          ${hours
            .map(
              (h) => `<div class="tp-cell ${st.hh === h ? "active" : ""}" onclick="GMConsole.pickTpHour('${h}')">${h}時</div>`
            )
            .join("")}
        </div>

        <label class="sub-label">3. 點選分鐘：</label>
        <div class="tp-min-grid" style="margin-bottom:10px;">
          ${mins
            .map(
              (m) => `<div class="tp-cell ${st.mi === m ? "active" : ""}" onclick="GMConsole.pickTpMin('${m}')">${m}分</div>`
            )
            .join("")}
        </div>

        ${
          st.field === "end" && st.idx + 1 < slots.length
            ? `<label class="line-check-box" style="margin-bottom:10px;">
                 <input type="checkbox" ${st.chainNext ? "checked" : ""} onchange="GMConsole.pickerState.chainNext=this.checked">
                 <span>🔗 若下一段原本緊接在此時段後，一併自動對齊下一段的開始時間</span>
               </label>`
            : ""
        }

        <button class="btn btn-gold" style="width:100%;" onclick="GMConsole.applyFriendlyTimePicker()">
          ✅ 確定套用時間 (${esc(st.dateKey.slice(5).replace("-", "/"))} ${esc(st.hh)}:${esc(st.mi)})
        </button>
      `;
    },

    pickTpDate(dateKey) {
      if (!this.pickerState || !dateKey) return;
      this.pickerState.dateKey = dateKey;
      this.renderFriendlyTimePickerModal();
    },

    pickTpHour(hh) {
      if (!this.pickerState) return;
      this.pickerState.hh = hh;
      this.renderFriendlyTimePickerModal();
    },

    pickTpMin(mi) {
      if (!this.pickerState) return;
      this.pickerState.mi = mi;
      this.renderFriendlyTimePickerModal();
    },

    async applyFriendlyTimePicker() {
      const st = this.pickerState;
      if (!st) return;
      const ctx = window.PartyApp.getContext();
      const next = JSON.parse(
        JSON.stringify((ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE)
      );
      const item = next[st.idx];
      if (!item) return;

      const oldEnd = item.end;
      const newIso = `${st.dateKey}T${st.hh}:${st.mi}`;
      if (st.field === "start") {
        const oldStartMs = window.PartyEngine.parseTaipeiMs(item.start);
        const oldEndMs = window.PartyEngine.parseTaipeiMs(item.end);
        const newStartMs = window.PartyEngine.parseTaipeiMs(newIso);
        item.start = newIso;
        if (newStartMs >= oldEndMs) {
          const durMs = Math.max(30 * 60000, oldEndMs - oldStartMs);
          item.end = window.PartyEngine.taipeiParts(newStartMs + durMs).isoLocal;
        }
        item.day = window.PartyEngine.formatShortDateWeek(newStartMs);
      } else {
        const startMs = window.PartyEngine.parseTaipeiMs(item.start);
        const startParts = window.PartyEngine.taipeiParts(startMs);
        let newEndMs = window.PartyEngine.parseTaipeiMs(newIso);
        if (newEndMs <= startMs) {
          const endHour = Number(st.hh);
          const startHour = Number(startParts.hh);
          const isOvernightCross =
            st.dateKey === startParts.dateKey && startHour >= 18 && endHour <= 5;
          if (!isOvernightCross) {
            window.PartyApp.toast("⚠️ 結束時間不可早於開始時間，請重新選擇（跨午夜請選凌晨 00:00～05:59）！");
            return;
          }
          newEndMs += 86400000;
          window.PartyApp.toast("🌙 已自動判定跨午夜至隔日凌晨！");
        }
        const fixedEndIso = window.PartyEngine.taipeiParts(newEndMs).isoLocal;
        item.end = fixedEndIso;
        if (st.chainNext && next[st.idx + 1] && next[st.idx + 1].start === oldEnd) {
          const nextSlot = next[st.idx + 1];
          const oldNextStartMs = window.PartyEngine.parseTaipeiMs(nextSlot.start);
          const oldNextEndMs = window.PartyEngine.parseTaipeiMs(nextSlot.end);
          nextSlot.start = fixedEndIso;
          nextSlot.day = window.PartyEngine.formatShortDateWeek(newEndMs);
          if (newEndMs >= oldNextEndMs) {
            const nextDurMs = Math.max(30 * 60000, oldNextEndMs - oldNextStartMs);
            nextSlot.end = window.PartyEngine.taipeiParts(newEndMs + nextDurMs).isoLocal;
          }
        }
      }

      next.sort(
        (a, b) => window.PartyEngine.parseTaipeiMs(a.start) - window.PartyEngine.parseTaipeiMs(b.start)
      );
      this.pickerState = null;
      window.PartyGamesUI.closeModal();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      const commitPicker = async () => {
        return window.PartyDB.withLock("gm_schedule_edit", async () => {
          await window.PartyDB.transactRow("config", "schedule", () => ({
            key: "schedule",
            value: next,
          }));
          window.PartyFX.haptic("medium");
          window.PartyApp.toast("✅ 時段時間已更新並同步全場行事曆！");
          await window.PartyApp.refreshAll();
        });
      };
      await this.guardViewerTransition(
        curG,
        next,
        "修改此排程時間後，目前時間會直接落入「🏆 終局頒獎典禮 (Viewer)」，系統將立刻永久鎖定總榜！確定套用？",
        "🏆 確定修改並結算",
        commitPicker
      );
    },

    async updateSlotField(idx, field, val, inputId = "") {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        if (inputId) {
          const el = document.getElementById(inputId);
          if (el) delete el.dataset.dirty;
        }
        window.PartyApp._lastMainHtml = "";
        window.PartyApp.render();
        return;
      }
      const baseList = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const targetSlotId = baseList[idx]?.id || "";
      const applyFieldMut = (arr) => {
        const ti = targetSlotId ? arr.findIndex((s) => s.id === targetSlotId) : idx;
        if (ti < 0 || !arr[ti]) return false;
        if (field === "title") {
          arr[ti].title = String(val || "").trim() || arr[ti].title;
        } else if (field === "desc") {
          arr[ti].desc = String(val ?? "").trim();
        } else if (field === "scene") {
          arr[ti].scene = val;
          if (val === "nye_gift") arr[ti].themeType = "nye_checkin";
          else if (val !== "theme") arr[ti].themeType = "";
        } else {
          arr[ti][field] = val;
        }
        return true;
      };
      const next = JSON.parse(JSON.stringify(baseList));
      if (!applyFieldMut(next)) return;
      const commitSlot = async () => {
        // 採用 CAS 合併最新排程陣列（依 slot.id 精準套用），防輸入框 blur+立即點按鈕時與新增／平移互相覆寫！
        await window.PartyDB.transactRow("config", "schedule", (curRow) => {
          const liveArr = JSON.parse(
            JSON.stringify(
              curRow && Array.isArray(curRow.value) && curRow.value.length
                ? curRow.value
                : CFG.DEFAULT_SCHEDULE
            )
          );
          if (!applyFieldMut(liveArr)) return undefined;
          return { key: "schedule", value: liveArr };
        });
        if (inputId) {
          const el = document.getElementById(inputId);
          if (el) delete el.dataset.dirty;
        }
        window.PartyApp.toast("✅ 排程已自動儲存並同步玩家行事曆！");
        await window.PartyApp.refreshAll();
      };
      if (field === "scene") {
        await this.guardViewerTransition(
          curG,
          next,
          "將進行中的時段改為「🏆 終局結算開獎 (Viewer)」後，系統會立刻觸發不可逆終局結算並永久鎖定總榜！確定套用？",
          "🏆 確定切換並結算",
          commitSlot,
          { reRenderBeforeModal: true }
        );
        return;
      }
      await commitSlot();
    },

    async insertScheduleSlotBefore(idx) {
      return window.PartyDB.withLock("gm_schedule_edit", async () => {
        const ctx = window.PartyApp.getContext();
        const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        const localSched = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
        const anchorId = localSched[idx]?.id || "";
        let errToast = "";
        let appendedEnd = false;
        const tx = await window.PartyDB.transactRow("config", "schedule", (curRow) => {
          errToast = "";
          appendedEnd = false;
          const next = JSON.parse(
            JSON.stringify(
              curRow && Array.isArray(curRow.value) && curRow.value.length
                ? curRow.value
                : CFG.DEFAULT_SCHEDULE
            )
          );
          let targetIdx = anchorId ? next.findIndex((s) => s.id === anchorId) : idx;
          if (targetIdx < 0 || targetIdx >= next.length) {
            appendedEnd = true;
            const last = next[next.length - 1];
            const baseMs = last
              ? window.PartyEngine.parseTaipeiMs(last.end)
              : window.PartyEngine.parseTaipeiMs("2026-12-31T19:00");
            const startParts = window.PartyEngine.taipeiParts(baseMs);
            const endParts = window.PartyEngine.taipeiParts(baseMs + 90 * 60000);
            next.push({
              id: `s_custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              day: `${startParts.mm}/${startParts.dd} (${startParts.wk})`,
              start: startParts.isoLocal,
              end: endParts.isoLocal,
              scene: "party",
              themeType: "",
              title: "🎲 新增自由賽桌／活動時段",
              desc: "依排程自動切換",
            });
            return { key: "schedule", value: next };
          }

          const round5Min = (ms) => Math.round(ms / (5 * 60000)) * (5 * 60000);
          const cur = next[targetIdx];
          const curStartMs = window.PartyEngine.parseTaipeiMs(cur.start);
          const curEndMs = window.PartyEngine.parseTaipeiMs(cur.end);

          let newStartMs;
          let newEndMs;

          if (targetIdx === 0) {
            newStartMs = curStartMs - 60 * 60000;
            newEndMs = curStartMs;
          } else {
            const prev = next[targetIdx - 1];
            const prevStartMs = window.PartyEngine.parseTaipeiMs(prev.start);
            const prevEndMs = window.PartyEngine.parseTaipeiMs(prev.end);
            if (curStartMs - prevEndMs >= 15 * 60000) {
              newStartMs = prevEndMs;
              newEndMs = curStartMs;
            } else if (prevEndMs <= curStartMs && prevEndMs - prevStartMs >= 40 * 60000) {
              const splitMs = round5Min(
                prevEndMs - Math.min(60 * 60000, Math.floor((prevEndMs - prevStartMs) / 2))
              );
              if (curStartMs - splitMs >= 5 * 60000 && splitMs - prevStartMs >= 5 * 60000) {
                prev.end = window.PartyEngine.taipeiParts(splitMs).isoLocal;
                newStartMs = splitMs;
                newEndMs = curStartMs;
              }
            }
            if (newStartMs === undefined || newEndMs === undefined || newEndMs - newStartMs < 5 * 60000) {
              if (curEndMs - curStartMs < 10 * 60000) {
                errToast = "⚠️ 相鄰時段過短（不足 10 分鐘），請先調整時段長度再插入！";
                return undefined;
              }
              const halfSplit = round5Min(curStartMs + Math.floor((curEndMs - curStartMs) / 2));
              const splitMs = Math.min(curEndMs - 5 * 60000, Math.max(curStartMs + 5 * 60000, halfSplit));
              newStartMs = curStartMs;
              newEndMs = splitMs;
              cur.start = window.PartyEngine.taipeiParts(splitMs).isoLocal;
              cur.day = window.PartyEngine.formatShortDateWeek(splitMs);
            }
          }

          const sp = window.PartyEngine.taipeiParts(newStartMs);
          const ep = window.PartyEngine.taipeiParts(newEndMs);
          const inserted = {
            id: `s_ins_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            day: `${sp.mm}/${sp.dd} (${sp.wk})`,
            start: sp.isoLocal,
            end: ep.isoLocal,
            scene: "party",
            themeType: "",
            title: "🎲 自由賽桌暖場時段",
            desc: "自由開 1～3 分鐘賽桌對決與場邊應援預測！",
          };
          next.splice(targetIdx, 0, inserted);
          return { key: "schedule", value: next };
        });
        if (!tx.committed) {
          if (errToast) window.PartyApp.toast(errToast);
          return;
        }
        window.PartyFX.haptic("medium");
        window.PartyApp.toast(
          appendedEnd
            ? "➕ 已新增時段！可點擊時間按鈕調整時段"
            : "➕ 已在上方插入新時段！可直接修改標題、灰白副標題與時間"
        );
        await window.PartyApp.refreshAll();
      });
    },

    async addScheduleSlot() {
      return window.PartyDB.withLock("gm_schedule_edit", async () => {
        const ctx = window.PartyApp.getContext();
        const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        await window.PartyDB.transactRow("config", "schedule", (curRow) => {
          const next = JSON.parse(
            JSON.stringify(
              curRow && Array.isArray(curRow.value) && curRow.value.length
                ? curRow.value
                : CFG.DEFAULT_SCHEDULE
            )
          );
          const last = next[next.length - 1];
          const baseMs = last
            ? window.PartyEngine.parseTaipeiMs(last.end)
            : window.PartyEngine.parseTaipeiMs("2026-12-31T19:00");
          const startParts = window.PartyEngine.taipeiParts(baseMs);
          const endParts = window.PartyEngine.taipeiParts(baseMs + 90 * 60000);
          next.push({
            id: `s_custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            day: `${startParts.mm}/${startParts.dd} (${startParts.wk})`,
            start: startParts.isoLocal,
            end: endParts.isoLocal,
            scene: "party",
            themeType: "",
            title: "🎲 新增自由賽桌／活動時段",
            desc: "依排程自動切換",
          });
          return { key: "schedule", value: next };
        });
        window.PartyApp.toast("➕ 已新增時段！可點擊時間按鈕調整時段");
        await window.PartyApp.refreshAll();
      });
    },

    async deleteScheduleSlot(idx) {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const next = JSON.parse(
        JSON.stringify((ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE)
      );
      if (next.length <= 1) {
        window.PartyApp.toast("至少需保留 1 個排程時段喔！");
        return;
      }
      const targetSlotId = next[idx]?.id || "";
      next.splice(idx, 1);
      const commitDel = async () => {
        return window.PartyDB.withLock("gm_schedule_edit", async () => {
          await window.PartyDB.transactRow("config", "schedule", (curRow) => {
            const liveArr = JSON.parse(
              JSON.stringify(
                curRow && Array.isArray(curRow.value) && curRow.value.length
                  ? curRow.value
                  : CFG.DEFAULT_SCHEDULE
              )
            );
            if (liveArr.length <= 1) return undefined;
            const ti = targetSlotId ? liveArr.findIndex((s) => s.id === targetSlotId) : idx;
            if (ti < 0 || ti >= liveArr.length) return undefined;
            liveArr.splice(ti, 1);
            return { key: "schedule", value: liveArr };
          });
          window.PartyApp.toast("🗑️ 已刪除該排程時段");
          await window.PartyApp.refreshAll();
        });
      };
      await this.guardViewerTransition(
        curG,
        next,
        "刪除此排程時段後，目前時間會立刻落入「🏆 終局頒獎典禮 (Viewer)」並永久鎖定總榜！確定刪除？",
        "🏆 確定刪除並結算",
        commitDel
      );
    },

    confirmShiftAllScheduleBaseDate() {
      const targetDate = document.getElementById("sch-base-date")?.value || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        window.PartyApp.toast("請選擇有效的開賽首日日期！");
        return;
      }
      const ctx = window.PartyApp.getContext();
      if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const cur = (ctx.schedule && ctx.schedule.length) ? ctx.schedule : CFG.DEFAULT_SCHEDULE;
      const oldFirstDate = window.PartyEngine.taipeiParts(
        window.PartyEngine.parseTaipeiMs(cur[0].start)
      ).dateKey;
      const dayDeltaMs =
        window.PartyEngine.parseTaipeiMs(`${targetDate}T00:00`) -
        window.PartyEngine.parseTaipeiMs(`${oldFirstDate}T00:00`);
      const shiftedPreview = cur.map((s) => ({
        ...s,
        start: window.PartyEngine.taipeiParts(window.PartyEngine.parseTaipeiMs(s.start) + dayDeltaMs).isoLocal,
        end: window.PartyEngine.taipeiParts(window.PartyEngine.parseTaipeiMs(s.end) + dayDeltaMs).isoLocal,
      }));
      const effMs = window.PartyEngine.getEffectiveNowMs(ctx.globalCfg, window.PartyDB.serverNowMs);
      const nextSc = window.PartyEngine.resolveScene(ctx.globalCfg, shiftedPreview, effMs);
      if (nextSc.scene === "viewer" && ctx.sceneInfo?.scene !== "viewer") {
        window.PartyApp.confirmModal(
          "⚠️ 平移首日將立即觸發終局結算！",
          `將開賽首日平移至 ${targetDate} 後，目前時間會直接落入「🏆 終局頒獎典禮 (Viewer)」並永久鎖定總榜！確定要套用？`,
          "🏆 確定平移並結算",
          () => this.shiftAllScheduleBaseDate(),
          true
        );
        return;
      }
      this.shiftAllScheduleBaseDate();
    },

    async shiftAllScheduleBaseDate() {
      return window.PartyDB.withLock("gm_schedule_edit", async () => {
        const dateInp = document.getElementById("sch-base-date");
        const targetDate = dateInp?.value || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
          window.PartyApp.toast("請選擇有效的開賽首日日期！");
          return;
        }
        const ctx = window.PartyApp.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        const schedTx = await window.PartyDB.transactRow("config", "schedule", (curRow) => {
          const cur = JSON.parse(
            JSON.stringify(
              curRow && Array.isArray(curRow.value) && curRow.value.length
                ? curRow.value
                : CFG.DEFAULT_SCHEDULE
            )
          );
          if (!cur.length) return undefined;
          const oldFirstDate = window.PartyEngine.taipeiParts(
            window.PartyEngine.parseTaipeiMs(cur[0].start)
          ).dateKey;
          const dayDeltaMs =
            window.PartyEngine.parseTaipeiMs(`${targetDate}T00:00`) -
            window.PartyEngine.parseTaipeiMs(`${oldFirstDate}T00:00`);
          const shifted = cur.map((s) => {
            const newStMs = window.PartyEngine.parseTaipeiMs(s.start) + dayDeltaMs;
            const newEdMs = window.PartyEngine.parseTaipeiMs(s.end) + dayDeltaMs;
            const sp = window.PartyEngine.taipeiParts(newStMs);
            const ep = window.PartyEngine.taipeiParts(newEdMs);
            return {
              ...s,
              day: `${sp.mm}/${sp.dd} (${sp.wk})`,
              start: sp.isoLocal,
              end: ep.isoLocal,
            };
          });
          return { key: "schedule", value: shifted };
        });
        if (!schedTx.committed) return;
        await this.updateGlobalConfig((curG) => {
          if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") return undefined;
          return { ...curG, activeDayKey: targetDate };
        });
        const liveDateInp = document.getElementById("sch-base-date");
        if (liveDateInp) {
          delete liveDateInp.dataset.dirty;
          liveDateInp.value = targetDate;
        }
        window.PartyFX.playTone("bell");
        window.PartyApp.toast(`📅 已將整套四天排程平移至 ${targetDate} 開賽！`);
        await window.PartyApp.refreshAll();
      });
    },

    async resetDefaultSchedule({ skipViewerGuard = false } = {}) {
      const ctx = window.PartyApp.getContext();
      const curG = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      if (curG.seasonStatus === "settled" || curG.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
        return;
      }
      const commitReset = async () => {
        return window.PartyDB.withLock("gm_schedule_edit", async () => {
          await window.PartyDB.transactRow("config", "schedule", () => ({
            key: "schedule",
            value: CFG.DEFAULT_SCHEDULE,
          }));
          await this.updateGlobalConfig((cur) => {
            if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") return undefined;
            return {
              ...cur,
              scheduleOffsetMinutes: 0,
              activeDayKey: "2026-12-31",
            };
          });
          const liveDateInp = document.getElementById("sch-base-date");
          if (liveDateInp) {
            delete liveDateInp.dataset.dirty;
            liveDateInp.value = "2026-12-31";
          }
          window.PartyApp.toast("↺ 已恢復預設 2026/12/31 ～ 2027/01/03 排程並歸零偏移！");
          await window.PartyApp.refreshAll();
        });
      };
      if (!skipViewerGuard) {
        const previewG = { ...curG, scheduleOffsetMinutes: 0, activeDayKey: "2026-12-31" };
        await this.guardViewerTransition(
          previewG,
          CFG.DEFAULT_SCHEDULE,
          "恢復預設排程後，目前時間已落入「🏆 終局頒獎典禮 (Viewer)」，系統將立刻永久鎖定總榜！確定恢復？",
          "🏆 確定恢復並結算",
          commitReset
        );
        return;
      }
      await commitReset();
    },

    // 🔥 增量儲存題庫（僅存新增題目與刪除 ID，從 28KB 壓縮至 <1KB，徹底守住 Firebase 免費流量！）
    buildCompactQuestionBanksDelta(banks) {
      const def = window.DEFAULT_QUESTION_BANKS || {};
      const added = {};
      const deletedIds = {};
      Object.keys(def).forEach((cat) => {
        const defList = Array.isArray(def[cat]) ? def[cat] : [];
        const defIdSet = new Set(defList.map((x) => x.id));
        const curList = Array.isArray(banks[cat]) ? banks[cat] : defList;
        const curIdSet = new Set(curList.map((x) => x.id));
        const extra = curList.filter((x) => !defIdSet.has(x.id));
        const removed = defList.filter((x) => !curIdSet.has(x.id)).map((x) => x.id);
        if (extra.length > 0) added[cat] = extra;
        if (removed.length > 0) deletedIds[cat] = removed;
      });
      return { __delta: true, added, deletedIds };
    },

    async addBankItem() {
      return window.PartyDB.withLock("gm_add_bank", async () => {
        const cat = this.bankCategory;
        const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const v = (eid) => document.getElementById(eid)?.value.trim() || "";

        let item = null;
        if (cat === "pollQuestions" && v("bk-f1")) {
          item = { id, q: v("bk-f1") };
        } else if (cat === "fiveSeconds" && v("bk-f1")) {
          const cleaned = window.PartyGamesUI?.cleanFiveSecPrompt
            ? window.PartyGamesUI.cleanFiveSecPrompt(v("bk-f1"))
            : v("bk-f1");
          item = { id, prompt: cleaned || v("bk-f1") };
        } else if (cat === "itoThemes" && v("bk-f1") && v("bk-f2") && v("bk-f3")) {
          const lTxt = /^1\s*[:：]/.test(v("bk-f2")) ? v("bk-f2") : `1：${v("bk-f2")}`;
          const hTxt = /^100\s*[:：]/.test(v("bk-f3")) ? v("bk-f3") : `100：${v("bk-f3")}`;
          item = { id, title: v("bk-f1"), low: lTxt, high: hTxt };
        } else if (cat === "undercoverPairs" && v("bk-f1") && v("bk-f2")) {
          item = { id, civilian: v("bk-f1"), spy: v("bk-f2") };
        } else if (cat === "wavelengthPrompts" && v("bk-f1") && v("bk-f2")) {
          item = { id, left: v("bk-f1"), right: v("bk-f2") };
        } else if (cat === "soulSync2v2" && v("bk-f1") && v("bk-o1") && v("bk-o2")) {
          item = {
            id,
            q: v("bk-f1"),
            options: [v("bk-o1"), v("bk-o2"), v("bk-o3") || "以上皆非", v("bk-o4") || "看心情"],
          };
        } else if (cat === "chillMissions" && v("bk-f1") && v("bk-f2")) {
          item = {
            id,
            tag: v("bk-f1"),
            text: v("bk-f2"),
            needPhoto: Boolean(document.getElementById("bk-photo")?.checked),
          };
        }

        if (!item) {
          window.PartyApp.toast("請完整填寫題目欄位！");
          return;
        }
        if (window.PartyApp.containsObjectionableText?.(JSON.stringify(item))) {
          window.PartyApp.toast("🚫 自訂題目包含不雅或違規字詞，請修改後再新增！");
          return;
        }
        await window.PartyDB.transactRow("config", "question_banks", (cur) => {
          const liveBanks = window.PartyApp.resolveQuestionBanks(cur && cur.value);
          liveBanks[cat] = [item, ...(liveBanks[cat] || [])];
          return {
            key: "question_banks",
            value: this.buildCompactQuestionBanksDelta(liveBanks),
          };
        });
        document.querySelectorAll(".bank-add-box input, .bank-add-box textarea").forEach((el) => {
          delete el.dataset.dirty;
          if (el.type === "checkbox") el.checked = false;
          else el.value = "";
        });
        document.querySelectorAll("[data-dirty]").forEach((el) => delete el.dataset.dirty);
        window.PartyApp.toast("✅ 已新增題目！");
        await window.PartyApp.refreshAll();
      });
    },

    toggleManualTarget(pid) {
      if (this.manualTargetIds.has(pid)) this.manualTargetIds.delete(pid);
      else this.manualTargetIds.add(pid);
      window.PartyApp.render();
    },

    selectAllManualTargets(selectAll) {
      const ctx = window.PartyApp.getContext();
      if (selectAll) {
        (ctx.players || []).forEach((p) => this.manualTargetIds.add(p.id));
      } else {
        this.manualTargetIds.clear();
      }
      window.PartyApp.render();
    },

    setQuickManualPts(val) {
      const inp = document.getElementById("gm-adj-pts");
      if (inp) {
        inp.value = String(val);
        inp.dataset.dirty = "1";
      }
    },

    confirmSubmitManualPoints() {
      const ctx = window.PartyApp.getContext();
      if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling") {
        window.PartyApp.toast("🏆 活動已完成終局結算，積分榜已鎖定不可再手動調整！");
        return;
      }
      const targetIds = [...this.manualTargetIds].filter((id) =>
        (ctx.players || []).some((p) => p.id === id)
      );
      if (targetIds.length === 0) {
        window.PartyApp.toast("請先勾選至少 1 位要發分／調整的玩家！");
        return;
      }
      const delta = Math.round(Number(document.getElementById("gm-adj-pts")?.value || 0));
      if (!Number.isFinite(delta) || delta === 0) {
        window.PartyApp.toast("請輸入非 0 的加減整數 PT（如 20 或 -20）！");
        return;
      }
      if (Math.abs(delta) > 10000) {
        window.PartyApp.toast("⚠️ 單次手動加減分上限為 ±10,000 PT，請重新確認數值！");
        return;
      }
      const rawReason = document.getElementById("gm-adj-reason")?.value.trim() || "現場補償／加碼調整";
      const snapshot = { targetIds: [...targetIds], delta, rawReason };
      if (targetIds.length >= 4 || delta < 0 || Math.abs(delta) >= 200) {
        const names = targetIds
          .slice(0, 6)
          .map((id) => (ctx.players || []).find((p) => p.id === id)?.name || id)
          .join("、");
        const more = targetIds.length > 6 ? ` 等共 ${targetIds.length} 人` : `（共 ${targetIds.length} 人）`;
        window.PartyApp.confirmModal(
          delta < 0 ? "⚠️ 確認手動扣分調整？" : "🎁 確認批次／大額發放積分？",
          `即將對 ${names}${more} ${delta > 0 ? `發放 +${delta}` : `調整 ${delta}`} PT\n原因：${rawReason}\n並寫入正式對帳 Log。確定送出？`,
          delta < 0 ? "確認扣分" : "確認發放",
          () => this.submitManualPoints(snapshot),
          delta < 0
        );
        return;
      }
      this.submitManualPoints(snapshot);
    },

    async submitManualPoints(snapshot = null) {
      return window.PartyDB.withLock("gm_manual_pts", async () => {
        const ctx = window.PartyApp.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 活動已完成終局結算，積分榜已鎖定不可再手動調整！");
          return;
        }
        const rawIds = snapshot ? snapshot.targetIds : [...this.manualTargetIds];
        const targetIds = rawIds.filter((id) => (ctx.players || []).some((p) => p.id === id));
        if (targetIds.length === 0) {
          window.PartyApp.toast("請先勾選至少 1 位要發分／調整的玩家！");
          return;
        }
        const delta = snapshot
          ? snapshot.delta
          : Math.round(Number(document.getElementById("gm-adj-pts")?.value || 0));
        if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10000) {
          window.PartyApp.toast("請輸入非 0 且 ±10,000 以內的加減整數 PT！");
          return;
        }
        const rawReason =
          (snapshot ? snapshot.rawReason : document.getElementById("gm-adj-reason")?.value.trim()) ||
          "現場補償／加碼調整";
        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : ctx.globalCfg?.activeDayKey || "2026-12-31";
        const batchTs = Date.now();

        const rows = targetIds.map((pid) => ({
          id: `gm_adj_${batchTs}_${pid}`,
          player_id: pid,
          delta,
          category: "gm_adjust",
          reason: `👑 GM 手動${delta > 0 ? "發分" : "扣分"}：${rawReason}`,
          day_key: dayKey,
          meta: { gmManual: true, by: ctx.me?.name || "GM" },
        }));

        await window.PartyDB.upsert("ledger", rows);
        const liveReasonInp = document.getElementById("gm-adj-reason");
        if (liveReasonInp) {
          liveReasonInp.value = "";
          delete liveReasonInp.dataset.dirty;
        }
        this.manualTargetIds.clear();
        window.PartyFX.playTone(delta > 0 ? "win" : "bell");
        window.PartyApp.toast(
          `✅ 已為 ${targetIds.length} 位玩家手動${delta > 0 ? `發放 +${delta}` : `調整 ${delta}`} PT！`
        );
        await window.PartyApp.refreshAll();
      });
    },

    async deleteBankItem(itemIdOrIdx, catOverride = null) {
      const cat = catOverride || this.bankCategory;
      const minKeep =
        cat === "fiveSeconds"
          ? 12
          : cat === "soulSync2v2"
          ? 8
          : cat === "chillMissions"
          ? 6
          : 1;
      let blockReason = "";
      const tx = await window.PartyDB.transactRow("config", "question_banks", (cur) => {
        blockReason = "";
        const liveBanks = window.PartyApp.resolveQuestionBanks(cur && cur.value);
        const list = [...(liveBanks[cat] || [])];
        if (list.length <= minKeep) {
          blockReason = `⚠️ 此題庫至少需保留 ${minKeep} 題才能正常開局，無法再刪除！`;
          return undefined;
        }
        let targetIdx = list.findIndex((x) => x && x.id === itemIdOrIdx);
        if (targetIdx < 0 && typeof itemIdOrIdx === "number") targetIdx = itemIdOrIdx;
        if (targetIdx < 0 || targetIdx >= list.length) {
          blockReason = "ℹ️ 此題庫項目已被刪除或不存在";
          return undefined;
        }
        list.splice(targetIdx, 1);
        liveBanks[cat] = list;
        return {
          key: "question_banks",
          value: this.buildCompactQuestionBanksDelta(liveBanks),
        };
      });
      if (!tx.committed) {
        if (blockReason) window.PartyApp.toast(blockReason);
        await window.PartyApp.refreshAll();
        return;
      }
      window.PartyApp.toast("🗑️ 已刪除該題庫項目");
      await window.PartyApp.refreshAll();
    },

    async simulateMorning(newDayKey) {
      return window.PartyDB.withLock("gm_time_ctrl", async () => {
        const ctx = window.PartyApp.getContext();
        // 對齊 confirmSimulateMorning 使用 T08:01（避開 T08:00 邊界進位誤差導致其他手機倒回前一天！）
        const targetMs = window.PartyEngine.parseTaipeiMs(`${newDayKey}T08:01`);
        const diffMin = Math.round(((targetMs - window.PartyDB.serverNowMs) / 60000) * 100) / 100;
        let updatedCfg = null;
        let blocked = false;
        await this.updateGlobalConfig((cur) => {
          blocked = false;
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") {
            blocked = true;
            return undefined;
          }
          updatedCfg = {
            ...cur,
            timeTravelOffsetMinutes: diffMin,
            activeDayKey: newDayKey,
            manualDayOverride: false,
          };
          return updatedCfg;
        });
        if (blocked || !updatedCfg) {
          window.PartyApp.toast("🏆 活動已完成終局結算並永久鎖定！");
          return;
        }
        const nextSc = window.PartyEngine.resolveScene(updatedCfg, ctx.schedule, targetMs);
        if (nextSc.scene !== "viewer") {
          await window.PartyEngine.executeDailyMorningRefresh(
            newDayKey,
            { ...ctx, globalCfg: updatedCfg },
            { manual: false, forceSyncDay: true, ensureMissions: true }
          );
        }
        window.PartyFX.playTone("bell");
        window.PartyApp.toast(
          `☀️ 已同步切換模擬時間至 ${newDayKey} 08:01！已重置每日計分 ${updatedCfg.maxScoringPlaysPerGamePerDay} 次、預測 ${updatedCfg.maxCheersPerGamePerDay} 次、神隊友互助＆早起打卡，並發放今日新任務！`
        );
        await window.PartyApp.refreshAll();
      });
    },

    async simulateMidnight() {
      return window.PartyDB.withLock("gm_time_ctrl", async () => {
        let blocked = false;
        await this.updateGlobalConfig((cur) => {
          blocked = false;
          if (cur.seasonStatus === "settled" || cur.seasonStatus === "settling") {
            blocked = true;
            return undefined;
          }
          return { ...cur, sceneOverride: "theme" };
        });
        if (blocked) {
          window.PartyApp.toast("🏆 活動已終局結算！如需彩排跨年倒數，請先執行清空彩排。");
          return;
        }
        await window.PartyApp.refreshAll();
        await window.ThemeGamesUI.triggerMockCountdown();
        window.PartyApp.switchTab("stage");
      });
    },

    triggerFinalSettlement() {
      const ctx = window.PartyApp.getContext();
      if (ctx.globalCfg?.seasonStatus === "settled") {
        window.PartyApp.toast("🏆 已完成終局結算並公開總榜！");
        return;
      }
      const vSlot = ctx.sceneInfo?.viewerSlot;
      const schedHint = vSlot
        ? `（排程原訂於 ${window.PartyEngine.formatDateTimeFriendly(vSlot.startMs)} 自動開獎）`
        : "";
      window.PartyApp.confirmModal(
        "🏆 執行終局結算開獎",
        `確定要立即執行【終局結算】嗎？${schedHint}\n執行後全場將永久鎖定轉為 Viewer 模式，自動頒發 4 大王冠徽章並公開所有人的秘密大腿與最終總冠軍！`,
        "🏆 確定結算公開",
        async () => {
          const latestCtx = window.PartyApp.getContext();
          const res = await window.PartyEngine.executeFinalSettlement(latestCtx);
          if (res?.skipped) {
            window.PartyApp.toast("ℹ️ 終局結算已在進行或已完成，直接切換至總榜！");
          } else {
            window.PartyFX.playTone("win");
          }
          window.PartyApp.switchTab("stage");
          await window.PartyApp.refreshAll();
        },
        true
      );
    },

    resetRehearsal(wipePlayers) {
      const msg = wipePlayers
        ? "確定要清空所有紀錄「連同測試玩家帳號」一併刪除，回到全新出廠狀態嗎？"
        : "確定要清空所有彩排積分、賽桌、任務與大腿綁定，並將時光機 Offset 歸零、恢復「⏰ 依排程自動切換」狀態嗎？（將保留已註冊帳號、房號與題庫）";
      window.PartyApp.confirmModal(
        "🧹 彩排資料清除確認",
        msg,
        wipePlayers ? "🗑️ 確定全部清空" : "↺ 確定清空紀錄",
        async () => {
          const ctx = window.PartyApp.getContext();
          const firstSlotDate = window.PartyEngine.taipeiParts(
            window.PartyEngine.parseTaipeiMs((ctx.schedule?.[0]?.start) || "2026-12-31T19:00")
          ).dateKey;
          const cleanGlobal = {
            ...CFG.DEFAULTS,
            ...(ctx.globalCfg || {}),
            gmPin: ctx.globalCfg?.gmPin || CFG.DEFAULT_GM_PIN,
            partyJoinPin: ctx.globalCfg?.partyJoinPin || "1234",
            enforceDeviceLock: Boolean(ctx.globalCfg?.enforceDeviceLock),
            villaInfo: ctx.globalCfg?.villaInfo || CFG.DEFAULTS.villaInfo,
            roomsList: ctx.globalCfg?.roomsList || CFG.DEFAULTS.roomsList,
            seasonStatus: "active",
            settlingAt: 0,
            sceneOverride: "auto",
            ceremonyStage: 1,
            thighsInitialized: false,
            thighsInitState: "idle",
            thighsInitAt: 0,
            activeDayKey: firstSlotDate,
            manualDayOverride: false,
            scheduleOffsetMinutes: 0,
            timeTravelOffsetMinutes: 0,
            resetNonce: Date.now(),
          };
          // 原子寫入 cleanGlobal ＋ 清空彩排資料（防止其他連線手機先收到清空 SSE 又用舊設定寫回 init_300 與大腿，並廣播 resetNonce 清空全場跨年煙火快取！）
          try {
            await window.PartyDB.resetRehearsal(wipePlayers, cleanGlobal);
          } catch (err) {
            window.PartyApp.toast(`❌ 清空失敗，請檢查網路後重試：${err?.message || err}`);
            return;
          }
          window.PartyApp.resetLocalNotificationCaches?.();
          if (wipePlayers) {
            window.PartyApp.logoutSwitchAccount?.();
            // 留 180ms 讓 Flutter Native Bridge 非同步清空 SharedPreferences 與 LocalAssetServer.loggedInPlayerId，再重載
            setTimeout(() => location.reload(), 180);
            return;
          }
          window.PartyApp.toast("🧹 已清空彩排紀錄、歸零 Offset 並切回依排程自動切換！");
          await window.PartyApp.refreshAll(true);
        },
        wipePlayers
      );
    },
  };

  window.GMConsole = GMConsole;
})();
