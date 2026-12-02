/**
 * 《跨年英雄紀元》Party Game 自由賽桌大廳 ＆ 7 款互動小遊戲引擎 (partyGames.js)
 * 嚴格執行：
 *   - 桌長可選 1 / 2 / 3 分鐘開盤集結倒數
 *   - 同遊戲「參賽計分上限 3 次」（第 4 次起免費陪玩 0 分，不扣分）
 *   - 同遊戲「場邊免費應援預測上限 3 次」（獨立計算！命中 +10 PT、未中 0 分不扣分）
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

  function avatarHtml(player, size = 34) {
    const name = String(player && player.name ? player.name : "?");
    const ch = [...name][0] || "?";
    if (player && player.id && window.PartyApp?.isPlayerBlocked?.(player.id)) {
      return `<span class="avatar-emoji" title="已封鎖對象" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.56)}px;">🙈</span>`;
    }
    const raw = player && player.avatar && !String(player.avatar).includes("dicebear.com")
      ? String(player.avatar).trim()
      : "";
    if (raw && !raw.startsWith("data:") && !raw.startsWith("http") && !raw.startsWith("/")) {
      return `<span class="avatar-emoji" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.58)}px;">${esc(raw)}</span>`;
    }
    if (raw) {
      return `<img src="${esc(raw)}" alt="${esc(name)}" class="avatar-img" style="width:${size}px;height:${size}px;" onerror="this.outerHTML='<span class=\\'avatar-fallback\\' style=\\'width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px;\\'>${escJsAttr(esc(ch))}</span>'">`;
    }
    return `<span class="avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px;">${esc(ch)}</span>`;
  }

  const PartyGamesUI = {
    activeModalGame: "switch_free",
    activeCountdownMin: 2,
    activeModalTestMode: false,
    forceModalTestOnly: false,
    activeRoomTableId: null,
    knownMyActiveTableId: null,
    finishedRoomShownAt: {},
    minimizedRoomIds: new Set(),
    dismissedFinishedIds: new Set(),
    forfeitedTableIds: new Set(),
    _spectatingTableIds: new Set(),
    _spectatorDesired: {},
    _specInFlight: {},
    lastAutoOpenedStatus: {},
    quickDrawTimers: {},
    localDrawState: {},
    blindStopwatchStart: {},
    fiveSecTimer: null,
    localSoulDraft: {},
    editingSoulKey: "",
    localSwitchWinners: {},

    isPartySceneOpen(ctx) {
      const sc = ctx?.sceneInfo?.scene;
      if (ctx?.globalCfg?.seasonStatus === "settled" || ctx?.globalCfg?.seasonStatus === "settling") {
        return false;
      }
      return sc === "party" || sc === "happy_hour";
    },

    ensurePartySceneAllowed(ctx, opts = {}) {
      const sc = ctx?.sceneInfo?.scene;
      const g = ctx?.globalCfg || {};
      if (g.seasonStatus === "settled" || g.seasonStatus === "settling" || sc === "viewer") {
        if (opts.closeModalOnBlock) this.closeModal();
        window.PartyApp.toast("🏆 賽季已進入終局頒獎模式，無法再進行賽桌操作！");
        return false;
      }
      if (sc === "dining") {
        if (opts.closeModalOnBlock) this.closeModal();
        window.PartyApp.toast("☕ 目前為 Rest 休息時段，暫停賽桌活動喔！");
        return false;
      }
      if (sc === "pre_event" || sc === "pre_checkin") {
        if (opts.closeModalOnBlock) this.closeModal();
        window.PartyApp.toast("⏳ 活動尚未正式開跑，敬請期待開賽揭曉！");
        return false;
      }
      if (sc === "theme" || sc === "nye_gift") {
        if (opts.closeModalOnBlock) this.closeModal();
        window.PartyApp.toast("🎪 目前為全員主題／跨年舞台時段，請先參與大舞台活動喔！");
        return false;
      }
      return true;
    },

    stopActiveRoomTimers(tableId = null) {
      if (this._fiveSecInterval) {
        clearInterval(this._fiveSecInterval);
        this._fiveSecInterval = null;
      }
      if (tableId) {
        this.clearLocalDraw(tableId);
        delete this.blindStopwatchStart[tableId];
      } else {
        Object.keys(this.localDrawState || {}).forEach((tid) => this.clearLocalDraw(tid));
        this.blindStopwatchStart = {};
      }
    },

    detectPendingAutoSettle(table) {
      if (!table || table.status === "finished" || table.status === "cancelled") return null;
      const gs = table.game_state || {};
      const parts = table.participants || [];
      const activeParts = parts.filter((p) => !p.forfeited);
      if (
        table.status === "settling" &&
        (table.reward_locked || (Array.isArray(table.winner_ids) && table.winner_ids.length > 0))
      ) {
        return {
          winners: Array.isArray(table.winner_ids) && table.winner_ids.length ? table.winner_ids : ["__pvp_tie__"],
          isLockedSettling: Boolean(table.reward_locked),
        };
      }
      if (table.status !== "playing") return null;
      // 深度防禦：若棄權退場剛好在 autoFinishTable 前斷網仍停留在 playing，也能直接補算不死鎖！
      const hasForfeited = parts.some((p) => p.forfeited);
      if (hasForfeited) {
        const isCoop =
          table.game_type === "ito_numbers" ||
          (table.game_type === "soul_sync_2v2" && parts.length <= 2);
        if (isCoop) return { winners: ["__coop_fail__"], isLockedSettling: false };
        if (table.game_type === "soul_sync_2v2") {
          const forfeitedTeams = new Set(parts.filter((p) => p.forfeited && p.team).map((p) => p.team));
          const winTeamIds = parts
            .filter((p) => !p.forfeited && p.team && !forfeitedTeams.has(p.team))
            .map((p) => p.id);
          return { winners: winTeamIds.length ? winTeamIds : ["__pvp_tie__"], isLockedSettling: false };
        }
        if (activeParts.length <= 1) {
          return {
            winners: activeParts.length === 1 ? [activeParts[0].id] : ["__pvp_tie__"],
            isLockedSettling: false,
          };
        }
      }
      if (table.game_type === "quick_draw") {
        const wins = gs.wins || {};
        const champ = activeParts.find((p) => (wins[p.id] || 0) >= 2);
        if (champ) return { winners: [champ.id], isLockedSettling: false };
      } else if (table.game_type === "rps_king") {
        const wins = gs.wins || {};
        const champ = activeParts.find((p) => (wins[p.id] || 0) >= 3);
        if (champ) return { winners: [champ.id], isLockedSettling: false };
      } else if (table.game_type === "number_bomb" && gs.loserId) {
        const survivors = (gs.aliveIds || []).filter((id) => id !== gs.loserId);
        return { winners: survivors.length ? survivors : ["__pvp_tie__"], isLockedSettling: false };
      } else if (table.game_type === "ito_numbers" && gs.revealed) {
        const nums = (gs.proposedOrder || []).map((id) => (gs.secretNumbers || {})[id]);
        let sortedOk = true;
        for (let i = 1; i < nums.length; i++) {
          if (nums[i] < nums[i - 1]) sortedOk = false;
        }
        return { winners: sortedOk ? parts.map((p) => p.id) : ["__coop_fail__"], isLockedSettling: false };
      } else if (table.game_type === "five_seconds" && (gs.turn || 0) >= parts.length * 3 && parts.length > 0) {
        let best = -1;
        activeParts.forEach((p) => {
          best = Math.max(best, (gs.scores || {})[p.id] || 0);
        });
        const top = best > 0 ? activeParts.filter((p) => ((gs.scores || {})[p.id] || 0) === best).map((p) => p.id) : [];
        return {
          winners: top.length >= 1 && top.length < activeParts.length ? top : ["__pvp_tie__"],
          isLockedSettling: false,
        };
      } else if (table.game_type === "soul_sync_2v2" && (gs.completed || (gs.questions?.length > 0 && (gs.qIdx || 0) >= gs.questions.length))) {
        const teamA = parts.filter((p) => p.team === "team_A");
        const teamB = parts.filter((p) => p.team === "team_B");
        const scA = Number(gs.scores?.team_A) || 0;
        const scB = Number(gs.scores?.team_B) || 0;
        if (parts.length === 2) {
          return { winners: scA >= 5 ? teamA.map((p) => p.id) : ["__coop_fail__"], isLockedSettling: false };
        }
        if (scA === scB) return { winners: ["__pvp_tie__"], isLockedSettling: false };
        return { winners: scA > scB ? teamA.map((p) => p.id) : teamB.map((p) => p.id), isLockedSettling: false };
      }
      return null;
    },

    async retryStuckSettlement(tableId, opts = {}) {
      return window.PartyDB.withLock(`retry_settle_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling") {
          window.PartyApp.toast("🏆 賽季已進入終局結算鎖定，無法再補算賽桌積分！");
          return;
        }
        const freshRows = await window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
          forceNetwork: true,
        }).catch(() => null);
        const liveTbl = (freshRows && freshRows[0]) || (ctx.tables || []).find((t) => t.id === tableId);
        if (!liveTbl || liveTbl.status === "finished" || liveTbl.status === "cancelled") {
          await window.PartyApp.refreshAll();
          return;
        }
        let pending = this.detectPendingAutoSettle(liveTbl);
        // 🛠️ 支援 GM 強制補算「電玩派對擂台提報贏家後對手斷線未確認」(status === "settling" && !reward_locked)
        if (
          !pending &&
          opts.allowGmUnconfirmed &&
          liveTbl.status === "settling" &&
          !liveTbl.reward_locked &&
          Array.isArray(liveTbl.proposed_winners) &&
          liveTbl.proposed_winners.length > 0
        ) {
          pending = {
            winners: liveTbl.proposed_winners,
            isLockedSettling: false,
            expectedProposedWinners: [...liveTbl.proposed_winners],
          };
        }
        if (!pending) {
          window.PartyApp.toast("ℹ️ 此賽桌目前尚無待結算的勝負結果，若需解散請改點「強制取消賽桌」。");
          await window.PartyApp.refreshAll();
          return;
        }
        if (pending.isLockedSettling) {
          const lockAge =
            window.PartyDB.serverNowMs -
            (Number(liveTbl.settling_at) ||
              Date.parse(liveTbl.finished_at || liveTbl.updated_at || "") ||
              0);
          if (lockAge < 20000) {
            window.PartyApp.toast(`⏳ 系統結算中，請稍候 ${Math.max(1, Math.ceil((20000 - lockAge) / 1000))} 秒若仍未完成再重試！`);
            await window.PartyApp.refreshAll();
            return;
          }
        }
        await this.autoFinishTable(liveTbl, pending.winners, ctx, {
          expectedProposedWinners: pending.expectedProposedWinners || null,
        });
      });
    },

    getMyActiveTable(playerId, tables) {
      if (!playerId) return null;
      return (
        (tables || []).find(
          (t) =>
            !this.forfeitedTableIds.has(t.id) &&
            (t.status === "open" || t.status === "playing" || t.status === "settling") &&
            (t.participants || []).some((p) => p.id === playerId && !p.forfeited)
        ) || null
      );
    },

    getSpectatorsForTable(table, ctx, playerMap) {
      if (!table || !ctx) return [];
      const partSet = new Set((table.participants || []).map((p) => p.id));
      const cheerByPlayer = {};
      (ctx.cheers || []).forEach((c) => {
        if (c.table_id === table.id && c.status !== "cancelled") {
          cheerByPlayer[c.supporter_id] = c;
        }
      });
      const specMap = new Map();
      (ctx.themeResponses || []).forEach((r) => {
        if (r.session_id !== table.id || r.step_key !== "room_spectator") return;
        if (partSet.has(r.player_id)) return;
        if (r.payload && r.payload.active) {
          const pl = playerMap[r.player_id];
          specMap.set(r.player_id, {
            id: r.player_id,
            name: pl?.name || r.payload.name || r.player_id,
            avatar: pl?.avatar || "",
            cheer: cheerByPlayer[r.player_id] || null,
            watching: true,
          });
        }
      });
      Object.entries(cheerByPlayer).forEach(([pid, cheer]) => {
        if (partSet.has(pid) || specMap.has(pid)) return;
        const pl = playerMap[pid];
        specMap.set(pid, {
          id: pid,
          name: pl?.name || pid,
          avatar: pl?.avatar || "",
          cheer,
          watching: false,
        });
      });
      return [...specMap.values()];
    },

    syncSpectatorPresence(tableId, active) {
      if (!tableId) return Promise.resolve();
      this._spectatorDesired[tableId] = Boolean(active);
      if (this._specInFlight[tableId]) return this._specInFlight[tableId];
      const run = (async () => {
        try {
          while (true) {
            const desired = Boolean(this._spectatorDesired[tableId]);
            const ctx = window.PartyApp.getContext();
            if (!ctx?.me) break;
            const table = (ctx.tables || []).find((t) => t.id === tableId);
            // 已完賽／已取消的賽桌已清理 theme_responses，絕不再補寫死觀戰列浪費空間！
            if (!table || table.status === "finished" || table.status === "cancelled") {
              this._spectatingTableIds.delete(tableId);
              break;
            }
            // 包含已棄權之所有參賽者皆不視為觀戰者（與 getSpectatorsForTable 保持一致，避免白送 SSE 流量）
            const isPart = Boolean((table.participants || []).some((p) => p.id === ctx.me.id));
            const specRowId = `${tableId}_spec_${ctx.me.id}`;
            const hadSpec =
              this._spectatingTableIds.has(tableId) ||
              (ctx.themeResponses || []).some((r) => r.id === specRowId && r.payload?.active);

            if (desired) {
              if (isPart || hadSpec) break;
              await window.PartyDB.upsert("theme_responses", [
                {
                  id: specRowId,
                  session_id: tableId,
                  step_key: "room_spectator",
                  player_id: ctx.me.id,
                  payload: {
                    active: true,
                    name: ctx.me.name,
                    at: window.PartyDB.serverNowMs,
                  },
                },
              ]);
              this._spectatingTableIds.add(tableId);
            } else {
              if (!hadSpec) break;
              await window.PartyDB.remove(
                "theme_responses",
                `id=eq.${encodeURIComponent(specRowId)}`
              );
              this._spectatingTableIds.delete(tableId);
            }
            // 若寫入途中目標狀態又被切換（例如剛點觀戰立刻點離開），立即多跑一圈收斂至最新 desired 狀態！
            if (Boolean(this._spectatorDesired[tableId]) === desired) break;
          }
        } catch (_) {
        } finally {
          delete this._specInFlight[tableId];
        }
      })();
      this._specInFlight[tableId] = run;
      return run;
    },

    openRoomWindow(tableId) {
      if (!tableId) return;
      const prevId = this.activeRoomTableId;
      if (prevId && prevId !== tableId) {
        this.syncSpectatorPresence(prevId, false);
      }
      if (window.PartyApp && window.PartyApp.tab !== "stage") {
        window.PartyApp.tab = "stage";
      }
      this.activeRoomTableId = tableId;
      this.minimizedRoomIds.delete(tableId);
      this.dismissedFinishedIds.delete(tableId);
      window.PartyApp.render();
      const ctx = window.PartyApp.getContext();
      const tbl = (ctx.tables || []).find((t) => t.id === tableId);
      if (tbl && this.isPartySceneOpen(ctx) && tbl.status !== "finished" && tbl.status !== "cancelled") {
        const amIn = (tbl.participants || []).some((p) => p.id === ctx.me?.id);
        if (!amIn) {
          this.syncSpectatorPresence(tableId, true).then(() => window.PartyApp.refreshAll());
        }
      }
    },

    blurOverlayFocus() {
      const overlay = document.getElementById("game-room-overlay");
      if (
        overlay &&
        document.activeElement &&
        overlay.contains(document.activeElement) &&
        typeof document.activeElement.blur === "function"
      ) {
        try {
          document.activeElement.blur();
        } catch (_) {}
      }
    },

    isPhase2Settling(table) {
      return Boolean(
        table &&
          table.status === "settling" &&
          (table.reward_locked || (Array.isArray(table.winner_ids) && table.winner_ids.length > 0))
      );
    },

    minimizeRoomWindow(force = false) {
      const prevId = this.activeRoomTableId;
      if (prevId) {
        const ctx = window.PartyApp.getContext();
        const tbl = (ctx.tables || []).find((t) => t.id === prevId);
        if (tbl && tbl.status === "finished") {
          const shownAt = this.finishedRoomShownAt[prevId] || 0;
          if (!force && shownAt && Date.now() - shownAt < 900) {
            return;
          }
          this.dismissedFinishedIds.add(prevId);
          if (this.knownMyActiveTableId === prevId) this.knownMyActiveTableId = null;
        } else {
          this.minimizedRoomIds.add(prevId);
          this.syncSpectatorPresence(prevId, false).then(() => window.PartyApp.refreshAll());
        }
        this.stopActiveRoomTimers(prevId);
        this.activeRoomTableId = null;
      } else {
        this.stopActiveRoomTimers();
      }
      this.blurOverlayFocus();
      const overlay = document.getElementById("game-room-overlay");
      if (overlay) overlay.classList.add("hidden");
      window.PartyApp.render();
    },

    syncRoomOverlay(ctx) {
      const overlay = document.getElementById("game-room-overlay");
      const sheet = document.getElementById("game-room-sheet");
      if (!overlay || !sheet) return;

      const sc = ctx?.sceneInfo?.scene;
      if (
        !ctx ||
        !ctx.me ||
        ctx.globalCfg?.seasonStatus === "settled" ||
        ctx.globalCfg?.seasonStatus === "settling" ||
        sc === "viewer" ||
        sc === "dining" ||
        sc === "pre_event" ||
        sc === "pre_checkin" ||
        sc === "theme" ||
        sc === "nye_gift"
      ) {
        const prevRoomId = this.activeRoomTableId;
        this.activeRoomTableId = null;
        if (prevRoomId) {
          this.syncSpectatorPresence(prevRoomId, false);
        }
        this.stopActiveRoomTimers();
        this.blurOverlayFocus();
        overlay.classList.add("hidden");
        // 切入任意非賽桌時段或終局結算中/已結算時，若 #party-modal 正開著開桌或賽桌確認視窗則自動關閉，避免跨時段誤送！
        const modal = document.getElementById("party-modal");
        if (modal && !modal.classList.contains("hidden")) {
          const bodyTxt = document.getElementById("party-modal-body")?.textContent || "";
          if (
            bodyTxt.includes("建立 Party Game 賽桌") ||
            bodyTxt.includes("免費測試局") ||
            bodyTxt.includes("暖身練習局") ||
            bodyTxt.includes("開新賽桌") ||
            bodyTxt.includes("翻牌開獎") ||
            bodyTxt.includes("截止本把") ||
            bodyTxt.includes("棄權認輸") ||
            bodyTxt.includes("取消這張賽桌")
          ) {
            this.closeModal();
          }
        }
        window.PartyApp?.syncKbdOpenState?.();
        return;
      }

      // 若玩家已切到「個人主頁」或「控場」分頁，暫時收合對戰浮窗（不清除 active 追蹤，透過頂部快速回房條隨時 1 秒回房！）
      if (window.PartyApp && window.PartyApp.tab !== "stage") {
        this.stopActiveRoomTimers();
        this.blurOverlayFocus();
        overlay.classList.add("hidden");
        window.PartyApp?.syncKbdOpenState?.();
        return;
      }

      const tables = ctx.tables || [];
      const myActive = this.getMyActiveTable(ctx.me.id, tables);
      if (myActive) {
        this.knownMyActiveTableId = myActive.id;
        const prevSt = this.lastAutoOpenedStatus[myActive.id];
        // 若房間剛從集結進入正式開戰 (playing)，自動幫參賽者彈開獨立對戰視窗！
        if (prevSt && prevSt !== myActive.status && myActive.status === "playing") {
          this.minimizedRoomIds.delete(myActive.id);
        }
        this.lastAutoOpenedStatus[myActive.id] = myActive.status;
        if (!this.activeRoomTableId && !this.minimizedRoomIds.has(myActive.id)) {
          this.activeRoomTableId = myActive.id;
        }
      } else if (
        !this.activeRoomTableId &&
        this.knownMyActiveTableId &&
        !this.minimizedRoomIds.has(this.knownMyActiveTableId) &&
        !this.dismissedFinishedIds.has(this.knownMyActiveTableId) &&
        !this.forfeitedTableIds.has(this.knownMyActiveTableId)
      ) {
        // b: 若剛在線的房間於同步瞬間完賽，維持開啟賽果頁不閃退回大廳！
        const justFinished = tables.find(
          (t) =>
            t.id === this.knownMyActiveTableId &&
            t.status === "finished" &&
            (t.participants || []).some((p) => p.id === ctx.me.id && !p.forfeited)
        );
        if (justFinished) {
          this.activeRoomTableId = justFinished.id;
        } else {
          this.knownMyActiveTableId = null;
        }
      }

      // r & b: 賽局剛結束 (finished) 時「停留在房內顯示完整結果看板」，不強制閃退關閉！只有被取消 (cancelled) 或使用者主動關閉才收起！
      const targetTable = this.activeRoomTableId
        ? tables.find(
            (t) =>
              t.id === this.activeRoomTableId &&
              (t.status === "open" ||
                t.status === "playing" ||
                t.status === "settling" ||
                (t.status === "finished" && !this.dismissedFinishedIds.has(t.id)))
          )
        : null;

      if (!targetTable) {
        this.activeRoomTableId = null;
        this.blurOverlayFocus();
        overlay.classList.add("hidden");
        window.PartyApp?.syncKbdOpenState?.();
        return;
      }
      if (targetTable.status === "finished" && !this.finishedRoomShownAt[targetTable.id]) {
        this.finishedRoomShownAt[targetTable.id] = Date.now();
      }

      // 保存對戰視窗內的捲軸、展開折疊框與輸入草稿（如終極密碼數字框）
      const activeEl = document.activeElement;
      const activeId = activeEl?.id || "";
      // 若玩家正在《數字順風耳》打字輸入提示詞且賽桌尚未結束，暫緩重建對戰室 DOM 避免隊友送出或排序時把 iOS 鍵盤收掉！
      if (
        activeEl &&
        sheet.contains(activeEl) &&
        activeId.startsWith("ito-clue-inp-") &&
        targetTable.status === "playing" &&
        !(targetTable.game_state && targetTable.game_state.revealed)
      ) {
        if (!activeEl._itoDeferHooked) {
          activeEl._itoDeferHooked = true;
          activeEl.addEventListener(
            "blur",
            () => {
              activeEl._itoDeferHooked = false;
              setTimeout(() => {
                if (window.PartyApp?.render) window.PartyApp.render();
              }, 120);
            },
            { once: true }
          );
        }
        return;
      }
      const prevBody = sheet.querySelector(".game-room-body");
      const prevScroll = prevBody ? prevBody.scrollTop : 0;
      const savedDrafts = {};
      sheet.querySelectorAll("input[id], textarea[id], select[id]").forEach((el) => {
        if (el.type === "file" || el.type === "checkbox" || el.type === "radio") return;
        if (el.dataset.dirty === "1" || el === document.activeElement) {
          savedDrafts[el.id] = el.value;
        }
      });
      const openDetailsIdx = [];
      sheet.querySelectorAll("details").forEach((d, idx) => {
        if (d.open) openDetailsIdx.push(idx);
      });

      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));
      const gameMeta =
        CFG.PARTY_GAMES.find((x) => x.id === targetTable.game_type) || CFG.PARTY_GAMES[0];
      const amIn = (targetTable.participants || []).some(
        (p) => p.id === ctx.me.id && !p.forfeited
      );

      overlay.classList.remove("hidden");
      const nextSheetHtml = `
        <div class="game-room-topbar">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:900;font-size:15.5px;color:#fef08a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${gameMeta.icon} ${esc(targetTable.title)}
            </div>
            <div class="muted-xs">
              ${
                targetTable.status === "finished"
                  ? "🏁 賽局已完賽結算（檢視結果後可關閉返回大廳）"
                  : amIn
                  ? "⚔️ 專屬對戰室（可隨時切分頁或暫離回大廳）"
                  : "👀 場邊觀戰／應援預測模式（同步觀看公開賽況）"
              }
            </div>
          </div>
          <button type="button" class="btn ${targetTable.status === "finished" ? "btn-gold" : "btn-secondary"} btn-sm" style="flex-shrink:0;" onclick="PartyGamesUI.minimizeRoomWindow()">
            ${targetTable.status === "finished" ? "✕ 關閉結果" : amIn ? "← 回大廳" : "✕ 離開觀戰"}
          </button>
        </div>
        <div class="game-room-body">
          ${this.renderTableCard(targetTable, ctx, playerMap, { inRoomOverlay: true })}
        </div>
      `;
      if (this._lastOverlayHtml === nextSheetHtml) return;
      this._lastOverlayHtml = nextSheetHtml;
      sheet.innerHTML = nextSheetHtml;

      const nextBody = sheet.querySelector(".game-room-body");
      if (nextBody) nextBody.scrollTop = prevScroll;
      const newDetails = sheet.querySelectorAll("details");
      openDetailsIdx.forEach((idx) => {
        if (newDetails[idx]) newDetails[idx].open = true;
      });
      Object.entries(savedDrafts).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) {
          el.value = val;
          el.dataset.dirty = "1";
          if (id === activeId) el.focus();
        }
      });
      window.PartyApp?.syncKbdOpenState?.();
    },

    renderGameRuleBlock(gameMeta, collapsible = false, defaultOpen = false, globalCfg = null) {
      if (!gameMeta) return "";
      const dynScoring =
        CFG.getDynamicScoringRule
          ? CFG.getDynamicScoringRule(gameMeta, globalCfg || window.PartyApp?.data?.globalCfg)
          : gameMeta.scoringRule || "";
      const dynAchv =
        CFG.getDynamicAchievementRule
          ? CFG.getDynamicAchievementRule(gameMeta)
          : gameMeta.achievementRule || "";
      const body = `
        <div class="rule-block-inner">
          <div><b class="cyan-text">🎯 玩法規則（${gameMeta.minPlayers}～${gameMeta.maxPlayers}人）：</b>${esc(gameMeta.howToPlay || gameMeta.desc)}</div>
          <div style="margin-top:5px;"><b class="gold-text">🏆 積分規則：</b>${esc(dynScoring)}</div>
          ${
            dynAchv
              ? `<div class="rule-achv-line"><b>🏅 專屬成就：</b>${esc(dynAchv)}</div>`
              : ""
          }
        </div>
      `;
      if (!collapsible) {
        return `<div class="rule-guide-box">${body}</div>`;
      }
      return `
        <details class="rule-guide-box" ${defaultOpen ? "open" : ""}>
          <summary>📖 查看【${esc(gameMeta.name)}】玩法 ＆ 積分規則</summary>
          ${body}
        </details>
      `;
    },

    renderLobby(ctx, opts = {}) {
      const { me, players, tables, cheers, globalCfg, sceneInfo } = ctx;
      const forceTestOnly = Boolean(opts.forceTestOnly);
      const unlimitedWarmup = Boolean(opts.unlimitedWarmup || sceneInfo.scene === "pre_event");
      const isHappy = !forceTestOnly && sceneInfo.scene === "happy_hour";
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const dayKey = window.PartyApp.getEffectiveDayKey
        ? window.PartyApp.getEffectiveDayKey(ctx)
        : g.activeDayKey || "2026-12-31";
      const playerMap = {};
      (players || []).forEach((p) => (playerMap[p.id] = p));

      const activeTables = (tables || [])
        .filter(
          (t) =>
            (t.status === "open" || t.status === "playing" || t.status === "settling") &&
            (!forceTestOnly || t.is_test_run)
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

      const myCheerByTable = {};
      (cheers || []).forEach((c) => {
        if (c.supporter_id === me.id && c.status !== "cancelled") {
          myCheerByTable[c.table_id] = c;
        }
      });

      const myFinished = (tables || [])
        .filter((t) => {
          if (t.status !== "finished" || t.day_key !== dayKey) return false;
          if (forceTestOnly && !t.is_test_run) return false;
          const didPlay = (t.participants || []).some((p) => p.id === me.id);
          return didPlay || Boolean(myCheerByTable[t.id]);
        })
        .sort((a, b) =>
          String(b.finished_at || b.updated_at || b.created_at).localeCompare(
            String(a.finished_at || a.updated_at || a.created_at)
          )
        );

      const myActiveTbl = this.getMyActiveTable(me.id, tables);
      const hasTables = activeTables.length > 0;

      const hhPctBanner = Math.round((Number(g.happyHourBonusRate ?? 0.5) || 0.5) * 100);
      return `
        <div class="party-banner ${isHappy ? "happy-hour" : ""}" ${forceTestOnly ? 'style="border-color:rgba(56,189,248,0.55);"' : ""}>
          <div class="party-banner-top">
            <span class="scene-pill ${forceTestOnly ? "pill-cyan" : isHappy ? "pill-fire" : "pill-gold"}">
              ${
                forceTestOnly
                  ? "🧪 新手練習場（每款免費試玩 1 次）"
                  : isHappy
                  ? `🔥 Happy Hour 限時加成（勝利 +${hhPctBanner}%）`
                  : "🎲 Party Game 自由賽桌"
              }
            </span>
            ${
              !myActiveTbl && hasTables
                ? `<button class="btn ${forceTestOnly ? "btn-primary" : "btn-gold"} btn-sm" onclick="PartyGamesUI.openCreateModal(${forceTestOnly})">
                     ${forceTestOnly ? "🧪 開測試局" : "➕ 開新賽桌"}
                   </button>`
                : ""
            }
          </div>
          ${
            forceTestOnly
              ? `<p class="muted-xs" style="margin-top:7px;">
                   💡 每款享 1 次免費測試（可揪人或補 🤖 AI 陪練）。
                 </p>`
              : `<details class="rule-guide-box" data-detail-key="stage-rule-quick" style="margin-top:9px;margin-bottom:0;">
                  <summary>📜 賽桌計分 ＆ 應援速覽（每日 08:00 重置）</summary>
                  <div class="rule-block-inner">
                    <div>• <b>⚔️ 參賽（每日 ${g.maxScoringPlaysPerGamePerDay} 次／款）</b>：免費不扣分，未勝亦得 <b>+${Number(g.partyPartPts ?? 5)} PT</b>；滿額後可免費「🤝 陪玩（0 分）」。</div>
                    <div style="margin-top:4px;">• <b>📣 場邊預測（每日 ${g.maxCheersPerGamePerDay} 次／款）</b>：開賽前免費選贏家，命中 <b>+${Number(g.partyCheerPts ?? 10)} PT</b>。</div>
                    <div style="margin-top:4px;">• <b>🔥 Happy Hour</b>：勝利積分 <b>+${hhPctBanner}%</b> ｜ <b>🚀 破冰先鋒</b>：每日首桌完賽桌長 <b>+25 PT</b>。</div>
                  </div>
                </details>`
          }
        </div>

        ${
          !hasTables
            ? `<div class="empty-card">
                <div style="font-size:34px;margin-bottom:6px;">${forceTestOnly ? "🎮" : "🎯"}</div>
                <div style="font-weight:700;font-size:16px;">${forceTestOnly ? "目前沒有進行中的練習桌" : "目前沒有進行中的賽桌"}</div>
                <div class="muted-sm" style="margin:6px 0 14px;">
                  ${
                    forceTestOnly
                      ? "任選一款遊戲開啟免費測試局（支援 AI 陪練）"
                      : "開桌揪人對決，或在場邊免費預測賺積分！"
                  }
                </div>
                <button class="btn ${forceTestOnly ? "btn-primary" : "btn-gold"}" onclick="PartyGamesUI.openCreateModal(${forceTestOnly})">
                  ${forceTestOnly ? "🧪 開免費測試局" : "➕ 開新賽桌"}
                </button>
              </div>`
            : activeTables.map((t) => this.renderLobbyDoorCard(t, ctx, playerMap, myActiveTbl)).join("")
        }

        <div class="section-card" style="margin-top:14px;">
          <details class="my-history-details" data-detail-key="stage-quota-wall">
            <summary>
              <span style="font-weight:800;font-size:15px;color:#fff;">📊 ${forceTestOnly ? "7 款小遊戲規則一覽" : `今日遊戲額度 ＆ 規則（<span style="white-space:nowrap;">${esc(dayKey)}</span>）`}</span>
              <span class="sched-toggle-pill">
                <span class="hist-closed-txt">展開 ▾</span>
                <span class="hist-open-txt">收合 ▴</span>
              </span>
            </summary>
            <div class="quota-grid" style="margin-top:10px;">
              ${CFG.PARTY_GAMES.map((gm) => {
                const u = window.PartyEngine.getDailyGameUsage(me.id, gm.id, dayKey, tables, cheers);
                const testUsed = window.PartyEngine.getTestHostUsage(me.id, gm.id, tables, me);
                const playFull = u.playCount >= g.maxScoringPlaysPerGamePerDay;
                const cheerFull = u.cheerCount >= g.maxCheersPerGamePerDay;
                return `
                  <details class="quota-details-card" data-detail-key="stage-quota-${gm.id}">
                    <summary class="quota-item quota-item-2row" style="border-bottom:none;cursor:pointer;list-style:none;">
                      <div class="quota-head-row">
                        <span class="quota-name">${gm.icon} <b>${esc(gm.name)}</b></span>
                        <span class="rule-hint-pill">規則 ▾</span>
                      </div>
                      <div class="quota-badges">
                        ${testUsed < 1 ? `<span class="q-tag q-ok">🧪 測試 0/1</span>` : ""}
                        ${
                          !forceTestOnly
                            ? `<span class="q-tag ${playFull ? "q-muted" : "q-ok"}">參賽 ${u.playCount}/${g.maxScoringPlaysPerGamePerDay}</span>
                               <span class="q-tag ${cheerFull ? "q-lock" : "q-cheer"}">應援 ${u.cheerCount}/${g.maxCheersPerGamePerDay}</span>`
                            : testUsed >= 1
                            ? `<span class="q-tag q-muted">✅ 已完成試玩</span>`
                            : ""
                        }
                      </div>
                    </summary>
                    ${this.renderGameRuleBlock(gm, false)}
                  </details>
                `;
              }).join("")}
            </div>
          </details>
        </div>

        ${
          myFinished.length > 0
            ? `<div class="section-card" style="margin-top:14px;">
                <details class="my-history-details" data-detail-key="stage-my-finished">
                  <summary>
                    <span style="font-weight:800;font-size:15px;color:#fff;">🏁 我的今日完賽紀錄（${myFinished.length} 場）</span>
                    <span class="sched-toggle-pill">
                      <span class="hist-closed-txt">展開 ▾</span>
                      <span class="hist-open-txt">收合 ▴</span>
                    </span>
                  </summary>
                  <div class="my-history-scroll" data-scroll-key="my-finished-tables">
                    ${myFinished
                      .map((t) => {
                        const rawWinners = t.winner_ids || [];
                        const isTie = rawWinners.includes("__pvp_tie__");
                        const isCoopFail = rawWinners.includes("__coop_fail__");
                        const realWinIds = rawWinners.filter(
                          (w) => w !== "__coop_fail__" && w !== "__pvp_tie__"
                        );
                        const didPlay = (t.participants || []).some((p) => p.id === me.id);
                        const myCh = myCheerByTable[t.id];
                        const tsParts = window.PartyEngine.taipeiParts(
                          Date.parse(t.finished_at || t.updated_at || t.created_at || "") || Date.now()
                        );
                        const timeTag = `${tsParts.hh}:${tsParts.mi}`;

                        const roleBadge = didPlay
                          ? `<span class="cb-block-mid st-cyan">⚔️ 參賽</span>`
                          : `<span class="cb-block-mid st-gold">📣 應援</span>`;

                        let resCls = "st-wait";
                        let resTxt = "👏 完賽 ▸";
                        if (didPlay) {
                          if (!isCoopFail && realWinIds.includes(me.id)) {
                            resCls = "st-gold";
                            resTxt = "🏆 獲勝 ▸";
                          } else if (isTie) {
                            resCls = "st-cyan";
                            resTxt = "⚖️ 平手 ▸";
                          } else if (isCoopFail) {
                            resCls = "st-out";
                            resTxt = "💥 翻車 ▸";
                          }
                        } else if (myCh) {
                          if (myCh.status === "won") {
                            resCls = "st-ready";
                            resTxt = "🎯 命中 ▸";
                          } else if (myCh.status === "refunded" || isTie) {
                            resCls = "st-cyan";
                            resTxt = "⚖️ 平手 ▸";
                          } else {
                            resCls = "st-wait";
                            resTxt = "📣 未中 ▸";
                          }
                        }

                        return `<div class="cb-row-3col clickable-row" onclick="PartyApp.openTableHistoryModal('${esc(t.id)}')">
                          <div class="cb-cell-stack">
                            <div class="cb-cell-main" title="${esc(t.title)}">${esc(t.title)}</div>
                            <div class="muted-xs">🕒 ${esc(timeTag)}・點擊看回顧</div>
                          </div>
                          ${roleBadge}
                          <span class="cb-block-stat ${resCls}">${resTxt}</span>
                        </div>`;
                      })
                      .join("")}
                  </div>
                </details>
              </div>`
            : ""
        }
      `;
    },

    renderLobbyDoorCard(table, ctx, playerMap, myActiveTbl) {
      const { me, tables, cheers, globalCfg, sceneInfo } = ctx;
      const isWarmupScene = sceneInfo?.scene === "pre_event";
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const gameMeta = CFG.PARTY_GAMES.find((x) => x.id === table.game_type) || CFG.PARTY_GAMES[0];
      const parts = table.participants || [];
      const activeParts = parts.filter((p) => !p.forfeited);
      const amIn = activeParts.some((p) => p.id === me.id);
      const tableCheers = (cheers || []).filter((c) => c.table_id === table.id);
      const myCheer = tableCheers.find((c) => c.supporter_id === me.id);
      const usage = window.PartyEngine.getDailyGameUsage(
        me.id,
        table.game_type,
        table.day_key,
        tables,
        cheers
      );
      const myTestUsed = isWarmupScene ? 0 : window.PartyEngine.getTestHostUsage(me.id, table.game_type, tables, me);
      const canJoinMore = parts.length < gameMeta.maxPlayers;
      const nextIsScoring = usage.playCount < g.maxScoringPlaysPerGamePerDay;
      const busyElsewhere = Boolean(myActiveTbl && myActiveTbl.id !== table.id);

      const remainSec = Math.max(
        0,
        Math.ceil((Date.parse(table.opens_until) - window.PartyDB.serverNowMs) / 1000)
      );
      const mm = String(Math.floor(remainSec / 60)).padStart(2, "0");
      const ss = String(remainSec % 60).padStart(2, "0");
      const hostName =
        playerMap[table.host_id]?.name || table.host_name || parts[0]?.name || "桌長";
      const minNeed =
        table.game_type === "soul_sync_2v2" && parts.length === 3
          ? 1
          : Math.max(0, gameMeta.minPlayers - parts.length);

      const spectators = this.getSpectatorsForTable(table, ctx, playerMap);
      const liveWatchers = spectators.filter((s) => s.watching);

      return `
        <div class="lobby-door-card ${amIn ? "my-room-border" : table.is_happy_hour ? "hh-border" : ""}">
          <div class="table-header" style="margin-bottom:6px;">
            <div>
              <span class="game-chip">${gameMeta.icon} ${esc(table.title)}</span>
              ${
                table.is_test_run
                  ? `<span class="scene-pill pill-cyan" style="margin-left:4px;font-size:11px;">🧪 練習局(0分)</span>`
                  : table.is_happy_hour
                  ? `<span class="hh-tag">🔥 加成+${Math.round((Number(g.happyHourBonusRate) || 0.5) * 100)}%</span>`
                  : ""
              }
              ${
                table.status === "open"
                  ? minNeed > 0
                    ? `<span class="hh-tag" style="background:linear-gradient(135deg,#f97316,#e11d48);">差 ${minNeed} 人開局</span>`
                    : canJoinMore
                    ? `<span class="q-tag q-ok" style="margin-left:4px;">🟢 可開戰</span>`
                    : `<span class="q-tag q-muted" style="margin-left:4px;">🔒 已滿</span>`
                  : ""
              }
            </div>
            <span class="status-badge st-${table.status} ${table.status === "open" ? "live-countdown" : ""}" ${table.status === "open" ? `data-until="${esc(table.opens_until)}" data-prefix="${table.is_test_run ? "⏳ 練習集結" : "⏳ 集結"}"` : ""}>
              ${
                table.status === "open"
                  ? `⏳ 集結 ${mm}:${ss}`
                  : table.status === "playing"
                  ? "⚔️ 對戰中"
                  : "⚖️ 確認勝負"
              }
            </span>
          </div>

          <div style="margin-bottom:8px;display:flex;flex-direction:column;gap:5px;">
            <div class="part-chips">
              ${activeParts
                .map(
                  (p) => `<span class="part-chip ${p.id === table.host_id ? "scoring" : ""}" style="padding:2px 8px;">
                    <span>${p.id === table.host_id ? "👑 " : ""}${esc(p.name)}</span>
                  </span>`
                )
                .join("") || `<span class="muted-xs">等待加入</span>`}
              <span class="q-tag q-muted">🏃 ${activeParts.length}/${gameMeta.maxPlayers}人</span>
              ${liveWatchers.length > 0 ? `<span class="q-tag q-ok">👀 觀戰×${liveWatchers.length}</span>` : ""}
              ${
                myCheer
                  ? `<span class="q-tag q-cheer">📣 已預測：${esc(myCheer.pick_label)}</span>`
                  : !table.is_test_run && tableCheers.length > 0
                  ? `<span class="q-tag q-cheer">📣 預測×${tableCheers.length}</span>`
                  : ""
              }
            </div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${
              amIn
                ? `<button class="btn btn-gold btn-sm" style="width:100%;" onclick="PartyGamesUI.openRoomWindow('${table.id}')">
                     🎮 進入我的對戰室
                   </button>`
                : table.status === "open"
                ? `
                    ${
                      busyElsewhere
                        ? `<button class="btn btn-secondary btn-xs" style="flex:1;" disabled>🔒 你正在另一房參賽中</button>`
                        : table.is_test_run && !table.is_warmup && myTestUsed >= 1
                        ? `<button class="btn btn-secondary btn-xs" style="flex:1;" disabled>✅ 此款測試機會已用</button>`
                        : canJoinMore
                        ? `<button class="btn btn-primary btn-sm" style="flex:1.2;" onclick="PartyGamesUI.joinTable('${table.id}')">
                             🙋 ${
                               myCheer
                                 ? "改為參賽(消預測)"
                                 : table.is_test_run
                                 ? "加入測試(扣試玩1次)"
                                 : nextIsScoring
                                 ? "加入計分賽(免費)"
                                 : "🤝 陪玩參賽(0分)"
                             }
                           </button>`
                        : ""
                    }
                    <button class="btn btn-secondary btn-sm" style="flex:1;" onclick="PartyGamesUI.openRoomWindow('${table.id}')">
                      ${table.is_test_run ? "👀 查看房間" : myCheer ? "↺ 進房改預測／觀戰" : `📣 免費預測 (${tableCheers.length})`}
                    </button>
                  `
                : `<button class="btn btn-secondary btn-sm" style="width:100%;" onclick="PartyGamesUI.openRoomWindow('${table.id}')">
                     👀 進入觀戰${myCheer ? `（已預測：${esc(myCheer.pick_label)}）` : ""}
                   </button>`
            }
          </div>
        </div>
      `;
    },

    renderTableCard(table, ctx, playerMap, opts = {}) {
      const { me, tables, cheers, globalCfg } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const inRoomOverlay = Boolean(opts.inRoomOverlay);
      const gameMeta = CFG.PARTY_GAMES.find((x) => x.id === table.game_type) || CFG.PARTY_GAMES[0];
      const parts = table.participants || [];
      const amIn = parts.some((p) => p.id === me.id && !p.forfeited);
      const isHost = table.host_id === me.id;
      const tableCheers = (cheers || []).filter((c) => c.table_id === table.id);
      const myCheer = tableCheers.find((c) => c.supporter_id === me.id);
      const usage = window.PartyEngine.getDailyGameUsage(
        me.id,
        table.game_type,
        table.day_key,
        tables,
        cheers
      );

      const remainSec = Math.max(
        0,
        Math.ceil((Date.parse(table.opens_until) - window.PartyDB.serverNowMs) / 1000)
      );
      const mm = String(Math.floor(remainSec / 60)).padStart(2, "0");
      const ss = String(remainSec % 60).padStart(2, "0");

      const spectators = this.getSpectatorsForTable(table, ctx, playerMap);

      return `
        <div class="table-card ${table.is_happy_hour ? "hh-border" : ""}">
          <div class="table-header">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${
                inRoomOverlay
                  ? table.is_test_run
                    ? `<span class="scene-pill pill-cyan">🧪 練習局 (0分)</span>`
                    : table.is_happy_hour
                    ? `<span class="hh-tag">🔥 加成+${Math.round((Number(g.happyHourBonusRate) || 0.5) * 100)}%</span>`
                    : `<span class="muted-xs" style="font-weight:700;color:#cbd5e1;">🏆 計分賽桌</span>`
                  : `<span class="game-chip">${gameMeta.icon} ${esc(table.title)}</span>
                     ${
                       table.is_test_run
                         ? `<span class="scene-pill pill-cyan" style="margin-left:4px;">🧪 練習局 (0分)</span>`
                         : table.is_happy_hour
                         ? `<span class="hh-tag">🔥 加成+${Math.round((Number(g.happyHourBonusRate) || 0.5) * 100)}%</span>`
                         : ""
                     }`
              }
            </div>
            <span class="status-badge st-${table.status} ${table.status === "open" ? "live-countdown" : ""}" ${table.status === "open" ? `data-until="${esc(table.opens_until)}" data-prefix="${table.is_test_run ? "⏳ 練習集結" : "⏳ 集結"}"` : ""}>
              ${
                table.status === "open"
                  ? table.is_test_run
                    ? `⏳ 練習集結 ${mm}:${ss}`
                    : `⏳ 集結 ${mm}:${ss}`
                  : table.status === "playing"
                  ? "⚔️ 對戰中"
                  : table.status === "finished"
                  ? "🏁 已完賽"
                  : "⚖️ 確認勝負"
              }
            </span>
          </div>

          <!-- 遊戲玩法與計分規則說明（預設收合讓參賽名單、加入/開賽與應援預測直接站上第一屏！） -->
          ${this.renderGameRuleBlock(gameMeta, true, false)}

          <!-- 參賽選手列 -->
          <div class="participants-box">
            <div class="sub-label">🏃 參賽選手 (${parts.length}/${gameMeta.maxPlayers})：</div>
            <div class="part-chips">
              ${parts
                .map((p) => {
                  const pl = playerMap[p.id] || {
                    name: p.name,
                    avatar: p.isBot || String(p.id).startsWith("bot_") ? "🤖" : "",
                  };
                  const canSwapTeam =
                    table.status === "open" &&
                    p.id === me.id &&
                    table.game_type === "soul_sync_2v2" &&
                    parts.length >= 3;
                  return `<div class="part-chip ${p.forfeited ? "fun-only" : p.isScoring ? "scoring" : "fun-only"}" ${p.forfeited ? 'style="opacity:0.5;text-decoration:line-through;"' : ""}>
                    ${avatarHtml(pl, 24)}
                    <span>${esc(pl.name)}</span>
                    ${
                      p.team
                        ? `<em class="team-badge" ${canSwapTeam ? `style="cursor:pointer;" title="點擊切換組別" onclick="PartyGamesUI.swapMyTeam('${table.id}')"` : ""}>${esc(p.teamLabel || p.team)}${canSwapTeam ? " ⇄" : ""}</em>`
                        : ""
                    }
                    <small>${p.forfeited ? "🏳️已棄權" : table.is_test_run ? "練習0分" : p.isScoring ? "🏆計分局" : "🤝陪玩0分"}</small>
                  </div>`;
                })
                .join("")}
            </div>
          </div>

          <!-- 👀 場邊觀戰 ＆ 應援名單（無人觀戰時縮成精簡一行，不浪費第一屏空間！） -->
          ${
            spectators.length > 0
              ? `<div class="spectators-box" style="margin-top:8px;">
                   <div class="sub-label" style="margin-bottom:4px;">👀 場邊觀戰 ＆ 應援名單（${spectators.length} 人）：</div>
                   <div class="part-chips">
                     ${spectators
                       .map(
                         (s) => `<div class="part-chip spec-chip">
                           ${avatarHtml({ name: s.name, avatar: s.avatar }, 20)}
                           <span>${esc(s.name)}</span>
                           <small style="color:${s.cheer ? "#fde047" : "#7dd3fc"};">${
                             s.cheer ? `📣${esc(s.cheer.pick_label)}` : "👀觀戰中"
                           }</small>
                         </div>`
                       )
                       .join("")}
                   </div>
                 </div>`
              : table.status !== "finished"
              ? `<div class="muted-xs" style="margin-top:6px;">👀 場邊觀戰：0 人</div>`
              : ""
          }

          ${
            table.status === "open"
              ? this.renderOpenControls(table, gameMeta, me, amIn, isHost, usage, myCheer, tableCheers, g, remainSec, ctx)
              : table.status === "finished"
              ? this.renderFinishedRoomStage(table, ctx, playerMap)
              : this.renderPlayingArea(table, gameMeta, ctx, playerMap, amIn, isHost, tableCheers, myCheer)
          }
        </div>
      `;
    },

    renderOpenControls(table, gameMeta, me, amIn, isHost, usage, myCheer, tableCheers, g, remainSec, ctx = null) {
      const parts = table.participants || [];
      const canJoinMore = parts.length < gameMeta.maxPlayers;
      const nextIsScoring = usage.playCount < g.maxScoringPlaysPerGamePerDay;
      const cheerLeft = g.maxCheersPerGamePerDay - usage.cheerCount;
      const isWarmup = Boolean(table.is_warmup || ctx?.sceneInfo?.scene === "pre_event");
      const myTestUsed = isWarmup
        ? 0
        : window.PartyEngine.getTestHostUsage(
            me.id,
            table.game_type,
            ctx?.tables || window.PartyApp?.data?.tables || [],
            me
          );

      // 應援預測選項
      let cheerTargets = [];
      if (gameMeta.cheerMode === "coop" || (table.game_type === "soul_sync_2v2" && parts.length <= 2)) {
        cheerTargets = [
          { key: "coop_pass", label: "✅ 闖關成功" },
          { key: "coop_fail", label: "💥 挑戰翻車" },
        ];
      } else if (table.game_type === "soul_sync_2v2" && parts.length > 2) {
        cheerTargets = [
          { key: "team_A", label: "🅰️ A 組獲勝" },
          { key: "team_B", label: "🅱️ B 組獲勝" },
        ];
      } else {
        cheerTargets = parts.map((p) => ({ key: p.id, label: `📣 預測 ${p.name} 贏` }));
      }

      const invalidSoulCount = table.game_type === "soul_sync_2v2" && parts.length === 3;
      const canStartNow = parts.length >= gameMeta.minPlayers && !invalidSoulCount;

      return `
        <div class="open-actions">
          ${
            !amIn && canJoinMore
              ? table.is_test_run && myTestUsed >= 1
                ? `<div class="locked-cheer-msg" style="text-align:center;">✅ 此遊戲免費測試機會已用</div>`
                : `<button class="btn btn-primary" onclick="PartyGamesUI.joinTable('${table.id}')">
                    🙋 ${
                      myCheer
                        ? "改為加入參賽（將自動取消預測）"
                        : table.is_test_run
                        ? "加入測試局（扣試玩1次）"
                        : nextIsScoring
                        ? `加入計分賽（今日 ${usage.playCount + 1}/${g.maxScoringPlaysPerGamePerDay}）`
                        : "加入陪玩（0分）"
                    }
                  </button>`
              : amIn && !isHost
              ? `<button class="btn btn-ghost btn-sm" onclick="PartyGamesUI.leaveTable('${table.id}')">退出參賽</button>`
              : ""
          }

          ${
            invalidSoulCount
              ? `<div class="muted-xs" style="color:#fcd34d;">🤝 靈魂默契限 2 人或 4 人，請再等 1 人加入</div>`
              : ""
          }

          ${
            isHost
              ? (() => {
                  const lastNudgeAt = Number(table.game_state?.lastNudgeAt) || 0;
                  const nudgeCoolSec = Math.max(
                    0,
                    Math.ceil((lastNudgeAt + 20000 - window.PartyDB.serverNowMs) / 1000)
                  );
                  const minNeed =
                    table.game_type === "soul_sync_2v2" && parts.length === 3
                      ? 1
                      : Math.max(0, gameMeta.minPlayers - parts.length);
                  return `<div class="host-row">
                    <button class="btn btn-gold" ${!canStartNow ? "disabled" : ""} onclick="PartyGamesUI.startTable('${table.id}')">
                      🚀 ${remainSec === 0 ? "時間到！立即開賽" : `人齊開賽（${table.game_type === "soul_sync_2v2" ? "2人/4人" : `至少${gameMeta.minPlayers}人`}）`}
                    </button>
                    ${
                      !table.is_test_run && canJoinMore
                        ? `<button class="btn btn-primary btn-sm ${nudgeCoolSec > 0 ? "live-nudge-cd" : ""}" data-nudge-until="${lastNudgeAt + 20000}" ${nudgeCoolSec > 0 ? "disabled" : ""} onclick="PartyGamesUI.nudgeTablePlayers('${table.id}')">
                             📢 ${
                               nudgeCoolSec > 0
                                 ? `已廣播 (${nudgeCoolSec}s)`
                                 : minNeed > 0
                                 ? `廣播催人（差 ${minNeed} 人）`
                                 : "廣播揪人進房"
                             }
                           </button>`
                        : ""
                    }
                    ${
                      table.is_test_run && !canStartNow
                        ? `<button class="btn btn-primary btn-sm" onclick="PartyGamesUI.startTestWithBots('${table.id}')">
                             🤖 補 AI 陪練員單人試玩
                           </button>`
                        : ""
                    }
                    <button class="btn btn-danger btn-sm" onclick="PartyGamesUI.confirmCancelTable('${table.id}')">取消賽桌</button>
                  </div>`;
                })()
              : amIn && remainSec === 0 && canStartNow
              ? `<button class="btn btn-gold" onclick="PartyGamesUI.startTable('${table.id}')">⏰ 集結時間到！點此開戰</button>`
              : ""
          }
        </div>

        ${
          table.is_test_run
            ? `<div class="cheer-panel">
                 <div class="muted-xs" style="color:#7dd3fc;">🧪 練習局（0分，不開放預測）</div>
               </div>`
            : `<!-- 場邊觀眾免費應援預測區 -->
               <div class="cheer-panel">
                 <div class="cheer-header">
                   <span>📣 場邊預測（${tableCheers.length} 人參與・命中 +${table.cheer_pts || 10} PT）</span>
                   <span class="muted-xs">開賽前可改選</span>
                 </div>
                 ${
                   amIn
                     ? `<div class="muted-xs">你是參賽選手（場邊夥伴可免費預測）</div>`
                     : myCheer
                     ? `<div class="my-cheer-tag cheer-regret-row" style="margin-bottom:6px;">
                          <span>✅ 已選：<b>${esc(myCheer.pick_label)}</b>（今日 ${usage.cheerCount}/${g.maxCheersPerGamePerDay}）${
                            window.PartyEngine.isValidCheerPickForTable &&
                            !window.PartyEngine.isValidCheerPickForTable(myCheer.pick_key, table)
                              ? `<br><span style="color:#fda4af;">⚠️ 陣容變動，開賽將自動取消退還額度（建議改選）</span>`
                              : ""
                          }</span>
                          <button type="button" class="btn btn-ghost btn-xs" style="border-color:rgba(251,191,36,0.65);color:#fde047;flex-shrink:0;" onclick="PartyGamesUI.cancelMyCheer('${table.id}')">↺ 取消</button>
                        </div>
                        <div class="cheer-btn-grid">
                          ${cheerTargets
                            .map(
                              (ct) => `<button class="btn ${myCheer.pick_key === ct.key ? "btn-gold" : "btn-cheer"}" style="white-space:normal;line-height:1.25;word-break:break-word;" onclick="PartyGamesUI.placeCheer('${escJsAttr(table.id)}', '${escJsAttr(ct.key)}', '${escJsAttr(ct.label)}')">
                                ${myCheer.pick_key === ct.key ? "☑️ " : ""}${esc(ct.label)}
                              </button>`
                            )
                            .join("")}
                        </div>`
                     : cheerLeft <= 0
                     ? `<div class="locked-cheer-msg">🔒 今日此遊戲預測已滿 ${g.maxCheersPerGamePerDay} 次</div>`
                     : parts.length < 2 || cheerTargets.length < 2
                     ? `<div class="muted-xs">滿 2 人入座即開放預測…</div>`
                     : `<div class="cheer-btn-grid">
                         ${cheerTargets
                           .map(
                             (ct) => `<button class="btn btn-cheer" style="white-space:normal;line-height:1.25;word-break:break-word;" onclick="PartyGamesUI.placeCheer('${escJsAttr(table.id)}', '${escJsAttr(ct.key)}', '${escJsAttr(ct.label)}')">
                               ${esc(ct.label)} <small>(+${table.cheer_pts || 10})</small>
                             </button>`
                           )
                           .join("")}
                       </div>`
                 }
               </div>`
        }
      `;
    },

    renderPlayingArea(table, gameMeta, ctx, playerMap, amIn, isHost, tableCheers, myCheer) {
      const { me } = ctx;
      const gs = table.game_state || {};
      let innerHtml = "";

      if (table.game_type === "quick_draw") {
        innerHtml = this.renderQuickDraw(table, gs, me, amIn, isHost, ctx);
      } else if (table.game_type === "number_bomb") {
        innerHtml = this.renderNumberBomb(table, gs, me, amIn, playerMap);
      } else if (table.game_type === "rps_king") {
        innerHtml = this.renderRpsKing(table, gs, me, amIn, playerMap, ctx);
      } else if (table.game_type === "soul_sync_2v2") {
        innerHtml = this.renderSoulSync(table, gs, me, amIn, playerMap, ctx);
      } else if (table.game_type === "ito_numbers") {
        innerHtml = this.renderIto(table, gs, me, amIn, isHost, playerMap, ctx);
      } else if (table.game_type === "five_seconds") {
        innerHtml = this.renderFiveSeconds(table, gs, me, amIn, playerMap);
      }

      // 結算中斷／終局未寫完自癒恢復列（防斷網卡死房間！）
      const pendingSettle = this.detectPendingAutoSettle(table);
      const retrySettleHtml = pendingSettle
        ? `<div class="settle-confirm-box" style="margin-top:8px;border-color:rgba(251,191,36,0.65);">
             <div style="font-weight:800;color:#fde047;">⏳ 本局已分出勝負，正在完成積分入帳…</div>
             <div class="muted-xs" style="margin:4px 0 8px;">若對方網路中斷導致畫面停住，點擊下方按鈕即可立即安全補完結算！</div>
             <button type="button" class="btn btn-gold btn-sm" style="width:100%;" onclick="PartyGamesUI.retryStuckSettlement('${table.id}')">
               🔄 重新完成結算入帳
             </button>
           </div>`
        : "";

      // 通用結果申報與對手互認面板（Switch 與所有實體/備援結算共用）
      const settleHtml = this.renderMutualSettlementBox(table, gameMeta, me, amIn, playerMap);
      const forfeitBarHtml = amIn && !this.isPhase2Settling(table)
        ? `<div class="forfeit-bar">
             <span class="muted-xs">對方遲遲不出牌或想提前離場？</span>
             <button type="button" class="btn btn-danger btn-xs" onclick="PartyGamesUI.confirmForfeitTable('${table.id}')">🏳️ 棄權認輸</button>
           </div>`
        : "";

      return `
        <div class="playing-stage">
          ${myCheer ? `<div class="my-cheer-tag" style="margin-bottom:8px;">📣 你的免費應援預測：<b>${esc(myCheer.pick_label)}</b>（命中獎勵 +${table.cheer_pts || 10} PT）</div>` : ""}
          ${innerHtml}
          ${retrySettleHtml}
          ${settleHtml}
          ${forfeitBarHtml}
        </div>
      `;
    },

    renderFinishedRoomStage(table, ctx, playerMap) {
      return `
        <div class="playing-stage" style="margin-top:10px;">
          ${this.renderTableOutcomeReviewHtml(table, ctx, playerMap)}
          <button type="button" class="btn btn-gold" style="width:100%;margin-top:12px;" onclick="PartyGamesUI.minimizeRoomWindow()">
            ✅ 看完賽果・關閉房間返回大廳
          </button>
        </div>
      `;
    },

    renderTableOutcomeReviewHtml(table, ctx, playerMap = null) {
      const pMap = playerMap ? { ...playerMap } : {};
      if (!playerMap) {
        (ctx.players || []).forEach((p) => (pMap[p.id] = p));
      }
      (table.participants || []).forEach((p) => {
        if (!pMap[p.id]) pMap[p.id] = p;
      });
      const gs = table.game_state || {};
      const parts = table.participants || [];
      const wids = table.winner_ids || [];
      const isCoopFail = wids.includes("__coop_fail__");
      const isPvpTie = wids.includes("__pvp_tie__");
      const realWinIds = wids.filter((w) => w !== "__coop_fail__" && w !== "__pvp_tie__");
      const isCoop =
        table.game_type === "ito_numbers" ||
        (table.game_type === "soul_sync_2v2" && parts.length <= 2);

      let headline = "";
      if (isCoop) {
        headline =
          !isCoopFail && realWinIds.length > 0
            ? "🎉 合作闖關大成功！"
            : "💥 挑戰翻車失敗！";
      } else if (isPvpTie || realWinIds.length === 0) {
        headline = "⚖️ 平手和局（完賽獎勵）！";
      } else {
        const winNames = realWinIds.map((id) => pMap[id]?.name || id).join("、");
        headline = `🏆 獲勝贏家：${winNames}${realWinIds.length > 1 ? "（並列獲勝）" : ""}`;
      }

      const tsMs = Date.parse(table.finished_at || table.updated_at || table.created_at || "");
      const timeStr = Number.isFinite(tsMs)
        ? window.PartyEngine.formatDateTimeFriendly(tsMs)
        : "";

      // 各款遊戲完整過程與數據回顧
      let processHtml = "";
      if (table.game_type === "ito_numbers") {
        const ord = gs.proposedOrder || parts.map((p) => p.id);
        const sec = gs.secretNumbers || {};
        const clues = gs.clues || {};
        const theme = gs.theme || {};
        processHtml = `
          ${theme.title ? `<div class="muted-xs" style="margin-bottom:6px;">🎯 主題：<b>${esc(theme.title)}</b>（${esc(theme.low || "")} ～ ${esc(theme.high || "")}）</div>` : ""}
          <div class="sub-label">🃏 全員翻牌順序揭曉（由小 1 ➔ 大 100）：</div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${ord
              .map((pid, i) => {
                const prevNum = i > 0 ? sec[ord[i - 1]] : -999;
                const curNum = sec[pid];
                const ok = curNum === undefined || curNum >= prevNum;
                const posLbl = i === 0 ? "最小 #1" : i === ord.length - 1 ? `最大 #${i + 1}` : `第 ${i + 1}`;
                const clueTxt = clues[pid] ? `<div class="muted-xs" style="margin-top:2px;color:#bae6fd;">💬 ${esc(clues[pid])}</div>` : "";
                return `<div class="qd-multi-row" style="${ok ? "" : "border-color:rgba(251,113,133,0.65);background:rgba(225,29,72,0.14);"}">
                  <div style="min-width:0;flex:1;">
                    <span><b>${posLbl}</b>：<b>${esc(pMap[pid]?.name || pid)}</b></span>
                    ${clueTxt}
                  </div>
                  <b class="${ok ? "gold-text" : ""}" style="${ok ? "" : "color:#fda4af;"}">🎯 ${curNum ?? "?"} ${ok ? "✅" : "❌排錯"}</b>
                </div>`;
              })
              .join("")}
          </div>
        `;
      } else if (table.game_type === "quick_draw") {
        const wins = gs.wins || {};
        const rLogs = gs.roundLogs || [];
        processHtml = `
          <div class="sub-label">⚡ 搶 2 勝總比分：${parts.map((p) => `${esc(p.name)} <b>${wins[p.id] || 0}勝</b>`).join(" ｜ ")}</div>
          ${
            rLogs.length > 0
              ? rLogs
                  .map(
                    (rl, idx) => `<div class="qd-multi-row" style="flex-direction:column;align-items:flex-start;gap:3px;margin-top:4px;">
                      <div style="font-weight:800;color:#fde047;">第 ${idx + 1} 把（${rl.mode === "blind10" ? "盲按10s" : "西部拔槍"}）${rl.winnerId ? `➜ 🏆 ${esc(pMap[rl.winnerId]?.name || rl.winnerId)} 拿 1 勝` : "➜ 重賽"}</div>
                      <div class="muted-xs">${Object.entries(rl.times || {})
                        .map(([pid, v]) => {
                          const nm = esc(pMap[pid]?.name || pid);
                          if (rl.mode === "blind10") return v < 0 ? `${nm}:棄權` : `${nm}:${(v / 1000).toFixed(3)}s`;
                          return v < 0 ? `${nm}:偷跑` : `${nm}:${v}ms`;
                        })
                        .join(" ｜ ")}</div>
                    </div>`
                  )
                  .join("")
              : ""
          }
        `;
      } else if (table.game_type === "number_bomb") {
        const secret =
          gs.secretRevealed ??
          (gs.secretMask !== undefined && gs.salt !== undefined ? gs.secretMask ^ gs.salt : gs.secret);
        const gLogs = gs.guessLogs || [];
        processHtml = `
          <div style="font-weight:800;color:#fda4af;margin-bottom:6px;">💣 本局炸彈密碼：<b>${esc(secret ?? "?")}</b> ｜ ${esc(gs.lastLog || "")}</div>
          ${
            gLogs.length > 0
              ? `<div class="muted-xs">喊數紀錄：${gLogs.map((g) => `${esc(g.name)}(${g.boom ? `💥${g.val}` : g.val})`).join(" ➜ ")}</div>`
              : ""
          }
        `;
      } else if (table.game_type === "rps_king") {
        const wins = gs.wins || {};
        const rLogs = gs.roundLogs || [];
        const fp1 = parts[0];
        const fp2 = parts[1];
        processHtml = `
          <div class="rps-scoreboard" style="margin-bottom:8px;">
            <div class="rps-board-grid">
              <div class="rps-side">
                <div class="rps-pname">${esc(fp1?.name || "選手1")}</div>
                <div class="rps-pips">${[0, 1, 2].map((i) => `<span class="rps-pip ${(wins[fp1?.id] || 0) > i ? "on" : ""}"></span>`).join("")}</div>
              </div>
              <div class="rps-center-score">
                <div class="rps-big-nums"><span>${wins[fp1?.id] || 0}</span><small>:</small><span>${wins[fp2?.id] || 0}</span></div>
                <div class="rps-vs-sub">FINAL</div>
              </div>
              <div class="rps-side">
                <div class="rps-pname">${esc(fp2?.name || "選手2")}</div>
                <div class="rps-pips">${[0, 1, 2].map((i) => `<span class="rps-pip ${(wins[fp2?.id] || 0) > i ? "on" : ""}"></span>`).join("")}</div>
              </div>
            </div>
          </div>
          ${
            rLogs.length > 0
              ? `<div class="muted-xs" style="display:flex;flex-direction:column;gap:3px;">
                   ${rLogs.map((m, i) => `<div>第 ${i + 1} 拳：${esc(m)}</div>`).join("")}
                 </div>`
              : gs.lastRoundMsg
              ? `<div class="muted-xs">${esc(gs.lastRoundMsg)}</div>`
              : ""
          }
        `;
      } else if (table.game_type === "soul_sync_2v2") {
        const sc = gs.scores || {};
        const qs = gs.questions || [];
        const ansAll = gs.answers || {};
        processHtml = `
          <div class="sub-label">${parts.length <= 2 ? `💞 2人合作默契命中：<b>${sc.team_A || 0} / ${qs.length || 8} 題</b>` : `🅰️ A組 <b>${sc.team_A || 0} 分</b> vs 🅱️ B組 <b>${sc.team_B || 0} 分</b>`}</div>
          ${
            qs.length > 0
              ? `<details style="margin-top:6px;">
                   <summary class="muted-xs" style="cursor:pointer;color:#7dd3fc;">▾ 點此展開 8 題完整作答明細</summary>
                   <div style="margin-top:6px;display:flex;flex-direction:column;gap:5px;">
                     ${qs
                       .map((q, qi) => {
                         const aMap = ansAll[qi] || {};
                         const picks = parts
                           .map((p) => {
                             const c = aMap[p.id];
                             return `${esc(p.name)}:${c !== undefined ? `${["A", "B", "C", "D"][c]}(${esc(q.options?.[c] || "")})` : "-"}`;
                           })
                           .join(" ｜ ");
                         return `<div class="qd-multi-row" style="flex-direction:column;align-items:flex-start;gap:2px;">
                           <div style="font-size:12.5px;font-weight:700;">Q${qi + 1}. ${esc(q.q)}</div>
                           <div class="muted-xs">${picks}</div>
                         </div>`;
                       })
                       .join("")}
                   </div>
                 </details>`
              : ""
          }
        `;
      } else if (table.game_type === "five_seconds") {
        const sc = gs.scores || {};
        const tLogs = gs.turnLogs || [];
        processHtml = `
          <div class="sub-label">⏱️ 3 輪總得分：${parts.map((p) => `${esc(p.name)} <b>${sc[p.id] || 0}分</b>`).join(" ｜ ")}</div>
          ${
            tLogs.length > 0
              ? `<details style="margin-top:6px;">
                   <summary class="muted-xs" style="cursor:pointer;color:#7dd3fc;">▾ 展開各題挑戰與共識投票紀錄 (${tLogs.length} 題)</summary>
                   <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
                     ${tLogs
                       .map(
                         (tl, i) => `<div class="muted-xs">
                           #${i + 1} <b>${esc(pMap[tl.playerId]?.name || tl.playerId)}</b>「${esc(tl.prompt || "")}」➜ ${tl.passed ? "✅過關(+1)" : "❌失敗(+0)"}${tl.voteTxt ? `（${esc(tl.voteTxt)}）` : ""}
                         </div>`
                       )
                       .join("")}
                   </div>
                 </details>`
              : ""
          }
        `;
      }

      // 整理本桌每位參賽者與應援觀眾的積分變動
      const tLedgers = (ctx.ledger || []).filter((l) => l.meta?.tableId === table.id);
      const tCheers = (ctx.cheers || []).filter((c) => c.table_id === table.id);
      const netMap = {};
      const tagMap = {};
      parts.forEach((p) => {
        netMap[p.id] = 0;
        tagMap[p.id] = table.is_test_run ? "練習局" : p.isScoring ? "參賽" : "陪玩0分";
      });
      tCheers.forEach((c) => {
        if (netMap[c.supporter_id] === undefined) netMap[c.supporter_id] = 0;
        tagMap[c.supporter_id] = `場邊應援(${c.pick_label})`;
      });
      tLedgers.forEach((l) => {
        netMap[l.player_id] = (netMap[l.player_id] || 0) + (Number(l.delta) || 0);
      });

      return `
        <div class="reveal-card" style="border-color:rgba(251,191,36,0.6);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <div style="font-size:17px;font-weight:900;color:#fef08a;">${esc(headline)}</div>
            ${timeStr ? `<span class="muted-xs">🕒 ${esc(timeStr)}</span>` : ""}
          </div>
          ${processHtml ? `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed rgba(148,163,184,0.25);">${processHtml}</div>` : ""}
          <div style="margin-top:10px;padding-top:8px;border-top:1px dashed rgba(148,163,184,0.25);">
            <div class="sub-label">💰 本局積分變動明細：</div>
            <div class="audit-delta-chips">
              ${Object.entries(netMap)
                .map(([pid, net]) => {
                  const nm = pMap[pid]?.name || pid;
                  const cls = net > 0 ? "pos" : net < 0 ? "neg" : "";
                  const sign = net > 0 ? `+${net}` : `${net}`;
                  return `<span class="delta-chip ${cls}">${esc(nm)} ${sign} PT · ${esc(tagMap[pid] || "")}</span>`;
                })
                .join("")}
            </div>
          </div>
        </div>
      `;
    },

    // ==================== 1. ⚡ 手機毫秒決鬥 (搶 2 勝制，支援 2～16 人同時開戰！) ====================
    getMergedQdState(table, gs, themeResponses) {
      const mode = gs.mode || "draw";
      const roundSeq = gs.roundSeq || 1;
      const ready = { ...(gs.ready || {}) };
      const times = { ...(gs.times || {}) };
      const rKey = `qd_ready_${mode}_${roundSeq}`;
      const tKey = `qd_time_${mode}_${roundSeq}`;
      (themeResponses || []).forEach((r) => {
        if (r.session_id !== table.id) return;
        if (r.step_key === rKey) ready[r.player_id] = true;
        if (r.step_key === tKey && r.payload && r.payload.ms !== undefined) {
          times[r.player_id] = Number(r.payload.ms);
        }
      });
      return { mode, roundSeq, ready, times };
    },

    renderQuickDraw(table, gs, me, amIn, isHost, ctx) {
      const parts = (table.participants || []).filter((p) => !p.forfeited);
      const { mode, roundSeq, times } = this.getMergedQdState(table, gs, ctx?.themeResponses);
      const wins = gs.wins || {};
      const localDraw = this.localDrawState[table.id];
      const activeLocal =
        localDraw && localDraw.roundSeq === roundSeq ? localDraw : null;
      const rawBlind = this.blindStopwatchStart[table.id];
      const localBlindStart =
        rawBlind && typeof rawBlind === "object" && rawBlind.roundSeq === roundSeq
          ? rawBlind.startedAt
          : 0;
      const canSwitchMode =
        isHost && !activeLocal && !localBlindStart && Object.keys(times).length === 0 && roundSeq === 1;
      const gCfg = { ...CFG.DEFAULTS, ...(ctx?.globalCfg || {}) };
      const qdUnit = Number(table.entry_pts) || Number(gCfg.partyEntryPts) || 15;
      const qdCap = Math.min(8, Math.max(2, (table.participants || []).length));
      const qdMult = table.is_happy_hour ? 1 + (Number(gCfg.happyHourBonusRate) || 0.5) : 1;
      const potPreview = table.is_test_run
        ? "0 PT (練習)"
        : `${Math.round(Math.max(30, qdCap * qdUnit) * qdMult)} PT`;
      const playerMap = {};
      (ctx?.players || []).forEach((p) => (playerMap[p.id] = p));
      parts.forEach((p) => {
        if (!playerMap[p.id]) playerMap[p.id] = p;
      });

      const lastRoundHtml =
        gs.lastRound && gs.lastRound.msg
          ? `<div class="toast-inline" style="margin-bottom:8px;font-size:12.5px;">
               <div><b>📣 上把：</b>${esc(gs.lastRound.msg)}</div>
             </div>`
          : "";

      if (mode === "draw") {
        const myTime = times[me.id];
        const tappedCnt = parts.filter((p) => times[p.id] !== undefined).length;
        const allTapped = parts.length > 0 && tappedCnt >= parts.length;
        const hasValidScore = parts.some((p) => times[p.id] !== undefined && times[p.id] >= 0);

        return `
          <div class="mini-game-box">
            <div class="ss-top" style="margin-bottom:6px;">
              <div class="mini-mode-switch" style="margin-bottom:0;">
                <button class="chip-btn active" ${!canSwitchMode ? "disabled" : ""} onclick="PartyGamesUI.switchQdMode('${table.id}','draw')">🔫 西部拔槍</button>
                <button class="chip-btn" ${!canSwitchMode ? "disabled" : ""} onclick="PartyGamesUI.switchQdMode('${table.id}','blind10')">⏱️ 盲按 10.000s</button>
              </div>
              <span class="rps-round-tag">搶2勝・第 ${roundSeq} 把（${potPreview}）</span>
            </div>
            ${lastRoundHtml}
            <div class="muted-xs" style="margin:2px 0 8px;">⚡ 等變紅秒按（偷跑出局），全員按完同步開牌</div>
            ${
              myTime !== undefined
                ? `<div class="locked-cheer-msg" style="text-align:center;margin:8px 0;">
                    ${myTime === -2 ? "🏳️ 已棄權" : myTime < 0 ? "❌ 這把偷跑出局" : `⚡ 你的反應：<b class="gold-text">${myTime} ms</b>`}
                    （${tappedCnt}/${parts.length} 人完成）
                  </div>`
                : !amIn
                ? `<div class="muted-sm" style="text-align:center;margin:8px 0;">👀 第 ${roundSeq} 把進行中（${tappedCnt}/${parts.length} 人完成）</div>`
                : !activeLocal
                ? `<button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.qdStartLocalDraw('${table.id}')">
                    🔫 進入第 ${roundSeq} 把待命（變紅秒按）
                  </button>`
                : activeLocal.phase === "armed"
                ? `<div class="qd-pad armed" onclick="PartyGamesUI.qdTap('${table.id}')">
                    <div style="font-size:25px;font-weight:800;">🤫 等螢幕變紅…</div>
                    <div class="muted-xs" style="margin-top:4px;">偷按直接出局</div>
                  </div>`
                : `<div class="qd-pad fired" onclick="PartyGamesUI.qdTap('${table.id}')">
                    <div style="font-size:34px;font-weight:900;">💥 BANG！快按！</div>
                  </div>`
            }
            <div class="qd-multi-list">
              ${parts
                .map((p) => {
                  const v = times[p.id];
                  const w = wins[p.id] || 0;
                  let statCls = "st-wait";
                  let statTxt = "⏳ 待命";
                  if (v !== undefined) {
                    if (allTapped || (amIn && p.id === me.id)) {
                      if (v === -2) {
                        statCls = "st-out";
                        statTxt = "🏳️ 棄權";
                      } else if (v < 0) {
                        statCls = "st-out";
                        statTxt = "❌ 偷跑";
                      } else {
                        statCls = "st-gold";
                        statTxt = `⚡ ${v} ms`;
                      }
                    } else {
                      statCls = "st-ready";
                      statTxt = "🔒 已鎖定";
                    }
                  }
                  return `<div class="cb-row-3col">
                    <span class="cb-cell-main" title="${esc(p.name)}">${esc(p.name)}</span>
                    <span class="cb-block-mid ${w > 0 ? "st-gold" : ""}">🏆 ${w}/2勝</span>
                    <span class="cb-block-stat ${statCls}">${statTxt}</span>
                  </div>`;
                })
                .join("")}
            </div>
            ${
              !Object.values(wins).some((w) => Number(w) >= 2)
                ? isHost && tappedCnt > 0 && tappedCnt < parts.length
                  ? `<button class="btn btn-secondary btn-xs" style="width:100%;margin-top:8px;" onclick="PartyGamesUI.confirmQdForceSettle('${table.id}')">
                      🏁 有人離席？截止本把計分
                    </button>`
                  : allTapped && amIn
                  ? `<button class="btn btn-gold btn-xs" style="width:100%;margin-top:8px;" onclick="PartyGamesUI.qdForceSettle('${table.id}', ${roundSeq})">
                      🔄 全員已鎖定・立即開牌結算本把
                    </button>`
                  : ""
                : ""
            }
          </div>
        `;
      } else {
        // 盲按 10.000 秒精準王 (2~16人，搶 2 勝)
        const localStart = localBlindStart;
        const myVal = times[me.id];
        const doneCnt = parts.filter((p) => times[p.id] !== undefined).length;
        const allDone = parts.length > 0 && doneCnt >= parts.length;

        return `
          <div class="mini-game-box">
            <div class="ss-top" style="margin-bottom:6px;">
              <div class="mini-mode-switch" style="margin-bottom:0;">
                <button class="chip-btn" ${!canSwitchMode ? "disabled" : ""} onclick="PartyGamesUI.switchQdMode('${table.id}','draw')">🔫 西部拔槍</button>
                <button class="chip-btn active" ${!canSwitchMode ? "disabled" : ""} onclick="PartyGamesUI.switchQdMode('${table.id}','blind10')">⏱️ 盲按 10.000s</button>
              </div>
              <span class="rps-round-tag">搶2勝・第 ${roundSeq} 把（${potPreview}）</span>
            </div>
            ${lastRoundHtml}
            <div class="muted-xs" style="margin:2px 0 8px;">⏱️ 3 秒自動蓋牌，最接近 <b>10.000s</b> 拿 1 勝（${doneCnt}/${parts.length} 人完成）</div>
            ${
              amIn && myVal === undefined
                ? !localStart
                  ? `<button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.startBlind10('${table.id}')">▶️ 啟動第 ${roundSeq} 把 10.000s 計時</button>`
                  : `<div class="qd-pad fired" id="blind10-pad-${table.id}" onclick="PartyGamesUI.stopBlind10('${table.id}')">
                      <div id="blind10-display-${table.id}" style="font-size:32px;font-weight:900;">計時中…點此拍停！</div>
                      <div class="muted-xs">目標：10.000 秒</div>
                    </div>`
                : !amIn
                ? `<div class="muted-sm" style="text-align:center;margin:8px 0;">👀 第 ${roundSeq} 把盲按中（${doneCnt}/${parts.length} 人完成）</div>`
                : ""
            }
            <div class="qd-multi-list">
              ${parts
                .map((p) => {
                  const v = times[p.id];
                  const w = wins[p.id] || 0;
                  let statCls = "st-wait";
                  let statTxt = "⏳ 挑戰中";
                  if (v !== undefined) {
                    if (v < 0) {
                      statCls = "st-out";
                      statTxt = "🏳️ 棄權";
                    } else if (allDone || (amIn && p.id === me.id)) {
                      statCls = "st-gold";
                      statTxt = `${(v / 1000).toFixed(3)}s`;
                    } else {
                      statCls = "st-ready";
                      statTxt = "🔒 已鎖定";
                    }
                  }
                  return `<div class="cb-row-3col">
                    <span class="cb-cell-main" title="${esc(p.name)}">${esc(p.name)}</span>
                    <span class="cb-block-mid ${w > 0 ? "st-gold" : ""}">🏆 ${w}/2勝</span>
                    <span class="cb-block-stat ${statCls}">${statTxt}</span>
                  </div>`;
                })
                .join("")}
            </div>
            ${
              !Object.values(wins).some((w) => Number(w) >= 2)
                ? isHost && doneCnt >= 1 && !allDone
                  ? `<button class="btn btn-secondary btn-xs" style="width:100%;margin-top:8px;" onclick="PartyGamesUI.confirmQdForceSettle('${table.id}')">
                      🏁 有人離席？截止本把計分
                    </button>`
                  : allDone && amIn
                  ? `<button class="btn btn-gold btn-xs" style="width:100%;margin-top:8px;" onclick="PartyGamesUI.qdForceSettle('${table.id}', ${roundSeq})">
                      🔄 全員已拍停・立即開牌結算本把
                    </button>`
                  : ""
                : ""
            }
          </div>
        `;
      }
    },

    // ==================== 2. 💣 終極密碼死鬥（一爆即結束！） ====================
    renderNumberBomb(table, gs, me, amIn, playerMap) {
      const alive = (gs.aliveIds || table.participants.filter((p) => !p.forfeited).map((p) => p.id)).filter(Boolean);
      const turnIdx = alive.length > 0 ? (gs.turnIdx || 0) % alive.length : 0;
      const turnPlayerId = alive[turnIdx];
      const turnPlayer = playerMap[turnPlayerId] || table.participants.find((p) => p.id === turnPlayerId) || { name: turnPlayerId };
      const low = gs.low ?? 0;
      const high = gs.high ?? 100;
      const isMyTurn = amIn && turnPlayerId === me.id;
      const onlyOneLeft = high - low === 2;
      const forcedNum = low + 1;
      const gLogs = gs.guessLogs || [];
      const gridCls = alive.length <= 2 ? "cb-grid-2" : "cb-grid-3";

      return `
        <div class="mini-game-box">
          <div class="bomb-range">${low} <span class="muted-sm">～</span> ? <span class="muted-sm">～</span> ${high}</div>
          <div class="${gridCls}" style="margin-bottom:8px;">
            ${alive
              .map((id, idx) => {
                const nm = playerMap[id]?.name || table.participants.find((p) => p.id === id)?.name || id;
                const active = idx === turnIdx;
                return `<div class="cb-player-card ${active ? "is-active" : ""} ${id === me.id ? "is-me" : ""}">
                  <div class="cb-name" title="${esc(nm)}">#${idx + 1} ${esc(nm)}</div>
                  <div class="cb-status ${active ? "st-gold" : "st-wait"}">${active ? "🎯 出牌中" : "⏳ 待命"}</div>
                </div>`;
              })
              .join("")}
          </div>
          ${gs.lastLog ? `<div class="toast-inline" style="margin-bottom:8px;">${esc(gs.lastLog)}</div>` : ""}
          ${
            onlyOneLeft
              ? `<div class="toast-inline" style="border-color:rgba(251,113,133,0.65);color:#fda4af;text-align:center;margin-bottom:8px;">
                   😱 前後包夾！只剩唯一數字 <b>${forcedNum}</b>，輪到 ${esc(turnPlayer.name)}！
                 </div>`
              : ""
          }
          ${
            gs.loserId
              ? `<div class="muted-xs" style="text-align:center;color:#fde047;">💥 炸彈已引爆，正在完成積分結算…</div>`
              : isMyTurn
              ? `<div class="my-cheer-tag" style="text-align:center;margin-bottom:6px;border-color:rgba(251,191,36,0.65);color:#fde047;">
                   🔥 輪到你：請輸入 <b>${low + 1} ～ ${high - 1}</b>
                 </div>
                 <div class="bomb-input-row">
                  <input type="number" inputmode="numeric" pattern="[0-9]*" id="bomb-val-${table.id}" class="input-dark" min="${low + 1}" max="${high - 1}" value="${onlyOneLeft ? forcedNum : ""}" placeholder="輸入 ${low + 1} ～ ${high - 1}" onkeydown="if(event.key==='Enter') PartyGamesUI.submitBombGuess('${table.id}')">
                  <button class="btn btn-gold" onclick="PartyGamesUI.submitBombGuess('${table.id}')">💣 送出</button>
                </div>`
              : `<div class="muted-xs" style="text-align:center;">⏳ 等待 <b>${esc(turnPlayer.name)}</b> 出牌（${low + 1}～${high - 1}）</div>`
          }
          ${
            gLogs.length > 0
              ? `<div class="muted-xs" style="margin-top:8px;padding-top:6px;border-top:1px dashed rgba(148,163,184,0.2);">
                   📜 紀錄：${gLogs.slice(-6).map((g) => `${esc(g.name)}(${g.val})`).join(" ➜ ")}
                 </div>`
              : ""
          }
        </div>
      `;
    },

    // ==================== 3. ✊ 猜拳連勝王 (BO5 搶三勝，防雙人同時點拳漏記) ====================
    renderRpsKing(table, gs, me, amIn, playerMap, ctx) {
      const p1 = table.participants[0];
      const p2 = table.participants[1];
      const wins = gs.wins || { [p1?.id]: 0, [p2?.id]: 0 };
      const roundSeq = gs.roundSeq || 1;
      const rKey = `rps_r${roundSeq}`;
      const moves = { ...(gs.moves || {}) };
      (ctx?.themeResponses || []).forEach((r) => {
        if (r.session_id === table.id && r.step_key === rKey && r.payload?.move) {
          moves[r.player_id] = r.payload.move;
        }
      });
      const myMove = moves[me.id];

      const p1Wins = wins[p1?.id] || 0;
      const p2Wins = wins[p2?.id] || 0;

      return `
        <div class="mini-game-box">
          <div class="rps-scoreboard">
            <div class="rps-board-top">
              <span class="badge-pill">✊ 五戰三勝（搶 3 勝）</span>
              <span class="rps-round-tag">第 ${roundSeq} 拳</span>
            </div>
            <div class="rps-board-grid">
              <div class="rps-side ${p1?.id === me.id ? "is-me" : ""}">
                <div class="rps-pname" title="${esc(p1?.name || "")}">${esc(p1?.name || "選手1")}</div>
                <div class="rps-pips">
                  ${[0, 1, 2].map((i) => `<span class="rps-pip ${p1Wins > i ? "on" : ""}"></span>`).join("")}
                </div>
                <div class="rps-move-pill ${moves[p1?.id] ? "ready" : ""}">
                  ${moves[p1?.id] ? "✅ 已選拳" : "⏳ 思考中"}
                </div>
              </div>
              <div class="rps-center-score">
                <div class="rps-big-nums">
                  <span>${p1Wins}</span>
                  <small>:</small>
                  <span>${p2Wins}</span>
                </div>
                <div class="rps-vs-sub">VS</div>
              </div>
              <div class="rps-side ${p2?.id === me.id ? "is-me" : ""}">
                <div class="rps-pname" title="${esc(p2?.name || "")}">${esc(p2?.name || "選手2")}</div>
                <div class="rps-pips">
                  ${[0, 1, 2].map((i) => `<span class="rps-pip ${p2Wins > i ? "on" : ""}"></span>`).join("")}
                </div>
                <div class="rps-move-pill ${moves[p2?.id] ? "ready" : ""}">
                  ${moves[p2?.id] ? "✅ 已選拳" : "⏳ 思考中"}
                </div>
              </div>
            </div>
          </div>
          ${gs.lastRoundMsg ? `<div class="toast-inline" style="text-align:center;margin-top:8px;">${esc(gs.lastRoundMsg)}</div>` : ""}
          ${
            amIn
              ? `<div class="rps-btns">
                  ${[
                    { k: "rock", label: "✊ 石頭" },
                    { k: "scissors", label: "✌️ 剪刀" },
                    { k: "paper", label: "🖐️ 布" },
                  ]
                    .map(
                      (m) => `<button class="btn ${myMove === m.k ? "btn-gold" : "btn-secondary"}" onclick="PartyGamesUI.playRps('${table.id}','${m.k}')">
                        ${m.label}
                      </button>`
                    )
                    .join("")}
                </div>
                <div class="muted-xs" style="text-align:center;margin-top:6px;">
                  ${myMove ? "✅ 已選拳（開牌前點別顆可改拳）" : "點選本回合出拳，雙方選妥自動開牌"}
                </div>`
              : `<div class="muted-xs" style="text-align:center;margin-top:6px;">👀 雙方選妥後自動開牌</div>`
          }
        </div>
      `;
    },

    // ==================== 4. 🤝 2v2 靈魂默契快問快答 (鎖定前皆可改答案！) ====================
    renderSoulSync(table, gs, me, amIn, playerMap, ctx) {
      const questions = gs.questions || [];
      const qIdx = gs.qIdx || 0;
      const curQ = questions[qIdx];
      const sKey = `ss_q${qIdx}`;
      const draftKey = `${table.id}_${qIdx}`;
      const answers = { ...((gs.answers && gs.answers[qIdx]) || {}) };
      (ctx?.themeResponses || []).forEach((r) => {
        if (r.session_id === table.id && r.step_key === sKey && r.payload?.choice !== undefined && !r.payload?.unlocked) {
          answers[r.player_id] = Number(r.payload.choice);
        }
      });
      const scores = gs.scores || { team_A: 0, team_B: 0 };
      const isCoop2 = table.participants.length === 2;

      if (!curQ) {
        return `<div class="mini-game-box">題目載入完畢，結算中…</div>`;
      }

      const myLockedAns = answers[me.id];
      const isEditing = this.editingSoulKey === draftKey;
      const myDraft =
        this.localSoulDraft[draftKey] !== undefined
          ? this.localSoulDraft[draftKey]
          : myLockedAns;

      const myEntry = table.participants.find((p) => p.id === me.id);
      const teamAList = table.participants.filter((p) => p.team === "team_A");
      const teamBList = table.participants.filter((p) => p.team === "team_B");
      const myPartner =
        !isCoop2 && myEntry
          ? table.participants.find((p) => p.team === myEntry.team && p.id !== me.id)
          : null;
      const statusGridCls = table.participants.length <= 2 ? "cb-grid-2" : "cb-grid-4";
      const hhMult = table.is_happy_hour
        ? 1 + (Number(ctx?.globalCfg?.happyHourBonusRate ?? CFG.DEFAULTS.happyHourBonusRate) || 0.5)
        : 1;
      const coopPt56 = table.is_test_run ? 0 : Math.round(25 * hhMult);
      const coopPt78 = table.is_test_run ? 0 : Math.round(40 * hhMult);

      return `
        <div class="mini-game-box">
          <div class="ss-top">
            <span class="badge-pill">第 ${qIdx + 1} / ${questions.length} 題</span>
            ${
              isCoop2
                ? `<span class="gold-text">💞 同步 <b>${scores.team_A || 0}</b> 題（${table.is_test_run ? "練習局 0 分" : `5~6題 +${coopPt56} / 7~8題 +${coopPt78} PT`}）</span>`
                : myPartner
                ? `<span class="gold-text">🤝 你的搭檔：<b>${esc(myPartner.name)}</b></span>`
                : ""
            }
          </div>
          ${
            !isCoop2
              ? `<div class="cb-team-vs">
                   <div class="cb-team-card team-a">
                     <div class="cb-team-head">
                       <span style="color:#7dd3fc;">🅰️ A組</span>
                       <span class="cb-team-score">${scores.team_A || 0} 分</span>
                     </div>
                     <div class="cb-team-members">${teamAList.map((p) => esc(p.name)).join(" · ")}</div>
                   </div>
                   <div class="cb-vs-pill">VS</div>
                   <div class="cb-team-card team-b">
                     <div class="cb-team-head">
                       <span style="color:#fde047;">🅱️ B組</span>
                       <span class="cb-team-score">${scores.team_B || 0} 分</span>
                     </div>
                     <div class="cb-team-members">${teamBList.map((p) => esc(p.name)).join(" · ")}</div>
                   </div>
                 </div>`
              : ""
          }
          ${
            gs.lastQResult && gs.lastQResult.summaryTxt
              ? `<div class="toast-inline" style="margin-top:6px;font-size:12px;">
                   <b>上題：</b>${esc(gs.lastQResult.summaryTxt)}
                 </div>`
              : ""
          }
          <div class="q-title">${esc(curQ.q)}</div>
          <div class="opt-grid">
            ${curQ.options
              .map((opt, idx) => {
                const selected = amIn && ((myLockedAns !== undefined && !isEditing ? myLockedAns : myDraft) === idx);
                const disabled = !amIn || (myLockedAns !== undefined && !isEditing);
                return `<button class="opt-btn ${selected ? "selected" : ""}" ${disabled ? "disabled" : ""} onclick="PartyGamesUI.pickSoulDraft('${table.id}', ${qIdx}, ${idx})">
                  <b>${["A", "B", "C", "D"][idx]}.</b> ${esc(opt)}
                </button>`;
              })
              .join("")}
          </div>
          ${
            amIn
              ? myLockedAns !== undefined && !isEditing
                ? `<div class="locked-cheer-msg" style="margin-top:10px;text-align:center;">
                     <div>🔒 已鎖定 <b>${["A", "B", "C", "D"][myLockedAns]}</b></div>
                     <button type="button" class="btn btn-ghost btn-xs" style="margin-top:6px;border-color:rgba(251,191,36,0.55);color:#fde047;" onclick="PartyGamesUI.unlockSoulDraft('${table.id}', ${qIdx}, ${myLockedAns})">
                       ↺ 開牌前改答案
                     </button>
                   </div>`
                : `<div style="display:flex;gap:8px;margin-top:10px;">
                     ${
                       myLockedAns !== undefined
                         ? `<button type="button" class="btn btn-ghost btn-sm" onclick="PartyGamesUI.editingSoulKey='';PartyApp.render();">取消</button>`
                         : ""
                     }
                     <button type="button" class="btn btn-gold" style="flex:1;" ${myDraft === undefined ? "disabled" : ""} onclick="PartyGamesUI.answerSoulSync('${table.id}')">
                       🔒 ${myLockedAns !== undefined ? "更新鎖定" : "確認鎖定答案"}
                     </button>
                   </div>`
              : `<div class="muted-xs" style="text-align:center;margin-top:8px;">👀 全員鎖定後自動開牌</div>`
          }
          <div class="${statusGridCls}" style="margin-top:8px;">
            ${table.participants
              .map((p) => {
                const locked = answers[p.id] !== undefined;
                return `<div class="cb-player-card ${p.id === me.id ? "is-me" : ""}">
                  <div class="cb-name" title="${esc(p.name)}">${esc(p.name)}</div>
                  <div class="cb-status ${locked ? "st-ready" : "st-wait"}">${locked ? "🔒 已鎖定" : "⏳ 作答中"}</div>
                </div>`;
              })
              .join("")}
          </div>
        </div>
      `;
    },

    // ==================== 5. 🔢 數字順風耳（可收合打字同步舉例 ＋ 小到大地標式漸層排序！） ====================
    renderIto(table, gs, me, amIn, isHost, playerMap, ctx = null) {
      const secretMap = gs.secretNumbers || {};
      const cluesMap = gs.clues || {};
      const myNum = secretMap[me.id];
      const myClue = cluesMap[me.id] || "";
      const order = gs.proposedOrder || table.participants.map((p) => p.id);
      const theme = gs.theme || { title: "荒島求生物品實用度", low: "1：廢物", high: "100：神器" };
      const pCnt = table.participants.length;
      const baseNet = window.PartyEngine.getItoBaseNetProfit(pCnt);
      const hhRate = Number(ctx?.globalCfg?.happyHourBonusRate ?? CFG.DEFAULTS.happyHourBonusRate) || 0.5;
      const itoPartPt = Number(ctx?.globalCfg?.partyPartPts ?? CFG.DEFAULTS.partyPartPts ?? 5);
      const displayNet = table.is_test_run
        ? 0
        : Math.round(baseNet * (table.is_happy_hour ? 1 + hhRate : 1));
      const cleanLow = String(theme.low || "").replace(/^1\s*[:：]\s*/, "");
      const cleanHigh = String(theme.high || "").replace(/^100\s*[:：]\s*/, "");
      const hostName =
        playerMap[table.host_id]?.name ||
        table.participants.find((x) => x.id === table.host_id)?.name ||
        "桌長";
      const writtenCount = table.participants.filter((p) => String(cluesMap[p.id] || "").trim()).length;

      return `
        <div class="mini-game-box">
          <div class="q-title">🔢 主題：${esc(theme.title)}</div>
          <div class="muted-xs" style="margin-bottom:6px;color:#fcd34d;">
            🤝 ${pCnt} 人合作：由小排到大過關每人 <b>+${displayNet} PT</b>${table.is_happy_hour && !table.is_test_run ? `（🔥含 +${Math.round(hhRate * 100)}% 加成）` : ""}${table.is_test_run ? "（練習局 0 分）" : `（排錯亦得 +${itoPartPt} PT）`}
          </div>

          <!-- e: 左／中／右三個獨立清晰文字區塊 -->
          <div class="spectrum-3col">
            <div class="spec-col spec-low">
              <div class="spec-tag">最小端 1</div>
              <div class="spec-txt">${esc(cleanLow || theme.low)}</div>
            </div>
            <div class="spec-col spec-mid">
              <div class="spec-tag">🗣️ 暗示規則</div>
              <div class="spec-mid-hint">口頭或打字<br>禁說數字<br>小 ➔ 大</div>
            </div>
            <div class="spec-col spec-high">
              <div class="spec-tag">最大端 100</div>
              <div class="spec-txt">${esc(cleanHigh || theme.high)}</div>
            </div>
          </div>

          ${
            amIn && myNum !== undefined
              ? `<div class="peek-card" onclick="this.classList.toggle('revealed')">
                  <span class="peek-hint">🙈 點擊查看／蓋回秘密數字（僅自己可見）</span>
                  <span class="peek-secret">你的秘密數字：<b>${myNum}</b></span>
                </div>`
              : `<div class="muted-xs" style="text-align:center;margin:6px 0;">🙈 翻牌時同步揭曉全員數字</div>`
          }

          <!-- a: 隱藏折疊選單：打字寫入舉例答案並同步全員觀看 -->
          <details class="ito-clue-drawer" data-detail-key="ito_clue_${table.id}" style="margin-top:10px;">
            <summary class="ito-clue-summary">
              <span>✍️ 隱藏選單：打字寫下提示 ＆ 查看大家答案</span>
              <span class="q-tag ${writtenCount >= pCnt ? "q-ok" : "q-cheer"}">${writtenCount}/${pCnt} 已填 ▾</span>
            </summary>
            <div class="ito-clue-body">
              ${
                amIn && !gs.revealed
                  ? `<div style="display:flex;gap:6px;margin-bottom:8px;">
                       <input type="text" id="ito-clue-inp-${table.id}" class="input-dark" maxlength="40"
                         placeholder="輸入你的舉例提示（禁寫數字，例：濕掉的衛生紙）"
                         value="${esc(myClue)}"
                         oninput="this.dataset.dirty='1'"
                         onkeydown="if(event.key==='Enter') PartyGamesUI.submitItoClue('${table.id}')">
                       <button type="button" class="btn btn-gold btn-sm" style="flex-shrink:0;" onclick="PartyGamesUI.submitItoClue('${table.id}')">
                         ${myClue ? "更新" : "送出"}
                       </button>
                     </div>`
                  : ""
              }
              <div class="ito-clue-list">
                ${table.participants
                  .map((p) => {
                    const pl = playerMap[p.id] || p;
                    const txt = String(cluesMap[p.id] || "").trim();
                    return `<div class="ito-clue-item">
                      <b>${esc(pl.name)}${p.id === me.id ? "（我）" : ""}</b>
                      <span class="${txt ? "ito-clue-val" : "muted-xs"}">${txt ? `💬 ${esc(txt)}` : "⏳ 尚未填寫（可口頭講）"}</span>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>
          </details>

          <div class="sub-label" style="margin-top:12px;">
            ${
              isHost || gs.revealed
                ? "👇 請由【最上面最小 1】排到【最下面最大 100】："
                : `👇 暫定順序（由上小 ➔ 下大，由桌長【${esc(hostName)}】調整翻牌）：`
            }
          </div>

          <div class="ito-scale-cap ito-scale-min">
            <span>⬇️ 最小端（接近 1）</span>
            <b>${esc(cleanLow || theme.low)}</b>
          </div>

          <div class="ito-order-list">
            ${order
              .map((pid, idx) => {
                const isBot = String(pid).startsWith("bot_");
                const pEntry = table.participants.find((x) => x.id === pid);
                const pl = playerMap[pid] || { name: pEntry?.name || pid };
                const botHintVal = isBot
                  ? Math.max(2, Math.min(99, (secretMap[pid] || 50) + (idx % 2 === 0 ? 3 : -3)))
                  : 0;
                const clueTxt = String(cluesMap[pid] || "").trim();
                const isFirst = idx === 0;
                const isLast = idx === order.length - 1;
                const ratio = order.length <= 1 ? 0 : idx / (order.length - 1);
                const hue = Math.round(198 - ratio * 172); // 198 (冷藍小) -> 26 (暖橘紅大)
                const rankTag = isFirst
                  ? "最小 #1"
                  : isLast
                  ? `最大 #${idx + 1}`
                  : `第 ${idx + 1}`;
                return `<div class="ito-row ito-row-grid" style="border-left:4px solid hsl(${hue}, 82%, 58%);">
                  <span class="ito-rank-pill" style="background:hsla(${hue},82%,52%,0.22);border-color:hsla(${hue},82%,58%,0.55);color:hsl(${hue},95%,78%);">${rankTag}</span>
                  <div class="cb-cell-main" title="${esc(pl.name)}">
                    <div style="font-weight:800;">
                      ${esc(pl.name)}${
                        !gs.revealed && isBot
                          ? ` <small class="muted-xs">(🤖約${botHintVal})</small>`
                          : ""
                      }
                    </div>
                    ${
                      clueTxt
                        ? `<div class="ito-inline-clue">💬 ${esc(clueTxt)}</div>`
                        : ""
                    }
                  </div>
                  ${
                    gs.revealed
                      ? `<span class="cb-block-stat st-gold">🎯 ${secretMap[pid]}</span>`
                      : isHost
                      ? `<span style="display:inline-flex;gap:4px;flex-shrink:0;">
                          <button class="btn-icon" ${isFirst ? "disabled" : ""} onclick="PartyGamesUI.moveIto('${table.id}', ${idx}, -1)">⬆️</button>
                          <button class="btn-icon" ${isLast ? "disabled" : ""} onclick="PartyGamesUI.moveIto('${table.id}', ${idx}, 1)">⬇️</button>
                        </span>`
                      : `<span class="cb-block-stat st-wait">待翻牌</span>`
                  }
                </div>`;
              })
              .join("")}
          </div>

          <div class="ito-scale-cap ito-scale-max">
            <span>⬆️ 最大端（接近 100）</span>
            <b>${esc(cleanHigh || theme.high)}</b>
          </div>

          ${
            isHost && !gs.revealed
              ? `<button class="btn btn-gold" style="width:100%;margin-top:10px;" onclick="PartyGamesUI.confirmRevealIto('${table.id}')">🃏 鎖定順序・翻牌開獎！</button>`
              : !gs.revealed
              ? `<div class="muted-xs" style="text-align:center;margin-top:8px;color:#fcd34d;">👑 等待桌長 <b>${esc(hostName)}</b> 確認順序並翻牌…</div>`
              : ""
          }
        </div>
      `;
    },

    cleanFiveSecPrompt(raw) {
      return String(raw || "")
        .replace(/^\s*[58]\s*秒(?:內|鐘內)?(?:快嘴)?(?:講出|說出|舉出|答出|喊出)?\s*3\s*[個種部首樣款道項位名隻件台顆條座間家]\s*/u, "")
        .replace(/^\s*(?:講出|說出|舉出)\s*3\s*[個種部首樣款道項位名隻件台顆條座間家]\s*/u, "")
        .replace(/[！!。]+$/u, "")
        .trim();
    },

    ensureFiveSecTicker() {
      if (this._fiveSecInterval) return;
      this._fiveSecInterval = setInterval(() => {
        const overlay = document.getElementById("game-room-overlay");
        const ctx = window.PartyApp?.getContext ? window.PartyApp.getContext() : null;
        const nodes = document.querySelectorAll(".fs-live-timer");
        if (
          !nodes.length ||
          !overlay ||
          overlay.classList.contains("hidden") ||
          (ctx && !this.isPartySceneOpen(ctx))
        ) {
          clearInterval(this._fiveSecInterval);
          this._fiveSecInterval = null;
          return;
        }
        const now = window.PartyDB.serverNowMs;
        let anyExpiredJustNow = false;
        let anyStillRunning = false;
        nodes.forEach((el) => {
          const st = Number(el.getAttribute("data-started") || 0);
          if (!st) return;
          const rem = Math.min(8.0, Math.max(0, (8000 - (now - st)) / 1000));
          if (rem <= 0) {
            if (!el.classList.contains("time-up")) {
              el.classList.add("time-up");
              anyExpiredJustNow = true;
            }
            if (el.textContent !== "⏰ 8 秒時間到！") {
              el.textContent = "⏰ 8 秒時間到！";
            }
          } else {
            anyStillRunning = true;
            el.classList.remove("time-up");
            const txt = `${rem.toFixed(1)} 秒`;
            if (el.textContent !== txt) el.textContent = txt;
          }
        });
        if (anyExpiredJustNow) {
          window.PartyFX.playTone("fire");
          window.PartyFX.haptic("heavy");
        }
        if (!anyStillRunning) {
          clearInterval(this._fiveSecInterval);
          this._fiveSecInterval = null;
        }
      }, 60);
    },

    // ==================== 6. ⏱️ 8 秒不詞窮（極簡秒讀題卡 ＋ 雲端標準時鐘同步 8.0 秒倒數 ＋ 3人以上共識投票！） ====================
    renderFiveSeconds(table, gs, me, amIn, playerMap) {
      const ctx = window.PartyApp.getContext();
      const parts = table.participants;
      const activeParts = parts.filter((p) => !p.forfeited);
      const totalTurns = parts.length * 3;
      const turn = gs.turn || 0;
      const scores = gs.scores || {};
      if (turn >= totalTurns) {
        return `<div class="mini-game-box">3 輪快嘴挑戰完成！正在結算最終贏家…</div>`;
      }
      const curPlayer = parts[turn % parts.length];
      const rawPrompt = (gs.prompts && gs.prompts[turn]) || "水果";
      const curPrompt = this.cleanFiveSecPrompt(rawPrompt) || String(rawPrompt);
      const startedAt = gs.turnStartedAt || 0;
      const remain = startedAt
        ? Math.min(8.0, Math.max(0, (8000 - (window.PartyDB.serverNowMs - startedAt)) / 1000))
        : 8.0;

      if (startedAt && remain > 0) {
        this.ensureFiveSecTicker();
      }

      const humanOpponents = activeParts.filter(
        (p) => p.id !== curPlayer.id && !String(p.id).startsWith("bot_")
      );
      const useConsensus = activeParts.length > 2 && humanOpponents.length >= 2;
      const vStepKey = `fs_t${turn}`;
      const voteMap = {};
      (ctx?.themeResponses || []).forEach((r) => {
        if (r.session_id === table.id && r.step_key === vStepKey && r.payload?.pass !== undefined) {
          voteMap[r.player_id] = Boolean(r.payload.pass);
        }
      });
      const myVote = voteMap[me.id];
      const votedCount = humanOpponents.filter((p) => voteMap[p.id] !== undefined).length;
      const canVote =
        amIn &&
        (curPlayer.id !== me.id ||
          activeParts.every((p) => p.id === me.id || String(p.id).startsWith("bot_")));

      const fsGridCls =
        parts.length <= 2 ? "cb-grid-2" : parts.length === 3 ? "cb-grid-3" : "cb-grid-4";

      return `
        <div class="mini-game-box">
          <div class="ss-top" style="margin-bottom:6px;">
            <span class="badge-pill">第 ${Math.floor(turn / parts.length) + 1}/3 輪</span>
            <span class="muted-xs">🎙️ 8 秒內講滿 3 個</span>
          </div>
          <div class="${fsGridCls}" style="margin-bottom:8px;">
            ${parts
              .map((p) => {
                const isChal = p.id === curPlayer.id;
                const voted = voteMap[p.id] !== undefined;
                const isBot = String(p.id).startsWith("bot_");
                let stCls = "st-wait";
                let stTxt = p.forfeited ? "🏳️ 棄權" : "⏳ 待命";
                if (isChal) {
                  stCls = "st-gold";
                  stTxt = "🎙️ 挑戰者";
                } else if (startedAt && useConsensus && !isBot && !p.forfeited) {
                  stCls = voted ? "st-ready" : "st-wait";
                  stTxt = voted ? "✅ 已投票" : "⏳ 評分中";
                }
                return `<div class="cb-player-card ${isChal ? "is-active" : ""} ${p.id === me.id ? "is-me" : ""}">
                  <div class="cb-name" title="${esc(p.name)}">${esc(p.name)}</div>
                  <div class="cb-metric">${scores[p.id] || 0} <small style="font-size:11px;color:#94a3b8;">分</small></div>
                  <div class="cb-status ${stCls}">${stTxt}</div>
                </div>`;
              })
              .join("")}
          </div>
          ${
            gs.lastJudge && gs.lastJudge.summary
              ? `<div class="toast-inline" style="margin-bottom:8px;font-size:12px;">${esc(gs.lastJudge.summary)}</div>`
              : ""
          }
          ${
            !startedAt
              ? amIn && curPlayer.id === me.id
                ? `<button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.startFiveSecTurn('${table.id}')">🎙️ 翻開題目・啟動 8.0 秒倒數！</button>`
                : `<div class="muted-sm" style="text-align:center;">等待 <b>${esc(curPlayer.name)}</b> 翻牌啟動 8.0 秒倒數…</div>`
              : `<div class="fs-topic-card">
                   <div class="fs-topic-rule">🎙️ 8 秒內講出 3 個：</div>
                   <div class="fs-topic-main">${esc(curPrompt)}</div>
                 </div>
                 <div class="timer-giant fs-live-timer ${remain <= 0 ? "time-up" : ""}" data-started="${startedAt}">${remain <= 0 ? "⏰ 8 秒時間到！" : `${remain.toFixed(1)} 秒`}</div>
                 ${
                   useConsensus
                     ? `<div style="margin-top:8px;">
                          <div class="muted-xs" style="text-align:center;margin-bottom:6px;color:#fcd34d;">
                            🗳️ 對手共識投票（${votedCount}/${humanOpponents.length} 已投｜過半 ✅ 得分，平票 +0）
                          </div>
                          ${
                            canVote
                              ? `<div class="grid-2-btns">
                                   <button class="btn ${myVote === true ? "btn-gold" : "btn-emerald"}" onclick="PartyGamesUI.voteFiveSec('${table.id}', ${turn}, true)">
                                     ${myVote === true ? "☑️ " : "✅ "}講滿 3 個
                                   </button>
                                   <button class="btn ${myVote === false ? "btn-gold" : "btn-danger"}" onclick="PartyGamesUI.voteFiveSec('${table.id}', ${turn}, false)">
                                     ${myVote === false ? "☑️ " : "❌ "}卡詞／超時
                                   </button>
                                 </div>
                                 ${myVote !== undefined ? `<div class="muted-xs" style="text-align:center;margin-top:4px;">✅ 已送出判定（結算前可改票）</div>` : ""}`
                              : `<div class="muted-xs" style="text-align:center;">等待對手完成投票（看上方色塊狀態）</div>`
                          }
                        </div>`
                     : canVote
                     ? `<div class="grid-2-btns" style="margin-top:8px;">
                          <button class="btn btn-emerald" onclick="PartyGamesUI.judgeFiveSec('${table.id}', true, ${turn})">✅ 講滿 3 個 (+1)</button>
                          <button class="btn btn-danger" onclick="PartyGamesUI.judgeFiveSec('${table.id}', false, ${turn})">❌ 卡詞／超時 (+0)</button>
                        </div>`
                     : `<div class="muted-xs" style="text-align:center;">等待對手判定是否講滿 3 個</div>`
                 }`
          }
        </div>
      `;
    },

    // ==================== 通用：參賽者申報與對手互認結算（Switch 支援複選多贏家平分榮譽池！） ====================
    toggleSwitchWinner(tableId, pid) {
      if (!this.localSwitchWinners[tableId]) {
        this.localSwitchWinners[tableId] = new Set();
      }
      const set = this.localSwitchWinners[tableId];
      if (set.has(pid)) set.delete(pid);
      else set.add(pid);
      window.PartyApp.render();
    },

    async submitSwitchWinners(tableId) {
      const ctx = window.PartyApp.getContext();
      const tbl = (ctx.tables || []).find((t) => t.id === tableId);
      const activeIds = new Set((tbl?.participants || []).filter((p) => !p.forfeited).map((p) => p.id));
      const picked = [...(this.localSwitchWinners[tableId] || [])].filter(
        (id) => activeIds.size === 0 || activeIds.has(id)
      );
      if (picked.length === 0) {
        window.PartyApp.toast("請至少點選 1 位仍在場的本局獲勝贏家！");
        return;
      }
      delete this.localSwitchWinners[tableId];
      await this.proposeWinner(tableId, picked);
    },

    renderMutualSettlementBox(table, gameMeta, me, amIn, playerMap) {
      const proposed = table.proposed_winners;
      const confirmedBy = table.confirmed_by || [];

      if (proposed && proposed.length > 0) {
        const activePartsProp = (table.participants || []).filter((p) => !p.forfeited);
        const isAllTieProp =
          table.game_type === "switch_free" &&
          activePartsProp.length >= 2 &&
          activePartsProp.every((p) => proposed.includes(p.id));
        const names = proposed
          .map((id) => (id === "__coop_fail__" ? "闖關失敗" : playerMap[id]?.name || id))
          .join("、");
        const tieNote = isAllTieProp
          ? "（全員並列平手完賽）"
          : proposed.length > 1
          ? `（${proposed.length} 人並列平分榮譽池）`
          : "";
        if (!amIn) {
          return `
            <div class="settle-confirm-box">
              <div>⚖️ 選手申報賽果：贏家為 <b class="gold-text">${esc(names)}</b>${tieNote}</div>
              <div class="muted-xs" style="margin-top:4px;">⏳ 等待另一位參賽選手按下確認結算中…</div>
            </div>
          `;
        }
        const alreadyConfirmed = confirmedBy.includes(me.id);
        const confirmedSet = new Set(confirmedBy);
        const proposedSet = new Set(proposed);
        const activeNonWinners = activePartsProp.filter(
          (p) => !proposedSet.has(p.id)
        );
        const loserAlreadyConfirmed = activeNonWinners.some((p) => confirmedSet.has(p.id));
        const isCoWinnerBlocked =
          !isAllTieProp &&
          !proposed.includes("__pvp_tie__") &&
          !proposed.includes("__coop_fail__") &&
          activeNonWinners.length > 0 &&
          !loserAlreadyConfirmed &&
          proposedSet.has(me.id);
        return `
          <div class="settle-confirm-box">
            <div>⚖️ 待確認賽果：贏家為 <b class="gold-text">${esc(names)}</b>${tieNote}</div>
            <div class="muted-xs" style="margin:4px 0 8px;">${
              activeNonWinners.length > 0 && !isAllTieProp
                ? loserAlreadyConfirmed
                  ? "已有未入選對手提報，待贏家或另一位參賽選手按下確認即自動發放獎勵積分！"
                  : "須由未入選之對手按下確認，即自動發放獎勵積分！"
                : "需另一位參賽選手按下確認，即自動發放獎勵積分！"
            }</div>
            <div class="host-row">
              ${
                !alreadyConfirmed && !isCoWinnerBlocked
                  ? `<button class="btn btn-emerald" onclick="PartyGamesUI.confirmWinner('${table.id}')">✅ 確認無誤・發放獎勵積分</button>`
                  : `<span class="muted-sm">⏳ ${isCoWinnerBlocked ? "等待未入選之對手按確認…" : "已送出，等待對手按確認…"}</span>`
              }
              <button class="btn btn-ghost btn-sm" onclick="PartyGamesUI.resetProposal('${table.id}')">重選贏家</button>
            </div>
          </div>
        `;
      }

      if (table.game_type !== "switch_free" || this.isPhase2Settling(table)) return "";
      if (!amIn) {
        return `
          <div class="mini-game-box" style="text-align:center;">
            <div style="font-size:24px;margin-bottom:4px;">🎮📺</div>
            <div style="font-weight:800;color:#fde047;">選手正在現場電視主機／派對遊戲激戰中！</div>
            <div class="muted-xs" style="margin-top:4px;">完賽後將由選手點選本局贏家並於此畫面即時揭曉結果！</div>
          </div>
        `;
      }

      const activeParts = (table.participants || []).filter((p) => !p.forfeited);
      const activeIdSet = new Set(activeParts.map((p) => p.id));
      const rawPickedSet = this.localSwitchWinners[table.id] || new Set();
      const pickedSet = new Set([...rawPickedSet].filter((id) => activeIdSet.has(id)));
      if (this.localSwitchWinners[table.id] && pickedSet.size !== rawPickedSet.size) {
        this.localSwitchWinners[table.id] = pickedSet;
      }
      const hhRateCfg = Number(window.PartyApp?.data?.globalCfg?.happyHourBonusRate ?? CFG.DEFAULTS.happyHourBonusRate) || 0.5;
      const hhMult = table.is_happy_hour ? 1 + hhRateCfg : 1;
      const fullPot = Math.round(
        Math.max(30, Math.min(8, (table.participants || []).length) * (Number(table.entry_pts) || 15)) *
          hhMult
      );
      const allSelectedAsTie =
        pickedSet.size > 0 && activeParts.length >= 2 && pickedSet.size >= activeParts.length;
      const perWinShare =
        pickedSet.size > 0
          ? Math.max(Math.round(20 * hhMult), Math.floor(fullPot / pickedSet.size))
          : fullPot;

      return `
        <details class="manual-settle-details" open>
          <summary>🏆 完賽勾選本局贏家（可複選並列第 1）</summary>
          <div class="cheer-btn-grid" style="margin-top:8px;">
            ${activeParts
              .map((p) => {
                const sel = pickedSet.has(p.id);
                return `<button type="button" class="btn ${sel ? "btn-gold" : "btn-secondary"} btn-sm" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" onclick="PartyGamesUI.toggleSwitchWinner('${table.id}', '${esc(p.id)}')">
                  ${sel ? "☑️ " : "⬜ "}🏆 ${esc(p.name)}
                </button>`;
              })
              .join("")}
          </div>
          <button type="button" class="btn btn-gold" style="width:100%;margin-top:10px;" ${pickedSet.size === 0 ? "disabled" : ""} onclick="PartyGamesUI.submitSwitchWinners('${table.id}')">
            ${
              pickedSet.size === 0
                ? "請點選獲勝贏家"
                : allSelectedAsTie
                ? `⚖️ 全員並列平手完賽（+${Number(window.PartyApp?.data?.globalCfg?.partyTiePts ?? CFG.DEFAULTS.partyTiePts ?? 10)} PT）`
                : table.is_test_run
                ? `🏆 送出 ${pickedSet.size} 位贏家 (0分)`
                : `🏆 送出 ${pickedSet.size} 位贏家請對手確認（+${perWinShare} PT）`
            }
          </button>
        </details>
      `;
    },

    // ==================== 開桌彈窗與互動 Actions ====================
    openCreateModal(forceTestOnly = false) {
      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const existingActive = this.getMyActiveTable(ctx.me?.id, ctx.tables);
      if (existingActive) {
        window.PartyApp.toast(
          `⚔️ 你已在【${existingActive.title}】房間內，一次限參加 1 場遊戲喔！`
        );
        this.openRoomWindow(existingActive.id);
        return;
      }
      const modal = document.getElementById("party-modal");
      if (!modal) return;
      const isWarmup = ctx.sceneInfo?.scene === "pre_event";
      this.forceModalTestOnly = Boolean(forceTestOnly || isWarmup);
      if (isWarmup) {
        this.activeModalTestMode = true;
        this.activeCountdownMin = 1;
      } else if (this.forceModalTestOnly) {
        const firstUntested = CFG.PARTY_GAMES.find(
          (gm) => window.PartyEngine.getTestHostUsage(ctx.me.id, gm.id, ctx.tables, ctx.me) < 1
        );
        if (firstUntested) this.activeModalGame = firstUntested.id;
        this.activeModalTestMode = true;
        this.activeCountdownMin = 1;
      } else {
        const testUsed = window.PartyEngine.getTestHostUsage(
          ctx.me.id,
          this.activeModalGame,
          ctx.tables,
          ctx.me
        );
        if (testUsed >= 1) this.activeModalTestMode = false;
      }
      modal.classList.remove("hidden");
      this.renderCreateModalInner();
    },

    selectModalGame(gameId) {
      this.activeModalGame = gameId;
      const ctx = window.PartyApp.getContext();
      const isWarmup = ctx.sceneInfo?.scene === "pre_event";
      const testUsed = isWarmup
        ? 0
        : window.PartyEngine.getTestHostUsage(ctx.me.id, gameId, ctx.tables, ctx.me);
      if (this.forceModalTestOnly || isWarmup) {
        this.activeModalTestMode = true;
      } else if (testUsed >= 1) {
        this.activeModalTestMode = false;
      }
      this.renderCreateModalInner();
    },

    closeModal() {
      const noteEl = document.getElementById("custom-table-note");
      if (noteEl) noteEl.value = "";
      const modal = document.getElementById("party-modal");
      if (modal) {
        if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
          try {
            document.activeElement.blur();
          } catch (_) {}
        }
        modal.classList.add("hidden");
      }
      window.PartyApp?.syncKbdOpenState?.();
    },

    renderCreateModalInner() {
      const box = document.getElementById("party-modal-body");
      if (!box) return;
      // 保存列表與彈窗捲軸位置及備註草稿，點選下方遊戲時絕不跳回最上面！
      const prevGameListEl = box.querySelector(".create-game-list");
      const prevListScroll = prevGameListEl ? prevGameListEl.scrollTop : 0;
      const prevBoxScroll = box.scrollTop;
      const prevNoteVal = document.getElementById("custom-table-note")?.value || "";

      const ctx = window.PartyApp.getContext();
      const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      const dayKey = window.PartyApp.getEffectiveDayKey
        ? window.PartyApp.getEffectiveDayKey(ctx)
        : g.activeDayKey || "2026-12-31";
      const isWarmup = ctx.sceneInfo?.scene === "pre_event";

      const selectedMeta =
        CFG.PARTY_GAMES.find((x) => x.id === this.activeModalGame) || CFG.PARTY_GAMES[0];
      const selTestUsed = isWarmup
        ? 0
        : window.PartyEngine.getTestHostUsage(
            ctx.me.id,
            selectedMeta.id,
            ctx.tables,
            ctx.me
          );
      const isTestMode =
        isWarmup || this.forceModalTestOnly || (this.activeModalTestMode && selTestUsed < 1);
      const testQuotaExhausted = !isWarmup && this.forceModalTestOnly && selTestUsed >= 1;

      box.innerHTML = `
        <div class="modal-head">
          <h3>${isWarmup ? "🎮 開啟派對暖身練習局" : this.forceModalTestOnly ? "🧪 開啟新手免費測試局" : "➕ 建立 Party Game 賽桌"}</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div class="sub-label">1. 選擇要玩的遊戲：</div>
        <div class="create-game-list">
          ${CFG.PARTY_GAMES.map((gm) => {
            const u = window.PartyEngine.getDailyGameUsage(
              ctx.me.id,
              gm.id,
              dayKey,
              ctx.tables,
              ctx.cheers
            );
            const tUsed = isWarmup
              ? 0
              : window.PartyEngine.getTestHostUsage(ctx.me.id, gm.id, ctx.tables, ctx.me);
            const isScoring = u.playCount < g.maxScoringPlaysPerGamePerDay;
            return `
              <div class="create-game-item ${this.activeModalGame === gm.id ? "active" : ""}"
                   onclick="PartyGamesUI.selectModalGame('${gm.id}')">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <b>${gm.icon} ${esc(gm.name)}</b>
                  <div style="display:flex;gap:4px;">
                    ${
                      isWarmup
                        ? `<span class="q-tag q-ok">🎮 免費暢玩</span>`
                        : tUsed < 1
                        ? `<span class="q-tag q-ok">🧪 測試 0/1</span>`
                        : this.forceModalTestOnly
                        ? `<span class="q-tag q-muted">✅ 已完成試玩</span>`
                        : ""
                    }
                    ${
                      !this.forceModalTestOnly && !isWarmup
                        ? `<span class="q-tag ${isScoring ? "q-cheer" : "q-muted"}">
                             ${isScoring ? `計分 ${u.playCount}/${g.maxScoringPlaysPerGamePerDay}` : "🤝 陪玩 0分"}
                           </span>`
                        : ""
                    }
                  </div>
                </div>
                <div class="muted-xs" style="margin-top:3px;">${esc(gm.desc)}</div>
              </div>
            `;
          }).join("")}
        </div>

        <div style="margin-top:10px;">
          ${this.renderGameRuleBlock(selectedMeta, false)}
        </div>

        ${
          !isWarmup && !this.forceModalTestOnly && selTestUsed < 1
            ? `<div class="sub-label" style="margin-top:10px;">2. 選擇模式（此款剩 1 次免費測試機會）：</div>
               <div class="grid-2-btns">
                 <button class="btn ${isTestMode ? "btn-primary" : "btn-secondary"} btn-sm"
                   onclick="PartyGamesUI.activeModalTestMode=true;PartyGamesUI.renderCreateModalInner();">
                   🧪 免費測試局 (0分)
                 </button>
                 <button class="btn ${!isTestMode ? "btn-gold" : "btn-secondary"} btn-sm"
                   onclick="PartyGamesUI.activeModalTestMode=false;PartyGamesUI.renderCreateModalInner();">
                   ⚔️ 正式計分桌 (免費參賽)
                 </button>
               </div>`
            : ""
        }

        <div class="sub-label" style="margin-top:12px;">${!isWarmup && !this.forceModalTestOnly && selTestUsed < 1 ? "3." : "2."} 集結倒數時間（1～3 分鐘）：</div>
        <div class="countdown-selector">
          ${[1, 2, 3]
            .map(
              (m) => `<button class="btn ${this.activeCountdownMin === m ? "btn-gold" : "btn-secondary"}"
                onclick="PartyGamesUI.activeCountdownMin=${m};PartyGamesUI.renderCreateModalInner();">
                ⏱️ ${m} 分鐘
              </button>`
            )
            .join("")}
        </div>

        <div style="margin-top:12px;">
          <div class="muted-xs" style="margin-bottom:4px;">💡 選填備註（例：派對賽車彩虹賽道／多人亂鬥）</div>
          <input type="text" id="custom-table-note" class="input-dark" placeholder="輸入賽桌備註（選填）">
        </div>

        ${
          testQuotaExhausted
            ? `<div class="locked-cheer-msg" style="margin-top:12px;text-align:center;">✅ 你已體驗過【${esc(selectedMeta.name)}】的 1 次免費測試局囉！請點上方選擇其他尚未試玩的遊戲。</div>`
            : `<button class="btn ${isTestMode ? "btn-primary" : "btn-gold"}" style="width:100%;margin-top:14px;" onclick="PartyGamesUI.confirmCreateTable()">
                 ${isWarmup ? "🎮 開啟免費暖身局（可揪人或補 AI 陪練）" : isTestMode ? "🧪 開啟免費測試局（可揪人或補 AI 陪練）" : "📢 開桌並推播通知全場！"}
               </button>`
        }
      `;

      // 立即還原捲軸高度與備註草稿！
      const nextGameListEl = box.querySelector(".create-game-list");
      if (nextGameListEl) nextGameListEl.scrollTop = prevListScroll;
      box.scrollTop = prevBoxScroll;
      const nextNoteEl = document.getElementById("custom-table-note");
      if (nextNoteEl && prevNoteVal) nextNoteEl.value = prevNoteVal;
    },

    async confirmCreateTable() {
      return window.PartyDB.withLock("party_seat_cheer_op", async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx, { closeModalOnBlock: true })) return;
        const existingActive = this.getMyActiveTable(ctx.me?.id, ctx.tables);
        if (existingActive) {
          this.closeModal();
          window.PartyApp.toast(
            `⚔️ 你已在【${existingActive.title}】房間內，一次限參加 1 場遊戲喔！`
          );
          this.openRoomWindow(existingActive.id);
          return;
        }
        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        const dayKey = window.PartyApp.getEffectiveDayKey
          ? window.PartyApp.getEffectiveDayKey(ctx)
          : g.activeDayKey || "2026-12-31";
        const isWarmup = ctx.sceneInfo?.scene === "pre_event";
        const gm = CFG.PARTY_GAMES.find((x) => x.id === this.activeModalGame) || CFG.PARTY_GAMES[0];
        const testUsed = isWarmup
          ? 0
          : window.PartyEngine.getTestHostUsage(ctx.me.id, gm.id, ctx.tables, ctx.me);
        const isTestRun = Boolean(
          isWarmup || this.forceModalTestOnly || (this.activeModalTestMode && testUsed < 1)
        );
        if (!isWarmup && this.forceModalTestOnly && testUsed >= 1) {
          window.PartyApp.toast(`【${gm.name}】的 1 次免費測試機會已使用過囉！`);
          return;
        }

        const noteEl = document.getElementById("custom-table-note");
        const note = noteEl ? noteEl.value.trim() : "";
        if (note && window.PartyApp.containsObjectionableText?.(note)) {
          window.PartyApp.toast("🚫 賽桌備註包含不雅或違規字詞，請修改後再開桌！");
          return;
        }
        const usage = window.PartyEngine.getDailyGameUsage(
          ctx.me.id,
          gm.id,
          dayKey,
          ctx.tables,
          ctx.cheers
        );
        const isScoring = isTestRun ? false : usage.playCount < g.maxScoringPlaysPerGamePerDay;
        const entryPts = Number(g.partyEntryPts) || 15;
        const countdownSec = this.activeCountdownMin * 60;
        const opensUntil = new Date(window.PartyDB.serverNowMs + countdownSec * 1000).toISOString();
        const tableId = `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        const baseTitle = note ? `${gm.name}（${note}）` : gm.name;
        const title = isWarmup ? `[暖身] ${baseTitle}` : isTestRun ? `[測試] ${baseTitle}` : baseTitle;
        await window.PartyDB.upsert("tables", [
          {
            id: tableId,
            game_type: gm.id,
            title,
            host_id: ctx.me.id,
            host_name: ctx.me.name,
            day_key: dayKey,
            status: "open",
            is_test_run: isTestRun,
            is_warmup: isWarmup,
            is_happy_hour: !isTestRun && ctx.sceneInfo.scene === "happy_hour",
            entry_pts: isTestRun ? 0 : entryPts,
            cheer_pts: g.partyCheerPts || 10,
            countdown_sec: countdownSec,
            opens_until: opensUntil,
            participants: [
              {
                id: ctx.me.id,
                name: ctx.me.name,
                isScoring,
                team: gm.id === "soul_sync_2v2" ? "team_A" : "",
                teamLabel: gm.id === "soul_sync_2v2" ? "A組" : "",
              },
            ],
            game_state: {},
            confirmed_by: [],
          },
        ]);

        this.closeModal();
        this.activeRoomTableId = tableId;
        this.minimizedRoomIds.delete(tableId);
        window.PartyDB.pushNotifEvent({
          kind: "table_open",
          actorId: ctx.me.id,
          title: `🔥 房主【${ctx.me.name}】開新賽桌囉！`,
          body: `【${ctx.me.name}】正在揪團玩「${title}」，點此進房參賽或應援！`,
          payload: { action: "open_table", tableId },
          dedupBucket: "tables",
          dedupKey: tableId,
        });
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    async nudgeTablePlayers(tableId) {
      return window.PartyDB.withLock(`nudge_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const now = window.PartyDB.serverNowMs;
        let coolLeft = 0;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") return undefined;
          const prevNudge = Number(cur.game_state?.lastNudgeAt) || 0;
          if (now - prevNudge < 18000) {
            coolLeft = Math.ceil((prevNudge + 20000 - now) / 1000);
            return undefined;
          }
          cur.game_state = {
            ...(cur.game_state || {}),
            lastNudgeAt: now,
            lastNudgeBy: ctx.me.name,
            lastNudgeHostId: ctx.me.id,
          };
          return cur;
        });
        if (!tx.committed) {
          if (coolLeft > 0) {
            window.PartyApp.toast(`⏳ 廣播冷卻中，請過 ${coolLeft} 秒再催喔！`);
          }
          return;
        }
        const snap = tx.snapshot;
        if (snap) {
          const gm = CFG.PARTY_GAMES.find((x) => x.id === snap.game_type) || CFG.PARTY_GAMES[0];
          const pList = snap.participants || [];
          const lack =
            snap.game_type === "soul_sync_2v2" && pList.length === 3
              ? 1
              : Math.max(0, (gm.minPlayers || 2) - pList.length);
          window.PartyDB.pushNotifEvent({
            kind: "table_nudge",
            actorId: ctx.me.id,
            excludeIds: pList.map((p) => p.id),
            title: `📢 房主【${ctx.me.name}】在催人開戰啦！`,
            body: `「${snap.title || "派對賽桌"}」${lack > 0 ? `還差 ${lack} 人` : "人數已齊"}，快來進房參賽或應援！`,
            payload: { action: "open_table", tableId },
            dedupBucket: "nudges",
            dedupKey: `${tableId}_${now}`,
          });
        }
        window.PartyFX.playTone("bell");
        window.PartyFX.haptic("medium");
        window.PartyApp.toast(`📢 已以房主【${ctx.me.name}】名義向全場發送催人推播！`);
        await window.PartyApp.refreshAll();
      });
    },

    async startTestWithBots(tableId) {
      return window.PartyDB.withLock(`bots_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx)) return;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || !cur.is_test_run || cur.status !== "open") return undefined;
          const gm = CFG.PARTY_GAMES.find((x) => x.id === cur.game_type) || CFG.PARTY_GAMES[0];
          const parts = [...(cur.participants || [])];
          const needed =
            cur.game_type === "soul_sync_2v2" && parts.length === 3
              ? 4
              : Math.max(gm.minPlayers, parts.length);
          const botNames = ["🤖 AI陪練員A", "🤖 AI陪練員B", "🤖 AI陪練員C"];
          let bIdx = 0;
          while (parts.length < needed && bIdx < botNames.length) {
            const bid = `bot_${bIdx + 1}`;
            if (!parts.some((p) => p.id === bid)) {
              let team = "";
              if (cur.game_type === "soul_sync_2v2") {
                const cntA = parts.filter((p) => p.team === "team_A").length;
                team = cntA < 2 ? "team_A" : "team_B";
              }
              parts.push({
                id: bid,
                name: botNames[bIdx],
                isBot: true,
                isScoring: false,
                team,
                teamLabel: team === "team_A" ? "A組" : team === "team_B" ? "B組" : "",
              });
            }
            bIdx++;
          }
          cur.participants = parts;
          return cur;
        });
        if (!tx.committed) return;
        await window.PartyApp.refreshAll();
        await this.startTable(tableId);
      });
    },

    async joinTable(tableId) {
      return window.PartyDB.withLock("party_seat_cheer_op", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const existingActive = this.getMyActiveTable(ctx.me.id, ctx.tables);
        if (existingActive && existingActive.id !== tableId) {
          window.PartyApp.toast(
            `⚔️ 你已經在【${existingActive.title}】參賽中，一次只能參加一個遊戲喔！`
          );
          return;
        }

        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        let abortReason = "";
        let maxP = 8;

        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") {
            abortReason = "closed";
            return undefined;
          }
          const gameMeta = CFG.PARTY_GAMES.find((x) => x.id === cur.game_type) || CFG.PARTY_GAMES[0];
          maxP = gameMeta.maxPlayers;
          const parts = [...(cur.participants || [])];
          if (parts.some((p) => p.id === ctx.me.id)) {
            abortReason = "already";
            return undefined;
          }
          if (parts.length >= gameMeta.maxPlayers) {
            abortReason = "full";
            return undefined;
          }
          if (cur.is_test_run && !cur.is_warmup) {
            const myTestUsed = window.PartyEngine.getTestHostUsage(
              ctx.me.id,
              cur.game_type,
              ctx.tables,
              ctx.me
            );
            if (myTestUsed >= 1) {
              abortReason = `test_used:${gameMeta.name}`;
              return undefined;
            }
          }
          const usage = window.PartyEngine.getDailyGameUsage(
            ctx.me.id,
            cur.game_type,
            cur.day_key,
            ctx.tables,
            ctx.cheers
          );
          const isScoring = cur.is_test_run
            ? false
            : usage.playCount < g.maxScoringPlaysPerGamePerDay;

          let team = "";
          let teamLabel = "";
          if (cur.game_type === "soul_sync_2v2") {
            const cntA = parts.filter((p) => p.team === "team_A").length;
            team = cntA < 2 ? "team_A" : "team_B";
            teamLabel = team === "team_A" ? "A組" : "B組";
          }
          parts.push({ id: ctx.me.id, name: ctx.me.name, isScoring, team, teamLabel });
          cur.participants = parts;
          return cur;
        });

        if (!tx.committed) {
          if (abortReason === "full") {
            window.PartyApp.toast(`此賽桌已滿員（最多 ${maxP} 人）囉！`);
          } else if (abortReason === "closed") {
            window.PartyApp.toast("此賽桌已經開戰或關閉囉！");
          } else if (abortReason.startsWith("test_used:")) {
            const gmName = abortReason.split(":")[1] || "本遊戲";
            window.PartyApp.toast(`🧪 你已使用過【${gmName}】的 1 次免費測試機會，請參加正式賽桌！`);
          } else if (abortReason.startsWith("low_pt:")) {
            window.PartyApp.toast("⚠️ 無法加入此賽桌，請重新整理後再試！");
          } else if (abortReason === "already") {
            this.activeRoomTableId = tableId;
            this.minimizedRoomIds.delete(tableId);
          }
          await window.PartyApp.refreshAll();
          return;
        }

        // 若進桌前曾押過本桌場邊應援，加入參賽瞬間自動刪除自己的應援（封死同桌邊參賽邊應援套利！）
        const myCheerIds = new Set([`chr_${tableId}_${ctx.me.id}`]);
        (ctx.cheers || [])
          .filter((c) => c.table_id === tableId && c.supporter_id === ctx.me.id)
          .forEach((c) => myCheerIds.add(c.id));
        for (const cid of myCheerIds) {
          await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(cid)}`).catch(() => {});
        }

        this.activeRoomTableId = tableId;
        this.minimizedRoomIds.delete(tableId);
        this.syncSpectatorPresence(tableId, false);
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    async swapMyTeam(tableId) {
      return window.PartyDB.withLock(`swap_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me) return;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") return undefined;
          cur.participants = (cur.participants || []).map((p) => {
            if (p.id !== ctx.me.id) return p;
            if (cur.game_type === "soul_sync_2v2") {
              const next = p.team === "team_A" ? "team_B" : "team_A";
              return { ...p, team: next, teamLabel: next === "team_A" ? "A組" : "B組" };
            }
            return p;
          });
          return cur;
        });
        if (tx.committed) {
          window.PartyFX.haptic("medium");
          await window.PartyApp.refreshAll();
        }
      });
    },

    async leaveTable(tableId) {
      return window.PartyDB.withLock("party_seat_cheer_op", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me) return;
        if (this.activeRoomTableId === tableId) this.activeRoomTableId = null;
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") return undefined;
          cur.participants = (cur.participants || []).filter((p) => p.id !== ctx.me.id);
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    confirmCancelTable(tableId) {
      const ctx = window.PartyApp.getContext();
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "open") return;
      const cnt = (table.participants || []).length;
      window.PartyApp.confirmModal(
        "🚫 取消這張賽桌？",
        `確定要取消【${table.title}】嗎？\n目前已有 ${cnt} 位玩家在房內，取消後所有人會回到大廳。`,
        "🚫 確定取消賽桌",
        () => this.cancelTable(tableId),
        true
      );
    },

    async cancelTable(tableId) {
      return window.PartyDB.withLock(`cancel_${tableId}`, async () => {
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") return undefined;
          cur.status = "cancelled";
          return cur;
        });
        if (!tx.committed) {
          window.PartyApp.toast("⚠️ 此賽桌已開戰或已取消！");
          await window.PartyApp.refreshAll();
          return;
        }
        const netCheers = await window.PartyDB.select(
          "cheers",
          `table_id=eq.${encodeURIComponent(tableId)}`,
          { forceNetwork: true }
        ).catch(() => []);
        for (const c of netCheers || []) {
          await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(c.id)}`);
        }
        window.PartyDB.remove("theme_responses", `session_id=eq.${encodeURIComponent(tableId)}`).catch(() => {});
        await window.PartyApp.refreshAll();
      });
    },

    async cancelMyCheer(tableId) {
      return window.PartyDB.withLock("party_seat_cheer_op", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const freshRows = await window.PartyDB.select(
          "tables",
          `id=eq.${encodeURIComponent(tableId)}`,
          { forceNetwork: true }
        );
        const liveTable = (freshRows && freshRows[0]) || (ctx.tables || []).find((t) => t.id === tableId);
        if (!liveTable || liveTable.status !== "open") {
          window.PartyApp.toast("⚠️ 賽局已經開戰，無法取消應援預測囉！");
          await window.PartyApp.refreshAll();
          return;
        }
        const cheerId = `chr_${tableId}_${ctx.me.id}`;
        await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(cheerId)}`);
        window.PartyFX.haptic("medium");
        window.PartyApp.toast("↩️ 已取消本次應援預測（不佔今日應援額度）！");
        await window.PartyApp.refreshAll();
      });
    },

    async placeCheer(tableId, pickKey, pickLabel) {
      return window.PartyDB.withLock("party_seat_cheer_op", async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const freshRows = await window.PartyDB.select(
          "tables",
          `id=eq.${encodeURIComponent(tableId)}`,
          { forceNetwork: true }
        ).catch(() => null);
        const table = (freshRows && freshRows[0]) || (ctx.tables || []).find((t) => t.id === tableId);
        if (!table || table.status !== "open" || table.is_test_run) {
          window.PartyApp.toast("⚠️ 賽局已經開戰或結束，無法再送出應援預測囉！");
          await window.PartyApp.refreshAll();
          return;
        }
        if ((table.participants || []).some((p) => p.id === ctx.me.id)) {
          window.PartyApp.toast("⚔️ 你是本桌參賽選手，不能幫自己這桌應援預測喔！");
          return;
        }
        if (
          window.PartyEngine.isValidCheerPickForTable &&
          !window.PartyEngine.isValidCheerPickForTable(pickKey, table)
        ) {
          window.PartyApp.toast("⚠️ 場上陣容或模式剛變動，請重新選擇有效的應援對象！");
          await window.PartyApp.refreshAll();
          return;
        }
        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        const cheerId = `chr_${tableId}_${ctx.me.id}`;
        const existingCheer = (ctx.cheers || []).find((c) => c.id === cheerId);
        const usage = window.PartyEngine.getDailyGameUsage(
          ctx.me.id,
          table.game_type,
          table.day_key,
          ctx.tables,
          ctx.cheers
        );
        if (!existingCheer && usage.cheerCount >= g.maxCheersPerGamePerDay) {
          window.PartyApp.toast(`此遊戲今日免費應援預測已達上限 ${g.maxCheersPerGamePerDay} 次！`);
          return;
        }

        await window.PartyDB.upsert("cheers", [
          {
            id: cheerId,
            table_id: tableId,
            game_type: table.game_type,
            day_key: table.day_key,
            supporter_id: ctx.me.id,
            pick_key: pickKey,
            pick_label: pickLabel,
            points: 0,
            status: "locked",
            reward_pts: 0,
          },
        ]);
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    async startTable(tableId) {
      return window.PartyDB.withLock(`start_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const banks = ctx.questionBanks || window.DEFAULT_QUESTION_BANKS;
        let errMsg = "";

        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "open") return undefined;
          const parts = [...(cur.participants || [])];
          const isHostOrGm = cur.host_id === ctx.me.id || window.PartyApp.isGmUnlocked;
          const isParticipant = parts.some((p) => p.id === ctx.me.id);
          const countdownDone = Date.parse(cur.opens_until) <= window.PartyDB.serverNowMs;
          if (!isHostOrGm && !(isParticipant && countdownDone)) {
            errMsg = "僅限桌長（或集結倒數歸零後的本桌選手）才能開賽喔！";
            return undefined;
          }
          const gameMeta = CFG.PARTY_GAMES.find((x) => x.id === cur.game_type) || CFG.PARTY_GAMES[0];
          if (parts.length < gameMeta.minPlayers) {
            errMsg = `至少需要 ${gameMeta.minPlayers} 位選手才能開賽喔！`;
            return undefined;
          }
          if (cur.game_type === "soul_sync_2v2" && parts.length !== 2 && parts.length !== 4) {
            errMsg = "🤝 靈魂默契需為「2 人合作」或「4 人雙組 2v2 對抗」才能開賽喔！";
            return undefined;
          }
          if (cur.game_type === "soul_sync_2v2" && parts.length === 2) {
            parts.forEach((p) => {
              p.team = "team_A";
              p.teamLabel = "合作組";
            });
          }
          if (cur.game_type === "soul_sync_2v2" && parts.length === 4) {
            const cntA = parts.filter((p) => p.team === "team_A").length;
            const cntB = parts.filter((p) => p.team === "team_B").length;
            if (cntA !== 2 || cntB !== 2) {
              errMsg = "🤝 4人對抗需 A組 與 B組 各 2 人喔！（點擊自己名字旁的組別即可切換）";
              return undefined;
            }
          }

          const initGs = {};
          if (cur.game_type === "quick_draw") {
            initGs.mode = "draw";
            initGs.roundSeq = 1;
            initGs.wins = {};
            initGs.roundLogs = [];
            initGs.ready = {};
            parts.forEach((p) => {
              if (String(p.id).startsWith("bot_")) initGs.ready[p.id] = true;
            });
            initGs.times = {};
          } else if (cur.game_type === "number_bomb") {
            initGs.low = 0;
            initGs.high = 100;
            const salt = window.PartyEngine.cryptoRandomInt(10000, 99999);
            const secret = window.PartyEngine.cryptoRandomInt(1, 99);
            initGs.salt = salt;
            initGs.secretMask = secret ^ salt;
            const humans = window.PartyEngine.shuffle(
              parts.filter((p) => !String(p.id).startsWith("bot_")).map((p) => p.id)
            );
            const bots = parts.filter((p) => String(p.id).startsWith("bot_")).map((p) => p.id);
            initGs.aliveIds = [...humans, ...bots];
            initGs.turnIdx = 0;
            initGs.guessLogs = [];
          } else if (cur.game_type === "rps_king") {
            initGs.wins = {};
            initGs.moves = {};
            initGs.roundSeq = 1;
            initGs.roundLogs = [];
          } else if (cur.game_type === "soul_sync_2v2") {
            initGs.questions = window.PartyEngine.shuffle(banks.soulSync2v2).slice(0, 8);
            initGs.qIdx = 0;
            initGs.answers = {};
            initGs.scores = { team_A: 0, team_B: 0 };
          } else if (cur.game_type === "ito_numbers") {
            const pool = Array.from({ length: 100 }, (_, i) => i + 1);
            const picked = window.PartyEngine.shuffle(pool).slice(0, parts.length);
            initGs.secretNumbers = {};
            initGs.clues = {};
            parts.forEach((p, idx) => {
              initGs.secretNumbers[p.id] = picked[idx];
              if (String(p.id).startsWith("bot_")) {
                const approx = Math.max(2, Math.min(99, picked[idx] + (idx % 2 === 0 ? 3 : -3)));
                initGs.clues[p.id] = `🤖 體感大約 ${approx} 左右`;
              }
            });
            initGs.theme = window.PartyEngine.shuffle(banks.itoThemes)[0];
            initGs.proposedOrder = parts.map((p) => p.id);
            initGs.revealed = false;
          } else if (cur.game_type === "five_seconds") {
            initGs.turn = 0;
            initGs.scores = {};
            initGs.turnLogs = [];
            initGs.prompts = window.PartyEngine
              .shuffle(banks.fiveSeconds)
              .slice(0, parts.length * 3 + 4)
              .map((x) => String(x.prompt || "").replace(/5\s*秒內/g, "8 秒內"));
          }

          cur.status = "playing";
          cur.participants = parts;
          cur.game_state = initGs;
          return cur;
        });

        if (!tx.committed) {
          if (errMsg) window.PartyApp.toast(errMsg);
          return;
        }

        const startedTbl = tx.snapshot;
        // 📣 開賽瞬間清理已失效或參賽者自己押的場邊預測（對象退桌、2人↔4人變動、本人已加入參賽），直接移除不扣今日應援額度！
        if (!startedTbl.is_test_run && window.PartyEngine.isValidCheerPickForTable) {
          try {
            const partIdSet = new Set((startedTbl.participants || []).map((p) => p.id));
            const liveCheers = await window.PartyDB.select(
              "cheers",
              `table_id=eq.${encodeURIComponent(tableId)}`,
              { forceNetwork: true }
            );
            for (const c of liveCheers || []) {
              if (
                c.status === "locked" &&
                (partIdSet.has(c.supporter_id) ||
                  !window.PartyEngine.isValidCheerPickForTable(c.pick_key, startedTbl))
              ) {
                await window.PartyDB.remove("cheers", `id=eq.${encodeURIComponent(c.id)}`);
              }
            }
          } catch (_) {}
        }
        // 🧪 測試局：開戰即永久扣除所有真人參與者（房主＋加入者）本款遊戲的 1 次免費試玩機會（暖身局不扣，跨日不重置）
        if (startedTbl.is_test_run && !startedTbl.is_warmup) {
          const humanIds = (startedTbl.participants || [])
            .filter((p) => !String(p.id).startsWith("bot_"))
            .map((p) => p.id);
          await Promise.all(
            humanIds.map((pid) =>
              window.PartyDB.transactRow("players", pid, (cur) => {
                if (!cur) return undefined;
                const list = Array.isArray(cur.tested_games) ? [...cur.tested_games] : [];
                if (list.includes(startedTbl.game_type)) return undefined;
                list.push(startedTbl.game_type);
                cur.tested_games = list;
                return cur;
              }).catch(() => null)
            )
          );
        }
        window.PartyFX.playTone("bell");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 2～16 人 手機毫秒決鬥 (搶 2 勝制！西部拔槍 & 盲按 10.000s，獨立資料列防併發覆蓋！) ---
    async switchQdMode(tableId, mode) {
      return window.PartyDB.withLock(`qd_res_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me || !this.ensurePartySceneAllowed(ctx)) return;
        const table = (ctx.tables || []).find((t) => t.id === tableId);
        if (!table || table.status !== "playing" || table.host_id !== ctx.me.id) return;
        const curMode = table.game_state?.mode || "draw";
        if (curMode === mode) return;
        // 聯網核對目前模式第 1 輪是否已有選手搶拍完畢，並清理目標模式可能殘留的舊第 1 輪紀錄，徹底杜絕來回切換復活幽靈紀錄！
        const curKey = `qd_time_${curMode}_1`;
        const targetKey = `qd_time_${mode}_1`;
        const freshResps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(tableId)}`,
          { forceNetwork: true }
        ).catch(() => null);
        const activeIds = new Set((table.participants || []).filter((p) => !p.forfeited).map((p) => p.id));
        const hasR1Score = (freshResps || []).some(
          (r) =>
            r.step_key === curKey &&
            activeIds.has(r.player_id) &&
            r.payload &&
            r.payload.ms !== undefined
        );
        if (hasR1Score) {
          window.PartyApp.toast("已有選手完成本輪搶拍，無法再切換模式喔！");
          await window.PartyApp.refreshAll();
          return;
        }
        const staleTargetRows = (freshResps || []).filter((r) => r.step_key === targetKey);
        for (const sr of staleTargetRows) {
          await window.PartyDB.remove("theme_responses", `id=eq.${encodeURIComponent(sr.id)}`).catch(() => {});
        }
        delete this.blindStopwatchStart[tableId];
        this.clearLocalDraw(tableId);
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "playing" || cur.host_id !== ctx.me.id) return undefined;
          const gs = { ...(cur.game_state || {}) };
          if ((gs.roundSeq || 1) > 1) return undefined;
          cur.game_state = {
            ...gs,
            mode,
            roundSeq: 1,
            wins: gs.wins || {},
            roundLogs: gs.roundLogs || [],
            ready: {},
            times: {},
            fireAt: 0,
          };
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    clearLocalDraw(tableId) {
      const st = this.localDrawState[tableId];
      if (st && st.timer) clearTimeout(st.timer);
      delete this.localDrawState[tableId];
    },

    // 🔫 公平版西部拔槍：每支手機「本地獨立」隨機倒數，於本機螢幕真正變紅那一幀開始計時，只上傳純反應毫秒數！
    qdStartLocalDraw(tableId) {
      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "playing") return;
      const roundSeq = (table.game_state && table.game_state.roundSeq) || 1;
      const expectedMode = (table.game_state && table.game_state.mode) || "draw";
      if (expectedMode !== "draw") return;
      this.clearLocalDraw(tableId);
      window.PartyFX.unlockAudio();
      const delay = 2400 + Math.floor(Math.random() * 2600);
      const st = {
        mode: "draw",
        roundSeq,
        phase: "armed",
        armedAt: performance.now(),
        firedAt: 0,
        timer: null,
      };
      st.timer = setTimeout(() => {
        const cur = this.localDrawState[tableId];
        if (!cur || cur !== st || cur.phase !== "armed") return;
        const liveCtx = window.PartyApp.getContext();
        const liveTbl = (liveCtx.tables || []).find((t) => t.id === tableId);
        const overlay = document.getElementById("game-room-overlay");
        if (
          !liveTbl ||
          liveTbl.status !== "playing" ||
          ((liveTbl.game_state && liveTbl.game_state.mode) || "draw") !== "draw" ||
          ((liveTbl.game_state && liveTbl.game_state.roundSeq) || 1) !== st.roundSeq ||
          !this.isPartySceneOpen(liveCtx) ||
          !overlay ||
          overlay.classList.contains("hidden")
        ) {
          this.clearLocalDraw(tableId);
          return;
        }
        cur.phase = "fired";
        cur.firedAt = performance.now();
        window.PartyApp.render();
        window.PartyFX.playTone("fire");
        window.PartyFX.haptic("heavy");
      }, delay);
      this.localDrawState[tableId] = st;
      window.PartyApp.render();
    },

    async qdTap(tableId) {
      const st = this.localDrawState[tableId];
      if (!st) return;
      const tapNow = performance.now();
      let myMs;
      if (st.phase === "armed") {
        // 350ms 防連點保護：避免玩家狂按兩下「進入待命」按鈕直接誤觸原地出現的搶拍墊判成偷跑出局
        if (tapNow - (st.armedAt || 0) < 350) return;
        myMs = -1;
      } else if (st.phase === "fired") {
        myMs = Math.max(1, Math.round(tapNow - (st.firedAt || tapNow)));
      } else {
        return;
      }
      const tappedSeq = st.roundSeq;
      const tappedMode = st.mode || "draw";
      this.clearLocalDraw(tableId);
      window.PartyFX.haptic("heavy");

      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "playing") return;
      const gs = { ...(table.game_state || {}) };
      const { mode, roundSeq, times: curTimes } = this.getMergedQdState(
        table,
        gs,
        ctx.themeResponses
      );
      // 防第 1 把被截止或切換模式後誤將舊點擊送進新把／新模式！
      if (roundSeq !== tappedSeq || mode !== tappedMode) {
        await window.PartyApp.refreshAll();
        return;
      }
      if (curTimes[ctx.me.id] !== undefined) return;
      const tKey = `qd_time_${mode}_${roundSeq}`;

      const rowsToUpsert = [
        {
          id: `${tableId}_${tKey}_${ctx.me.id}`,
          session_id: tableId,
          step_key: tKey,
          player_id: ctx.me.id,
          payload: { ms: myMs },
        },
      ];
      (table.participants || []).forEach((p) => {
        if (String(p.id).startsWith("bot_") && curTimes[p.id] === undefined) {
          rowsToUpsert.push({
            id: `${tableId}_${tKey}_${p.id}`,
            session_id: tableId,
            step_key: tKey,
            player_id: p.id,
            payload: { ms: 280 + Math.floor(Math.random() * 260) },
          });
        }
      });
      try {
        await window.PartyDB.upsert("theme_responses", rowsToUpsert, { ignoreDuplicates: true });

        const [freshResps, freshTblRows] = await Promise.all([
          window.PartyDB.select(
            "theme_responses",
            `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(tKey)}`,
            { forceNetwork: true }
          ),
          window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
            forceNetwork: true,
          }).catch(() => null),
        ]);
        const latestTable = (freshTblRows && freshTblRows[0]) || table;
        if (
          !latestTable ||
          latestTable.status !== "playing" ||
          (latestTable.game_state?.roundSeq || 1) !== roundSeq ||
          (latestTable.game_state?.mode || "draw") !== "draw"
        ) {
          await window.PartyApp.refreshAll();
          return;
        }
        const mergedTimes = { ...((latestTable.game_state && latestTable.game_state.times) || {}) };
        (freshResps || []).forEach((r) => {
          if (r.payload && r.payload.ms !== undefined) mergedTimes[r.player_id] = Number(r.payload.ms);
        });

        const activeParts = (latestTable.participants || []).filter((p) => !p.forfeited);
        const allTapped = activeParts.length > 0 && activeParts.every((p) => mergedTimes[p.id] !== undefined);
        if (allTapped) {
          await this.resolveAndFinishQd(latestTable, "draw", mergedTimes, ctx, roundSeq);
        } else {
          await window.PartyApp.refreshAll();
        }
      } catch (_) {
        window.PartyApp.toast("⚠️ 網路不穩，成績上傳失敗，請重新嘗試！");
        window.PartyApp.render();
      }
    },

    async resolveAndFinishQd(table, mode, mergedTimes, ctx, expectedSeq = null) {
      return window.PartyDB.withLock(`qd_res_${table.id}`, async () => {
        let matchWinnerIds = null;
        const tx = await window.PartyDB.transactRow("tables", table.id, (cur) => {
          matchWinnerIds = null;
          if (!cur || cur.status !== "playing") return undefined;
          const gs = { ...(cur.game_state || {}) };
          const curSeq = gs.roundSeq || 1;
          const expectSeq = expectedSeq ?? ((table.game_state && table.game_state.roundSeq) || 1);
          if (curSeq !== expectSeq || (gs.mode || "draw") !== mode) return undefined;
          if (Object.values(gs.wins || {}).some((w) => Number(w) >= 2)) return undefined;

          const parts = (cur.participants || []).filter((p) => !p.forfeited);
          const pName = (pid) => parts.find((p) => p.id === pid)?.name || pid;
          const wins = { ...(gs.wins || {}) };
          const roundLogs = [...(gs.roundLogs || [])];
          let roundWinnerId = "";
          let msg = "";

          if (mode === "draw") {
            if (!parts.some((p) => mergedTimes[p.id] !== undefined)) return undefined;
            const valid = parts.filter(
              (p) => mergedTimes[p.id] !== undefined && mergedTimes[p.id] >= 0
            );
            if (valid.length === 0) {
              const hasUnresponded = parts.some((p) => mergedTimes[p.id] === undefined);
              msg = hasUnresponded
                ? `第 ${curSeq} 把已鎖定者皆偷跑犯規！無人拿分，重開下一把！`
                : `第 ${curSeq} 把全員偷跑犯規！無人拿分，重開下一把！`;
            } else {
              valid.sort((a, b) => mergedTimes[a.id] - mergedTimes[b.id]);
              if (valid.length >= 2 && mergedTimes[valid[0].id] === mergedTimes[valid[1].id]) {
                msg = `⚡ 第 ${curSeq} 把同為 ${mergedTimes[valid[0].id]}ms 完全平手！加賽下一把！`;
              } else {
                roundWinnerId = valid[0].id;
                wins[roundWinnerId] = (wins[roundWinnerId] || 0) + 1;
                msg = `⚡ ${pName(roundWinnerId)} 以 ${mergedTimes[roundWinnerId]}ms 最快拿下第 ${curSeq} 把（目前 ${wins[roundWinnerId]}/2勝）！`;
              }
            }
          } else {
            const valid = parts.filter(
              (p) => mergedTimes[p.id] !== undefined && mergedTimes[p.id] >= 0
            );
            if (valid.length === 0) return undefined;
            valid.sort(
              (a, b) =>
                Math.abs(mergedTimes[a.id] - 10000) - Math.abs(mergedTimes[b.id] - 10000)
            );
            const d0 = Math.abs(mergedTimes[valid[0].id] - 10000);
            const d1 = valid.length >= 2 ? Math.abs(mergedTimes[valid[1].id] - 10000) : -1;
            if (valid.length >= 2 && d0 === d1) {
              msg = `⏱️ 第 ${curSeq} 把誤差完全相同平手！加賽下一把！`;
            } else {
              roundWinnerId = valid[0].id;
              wins[roundWinnerId] = (wins[roundWinnerId] || 0) + 1;
              msg = `⏱️ ${pName(roundWinnerId)} 拍出 ${(mergedTimes[roundWinnerId] / 1000).toFixed(3)}s 最準拿下第 ${curSeq} 把（目前 ${wins[roundWinnerId]}/2勝）！`;
            }
          }

          const roundEntry = {
            seq: curSeq,
            mode,
            winnerId: roundWinnerId,
            msg,
            times: mergedTimes,
          };
          roundLogs.push(roundEntry);
          gs.wins = wins;
          gs.roundLogs = roundLogs;
          gs.lastRound = roundEntry;

          if (roundWinnerId && (wins[roundWinnerId] || 0) >= 2) {
            gs.times = mergedTimes;
            matchWinnerIds = [roundWinnerId];
            cur.status = "settling";
            cur.winner_ids = matchWinnerIds;
            cur.proposed_winners = null;
            cur.confirmed_by = [];
          } else {
            gs.roundSeq = curSeq + 1;
            gs.times = {};
          }
          cur.game_state = gs;
          return cur;
        });

        if (!tx.committed || !tx.snapshot) {
          await window.PartyApp.refreshAll();
          return;
        }
        this.clearLocalDraw(table.id);
        delete this.blindStopwatchStart[table.id];
        if (matchWinnerIds) {
          await this.autoFinishTable(tx.snapshot, matchWinnerIds, ctx);
        } else {
          window.PartyFX.playTone("bell");
          await window.PartyApp.refreshAll();
        }
      });
    },

    startBlind10(tableId) {
      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "playing") return;
      if (((table.game_state && table.game_state.mode) || "draw") !== "blind10") return;
      const roundSeq = (table.game_state && table.game_state.roundSeq) || 1;
      const entry = { mode: "blind10", roundSeq, startedAt: performance.now() };
      this.blindStopwatchStart[tableId] = entry;
      window.PartyApp.render();
      const tick = () => {
        const curEntry = this.blindStopwatchStart[tableId];
        if (!curEntry || curEntry !== entry) return;
        const overlay = document.getElementById("game-room-overlay");
        const liveCtx = window.PartyApp.getContext();
        const liveTbl = (liveCtx.tables || []).find((t) => t.id === tableId);
        if (
          !overlay ||
          overlay.classList.contains("hidden") ||
          !liveTbl ||
          liveTbl.status !== "playing" ||
          ((liveTbl.game_state && liveTbl.game_state.mode) || "draw") !== "blind10" ||
          ((liveTbl.game_state && liveTbl.game_state.roundSeq) || 1) !== entry.roundSeq ||
          !this.isPartySceneOpen(liveCtx)
        ) {
          delete this.blindStopwatchStart[tableId];
          return;
        }
        const elapsed = performance.now() - entry.startedAt;
        const el = document.getElementById(`blind10-display-${tableId}`);
        if (el) {
          el.textContent =
            elapsed < 3000 ? `${(elapsed / 1000).toFixed(2)} s` : "🙈 ??.?? s（憑感覺拍停！）";
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },

    async stopBlind10(tableId) {
      const entry = this.blindStopwatchStart[tableId];
      if (!entry || !entry.startedAt) return;
      const rawElapsed = performance.now() - entry.startedAt;
      // 400ms 防連點保護：避免狂按兩下「啟動 10.000s 計時」直接原地誤觸鎖定在 0.08s
      if (rawElapsed < 400) return;
      const elapsedMs = Math.round(rawElapsed);
      const startedSeq = entry.roundSeq;
      const startedMode = entry.mode || "blind10";
      delete this.blindStopwatchStart[tableId];
      window.PartyFX.haptic("heavy");

      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "playing") return;
      const gs = { ...(table.game_state || {}) };
      const { mode, roundSeq, times: curTimes } = this.getMergedQdState(
        table,
        gs,
        ctx.themeResponses
      );
      if (roundSeq !== startedSeq || mode !== startedMode) {
        await window.PartyApp.refreshAll();
        return;
      }
      const tKey = `qd_time_${mode}_${roundSeq}`;

      const rowsToUpsert = [
        {
          id: `${tableId}_${tKey}_${ctx.me.id}`,
          session_id: tableId,
          step_key: tKey,
          player_id: ctx.me.id,
          payload: { ms: elapsedMs },
        },
      ];
      (table.participants || []).forEach((p) => {
        if (String(p.id).startsWith("bot_") && curTimes[p.id] === undefined) {
          rowsToUpsert.push({
            id: `${tableId}_${tKey}_${p.id}`,
            session_id: tableId,
            step_key: tKey,
            player_id: p.id,
            payload: { ms: 9450 + Math.floor(Math.random() * 1100) },
          });
        }
      });
      try {
        await window.PartyDB.upsert("theme_responses", rowsToUpsert, { ignoreDuplicates: true });

        const [freshResps, freshTblRows] = await Promise.all([
          window.PartyDB.select(
            "theme_responses",
            `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(tKey)}`,
            { forceNetwork: true }
          ),
          window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
            forceNetwork: true,
          }).catch(() => null),
        ]);
        const latestTable = (freshTblRows && freshTblRows[0]) || table;
        if (
          !latestTable ||
          latestTable.status !== "playing" ||
          (latestTable.game_state?.roundSeq || 1) !== roundSeq ||
          (latestTable.game_state?.mode || "draw") !== "blind10"
        ) {
          await window.PartyApp.refreshAll();
          return;
        }
        const mergedTimes = { ...((latestTable.game_state && latestTable.game_state.times) || {}) };
        (freshResps || []).forEach((r) => {
          if (r.payload && r.payload.ms !== undefined) mergedTimes[r.player_id] = Number(r.payload.ms);
        });

        const activeParts = (latestTable.participants || []).filter((p) => !p.forfeited);
        const allDone = activeParts.length > 0 && activeParts.every((p) => mergedTimes[p.id] !== undefined);
        if (allDone) {
          await this.resolveAndFinishQd(latestTable, "blind10", mergedTimes, ctx, roundSeq);
        } else {
          await window.PartyApp.refreshAll();
        }
      } catch (_) {
        window.PartyApp.toast("⚠️ 網路不穩，成績上傳失敗，請重新嘗試！");
        window.PartyApp.render();
      }
    },

    confirmQdForceSettle(tableId) {
      const ctx = window.PartyApp.getContext();
      const tbl = (ctx.tables || []).find((t) => t.id === tableId);
      const expectedSeq = tbl?.game_state?.roundSeq || 1;
      window.PartyApp.confirmModal(
        "🏁 提前截止本把計分？",
        `確定有選手離席、要直接以目前已鎖定成績結算第 ${expectedSeq} 把嗎？`,
        "🏁 確定提前結算",
        () => this.qdForceSettle(tableId, expectedSeq),
        false
      );
    },

    async qdForceSettle(tableId, expectedSeq = null) {
      const ctx = window.PartyApp.getContext();
      if (!this.ensurePartySceneAllowed(ctx)) return;
      const freshTblRows = await window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
        forceNetwork: true,
      }).catch(() => null);
      const table = (freshTblRows && freshTblRows[0]) || (ctx.tables || []).find((t) => t.id === tableId);
      if (!table || table.status !== "playing") return;
      const gs = table.game_state || {};
      const mode = gs.mode || "draw";
      const roundSeq = gs.roundSeq || 1;
      if (expectedSeq != null && roundSeq !== expectedSeq) {
        await window.PartyApp.refreshAll();
        return;
      }
      const tKey = `qd_time_${mode}_${roundSeq}`;
      const freshResps = await window.PartyDB.select(
        "theme_responses",
        `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(tKey)}`,
        { forceNetwork: true }
      ).catch(() =>
        (ctx.themeResponses || []).filter((r) => r.session_id === tableId && r.step_key === tKey)
      );
      const times = { ...(gs.times || {}) };
      (freshResps || []).forEach((r) => {
        if (r.session_id === tableId && r.step_key === tKey && r.payload && r.payload.ms !== undefined) {
          times[r.player_id] = Number(r.payload.ms);
        }
      });
      await this.resolveAndFinishQd(table, mode, times, ctx, roundSeq);
    },

    // --- 終極密碼（一爆即結束 + CAS 交易鎖 + 防焦點鎖畫面！） ---
    async submitBombGuess(tableId) {
      return window.PartyDB.withLock(`bomb_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me || !this.ensurePartySceneAllowed(ctx)) return;
        const inp = document.getElementById(`bomb-val-${tableId}`);
        const rawVal = inp ? inp.value : "";
        if (inp) {
          inp.blur();
          delete inp.dataset.dirty;
        }
        const val = Number(String(rawVal).trim());
        if (!Number.isInteger(val)) {
          window.PartyApp.toast("請輸入有效的整數數字！");
          return;
        }

        let errMsg = "";
        let boomWinners = null;
        let exploded = false;

        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          errMsg = "";
          boomWinners = null;
          exploded = false;
          if (!cur || cur.status !== "playing" || cur.game_state?.loserId) return undefined;
          const gs = { ...(cur.game_state || {}) };
          const alive = (
            gs.aliveIds ||
            (cur.participants || []).filter((p) => !p.forfeited).map((p) => p.id)
          ).filter(Boolean);
          if (!alive.length) return undefined;
          const turnIdx = (gs.turnIdx || 0) % alive.length;
          if (alive[turnIdx] !== ctx.me.id) {
            errMsg = "目前還沒輪到你出數字喔！";
            return undefined;
          }
          const low = gs.low ?? 0;
          const high = gs.high ?? 100;
          if (val <= low || val >= high) {
            errMsg = `請輸入 ${low + 1} ～ ${high - 1} 之間的整數！`;
            return undefined;
          }

          const secret =
            gs.secretMask !== undefined && gs.salt !== undefined
              ? gs.secretMask ^ gs.salt
              : gs.secret;
          const guessLogs = [...(gs.guessLogs || [])];
          guessLogs.push({ id: ctx.me.id, name: ctx.me.name, val, boom: val === secret });
          gs.guessLogs = guessLogs;

          // d (A1): 一爆即結束！只要有 1 人踩中炸彈立刻完賽結算，未踩爆的存活者平分榮譽池！
          if (val === secret) {
            exploded = true;
            const survivors = alive.filter((id) => id !== ctx.me.id);
            gs.aliveIds = survivors;
            gs.loserId = ctx.me.id;
            gs.secretRevealed = secret;
            gs.lastBoom = { id: ctx.me.id, seq: Date.now(), val };
            gs.lastLog = `💥 ${ctx.me.name} 踩中炸彈 ${val} 引爆！存活贏家：${survivors
              .map((id) => (cur.participants || []).find((p) => p.id === id)?.name || id)
              .join("、")}`;
            boomWinners = survivors.length ? survivors : ["__pvp_tie__"];
            cur.status = "settling";
            cur.winner_ids = boomWinners;
            cur.proposed_winners = null;
            cur.confirmed_by = [];
            cur.game_state = gs;
            return cur;
          }

          if (val < secret) gs.low = val;
          else gs.high = val;
          gs.lastLog = `${ctx.me.name} 喊了 ${val}，安全範圍縮小為 ${gs.low} ～ ${gs.high}`;
          gs.turnIdx = (turnIdx + 1) % alive.length;

          // 測試局 AI 陪練員自動跟著喊數
          while (alive.length > 1 && String(alive[gs.turnIdx]).startsWith("bot_")) {
            const botId = alive[gs.turnIdx];
            const botName =
              (cur.participants || []).find((p) => p.id === botId)?.name || "🤖 AI陪練員";
            const botVal = window.PartyEngine.cryptoRandomInt(gs.low + 1, gs.high - 1);
            gs.guessLogs.push({ id: botId, name: botName, val: botVal, boom: botVal === secret });
            if (botVal === secret) {
              exploded = true;
              const survivors = alive.filter((id) => id !== botId);
              gs.aliveIds = survivors;
              gs.loserId = botId;
              gs.secretRevealed = secret;
              gs.lastBoom = { id: botId, seq: Date.now(), val: botVal };
              gs.lastLog = `💥 ${botName} 踩中炸彈 ${botVal} 引爆！`;
              boomWinners = survivors.length ? survivors : ["__pvp_tie__"];
              cur.status = "settling";
              cur.winner_ids = boomWinners;
              cur.proposed_winners = null;
              cur.confirmed_by = [];
              cur.game_state = gs;
              return cur;
            }
            if (botVal < secret) gs.low = botVal;
            else gs.high = botVal;
            gs.lastLog = `${botName} 喊了 ${botVal}，安全範圍縮小為 ${gs.low} ～ ${gs.high}`;
            gs.turnIdx = (gs.turnIdx + 1) % alive.length;
          }

          cur.game_state = gs;
          return cur;
        });

        if (!tx.committed || !tx.snapshot) {
          if (errMsg) window.PartyApp.toast(errMsg);
          await window.PartyApp.refreshAll();
          return;
        }
        if (inp) inp.value = "";
        if (exploded && boomWinners) {
          window.PartyFX.playTone("thunder");
          window.PartyFX.haptic("heavy");
          await this.autoFinishTable(tx.snapshot, boomWinners, ctx);
          return;
        }
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 猜拳連勝王 (原子逐人寫入 theme_responses + CAS 推進回合) ---
    async playRps(tableId, move) {
      return window.PartyDB.withLock(`rps_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me || !this.ensurePartySceneAllowed(ctx)) return;
        const table = (ctx.tables || []).find((t) => t.id === tableId);
        if (!table || table.status !== "playing") return;
        const gsInit = table.game_state || {};
        const roundSeq = gsInit.roundSeq || 1;
        const rKey = `rps_r${roundSeq}`;

        const p1 = table.participants[0];
        const p2 = table.participants[1];
        const rows = [
          {
            id: `${tableId}_${rKey}_${ctx.me.id}`,
            session_id: tableId,
            step_key: rKey,
            player_id: ctx.me.id,
            payload: { move },
          },
        ];
        [p1, p2].filter(Boolean).forEach((p) => {
          if (String(p.id).startsWith("bot_")) {
            const opts = ["rock", "scissors", "paper"];
            rows.push({
              id: `${tableId}_${rKey}_${p.id}`,
              session_id: tableId,
              step_key: rKey,
              player_id: p.id,
              payload: { move: opts[Math.floor(Math.random() * opts.length)] },
            });
          }
        });
        await window.PartyDB.upsert("theme_responses", rows);

        const freshResps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(rKey)}`,
          { forceNetwork: true }
        );
        const moves = {};
        (freshResps || []).forEach((r) => {
          if (r.payload?.move) moves[r.player_id] = r.payload.move;
        });

        if (p1 && p2 && moves[p1.id] && moves[p2.id]) {
          let finishWin = null;
          const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
            finishWin = null;
            if (!cur || cur.status !== "playing") return undefined;
            if ((cur.participants || []).some((p) => p.forfeited)) return undefined;
            const gs = { ...(cur.game_state || {}) };
            if ((gs.roundSeq || 1) !== roundSeq) return undefined;
            gs.wins = { ...(gs.wins || {}) };
            if ((gs.wins[p1.id] || 0) >= 3 || (gs.wins[p2.id] || 0) >= 3) return undefined;
            const rLogs = [...(gs.roundLogs || [])];
            const m1 = moves[p1.id];
            const m2 = moves[p2.id];
            const icon = { rock: "✊", scissors: "✌️", paper: "🖐️" };
            if (m1 === m2) {
              gs.lastRoundMsg = `${p1.name} ${icon[m1]} vs ${icon[m2]} ${p2.name} ➜ 平手再來！`;
              gs.lastRound = { seq: roundSeq, winnerId: "", msg: gs.lastRoundMsg };
            } else if (
              (m1 === "rock" && m2 === "scissors") ||
              (m1 === "scissors" && m2 === "paper") ||
              (m1 === "paper" && m2 === "rock")
            ) {
              gs.wins[p1.id] = (gs.wins[p1.id] || 0) + 1;
              gs.lastRoundMsg = `${p1.name} ${icon[m1]} 贏了 ${p2.name} ${icon[m2]}！`;
              gs.lastRound = { seq: roundSeq, winnerId: p1.id, msg: gs.lastRoundMsg };
            } else {
              gs.wins[p2.id] = (gs.wins[p2.id] || 0) + 1;
              gs.lastRoundMsg = `${p2.name} ${icon[m2]} 贏了 ${p1.name} ${icon[m1]}！`;
              gs.lastRound = { seq: roundSeq, winnerId: p2.id, msg: gs.lastRoundMsg };
            }
            rLogs.push(gs.lastRoundMsg);
            gs.roundLogs = rLogs;
            gs.moves = {};
            if ((gs.wins[p1.id] || 0) >= 3) finishWin = [p1.id];
            else if ((gs.wins[p2.id] || 0) >= 3) finishWin = [p2.id];
            else gs.roundSeq = roundSeq + 1;
            if (finishWin) {
              cur.status = "settling";
              cur.winner_ids = finishWin;
              cur.proposed_winners = null;
              cur.confirmed_by = [];
            }
            cur.game_state = gs;
            return cur;
          });
          if (tx.committed && tx.snapshot && finishWin) {
            return await this.autoFinishTable(tx.snapshot, finishWin, ctx);
          }
        }
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 2v2 靈魂默契 (支援鎖定前自由改答案 + 開牌前解鎖修改 + CAS 防互蓋！) ---
    pickSoulDraft(tableId, qIdx, choiceIdx) {
      this.localSoulDraft[`${tableId}_${qIdx}`] = choiceIdx;
      window.PartyFX.haptic("medium");
      window.PartyApp.render();
    },

    async unlockSoulDraft(tableId, qIdx, prevChoice) {
      return window.PartyDB.withLock(`ss_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me || !this.ensurePartySceneAllowed(ctx)) return;
        // 先核對最新桌況，避免賽桌剛結算並清完 theme_responses 時又補寫一筆永遠不清的孤兒紀錄
        const freshRows = await window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
          forceNetwork: true,
        }).catch(() => null);
        const latestTbl = (freshRows && freshRows[0]) || (ctx.tables || []).find((t) => t.id === tableId);
        if (!latestTbl || latestTbl.status !== "playing" || (latestTbl.game_state?.qIdx || 0) !== qIdx) {
          await window.PartyApp.refreshAll();
          return;
        }
        const draftKey = `${tableId}_${qIdx}`;
        const sKey = `ss_q${qIdx}`;
        await window.PartyDB.upsert("theme_responses", [
          {
            id: `${tableId}_${sKey}_${ctx.me.id}`,
            session_id: tableId,
            step_key: sKey,
            player_id: ctx.me.id,
            payload: { unlocked: true },
          },
        ]);
        this.localSoulDraft[draftKey] = prevChoice;
        this.editingSoulKey = draftKey;
        await window.PartyApp.refreshAll();
      });
    },

    async answerSoulSync(tableId, explicitChoiceIdx = undefined) {
      return window.PartyDB.withLock(`ss_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx)) return;
        const table = (ctx.tables || []).find((t) => t.id === tableId);
        if (!table || table.status !== "playing") return;
        const gsInit = table.game_state || {};
        const qIdx = gsInit.qIdx || 0;
        const sKey = `ss_q${qIdx}`;
        const draftKey = `${tableId}_${qIdx}`;
        const choiceIdx =
          explicitChoiceIdx !== undefined ? explicitChoiceIdx : this.localSoulDraft[draftKey];
        if (choiceIdx === undefined) {
          window.PartyApp.toast("請先點選一個選項再按鎖定！");
          return;
        }
        this.editingSoulKey = "";

        const rows = [
          {
            id: `${tableId}_${sKey}_${ctx.me.id}`,
            session_id: tableId,
            step_key: sKey,
            player_id: ctx.me.id,
            payload: { choice: Number(choiceIdx), unlocked: false },
          },
        ];
        (table.participants || []).forEach((p) => {
          if (String(p.id).startsWith("bot_")) {
            rows.push({
              id: `${tableId}_${sKey}_${p.id}`,
              session_id: tableId,
              step_key: sKey,
              player_id: p.id,
              payload: {
                choice: Math.random() < 0.68 ? Number(choiceIdx) : Math.floor(Math.random() * 4),
                unlocked: false,
              },
            });
          }
        });
        await window.PartyDB.upsert("theme_responses", rows);

        const freshResps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(sKey)}`,
          { forceNetwork: true }
        );
        const curAnswers = {};
        (freshResps || []).forEach((r) => {
          if (r.payload?.choice !== undefined && !r.payload?.unlocked) {
            curAnswers[r.player_id] = Number(r.payload.choice);
          }
        });

        const activeParts = (table.participants || []).filter((p) => !p.forfeited);
        const allAnswered = activeParts.every((p) => curAnswers[p.id] !== undefined);
        if (allAnswered) {
          let finalWinIds = null;
          let badgeCheckSnap = null;
          const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
            if (!cur || cur.status !== "playing") return undefined;
            const gs = { ...(cur.game_state || {}) };
            if ((gs.qIdx || 0) !== qIdx) return undefined;
            const curQ = (gs.questions || [])[qIdx];
            gs.answers = { ...(gs.answers || {}), [qIdx]: curAnswers };
            gs.scores = { ...(gs.scores || { team_A: 0, team_B: 0 }) };
            const cParts = cur.participants || [];
            const teamA = cParts.filter((p) => p.team === "team_A");
            const teamB = cParts.filter((p) => p.team === "team_B");
            const hitA = teamA.length === 2 && curAnswers[teamA[0].id] === curAnswers[teamA[1].id];
            const hitB = teamB.length === 2 && curAnswers[teamB[0].id] === curAnswers[teamB[1].id];
            if (hitA) gs.scores.team_A += 1;
            if (hitB) gs.scores.team_B += 1;
            const pickSummary = cParts
              .map((p) => {
                const c = curAnswers[p.id];
                return `${p.name}:${c !== undefined ? `${["A", "B", "C", "D"][c]}(${curQ?.options?.[c] || ""})` : "-"}`;
              })
              .join(" ｜ ");
            gs.lastQResult = { qIdx, hitA, hitB, summaryTxt: pickSummary };

            if (qIdx + 1 >= (gs.questions || []).length) {
              // 推進 qIdx 並標記 completed，避免第 8 題後斷網被重按改答案重複加分！
              gs.qIdx = qIdx + 1;
              gs.completed = true;
              badgeCheckSnap = { gs, teamA, teamB, dayKey: cur.day_key || "2026-12-31", isTest: cur.is_test_run };
              if (cParts.length === 2) {
                finalWinIds = gs.scores.team_A >= 5 ? teamA.map((p) => p.id) : ["__coop_fail__"];
              } else if (gs.scores.team_A === gs.scores.team_B) {
                finalWinIds = ["__pvp_tie__"];
              } else {
                finalWinIds =
                  gs.scores.team_A > gs.scores.team_B
                    ? teamA.map((p) => p.id)
                    : teamB.map((p) => p.id);
              }
              cur.status = "settling";
              cur.winner_ids = finalWinIds;
              cur.proposed_winners = null;
              cur.confirmed_by = [];
            } else {
              gs.qIdx = qIdx + 1;
            }
            cur.game_state = gs;
            return cur;
          });

          delete this.localSoulDraft[draftKey];
          if (tx.committed && tx.snapshot && finalWinIds) {
            // 💞 靈魂雙胞胎 (+40 PT) 統一交由 settlePartyTable 於 seasonStatus 保護內冪等頒發，避免終局結算中偷發分！
            return await this.autoFinishTable(tx.snapshot, finalWinIds, ctx);
          }
        }

        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    // --- ito 數字順風耳 ---
    async submitItoClue(tableId) {
      return window.PartyDB.withLock(`ito_clue_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me) return;
        const inp = document.getElementById(`ito-clue-inp-${tableId}`);
        const clueText = String(inp?.value || "").trim();
        if (!clueText) {
          window.PartyApp.toast("請輸入你的舉例提示內容！");
          return;
        }
        if (window.PartyApp.containsObjectionableText?.(clueText)) {
          window.PartyApp.toast("⚠️ 提示內容含不適當字詞，請修改後再送出！");
          return;
        }
        if (inp) {
          inp.blur();
          delete inp.dataset.dirty;
        }
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "playing") return undefined;
          const gs = { ...(cur.game_state || {}) };
          if (gs.revealed) return undefined;
          gs.clues = { ...(gs.clues || {}), [ctx.me.id]: clueText.slice(0, 40) };
          cur.game_state = gs;
          return cur;
        });
        window.PartyFX.haptic("medium");
        window.PartyApp.toast("✍️ 已同步你的提示給全員！");
        await window.PartyApp.refreshAll();
      });
    },

    async moveIto(tableId, idx, dir) {
      return window.PartyDB.withLock(`ito_mv_${tableId}`, async () => {
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "playing") return undefined;
          const gs = { ...(cur.game_state || {}) };
          if (gs.revealed) return undefined;
          const arr = [...(gs.proposedOrder || (cur.participants || []).map((p) => p.id))];
          const target = idx + dir;
          if (target < 0 || target >= arr.length) return undefined;
          [arr[idx], arr[target]] = [arr[target], arr[idx]];
          gs.proposedOrder = arr;
          cur.game_state = gs;
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    confirmRevealIto(tableId) {
      window.PartyApp.confirmModal(
        "🃏 鎖定順序並翻牌開獎？",
        "請確認大家都已同意目前的【由上小 ➔ 下大】排序。\n按確定後將立即翻出所有人數字並結算本局積分！",
        "🃏 確定翻牌開獎",
        () => this.revealIto(tableId),
        false
      );
    },

    async revealIto(tableId) {
      return window.PartyDB.withLock(`ito_rev_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx)) return;
        let winIds = null;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status !== "playing" || cur.game_state?.revealed) return undefined;
          const gs = { ...(cur.game_state || {}), revealed: true };
          const nums = (gs.proposedOrder || []).map((id) => (gs.secretNumbers || {})[id]);
          let sortedOk = true;
          for (let i = 1; i < nums.length; i++) {
            if (nums[i] < nums[i - 1]) sortedOk = false;
          }
          winIds = sortedOk ? (cur.participants || []).map((p) => p.id) : ["__coop_fail__"];
          cur.game_state = gs;
          cur.status = "settling";
          cur.winner_ids = winIds;
          cur.proposed_winners = null;
          cur.confirmed_by = [];
          return cur;
        });
        if (tx.committed && tx.snapshot && winIds) {
          await this.autoFinishTable(tx.snapshot, winIds, ctx);
        }
      });
    },

    // --- 8 秒不詞窮（8.0 秒倒數 ＋ 3人以上共識投票 ＋ 平手算輸！） ---
    async startFiveSecTurn(tableId) {
      return window.PartyDB.withLock(`fs_start_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me || !this.ensurePartySceneAllowed(ctx)) return;
        // 預留 250ms 雲端推播同步緩衝（搭配 Firebase .sv:timestamp 標準時鐘校準，讓雙方手機從 8.0 秒整齊同步起跑！）
        const targetStartMs = window.PartyDB.serverNowMs + 250;
        const localTbl = (ctx?.tables || []).find((t) => t.id === tableId);
        const localParts = localTbl?.participants || [];
        const isLocalActive = localParts.some((p) => p.id === ctx.me.id && !p.forfeited);
        if (!localTbl || localTbl.status !== "playing" || !isLocalActive) {
          return;
        }
        const prevGs = localTbl.game_state ? { ...localTbl.game_state } : {};
        if (!prevGs.turnStartedAt) {
          localTbl.game_state = { ...prevGs, turnStartedAt: targetStartMs };
          window.PartyApp.render();
        }
        try {
          const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
            if (!cur || cur.status !== "playing") return undefined;
            const parts = cur.participants || [];
            if (!parts.some((p) => p.id === ctx.me.id && !p.forfeited)) return undefined;
            const gs = { ...(cur.game_state || {}) };
            if (gs.turnStartedAt) return undefined;
            gs.turnStartedAt = targetStartMs;
            cur.game_state = gs;
            return cur;
          });
          if (!tx.committed && localTbl) {
            localTbl.game_state = prevGs;
          }
          await window.PartyApp.refreshAll();
        } catch (_) {
          if (localTbl) localTbl.game_state = prevGs;
          this.stopActiveRoomTimers(tableId);
          window.PartyApp.render();
          window.PartyApp.toast("⚠️ 網路不穩，啟動倒數失敗，請再點一次！");
        }
      });
    },

    async voteFiveSec(tableId, turn, passBool) {
      return window.PartyDB.withLock(`fs_vote_${tableId}_${turn}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx)) return;
        const table = (ctx.tables || []).find((t) => t.id === tableId);
        if (!table || table.status !== "playing") return;
        const vStepKey = `fs_t${turn}`;
        await window.PartyDB.upsert("theme_responses", [
          {
            id: `${tableId}_${vStepKey}_${ctx.me.id}`,
            session_id: tableId,
            step_key: vStepKey,
            player_id: ctx.me.id,
            payload: { pass: Boolean(passBool) },
          },
        ]);

        const [freshResps, freshTblRows] = await Promise.all([
          window.PartyDB.select(
            "theme_responses",
            `session_id=eq.${encodeURIComponent(tableId)}&step_key=eq.${encodeURIComponent(vStepKey)}`,
            { forceNetwork: true }
          ),
          window.PartyDB.select("tables", `id=eq.${encodeURIComponent(tableId)}`, {
            forceNetwork: true,
          }).catch(() => null),
        ]);
        const latestTable = (freshTblRows && freshTblRows[0]) || table;
        if (!latestTable || latestTable.status !== "playing") {
          await window.PartyApp.refreshAll();
          return;
        }
        const voteMap = {};
        (freshResps || []).forEach((r) => {
          if (r.payload?.pass !== undefined) voteMap[r.player_id] = Boolean(r.payload.pass);
        });

        const parts = latestTable.participants || [];
        const activeParts = parts.filter((p) => !p.forfeited);
        const curPlayer = parts[turn % parts.length];
        const humanOpponents = activeParts.filter(
          (p) => p.id !== curPlayer?.id && !String(p.id).startsWith("bot_")
        );
        const allVoted = humanOpponents.every((p) => voteMap[p.id] !== undefined);
        if (allVoted && humanOpponents.length > 0) {
          let passCnt = 0;
          let failCnt = 0;
          humanOpponents.forEach((p) => {
            if (voteMap[p.id]) passCnt += 1;
            else failCnt += 1;
          });
          // h (A2): 過半數投 ✅ 才算過關；平票（passCnt === failCnt）直接算挑戰失敗 (+0 分)！
          const passed = passCnt > failCnt;
          const voteTxt =
            passCnt === failCnt
              ? `共識票 ${passCnt}:${failCnt} 平票算輸`
              : `共識票 ${passCnt}過關 : ${failCnt}失敗`;
          await this.judgeFiveSec(tableId, passed, turn, voteTxt);
          return;
        }
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    async judgeFiveSec(tableId, passed, expectedTurn = null, voteTxt = "", opts = {}) {
      return window.PartyDB.withLock(`fs_jdg_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (
          ctx?.globalCfg?.seasonStatus === "settled" ||
          ctx?.globalCfg?.seasonStatus === "settling"
        ) {
          return;
        }
        if (!opts?.bypassSceneCheck && !this.ensurePartySceneAllowed(ctx)) return;
        let finishWinners = null;

        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          finishWinners = null;
          if (!cur || cur.status !== "playing") return undefined;
          const gs = { ...(cur.game_state || {}) };
          const curTurn = gs.turn || 0;
          if (expectedTurn !== null && curTurn !== expectedTurn) return undefined;
          const parts = cur.participants || [];
          const curPlayer = parts[curTurn % parts.length];
          if (!curPlayer) return undefined;

          gs.scores = { ...(gs.scores || {}) };
          if (passed) gs.scores[curPlayer.id] = (gs.scores[curPlayer.id] || 0) + 1;
          const promptTxt = String((gs.prompts && gs.prompts[curTurn]) || "").replace(
            /5\s*秒內/g,
            "8 秒內"
          );
          const summary = `${curPlayer.name} 本題${passed ? "✅過關 (+1)" : "❌失敗 (+0)"}${
            voteTxt ? `（${voteTxt}）` : ""
          }`;
          gs.lastJudge = {
            turn: curTurn,
            playerId: curPlayer.id,
            passed: Boolean(passed),
            summary,
          };
          gs.turnLogs = [
            ...(gs.turnLogs || []),
            {
              turn: curTurn,
              playerId: curPlayer.id,
              prompt: promptTxt,
              passed: Boolean(passed),
              voteTxt,
            },
          ];
          gs.turn = curTurn + 1;
          gs.turnStartedAt = 0;

          while (
            gs.turn < parts.length * 3 &&
            (String(parts[gs.turn % parts.length].id).startsWith("bot_") ||
              parts[gs.turn % parts.length].forfeited)
          ) {
            const bp = parts[gs.turn % parts.length];
            if (!bp.forfeited && Math.random() < 0.65) {
              gs.scores[bp.id] = (gs.scores[bp.id] || 0) + 1;
            }
            gs.turn += 1;
          }

          if (gs.turn >= parts.length * 3) {
            const activeParts = parts.filter((p) => !p.forfeited);
            let best = -1;
            activeParts.forEach((p) => {
              const s = gs.scores[p.id] || 0;
              if (s > best) best = s;
            });
            const topPlayers =
              best > 0
                ? activeParts.filter((p) => (gs.scores[p.id] || 0) === best).map((p) => p.id)
                : [];
            // 若多人並列最高分且未涵蓋全員（例 3 人局 3:3:0），並列者共同獲勝分池、低分者領完賽 +5 PT；
            // 僅全員同分或全員 0 分時才判平手 __pvp_tie__！
            finishWinners =
              topPlayers.length >= 1 && topPlayers.length < activeParts.length
                ? topPlayers
                : ["__pvp_tie__"];
            cur.status = "settling";
            cur.winner_ids = finishWinners;
            cur.proposed_winners = null;
            cur.confirmed_by = [];
          }

          cur.game_state = gs;
          return cur;
        });

        if (!tx.committed || !tx.snapshot) {
          await window.PartyApp.refreshAll();
          return;
        }
        if (finishWinners) {
          return await this.autoFinishTable(tx.snapshot, finishWinners, ctx);
        }
        window.PartyFX.haptic("medium");
        await window.PartyApp.refreshAll();
      });
    },

    // --- 手動申報與對手互認（CAS 樂觀鎖防併發互蓋） ---
    async proposeWinner(tableId, winnerIds) {
      return window.PartyDB.withLock(`propose_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!this.ensurePartySceneAllowed(ctx)) return;
        const table = (ctx.tables || []).find((t) => t.id === tableId);
        if (table && (table.participants || []).some((p) => String(p.id).startsWith("bot_"))) {
          return await this.autoFinishTable(table, winnerIds, ctx);
        }
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (!cur || cur.status === "finished" || cur.status === "cancelled" || this.isPhase2Settling(cur)) {
            return undefined;
          }
          const activeIds = new Set((cur.participants || []).filter((p) => !p.forfeited).map((p) => p.id));
          const cleanWinners = (winnerIds || []).filter((id) => activeIds.has(id) || id === "__coop_fail__" || id === "__pvp_tie__");
          if (!cleanWinners.length) return undefined;
          cur.status = "settling";
          cur.proposed_winners = cleanWinners;
          cur.confirmed_by = [ctx.me.id];
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    async resetProposal(tableId) {
      return window.PartyDB.withLock(`reset_prop_${tableId}`, async () => {
        await window.PartyDB.transactRow("tables", tableId, (cur) => {
          if (
            !cur ||
            cur.status !== "settling" ||
            cur.reward_locked ||
            (Array.isArray(cur.winner_ids) && cur.winner_ids.length > 0)
          ) {
            return undefined;
          }
          cur.status = "playing";
          cur.proposed_winners = null;
          cur.confirmed_by = [];
          return cur;
        });
        await window.PartyApp.refreshAll();
      });
    },

    async confirmWinner(tableId) {
      return window.PartyDB.withLock(`confirm_win_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx?.me || !this.ensurePartySceneAllowed(ctx)) return;
        let readyToSettle = false;
        let blockedByWinnerRule = false;
        const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
          readyToSettle = false;
          blockedByWinnerRule = false;
          if (!cur || cur.status === "finished" || cur.reward_locked || !cur.proposed_winners) return undefined;
          const activeParts = (cur.participants || []).filter((p) => !p.forfeited);
          if (!activeParts.some((p) => p.id === ctx.me.id)) return undefined;
          const propSet = new Set(cur.proposed_winners || []);
          const isTieOrFail =
            propSet.has("__pvp_tie__") ||
            propSet.has("__coop_fail__") ||
            (activeParts.length >= 2 && activeParts.every((p) => propSet.has(p.id)));
          const activeNonWinners = activeParts.filter((p) => !propSet.has(p.id));
          const confirmed = new Set(cur.confirmed_by || []);
          const loserAlreadyConfirmed = activeNonWinners.some((p) => confirmed.has(p.id));
          if (!isTieOrFail && activeNonWinners.length > 0 && !loserAlreadyConfirmed && propSet.has(ctx.me.id)) {
            blockedByWinnerRule = true;
            return undefined;
          }
          confirmed.add(ctx.me.id);
          cur.confirmed_by = [...confirmed];
          const hasLoserConfirm =
            isTieOrFail ||
            activeNonWinners.length === 0 ||
            activeNonWinners.some((p) => confirmed.has(p.id));
          readyToSettle = (confirmed.size >= 2 && hasLoserConfirm) || activeParts.length <= 1;
          if (readyToSettle) {
            cur.winner_ids = [...cur.proposed_winners];
            cur.proposed_winners = null;
          }
          return cur;
        });
        if (blockedByWinnerRule) {
          window.PartyApp.toast("⚠️ 並列贏家不可互相確認，須由未入選之對手按下確認！");
          return;
        }
        if (!tx.committed || !tx.snapshot) return;
        if (readyToSettle) {
          await this.autoFinishTable(
            tx.snapshot,
            tx.snapshot.winner_ids || tx.snapshot.proposed_winners,
            ctx
          );
        } else {
          await window.PartyApp.refreshAll();
        }
      });
    },

    async autoFinishTable(table, winnerIds, ctx, opts = null) {
      window.PartyFX.playTone("win");
      await window.PartyEngine.settlePartyTable(
        table,
        winnerIds,
        ctx.cheers,
        ctx.globalCfg,
        opts
      );
      await window.PartyApp.refreshAll();
    },

    // ==================== 🏳️ 棄權認輸（對方不出牌卡房時可自行離場） ====================
    confirmForfeitTable(tableId) {
      const ctx = window.PartyApp.getContext();
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table) return;
      const activeCnt = (table.participants || []).filter((p) => !p.forfeited).length;
      const isCoop =
        table.game_type === "ito_numbers" ||
        (table.game_type === "soul_sync_2v2" && (table.participants || []).length <= 2);
      const isSoul4p =
        table.game_type === "soul_sync_2v2" && (table.participants || []).length > 2;
      const msg = table.is_test_run
        ? "確定要結束這場免費練習局嗎？（0 分，不影響積分）"
        : isCoop
        ? "這是合作局，你棄權後本局將直接判定「挑戰失敗」結束。\n確定要棄權嗎？"
        : isSoul4p
        ? "這是 2v2 雙組對抗，你棄權後本局將直接結束並判對方組別獲勝（棄權者不領完賽分）。\n確定要棄權認輸嗎？"
        : activeCnt <= 2
        ? "棄權後將直接判對手獲勝領取本局榮譽積分（棄權者不領完賽分）。\n確定要棄權認輸嗎？"
        : "棄權後你會立即離開本局（不領完賽分，由場上其他選手繼續競賽）。\n確定要棄權認輸嗎？";
      window.PartyApp.confirmModal("🏳️ 棄權認輸", msg, "🏳️ 確定棄權", () => this.forfeitTable(tableId), true);
    },

    async forfeitTable(tableId) {
      const initCtx = window.PartyApp.getContext();
      if (!initCtx?.me || !this.ensurePartySceneAllowed(initCtx)) return;
      const myId = initCtx.me.id;

      // ⚡ 樂觀即時退房（0 延遲秒關遊戲視窗，同時備份以利網路失敗時完整回滾！）
      const prevActiveRoomId = this.activeRoomTableId;
      const localTbl = (initCtx.tables || []).find((t) => t.id === tableId);
      const prevLocalParts =
        localTbl && Array.isArray(localTbl.participants)
          ? localTbl.participants.map((p) => ({ ...p }))
          : null;
      if (this.activeRoomTableId === tableId) this.activeRoomTableId = null;
      this.forfeitedTableIds.add(tableId);
      this.minimizedRoomIds.add(tableId);
      this.dismissedFinishedIds.add(tableId);
      this.stopActiveRoomTimers(tableId);
      if (localTbl && Array.isArray(localTbl.participants)) {
        localTbl.participants = localTbl.participants.map((p) =>
          p.id === myId ? { ...p, forfeited: true } : p
        );
      }
      document.getElementById("game-room-overlay")?.classList.add("hidden");
      window.PartyFX.haptic("medium");
      window.PartyApp.render();
      window.PartyApp.toast("🏳️ 你已棄權離場，可以回大廳開新局囉！");

      return window.PartyDB.withLock(`forfeit_${tableId}`, async () => {
        const ctx = window.PartyApp.getContext();
        if (!ctx.me) return;
        try {
          const res = await this.forfeitOrRemovePlayerFromTable(tableId, myId, ctx.me.name, ctx, {
            reasonLog: `🏳️ ${ctx.me.name} 棄權離場`,
            skipRefresh: false,
          });
          if (!res?.committed) {
            this.forfeitedTableIds.delete(tableId);
            if (res?.status !== "finished" && res?.status !== "cancelled") {
              this.minimizedRoomIds.delete(tableId);
              this.dismissedFinishedIds.delete(tableId);
              if (localTbl && prevLocalParts) localTbl.participants = prevLocalParts;
              if (prevActiveRoomId === tableId) this.activeRoomTableId = tableId;
              window.PartyApp.toast("ℹ️ 本局已進入結算或結束，無法再棄權囉！");
            }
            window.PartyApp.render();
          }
        } catch (_) {
          // 斷網送出失敗：完整回滾樂觀狀態，避免本地以為已棄權開新桌、雲端卻仍卡在舊桌！
          this.forfeitedTableIds.delete(tableId);
          this.minimizedRoomIds.delete(tableId);
          this.dismissedFinishedIds.delete(tableId);
          if (localTbl && prevLocalParts) localTbl.participants = prevLocalParts;
          if (prevActiveRoomId === tableId) this.activeRoomTableId = tableId;
          window.PartyApp.toast("⚠️ 網路不穩，棄權未能送出，請重新嘗試！");
          window.PartyApp.render();
        }
      });
    },

    /**
     * 共用於「玩家主動棄權」與「GM 刪除進行中玩家帳號」的統一原子退場＋自動收尾／推進器：
     * 完整處理 7 款遊戲（含 quick_draw theme_responses 聯網開牌、five_seconds 共識票、number_bomb AI 接手、移交房主）。
     */
    async forfeitOrRemovePlayerFromTable(tableId, targetId, targetName, ctx, opts = {}) {
      if (
        ctx?.globalCfg?.seasonStatus === "settled" ||
        ctx?.globalCfg?.seasonStatus === "settling"
      ) {
        return { committed: false, status: "season_settled" };
      }
      let finishWinners = null;
      let fsCheckConsensusTurn = null;
      const tx = await window.PartyDB.transactRow("tables", tableId, (cur) => {
        finishWinners = null;
        fsCheckConsensusTurn = null;
        if (!cur || (cur.status !== "playing" && cur.status !== "settling") || this.isPhase2Settling(cur)) {
          return undefined;
        }
        const targetEntry = (cur.participants || []).find((p) => p.id === targetId);
        // 若該玩家先前早已棄權，直接中止交易不重複覆寫日誌或把 3+ 人電玩局進行中的提報清回 playing！
        if (!targetEntry || targetEntry.forfeited) return undefined;
        const parts = (cur.participants || []).map((p) =>
          p.id === targetId ? { ...p, forfeited: true } : p
        );
        cur.participants = parts;
        const remaining = parts.filter((p) => !p.forfeited);
        const wasHost = cur.host_id === targetId;
        if (wasHost) cur.host_forfeited = true;
        const gs = { ...(cur.game_state || {}) };
        if (opts.reasonLog) gs.lastLog = opts.reasonLog;

        const isCoop =
          cur.game_type === "ito_numbers" ||
          (cur.game_type === "soul_sync_2v2" && parts.length <= 2);
        if (isCoop) {
          finishWinners = ["__coop_fail__"];
        } else if (cur.game_type === "soul_sync_2v2") {
          const myTeam = parts.find((p) => p.id === targetId)?.team;
          finishWinners = parts.filter((p) => p.team && p.team !== myTeam).map((p) => p.id);
        } else if (remaining.length <= 1) {
          finishWinners = remaining.length === 1 ? [remaining[0].id] : ["__pvp_tie__"];
        } else if (cur.game_type === "number_bomb") {
          const alive = (gs.aliveIds || []).filter((id) => id !== targetId);
          const curTurnId = (gs.aliveIds || [])[gs.turnIdx || 0];
          gs.aliveIds = alive;
          let nextIdx = alive.indexOf(curTurnId);
          if (nextIdx < 0) nextIdx = (gs.turnIdx || 0) % Math.max(1, alive.length);
          gs.turnIdx = nextIdx;
          if (alive.length <= 1) {
            finishWinners = alive.length ? alive : ["__pvp_tie__"];
          } else {
            // 若 3 人測試局退場後輪到 AI 陪練員，自動執行 AI 喊數防卡房死鎖！
            const secret =
              gs.secretMask !== undefined && gs.salt !== undefined
                ? gs.secretMask ^ gs.salt
                : gs.secret;
            gs.low = gs.low ?? 0;
            gs.high = gs.high ?? 100;
            gs.guessLogs = [...(gs.guessLogs || [])];
            while (alive.length > 1 && String(alive[gs.turnIdx]).startsWith("bot_")) {
              const botId = alive[gs.turnIdx];
              const botName = parts.find((p) => p.id === botId)?.name || "🤖 AI陪練員";
              const botVal = window.PartyEngine.cryptoRandomInt(gs.low + 1, gs.high - 1);
              gs.guessLogs.push({ id: botId, name: botName, val: botVal, boom: botVal === secret });
              if (botVal === secret) {
                const survivors = alive.filter((id) => id !== botId);
                gs.aliveIds = survivors;
                gs.loserId = botId;
                gs.secretRevealed = secret;
                gs.lastBoom = { id: botId, seq: Date.now(), val: botVal };
                gs.lastLog = `💥 ${botName} 踩中炸彈 ${botVal} 引爆！`;
                finishWinners = survivors.length ? survivors : ["__pvp_tie__"];
                break;
              }
              if (botVal < secret) gs.low = botVal;
              else gs.high = botVal;
              gs.lastLog = `${botName} 喊了 ${botVal}，安全範圍縮小為 ${gs.low} ～ ${gs.high}`;
              gs.turnIdx = (gs.turnIdx + 1) % alive.length;
            }
          }
        } else if (cur.game_type === "five_seconds") {
          const total = parts.length * 3;
          let turn = gs.turn || 0;
          const curChallenger = parts[turn % parts.length];
          if (curChallenger && curChallenger.id === targetId) {
            while (
              turn < total &&
              (parts[turn % parts.length].forfeited ||
                String(parts[turn % parts.length].id).startsWith("bot_"))
            ) {
              turn += 1;
            }
            gs.turn = turn;
            gs.turnStartedAt = 0;
            if (turn >= total) {
              let best = -1;
              remaining.forEach((p) => {
                best = Math.max(best, (gs.scores || {})[p.id] || 0);
              });
              const top = best > 0 ? remaining.filter((p) => ((gs.scores || {})[p.id] || 0) === best).map((p) => p.id) : [];
              finishWinners = top.length >= 1 && top.length < remaining.length ? top : ["__pvp_tie__"];
            }
          } else if (gs.turnStartedAt) {
            fsCheckConsensusTurn = turn;
          }
        }
        cur.game_state = gs;
        if (finishWinners) {
          // 原子切進 Phase-2 待結算，徹底消滅棄權瞬間斷網死鎖與對手併發搶按！
          cur.status = "settling";
          cur.winner_ids = finishWinners;
          cur.proposed_winners = null;
          cur.confirmed_by = [];
        } else {
          // 👑 僅在比賽仍繼續時才移交房主權給下一位在場選手（避免房主秒棄權終局卻把破冰先鋒 +25 PT 誤頒給對手！）
          if (wasHost && remaining.length > 0) {
            cur.host_id = remaining[0].id;
            cur.host_name = remaining[0].name;
          }
          if (cur.status === "settling" && !cur.reward_locked) {
            cur.status = "playing";
            cur.proposed_winners = null;
            cur.confirmed_by = [];
          }
        }
        return cur;
      });

      if (!tx.committed || !tx.snapshot) {
        if (!opts.skipRefresh) await window.PartyApp.refreshAll();
        return { committed: false, status: tx.snapshot?.status || "" };
      }

      const snap = tx.snapshot;
      if (!finishWinners && snap.game_type === "quick_draw") {
        const gsSnap = snap.game_state || {};
        const qdMode = gsSnap.mode || "draw";
        const qdSeq = gsSnap.roundSeq || 1;
        const tKey = `qd_time_${qdMode}_${qdSeq}`;
        const freshResps = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(snap.id)}&step_key=eq.${encodeURIComponent(tKey)}`,
          { forceNetwork: true }
        ).catch(() =>
          (ctx.themeResponses || []).filter((r) => r.session_id === snap.id && r.step_key === tKey)
        );
        const mergedTimes = { ...(gsSnap.times || {}) };
        (freshResps || []).forEach((r) => {
          if (r.session_id === snap.id && r.step_key === tKey && r.payload && r.payload.ms !== undefined) {
            mergedTimes[r.player_id] = Number(r.payload.ms);
          }
        });
        const active = (snap.participants || []).filter((p) => !p.forfeited);
        if (active.length > 0 && active.every((p) => mergedTimes[p.id] !== undefined)) {
          await this.resolveAndFinishQd(snap, qdMode, mergedTimes, ctx, qdSeq);
          return { committed: true, status: snap.status };
        }
      }
      if (!finishWinners && snap.game_type === "five_seconds" && fsCheckConsensusTurn !== null) {
        const vStepKey = `fs_t${fsCheckConsensusTurn}`;
        const freshVotes = await window.PartyDB.select(
          "theme_responses",
          `session_id=eq.${encodeURIComponent(snap.id)}&step_key=eq.${encodeURIComponent(vStepKey)}`,
          { forceNetwork: true }
        ).catch(() => []);
        const voteMap = {};
        (freshVotes || []).forEach((r) => {
          if (r.payload?.pass !== undefined) voteMap[r.player_id] = Boolean(r.payload.pass);
        });
        const parts = snap.participants || [];
        const curPlayer = parts[fsCheckConsensusTurn % parts.length];
        const remainingOpponents = parts.filter(
          (p) => !p.forfeited && p.id !== curPlayer?.id && !String(p.id).startsWith("bot_")
        );
        if (
          remainingOpponents.length > 0 &&
          remainingOpponents.every((p) => voteMap[p.id] !== undefined)
        ) {
          let passCnt = 0;
          let failCnt = 0;
          remainingOpponents.forEach((p) => {
            if (voteMap[p.id]) passCnt += 1;
            else failCnt += 1;
          });
          const passed = passCnt > failCnt;
          const voteTxt =
            remainingOpponents.length >= 2
              ? passCnt === failCnt
                ? `共識票 ${passCnt}:${failCnt} 平票算輸`
                : `共識票 ${passCnt}過關 : ${failCnt}失敗`
              : "";
          await this.judgeFiveSec(snap.id, passed, fsCheckConsensusTurn, voteTxt, {
            bypassSceneCheck: Boolean(opts.bypassSceneCheck),
          });
          return { committed: true, status: snap.status };
        }
      }
      if (finishWinners) {
        await this.autoFinishTable(snap, finishWinners, ctx);
      } else if (!opts.skipRefresh) {
        await window.PartyApp.refreshAll();
      }
      return { committed: true, status: snap.status };
    },
  };

  window.PartyGamesUI = PartyGamesUI;
})();
