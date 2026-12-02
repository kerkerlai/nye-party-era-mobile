/**
 * 《跨年英雄紀元 2026 ➜ 2027》主控制器與個人 Dashboard / 隱藏任務 / Viewer 結算畫面 (app.js)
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

  // 使用 Unicode 編碼定義不當字詞過濾清單（App Store Guideline 1.2 自動字詞攔截）
  const OBJECTIONABLE_RX = new RegExp(
    [
      "\\u8272\\u60c5",
      "\\u88f8\\u7167",
      "\\u7d04\\u70ae",
      "\\u6027\\u4ea4",
      "\\u5f37\\u59e6",
      "\\u5e79\\u4f60\\u5a18",
      "\\u64cd\\u4f60\\u5abd",
      "\\u53bb\\u6b7b",
      "\\u81ea\\u6bba",
      "\\u6bba\\u6b7b\\u4f60",
      "\\u767d\\u7661\\u667a\\u969c",
      "\\u5783\\u573e\\u5ee2\\u7269",
      "\\bf\\x75ck\\b",
      "\\bb\\x69tch\\b",
      "\\bc\\x75nt\\b",
      "\\bn\\x69gger\\b",
      "\\bp\\x6frn\\b",
    ].join("|"),
    "i"
  );

  function getBlockedIdsSet() {
    try {
      const raw = localStorage.getItem("nye_blocked_uids");
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (_) {
      return new Set();
    }
  }

  function avatarHtml(player, size = 40) {
    if (player && player.id && getBlockedIdsSet().has(player.id)) {
      return `<span class="avatar-emoji" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.58)}px;">🙈</span>`;
    }
    const name = String(player && player.name ? player.name : "?");
    const ch = [...name][0] || "?";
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

  // 支援網址 ?as=1 多開視窗獨立模擬測試，實機則存於 localStorage 永久記住登入
  const urlParams = new URLSearchParams(window.location.search);
  const slotPrefix = urlParams.get("as") ? `slot_${urlParams.get("as")}_` : "";

  function getSavedPlayerId() {
    if (slotPrefix) return sessionStorage.getItem(`${slotPrefix}player_id`) || "";
    return localStorage.getItem("nye_party_player_id") || "";
  }

  function setSavedPlayerId(id) {
    if (slotPrefix) sessionStorage.setItem(`${slotPrefix}player_id`, id);
    else localStorage.setItem("nye_party_player_id", id);
    if (window.PartyFX && window.PartyFX.syncPlayerToNative) {
      window.PartyFX.syncPlayerToNative(id);
    }
  }

  const PartyApp = {
    tab: "stage", // stage (第1順位) | dashboard (第2順位) | gm (第3順位)
    isGmUnlocked: false,
    selectedLoginEmoji: "🦊",
    pendingLoginAvatarUrl: "",
    loginDraftName: "",
    loginDraftPin: "",
    showLoginPin: true,
    uploadingAvatar: false,
    seenTableIds: new Set(),
    seenNudgeKeys: new Set(),
    seenClaimIds: new Set(),
    seenApprovedMyClaimIds: new Set(),
    seenThemeSessionIds: new Set(),
    shownResultSplashIds: new Set(),
    lastKnownScene: null,
    lastKnownCeremonyStage: 1,
    localCeremonyPreviewStage: 0,
    initializedOnce: false,

    data: {
      globalCfg: { ...CFG.DEFAULTS },
      schedule: [...CFG.DEFAULT_SCHEDULE],
      questionBanks: window.DEFAULT_QUESTION_BANKS,
      players: [],
      ledger: [],
      missions: [],
      claims: [],
      claimApprovals: [],
      tables: [],
      cheers: [],
      themeSessions: [],
      themeResponses: [],
      badgesAwarded: [],
    },

    async init() {
      // iOS WKWebView 需在 touchend / click 手勢內才能解鎖音效；每次手勢都檢查（處理推播打斷後的 interrupted 狀態）
      const unlock = () => window.PartyFX.unlockAudio();
      document.body.addEventListener("touchend", unlock, { passive: true });
      document.body.addEventListener("click", unlock);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") window.PartyFX.unlockAudio();
      });
      const markDirty = (ev) => {
        const t = ev.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) {
          t.dataset.dirty = "1";
        }
      };
      document.body.addEventListener("input", markDirty);
      document.body.addEventListener("change", markDirty);
      // 鍵盤彈出時隱藏底部導覽列（避免 Android adjustResize 把底欄頂到鍵盤正上方）＋ Escape 關閉最上層彈窗
      document.addEventListener("focusin", (ev) => {
        if (this.isTextInputEl(ev.target)) {
          document.body.classList.add("kbd-open");
        }
      });
      document.addEventListener("focusout", () => {
        setTimeout(() => {
          this.syncKbdOpenState();
        }, 120);
      });
      document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") this.handleBackButton();
      });

      await window.PartyDB.syncClock();
      if (window.PartyFX && window.PartyFX.syncPlayerToNative) {
        window.PartyFX.syncPlayerToNative(getSavedPlayerId());
      }
      // 先啟 SSE 串流並等待首包 put / 填滿記憶體快取（冷啟動由 2 次全庫下載降為 1 次，省 50% 啟動流量！）
      window.PartyDB.subscribeChanges(() => {
        this.refreshAll({ isFirst: false, background: true });
      });
      if (window.PartyDB.waitForInitialStream) {
        await window.PartyDB.waitForInitialStream(6000);
      }
      await this.refreshAll(true);
      if (this._pendingTapPayload) {
        const queued = this._pendingTapPayload;
        this._pendingTapPayload = null;
        this.handleNotificationTap(queued);
      }

      // 每秒平滑更新畫面上所有倒數計時器 (不重繪 DOM，零閃爍、不吃掉勾勾！)，每 5 秒檢查自動排程時段切換
      if (!urlParams.get("nosse")) {
        setInterval(() => {
          this.tickLiveCountdowns();
        }, 1000);
        setInterval(() => {
          this.checkSceneTransitionAndRender();
        }, 5000);
      }
    },

    isTextInputEl(el) {
      if (!el || !el.isConnected) return false;
      if (el.closest && el.closest(".hidden")) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA") return true;
      if (tag !== "INPUT") return false;
      const tp = (el.type || "").toLowerCase();
      return (
        tp !== "checkbox" &&
        tp !== "radio" &&
        tp !== "range" &&
        tp !== "file" &&
        tp !== "button" &&
        tp !== "submit" &&
        tp !== "reset"
      );
    },

    isFormTypingEl(el) {
      if (!el || !el.isConnected) return false;
      if (el.closest && el.closest(".hidden")) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (tag !== "INPUT") return false;
      const tp = (el.type || "").toLowerCase();
      return tp !== "checkbox" && tp !== "radio" && tp !== "button" && tp !== "submit" && tp !== "reset" && tp !== "file";
    },

    syncKbdOpenState() {
      document.body.classList.toggle("kbd-open", this.isTextInputEl(document.activeElement));
    },

    deferRenderUntilBlur(el) {
      if (!el || el._deferHooked) return;
      el._deferHooked = true;
      this._renderPendingAfterTyping = true;
      el.addEventListener(
        "blur",
        () => {
          el._deferHooked = false;
          setTimeout(() => {
            const nowActive = document.activeElement;
            if (this.isFormTypingEl(nowActive)) {
              this.deferRenderUntilBlur(nowActive);
              return;
            }
            this._renderPendingAfterTyping = false;
            if (getSavedPlayerId()) this.render();
          }, 260);
        },
        { once: true }
      );
    },

    handleBackButton() {
      const splash = document.getElementById("result-splash");
      if (splash && !splash.classList.contains("hidden")) {
        this.closeResultSplash();
        return true;
      }
      const modal = document.getElementById("party-modal");
      if (modal && !modal.classList.contains("hidden")) {
        this._pendingConfirmAction = null;
        window.PartyGamesUI.closeModal();
        return true;
      }
      const roomOverlay = document.getElementById("game-room-overlay");
      if (roomOverlay && !roomOverlay.classList.contains("hidden")) {
        window.PartyGamesUI.minimizeRoomWindow();
        return true;
      }
      if (this.tab !== "stage") {
        this.switchTab("stage");
        return true;
      }
      return false;
    },

    resetLocalNotificationCaches() {
      this.seenTableIds.clear();
      this.seenNudgeKeys.clear();
      this.seenClaimIds.clear();
      this.seenApprovedMyClaimIds.clear();
      this.seenThemeSessionIds.clear();
      this.shownResultSplashIds.clear();
      this._nyeZeroFiredTargetMs = 0;
      this._roundFxSeen = new Set();
      this._roundFxPrimed = false;
      this.lastKnownScene = null;
      this.lastKnownSceneLabel = null;
      this.lastKnownCeremonyStage = 1;
      this.localCeremonyPreviewStage = 0;
      this.initializedOnce = false;
      this._lastMorningBirdOpen = null;
      if (window.PartyGamesUI) {
        window.PartyGamesUI.stopActiveRoomTimers?.();
        window.PartyGamesUI.activeRoomTableId = null;
        window.PartyGamesUI.minimizedRoomIds?.clear?.();
      }
    },

    triggerNyeMidnightFireworksOnce(targetMs) {
      const tMs = Number(targetMs || 0);
      if (!tMs || this._nyeZeroFiredTargetMs === tMs) return false;
      this._nyeZeroFiredTargetMs = tMs;
      window.PartyFX.playFirecrackers();
      window.PartyFX.launchFireworksShow({ celebration: true, durationMs: 3800 });
      return true;
    },

    tickLiveCountdowns() {
      const realNow = window.PartyDB.serverNowMs;
      const effNow = window.PartyEngine.getEffectiveNowMs(this.data.globalCfg, realNow);

      // 1. 更新 GM 時光機雙時鐘顯示
      document.querySelectorAll(".live-real-clock").forEach((el) => {
        el.textContent = window.PartyEngine.formatFullClock(realNow);
      });
      document.querySelectorAll(".live-sim-clock").forEach((el) => {
        el.textContent = window.PartyEngine.formatFullClock(effNow);
      });

      // 2. 更新開賽前網路遊戲風格倒數計時器（日 / 時 / 分 / 秒）
      const launchCard = document.getElementById("launch-countdown-card");
      if (launchCard) {
        const launchAt = Number(launchCard.getAttribute("data-launch-ms") || 0);
        if (launchAt > 0) {
          const remSec = Math.max(0, Math.ceil((launchAt - effNow) / 1000));
          const dd = Math.floor(remSec / 86400);
          const hh = Math.floor((remSec % 86400) / 3600);
          const mm = Math.floor((remSec % 3600) / 60);
          const ss = remSec % 60;
          const setTxt = (id, v) => {
            const node = document.getElementById(id);
            if (node && node.textContent !== v) node.textContent = v;
          };
          setTxt("lcd-dd", String(dd).padStart(2, "0"));
          setTxt("lcd-hh", String(hh).padStart(2, "0"));
          setTxt("lcd-mm", String(mm).padStart(2, "0"));
          setTxt("lcd-ss", String(ss).padStart(2, "0"));
          if (remSec === 0) {
            this.checkSceneTransitionAndRender();
            return;
          }
        }
      }

      // 2b. 平滑更新【實體小人攻防戰】搜尋倒數計時（不重繪整頁，100% 保護玩家勾選框不跳掉！）
      const figTimer = document.getElementById("fig-live-timer");
      if (figTimer) {
        const started = Number(figTimer.getAttribute("data-started") || 0);
        const limitMin = Number(figTimer.getAttribute("data-limit-min") || 15);
        if (started > 0) {
          const limitMs = limitMin * 60000;
          const elapsed = Math.min(limitMs, Math.max(0, realNow - started));
          const remSec = Math.max(0, Math.ceil((limitMs - elapsed) / 1000));
          const nextFigTxt = `${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, "0")}`;
          if (figTimer.textContent !== nextFigTxt) {
            figTimer.textContent = nextFigTxt;
            if (remSec === 0) {
              this.render();
              return;
            }
          }
        }
      }

      // 2c. 平滑更新【跨年煙火午夜盛典】倒數計時（歸零瞬間全場同步綻放煙火並解鎖新年簽到禮！）
      const nyeTimer = document.getElementById("nye-live-timer");
      if (nyeTimer) {
        const targetMs = Number(nyeTimer.getAttribute("data-target-ms") || 0);
        if (targetMs > 0) {
          const remMs = targetMs - effNow;
          if (remMs <= 0) {
            this.triggerNyeMidnightFireworksOnce(targetMs);
            this.render();
            return;
          }
          const secLeft = Math.max(0, Math.ceil(remMs / 1000));
          const nextNyeTxt =
            secLeft > 3600
              ? `倒數 ${Math.floor(secLeft / 3600)}h ${Math.floor((secLeft % 3600) / 60)}m`
              : `${Math.floor(secLeft / 60)}:${String(secLeft % 60).padStart(2, "0")}`;
          if (nyeTimer.textContent !== nextNyeTxt) {
            nyeTimer.textContent = nextNyeTxt;
          }
        }
      }

      // 2d. 偵測 06:30 / 09:00 晨間陽光鳥時段邊界切換，自動重繪解鎖或鎖定打卡按鈕
      const mbNowOpen = Boolean(this.getMorningBirdWindowInfo().open);
      if (this._lastMorningBirdOpen !== null && this._lastMorningBirdOpen !== mbNowOpen) {
        this._lastMorningBirdOpen = mbNowOpen;
        if (!this.isFormTypingEl(document.activeElement)) {
          this.render();
          return;
        }
        this.deferRenderUntilBlur(document.activeElement);
      }
      this._lastMorningBirdOpen = mbNowOpen;

      // 3a. 更新房主催人廣播 20 秒冷卻倒數按鈕
      let anyNudgeExpired = false;
      document.querySelectorAll(".live-nudge-cd[data-nudge-until]").forEach((btn) => {
        const untilMs = Number(btn.getAttribute("data-nudge-until") || 0);
        if (!untilMs) return;
        const remSec = Math.max(0, Math.ceil((untilMs - realNow) / 1000));
        const nextTxt = remSec > 0 ? `📢 已廣播 (${remSec}s)` : "📢 廣播催人開戰";
        if (btn.textContent.trim() !== nextTxt) {
          btn.textContent = nextTxt;
          if (remSec === 0) anyNudgeExpired = true;
        }
      });

      // 3b. 更新賽桌集結倒數
      const nodes = document.querySelectorAll(".live-countdown[data-until]");
      let anyJustExpired = false;
      nodes.forEach((el) => {
        const until = Date.parse(el.getAttribute("data-until") || "");
        if (!until) return;
        const sec = Math.max(0, Math.ceil((until - realNow) / 1000));
        const mm = String(Math.floor(sec / 60)).padStart(2, "0");
        const ss = String(sec % 60).padStart(2, "0");
        const prefix = el.getAttribute("data-prefix") || "⏳ 集結";
        const nextTxt = `${prefix} ${mm}:${ss}`;
        if (el.textContent.trim() !== nextTxt) {
          el.textContent = nextTxt;
          if (sec === 0) anyJustExpired = true;
        }
      });
      if (anyJustExpired || anyNudgeExpired) {
        if (!this.isFormTypingEl(document.activeElement)) {
          this.render();
        } else {
          this.deferRenderUntilBlur(document.activeElement);
        }
      }
    },

    confirmModal(title, message, confirmLabel, onConfirm, danger = false) {
      this._pendingConfirmAction = onConfirm;
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) {
        if (onConfirm) onConfirm();
        return;
      }
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button class="btn-close" onclick="PartyApp._pendingConfirmAction=null;PartyGamesUI.closeModal()">✕</button>
        </div>
        <p class="muted-sm" style="margin-bottom:16px;white-space:pre-line;">${esc(message)}</p>
        <div class="grid-2-btns">
          <button class="btn btn-ghost" onclick="PartyApp._pendingConfirmAction=null;PartyGamesUI.closeModal()">取消</button>
          <button class="btn ${danger ? "btn-rose" : "btn-gold"}" onclick="PartyApp.runPendingConfirm()">${esc(confirmLabel)}</button>
        </div>
      `;
    },

    async runPendingConfirm() {
      const fn = this._pendingConfirmAction;
      this._pendingConfirmAction = null;
      window.PartyGamesUI.closeModal();
      if (fn) await fn();
    },

    setGmUnlocked(val, pinVersion = null) {
      this.isGmUnlocked = val;
      const verStr = val ? String(pinVersion ?? (Number(this.data.globalCfg?.gmPinVersion) || 1)) : "";
      if (slotPrefix) sessionStorage.setItem(`${slotPrefix}gm`, verStr);
      else localStorage.setItem("nye_party_gm", verStr);
      this.render();
    },

    onClickHostTab() {
      if (this.isGmUnlocked) {
        this.switchTab("gm");
      } else {
        this.openGmUnlockModal();
      }
    },

    openGmUnlockModal() {
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>🎛️ 主辦人控場專區解鎖</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <p class="muted-sm" style="margin-bottom:12px;">此區為活動主辦人（Host）行程、分房與題庫管理專區。請輸入主辦人通行碼解鎖：</p>
        <input type="password" id="gm-unlock-modal-pin" class="input-dark" placeholder="請輸入主辦人管理通行碼" onkeydown="if(event.key==='Enter') PartyApp.submitGmUnlockModal()">
        <div class="grid-2-btns" style="margin-top:12px;">
          <button class="btn btn-ghost" onclick="PartyGamesUI.closeModal()">取消</button>
          <button class="btn btn-gold" onclick="PartyApp.submitGmUnlockModal()">🔑 解鎖進入管理專區</button>
        </div>
      `;
      setTimeout(() => document.getElementById("gm-unlock-modal-pin")?.focus(), 60);
    },

    submitGmUnlockModal() {
      const inp = document.getElementById("gm-unlock-modal-pin");
      const val = this.normalizePinCode(inp ? inp.value : "");
      const ctx = this.getContext();
      const expected = this.normalizePinCode(ctx.globalCfg?.gmPin || CFG.DEFAULT_GM_PIN);
      if (val && val === expected) {
        window.PartyGamesUI.closeModal();
        this.setGmUnlocked(true);
        this.switchTab("gm");
        window.PartyFX.playTone("win");
        this.toast("👑 主辦人管理專區已解鎖！");
      } else {
        window.PartyFX.haptic("heavy");
        this.toast("❌ 主辦人通行碼不正確！");
      }
    },

    toggleSoundMute() {
      const muted = window.PartyFX.toggleMute();
      this.toast(muted ? "🔇 已切換為靜音模式（保留震動與視覺動畫）" : "🔊 已開啟派對音效！");
      this.render();
    },

    claimNotifKey(c) {
      if (!c || !c.id) return "";
      return `${c.id}_${c.created_at || ""}`;
    },

    resolveQuestionBanks(raw) {
      const def = window.DEFAULT_QUESTION_BANKS || {};
      if (!raw || typeof raw !== "object") return { ...def };
      if (raw.__delta) {
        const out = {};
        Object.keys(def).forEach((cat) => {
          const base = Array.isArray(def[cat]) ? def[cat] : [];
          const delSet = new Set(Array.isArray(raw.deletedIds?.[cat]) ? raw.deletedIds[cat] : []);
          const added = Array.isArray(raw.added?.[cat]) ? raw.added[cat] : [];
          out[cat] = [...added, ...base.filter((item) => !delSet.has(item.id))];
        });
        return out;
      }
      return { ...def, ...raw };
    },

    onNativeResume(seenKeysObj = null, nativeEpoch = 0) {
      let hasNewBgEvents = false;
      try {
        const parsed =
          typeof seenKeysObj === "string" && seenKeysObj
            ? JSON.parse(seenKeysObj)
            : seenKeysObj;
        if (parsed && typeof parsed === "object") {
          const arrays = [
            [parsed.tables, this.seenTableIds],
            [parsed.nudges, this.seenNudgeKeys],
            [parsed.claims, this.seenClaimIds],
            [parsed.approvedClaims, this.seenApprovedMyClaimIds],
            [parsed.themes, this.seenThemeSessionIds],
          ];
          arrays.forEach(([arr, set]) => {
            if (Array.isArray(arr) && arr.length > 0) {
              hasNewBgEvents = true;
              arr.forEach((id) => set.add(id));
            }
          });
          if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
            hasNewBgEvents = true;
            this.lastKnownScene = String(parsed.scenes[parsed.scenes.length - 1]);
          }
        }
      } catch (_) {}
      if (window.PartyDB && window.PartyDB.invalidateCacheAndSync) {
        window.PartyDB.invalidateCacheAndSync(hasNewBgEvents, Number(nativeEpoch) || 0);
      } else {
        this.refreshAll({ isFirst: false, background: true });
      }
    },

    async handleNotificationTap(rawPayload) {
      if (!rawPayload) return;
      if (!this.initializedOnce) {
        this._pendingTapPayload = rawPayload;
        return;
      }
      let target = rawPayload;
      if (typeof rawPayload === "string") {
        try {
          target = JSON.parse(rawPayload);
        } catch (_) {
          return;
        }
      }
      if (!target || typeof target !== "object") return;
      this.closeResultSplash();
      window.PartyGamesUI?.closeModal();

      const action = target.action || "";
      // 預先標記被點擊目標為已看過（避免點擊推播喚醒早於 AppLifecycleState.resumed 時，detectRealtimeNotifications 重複彈通知與鈴聲！）
      if (action === "open_table" && target.tableId) {
        this.seenTableIds.add(target.tableId);
      } else if (action === "verify_claim" && target.claimId) {
        if (target.claimKey) {
          this.seenClaimIds.add(target.claimKey);
        } else {
          const matchedC = (this.data.claims || []).find((x) => x.id === target.claimId);
          if (matchedC) this.seenClaimIds.add(this.claimNotifKey(matchedC));
        }
      } else if (action === "open_claim_detail" && target.claimId) {
        this.seenApprovedMyClaimIds.add(target.claimId);
      } else if (action === "open_stage") {
        if (target.sessionId) this.seenThemeSessionIds.add(target.sessionId);
        if (target.scene) this.lastKnownScene = String(target.scene);
      }

      // 點擊鎖屏／背景推播喚醒時，先單鍵直連雲端更新 global 設定與目標紀錄（僅 ~1-2 KB），避免撞到舊場景或過期快取！
      let prefetchedTbl = null;
      const prefetch = [
        window.PartyDB.select("config", "key=eq.global", { forceNetwork: true }).catch(() => null),
      ];
      if (action === "open_table" && target.tableId) {
        prefetch.push(
          window.PartyDB.select("tables", `id=eq.${encodeURIComponent(target.tableId)}`, {
            forceNetwork: true,
          })
            .then((rows) => {
              prefetchedTbl = (rows && rows[0]) || null;
              return rows;
            })
            .catch(() => null)
        );
      } else if ((action === "verify_claim" || action === "open_claim_detail") && target.claimId) {
        prefetch.push(
          window.PartyDB.select("claims", `id=eq.${encodeURIComponent(target.claimId)}`, {
            forceNetwork: true,
          }).catch(() => null)
        );
      } else if (action === "open_stage") {
        prefetch.push(
          window.PartyDB.select("theme_sessions", "", { forceNetwork: true }).catch(() => null)
        );
      }
      await Promise.all(prefetch);
      // 若點擊已結束賽桌通知，同步直拉該桌最新帳本與應援紀錄，避免結算彈窗讀到鎖屏前快取顯示 0 PT！
      if (action === "open_table" && prefetchedTbl && prefetchedTbl.status === "finished") {
        await Promise.all([
          window.PartyDB.select("ledger", "order=created_at.desc", { forceNetwork: true }).catch(() => null),
          window.PartyDB.select("cheers", `table_id=eq.${encodeURIComponent(target.tableId)}`, {
            forceNetwork: true,
          }).catch(() => null),
        ]);
      }

      await this.refreshAll({ isFirst: false, background: false });
      // refreshAll 內的即時偵測可能剛彈出賽果開獎卡，點推播導航前再次關閉避免蓋住目標卡片／彈窗！
      this.closeResultSplash();

      // 未登入或剛被 GM 移除退回登入頁時，不應在登入頁上方強開賽桌／任務彈窗
      const ctxAfterTap = this.getContext();
      if (!getSavedPlayerId() || !ctxAfterTap.me) return;

      if (action === "open_table" && target.tableId) {
        const tbl = (this.data.tables || []).find((t) => t.id === target.tableId);
        this.tab = "stage";
        this.render();
        if (tbl && tbl.status === "finished") {
          this.openTableHistoryModal(tbl.id);
        } else if (tbl && tbl.status !== "cancelled") {
          const scNow = ctxAfterTap.sceneInfo?.scene;
          if (scNow !== "party" && scNow !== "happy_hour") {
            this.toast("ℹ️ 目前時段暫停開放自由對戰室！");
          } else {
            window.PartyGamesUI?.openRoomWindow(tbl.id);
          }
        } else {
          this.toast("ℹ️ 該賽桌已結束或已取消！");
        }
        return;
      }

      if (action === "verify_claim" && target.claimId) {
        if (window.PartyGamesUI?.activeRoomTableId) {
          window.PartyGamesUI.minimizeRoomWindow(true);
        }
        this.tab = "stage";
        this.render();
        setTimeout(() => {
          const cardEl = document.getElementById(`verify-card-${target.claimId}`);
          if (cardEl) {
            const det = cardEl.closest("details");
            if (det) det.open = true;
            cardEl.scrollIntoView({ behavior: "smooth", block: "center" });
            cardEl.classList.add("pulse-focus");
            setTimeout(() => cardEl.classList.remove("pulse-focus"), 2400);
          } else {
            this.openClaimDetailModal(target.claimId);
          }
        }, 80);
        return;
      }

      if (action === "open_claim_detail" && target.claimId) {
        if (window.PartyGamesUI?.activeRoomTableId) {
          window.PartyGamesUI.minimizeRoomWindow(true);
        }
        this.tab = "dashboard";
        this.render();
        setTimeout(() => this.openClaimDetailModal(target.claimId), 80);
        return;
      }

      if (action === "open_stage") {
        if (window.PartyGamesUI?.activeRoomTableId) {
          window.PartyGamesUI.minimizeRoomWindow(true);
        }
        this.switchTab("stage");
      }
    },

    showNyeGiftSplash(pts, eventTitle) {
      const el = document.getElementById("result-splash");
      const card = document.getElementById("result-splash-card");
      if (!el || !card) return;
      card.style.borderColor = "#fde047";
      card.innerHTML = `
        <div style="font-size:52px;line-height:1.1;margin-bottom:6px;">🎆🥂🎉</div>
        <div class="muted-xs" style="color:#fde047;margin-bottom:4px;">《${esc(eventTitle || "跨年英雄紀元")}》午夜紀念禮</div>
        <h3 style="font-size:23px;color:#fff;margin-bottom:8px;">🎉 新年快樂 Happy New Year！</h3>
        <div class="badge-pill pill-gold" style="font-size:18px;padding:9px 20px;margin:8px 0 14px;">
          ✨ 新年開運簽到禮入帳 +${window.PartyEngine.fmtPt(pts)} PT！
        </div>
        <button class="btn btn-gold btn-sm" style="min-width:160px;" onclick="PartyApp.closeResultSplash()">
          ✕ 關閉視窗
        </button>
      `;
      this._splashKind = "final";
      this._resultSplashOpenedAt = Date.now();
      el.classList.remove("hidden");
      clearTimeout(this._resultSplashTimer);
    },

    switchTab(t, anchorId = "") {
      if (window.PartyGamesUI && window.PartyGamesUI.activeRoomTableId) {
        const curRoomId = window.PartyGamesUI.activeRoomTableId;
        if (t !== "stage" || this.tab === "stage") {
          window.PartyGamesUI.minimizedRoomIds.add(curRoomId);
          window.PartyGamesUI.activeRoomTableId = null;
          window.PartyGamesUI.stopActiveRoomTimers?.();
          window.PartyGamesUI.blurOverlayFocus?.();
          document.getElementById("game-room-overlay")?.classList.add("hidden");
          window.PartyGamesUI.syncSpectatorPresence?.(curRoomId, false);
        }
      }
      this.tab = t;
      this.render();
      if (anchorId) {
        setTimeout(() => {
          const target = document.getElementById(anchorId);
          if (target) {
            const det = target.querySelector("details");
            if (det) det.open = true;
            target.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 60);
        return;
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },

    toast(msg) {
      const el = document.getElementById("app-toast");
      if (!el) return;
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
    },

    copyText(str, label = "文字") {
      const text = String(str ?? "");
      if (!text.trim()) {
        this.toast(`ℹ️ 目前尚未設定${label}！`);
        return;
      }
      if (window.NYEPartyBridge && typeof window.NYEPartyBridge.postMessage === "function") {
        try {
          window.NYEPartyBridge.postMessage(JSON.stringify({ type: "copy", text }));
          this.toast(`已複製${label}！`);
          return;
        } catch (_) {}
      }
      const fallbackCopy = () => {
        let ta = null;
        try {
          ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.focus();
          ta.setSelectionRange(0, text.length);
          const ok = document.execCommand("copy");
          ta.blur();
          document.body.removeChild(ta);
          ta = null;
          return Boolean(ok);
        } catch (_) {
          if (ta && ta.parentNode) {
            try {
              ta.blur();
              ta.parentNode.removeChild(ta);
            } catch (__) {}
          }
          return false;
        } finally {
          this.syncKbdOpenState?.();
        }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard
          .writeText(text)
          .then(() => this.toast(`已複製${label}！`))
          .catch(() => {
            if (fallbackCopy()) this.toast(`已複製${label}！`);
            else this.toast(`⚠️ 複製${label}失敗，請長按手動複製！`);
          });
      } else {
        if (fallbackCopy()) this.toast(`已複製${label}！`);
        else this.toast(`⚠️ 複製${label}失敗，請長按手動複製！`);
      }
    },

    // --- 秘密大腿偷看卡（展開 5 秒後自動蓋回防誤洩！） ---
    toggleThighPeek(el) {
      if (!el) return;
      clearTimeout(this._thighPeekTimer);
      const nowOpen = el.classList.toggle("revealed");
      if (nowOpen) {
        this._thighPeekTimer = setTimeout(() => {
          el.classList.remove("revealed");
        }, 5000);
      }
    },

    // --- 賽局結束勝負開獎彈窗 (900ms 防誤觸保護，原地彈出顯示勝負與個人得分，不跳動捲軸！) ---
    closeResultSplash(fromBackdrop = false) {
      if (
        fromBackdrop &&
        this._splashKind === "final" &&
        this._resultSplashOpenedAt &&
        Date.now() - this._resultSplashOpenedAt < 900
      ) {
        return;
      }
      clearTimeout(this._resultSplashTimer);
      this._splashKind = "";
      this._resultSplashOpenedAt = 0;
      const el = document.getElementById("result-splash");
      if (el) el.classList.add("hidden");
    },

    showTableResultSplash(table) {
      const el = document.getElementById("result-splash");
      const card = document.getElementById("result-splash-card");
      if (!el || !card || !table) return;

      const myId = getSavedPlayerId();
      const playerMap = {};
      (this.data.players || []).forEach((p) => (playerMap[p.id] = p));
      (table.participants || []).forEach((p) => {
        if (!playerMap[p.id]) playerMap[p.id] = p;
      });
      const gameMeta =
        CFG.PARTY_GAMES.find((x) => x.id === table.game_type) || CFG.PARTY_GAMES[0];
      const wids = table.winner_ids || [];
      const isCoopFail = wids.includes("__coop_fail__");
      const isPvpTie = wids.includes("__pvp_tie__");
      const realWinIds = wids.filter((id) => id !== "__coop_fail__" && id !== "__pvp_tie__");
      const gs = table.game_state || {};

      // 1. 判定勝負標題
      const isCoop =
        table.game_type === "ito_numbers" ||
        (table.game_type === "soul_sync_2v2" && (table.participants || []).length <= 2);
      let headline = "";
      if (isCoop) {
        headline =
          !isCoopFail && realWinIds.length > 0
            ? "🎉 合作闖關大成功！"
            : "💥 挑戰翻車失敗！";
      } else if (isPvpTie || realWinIds.length === 0) {
        headline = "⚖️ 雙方平手和局！";
      } else {
        const winNames = realWinIds
          .map((id) => playerMap[id]?.name || id)
          .join("、");
        headline = `🏆 贏家：${winNames}`;
      }

      // 2. 各遊戲精彩賽況摘要
      let detailTxt = "";
      if (table.game_type === "quick_draw") {
        const times = gs.times || {};
        const entries = Object.entries(times);
        if (entries.length) {
          detailTxt = entries
            .map(([pid, v]) => {
              const nm = playerMap[pid]?.name || pid;
              if (gs.mode === "blind10") return `${nm} ${(v / 1000).toFixed(3)}秒`;
              return v < 0 || v >= 99000 ? `${nm} 偷跑淘汰` : `${nm} ${v}ms`;
            })
            .slice(0, 5)
            .join(" ｜ ");
        }
      } else if (table.game_type === "number_bomb" && gs.lastLog) {
        detailTxt = gs.lastLog;
      } else if (table.game_type === "rps_king" && gs.lastRoundMsg) {
        const p1 = (table.participants || [])[0];
        const p2 = (table.participants || [])[1];
        const wMap = gs.wins || {};
        const scoreStr =
          p1 && p2 ? `（總比分 ${wMap[p1.id] || 0} : ${wMap[p2.id] || 0}）` : "";
        detailTxt = `${gs.lastRoundMsg}${scoreStr}`;
      } else if (
        table.game_type === "ito_numbers" &&
        (gs.proposedOrder?.length || gs.playedOrder?.length)
      ) {
        const ord = gs.proposedOrder || [];
        const sec = gs.secretNumbers || {};
        detailTxt =
          "翻牌順序：" +
          ord
            .map((pid) => `${playerMap[pid]?.name || pid}(${sec[pid] ?? "?"})`)
            .join(" ➜ ");
      } else if (table.game_type === "soul_sync_2v2" && (gs.scores || gs.teamHits)) {
        const sc = gs.scores || gs.teamHits || {};
        const totalQ = (gs.questions || []).length || 8;
        detailTxt =
          (table.participants || []).length <= 2
            ? `${totalQ} 題共默契命中 ${sc.team_A || 0} 題！`
            : `🅰️ A組命中 ${sc.team_A || 0} 題 vs 🅱️ B組命中 ${sc.team_B || 0} 題`;
      } else if (table.game_type === "five_seconds" && gs.scores) {
        detailTxt = (table.participants || [])
          .map((p) => `${p.name} ${gs.scores[p.id] || 0}分`)
          .join(" ｜ ");
      }

      // 3. 計算我個人的積分淨變化 (參賽 + 場邊應援)；若本人已主動棄權離場，不再補彈結算視窗干擾！
      const myPart = (table.participants || []).find((p) => p.id === myId);
      if (myPart && myPart.forfeited) return;
      const myCheer = (this.data.cheers || []).find(
        (c) => c.table_id === table.id && c.supporter_id === myId
      );
      const myEntries = (this.data.ledger || []).filter(
        (e) => e.player_id === myId && e.meta && e.meta.tableId === table.id
      );
      const netDelta = myEntries.reduce((acc, e) => acc + (Number(e.delta) || 0), 0);

      let myResultPill = "";
      let borderColor = "var(--gold)";
      if (table.is_test_run) {
        myResultPill = `<div class="badge-pill pill-cyan" style="font-size:14px;padding:6px 14px;">🧪 免費練習局：0 PT（不扣不加）</div>`;
      } else if (myPart && !myPart.isScoring) {
        const iWon = realWinIds.includes(myId);
        myResultPill = `<div class="badge-pill pill-cyan" style="font-size:14px;padding:6px 14px;">🤝 陪玩局（${iWon ? "獲勝" : "完賽"}）：0 PT（未滿額對手照常計分！）</div>`;
      } else if (netDelta > 0) {
        myResultPill = `<div class="badge-pill pill-gold" style="font-size:16px;padding:7px 16px;">🎉 你的本局戰果：+${window.PartyEngine.fmtPt(netDelta)} PT！</div>`;
        borderColor = "#fbbf24";
      } else if (netDelta < 0) {
        myResultPill = `<div class="badge-pill pill-fire" style="font-size:15px;padding:7px 16px;">📊 你的本局戰果：${window.PartyEngine.fmtPt(netDelta)} PT</div>`;
        borderColor = "#fb7185";
      } else if (myCheer && myCheer.status === "refunded") {
        myResultPill = `<div class="badge-pill" style="font-size:14px;padding:6px 14px;">⚖️ 本局平手／並列，應援預測不計勝負（0 PT）</div>`;
      } else if (myCheer && myCheer.status === "lost") {
        myResultPill = `<div class="badge-pill" style="font-size:14px;padding:6px 14px;">📣 本次應援未命中：0 PT（免費不扣分！）</div>`;
      } else if (!myPart && !myCheer) {
        myResultPill = `<div class="badge-pill pill-cyan" style="font-size:14px;padding:6px 14px;">👀 觀戰完賽結算（0 PT）</div>`;
      } else {
        myResultPill = `<div class="badge-pill" style="font-size:14px;padding:6px 14px;">👏 完賽結算：+${window.PartyEngine.fmtPt(netDelta)} PT</div>`;
      }

      card.style.borderColor = borderColor;
      card.innerHTML = `
        <div style="font-size:44px;line-height:1.1;margin-bottom:6px;">${gameMeta.icon}</div>
        <div class="muted-xs" style="margin-bottom:4px;">${esc(table.title)}・對戰結算</div>
        <h3 style="font-size:21px;color:#fef08a;margin-bottom:8px;">${esc(headline)}</h3>
        ${
          detailTxt
            ? `<div class="muted-sm" style="background:rgba(9,13,24,0.65);border-radius:10px;padding:7px 10px;margin-bottom:12px;font-size:12.5px;">${esc(detailTxt)}</div>`
            : ""
        }
        <div style="margin:8px 0 14px;">${myResultPill}</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" onclick="PartyApp.closeResultSplash();PartyApp.openTableHistoryModal('${esc(table.id)}')">
            📜 詳細回顧
          </button>
          <button class="btn btn-gold btn-sm" style="min-width:130px;" onclick="PartyApp.closeResultSplash()">
            ✕ 關閉視窗
          </button>
        </div>
      `;

      el.classList.remove("hidden");
      this._splashKind = "final";
      this._resultSplashOpenedAt = Date.now();
      card.classList.remove("fx-win", "fx-lose", "fx-neutral");
      const iWonTable = realWinIds.includes(myId) && !isCoopFail;
      const myCheerWon = Boolean(myCheer && myCheer.status === "won");
      const isVictoryFx = (myPart && iWonTable) || (!myPart && myCheerWon);
      if (isVictoryFx) {
        window.PartyFX.playTone("win");
        window.PartyFX.launchFireworksShow({ celebration: false, durationMs: 2600 });
      } else if ((myPart && !isPvpTie) || (myCheer && myCheer.status === "lost")) {
        window.PartyFX.playTone("thunder");
        window.PartyFX.launchLightningShow({ durationMs: 1600 });
      }
      window.PartyFX.haptic(isVictoryFx ? "heavy" : "medium");
      // j: 不再 3 秒自動關閉，讓玩家看完自己按關閉！
      clearTimeout(this._resultSplashTimer);
    },

    async refreshAll(opts = false) {
      const isFirst = typeof opts === "boolean" ? opts : Boolean(opts?.isFirst);
      const isBackground = typeof opts === "object" && Boolean(opts?.background);
      if (this._fetching) {
        if (!this._pendingRefresh) {
          this._pendingRefresh = true;
          this._pendingBg = isBackground;
          this._pendingFirst = isFirst;
        } else {
          this._pendingBg = Boolean(this._pendingBg && isBackground);
          this._pendingFirst = Boolean(this._pendingFirst || isFirst);
        }
        return await new Promise((res) => {
          (this._pendingWaiters = this._pendingWaiters || []).push(res);
        });
      }
      this._fetching = true;
      try {
        const [
          cfgRows,
          players,
          ledger,
          missions,
          claims,
          claimApprovals,
          tables,
          cheers,
          themeSessions,
          themeResponses,
          badgesAwarded,
        ] = await Promise.all([
          window.PartyDB.select("config"),
          window.PartyDB.select("players", "order=joined_at.asc"),
          window.PartyDB.select("ledger", "order=created_at.desc"),
          window.PartyDB.select("missions"),
          window.PartyDB.select("claims", "order=created_at.desc"),
          window.PartyDB.select("claim_approvals"),
          window.PartyDB.select("tables", "order=created_at.desc"),
          window.PartyDB.select("cheers", "order=created_at.desc"),
          window.PartyDB.select("theme_sessions", "order=created_at.desc"),
          window.PartyDB.select("theme_responses"),
          window.PartyDB.select("badges_awarded", "order=created_at.desc"),
        ]);

        const cfgMap = {};
        (cfgRows || []).forEach((r) => (cfgMap[r.key] = r.value));

        // 一次性遷移：v1.0.3 起「單機綁定鎖」預設開啟（舊資料庫已存 false，需升級一次；之後 GM 仍可自由切換）
        if (cfgMap.global && !cfgMap.global.deviceLockDefaultV2 && !this._migratingLock) {
          this._migratingLock = true;
          cfgMap.global = { ...cfgMap.global, enforceDeviceLock: true, deviceLockDefaultV2: true };
          window.PartyDB.upsert("config", [{ key: "global", value: { ...CFG.DEFAULTS, ...cfgMap.global } }])
            .catch(() => {})
            .finally(() => {
              this._migratingLock = false;
            });
        }

        this.data = {
          globalCfg: { ...CFG.DEFAULTS, ...(cfgMap.global || {}) },
          schedule:
            cfgMap.schedule && cfgMap.schedule.length
              ? cfgMap.schedule
              : [...CFG.DEFAULT_SCHEDULE],
          questionBanks: this.resolveQuestionBanks(cfgMap.question_banks),
          players: players || [],
          ledger: ledger || [],
          missions: missions || [],
          claims: claims || [],
          claimApprovals: claimApprovals || [],
          tables: tables || [],
          cheers: cheers || [],
          themeSessions: themeSessions || [],
          themeResponses: themeResponses || [],
          badgesAwarded: badgesAwarded || [],
        };

        const curResetNonce = Number(this.data.globalCfg?.resetNonce) || 0;
        const resetTriggered =
          this.initializedOnce &&
          curResetNonce > 0 &&
          curResetNonce !== (this._lastResetNonce || 0);
        if (resetTriggered) {
          this.resetLocalNotificationCaches();
          this._primedForPlayerId = "";
          this._lastResetNonce = curResetNonce;
        }

        // 每次同步皆核對 GM 通行碼版本：若 GM 在其他手機改密碼，本機舊解鎖立即自動撤銷回鎖定狀態！
        const storedGmTok = slotPrefix
          ? sessionStorage.getItem(`${slotPrefix}gm`)
          : localStorage.getItem("nye_party_gm");
        const curGmPinVer = Number(this.data.globalCfg?.gmPinVersion) || 1;
        if (storedGmTok) {
          const tokVer = Number(storedGmTok) || 1;
          if (!this._rotatingGmPin && curGmPinVer > 1 && tokVer !== curGmPinVer) {
            this.isGmUnlocked = false;
            if (slotPrefix) sessionStorage.setItem(`${slotPrefix}gm`, "");
            else localStorage.setItem("nye_party_gm", "");
            if (this.tab === "gm") this.tab = "stage";
            if (this.initializedOnce) {
              this.toast("🔐 主辦人通行碼已變更，請使用新通行碼重新解鎖！");
            }
          } else {
            this.isGmUnlocked = true;
          }
        } else {
          this.isGmUnlocked = false;
        }

        const curSavedIdForPrime = getSavedPlayerId();
        const needsPlayerPrime = Boolean(curSavedIdForPrime && this._primedForPlayerId !== curSavedIdForPrime);
        if (isFirst || resetTriggered || !this.initializedOnce || needsPlayerPrime) {
          const initMyId = curSavedIdForPrime;
          (this.data.tables || []).forEach((t) => {
            this.seenTableIds.add(t.id);
            if (t.game_state?.lastNudgeAt && initMyId) {
              this.seenNudgeKeys.add(`${initMyId}_${t.id}_${t.game_state.lastNudgeAt}`);
            }
            if (t.status === "finished") this.shownResultSplashIds.add(t.id);
          });
          (this.data.claims || []).forEach((c) => {
            this.seenClaimIds.add(this.claimNotifKey(c));
            if (c.applicant_id === initMyId && c.status === "approved") {
              this.seenApprovedMyClaimIds.add(c.id);
            }
          });
          (this.data.themeSessions || []).forEach((s) => this.seenThemeSessionIds.add(s.id));
          if (needsPlayerPrime) this._roundFxPrimed = false;
          this.detectRoundResultFx(initMyId);
          this.lastKnownCeremonyStage = Number(this.data.globalCfg?.ceremonyStage) || 1;
          const effInit = window.PartyEngine.getEffectiveNowMs(
            this.data.globalCfg,
            window.PartyDB.serverNowMs
          );
          const sc = window.PartyEngine.resolveScene(
            this.data.globalCfg,
            this.data.schedule,
            effInit
          );
          this.lastKnownScene = sc.scene;
          this.lastKnownSlotId = sc.activeSlot?.id || "";
          this._lastResetNonce = curResetNonce;
          this._primedForPlayerId = initMyId || "";
          this.initializedOnce = true;
          if (!isFirst && this._pendingTapPayload) {
            const pendTap = this._pendingTapPayload;
            this._pendingTapPayload = null;
            setTimeout(() => this.handleNotificationTap(pendTap), 0);
          }
        } else {
          this.detectRealtimeNotifications();
        }

        // c: 當 GM 刪除帳號或清空彩排（含清空帳號）時，立即向雲端確認一次，若真的已刪除則當場無延遲退出回註冊頁重建名字（排除正在進行中的自助註銷避免提前踢出）！
        const myIdCheck = getSavedPlayerId();
        if (myIdCheck && myIdCheck !== this._selfDeletingPlayerId) {
          const meRowDel = (this.data.players || []).find((p) => p.id === myIdCheck);
          if (!meRowDel) {
            const verifyRows = await window.PartyDB.select(
              "players",
              `id=eq.${encodeURIComponent(myIdCheck)}`,
              { forceNetwork: true }
            ).catch(() => null);
            if (Array.isArray(verifyRows) && verifyRows.filter(Boolean).length === 0) {
              this.logoutSwitchAccount();
              this.toast(
                (this.data.players || []).length === 0
                  ? "🧹 系統已清空彩排帳號，請重新輸入暱稱登入！"
                  : "🗑️ 此帳號已被 GM 移除，請重新輸入新暱稱建立角色！"
              );
              return;
            }
          }
        }
        if (myIdCheck && this.data.globalCfg.enforceDeviceLock) {
          const meRow = (this.data.players || []).find((p) => p.id === myIdCheck);
          const myDev = window.PartyDB.getDeviceId();
          if (meRow && meRow.bound_device_id && meRow.bound_device_id !== myDev) {
            this.logoutSwitchAccount();
            this.toast("🔒 此角色已綁定在另一台手機上，已自動登出以防重複連線！");
            return;
          }
        }

        const effNowMs = window.PartyEngine.getEffectiveNowMs(
          this.data.globalCfg,
          window.PartyDB.serverNowMs
        );
        const curSceneInfo = window.PartyEngine.resolveScene(
          this.data.globalCfg,
          this.data.schedule,
          effNowMs
        );

        // 🏆 若自動排程時間已進入【viewer 終局結算】時段且尚未執行過結算，自動執行頒發四大王冠與公開總榜（內建原子鎖＋30秒超時接管防 16 人搶發或斷網卡死）！
        const settlingStale =
          this.data.globalCfg.seasonStatus === "settling" &&
          window.PartyDB.serverNowMs - (Number(this.data.globalCfg.settlingAt) || 0) > 30000;
        if (
          curSceneInfo.scene === "viewer" &&
          this.data.globalCfg.seasonStatus !== "settled" &&
          (this.data.globalCfg.seasonStatus !== "settling" || settlingStale) &&
          (this.data.players || []).length > 0 &&
          !this._autoSettling
        ) {
          this._autoSettling = true;
          try {
            const settleRes = await window.PartyEngine.executeFinalSettlement(this.getContext());
            // 僅實際搶到原子鎖執行結算的那 1 台才重撈最新帳本；其餘 15 台由 SSE 自動同步，省下 15 倍全帳本流量！
            if (settleRes?.settled) {
              const [freshCfg, freshLedger, freshBadges] = await Promise.all([
                window.PartyDB.select("config", ""),
                window.PartyDB.select("ledger", "order=created_at.desc"),
                window.PartyDB.select("badges_awarded", "order=created_at.desc"),
              ]);
              const fMap = {};
              (freshCfg || []).forEach((r) => (fMap[r.key] = r.value));
              this.data.globalCfg = { ...CFG.DEFAULTS, ...(fMap.global || {}) };
              this.data.ledger = freshLedger || [];
              this.data.badgesAwarded = freshBadges || [];
            }
          } finally {
            this._autoSettling = false;
          }
        }

        // 若目前場景已進入正式活動（非 pre_event 開賽前準備），原子補發報到積分、今日任務與秘密大腿（防 19:00 16 人搶寫＋絕不重洗既有玩家大腿！）
        const isLiveEvent =
          curSceneInfo.scene !== "pre_event" &&
          curSceneInfo.scene !== "pre_checkin" &&
          curSceneInfo.scene !== "viewer";

        if (isLiveEvent && (this.data.players || []).length > 0 && !this._ensuringActive) {
          this._ensuringActive = true;
          try {
            let changed = false;
            const dayKey = this.getEffectiveDayKey();
            const initPts = Number(this.data.globalCfg.initialPoints ?? 100);
            const existingInitIds = new Set(
              (this.data.ledger || [])
                .filter((l) => String(l.id || "").startsWith("init_300_"))
                .map((l) => l.id)
            );
            const existingMissionIds = new Set((this.data.missions || []).map((m) => m.id));

            // 1. 初始積分與今日任務：一般手機只補齊自己的帳號，未登入畫面絕不代寫他人資料（防刪帳期間重建孤兒列），僅已解鎖 GM 可補齊全場缺漏
            const myIdForInit = getSavedPlayerId();
            const playersToInit = this.isGmUnlocked
              ? this.data.players
              : myIdForInit
              ? this.data.players.filter((p) => p.id === myIdForInit)
              : [];
            for (const p of playersToInit) {
              if (!existingInitIds.has(`init_300_${p.id}`)) {
                await window.PartyDB.upsert(
                  "ledger",
                  [
                    {
                      id: `init_300_${p.id}`,
                      player_id: p.id,
                      delta: initPts,
                      category: "initial",
                      reason: `🎉 《${this.data.globalCfg.eventTitle || "跨年英雄紀元"}》報到紀念榮譽分`,
                      day_key: dayKey,
                    },
                  ],
                  { ignoreDuplicates: true }
                );
                changed = true;
              }
              const mid = `${p.id}_${dayKey}`;
              if (!existingMissionIds.has(mid)) {
                const completedCardIds = (this.data.claims || [])
                  .filter(
                    (c) =>
                      c.applicant_id === p.id &&
                      c.claim_type === "hidden_mission" &&
                      c.mission_card_id &&
                      c.status !== "rejected"
                  )
                  .map((c) => c.mission_card_id);
                const cards = window.PartyEngine.drawMissionCards(
                  this.data.questionBanks,
                  completedCardIds,
                  3
                );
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
                changed = true;
              }
            }

            // 2. 秘密大腿配對（3 態 CAS 鎖 idle -> assigning -> done 防 19:00 16 人搶寫破壞雙環平衡 ＋ 遲到者獨立補抽絕不動既有玩家大腿！）
            const needThighWork =
              this.data.players.length >= 2 &&
              (this.data.players.some((p) => !p.thigh_id) ||
                (this.data.players.length >= 3 &&
                  this.data.players.some((p) => p.thigh_id && !p.second_thigh_id)));

            if (needThighWork) {
              const nowSrvMs = window.PartyDB.serverNowMs;
              const initState =
                this.data.globalCfg.thighsInitState ||
                (this.data.globalCfg.thighsInitialized ? "done" : "idle");
              const initStale =
                initState === "assigning" &&
                nowSrvMs - (Number(this.data.globalCfg.thighsInitAt) || 0) > 30000;
              const anyAlreadyHasThigh = this.data.players.some((p) => Boolean(p.thigh_id));

              if ((initState === "idle" || initStale) && !anyAlreadyHasThigh) {
                const claimTx = await window.PartyDB.transactRow("config", "global", (cur) => {
                  const curVal = (cur && cur.value) || this.data.globalCfg || CFG.DEFAULTS;
                  const curSt = curVal.thighsInitState || (curVal.thighsInitialized ? "done" : "idle");
                  if (curSt === "done" || curVal.thighsInitialized) return undefined;
                  if (curSt === "assigning" && nowSrvMs - (Number(curVal.thighsInitAt) || 0) <= 30000) {
                    return undefined;
                  }
                  return {
                    key: "global",
                    value: {
                      ...CFG.DEFAULTS,
                      ...curVal,
                      thighsInitState: "assigning",
                      thighsInitAt: nowSrvMs,
                      thighsInitialized: false,
                    },
                  };
                });
                if (claimTx.committed) {
                  let assignedDone = false;
                  try {
                    const freshPs =
                      (await window.PartyDB.select("players", "order=joined_at.asc", {
                        forceNetwork: true,
                      }).catch(() => null)) || this.data.players;
                    if (freshPs.length >= 2 && !freshPs.some((p) => Boolean(p.thigh_id))) {
                      const pairs = window.PartyEngine.generateBalancedThighPairs(
                        freshPs.map((p) => p.id)
                      );
                      await Promise.all(
                        freshPs.map((p) => {
                          const pr = pairs[p.id] || { thigh_id: null, second_thigh_id: null };
                          return window.PartyDB.transactRow("players", p.id, (cur) => {
                            if (!cur || cur.thigh_id) return undefined;
                            cur.thigh_id = pr.thigh_id;
                            cur.second_thigh_id = pr.second_thigh_id;
                            return cur;
                          });
                        })
                      );
                      assignedDone = true;
                      changed = true;
                    } else if (freshPs.some((p) => Boolean(p.thigh_id))) {
                      assignedDone = true;
                    }
                  } finally {
                    await window.PartyDB.transactRow("config", "global", (cur) => {
                      const curVal = (cur && cur.value) || this.data.globalCfg || CFG.DEFAULTS;
                      return {
                        key: "global",
                        value: {
                          ...CFG.DEFAULTS,
                          ...curVal,
                          thighsInitState: assignedDone ? "done" : "idle",
                          thighsInitialized: assignedDone ? true : Boolean(curVal.thighsInitialized),
                          thighsInitAt: 0,
                        },
                      };
                    }).catch(() => {});
                  }
                }
              } else if (initState === "done" || (anyAlreadyHasThigh && (initState !== "assigning" || initStale))) {
                // 一般非 GM 手機先以本地狀態確認「自己」是否真的缺大腿，避免 15 支手機因單一遲到者而每次 SSE 都重抓整張 players（含頭貼）！
                const localMe = myIdForInit
                  ? (this.data.players || []).find((p) => p.id === myIdForInit)
                  : null;
                const localMeNeedsThigh = Boolean(
                  localMe &&
                    (!localMe.thigh_id ||
                      (this.data.players.length >= 3 && localMe.thigh_id && !localMe.second_thigh_id))
                );
                if (this.isGmUnlocked || initStale || localMeNeedsThigh) {
                  // 嚴禁在 initState === "assigning" 未逾時時闖入遲到分支！僅在初次雙環已完成（或逾時崩潰殘留）後才替遲到者獨立補抽
                  const freshPs =
                    (await window.PartyDB.select("players", "order=joined_at.asc", {
                      forceNetwork: true,
                    }).catch(() => null)) || this.data.players;
                  const targets = freshPs.filter(
                    (p) =>
                      !p.thigh_id || (freshPs.length >= 3 && p.thigh_id && !p.second_thigh_id)
                  );
                  // 一般非 GM 手機只補抽自己的帳號（避免 16 支手機同時搶補第 17 位遲到者）；GM 或逾時自癒才補齊全體缺漏
                  const myFirstTargets =
                    myIdForInit && !this.isGmUnlocked && !initStale
                      ? targets.filter((p) => p.id === myIdForInit)
                      : targets;
                  for (const p of myFirstTargets) {
                    const pr = window.PartyEngine.assignSingleLatecomerThighs(
                      p.id,
                      freshPs,
                      p.thigh_id || null
                    );
                    const txP = await window.PartyDB.transactRow("players", p.id, (cur) => {
                      if (!cur) return undefined;
                      let dirty = false;
                      if (!cur.thigh_id && pr.thigh_id) {
                        const candidate =
                          pr.thigh_id !== cur.second_thigh_id ? pr.thigh_id : pr.second_thigh_id;
                        if (candidate && candidate !== cur.second_thigh_id) {
                          cur.thigh_id = candidate;
                          dirty = true;
                        }
                      }
                      if (!cur.second_thigh_id && pr.second_thigh_id && pr.second_thigh_id !== cur.thigh_id) {
                        cur.second_thigh_id = pr.second_thigh_id;
                        dirty = true;
                      }
                      return dirty ? cur : undefined;
                    });
                    if (txP.committed && txP.snapshot) {
                      const idx = freshPs.findIndex((x) => x.id === p.id);
                      if (idx >= 0) freshPs[idx] = txP.snapshot;
                      changed = true;
                    }
                  }
                  if (initStale) {
                    await window.PartyDB.transactRow("config", "global", (cur) => {
                      const curVal = (cur && cur.value) || this.data.globalCfg || CFG.DEFAULTS;
                      return {
                        key: "global",
                        value: {
                          ...CFG.DEFAULTS,
                          ...curVal,
                          thighsInitState: "done",
                          thighsInitialized: true,
                          thighsInitAt: 0,
                        },
                      };
                    }).catch(() => {});
                    changed = true;
                  }
                }
              }
            }

            if (changed) {
              // 剛寫入的任務／報到分／大腿皆已即時回寫本地快取，直接讀快取同步 state 免重複下載 4 整張表省流量！
              const [freshCfg, freshPlayers, freshLedger, freshMissions] = await Promise.all([
                window.PartyDB.select("config", ""),
                window.PartyDB.select("players", "order=joined_at.asc"),
                window.PartyDB.select("ledger", "order=created_at.desc"),
                window.PartyDB.select("missions", ""),
              ]);
              const fCfgMap = {};
              (freshCfg || []).forEach((r) => (fCfgMap[r.key] = r.value));
              if (fCfgMap.global) {
                this.data.globalCfg = { ...CFG.DEFAULTS, ...fCfgMap.global };
              }
              this.data.players = freshPlayers || [];
              this.data.ledger = freshLedger || [];
              this.data.missions = freshMissions || [];
            }
          } finally {
            this._ensuringActive = false;
          }
        }

        // ☀️ 自動檢查每日早上 08:00 跨日刷新（雙向與模擬時間對齊 activeDayKey，自動重置每日參賽/預測/互助/早起額度 + 發新任務）
        const myId = getSavedPlayerId();
        if (
          myId &&
          isLiveEvent &&
          this.data.globalCfg.seasonStatus !== "settled" &&
          this.data.globalCfg.seasonStatus !== "settling" &&
          !this.data.globalCfg.manualDayOverride &&
          !this._advancingDay
        ) {
          const natDay = window.PartyEngine.computeNaturalPartyDayKey(
            effNowMs,
            this.data.schedule,
            this.data.globalCfg
          );
          const curDay = this.data.globalCfg.activeDayKey || natDay;
          if (natDay !== curDay) {
            this._advancingDay = true;
            try {
              await window.PartyEngine.executeDailyMorningRefresh(natDay, this.data, {
                manual: false,
                forceSyncDay: true,
              });
              const [freshCfg, freshLedger, freshMissions] = await Promise.all([
                window.PartyDB.select("config"),
                window.PartyDB.select("ledger", "order=created_at.desc"),
                window.PartyDB.select("missions"),
              ]);
              const freshMap = {};
              (freshCfg || []).forEach((r) => (freshMap[r.key] = r.value));
              this.data.globalCfg = { ...CFG.DEFAULTS, ...(freshMap.global || {}) };
              this.data.ledger = freshLedger || [];
              this.data.missions = freshMissions || [];
            } finally {
              this._advancingDay = false;
            }
          }
        }

        // 自動檢查即時里程碑徽章，若有新解鎖立即重抓最新存摺與徽章確保零延遲顯示
        if (myId && isLiveEvent && this.data.globalCfg.seasonStatus !== "settled" && this.data.globalCfg.seasonStatus !== "settling") {
          const newlyAwarded = await window.PartyEngine.evaluateRealtimeAutoBadges(
            this.data,
            this.getEffectiveDayKey()
          );
          if (newlyAwarded) {
            const [freshLedger, freshBadges] = await Promise.all([
              window.PartyDB.select("ledger", "order=created_at.desc"),
              window.PartyDB.select("badges_awarded", "order=created_at.desc"),
            ]);
            this.data.ledger = freshLedger || [];
            this.data.badgesAwarded = freshBadges || [];
          }
        }

        // 背景同步若使用者正在輸入表單文字框，暫緩整頁重繪以免收起手機鍵盤！
        // 但若焦點在對戰室內的回合輸入框（如 #bomb-val-...），絕不阻擋回合刷新以免卡死畫面！
        const activeEl = document.activeElement;
        const inRoomInput = Boolean(activeEl && activeEl.closest && activeEl.closest("#game-room-overlay"));
        const isTyping = isBackground && !inRoomInput && this.isFormTypingEl(activeEl);
        this.dbConnectError = "";
        if (!myId && isBackground) {
          const nextRosterSig = (this.data.players || []).map((p) => `${p.id}:${p.name}`).join("|");
          if (this._lastLoginRosterSig === nextRosterSig) {
            return;
          }
          this._lastLoginRosterSig = nextRosterSig;
          if (isTyping) return;
        }
        if (isTyping) {
          // 正在打字：先暫緩重繪。離開輸入框時延遲檢查；若切去下一格輸入框，將 blur 監聽無縫接棒至新欄位，確保所有輸入結束後不漏重繪！
          this.deferRenderUntilBlur(activeEl);
        } else {
          this._renderPendingAfterTyping = false;
          this.render();
        }
      } catch (err) {
        console.error("refreshAll error:", err);
        this.dbConnectError = String(err?.message || err || "連線失敗");
        if (isFirst) this.render();
      } finally {
        this._fetching = false;
        if (this._pendingRefresh) {
          const bg = Boolean(this._pendingBg);
          const wasFirst = Boolean(this._pendingFirst);
          const waiters = this._pendingWaiters ? [...this._pendingWaiters] : [];
          this._pendingWaiters = [];
          this._pendingRefresh = false;
          this._pendingBg = true;
          this._pendingFirst = false;
          await this.refreshAll({ isFirst: wasFirst, background: bg });
          waiters.forEach((fn) => fn());
        } else if (this._pendingWaiters && this._pendingWaiters.length > 0) {
          const waiters = [...this._pendingWaiters];
          this._pendingWaiters = [];
          waiters.forEach((fn) => fn());
        }
      }
    },

    // ==================== 🎆／⚡ 每回合、每題、每關勝負即時彈窗（不必等整場結束！） ====================
    showRoundFx({ kind = "win", icon = "🎆", title = "", detail = "", ms = 1700 } = {}) {
      const el = document.getElementById("result-splash");
      const card = document.getElementById("result-splash-card");
      if (!el || !card) return;
      if (!el.classList.contains("hidden") && this._splashKind === "final") return;
      this._splashKind = "round";
      const border = kind === "win" ? "#fbbf24" : kind === "lose" ? "#38bdf8" : "#94a3b8";
      card.style.borderColor = border;
      card.classList.remove("fx-win", "fx-lose", "fx-neutral");
      card.classList.add(kind === "win" ? "fx-win" : kind === "lose" ? "fx-lose" : "fx-neutral");
      card.innerHTML = `
        <div style="cursor:pointer;" onclick="PartyApp.closeResultSplash()">
          <div class="round-fx-icon">${icon}</div>
          <h3 class="round-fx-title">${esc(title)}</h3>
          ${detail ? `<div class="round-fx-detail">${esc(detail)}</div>` : ""}
          <div class="muted-xs" style="margin-top:8px;">點一下關閉</div>
          <div class="result-splash-bar" style="animation-duration:${ms}ms;"></div>
        </div>
      `;
      el.classList.remove("hidden");
      if (kind === "win") {
        window.PartyFX.playTone("win");
        window.PartyFX.haptic("heavy");
        window.PartyFX.launchFireworksShow({ celebration: false, durationMs: Math.max(1500, ms) });
      } else if (kind === "lose") {
        window.PartyFX.playTone("thunder");
        window.PartyFX.haptic("heavy");
        window.PartyFX.launchLightningShow({ durationMs: Math.max(1300, ms - 200) });
      } else {
        window.PartyFX.playTone("bell");
        window.PartyFX.haptic("medium");
      }
      clearTimeout(this._resultSplashTimer);
      this._resultSplashTimer = setTimeout(() => this.closeResultSplash(), ms);
    },

    detectRoundResultFx(myId) {
      if (!myId) return;
      this._roundFxSeen = this._roundFxSeen || new Set();
      const ledgerIds = new Set((this.data.ledger || []).map((l) => l.id));
      const ledgerById = {};
      (this.data.ledger || []).forEach((l) => (ledgerById[l.id] = l));
      const events = [];

      // A. 自由賽桌小遊戲每回合結果（參賽選手、場邊應援觀眾與正在房內觀戰者同步看到！）
      for (const t of this.data.tables || []) {
        if (t.status !== "playing") continue;
        const meP = (t.participants || []).find((p) => p.id === myId && !p.forfeited);
        const amWatching = window.PartyGamesUI?.activeRoomTableId === t.id;
        const myCheer = (this.data.cheers || []).find(
          (c) => c.table_id === t.id && c.supporter_id === myId
        );
        if (!meP && !amWatching && !myCheer) continue;
        const gs = t.game_state || {};
        if (t.game_type === "rps_king" && gs.lastRound && gs.lastRound.seq) {
          const w = gs.lastRound.winnerId;
          const pName = (t.participants || []).find((p) => p.id === w)?.name || "";
          events.push({
            key: `${t.id}_rps_${gs.lastRound.seq}`,
            kind: !w ? "neutral" : meP ? (w === myId ? "win" : "lose") : "neutral",
            icon: !w ? "🤝" : !meP ? "✊" : w === myId ? "🎆" : "⚡",
            title: !w
              ? "平手！再出一拳"
              : meP
              ? w === myId
                ? "這拳你贏了！"
                : "這拳輸了…"
              : `本拳由 ${pName} 拿下！`,
            detail: gs.lastRound.msg || "",
            ms: 1500,
          });
        } else if (t.game_type === "quick_draw" && gs.lastRound && gs.lastRound.seq) {
          const w = gs.lastRound.winnerId;
          events.push({
            key: `${t.id}_qd_${gs.lastRound.seq}`,
            kind: !w ? "neutral" : meP ? (w === myId ? "win" : "lose") : "neutral",
            icon: !w ? "⚡" : meP && w === myId ? "🎆" : "⚡",
            title: !w
              ? "本把重賽！"
              : meP
              ? w === myId
                ? "這把你最快！拿下 1 勝"
                : "對手先搶下 1 勝！"
              : "本把毫秒勝負揭曉！",
            detail: gs.lastRound.msg || "",
            ms: 1650,
          });
        } else if (t.game_type === "soul_sync_2v2" && gs.lastQResult) {
          const hit = meP
            ? meP.team === "team_B"
              ? gs.lastQResult.hitB
              : gs.lastQResult.hitA
            : gs.lastQResult.hitA || gs.lastQResult.hitB;
          events.push({
            key: `${t.id}_ss_${gs.lastQResult.qIdx}`,
            kind: meP ? (hit ? "win" : "lose") : "neutral",
            icon: hit ? "💞" : "⚡",
            title: meP
              ? hit
                ? `第 ${gs.lastQResult.qIdx + 1} 題默契命中！`
                : `第 ${gs.lastQResult.qIdx + 1} 題沒對上…`
              : `第 ${gs.lastQResult.qIdx + 1} 題開牌！`,
            detail:
              gs.lastQResult.summaryTxt ||
              `🅰️ ${(gs.scores || {}).team_A || 0} 題${(t.participants || []).length > 2 ? ` vs 🅱️ ${(gs.scores || {}).team_B || 0} 題` : ""}`,
            ms: 1600,
          });
        } else if (t.game_type === "number_bomb" && gs.lastBoom && gs.lastBoom.seq) {
          const isMe = gs.lastBoom.id === myId;
          events.push({
            key: `${t.id}_bomb_${gs.lastBoom.seq}`,
            kind: meP ? (isMe ? "lose" : "win") : "neutral",
            icon: isMe ? "💥" : "🎆",
            title: meP ? (isMe ? "踩中炸彈淘汰！" : "有人踩雷，你安全存活！") : "炸彈引爆啦！",
            detail: gs.lastLog || "",
            ms: 1700,
          });
        } else if (
          t.game_type === "five_seconds" &&
          gs.lastJudge &&
          (gs.lastJudge.playerId === myId || !meP)
        ) {
          events.push({
            key: `${t.id}_fs_${gs.lastJudge.turn}`,
            kind: meP ? (gs.lastJudge.passed ? "win" : "lose") : "neutral",
            icon: gs.lastJudge.passed ? "🎆" : "⚡",
            title: meP
              ? gs.lastJudge.passed
                ? "成功講滿 3 個！+1 分"
                : "挑戰失敗，這輪 0 分"
              : gs.lastJudge.summary || "本輪判定完成",
            detail: meP ? gs.lastJudge.summary || "" : "",
            ms: 1500,
          });
        }
      }

      // B. 主題遊戲每題／每關開獎（直接從原子提交之 theme_sessions.state 判定勝負得分，杜絕 ledger SSE 晚 150ms 到達導致誤播落敗雷擊！）
      for (const s of this.data.themeSessions || []) {
        const st = s.state || {};
        if (!(s.participants || []).includes(myId)) {
          // 預先把尚未加入前就已經開獎／結算的舊關卡記進 _roundFxSeen，避免遲到者剛進房立刻被補發舊關卡假煙火或落敗雷擊！
          if (s.theme_type === "share_2026_2027" && st.revealed && st.items) {
            this._roundFxSeen.add(`${s.id}_share_${st.year}_${st.idx || 0}`);
          } else if (s.theme_type === "poll_minority" && st.revealed) {
            this._roundFxSeen.add(`${s.id}_poll_${st.roundSeq || 0}`);
          } else if (s.theme_type === "wavelength" && st.revealed) {
            this._roundFxSeen.add(`${s.id}_wl_${st.roundSeq || 1}`);
          } else if (s.theme_type === "undercover" && st.gameOver && st.gameSeq) {
            this._roundFxSeen.add(`${s.id}_uc_${st.gameSeq}`);
          } else if (s.theme_type === "physical_6stages" && st.stageWinners) {
            Object.entries(st.stageWinners)
              .filter(([, col]) => col === "red" || col === "blue")
              .forEach(([no]) => this._roundFxSeen.add(`${s.id}_phys_${no}`));
          } else if (s.theme_type === "find_figurine" && st.half === 3) {
            this._roundFxSeen.add(`${s.id}_fig_end`);
          }
          continue;
        }
        if (s.theme_type === "share_2026_2027" && st.revealed && st.items) {
          const stepKey = `${st.year}_${st.idx || 0}`;
          const owner = (st.items[st.idx || 0] || {}).ownerId;
          const histEntry = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
            (h) => h.stepKey === stepKey
          );
          const histGuess = histEntry && Array.isArray(histEntry.guesses)
            ? histEntry.guesses.find((g) => g.playerId === myId)
            : null;
          const gain =
            owner === myId
              ? 15
              : histGuess
              ? Number(histGuess.pts || 0)
              : Number(ledgerById[`share_guess_${s.id}_${stepKey}_${myId}`]?.delta || 0);
          events.push({
            key: `${s.id}_share_${stepKey}`,
            kind: gain > 0 ? "win" : "lose",
            icon: gain > 0 ? "🎆" : "⚡",
            title: owner === myId ? "你的故事揭曉！分享獎 +15 PT" : gain > 0 ? `猜中了！+${gain} PT` : "這題沒猜中…",
            detail: "",
            ms: 2600,
          });
        } else if (s.theme_type === "poll_minority" && st.revealed) {
          const stepKey = `poll_${st.roundSeq || 0}`;
          const histEntry = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
            (h) => h.stepKey === stepKey
          );
          const hit = histEntry
            ? (Array.isArray(histEntry.hitPlayerIds) ? histEntry.hitPlayerIds : []).includes(myId)
            : ledgerIds.has(`poll_hit_${s.id}_${stepKey}_${myId}`);
          events.push({
            key: `${s.id}_${stepKey}`,
            kind: hit ? "win" : "lose",
            icon: hit ? "🎆" : "⚡",
            title: hit ? "命中全場最高票！+15 PT" : "沒投中最高票…",
            detail: "",
            ms: 2600,
          });
        } else if (s.theme_type === "wavelength" && st.revealed) {
          const stepKey = `wl_${st.roundSeq || 1}`;
          const histEntry = (Array.isArray(st.roundHistory) ? st.roundHistory : []).find(
            (h) => h.stepKey === stepKey
          );
          let gain = 0;
          if (histEntry) {
            if (histEntry.presenterId === myId) {
              gain = Number(histEntry.hostBonus || 0);
            } else if (Array.isArray(histEntry.guesses)) {
              gain = Number(histEntry.guesses.find((g) => g.playerId === myId)?.pts || 0);
            }
          } else {
            gain =
              Number(ledgerById[`wl_guess_${s.id}_${stepKey}_${myId}`]?.delta || 0) +
              Number(ledgerById[`wl_host_${s.id}_${stepKey}_${myId}`]?.delta || 0);
          }
          events.push({
            key: `${s.id}_${stepKey}`,
            kind: gain > 0 ? "win" : "lose",
            icon: gain > 0 ? "🎯" : "⚡",
            title: gain > 0 ? `頻率對上了！+${gain} PT` : "差太遠了，這輪 0 分",
            detail: `靶心正解：${st.target}`,
            ms: 2600,
          });
        } else if (s.theme_type === "undercover" && st.gameOver && st.gameSeq) {
          if (!st.roles || !st.roles[myId]) continue;
          const myRole = st.roles[myId]?.type;
          const gh = (Array.isArray(st.gameHistory) ? st.gameHistory : []).find(
            (g) => g.gameSeq === st.gameSeq
          );
          if (gh?.abortedByDelete) {
            events.push({
              key: `${s.id}_uc_${st.gameSeq}`,
              kind: "neutral",
              icon: "🛑",
              title: "本局因玩家離場中止（不計分）",
              detail: st.lastResultMsg || "請 Host 開啟新一局",
              ms: 2600,
            });
            continue;
          }
          const aliveList = gh?.aliveIds || st.aliveIds || [];
          const isAlive = aliveList.includes(myId);
          let sideGain = Number(ledgerById[`uc_end_${s.id}_${st.gameSeq}_${myId}`]?.delta || 0);
          if (gh?.outcome === "civilian_win" && myRole === "civilian") {
            sideGain = isAlive ? 40 : 20;
          } else if (gh?.outcome === "spy_win" && (myRole === "spy" || myRole === "blank")) {
            sideGain = myRole === "blank" ? (isAlive ? 90 : 30) : isAlive ? 70 : 35;
          }
          const snipeGain =
            myRole === "civilian"
              ? (Array.isArray(st.pendingSnipes) ? st.pendingSnipes : []).filter(
                  (sn) => sn.voterId === myId
                ).length * 5
              : 0;
          const totalGain = sideGain + snipeGain;
          events.push({
            key: `${s.id}_uc_${st.gameSeq}`,
            kind: sideGain > 0 ? "win" : "lose",
            icon: sideGain > 0 ? "🎆" : "⚡",
            title:
              sideGain > 0
                ? `你的陣營獲勝！+${totalGain} PT${snipeGain > 0 ? `（含識破 +${snipeGain}）` : ""}`
                : snipeGain > 0
                ? `你的陣營落敗…（識破內鬼 +${snipeGain} PT）`
                : "你的陣營落敗…",
            detail: st.lastResultMsg || "",
            ms: 2800,
          });
        } else if (s.theme_type === "physical_6stages" && st.redTeam) {
          const myColor = (st.redTeam || []).includes(myId) ? "red" : (st.blueTeam || []).includes(myId) ? "blue" : "";
          if (!myColor) continue;
          // 過濾 Firebase 整數鍵轉陣列可能出現的 0:null，避免幽靈第 0 關與跳關吃彈窗！
          Object.entries(st.stageWinners || {})
            .filter(([, col]) => col === "red" || col === "blue")
            .forEach(([no, col]) => {
              events.push({
                key: `${s.id}_phys_${no}`,
                kind: col === myColor ? "win" : "lose",
                icon: col === myColor ? "🏆" : "⚡",
                title: col === myColor ? `第 ${no} 關獲勝！全隊 +30 PT` : `第 ${no} 關落敗…`,
                detail: col === "red" ? "🔴 紅隊拿下本關" : "🔵 藍隊拿下本關",
                ms: 2600,
              });
            });
        } else if (s.theme_type === "find_figurine" && st.half === 3) {
          const inA = (st.teamA || []).includes(myId);
          const inB = (st.teamB || []).includes(myId);
          if (!inA && !inB) continue;
          let isWinner = false;
          if (st.resA && st.resB) {
            const bothZero = (st.resA.found || 0) === 0 && (st.resB.found || 0) === 0;
            const isExactTie =
              !bothZero &&
              st.resA.found === st.resB.found &&
              st.resA.elapsedMs === st.resB.elapsedMs;
            const aWin =
              !bothZero &&
              (st.resA.found > st.resB.found ||
                (st.resA.found === st.resB.found && st.resA.elapsedMs < st.resB.elapsedMs));
            isWinner = !bothZero && (isExactTie || (aWin && inA) || (!aWin && inB));
          } else {
            const won = Boolean(ledgerById[`fig_win_${s.id}_${myId}`]);
            const partOnly = Boolean(ledgerById[`fig_part_${s.id}_${myId}`]);
            const fallbackWin =
              !won &&
              !partOnly &&
              Boolean(
                st.winnerBanner &&
                  ((st.winnerBanner.includes("A 隊") && inA) ||
                    (st.winnerBanner.includes("B 隊") && inB) ||
                    st.winnerBanner.includes("平手") ||
                    st.winnerBanner.includes("並列第 1"))
              );
            isWinner = won || fallbackWin;
          }
          events.push({
            key: `${s.id}_fig_end`,
            kind: isWinner ? "win" : "lose",
            icon: isWinner ? "🔍" : "⚡",
            title: isWinner ? "你的隊伍獲勝！+100 PT" : "完賽！參與獎 +40 PT",
            detail: st.winnerBanner || "",
            ms: 2800,
          });
        }
      }

      if (!this._roundFxPrimed) {
        events.forEach((e) => this._roundFxSeen.add(e.key));
        this._roundFxPrimed = true;
        return;
      }
      const fresh = events.filter((e) => !this._roundFxSeen.has(e.key));
      fresh.forEach((e) => this._roundFxSeen.add(e.key));
      if (fresh.length > 0) this.showRoundFx(fresh[fresh.length - 1]);
    },

    detectRealtimeNotifications() {
      const myId = getSavedPlayerId();
      if (!myId) return;

      const playerMap = {};
      (this.data.players || []).forEach((p) => (playerMap[p.id] = p));

      // 1. 新賽桌推播提醒（顯示房主名字！）& 桌長催人廣播 & 賽局結束 3 秒勝負開獎彈窗
      for (const t of this.data.tables || []) {
        const hostName =
          playerMap[t.host_id]?.name || t.host_name || t.participants?.[0]?.name || "夥伴";
        if (!this.seenTableIds.has(t.id)) {
          this.seenTableIds.add(t.id);
          if (t.game_state?.lastNudgeAt) {
            this.seenNudgeKeys.add(`${myId}_${t.id}_${t.game_state.lastNudgeAt}`);
          }
          if (t.status === "open" && t.host_id !== myId) {
            window.PartyFX.notify(
              `🔥 房主【${hostName}】開新賽桌囉！`,
              `【${hostName}】正在揪團玩「${t.title}」，點此直接進房參賽或場邊應援！`,
              { action: "open_table", tableId: t.id }
            );
            this.toast(`🔥 房主【${hostName}】開桌：【${t.title}】快去參賽或場邊應援！`);
          }
        } else if (t.status === "open" && t.game_state?.lastNudgeAt) {
          const nudgeKey = `${myId}_${t.id}_${t.game_state.lastNudgeAt}`;
          if (!this.seenNudgeKeys.has(nudgeKey)) {
            this.seenNudgeKeys.add(nudgeKey);
            const amIn = (t.participants || []).some((p) => p.id === myId);
            if (t.host_id !== myId && !amIn) {
              const nudger = t.game_state.lastNudgeBy || hostName;
              const gm = CFG.PARTY_GAMES.find((x) => x.id === t.game_type) || CFG.PARTY_GAMES[0];
              const minNeed =
                t.game_type === "soul_sync_2v2" && (t.participants || []).length === 3
                  ? 1
                  : Math.max(0, gm.minPlayers - (t.participants || []).length);
              const needTxt =
                minNeed > 0
                  ? `還差 ${minNeed} 人開局`
                  : `目前 ${(t.participants || []).length}/${gm.maxPlayers} 人即將開戰`;
              window.PartyFX.notify(
                `📢 房主【${nudger}】緊急催人進房！`,
                `【${nudger}】在「${t.title}」呼喚大家加入（${needTxt}），點此直達房間！`,
                { action: "open_table", tableId: t.id }
              );
              this.toast(`📢 房主【${nudger}】催人進房：【${t.title}】（${needTxt}）！`);
            }
          }
        }
        if (t.status === "finished" && !this.shownResultSplashIds.has(t.id)) {
          this.shownResultSplashIds.add(t.id);
          const amParticipant = (t.participants || []).some((p) => p.id === myId);
          const amSupporter = (this.data.cheers || []).some(
            (c) => c.table_id === t.id && c.supporter_id === myId
          );
          const amWatchingRoom = window.PartyGamesUI?.activeRoomTableId === t.id;
          if (amParticipant || amSupporter || amWatchingRoom) {
            this.showTableResultSplash(t);
          }
        }
      }

      // 1b. 主題遊戲新開房推播 ＆ 終局頒獎典禮揭曉第 4 幕放煙火！
      for (const s of this.data.themeSessions || []) {
        if (!this.seenThemeSessionIds.has(s.id)) {
          this.seenThemeSessionIds.add(s.id);
          if (s.status !== "finished" && s.host_id !== myId) {
            const dynList = window.ThemeGamesUI?.getDynamicThemeList
              ? window.ThemeGamesUI.getDynamicThemeList(this.data.globalCfg)
              : window.ThemeGamesUI?.THEME_LIST || [];
            const meta = dynList.find((x) => x.id === s.theme_type);
            window.PartyFX.notify(
              `🎪 主題遊戲【${meta?.name || "團康活動"}】開房囉！`,
              "Host 已開啟主題房間，點此立即前往加入！",
              { action: "open_stage" }
            );
          }
        }
      }

      this.detectRoundResultFx(myId);
      const curCeremonyStage = Number(this.data.globalCfg?.ceremonyStage) || 1;
      if (curCeremonyStage !== this.lastKnownCeremonyStage) {
        const prevStage = this.lastKnownCeremonyStage;
        this.lastKnownCeremonyStage = curCeremonyStage;
        if (curCeremonyStage === 4 && prevStage < 4) {
          window.PartyFX.playTone("win");
          window.PartyFX.haptic("heavy");
          window.PartyFX.launchFireworksShow({ celebration: false, durationMs: 3800 });
        }
      }

      // 2. 有人請我幫忙按見證／當事人認證提醒 ＋ 我申請的任務剛認證通過入帳通知！
      for (const c of this.data.claims || []) {
        const ck = this.claimNotifKey(c);
        if (ck && !this.seenClaimIds.has(ck)) {
          this.seenClaimIds.add(ck);
          const needMe =
            c.status === "pending" &&
            (c.target_id === myId || (c.witness_ids || []).includes(myId));
          if (needMe) {
            const appPlayer = this.data.players.find((p) => p.id === c.applicant_id);
            window.PartyFX.notify(
              "🕵️ 收到好友認證請求！",
              `${appPlayer?.name || "朋友"} 請你幫忙確認「${c.title}」，點此直接幫他認證！`,
              { action: "verify_claim", claimId: c.id, claimKey: ck }
            );
            this.toast(`🕵️ ${appPlayer?.name || "朋友"} 請你確認「${c.title}」！`);
          }
        }
        if (
          c.applicant_id === myId &&
          c.status === "approved" &&
          !this.seenApprovedMyClaimIds.has(c.id)
        ) {
          this.seenApprovedMyClaimIds.add(c.id);
          window.PartyFX.playTone("win");
          window.PartyFX.notify(
            `🎉 認證通過！+${c.points} PT 已入帳！`,
            `你的「${c.title}」已完成見證認證，點此查看入帳與投票明細！`,
            { action: "open_claim_detail", claimId: c.id }
          );
          this.toast(`🎉 恭喜！「${c.title}」認證通過，立即入帳 +${c.points} PT！`);
        }
      }

      this.checkSceneTransitionAndRender(true);
    },

    checkSceneTransitionAndRender(skipRender = false) {
      if (!this.initializedOnce) return;
      const effNow = window.PartyEngine.getEffectiveNowMs(
        this.data.globalCfg,
        window.PartyDB.serverNowMs
      );
      const sc = window.PartyEngine.resolveScene(
        this.data.globalCfg,
        this.data.schedule,
        effNow
      );
      // 跨過早上 08:00 時自動觸發背景刷新以推進 activeDayKey
      if (
        sc.scene !== "pre_event" &&
        sc.scene !== "pre_checkin" &&
        sc.scene !== "viewer" &&
        this.data.globalCfg.seasonStatus !== "settled" &&
        this.data.globalCfg.seasonStatus !== "settling" &&
        !this.data.globalCfg.manualDayOverride &&
        !this._advancingDay
      ) {
        const natDay = window.PartyEngine.computeNaturalPartyDayKey(
          effNow,
          this.data.schedule,
          this.data.globalCfg
        );
        if (natDay !== (this.data.globalCfg.activeDayKey || "2026-12-31")) {
          this.refreshAll({ isFirst: false, background: true });
          return;
        }
      }
      const sceneChanged = Boolean(this.lastKnownScene && sc.scene !== this.lastKnownScene);
      const labelChanged = Boolean(this.lastKnownSceneLabel && sc.label !== this.lastKnownSceneLabel);
      const curSlotId = sc.activeSlot?.id || "";
      const slotChanged = Boolean(this.lastKnownSlotId !== undefined && curSlotId !== this.lastKnownSlotId);
      this.lastKnownSceneLabel = sc.label;
      this.lastKnownSlotId = curSlotId;

      if (sceneChanged) {
        const prev = this.lastKnownScene;
        this.lastKnownScene = sc.scene;
        window.PartyFX.notify("⏰ 活動場景切換！", `目前已進入：${sc.label}`, {
          action: "open_stage",
        });
        this.toast(`⏰ 時段切換：${sc.label}`);
        // 若剛從開賽前進入開賽，或剛進入終局結算，立即觸發 refreshAll 執行自動發分／自動結算！
        if (prev === "pre_event" || prev === "pre_checkin" || sc.scene === "viewer") {
          this.refreshAll({ isFirst: false, background: true });
          return;
        }
      } else if (!this.lastKnownScene) {
        this.lastKnownScene = sc.scene;
      }

      // 只有真正發生排程時段／標題切換（包含連續兩個相同 scene 的不同排程段如 20:30→22:00）才主動重繪整頁！
      if (!skipRender && (sceneChanged || labelChanged || slotChanged)) {
        if (!this.isFormTypingEl(document.activeElement)) {
          this.render();
        } else {
          this.deferRenderUntilBlur(document.activeElement);
        }
      }
    },

    // m: 統一取得與模擬時鐘 100% 同步的活動日（避免任務日期、遊戲額度日期與模擬時鐘不一致！）
    getEffectiveDayKey(ctx = null) {
      const g = { ...CFG.DEFAULTS, ...(ctx?.globalCfg || this.data.globalCfg || {}) };
      if (g.manualDayOverride && g.activeDayKey) return g.activeDayKey;
      const effNow = window.PartyEngine.getEffectiveNowMs(g, window.PartyDB.serverNowMs);
      const sched = ctx?.schedule || this.data.schedule;
      return window.PartyEngine.computeNaturalPartyDayKey(effNow, sched, g) || g.activeDayKey || "2026-12-31";
    },

    getContext() {
      const myId = getSavedPlayerId();
      const me = (this.data.players || []).find((p) => p.id === myId) || null;
      const effNow = window.PartyEngine.getEffectiveNowMs(
        this.data.globalCfg,
        window.PartyDB.serverNowMs
      );
      const sceneInfo = window.PartyEngine.resolveScene(
        this.data.globalCfg,
        this.data.schedule,
        effNow
      );
      const scoreboard = window.PartyEngine.computeScoreboard(
        this.data.players,
        this.data.ledger,
        this.data.tables,
        this.data.claims,
        this.data.claimApprovals
      );
      return {
        ...this.data,
        me,
        isGmUnlocked: this.isGmUnlocked,
        sceneInfo,
        scoreboard,
      };
    },

    // ==================== 畫面主渲染（自動記憶展開的手風琴、勾選框與尚未送出的輸入草稿！） ====================
    render() {
      const root = document.getElementById("app-root");
      if (!root) return;

      // 保存目前頁面捲軸位置、內部清單捲軸、展開的 <details>、勾選框與尚未送出的欄位 (dirty inputs)
      const prevWinY = window.scrollY;
      // 記住所有可捲動區塊（含 GM 題庫清單 .bank-list、左右滑動的分類選單 .gm-nav）的上下與左右捲軸位置
      const SCROLL_KEEP_SELECTOR = ".create-game-list, .bank-list, .gm-nav, [data-scroll-key]";
      const scrollKeyOf = (el, idx) => el.dataset.scrollKey || `${el.className.split(" ")[0]}#${idx}`;
      const savedListScrolls = {};
      root.querySelectorAll(SCROLL_KEEP_SELECTOR).forEach((el, idx) => {
        if (el.scrollTop || el.scrollLeft) {
          savedListScrolls[scrollKeyOf(el, idx)] = [el.scrollTop, el.scrollLeft];
        }
      });
      const savedDrafts = {};
      const savedChecks = {};
      root.querySelectorAll("input[id], textarea[id], select[id]").forEach((el) => {
        if (el.type === "file" || el.type === "radio") return;
        if (el.type === "checkbox") {
          if (el.dataset.dirty === "1") {
            savedChecks[el.id] = Boolean(el.checked);
          }
          return;
        }
        if (el.dataset.dirty === "1" || el === document.activeElement) {
          savedDrafts[el.id] = el.value;
        }
      });
      const detailsStateMap = {};
      root.querySelectorAll("details").forEach((d, idx) => {
        detailsStateMap[d.dataset.detailKey || `idx:${idx}`] = Boolean(d.open);
      });

      const ctx = this.getContext();

      if (!ctx.me) {
        const curNameEl = document.getElementById("login-name");
        const curPinEl = document.getElementById("login-pin");
        const activeLoginId = document.activeElement?.id || "";
        if (curNameEl) this.loginDraftName = curNameEl.value;
        if (curPinEl) this.loginDraftPin = curPinEl.value;

        this._lastLoginRosterSig = (ctx.players || []).map((p) => `${p.id}:${p.name}`).join("|");
        if (window.PartyGamesUI && window.PartyGamesUI.syncRoomOverlay) {
          window.PartyGamesUI.syncRoomOverlay(ctx);
        }
        root.innerHTML = this.renderOnboarding(ctx);
        this._lastMainHtml = "";

        const nextNameEl = document.getElementById("login-name");
        const nextPinEl = document.getElementById("login-pin");
        if (nextNameEl && this.loginDraftName) {
          nextNameEl.value = this.loginDraftName;
          nextNameEl.dataset.dirty = "1";
        }
        if (nextPinEl && this.loginDraftPin) {
          nextPinEl.value = this.loginDraftPin;
          nextPinEl.dataset.dirty = "1";
        }
        root.querySelectorAll("details").forEach((d, idx) => {
          const k = d.dataset.detailKey || `idx:${idx}`;
          if (Object.prototype.hasOwnProperty.call(detailsStateMap, k)) {
            d.open = detailsStateMap[k];
          }
        });
        if (activeLoginId) {
          document.getElementById(activeLoginId)?.focus();
        }
        return;
      }

      if (!this.isGmUnlocked && this.tab === "gm") {
        this.tab = "stage";
      }

      const gTop = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
      const evTitle = gTop.eventTitle || "跨年英雄紀元";
      const isPreEvent =
        ctx.sceneInfo.scene === "pre_event" || ctx.sceneInfo.scene === "pre_checkin";
      const isSeasonLocked =
        ctx.sceneInfo.scene === "viewer" ||
        gTop.seasonStatus === "settled" ||
        gTop.seasonStatus === "settling";
      const pendingForMe = isPreEvent || isSeasonLocked ? [] : this.getPendingClaimsForMe(ctx);
      const badgeDot = pendingForMe.length > 0 ? `<span class="nav-dot">${pendingForMe.length}</span>` : "";
      const myScore = ctx.scoreboard.byId[ctx.me.id]?.baseScore || 0;
      const myPtBadgeHtml = isPreEvent
        ? ""
        : `<span class="top-my-pt" title="點擊查看個人積分存摺" onclick="PartyApp.switchTab('dashboard')">💰 ${esc(window.PartyEngine.fmtPt(myScore))} PT</span>`;
      const isPartySceneNow =
        ctx.sceneInfo.scene === "party" || ctx.sceneInfo.scene === "happy_hour";
      const myActiveTbl =
        isPartySceneNow && window.PartyGamesUI?.getMyActiveTable
          ? window.PartyGamesUI.getMyActiveTable(ctx.me.id, ctx.tables || [])
          : null;
      const showGlobalReturnBar = Boolean(myActiveTbl && this.tab !== "stage");

      const nextMainHtml = `
        <header class="top-bar">
          <div class="brand-row">
            <span class="brand-logo">🥂 ${esc(evTitle)}</span>
            <div class="top-status-group">
              ${myPtBadgeHtml}
              <span class="scene-indicator sc-${ctx.sceneInfo.scene}">${esc(ctx.sceneInfo.shortLabel || ctx.sceneInfo.label)}</span>
            </div>
          </div>
        </header>

        ${
          showGlobalReturnBar
            ? `<div class="global-return-bar-wrap">
                 <button type="button" class="active-room-return-bar global-return-pill" onclick="PartyGamesUI.openRoomWindow('${escJsAttr(myActiveTbl.id)}')">
                   <span class="global-return-txt">🎮 進行中：【${esc(myActiveTbl.title)}】</span>
                   <span class="global-return-cta">秒回房間 ▸</span>
                 </button>
               </div>`
            : ""
        }

        ${pendingForMe.length > 0 ? this.renderPendingApprovalsBanner(pendingForMe, ctx) : ""}

        <main class="main-container">
          ${
            this.tab === "stage"
              ? this.renderGameStage(ctx)
              : this.tab === "dashboard"
              ? this.renderPersonalDashboard(ctx)
              : window.GMConsole.render(ctx)
          }
        </main>

        <nav class="bottom-nav">
          <button class="nav-item ${this.tab === "stage" ? "active" : ""}" onclick="PartyApp.switchTab('stage')">
            <span class="nav-icon">🎮${badgeDot}</span>
            <span>遊戲舞台</span>
          </button>
          <button class="nav-item ${this.tab === "dashboard" ? "active" : ""}" onclick="PartyApp.switchTab('dashboard')">
            <span class="nav-icon">🏠</span>
            <span>個人主頁</span>
          </button>
          <button class="nav-item ${this.tab === "gm" ? "active" : ""}" onclick="PartyApp.onClickHostTab()">
            <span class="nav-icon">🎛️</span>
            <span>控場</span>
          </button>
        </nav>
      `;

      // ⚡ Dirty-Check：畫面內容完全沒變時跳過整頁 innerHTML 重建（減少頭貼重解碼、避免點擊被吃掉）
      if (this._lastMainHtml === nextMainHtml && this._lastRenderedTab === this.tab && root.firstElementChild) {
        if (this._forceCloseDetailKey) {
          const targetDet = root.querySelector(`details[data-detail-key="${this._forceCloseDetailKey}"]`);
          if (targetDet) targetDet.open = false;
          this._forceCloseDetailKey = "";
        }
        if (window.PartyGamesUI && window.PartyGamesUI.syncRoomOverlay) {
          window.PartyGamesUI.syncRoomOverlay(ctx);
        }
        this.syncKbdOpenState();
        return;
      }
      const activeIdBefore = document.activeElement?.id || "";
      let selStart = null;
      let selEnd = null;
      try {
        if (activeIdBefore && document.activeElement.setSelectionRange) {
          selStart = document.activeElement.selectionStart;
          selEnd = document.activeElement.selectionEnd;
        }
      } catch (_) {}
      this._lastMainHtml = nextMainHtml;
      root.innerHTML = nextMainHtml;

      // 還原使用者剛展開的手風琴（若切換場景則清除舊場景摺疊記憶，讓 Rest 隱藏任務等預設展開生效！）
      const curSceneRendered = ctx.sceneInfo.scene;
      const sameTabAndScene =
        this._lastRenderedTab === this.tab &&
        (this.tab !== "stage" || this._lastRenderedStageScene === curSceneRendered);
      if (this.tab === "stage") this._lastRenderedStageScene = curSceneRendered;
      if (sameTabAndScene) {
        const newDetails = root.querySelectorAll("details");
        newDetails.forEach((d, idx) => {
          const k = d.dataset.detailKey || `idx:${idx}`;
          if (this._forceCloseDetailKey && k === this._forceCloseDetailKey) {
            d.open = false;
            return;
          }
          if (Object.prototype.hasOwnProperty.call(detailsStateMap, k)) {
            d.open = detailsStateMap[k];
          }
        });
        this._forceCloseDetailKey = "";
        root.querySelectorAll(SCROLL_KEEP_SELECTOR).forEach((el, idx) => {
          const saved = savedListScrolls[scrollKeyOf(el, idx)];
          if (saved) {
            el.scrollTop = saved[0];
            el.scrollLeft = saved[1];
          }
        });
        Object.entries(savedDrafts).forEach(([id, val]) => {
          const el = document.getElementById(id);
          if (el) {
            el.value = val;
            el.dataset.dirty = "1";
          }
        });
        Object.entries(savedChecks).forEach(([id, chk]) => {
          const el = document.getElementById(id);
          if (el && el.type === "checkbox") {
            el.checked = chk;
            el.dataset.dirty = "1";
          }
        });
        if (window.scrollY !== prevWinY) {
          window.scrollTo(0, prevWinY);
        }
        if (activeIdBefore) {
          const refocus = document.getElementById(activeIdBefore);
          if (refocus && refocus !== document.activeElement && typeof refocus.focus === "function") {
            try {
              refocus.focus({ preventScroll: true });
              if (selStart !== null && refocus.setSelectionRange) refocus.setSelectionRange(selStart, selEnd);
            } catch (_) {}
          }
        }
      }
      this._lastRenderedTab = this.tab;
      if (window.PartyGamesUI && window.PartyGamesUI.syncRoomOverlay) {
        window.PartyGamesUI.syncRoomOverlay(ctx);
      }
      this.syncKbdOpenState();
    },

    // ==================== 登入／註冊 Onboarding（支援自行上傳照片 + 角色手機綁定鎖！） ====================
    renderOnboarding(ctx) {
      const emojis = CFG.AVATAR_EMOJIS || ["🦊", "🐶", "🐱", "🐼", "🐨", "🐯"];
      const chosenEmoji = this.selectedLoginEmoji || emojis[0];
      const photoUrl = this.pendingLoginAvatarUrl || "";
      const dateRangeStr = window.PartyEngine.getScheduleDateRangeLabel(
        ctx.schedule,
        ctx.globalCfg
      );
      const evTitle = ctx.globalCfg?.eventTitle || "跨年英雄紀元";

      return `
        <div class="onboard-wrap">
          <div class="onboard-card">
            <div class="eyebrow-tag">🎉 ${esc(dateRangeStr)} 團康派對</div>
            <h1 style="font-size:28px;margin:10px 0 4px;">《${esc(evTitle)}》</h1>
            <p class="muted-sm" style="margin-bottom:14px;">
              設定頭貼、暱稱與房間通行碼即可加入（自動記住本機角色）
            </p>

            ${
              this.dbConnectError
                ? `<div class="toast-inline" style="margin-bottom:12px;border-color:rgba(251,113,133,0.55);color:#fda4af;text-align:left;">
                     ⚠️ <b>尚未連上雲端同步服務</b>：請確認行動網路或 Wi-Fi 連線正常後重新整理。
                   </div>`
                : ""
            }

            <div style="text-align:center;margin-bottom:14px;">
              <div class="avatar-upload-ring" onclick="document.getElementById('login-avatar-file').click()" title="點擊上傳照片">
                ${
                  photoUrl
                    ? `<img src="${esc(photoUrl)}" alt="預覽頭貼">`
                    : `<span style="font-size:44px;">${esc(chosenEmoji)}</span>`
                }
              </div>
              <input type="file" id="login-avatar-file" accept="image/*" style="display:none;" onchange="PartyApp.handleLoginAvatarUpload(this)">
              <button type="button" class="btn btn-secondary btn-sm" style="margin-bottom:6px;" onclick="document.getElementById('login-avatar-file').click()">
                📷 ${this.uploadingAvatar ? "正在壓縮上傳中…" : photoUrl ? "更換個人照片大頭貼" : "上傳個人照片 ／ 自拍大頭貼"}
              </button>

              <details style="margin-top:4px;">
                <summary class="muted-xs" style="cursor:pointer;">或點此選擇預設可愛圖示</summary>
                <div class="emoji-picker-grid" style="margin-top:6px;">
                  ${emojis
                    .map(
                      (em) => `<button type="button" class="emoji-pick-btn ${!photoUrl && chosenEmoji === em ? "selected" : ""}" onclick="PartyApp.pickLoginEmoji('${em}')">${em}</button>`
                    )
                    .join("")}
                </div>
              </details>
            </div>

            <div style="text-align:left;display:flex;flex-direction:column;gap:10px;">
              <div>
                <label class="sub-label">英雄暱稱 ID（大家認得出你的名字）</label>
                <input type="text" id="login-name" class="input-dark" maxlength="16" value="${esc(this.loginDraftName || "")}" oninput="PartyApp.loginDraftName=this.value" onchange="PartyApp.loginDraftName=this.value" placeholder="例如：Kerker / 小明">
              </div>
              <div>
                <label class="sub-label">房間通行碼（請輸入主辦人提供的 4 碼通行碼）</label>
                <div style="display:flex;gap:8px;align-items:center;">
                  <input type="${this.showLoginPin ? "text" : "password"}" id="login-pin" class="input-dark" style="flex:1;" maxlength="8" value="${esc(this.loginDraftPin || "")}" oninput="PartyApp.loginDraftPin=this.value" onchange="PartyApp.loginDraftPin=this.value" placeholder="請輸入房間通行碼" onkeydown="if(event.key==='Enter') PartyApp.submitLogin()">
                  <button type="button" class="btn btn-secondary btn-sm" style="flex-shrink:0;padding:10px 12px;" onclick="PartyApp.toggleLoginPinVisibility()">
                    ${this.showLoginPin ? "🙈 隱藏" : "👁️ 顯示"}
                  </button>
                </div>
                <div class="muted-xs" style="margin-top:3px;">※ 此為同房間統一通行碼，並非個人帳號密碼。</div>
              </div>
              <button class="btn btn-gold" style="width:100%;margin-top:6px;padding:13px;font-size:16px;" onclick="PartyApp.submitLogin()">
                🚀 進入《${esc(evTitle)}》！
              </button>
            </div>

            ${
              (ctx.players || []).length > 0
                ? `<div style="margin-top:18px;text-align:left;">
                    <div class="muted-xs" style="margin-bottom:6px;">目前已報到夥伴（${ctx.players.length} 人，同手機誤登出可點名字快速連回）：</div>
                    <div class="part-chips">
                      ${ctx.players
                        .map(
                          (p) => `<span class="part-chip" style="cursor:pointer;" onclick="PartyApp.loginDraftName='${escJsAttr(p.name)}';document.getElementById('login-name').value='${escJsAttr(p.name)}';document.getElementById('login-pin')?.focus()">
                            ${avatarHtml(p, 22)} <span>${esc(p.name)}</span>
                          </span>`
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
          </div>
        </div>
      `;
    },

    syncOnboardingDraftsFromDom() {
      const curN = document.getElementById("login-name");
      const curP = document.getElementById("login-pin");
      if (curN) this.loginDraftName = curN.value;
      if (curP) this.loginDraftPin = curP.value;
    },

    async handleLoginAvatarUpload(inputEl) {
      const file = inputEl && inputEl.files && inputEl.files[0];
      if (!file) return;
      this.syncOnboardingDraftsFromDom();
      this.uploadingAvatar = true;
      this.render();
      try {
        const url = await window.PartyDB.uploadAvatar(file);
        this.pendingLoginAvatarUrl = url;
        window.PartyFX.haptic("medium");
        this.toast("✨ 照片大頭貼已準備就緒！");
      } catch (e) {
        this.toast((e && e.message) || "照片讀取失敗，請換一張試試！");
      } finally {
        if (inputEl) inputEl.value = "";
        this.uploadingAvatar = false;
        this.render();
      }
    },

    pickLoginEmoji(emoji) {
      this.syncOnboardingDraftsFromDom();
      this.selectedLoginEmoji = emoji;
      this.pendingLoginAvatarUrl = "";
      this.render();
    },

    toggleLoginPinVisibility() {
      this.syncOnboardingDraftsFromDom();
      this.showLoginPin = !this.showLoginPin;
      this.render();
    },

    formatShortTime(isoOrMs) {
      const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(String(isoOrMs || ""));
      if (!Number.isFinite(ms)) return "";
      const p = window.PartyEngine.taipeiParts(ms);
      return `${p.mm}/${p.dd} ${p.hh}:${p.mi}`;
    },

    formatFullTime(isoOrMs) {
      const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(String(isoOrMs || ""));
      if (!Number.isFinite(ms)) return "時間未詳";
      const p = window.PartyEngine.taipeiParts(ms);
      return `${p.yyyy}/${p.mm}/${p.dd} (${p.wk}) ${p.hh}:${p.mi}:${p.ss}`;
    },

    normalizePlayerName(raw) {
      return String(raw || "")
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    },

    normalizePinCode(raw) {
      return String(raw || "")
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF\s]/g, "")
        .trim();
    },

    containsObjectionableText(raw) {
      return OBJECTIONABLE_RX.test(String(raw || ""));
    },

    isPlayerBlocked(playerId) {
      return Boolean(playerId && getBlockedIdsSet().has(playerId));
    },

    async submitLogin() {
      if (this._loginBusy) return;
      const name = String(document.getElementById("login-name")?.value ?? this.loginDraftName ?? "")
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      const rawInputPin = String(document.getElementById("login-pin")?.value ?? this.loginDraftPin ?? "");
      const pin = this.normalizePinCode(rawInputPin);
      this.loginDraftName = name;
      this.loginDraftPin = rawInputPin;
      if (!name) {
        this.toast("請輸入你的暱稱 ID！");
        return;
      }
      if (this.containsObjectionableText(name)) {
        this.toast("🚫 暱稱包含不雅或違規字詞，請換一個友善的聚會暱稱！");
        return;
      }
      if (!pin) {
        this.toast("🔑 請輸入主辦人提供的派對通行 PIN 碼才能登入喔！");
        document.getElementById("login-pin")?.focus();
        return;
      }
      this._loginBusy = true;
      try {
        // 先即時從雲端確認最新派對 PIN 碼設定（防止快取舊 PIN 導致登入失敗）
        let freshGlobal = this.data.globalCfg || {};
        try {
          const cfgRows = await window.PartyDB.select("config", "key=eq.global", { forceNetwork: true });
          if (Array.isArray(cfgRows) && cfgRows[0]?.value) {
            freshGlobal = cfgRows[0].value;
            this.data.globalCfg = { ...CFG.DEFAULTS, ...freshGlobal };
          }
        } catch (_) {}
        const g = { ...CFG.DEFAULTS, ...freshGlobal };
        const partyPin = this.normalizePinCode(g.partyJoinPin || "1234");
        const myDeviceId = window.PartyDB.getDeviceId();
        const normName = this.normalizePlayerName(name);

        // 🔒 一律先從雲端即時抓最新名單比對（避免剛開 App 快取未同步就建出第 2 個同名帳號！）
        let latestPlayers = this.data.players || [];
        try {
          const fresh = await window.PartyDB.select("players", "order=joined_at.asc", { forceNetwork: true });
          if (Array.isArray(fresh)) latestPlayers = fresh;
        } catch (_) {}
        const sameNameRows = latestPlayers
          .filter((p) => this.normalizePlayerName(p.name) === normName)
          .sort((a, b) => String(a.joined_at || "").localeCompare(String(b.joined_at || "")));
        const existing = sameNameRows[0] || null;

        if (existing) {
          const existingPin = existing.pin ? this.normalizePinCode(existing.pin) : "";
          const pinMatched = pin === partyPin || (existingPin && pin === existingPin);
          if (!pinMatched) {
            this.toast("❌ 派對通行 PIN 碼不正確！請輸入主辦人提供的通行碼（可點右側『👁️ 顯示』檢查輸入字元）");
            return;
          }
          // 🔒 單機綁定鎖：已綁定其他手機的暱稱，第 2 支手機無法登入
          if (
            g.enforceDeviceLock &&
            existing.bound_device_id &&
            existing.bound_device_id !== myDeviceId
          ) {
            this.toast(
              `🔒 暱稱「${existing.name}」已被另一支手機註冊綁定！請換一個暱稱；若是本人換手機請找 GM 解綁。`
            );
            return;
          }

          const patch = {};
          const isOwnerDevice = !existing.bound_device_id || existing.bound_device_id === myDeviceId;
          // 只有原綁定手機（本人）才可在登入時順便更換頭貼，避免同名覆蓋別人照片
          if (this.pendingLoginAvatarUrl && isOwnerDevice) {
            patch.avatar = this.pendingLoginAvatarUrl;
          } else if (!existing.avatar && this.selectedLoginEmoji) {
            patch.avatar = this.selectedLoginEmoji;
          }
          if (!existing.bound_device_id || (!g.enforceDeviceLock && existing.bound_device_id !== myDeviceId)) {
            patch.bound_device_id = myDeviceId;
          }
          if (Object.keys(patch).length > 0) {
            await window.PartyDB.update("players", `id=eq.${encodeURIComponent(existing.id)}`, patch);
          }
          this.pendingLoginAvatarUrl = "";
          this.loginDraftName = "";
          this.loginDraftPin = "";
          this.initializedOnce = false;
          this._primedForPlayerId = "";
          setSavedPlayerId(existing.id);
          await this.refreshAll(true);
          return;
        }

        if (pin !== partyPin) {
          this.toast("❌ 派對通行 PIN 碼不正確！此為全場統一通行碼（可點右側『👁️ 顯示』檢查輸入內容）");
          return;
        }

        // 以正規化暱稱產生確定性 ID，並用交易鎖建立：兩支手機同時註冊同名也只會產生 1 個帳號
        let slug = "";
        try {
          slug = Array.from(normName)
            .map((ch) => ch.codePointAt(0).toString(36))
            .join("-")
            .slice(0, 80);
        } catch (_) {
          slug = String(Date.now());
        }
        const newId = `p_${slug}`;
        const chosenAvatar = this.pendingLoginAvatarUrl || this.selectedLoginEmoji || "🦊";
        const isFirstGm = latestPlayers.length === 0 && /kerker/i.test(name);
        let createdNew = false;
        let takenByOtherDevice = false;
        await window.PartyDB.transactRow("players", newId, (cur) => {
          createdNew = false;
          takenByOtherDevice = false;
          if (cur) {
            if (g.enforceDeviceLock && cur.bound_device_id && cur.bound_device_id !== myDeviceId) {
              takenByOtherDevice = true;
            }
            return undefined;
          }
          createdNew = true;
          return {
            id: newId,
            name,
            pin: partyPin,
            avatar: chosenAvatar,
            room: "",
            is_gm: isFirstGm,
            push_tested: false,
            bound_device_id: myDeviceId,
            tested_games: [],
          };
        });
        if (takenByOtherDevice) {
          this.toast(`🔒 暱稱「${name}」剛剛已被另一支手機註冊！請換一個暱稱。`);
          return;
        }
        this.pendingLoginAvatarUrl = "";
        this.loginDraftName = "";
        this.loginDraftPin = "";

        // 若活動已經正式開始（中途晚到的朋友），自動補發初始 300 PT 與今日隱藏任務！
        const effNow = window.PartyEngine.getEffectiveNowMs(
          this.data.globalCfg,
          window.PartyDB.serverNowMs
        );
        const curSc = window.PartyEngine.resolveScene(
          this.data.globalCfg,
          this.data.schedule,
          effNow
        );
        if (
          createdNew &&
          curSc.scene !== "pre_event" &&
          curSc.scene !== "pre_checkin" &&
          curSc.scene !== "viewer"
        ) {
          const dayKey = this.getEffectiveDayKey();
          await window.PartyDB.upsert(
            "ledger",
            [
              {
                id: `init_300_${newId}`,
                player_id: newId,
                delta: Number(this.data.globalCfg.initialPoints ?? 100),
                category: "initial",
                reason: `🎉 《${this.data.globalCfg.eventTitle || "跨年英雄紀元"}》報到紀念榮譽分`,
                day_key: dayKey,
              },
            ],
            { ignoreDuplicates: true }
          );
          const cards = window.PartyEngine.drawMissionCards(this.data.questionBanks, [], 3);
          await window.PartyDB.upsert(
            "missions",
            [
              {
                id: `${newId}_${dayKey}`,
                player_id: newId,
                day_key: dayKey,
                cards,
                rerolls_used: 0,
                locked: false,
              },
            ],
            { ignoreDuplicates: true }
          );
        }

        setSavedPlayerId(newId);
        window.PartyFX.playTone("win");
        await this.refreshAll(true);
      } catch (err) {
        this.toast(`❌ 加入失敗：${err?.message || "網路連線異常，請再試一次！"}`);
      } finally {
        this._loginBusy = false;
      }
    },

    logoutSwitchAccount() {
      this.closeResultSplash();
      clearTimeout(this._thighPeekTimer);
      const prevRoomId = window.PartyGamesUI?.activeRoomTableId;
      if (prevRoomId && window.PartyGamesUI?.syncSpectatorPresence) {
        window.PartyGamesUI.syncSpectatorPresence(prevRoomId, false).catch(() => {});
      }
      this.resetLocalNotificationCaches();
      this._primedForPlayerId = "";
      if (window.PartyGamesUI) {
        window.PartyGamesUI.stopActiveRoomTimers?.();
        window.PartyGamesUI.blurOverlayFocus?.();
        window.PartyGamesUI.closeModal?.();
        window.PartyGamesUI.activeRoomTableId = null;
        window.PartyGamesUI.minimizedRoomIds?.clear?.();
        window.PartyGamesUI.dismissedFinishedIds?.clear?.();
        window.PartyGamesUI.forfeitedTableIds?.clear?.();
        window.PartyGamesUI.knownMyActiveTableId = null;
        window.PartyGamesUI.lastAutoOpenedStatus = {};
        window.PartyGamesUI.finishedRoomShownAt = {};
        window.PartyGamesUI.localSoulDraft = {};
        window.PartyGamesUI.editingSoulKey = "";
        window.PartyGamesUI.localSwitchWinners = {};
      }
      if (window.ThemeGamesUI) {
        window.ThemeGamesUI.localShareOwnerPick = "";
        window.ThemeGamesUI.localShareFactPick = -1;
        window.ThemeGamesUI.editingShareStepKey = "";
        window.ThemeGamesUI._lastShareStepKey = "";
        window.ThemeGamesUI.checkedFigKeys?.clear?.();
        window.ThemeGamesUI.editingWlStepKey = "";
        window.ThemeGamesUI._lastWlStepKey = "";
        window.ThemeGamesUI.localSliderVal = 50;
      }
      document.getElementById("game-room-overlay")?.classList.add("hidden");
      this.isGmUnlocked = false;
      this.tab = "stage";
      if (slotPrefix) {
        sessionStorage.removeItem(`${slotPrefix}player_id`);
        sessionStorage.removeItem(`${slotPrefix}gm`);
      } else {
        localStorage.removeItem("nye_party_player_id");
        localStorage.removeItem("nye_party_gm");
      }
      if (window.PartyFX && window.PartyFX.syncPlayerToNative) {
        window.PartyFX.syncPlayerToNative("");
      }
      this.render();
    },

    // --- 置頂可折疊行程表導航卡（100% 動態連動 GM 自動排程時間，零 Hardcode！） ---
    renderCollapsibleScheduleCard(ctx) {
      const normSlots = window.PartyEngine.getNormalizedSlots(ctx.schedule, ctx.globalCfg);
      const effNow = window.PartyEngine.getEffectiveNowMs(
        ctx.globalCfg,
        window.PartyDB.serverNowMs
      );

      const activeSlot = ctx.sceneInfo.activeSlot;
      const nextSlot = normSlots.find((s) => s.startMs > effNow) || null;
      const headlineSlot = activeSlot || nextSlot || normSlots[normSlots.length - 1] || null;
      const badgeTxt = activeSlot ? "🟢 目前進行中" : nextSlot ? "⏭️ 下一個活動" : "🏁 行程圓滿結束";
      const headParts = headlineSlot ? window.PartyEngine.taipeiParts(headlineSlot.startMs) : null;
      const timeStr = headParts
        ? `${headParts.mm}/${headParts.dd} (${headParts.wk}) ${headParts.hh}:${headParts.mi}`
        : "";
      const nextParts = nextSlot ? window.PartyEngine.taipeiParts(nextSlot.startMs) : null;

      return `
        <div class="section-card top-schedule-card">
          <details class="top-schedule-details" data-detail-key="top-schedule">
            <summary>
              <div class="sched-summary-row">
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="scene-pill pill-cyan" style="font-size:11px;padding:2px 8px;">📅 ${badgeTxt}</span>
                    <span class="muted-xs" style="color:#fde047;font-weight:700;">${esc(timeStr)}</span>
                  </div>
                  <div style="font-weight:800;font-size:14.5px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${esc(headlineSlot ? headlineSlot.title : "活動行程時刻表")}
                  </div>
                  ${
                    activeSlot && nextSlot && nextParts
                      ? `<div class="muted-xs" style="margin-top:2px;">⏭️ 下一站 (${esc(`${nextParts.hh}:${nextParts.mi}`)})：${esc(nextSlot.title)}</div>`
                      : ""
                  }
                </div>
                <span class="sched-toggle-pill">
                  <span class="closed-txt">展開完整行程 ▼</span>
                  <span class="open-txt">收合 ▲</span>
                </span>
              </div>
            </summary>

            <div class="timeline-list" style="margin-top:12px;padding-top:10px;border-top:1px dashed rgba(148,163,184,0.25);">
              ${normSlots
                .map((s) => {
                  const isCurrent = activeSlot && activeSlot.id === s.id;
                  const sp = window.PartyEngine.taipeiParts(s.startMs);
                  const ep = window.PartyEngine.taipeiParts(s.endMs);
                  const dayTag = `${sp.mm}/${sp.dd} (${sp.wk})`;
                  const timeRange = `${sp.hh}:${sp.mi}–${ep.hh}:${ep.mi}`;
                  return `
                    <div class="timeline-item ${isCurrent ? "current" : ""}">
                      <div class="tl-time">${esc(dayTag)}<br><b>${esc(timeRange)}</b></div>
                      <div class="tl-body">
                        <div class="tl-title">${isCurrent ? "👉 " : ""}${esc(s.title)}</div>
                        <div class="muted-xs">${esc(s.desc || "")}</div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </details>
        </div>
      `;
    },

    // ==================== 🏠 分頁二：個人主頁 (開賽前自動隱藏遊戲機制保留驚喜！) ====================
    renderPersonalDashboard(ctx) {
      const { me, players, ledger, claims, badgesAwarded, globalCfg, scoreboard, sceneInfo, isGmUnlocked } = ctx;
      const isPreEvent = sceneInfo.scene === "pre_event" || sceneInfo.scene === "pre_checkin";
      const myStat = scoreboard.byId[me.id] || { baseScore: 0, rawRank: 1 };
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };

      const myBadges = (badgesAwarded || []).filter((b) => b.player_id === me.id);
      const myLedger = (ledger || []).filter((l) => l.player_id === me.id);
      const myApprovedClaims = (claims || [])
        .filter((c) => c.applicant_id === me.id && c.status === "approved")
        .sort((a, b) =>
          String(b.approved_at || b.updated_at || b.created_at || "").localeCompare(
            String(a.approved_at || a.updated_at || a.created_at || "")
          )
        );
      const roommates = me.room
        ? (players || []).filter((p) => p.room === me.room && p.id !== me.id)
        : [];

      const ok26 = Boolean(me.share_2026?.story && me.share_2026?.trueFact);
      const ok27 = Boolean(me.share_2027?.story && me.share_2027?.trueFact);
      const lbA = g.shareLabelA || "2026 回顧";
      const lbB = g.shareLabelB || "2027 展望";
      const prA = g.sharePromptA || "2026 年最值得分享的一件事";
      const prB = g.sharePromptB || "2027 年最想完成的一件事";
      const isMuted = window.PartyFX.isMuted();

      return `
        ${isPreEvent ? "" : this.renderCollapsibleScheduleCard(ctx)}

        <div class="hero-profile-card">
          <div class="profile-top">
            <div style="position:relative;cursor:pointer;" title="點擊更換可愛頭貼" onclick="PartyApp.openAvatarPickerModal()">
              ${avatarHtml(me, 62)}
              <span class="avatar-edit-dot">✨</span>
            </div>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <h2 style="font-size:21px;">${esc(me.name)}</h2>
                <span class="room-pill">${me.room ? `🛏️ ${esc(me.room)}` : "🛏️ 房號待指派"}</span>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-end;flex-shrink:0;">
              <button class="btn btn-ghost btn-xs" title="切換音效開關" onclick="PartyApp.toggleSoundMute()">${isMuted ? "🔇 已靜音" : "🔊 音效開"}</button>
              ${
                isGmUnlocked
                  ? `<button class="btn btn-ghost btn-xs" title="GM 切換或登出帳號" onclick="PartyApp.logoutSwitchAccount()">🚪 換帳號</button>`
                  : ""
              }
            </div>
          </div>
          <div class="muted-xs" style="margin:-4px 0 10px 0;">
            ${
              isPreEvent
                ? `${me.push_tested && ok26 && ok27 ? "✅ 行前準備已完成" : "⏳ 請完成通知測試與下方個人資料填寫"}`
                : `🏅 已解鎖徽章：<b>${myBadges.length}</b> 枚 ｜ 🤝 已互動夥伴：<b>${myStat.interactionCount || 0}</b> 人`
            }
          </div>

          ${
            isPreEvent
              ? `<div class="thigh-locked-bar" style="margin-top:4px;">🤫 行前準備期間保密中！活動正式開始時將自動發放開賽積分、隱藏任務與秘密大腿配對！</div>`
              : `
                ${
                  myBadges.length > 0
                    ? `<div class="part-chips" style="margin-bottom:10px;">
                        ${myBadges
                          .map(
                            (b) => `<span class="badge-earned">🏅 ${esc(b.title)} (+${b.points})</span>`
                          )
                          .join("")}
                      </div>`
                    : ""
                }

                <div class="blind-stats-grid">
                  <div class="stat-tile">
                    <div class="stat-label">💰 原始積分</div>
                    <div class="stat-val gold-text">${window.PartyEngine.fmtPt(myStat.baseScore)} PT</div>
                  </div>
                  <div class="stat-tile">
                    <div class="stat-label">📊 私密排名</div>
                    <div class="stat-val cyan-text">第 ${myStat.rawRank} / ${scoreboard.totalPlayers} 名</div>
                  </div>
                </div>

                <div class="peek-card" style="margin-top:10px;" onclick="PartyApp.toggleThighPeek(this)">
                  <span class="peek-hint">🦵 點此偷看秘密大腿 ×0.5 ＆ 二腿 ×0.3（5 秒自動蓋回）</span>
                  <div class="peek-secret thigh-reveal-row">
                    <div>🦵 大腿(×0.5)：<b>${esc(myStat.thighName)}</b></div>
                    <div>🦿 二腿(×0.3)：<b>${esc(myStat.secondThighName)}</b></div>
                  </div>
                </div>

                <!-- h & l: 改為顯眼可點擊按鈕開啟清單視窗，徹底根治自動一直展開 Bug 並讓所有人一眼知道能點擊查看明細！ -->
                <div class="profile-record-btns" style="margin-top:12px;">
                  <button type="button" class="btn btn-secondary btn-sm profile-rec-btn" onclick="PartyApp.openMyClaimsListModal()">
                    <span>🎯 已達成秘密任務＆認證紀錄</span>
                    <span class="q-tag q-ok">${myApprovedClaims.length} 筆 ▸</span>
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm profile-rec-btn" onclick="PartyApp.openMyLedgerListModal()">
                    <span>📜 查看我的個人積分存摺明細</span>
                    <span class="q-tag q-cheer">${myLedger.length} 筆 ▸</span>
                  </button>
                </div>

                <details class="rule-guide-box" data-detail-key="badge-catalog" style="margin-top:10px;margin-bottom:0;">
                  <summary>🏅 全場自動成就徽章 ＆ 四大王冠圖鑑（共 ${CFG.BADGE_CATALOG.filter((b) => b.auto).length} 項）</summary>
                  <div class="rule-block-inner" style="display:flex;flex-direction:column;gap:5px;">
                    ${CFG.BADGE_CATALOG.filter((b) => b.auto)
                      .map((b) => {
                        const got = myBadges.some((mb) => mb.badge_code === b.code);
                        return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                          <span>${got ? "✅" : b.icon} <b>${esc(b.name)}</b> <span class="muted-xs">— ${esc(b.desc)}</span></span>
                          <b class="gold-text" style="flex-shrink:0;">+${b.points}</b>
                        </div>`;
                      })
                      .join("")}
                  </div>
                </details>
              `
          }
        </div>

        <!-- 2. 行前必填：雙輪個人資料分享卡 (b: 範例獨立自動換行顯示 + textarea 不截斷！) -->
        <div class="section-card" id="share-cards-section">
          <details class="share-form-details" data-detail-key="share-form" ${!ok26 || !ok27 || isPreEvent ? "open" : ""}>
            <summary style="font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span>✍️ 分享卡（${esc(lbA)}＆${esc(lbB)}）</span>
              <span class="q-tag ${ok26 && ok27 ? "q-ok" : "q-lock"}" style="flex-shrink:0;">${ok26 && ok27 ? "✅ 已完成" : "⏳ 請填寫"}</span>
            </summary>
            <p class="muted-xs" style="margin:8px 0;">請分別寫下【${esc(lbA)}】與【${esc(lbB)}】（請勿在內文寫出自己名字），並各附上 <b>1 個真實細節 + 3 個瞎掰假細節</b>：</p>

            <div class="share-form-block">
              <div class="sub-label">📘 Part A：${esc(prA)}</div>
              <div class="field-hint">💡 故事舉例：今年一個人去北海道自駕差點迷路</div>
              <textarea id="sh26-story" rows="2" class="input-dark" placeholder="請輸入你的故事／事件標題…">${esc(me.share_2026?.story || "")}</textarea>
              <div class="field-hint" style="margin-top:8px;">💡 真實細節舉例：最後是靠便利商店店員畫地圖救了我</div>
              <textarea id="sh26-true" rows="2" class="input-dark" style="border-color:rgba(16,185,129,0.5);" placeholder="✅ 輸入 1 個真實細節…">${esc(me.share_2026?.trueFact || "")}</textarea>
              <input id="sh26-f1" class="input-dark" style="margin-top:6px;" placeholder="🎭 瞎掰假細節 1" value="${esc(me.share_2026?.fakeFacts?.[0] || "")}">
              <input id="sh26-f2" class="input-dark" style="margin-top:5px;" placeholder="🎭 瞎掰假細節 2" value="${esc(me.share_2026?.fakeFacts?.[1] || "")}">
              <input id="sh26-f3" class="input-dark" style="margin-top:5px;" placeholder="🎭 瞎掰假細節 3" value="${esc(me.share_2026?.fakeFacts?.[2] || "")}">
            </div>

            <div class="share-form-block" style="margin-top:12px;">
              <div class="sub-label">🚀 Part B：${esc(prB)}</div>
              <div class="field-hint">💡 願望舉例：報名人生第一場鐵人三項或學衝浪</div>
              <textarea id="sh27-story" rows="2" class="input-dark" placeholder="請輸入你的目標／新年願望…">${esc(me.share_2027?.story || "")}</textarea>
              <div class="field-hint" style="margin-top:8px;">💡 真實動機舉例：已經偷偷買好裝備跟教練課了</div>
              <textarea id="sh27-true" rows="2" class="input-dark" style="border-color:rgba(16,185,129,0.5);" placeholder="✅ 輸入 1 個真實動機或細節…">${esc(me.share_2027?.trueFact || "")}</textarea>
              <input id="sh27-f1" class="input-dark" style="margin-top:6px;" placeholder="🎭 瞎掰假細節 1" value="${esc(me.share_2027?.fakeFacts?.[0] || "")}">
              <input id="sh27-f2" class="input-dark" style="margin-top:5px;" placeholder="🎭 瞎掰假細節 2" value="${esc(me.share_2027?.fakeFacts?.[1] || "")}">
              <input id="sh27-f3" class="input-dark" style="margin-top:5px;" placeholder="🎭 瞎掰假細節 3" value="${esc(me.share_2027?.fakeFacts?.[2] || "")}">
            </div>

            <button class="btn btn-gold" style="width:100%;margin-top:10px;" onclick="PartyApp.saveMyShareCards()">
              💾 儲存我的個人分享卡資料
            </button>
          </details>
        </div>

        <!-- 3. 民宿百寶箱 -->
        <div class="section-card">
          <div class="section-title">🏠 民宿百寶箱 ＆ 室友</div>
          <div class="villa-grid">
            <div><b>👥 同房室友</b>：${roommates.length ? roommates.map((r) => esc(r.name)).join("、") : "尚無／單人"}</div>
            <div><b>📶 Wi-Fi 名稱</b>：<code>${esc(g.villaInfo?.wifiSsid || "")}</code></div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span><b>🔑 Wi-Fi 密碼</b>：<code>${esc(g.villaInfo?.wifiPass || "")}</code></span>
              <button class="btn-copy" onclick="PartyApp.copyText('${escJsAttr(g.villaInfo?.wifiPass || "")}', ' Wi-Fi 密碼')">複製密碼</button>
            </div>
            ${
              g.villaInfo?.doorCode
                ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                     <span><b>🚪 大門密碼</b>：<code>${esc(g.villaInfo.doorCode)}</code></span>
                     <button class="btn-copy" onclick="PartyApp.copyText('${escJsAttr(g.villaInfo.doorCode)}', '大門密碼')">複製密碼</button>
                   </div>`
                : ""
            }
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span><b>📍 地址說明</b>：${esc(g.villaInfo?.address || "")}</span>
              ${
                g.villaInfo?.mapUrl && /^https?:\/\//i.test(g.villaInfo.mapUrl)
                  ? `<a href="${esc(g.villaInfo.mapUrl)}" class="btn-copy" style="text-decoration:none;display:inline-flex;align-items:center;gap:3px;">🗺️ 開啟地圖導航</a>`
                  : ""
              }
            </div>
          </div>
          ${isPreEvent ? "" : `<div class="muted-xs" style="margin-top:8px;color:#fcd34d;">${esc(g.villaInfo?.notes || "")}</div>`}
        </div>

        <!-- 4. 跨年夥伴大頭貼牆（支援點擊檢視與 UGC 隱藏／檢舉安全機制） -->
        <div class="section-card">
          <div class="section-title">👥 已報到夥伴牆 (${players.length} 人)</div>
          <div class="muted-xs" style="margin-bottom:8px;">點擊成員頭貼可查看房號與互動管理：</div>
          <div class="members-wall">
            ${(players || [])
              .map((p) => {
                const pBadges = (badgesAwarded || []).filter((b) => b.player_id === p.id);
                const isBlocked = getBlockedIdsSet().has(p.id);
                const dispName = isBlocked ? "已隱藏成員" : p.name;
                return `
                  <div class="member-tile" style="cursor:pointer;${isBlocked ? "opacity:0.55;" : ""}" onclick="PartyApp.openMemberSafetyModal('${escJsAttr(p.id)}')">
                    ${avatarHtml(p, 46)}
                    <div class="member-name">${esc(dispName)}</div>
                    <div class="muted-xs">${esc(p.room || "待分房")}</div>
                    <div class="muted-xs">${isBlocked ? "🚫已隱藏" : isPreEvent ? "✨已報到" : pBadges.length ? `🏅×${pBadges.length}` : "✨參戰中"}</div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>

        <!-- 5. 帳號管理、隱私權與自助刪除帳號（App Store Guideline 5.1.1(v)） -->
        <div class="section-card">
          <details data-detail-key="account-privacy">
            <summary class="muted-xs" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;">
              <span>⚙️ 帳號管理、隱私權政策與純娛樂聲明</span>
              <span>展開 ▾</span>
            </summary>
            <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
              <div class="muted-xs" style="line-height:1.55;">
                🛡️ 本應用程式為親友聚會團康娛樂工具，所有榮譽積分（PT）均由系統免費發放，僅供活動排名紀念，不涉及任何真實金錢購買、儲值或獎品兌換。
              </div>
              <div class="grid-2-btns">
                <button type="button" class="btn btn-secondary btn-xs" onclick="PartyApp.openPrivacyModal()">
                  📄 服務條款與隱私權政策
                </button>
                <button type="button" class="btn btn-ghost btn-xs" style="color:#fda4af;border-color:rgba(251,113,133,0.45);" onclick="PartyApp.confirmDeleteMyAccount()">
                  🗑️ 註銷並永久刪除我的帳號資料
                </button>
              </div>
            </div>
          </details>
        </div>
      `;
    },

    openPrivacyModal() {
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>📄 服務條款（EULA）與隱私權政策</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="max-height:66vh;overflow-y:auto;line-height:1.65;font-size:13px;color:#e2e8f0;padding-right:4px;">
          <p class="muted-xs">最後更新日期：2026 年 11 月 17 日</p>
          <p><b>《跨年英雄紀元》(NYE Party Era)</b> 為親友聚會專用之免費團康互動、行程查看與趣味榮譽計分輔助工具。</p>
          <h4 style="color:#fbbf24;margin:10px 0 4px;">1. 純娛樂免費積分聲明（無金錢交易或兌換）</h4>
          <p class="muted-sm">本應用程式內所有「PT（派對榮譽積分）」均由系統免費正向發放，僅供現場團康趣味排名紀念，<b>完全不涉及任何真實金錢購買、儲值、現金交易或實體／現金獎品兌換功能</b>。</p>
          <h4 style="color:#fbbf24;margin:10px 0 4px;">2. 使用者授權條款（EULA）與不當內容零容忍</h4>
          <p class="muted-sm">使用者建立暱稱、上傳大頭貼或填寫活動分享內容時，嚴禁包含色情猥褻、暴力威脅、仇恨歧視、騷擾或違法內容（內建自動字詞過濾攔截）。使用者可隨時於「👥 已報到夥伴牆」或問答卡片立即執行<b>本機隱藏封鎖</b>或<b>送出檢舉</b>，主辦人將於收到通知後 <b>24 小時內</b>審視並移除違規內容及停權違規帳號。</p>
          <h4 style="color:#fbbf24;margin:10px 0 4px;">3. 資料收集範圍與隱私保護</h4>
          <p class="muted-sm">僅收集使用者主動輸入之暱稱、個人頭貼照片（僅於主動點擊相機／相簿時取得權限）、團康問答互動紀錄與隨機本機匿名識別碼（用於自動登入）。<b>絕不收集</b> GPS 位置、通訊錄、金融資訊或廣告追蹤碼（IDFA），亦絕不提供予任何第三方機構。</p>
          <h4 style="color:#fbbf24;margin:10px 0 4px;">4. 自助刪除帳號與聯絡方式</h4>
          <p class="muted-sm">使用者可隨時於「🏠 個人主頁 ➔ ⚙️ 帳號管理 ➔ 🗑️ 註銷並永久刪除我的帳號資料」一鍵即時永久刪除個人檔案與所有紀錄。聯絡信箱：<code>kerkerlai@gmail.com</code>。</p>
        </div>
        <button type="button" class="btn btn-gold btn-sm" style="width:100%;margin-top:12px;" onclick="PartyGamesUI.closeModal()">
          ✅ 我已了解並關閉視窗
        </button>
      `;
    },

    openMemberSafetyModal(playerId) {
      const ctx = this.getContext();
      const target = (ctx.players || []).find((p) => p.id === playerId);
      if (!target) return;
      if (ctx.me && target.id === ctx.me.id) {
        this.openAvatarPickerModal();
        return;
      }
      const isBlocked = getBlockedIdsSet().has(target.id);
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>👤 成員資訊與內容安全</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          ${avatarHtml(target, 56)}
          <div>
            <div style="font-size:18px;font-weight:800;">${esc(isBlocked ? "已隱藏成員" : target.name)}</div>
            <div class="muted-xs">🛏️ 房間：${esc(target.room || "待指派")}</div>
          </div>
        </div>
        <div class="muted-xs" style="margin-bottom:10px;line-height:1.5;">
          若此成員的大頭貼、暱稱或分享內容含有不當元素，你可立即在本機隱藏其自訂圖文，或向主辦人送出檢舉：
        </div>
        <div class="grid-2-btns">
          <button type="button" class="btn btn-secondary btn-sm" onclick="PartyApp.toggleBlockMember('${esc(target.id)}')">
            ${isBlocked ? "👁️ 解除隱藏此成員" : "🚫 隱藏／封鎖此成員圖文"}
          </button>
          <button type="button" class="btn btn-rose btn-sm" onclick="PartyApp.reportMemberContent('${esc(target.id)}')">
            🚩 檢舉不當內容
          </button>
        </div>
      `;
    },

    toggleBlockMember(playerId) {
      const set = getBlockedIdsSet();
      if (set.has(playerId)) {
        set.delete(playerId);
        this.toast("👁️ 已解除隱藏該成員內容");
      } else {
        set.add(playerId);
        this.toast("🚫 已在本機隱藏該成員的大頭貼與自訂內容");
      }
      localStorage.setItem("nye_blocked_uids", JSON.stringify([...set]));
      window.PartyGamesUI.closeModal();
      this.render();
    },

    async reportMemberContent(playerId) {
      const ctx = this.getContext();
      const target = (ctx.players || []).find((p) => p.id === playerId);
      if (!target || !ctx.me) return;
      await window.PartyDB.upsert("theme_responses", [
        {
          id: `ugc_rep_${ctx.me.id}_${playerId}`,
          session_id: "ugc_reports",
          step_key: "report",
          player_id: ctx.me.id,
          payload: {
            targetId: playerId,
            targetName: target.name,
            reporterName: ctx.me.name,
            reportedAt: new Date().toISOString(),
          },
        },
      ]);
      const set = getBlockedIdsSet();
      set.add(playerId);
      localStorage.setItem("nye_blocked_uids", JSON.stringify([...set]));
      window.PartyGamesUI.closeModal();
      this.toast("✅ 已送出檢舉通知主辦人審核，並自動為你隱藏該成員內容！");
      await this.refreshAll();
    },

    confirmDeleteMyAccount() {
      const ctx = this.getContext();
      if (!ctx.me) return;
      const myId = ctx.me.id;
      const myName = ctx.me.name;
      this.confirmModal(
        "🗑️ 註銷並永久刪除我的帳號資料",
        `確定要永久刪除你的暱稱帳號「${myName}」與個人大頭貼、分享卡及全部活動紀錄嗎？\n此動作無法復原，刪除後將立即返回登入畫面。`,
        "🗑️ 確定永久刪除",
        async () => {
          if (window.GMConsole && window.GMConsole.deletePlayerAccount) {
            await window.GMConsole.deletePlayerAccount(myId, { allowSelf: true });
          } else {
            await window.PartyDB.remove("players", `id=eq.${encodeURIComponent(myId)}`);
            this.logoutSwitchAccount();
            this.toast("🗑️ 已永久註銷並刪除你的帳號資料！");
          }
        },
        true
      );
    },

    // --- 🙌 神隊友互助 ＆ 早起打卡（o: 保留在「🎮 遊戲舞台」最底部，所有時段一律預設收折，展開才看到！） ---
    formatPendingApprovers(claim, ctx) {
      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));
      const approvedIds = new Set(
        (ctx.claimApprovals || [])
          .filter((a) => a.claim_id === claim.id)
          .map((a) => a.approver_id)
      );
      const parts = [];
      if (claim.target_id) {
        const nm = playerMap[claim.target_id]?.name || "當事人";
        parts.push(`當事人 ${nm} ${approvedIds.has(claim.target_id) ? "✅" : "⏳"}`);
      }
      const wits = (claim.witness_ids || []).map((wid) => {
        const nm = playerMap[wid]?.name || "見證人";
        return `${nm} ${approvedIds.has(wid) ? "✅" : "⏳"}`;
      });
      if (wits.length) parts.push(`見證(${wits.join("、")})`);
      return parts.join(" ｜ ");
    },

    getMorningBirdCalDate(claim, fallbackDateKey) {
      if (claim && claim.calendar_date) return String(claim.calendar_date);
      if (claim && claim.created_at) {
        const ms = Date.parse(claim.created_at);
        if (!Number.isNaN(ms)) return window.PartyEngine.taipeiParts(ms).dateKey;
      }
      return (claim && claim.day_key) || fallbackDateKey;
    },

    // 🌅 晨間陽光鳥嚴格時段檢查（06:30～09:00）＋以自然日曆日期為唯一鍵（防 07:30 + 08:05 同早雙領！）
    getMorningBirdWindowInfo(ctx = null) {
      const g = { ...CFG.DEFAULTS, ...(ctx?.globalCfg || this.data.globalCfg || {}) };
      const effNow = window.PartyEngine.getEffectiveNowMs(g, window.PartyDB.serverNowMs);
      const tp = window.PartyEngine.taipeiParts(effNow);
      const mins = Number(tp.hh) * 60 + Number(tp.mi);
      return {
        open: mins >= 390 && mins <= 540, // 06:30 ~ 09:00
        calDate: tp.dateKey,
        timeStr: `${tp.hh}:${tp.mi}`,
      };
    },

    renderChoreCheckInCard(ctx) {
      const { me, claims, globalCfg } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const dayKey = this.getEffectiveDayKey(ctx);
      const mbInfo = this.getMorningBirdWindowInfo(ctx);
      const checkInBadges = CFG.BADGE_CATALOG.filter((b) => !b.auto);
      const myPendingChores = (claims || []).filter(
        (c) =>
          c.applicant_id === me.id &&
          c.badge_code &&
          c.status === "pending"
      );

      const innerHtml = `
        <p class="muted-xs" style="margin-bottom:8px;">
          幫忙團體事務或早起現身客廳，請現場夥伴確認即入帳（神隊友每日限 1 次於 08:00 刷新；晨間陽光鳥限每日 06:30～09:00 打卡 1 次）：
        </p>
        ${
          myPendingChores.length > 0
            ? `<div style="margin-bottom:8px;display:flex;flex-direction:column;gap:6px;">
                ${myPendingChores
                  .map(
                    (c) => `<div class="muted-xs" style="color:#fcd34d;display:flex;justify-content:space-between;align-items:center;gap:8px;background:rgba(245,158,11,0.1);padding:6px 8px;border-radius:8px;">
                      <span>⏳ <b>${esc(c.title)}</b> 認證中：${esc(this.formatPendingApprovers(c, ctx))}</span>
                      <button type="button" class="btn btn-ghost btn-xs" style="padding:4px 10px;font-size:12px;flex-shrink:0;" onclick="PartyApp.cancelMyPendingClaim('${esc(c.id)}')">↺ 撤回重選</button>
                    </div>`
                  )
                  .join("")}
              </div>`
            : ""
        }
        <div class="cheer-btn-grid">
          ${checkInBadges
            .map((b) => {
              const isMb = b.code === "morning_bird";
              const targetKey = isMb ? mbInfo.calDate : dayKey;
              const todayClaims = (claims || []).filter(
                (c) =>
                  c.applicant_id === me.id &&
                  c.badge_code === b.code &&
                  c.status !== "rejected" &&
                  (isMb
                    ? this.getMorningBirdCalDate(c, targetKey) === targetKey
                    : (c.day_key || this.getMorningBirdCalDate(c, targetKey)) === targetKey)
              );
              const pendingToday = todayClaims.some((c) => c.status === "pending");
              const doneToday = todayClaims.some((c) => c.status === "approved");
              const usedToday = todayClaims.length >= (b.dailyLimit || 1);
              const lockedBySeason = g.seasonStatus !== "active";
              const lockedByWindow = isMb && !mbInfo.open;
              const isDisabled = usedToday || lockedBySeason || lockedByWindow;
              const subTxt = lockedBySeason
                ? "🔒 活動已終局結算鎖定"
                : doneToday
                ? "✅ 今日已打卡"
                : pendingToday
                ? "⏳ 今日認證中"
                : lockedByWindow
                ? "⏰ 限 06:30～09:00"
                : isMb
                ? `需 ${b.needWitness} 人見證 (至 09:00)`
                : `需 ${b.needWitness} 人見證`;
              return `
                <button class="btn ${isDisabled ? "btn-ghost" : "btn-secondary"} btn-sm"
                  style="text-align:left;display:flex;flex-direction:column;gap:2px;"
                  ${isDisabled ? "disabled" : ""}
                  onclick="PartyApp.openChoreClaimModal('${b.code}')">
                  <span>${b.icon} <b>${esc(b.name)}</b> <small class="gold-text">+${b.points}</small></span>
                  <span class="muted-xs" style="font-size:12px;">
                    ${subTxt}
                  </span>
                </button>
              `;
            })
            .join("")}
        </div>
      `;

      return `
        <div class="section-card" style="margin-top:14px;">
          <details data-detail-key="chore-card">
            <summary style="font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span>🙌 神隊友互助 ＆ 早起打卡<span style="white-space:nowrap;">（${esc(dayKey)}）</span></span>
              <span style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                ${myPendingChores.length > 0 ? `<span class="q-tag q-cheer">⏳ 認證中 ×${myPendingChores.length}</span>` : ""}
                <span class="rule-hint-pill">展開 ▾</span>
              </span>
            </summary>
            <div style="margin-top:10px;">${innerHtml}</div>
          </details>
        </div>
      `;
    },

    // ==================== 🎮 分頁一：遊戲舞台（暖身練習大廳 ＋ 隨行程自動切換團康舞台） ====================
    renderFirstLoginCheckCard(ctx, isPreEvent) {
      const { me, globalCfg } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const evTitle = g.eventTitle || "跨年英雄紀元";
      const lbA = g.shareLabelA || "2026 回顧";
      const lbB = g.shareLabelB || "2027 展望";
      const ok26 = Boolean(me.share_2026?.story && me.share_2026?.trueFact);
      const ok27 = Boolean(me.share_2027?.story && me.share_2027?.trueFact);
      const allDone = Boolean(me.push_tested && ok26 && ok27);
      if (!isPreEvent && allDone) return "";

      return `
        <div class="section-card" style="border-color:rgba(56,189,248,0.5);">
          <span class="scene-pill pill-cyan">${isPreEvent ? "🥂 行前報到準備" : "👋 首次登入準備確認"}</span>
          <h3 style="margin:10px 0 6px;">${
            allDone
              ? "🎉 你的行前準備已全部完成！"
              : `歡迎加入《${esc(evTitle)}》！請先完成 2 項準備：`
          }</h3>
          ${
            isPreEvent
              ? `<p class="muted-sm">
                   活動正式開始前請先完成下方 2 項準備，所有神秘遊戲與賽制將於開賽瞬間自動揭曉！
                 </p>`
              : `<p class="muted-sm">確認通知音效並填妥個人資料卡，即可參與所有活動：</p>`
          }

          <div class="checklist-box" style="margin-top:12px;">
            <div class="chk-row">${me.push_tested ? "✅" : "⏳"} 1. 測試手機推播通知與音效會不會響</div>
            <div class="chk-row">${ok26 && ok27 ? "✅" : "⏳"} 2. 填寫個人資料卡（${esc(lbA)} ＆ ${esc(lbB)}）</div>
          </div>

          <div class="grid-2-btns" style="margin-top:14px;">
            <button class="btn ${me.push_tested ? "btn-secondary" : "btn-gold"} btn-sm" style="white-space:nowrap;" onclick="PartyApp.testPushAndSound()">
              🔔 ${me.push_tested ? "再測通知音效" : "測試通知音效"}
            </button>
            <button class="btn ${ok26 && ok27 ? "btn-secondary" : "btn-gold"} btn-sm" style="white-space:nowrap;" onclick="PartyApp.switchTab('dashboard','share-cards-section')">
              ✍️ ${ok26 && ok27 ? "修改個人資料" : "填寫個人資料"}
            </button>
          </div>
        </div>
      `;
    },

    renderPreEventStage(ctx) {
      const effNow = window.PartyEngine.getEffectiveNowMs(
        ctx.globalCfg,
        window.PartyDB.serverNowMs
      );
      const launchAt = Number(ctx.sceneInfo.launchAtMs || 0);
      const remSec = launchAt > 0 ? Math.max(0, Math.ceil((launchAt - effNow) / 1000)) : 0;
      const dd = Math.floor(remSec / 86400);
      const hh = Math.floor((remSec % 86400) / 3600);
      const mm = Math.floor((remSec % 3600) / 60);
      const ss = remSec % 60;
      const launchTimeTxt = launchAt
        ? window.PartyEngine.formatDateTimeFriendly(launchAt)
        : "待設定";

      return `
        ${
          launchAt > 0
            ? `<div id="launch-countdown-card" class="launch-countdown-card" data-launch-ms="${launchAt}">
                 <span class="scene-pill pill-gold">🚀 正式團康活動倒數計時</span>
                 <div class="lcd-grid">
                   <div class="lcd-tile"><div id="lcd-dd" class="lcd-num">${String(dd).padStart(2, "0")}</div><div class="lcd-unit">日 (DAYS)</div></div>
                   <div class="lcd-tile"><div id="lcd-hh" class="lcd-num">${String(hh).padStart(2, "0")}</div><div class="lcd-unit">時 (HRS)</div></div>
                   <div class="lcd-tile"><div id="lcd-mm" class="lcd-num">${String(mm).padStart(2, "0")}</div><div class="lcd-unit">分 (MIN)</div></div>
                   <div class="lcd-tile"><div id="lcd-ss" class="lcd-num">${String(ss).padStart(2, "0")}</div><div class="lcd-unit">秒 (SEC)</div></div>
                 </div>
                 <div class="muted-xs">⏰ 預計開跑：<b>${esc(launchTimeTxt)}</b>（時間一到自動解封神秘遊戲！）</div>
               </div>`
            : ""
        }
        ${this.renderFirstLoginCheckCard(ctx, true)}
      `;
    },

    renderGameStage(ctx) {
      const scene = ctx.sceneInfo.scene;
      if (scene === "pre_event" || scene === "pre_checkin") return this.renderPreEventStage(ctx);
      if (scene === "viewer") return this.renderViewerSettlementStage(ctx);

      const firstLoginBanner = this.renderFirstLoginCheckCard(ctx, false);

      if (scene === "dining") {
        return `
          ${firstLoginBanner}
          <div class="dining-hero-card">
            <div style="font-size:38px;">☕🌙</div>
            <h3>Rest 休息時段</h3>
            <p class="muted-sm" style="margin-top:6px;">
              目前為 Rest 休息時段，暫停自由賽桌遊戲！好好用餐聊天休息，期間可解下方<b>隱藏任務</b>與<b>神隊友打卡</b>。
            </p>
          </div>
          ${this.renderHiddenMissionsDrawer(ctx, true)}
          ${this.renderChoreCheckInCard(ctx)}
        `;
      }
      if (scene === "party" || scene === "happy_hour") {
        return `
          ${firstLoginBanner}
          ${window.PartyGamesUI.renderLobby(ctx)}
          ${this.renderHiddenMissionsDrawer(ctx, false)}
          ${this.renderChoreCheckInCard(ctx)}
        `;
      }
      return `
        ${firstLoginBanner}
        ${window.ThemeGamesUI.renderStage(ctx)}
        ${this.renderHiddenMissionsDrawer(ctx, false)}
        ${this.renderChoreCheckInCard(ctx)}
      `;
    },

    // --- 🕵️ 個人 Chill 隱藏任務抽屜 ---
    renderHiddenMissionsDrawer(ctx, openByDefault) {
      const { me, missions, claims, ledger, globalCfg } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const dayKey = this.getEffectiveDayKey(ctx);
      const mid = `${me.id}_${dayKey}`;
      const myM = (missions || []).find((m) => m.id === mid);

      if (!myM) {
        return `
          <div class="section-card" style="margin-top:14px;">
            <div class="section-title">🎯 今日個人 Chill 隱藏任務</div>
            <button class="btn btn-gold btn-sm" onclick="PartyApp.ensureTodayMissions()">🃏 抽取我今日的 3 張隱藏任務卡</button>
          </div>
        `;
      }

      const rerollsLeft = Math.max(0, (g.maxMissionRerollsPerDay || 3) - (myM.rerolls_used || 0));
      const myClaims = (claims || []).filter(
        (c) => c.applicant_id === me.id && c.claim_type === "hidden_mission" && c.day_key === dayKey
      );
      const myMissionLedgerIds = new Set(
        (ledger || [])
          .filter((l) => l.player_id === me.id && l.category === "mission")
          .map((l) => l.id)
      );

      return `
        <div class="section-card" style="margin-top:14px;">
          <details data-detail-key="hidden-missions" ${openByDefault ? "open" : ""}>
            <summary style="font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span>🎯 今日秘密隱藏任務<span style="white-space:nowrap;">（${esc(dayKey)}）</span></span>
              <span class="q-tag ${myM.locked ? "q-ok" : "q-cheer"}" style="flex-shrink:0;">${myM.locked ? "🔒 已鎖定開解中" : `🎲 可重抽 ${rerollsLeft} 次`}</span>
            </summary>

            ${
              !myM.locked
                ? `<div class="toast-inline" style="margin:8px 0;">
                    💡 可免費重抽 ${g.maxMissionRerollsPerDay} 次（剩 <b>${rerollsLeft}</b> 次），選妥請按<b>「🔒 鎖定今日任務」</b>開解。
                  </div>`
                : `<div class="muted-xs" style="margin:6px 0;">完成後點「申請達成」，經當事人＋1 位見證人確認即入帳 +${g.hiddenMissionPoints} PT。</div>`
            }

            <div class="mission-cards-list">
              ${(myM.cards || [])
                .map((c, idx) => {
                  const approvedClaim = myClaims.find(
                    (cl) => cl.mission_card_id === c.id && cl.status === "approved"
                  );
                  const pendingClaim = !approvedClaim
                    ? myClaims.find((cl) => cl.mission_card_id === c.id && cl.status === "pending")
                    : null;
                  const existingClaim = approvedClaim || pendingClaim || null;
                  const rewardedInLedger = myMissionLedgerIds.has(
                    `msn_reward_${me.id}_${dayKey}_${c.id}`
                  );
                  const isDone = Boolean(approvedClaim || rewardedInLedger);
                  return `
                    <div class="mission-card ${isDone ? "done" : ""}">
                      <div style="display:flex;justify-content:space-between;align-items:center;">
                        <span class="badge-pill">【${esc(c.tag)}】${c.needPhoto ? "📸拍傳相簿" : "💬日常互動"}</span>
                        <span class="gold-text">+${g.hiddenMissionPoints} PT</span>
                      </div>
                      <div style="margin:6px 0;font-size:14px;">${esc(c.text)}</div>
                      ${
                        !myM.locked
                          ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
                               ${
                                 rerollsLeft > 0
                                   ? `<button class="btn btn-secondary btn-xs" onclick="PartyApp.rerollSingleMission(${idx})">🔄 換掉這張 (剩 ${rerollsLeft} 次)</button>`
                                   : `<span class="muted-xs">🎲 重抽已用完</span>`
                               }
                             </div>`
                          : isDone
                          ? `<div class="clickable-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border-radius:9px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);" ${approvedClaim ? `onclick="PartyApp.openClaimDetailModal('${escJsAttr(approvedClaim.id)}')"` : ""}>
                               <span class="muted-xs" style="color:#6ee7b7;font-weight:800;">✅ 已認證入帳${approvedClaim ? `（${esc(this.formatShortTime(approvedClaim.approved_at || approvedClaim.updated_at || approvedClaim.created_at))}）` : ""}</span>
                               ${approvedClaim ? `<span class="muted-xs" style="color:#fde047;font-weight:700;">🔍 認證細節 ▸</span>` : ""}
                             </div>`
                          : existingClaim
                          ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                               <span class="muted-xs" style="color:#fcd34d;">⏳ ${esc(this.formatPendingApprovers(existingClaim, ctx))}</span>
                               <button type="button" class="btn btn-ghost btn-xs" style="padding:3px 9px;" onclick="PartyApp.cancelMyPendingClaim('${escJsAttr(existingClaim.id)}')">
                                 ↺ 撤回重選見證人
                               </button>
                             </div>`
                          : `<button class="btn btn-gold btn-xs" onclick="PartyApp.openMissionClaimModal('${escJsAttr(c.id)}')">🙋 我完成了！發起當事人＆見證認證</button>`
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>

            ${
              !myM.locked
                ? `<button class="btn btn-gold" style="width:100%;margin-top:10px;" onclick="PartyApp.confirmLockMyMissions()">
                    🔒 鎖定今日這 3 張任務・正式開始行動！
                  </button>`
                : ""
            }
          </details>
        </div>
      `;
    },

    // --- 🔔 待我幫忙認證通知橫幅 ---
    getPendingClaimsForMe(ctx) {
      const { me, claims, claimApprovals } = ctx;
      if (!me) return [];
      const approvedSet = new Set(
        (claimApprovals || [])
          .filter((ca) => ca.approver_id === me.id)
          .map((ca) => ca.claim_id)
      );
      return (claims || []).filter((c) => {
        if (c.status !== "pending") return false;
        if (approvedSet.has(c.id)) return false;
        return c.target_id === me.id || (c.witness_ids || []).includes(me.id);
      });
    },

    renderPendingApprovalsBanner(list, ctx) {
      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));
      const cardsHtml = list
        .map((c) => {
          const applicant = playerMap[c.applicant_id] || { name: "夥伴" };
          const isTarget = c.target_id === ctx.me.id;
          const roleLabel = isTarget ? "當事人" : "見證人";
          return `
            <div class="verify-prominent-card" id="verify-card-${esc(c.id)}">
              <div style="display:flex;align-items:center;gap:9px;">
                ${avatarHtml(applicant, 38)}
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="hh-tag" style="margin-left:0;">🤝 ${roleLabel}認證</span>
                    <span class="gold-text" style="font-size:12.5px;">+${c.points} PT</span>
                    ${c.photo_url === "LINE_ALBUM" ? `<span class="q-tag q-ok">📸 已傳相簿</span>` : ""}
                  </div>
                  <div style="margin-top:3px;font-size:13.5px;">
                    <b>${esc(applicant.name)}</b>：<b>${esc(c.title)}</b>
                  </div>
                </div>
              </div>
              <div class="grid-2-btns" style="margin-top:8px;">
                <button class="btn btn-ghost btn-xs" onclick="PartyApp.rejectClaim('${escJsAttr(c.id)}')">
                  ✕ 退回重選
                </button>
                <button class="btn btn-emerald btn-sm" onclick="PartyApp.approveClaim('${escJsAttr(c.id)}', '${isTarget ? "target" : "witness"}')">
                  ✅ 幫他認證
                </button>
              </div>
            </div>
          `;
        })
        .join("");
      if (list.length > 1) {
        return `
          <div class="verify-alert-box">
            <details class="pending-approvals-details" data-detail-key="pending-approvals-box" open>
              <summary class="pending-approvals-summary">
                <span>🤝 有 <b>${list.length}</b> 筆好友認證邀請等你確認</span>
                <span class="rule-hint-pill">展開／收合 ▾</span>
              </summary>
              <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px;">${cardsHtml}</div>
            </details>
          </div>
        `;
      }
      return `<div class="verify-alert-box">${cardsHtml}</div>`;
    },

    // --- 🏆 Viewer 終局 4 幕逐步頒獎典禮 ＆ 個人榮耀戰績紀念卡 ---
    async setCeremonyStage(stageNum) {
      return window.PartyDB.withLock("gm_ceremony_stage", async () => {
        const next = Math.min(4, Math.max(1, Number(stageNum) || 1));
        this.localCeremonyPreviewStage = 0;
        this.lastKnownCeremonyStage = next;
        await window.PartyDB.transactRow("config", "global", (cur) => {
          const curVal = (cur && cur.value) || this.data.globalCfg || CFG.DEFAULTS;
          return { key: "global", value: { ...CFG.DEFAULTS, ...curVal, ceremonyStage: next } };
        });
        if (next === 4) {
          window.PartyFX.playTone("win");
          window.PartyFX.haptic("heavy");
          window.PartyFX.launchFireworksShow({ celebration: false, durationMs: 3800 });
        } else {
          window.PartyFX.playTone("bell");
        }
        await this.refreshAll();
      });
    },

    renderViewerSettlementStage(ctx) {
      const { scoreboard, badgesAwarded, players, me, globalCfg, schedule, isGmUnlocked } = ctx;
      const g = { ...CFG.DEFAULTS, ...(globalCfg || {}) };
      const evTitle = g.eventTitle || "跨年英雄紀元";
      const dateRange = window.PartyEngine.getScheduleDateRangeLabel(schedule, g);
      const gmStage = Math.min(4, Math.max(1, Number(g.ceremonyStage) || 1));
      const viewStage =
        gmStage >= 4 && this.localCeremonyPreviewStage >= 1 && this.localCeremonyPreviewStage <= 4
          ? this.localCeremonyPreviewStage
          : gmStage;

      const crowns = (badgesAwarded || []).filter((b) => String(b.badge_code || "").startsWith("crown_"));
      const crownGroups = [];
      const crownGroupMap = {};
      crowns.forEach((c) => {
        if (!crownGroupMap[c.badge_code]) {
          crownGroupMap[c.badge_code] = {
            badge_code: c.badge_code,
            title: c.title,
            detail: c.detail,
            winners: [],
          };
          crownGroups.push(crownGroupMap[c.badge_code]);
        }
        crownGroupMap[c.badge_code].winners.push(c.player_id);
      });
      const myBadges = (badgesAwarded || []).filter((b) => b.player_id === me?.id);
      const playerMap = {};
      (players || []).forEach((p) => (playerMap[p.id] = p));

      const sortedFinal = scoreboard.sortedFinal || [];
      const myRow = scoreboard.byId[me?.id] || sortedFinal[0] || null;
      const podium23 = sortedFinal.filter((r) => r.finalRank === 2 || r.finalRank === 3);
      const champions = sortedFinal.filter((r) => r.finalRank === 1);

      const stageNames = [
        { s: 1, label: "1.王冠" },
        { s: 2, label: "2.大腿網" },
        { s: 3, label: "3.亞季軍" },
        { s: 4, label: "4.總冠軍" },
      ];

      // k: 倒序排列（最新揭曉的幕排在最頂部，無須滑到底部就能直接看到最新揭曉結果！）
      const stage1Html = `
        <!-- 第 1 幕：四大傳奇王冠得主（S4: 並列第一共享王冠並排在同一列） -->
        <div class="section-card" style="margin-bottom:14px;">
          <div class="section-title">👑 第 1 幕｜四大傳奇王冠得主 (+80 PT)</div>
          ${
            crownGroups.length > 0
              ? crownGroups
                  .map(
                    (grp) => `<div class="history-row" style="flex-wrap:wrap;gap:6px;">
                      <span>👑 <b>${esc(grp.title)}</b> — <b class="gold-text">${grp.winners.map((pid) => `👑 ${esc(playerMap[pid]?.name || pid)}`).join("、")}</b></span>
                      <span class="muted-xs">${esc(grp.detail)}</span>
                    </div>`
                  )
                  .join("")
              : g.seasonStatus === "settling"
              ? `<div class="muted-xs" style="color:#fde047;">⏳ 正在統計四大王冠與終局總榜，請稍候 1～2 秒…</div>`
              : `<div class="muted-xs">本場尚無符合條件之王冠紀錄</div>`
          }
        </div>
      `;

      const stage1TeaserHtml =
        viewStage < 2
          ? `<div class="empty-card" style="margin-bottom:14px;">
               <div style="font-size:32px;margin-bottom:6px;">🥁🤫</div>
               <div style="font-weight:800;color:#fde047;">下一幕即將揭曉：全場秘密大腿(×0.5) ＆ 二腿(×0.3) 關係網！</div>
               <div class="muted-xs" style="margin-top:4px;">快猜猜這幾天到底是誰在暗中抱你的大腿…等待主持人揭曉！</div>
             </div>`
          : "";

      const stage2InnerRows = (scoreboard.sortedRaw || [])
        .map(
          (r) => `<div class="history-row" style="flex-wrap:wrap;">
            <span><b>${esc(r.name)}</b> <small class="muted-xs">(原始 ${window.PartyEngine.fmtPt(r.baseScore)} PT)</small></span>
            <span class="muted-xs">🦵大腿：<b class="gold-text">${esc(r.thighName)}</b> (+${window.PartyEngine.fmtPt(r.thighBonus)}) ｜ 🦿二腿：<b class="cyan-text">${esc(r.secondThighName)}</b> (+${window.PartyEngine.fmtPt(r.secondBonus)})</span>
          </div>`
        )
        .join("");

      const stage2Html =
        viewStage >= 2
          ? viewStage >= 4
            ? `<!-- 第 4 幕已含完整總排名與大腿加分，第 2 幕改收合避免雙倍冗長！ -->
               <div class="section-card" style="margin-bottom:14px;">
                 <details data-detail-key="ceremony-act2">
                   <summary style="font-weight:800;cursor:pointer;color:#7dd3fc;">
                     🦵 展開回顧第 2 幕｜原始排名順序大腿網 ▾
                   </summary>
                   <div style="margin-top:8px;">${stage2InnerRows}</div>
                 </details>
               </div>`
            : `<!-- 第 2 幕：秘密大腿關係網大公開 -->
               <div class="section-card" style="margin-bottom:14px;">
                 <div class="section-title">🦵 第 2 幕｜全場秘密大腿(×0.5) ＆ 二腿(×0.3) 真相公開</div>
                 ${stage2InnerRows}
               </div>`
          : "";

      const stage2TeaserHtml =
        viewStage === 2
          ? `<div class="empty-card" style="margin-bottom:14px;">
               <div style="font-size:32px;margin-bottom:6px;">🥈🥉</div>
               <div style="font-weight:800;color:#fde047;">加計大腿分後大洗牌！即將揭曉決賽【季軍 #3 ＆ 亞軍 #2】！</div>
             </div>`
          : "";

      const stage3Html =
        viewStage >= 3 && viewStage < 4
          ? `<div class="section-card" style="margin-bottom:14px;">
               <div class="section-title">🥈🥉 第 3 幕｜決賽亞軍 ＆ 季軍得主揭曉！</div>
               ${
                 podium23.length > 0
                   ? podium23
                       .sort((a, b) => b.finalRank - a.finalRank)
                       .map((row) => {
                         const rankDelta = row.rawRank - row.finalRank;
                         const deltaBadge =
                           rankDelta > 0
                             ? `<span style="color:#6ee7b7;font-size:12px;">▲ 逆轉 +${rankDelta} 名</span>`
                             : rankDelta < 0
                             ? `<span style="color:#fda4af;font-size:12px;">▼ ${rankDelta} 名</span>`
                             : `<span class="muted-xs">持平</span>`;
                         return `
                           <div class="final-rank-card">
                             <div class="fr-top">
                               <div style="display:flex;align-items:center;gap:10px;">
                                 <span class="rank-num">${row.finalRank === 2 ? "🥈#2" : "🥉#3"}</span>
                                 ${avatarHtml(row.player, 42)}
                                 <div>
                                   <b>${esc(row.name)}</b> ${deltaBadge}
                                   <div class="muted-xs">原始排名 #${row.rawRank}（原始 ${window.PartyEngine.fmtPt(row.baseScore)} PT）</div>
                                 </div>
                               </div>
                               <div class="final-pt">${window.PartyEngine.fmtPt(row.finalScore)} <small>PT</small></div>
                             </div>
                           </div>
                         `;
                       })
                       .join("")
                   : `<div class="muted-xs">等待最終總冠軍一併揭曉！</div>`
               }
               <div class="empty-card" style="margin-top:12px;">
                 <div style="font-size:34px;margin-bottom:4px;">🥁🔥👑</div>
                 <div style="font-weight:900;font-size:17px;color:#fef08a;">全場屏息！！總冠軍 MVP 即將揭曉！！</div>
               </div>
             </div>`
          : "";

      // j: 已拿掉禮砲煙火按鈕
      const stage4Html =
        viewStage >= 4
          ? `<!-- 第 4 幕：總冠軍登基 ＋ 個人榮耀戰績紀念卡 ＋ 完整總排名 -->
             ${
               champions.length > 0
                 ? `<div class="trophy-mvp-banner">
                      <div style="font-size:42px;line-height:1.1;">👑🎆🏆</div>
                      <div class="eyebrow-tag" style="margin-top:6px;">GRAND CHAMPION MVP</div>
                      <h2 style="font-size:26px;color:#fef08a;margin:8px 0 4px;">
                        ${champions.map((c) => `👑 ${esc(c.name)}`).join("、")}
                      </h2>
                      <div style="font-size:20px;font-weight:900;color:#fff;">
                        決賽總積分 ${window.PartyEngine.fmtPt(champions[0].finalScore)} PT 稱霸全場！
                      </div>
                    </div>`
                 : ""
             }

             ${
               myRow
                 ? `<div class="souvenir-card">
                      <div class="souvenir-header">
                        <span class="eyebrow-tag">📸 個人榮耀戰績紀念卡（可截圖分享限動！）</span>
                        <div class="muted-xs" style="margin-top:4px;">《${esc(evTitle)}》｜ ${esc(dateRange)}</div>
                      </div>
                      <div class="souvenir-hero">
                        ${avatarHtml(myRow.player, 64)}
                        <div style="text-align:left;min-width:0;flex:1;">
                          <div style="font-size:20px;font-weight:900;color:#fff;">${esc(myRow.name)}</div>
                          <div class="gold-text" style="font-size:15px;">🏆 總決賽排名 第 #${myRow.finalRank} / ${scoreboard.totalPlayers} 名</div>
                          <div class="muted-xs">累積互動夥伴 ${myRow.interactionCount || 0} 人 ｜ 榮耀徽章 ${myBadges.length} 枚</div>
                        </div>
                        <div style="text-align:right;">
                          <div class="muted-xs">決賽總分</div>
                          <div style="font-size:26px;font-weight:900;color:#fef08a;line-height:1.1;">${window.PartyEngine.fmtPt(myRow.finalScore)}</div>
                          <div class="muted-xs">PT</div>
                        </div>
                      </div>
                      <div class="souvenir-grid">
                        <div class="souvenir-stat"><span>💰 個人原始分</span><b>${window.PartyEngine.fmtPt(myRow.baseScore)} PT (#${myRow.rawRank})</b></div>
                        <div class="souvenir-stat"><span>🦵 秘密大腿助攻</span><b>${esc(myRow.thighName)} (+${window.PartyEngine.fmtPt(myRow.thighBonus)})</b></div>
                        <div class="souvenir-stat"><span>🦿 秘密二腿助攻</span><b>${esc(myRow.secondThighName)} (+${window.PartyEngine.fmtPt(myRow.secondBonus)})</b></div>
                      </div>
                      ${
                        myBadges.length > 0
                          ? `<div class="part-chips" style="margin-top:10px;justify-content:center;">
                               ${myBadges
                                 .map((b) => `<span class="badge-earned">🏅 ${esc(b.title)}</span>`)
                                 .join("")}
                             </div>`
                          : ""
                      }
                    </div>`
                 : ""
             }

             <div class="section-card" style="margin-bottom:14px;">
               <div class="section-title">📊 最終決賽完整總排名（原始分 ＋ 大腿×0.5 ＋ 二腿×0.3）</div>
               ${sortedFinal
                 .map((row) => {
                   const rankDelta = row.rawRank - row.finalRank;
                   const deltaBadge =
                     rankDelta > 0
                       ? `<span style="color:#6ee7b7;font-size:12px;">▲ 逆轉 +${rankDelta} 名</span>`
                       : rankDelta < 0
                       ? `<span style="color:#fda4af;font-size:12px;">▼ ${rankDelta} 名</span>`
                       : `<span class="muted-xs">持平</span>`;
                   return `
                     <div class="final-rank-card ${row.finalRank === 1 ? "champion" : ""}">
                       <div class="fr-top">
                         <div style="display:flex;align-items:center;gap:10px;">
                           <span class="rank-num">#${row.finalRank}</span>
                           ${avatarHtml(row.player, 42)}
                           <div>
                             <b>${esc(row.name)}</b> ${deltaBadge}
                             <div class="muted-xs">原始排名 #${row.rawRank}（原始分 ${window.PartyEngine.fmtPt(row.baseScore)} PT）</div>
                           </div>
                         </div>
                         <div class="final-pt">${window.PartyEngine.fmtPt(row.finalScore)} <small>PT</small></div>
                       </div>
                       <div class="fr-thighs">
                         <span>🦵 大腿：<b>${esc(row.thighName)}</b> (+${window.PartyEngine.fmtPt(row.thighBonus)})</span>
                         <span>🦿 二腿：<b>${esc(row.secondThighName)}</b> (+${window.PartyEngine.fmtPt(row.secondBonus)})</span>
                       </div>
                     </div>
                   `;
                 })
                 .join("")}
             </div>`
          : "";

      return `
        <div class="nye-fireworks-card" style="margin-bottom:14px;">
          <div style="font-size:34px;">🏆 👑 🎉</div>
          <h2 style="color:#fde047;margin:4px 0;">《${esc(evTitle)}》終局頒獎典禮</h2>
          <p class="muted-xs">全場計分已鎖定（Viewer 典禮模式）｜ 進度：<b>第 ${viewStage} / 4 幕</b></p>

          ${
            isGmUnlocked
              ? `<div class="gm-inline-bar" style="margin-top:12px;text-align:left;">
                   <div class="sub-label" style="color:#fde047;">🎬 主辦人頒獎典禮控場台（點擊同步切換全場手機畫面）：</div>
                   <div class="ceremony-steps-grid" style="margin-top:6px;">
                     ${stageNames
                       .map(
                         (st) => `<button type="button" class="btn ${gmStage === st.s ? "btn-gold" : "btn-secondary"} btn-xs" onclick="PartyApp.setCeremonyStage(${st.s})">${st.label}</button>`
                       )
                       .join("")}
                   </div>
                   ${
                     gmStage < 4
                       ? `<button type="button" class="btn btn-gold btn-sm" style="width:100%;margin-top:8px;" onclick="PartyApp.setCeremonyStage(${gmStage + 1})">
                            🥁 揭曉下一幕 ➜ ${stageNames[gmStage]?.label || "總冠軍"}！
                          </button>`
                       : ""
                   }
                 </div>`
              : gmStage >= 4
              ? `<div class="ceremony-steps-grid" style="margin-top:10px;">
                   ${stageNames
                     .map(
                       (st) => `<button type="button" class="btn ${viewStage === st.s ? "btn-gold" : "btn-secondary"} btn-xs" onclick="PartyApp.localCeremonyPreviewStage=${st.s};PartyApp.render();">${st.label}</button>`
                     )
                     .join("")}
                 </div>`
              : ""
          }
        </div>

        ${stage4Html}
        ${stage3Html}
        ${stage2TeaserHtml}
        ${stage2Html}
        ${stage1TeaserHtml}
        ${stage1Html}
      `;
    },

    // ==================== l & h：個人紀錄清單按鈕彈窗 ＋ 主題遊戲投票＆順序明細回顧 ====================
    openMyClaimsListModal() {
      const ctx = this.getContext();
      if (!ctx?.me) return;
      const myApprovedClaims = (ctx.claims || [])
        .filter((c) => c.applicant_id === ctx.me.id && c.status === "approved")
        .sort((a, b) =>
          String(b.approved_at || b.updated_at || b.created_at || "").localeCompare(
            String(a.approved_at || a.updated_at || a.created_at || "")
          )
        );
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>🕵️ 已達成秘密任務＆認證紀錄（${myApprovedClaims.length} 筆）</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="max-height:62vh;overflow-y:auto;">
          ${
            myApprovedClaims.length === 0
              ? `<div class="muted-sm" style="padding:18px 0;text-align:center;">尚無已完成的秘密任務或神隊友打卡紀錄</div>`
              : myApprovedClaims
                  .map((c) => {
                    const tStr = this.formatShortTime(
                      c.approved_at || c.updated_at || c.created_at
                    );
                    return `<div class="history-row clickable-row" style="font-size:13px;" onclick="PartyApp.openClaimDetailModal('${esc(c.id)}', true)">
                      <div style="min-width:0;flex:1;">
                        <div><b>✅ ${esc(c.title)}</b></div>
                        <div class="muted-xs">🕒 達成時間：${esc(tStr || "剛剛")} ｜ 點擊查看投票明細 ▸</div>
                      </div>
                      <b style="color:#6ee7b7;flex-shrink:0;">+${c.points} PT</b>
                    </div>`;
                  })
                  .join("")
          }
        </div>
        <button class="btn btn-gold" style="width:100%;margin-top:12px;" onclick="PartyGamesUI.closeModal()">
          ✕ 關閉視窗
        </button>
      `;
    },

    openMyLedgerListModal() {
      const ctx = this.getContext();
      if (!ctx?.me) return;
      const myLedger = (ctx.ledger || []).filter((l) => l.player_id === ctx.me.id);
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>📜 我的個人積分存摺（共 ${myLedger.length} 筆）</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div class="muted-xs" style="margin-bottom:8px;">點擊任一筆紀錄可查看賽局／主題遊戲的投票、順序與得分細節：</div>
        <div style="max-height:62vh;overflow-y:auto;">
          ${
            myLedger.length === 0
              ? `<div class="muted-sm" style="padding:18px 0;text-align:center;">尚無積分變動紀錄</div>`
              : myLedger
                  .map((l) => {
                    const tStr = this.formatShortTime(l.created_at);
                    return `<div class="history-row clickable-row" style="font-size:13px;" onclick="PartyApp.openLedgerDetailModal('${esc(l.id)}', true)">
                      <div style="min-width:0;flex:1;">
                        <div>${esc(l.reason)}</div>
                        <div class="muted-xs">🕒 ${esc(tStr || "--:--")} ｜ 點擊查看明細 ▸</div>
                      </div>
                      <b style="color:${l.delta >= 0 ? "#6ee7b7" : "#fda4af"};flex-shrink:0;">${l.delta >= 0 ? `+${l.delta}` : l.delta} PT</b>
                    </div>`;
                  })
                  .join("")
          }
        </div>
        <button class="btn btn-gold" style="width:100%;margin-top:12px;" onclick="PartyGamesUI.closeModal()">
          ✕ 關閉視窗
        </button>
      `;
    },

    // ==================== j / m / p：歷史回顧與認證明細視窗 ====================
    openTableHistoryModal(tableId, fromLedgerList = false) {
      const ctx = this.getContext();
      const table = (ctx.tables || []).find((t) => t.id === tableId);
      if (!table) {
        this.toast("找不到該筆賽桌紀錄！");
        return;
      }
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      const gm = CFG.PARTY_GAMES.find((x) => x.id === table.game_type) || { icon: "🎲", name: table.game_type };
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>${gm.icon} 賽局歷史回顧</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="max-height:66vh;overflow-y:auto;">
          ${window.PartyGamesUI.renderTableOutcomeReviewHtml(table, ctx)}
        </div>
        <div class="${fromLedgerList ? "grid-2-btns" : ""}" style="margin-top:12px;">
          ${fromLedgerList ? `<button class="btn btn-secondary" onclick="PartyApp.openMyLedgerListModal()">← 返回存摺</button>` : ""}
          <button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.closeModal()">
            ✕ 關閉視窗
          </button>
        </div>
      `;
    },

    openClaimDetailModal(claimId, fromList = false) {
      const ctx = this.getContext();
      const claim = (ctx.claims || []).find((c) => c.id === claimId);
      if (!claim) {
        this.toast("找不到該筆認證紀錄！");
        return;
      }
      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));

      // 找出對應隱藏任務卡片全文（若有）
      let cardDesc = claim.card_text || "";
      if (!cardDesc && claim.mission_card_id) {
        const myM = (ctx.missions || []).find(
          (m) => m.player_id === claim.applicant_id && m.day_key === claim.day_key
        );
        const cardObj = (myM?.cards || []).find((x) => x.id === claim.mission_card_id);
        if (cardObj) cardDesc = cardObj.text;
      }

      // 合併 approvals_snapshot 與即時 claim_approvals
      const rawApprovals =
        Array.isArray(claim.approvals_snapshot) && claim.approvals_snapshot.length > 0
          ? claim.approvals_snapshot
          : (ctx.claimApprovals || []).filter((a) => a.claim_id === claim.id);
      const approvalByUser = {};
      rawApprovals.forEach((a) => {
        approvalByUser[a.approver_id] = a;
      });

      const voterRows = [];
      if (claim.target_id) {
        const ap = approvalByUser[claim.target_id];
        voterRows.push({
          pid: claim.target_id,
          name: playerMap[claim.target_id]?.name || ap?.approver_name || claim.target_id,
          roleLabel: "🎯 互動當事人",
          approved: Boolean(ap),
          timeTxt: ap ? this.formatFullTime(ap.approved_at || ap.created_at) : "等待確認中",
        });
      }
      const witnessSet = new Set(claim.witness_ids || []);
      Object.keys(approvalByUser).forEach((uid) => {
        if (uid !== claim.target_id && uid !== claim.applicant_id) witnessSet.add(uid);
      });
      [...witnessSet].forEach((wid) => {
        const ap = approvalByUser[wid];
        voterRows.push({
          pid: wid,
          name: playerMap[wid]?.name || ap?.approver_name || wid,
          roleLabel: "👀 現場見證人",
          approved: Boolean(ap),
          timeTxt: ap ? this.formatFullTime(ap.approved_at || ap.created_at) : "未按／其他見證人已先通過",
        });
      });

      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>🕵️ 任務／打卡認證明細</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div class="section-card" style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <b>${esc(claim.title)}</b>
            <span class="badge-pill pill-gold">+${claim.points} PT</span>
          </div>
          ${cardDesc ? `<div class="muted-sm" style="margin-top:6px;color:#e2e8f0;">📜 任務內容：${esc(cardDesc)}</div>` : ""}
          <div class="muted-xs" style="margin-top:8px;line-height:1.6;">
            <div>👤 申請玩家：<b>${esc(playerMap[claim.applicant_id]?.name || claim.applicant_id)}</b></div>
            <div>📨 發起時間：${esc(this.formatFullTime(claim.created_at))}</div>
            <div>✅ 解決入帳時間：<b class="gold-text">${
              claim.status === "approved"
                ? esc(this.formatFullTime(claim.approved_at || claim.updated_at || claim.created_at))
                : "⏳ 尚在等待認證中"
            }</b></div>
            ${claim.photo_url === "LINE_ALBUM" ? `<div>📸 拍照認證：已確認上傳派對群組相簿</div>` : ""}
          </div>
        </div>

        <div class="section-card">
          <div class="sub-label" style="margin-bottom:6px;">🗳️ 當事人 ＆ 見證人投票確認明細：</div>
          ${
            voterRows.length === 0
              ? `<div class="muted-xs">無見證人名單紀錄</div>`
              : voterRows
                  .map(
                    (v) => `<div class="history-row" style="font-size:12.5px;flex-wrap:wrap;gap:4px;">
                      <span>${v.roleLabel}：<b>${esc(v.name)}</b></span>
                      <span class="muted-xs" style="color:${v.approved ? "#6ee7b7" : "#94a3b8"};">
                        ${v.approved ? `✅ 已同意（${esc(v.timeTxt)}）` : `⏳ ${esc(v.timeTxt)}`}
                      </span>
                    </div>`
                  )
                  .join("")
          }
        </div>
        <div class="${fromList ? "grid-2-btns" : ""}" style="margin-top:12px;">
          ${
            fromList
              ? `<button class="btn btn-secondary" onclick="PartyApp.${fromList === "ledger" ? "openMyLedgerListModal" : "openMyClaimsListModal"}()">← 返回清單</button>`
              : ""
          }
          <button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.closeModal()">
            ✕ 關閉視窗
          </button>
        </div>
      `;
    },

    openLedgerDetailModal(ledgerId, fromList = false) {
      const ctx = this.getContext();
      const entry = (ctx.ledger || []).find((l) => l.id === ledgerId);
      if (!entry) {
        this.toast("找不到該筆存摺紀錄！");
        return;
      }
      const meta = entry.meta || {};
      // 1. 若關聯自由賽桌，直接開啟完整對戰歷史回顧！
      if (meta.tableId) {
        const tbl = (ctx.tables || []).find((t) => t.id === meta.tableId);
        if (tbl) {
          this.openTableHistoryModal(tbl.id, fromList);
          return;
        }
      }
      // 2. 若關聯秘密任務或神隊友打卡申請，直接開啟任務認證時間＆投票明細！
      if (meta.claimId) {
        const clm = (ctx.claims || []).find((c) => c.id === meta.claimId);
        if (clm) {
          this.openClaimDetailModal(clm.id, fromList ? "ledger" : false);
          return;
        }
      }
      // 向下相容舊格式 badgeId = `${code}_chore_...`
      if (entry.category === "badge" && String(entry.id || "").includes("chore_")) {
        const matchedClaim = (ctx.claims || []).find((c) => String(entry.id).endsWith(c.id));
        if (matchedClaim) {
          this.openClaimDetailModal(matchedClaim.id, fromList ? "ledger" : false);
          return;
        }
      }

      // 3. 主題遊戲／徽章／新年簽到禮／初始榮譽分／GM調整 完整存摺憑證回顧（含投票＆順序細節！）
      const playerMap = {};
      (ctx.players || []).forEach((p) => (playerMap[p.id] = p));
      const pName = (pid) => playerMap[pid]?.name || pid;
      let extraHtml = "";
      if (meta.sessionId) {
        const s = (ctx.themeSessions || []).find((x) => x.id === meta.sessionId);
        if (s) {
          const dynThemeList = window.ThemeGamesUI?.getDynamicThemeList
            ? window.ThemeGamesUI.getDynamicThemeList(ctx.globalCfg)
            : window.ThemeGamesUI?.THEME_LIST || [];
          const tMeta = dynThemeList.find((x) => x.id === s.theme_type) || {
            icon: "🎪",
            name: s.theme_type,
          };
          const sLedgers = (ctx.ledger || []).filter(
            (l) => l.meta?.sessionId === s.id && l.player_id === entry.player_id
          );
          const totalInSession = sLedgers.reduce((acc, x) => acc + (Number(x.delta) || 0), 0);
          const st = s.state || {};
          const partNames = (s.participants || []).map((id) => esc(pName(id))).join("、");

          // e: 依據各主題遊戲類型整理「投票與順序」完整細節
          let themeProcessHtml = "";
          if (s.theme_type === "undercover") {
            const targetSeq = meta.gameSeq || st.gameSeq || 1;
            const gh = (st.gameHistory || []).find((g) => g.gameSeq === targetSeq) ||
              (st.gameOver && (st.gameSeq || 1) === targetSeq ? st : null);
            const rHist = (st.roundHistory || []).filter((h) => (h.gameSeq || 1) === targetSeq);
            const isFinishedGame = Boolean(gh);
            if (isFinishedGame && gh.roles) {
              const roleBadgeTxt = (t) => (t === "spy" ? "😈臥底" : t === "blank" ? "⬜白板" : "🛡️平民");
              themeProcessHtml += `
                <div class="toast-inline" style="margin-top:8px;font-size:12px;">
                  <div><b>🃏 全員身分揭曉</b>（平民詞：<b>${esc(gh.civWord || "")}</b> ／ 臥底詞：<b>${esc(gh.spyWord || "")}</b>）</div>
                  <div style="margin-top:4px;line-height:1.6;">
                    ${Object.entries(gh.roles)
                      .map(([pid, r]) => `${esc(pName(pid))}（${roleBadgeTxt(r.type)}${r.type === "blank" ? "" : `・${esc(r.word)}`}）`)
                      .join("、")}
                  </div>
                </div>
              `;
            }
            if (rHist.length > 0) {
              themeProcessHtml += `
                <div style="margin-top:8px;">
                  <div class="sub-label">🎙️ 各輪發言順序 ＆ 投票細節（共 ${rHist.length} 輪）：</div>
                  ${rHist
                    .map((h) => {
                      const spk = (h.speakOrder || []).map((id, i) => `${i + 1}.${esc(pName(id))}`).join(" ➜ ");
                      const tallyTxt = (h.tally || []).map((x) => `${esc(pName(x.pid))} ${x.cnt}票`).join("、");
                      const voteTxt = isFinishedGame
                        ? (h.votes || [])
                            .map((v) => `${esc(pName(v.voterId))} ➜ ${esc(pName(v.targetId))}`)
                            .join("、")
                        : "（本局進行中，結束後公開誰投誰明細）";
                      return `<div class="toast-inline" style="margin-top:5px;font-size:11.5px;line-height:1.55;">
                        <div><b>第 ${h.round} 輪</b>${h.tied ? "（⚖️平手重投）" : h.eliminatedId ? ` ➜ 淘汰 <b>${esc(pName(h.eliminatedId))}</b>` : ""}</div>
                        <div class="muted-xs">🎙️ 順序：${spk || "--"}</div>
                        ${tallyTxt ? `<div class="muted-xs">📊 票數：${tallyTxt}</div>` : ""}
                        <div class="muted-xs">🗳️ 投票：${voteTxt || "無人投票"}</div>
                      </div>`;
                    })
                    .join("")}
                </div>
              `;
            }
          } else if (s.theme_type === "poll_minority") {
            const pHist = (st.roundHistory || []).filter((h) => !meta.stepKey || h.stepKey === meta.stepKey);
            const showHist = pHist.length > 0 ? pHist : (st.roundHistory || []);
            if (showHist.length > 0) {
              themeProcessHtml += `
                <div style="margin-top:8px;">
                  <div class="sub-label">🗳️ 匿名票選結果細節：</div>
                  ${showHist
                    .map((h) => {
                      const tStr = (h.tally || [])
                        .map((x, idx) => `#${idx + 1} ${esc(pName(x.pid))}(${x.cnt}票)`)
                        .join(" ｜ ");
                      return `<div class="toast-inline" style="margin-top:5px;font-size:11.5px;line-height:1.55;">
                        <div><b>Q${h.roundSeq || ""}：${esc(h.question || "")}</b></div>
                        <div class="muted-xs">📊 票數順位：${tStr || "無票"}（共 ${h.totalVotes || 0} 票）</div>
                      </div>`;
                    })
                    .join("")}
                </div>
              `;
            }
          } else if (s.theme_type === "wavelength") {
            const wHist = (st.roundHistory || []).filter((h) => !meta.stepKey || h.stepKey === meta.stepKey);
            const showHist = wHist.length > 0 ? wHist : (st.roundHistory || []);
            if (showHist.length > 0) {
              themeProcessHtml += `
                <div style="margin-top:8px;">
                  <div class="sub-label">📡 各輪刻度猜測順位：</div>
                  ${showHist
                    .map((h) => {
                      const gStr = (h.guesses || [])
                        .map((g, i) => `${i + 1}.${esc(pName(g.playerId))} 猜${g.val}(差${g.diff}, +${g.pts})`)
                        .join(" ｜ ");
                      return `<div class="toast-inline" style="margin-top:5px;font-size:11.5px;line-height:1.55;">
                        <div><b>第 ${h.roundSeq || 1} 輪</b>｜發訊員：${esc(pName(h.presenterId))}｜靶心：<b>${h.target}</b></div>
                        <div class="muted-xs">🎯 順位：${gStr || "--"}</div>
                      </div>`;
                    })
                    .join("")}
                </div>
              `;
            }
          } else if (s.theme_type === "share_2026_2027") {
            const shHist = (st.roundHistory || []).filter((h) => !meta.stepKey || h.stepKey === meta.stepKey);
            const showHist = shHist.length > 0 ? shHist : (st.roundHistory || []);
            if (showHist.length > 0) {
              themeProcessHtml += `
                <div style="margin-top:8px;">
                  <div class="sub-label">🌟 題目與大家盲猜紀錄：</div>
                  ${showHist
                    .map((h) => {
                      const gStr = (h.guesses || [])
                        .map((g) => `${esc(pName(g.playerId))} 猜主人:${esc(pName(g.ownerPick))}(+${g.pts})`)
                        .join("、");
                      return `<div class="toast-inline" style="margin-top:5px;font-size:11.5px;line-height:1.55;">
                        <div><b>【${esc(h.year || "")}】${esc(h.story || "")}</b>（題主：${esc(pName(h.ownerId))}）</div>
                        <div class="muted-xs">✅ 真細節：${esc(h.trueOption || "")}</div>
                        ${gStr ? `<div class="muted-xs">🗳️ 投票：${gStr}</div>` : ""}
                      </div>`;
                    })
                    .join("")}
                </div>
              `;
            }
          } else if (s.theme_type === "physical_6stages" && st.stageWinners) {
            const stgStr = Object.entries(st.stageWinners)
              .filter(([, col]) => col === "red" || col === "blue")
              .map(([no, col]) => `第${no}關:${col === "red" ? "🔴紅隊" : "🔵藍隊"}`)
              .join(" ｜ ");
            if (stgStr) {
              themeProcessHtml += `<div class="toast-inline" style="margin-top:8px;font-size:12px;">🏓 各關勝負：${stgStr}</div>`;
            }
          } else if (s.theme_type === "find_figurine" && st.winnerBanner) {
            themeProcessHtml += `<div class="toast-inline" style="margin-top:8px;font-size:12px;">🏃‍♂️ ${esc(st.winnerBanner)}</div>`;
          }

          extraHtml = `
            <div class="section-card" style="margin-top:10px;">
              <div class="sub-label">${tMeta.icon} 所屬主題場次：【${esc(tMeta.name)}】</div>
              <div class="muted-xs" style="margin-top:4px;">參與夥伴（${(s.participants || []).length} 人）：${partNames || "--"}</div>
              <div class="muted-xs" style="margin-top:3px;">你在本場累積共拿 <b class="gold-text">+${totalInSession} PT</b>（${sLedgers.length} 筆得分）</div>
              ${themeProcessHtml}
              <div style="margin-top:8px;max-height:150px;overflow-y:auto;">
                ${sLedgers
                  .map(
                    (sl) => `<div class="history-row" style="font-size:12px;">
                      <span>${esc(sl.reason)} <small class="muted-xs">(${esc(this.formatShortTime(sl.created_at))})</small></span>
                      <b style="color:#6ee7b7;">+${sl.delta} PT</b>
                    </div>`
                  )
                  .join("")}
              </div>
            </div>
          `;
        }
      } else if (meta.detail) {
        extraHtml = `<div class="toast-inline" style="margin-top:10px;">🏅 達成說明：${esc(meta.detail)}</div>`;
      } else if (meta.approvals && Array.isArray(meta.approvals)) {
        extraHtml = `
          <div class="section-card" style="margin-top:10px;">
            <div class="sub-label">🗳️ 認證通過名單：</div>
            ${meta.approvals
              .map(
                (a) => `<div class="history-row" style="font-size:12px;">
                  <span>${esc(playerMap[a.approver_id]?.name || a.approver_name || a.approver_id)}</span>
                  <span class="muted-xs">✅ ${esc(this.formatFullTime(a.approved_at))}</span>
                </div>`
              )
              .join("")}
          </div>
        `;
      }

      const categoryNames = {
        initial: "🎉 報到紀念榮譽分",
        party_play: "👏 賽桌完賽鼓勵",
        party_entry: "🎮 賽桌參賽紀錄",
        party_win: "🏆 賽桌獲勝獎勵",
        party_refund: "⚖️ 賽桌平手獎勵",
        happy_bonus: "🔥 限時加成獎勵",
        cheer_entry: "📣 場邊應援紀錄",
        cheer_win: "📣 場邊預測命中",
        cheer_refund: "⚖️ 場邊預測平手",
        mission: "🕵️ 個人秘密任務",
        badge: "🎖️ 榮耀成就徽章",
        theme: "🎪 主題團康遊戲",
        nye_gift: "🎆 新年開運簽到禮",
        gm_adjust: "👑 主辦人積分調整",
      };

      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>📜 積分存摺明細回顧</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="max-height:66vh;overflow-y:auto;">
          <div class="section-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span class="scene-pill pill-cyan">${esc(categoryNames[entry.category] || entry.category || "積分紀錄")}</span>
              <b style="font-size:18px;color:${entry.delta >= 0 ? "#6ee7b7" : "#fda4af"};">
                ${entry.delta >= 0 ? `+${entry.delta}` : entry.delta} PT
              </b>
            </div>
            <div style="font-size:15px;font-weight:800;margin-top:8px;">${esc(entry.reason)}</div>
            <div class="muted-xs" style="margin-top:8px;line-height:1.6;">
              <div>🕒 入帳時間：<b>${esc(this.formatFullTime(entry.created_at))}</b></div>
              <div>📅 歸屬活動日：${esc(entry.day_key || "--")}</div>
            </div>
          </div>
          ${extraHtml}
        </div>
        <div class="${fromList ? "grid-2-btns" : ""}" style="margin-top:12px;">
          ${fromList ? `<button class="btn btn-secondary" onclick="PartyApp.openMyLedgerListModal()">← 返回存摺</button>` : ""}
          <button class="btn btn-gold" style="width:100%;" onclick="PartyGamesUI.closeModal()">
            ✕ 關閉視窗
          </button>
        </div>
      `;
    },

    // ==================== 個人互動與認證 Actions ====================
    openAvatarPickerModal() {
      const ctx = this.getContext();
      if (!ctx.me) return;
      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      const emojis = CFG.AVATAR_EMOJIS || ["🦊", "🐶", "🐱", "🐼"];
      modal.classList.remove("hidden");
      box.innerHTML = `
        <div class="modal-head">
          <h3>📷 更換我的個人照片 ／ 頭貼</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div style="text-align:center;margin-bottom:12px;">
          <div style="margin-bottom:8px;">${avatarHtml(ctx.me, 72)}</div>
          <input type="file" id="profile-avatar-file" accept="image/*" style="display:none;" onchange="PartyApp.handleProfileAvatarUpload(this)">
          <button type="button" class="btn btn-gold btn-sm" style="width:100%;" onclick="document.getElementById('profile-avatar-file').click()">
            📷 上傳手機相簿照片 ／ 自拍新頭貼
          </button>
        </div>
        <p class="muted-xs" style="margin-bottom:8px;">或點選預設可愛圖示：</p>
        <div class="emoji-picker-grid">
          ${emojis
            .map(
              (em) => `<button type="button" class="emoji-pick-btn ${ctx.me.avatar === em ? "selected" : ""}" onclick="PartyApp.selectMyEmojiAvatar('${em}')">${em}</button>`
            )
            .join("")}
        </div>
      `;
    },

    async handleProfileAvatarUpload(inputEl) {
      const file = inputEl && inputEl.files && inputEl.files[0];
      try {
        return await window.PartyDB.withLock("my_avatar", async () => {
          const ctx = this.getContext();
          if (!file || !ctx.me) return;
          try {
            this.toast("📷 正在壓縮上傳大頭貼…");
            const url = await window.PartyDB.uploadAvatar(file);
            await window.PartyDB.update("players", `id=eq.${encodeURIComponent(ctx.me.id)}`, {
              avatar: url,
            });
            window.PartyGamesUI.closeModal();
            window.PartyFX.haptic("medium");
            this.toast("✨ 已更新個人照片大頭貼！");
            await this.refreshAll();
          } catch (e) {
            this.toast((e && e.message) || "照片上傳失敗，請重試！");
          }
        });
      } finally {
        if (inputEl) inputEl.value = "";
      }
    },

    async selectMyEmojiAvatar(emoji) {
      return window.PartyDB.withLock("my_avatar", async () => {
        const ctx = this.getContext();
        if (!ctx.me) return;
        try {
          await window.PartyDB.update("players", `id=eq.${encodeURIComponent(ctx.me.id)}`, {
            avatar: emoji,
          });
          window.PartyGamesUI.closeModal();
          window.PartyFX.haptic("medium");
          this.toast(`✨ 已更換頭貼為 ${emoji}！`);
          await this.refreshAll();
        } catch (_) {
          this.toast("⚠️ 網路不穩，頭貼更新失敗，請重試！");
        }
      });
    },

    async saveMyShareCards() {
      return window.PartyDB.withLock("save_share_cards", async () => {
        const ctx = this.getContext();
        if (!ctx.me) return;
        const v = (id) => document.getElementById(id)?.value.trim() || "";
        const s26 = {
          story: v("sh26-story"),
          trueFact: v("sh26-true"),
          fakeFacts: [
            v("sh26-f1") || "其實那天還遇到明星",
            v("sh26-f2") || "結果花了三倍預算",
            v("sh26-f3") || "最後是靠猜拳決定的",
          ],
        };
        const s27 = {
          story: v("sh27-story"),
          trueFact: v("sh27-true"),
          fakeFacts: [
            v("sh27-f1") || "已經偷偷報名繳費了",
            v("sh27-f2") || "是為了跟朋友約好挑戰成功吃大餐",
            v("sh27-f3") || "準備拉在場某個人一起去",
          ],
        };
        const lbA = ctx.globalCfg?.shareLabelA || "2026 回顧";
        const lbB = ctx.globalCfg?.shareLabelB || "2027 展望";
        if (!s26.story || !s26.trueFact || !s27.story || !s27.trueFact) {
          this.toast(`請至少填寫 ${lbA} 與 ${lbB} 的「故事/願望標題」與「1 個真實細節」！`);
          return;
        }
        const allTexts = [
          s26.story,
          s26.trueFact,
          ...s26.fakeFacts,
          s27.story,
          s27.trueFact,
          ...s27.fakeFacts,
        ];
        if (allTexts.some((txt) => this.containsObjectionableText(txt))) {
          this.toast("🚫 分享內容包含不雅或違規字詞，請修改後再儲存！");
          return;
        }
        await window.PartyDB.update("players", `id=eq.${encodeURIComponent(ctx.me.id)}`, {
          share_2026: s26,
          share_2027: s27,
        });
        document.querySelectorAll("[data-dirty]").forEach((el) => delete el.dataset.dirty);
        this._forceCloseDetailKey = "share-form";
        window.PartyFX.playTone("bell");
        this.toast(`✅ ${lbA} & ${lbB} 分享卡已加密儲存！`);
        await this.refreshAll();
      });
    },

    async testPushAndSound() {
      return window.PartyDB.withLock("test_push_sound", async () => {
        const ctx = this.getContext();
        if (!ctx.me) return;
        // 1. 先請求系統通知權限（確保 Android 13+ POST_NOTIFICATIONS 已授權）再播放音效＋震動
        try {
          await window.PartyFX.requestNotifyPermission();
        } catch (_) {}
        window.PartyFX.unlockAudio();
        window.PartyFX.playTone("win");
        window.PartyFX.haptic("heavy");
        // 先讓測試鈴聲完整播完，再彈出系統推播橫幅（避免 iOS 通知搶走音訊焦點）
        await new Promise((r) => setTimeout(r, 650));
        try {
          await window.PartyFX.notify(
            "🎉 跨年英雄紀元推播測試成功！",
            `${ctx.me.name}，你的手機通知橫幅與派對音效皆已就緒！`,
            { action: "open_stage" }
          );
        } catch (_) {}
        await window.PartyDB.update("players", `id=eq.${encodeURIComponent(ctx.me.id)}`, {
          push_tested: true,
        });
        this.toast("✅ 測試音效與系統推播通知已發送！");
        await this.refreshAll();
      });
    },

    // --- 隱藏任務抽卡／重抽／鎖定／申請認證 ---
    async ensureTodayMissions() {
      const ctx = this.getContext();
      const dayKey = this.getEffectiveDayKey(ctx);
      const completedIds = (ctx.claims || [])
        .filter((c) => c.applicant_id === ctx.me.id && c.mission_card_id && c.status !== "rejected")
        .map((c) => c.mission_card_id);
      const cards = window.PartyEngine.drawMissionCards(ctx.questionBanks, completedIds, 3);
      await window.PartyDB.upsert(
        "missions",
        [
          {
            id: `${ctx.me.id}_${dayKey}`,
            player_id: ctx.me.id,
            day_key: dayKey,
            cards,
            rerolls_used: 0,
            locked: false,
          },
        ],
        { ignoreDuplicates: true }
      );
      await this.refreshAll();
    },

    async rerollSingleMission(cardIdx) {
      return window.PartyDB.withLock("reroll_msn", async () => {
        const ctx = this.getContext();
        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        if (g.seasonStatus === "settled" || g.seasonStatus === "settling" || ctx.sceneInfo?.scene === "viewer") {
          this.toast("🏆 活動已進入終局結算，無法再重抽任務囉！");
          return;
        }
        const dayKey = this.getEffectiveDayKey(ctx);
        const mid = `${ctx.me.id}_${dayKey}`;
        const maxRerolls = g.maxMissionRerollsPerDay || 3;
        let outOfRerolls = false;
        const tx = await window.PartyDB.transactRow("missions", mid, (cur) => {
          outOfRerolls = false;
          if (!cur || cur.locked) return undefined;
          if ((cur.rerolls_used || 0) >= maxRerolls) {
            outOfRerolls = true;
            return undefined;
          }
          const handIds = new Set((cur.cards || []).map((c) => c.id));
          const excludeIds = new Set([
            ...handIds,
            ...(ctx.claims || [])
              .filter((c) => c.applicant_id === ctx.me.id && c.mission_card_id && c.status !== "rejected")
              .map((c) => c.mission_card_id),
          ]);
          let fresh = window.PartyEngine.drawMissionCards(
            ctx.questionBanks,
            [...excludeIds],
            1
          )[0];
          // 題庫偏少時即使排除歷史已完成張數後見底，也絕不可抽到與手上其他卡片重複的 ID！
          if (!fresh || handIds.has(fresh.id)) {
            fresh = window.PartyEngine.drawMissionCards(
              ctx.questionBanks,
              [...handIds],
              1
            )[0];
          }
          if (!fresh || handIds.has(fresh.id)) return undefined;
          const nextCards = [...(cur.cards || [])];
          nextCards[cardIdx] = fresh;
          cur.cards = nextCards;
          cur.rerolls_used = (cur.rerolls_used || 0) + 1;
          return cur;
        });
        if (outOfRerolls) {
          this.toast("今日免費重抽次數已用完！");
        } else if (tx.committed) {
          window.PartyFX.haptic("medium");
        }
        await this.refreshAll();
      });
    },

    confirmLockMyMissions() {
      this.confirmModal(
        "🔒 鎖定今日 3 張隱藏任務？",
        "鎖定後今天就不能再重抽替換囉！\n確定要選這 3 張任務正式開始行動嗎？",
        "🔒 確定鎖定開解",
        () => this.lockMyMissions(),
        false
      );
    },

    async lockMyMissions() {
      const ctx = this.getContext();
      const dayKey = this.getEffectiveDayKey(ctx);
      const mid = `${ctx.me.id}_${dayKey}`;
      await window.PartyDB.update("missions", `id=eq.${encodeURIComponent(mid)}`, {
        locked: true,
      });
      window.PartyFX.playTone("bell");
      this.toast("🔒 今日隱藏任務已鎖定！快去找朋友自然互動解任務吧！");
      await this.refreshAll();
    },

    openMissionClaimModal(cardId) {
      const ctx = this.getContext();
      const dayKey = this.getEffectiveDayKey(ctx);
      const myM = (ctx.missions || []).find((m) => m.id === `${ctx.me.id}_${dayKey}`);
      const card = (myM?.cards || []).find((c) => c.id === cardId);
      if (!card) return;
      const others = (ctx.players || []).filter((p) => p.id !== ctx.me.id);
      if (others.length < 2) {
        this.toast("需要現場至少有「1 位互動當事人 + 1 位見證人」（共至少 3 位玩家）才能發起雙重認證喔！");
        return;
      }

      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      if (!modal || !box) return;
      modal.classList.remove("hidden");

      box.innerHTML = `
        <div class="modal-head">
          <h3>🕵️ 申請隱藏任務達成認證</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <div class="toast-inline" style="margin-bottom:10px;">【${esc(card.tag)}】${esc(card.text)}</div>

        <label class="sub-label">1. 選擇「互動當事人本人」：</label>
        <select id="clm-target" class="input-dark" style="margin-bottom:10px;" onchange="PartyApp.syncMissionTargetWitnessUI()">
          ${others.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}
        </select>

        <label class="sub-label">2. 勾選「現場見證人」（至少勾 1 位，可多勾幾位讓大家誰先看到都能幫你按確認！）：</label>
        <div class="owner-pick-grid" style="margin-bottom:10px;">
          ${others
            .map(
              (p, idx) => `<label class="chip-select msn-wit-lbl" data-pid="${esc(p.id)}" style="display:flex;align-items:center;gap:5px;">
                <input type="checkbox" class="msn-wit-chk" value="${esc(p.id)}" ${idx === 1 ? "checked" : ""}>
                <span>${esc(p.name)}</span>
              </label>`
            )
            .join("")}
        </div>

        ${
          card.needPhoto
            ? `<label class="line-check-box">
                 <input type="checkbox" id="clm-line-chk">
                 <span>📸 我已拍下認證照片並上傳至 <b>派對群組相簿</b>（App 免傳照片不卡頓！）</span>
               </label>`
            : ""
        }

        <button class="btn btn-gold" style="width:100%;" onclick="PartyApp.submitMissionClaim('${escJsAttr(card.id)}','${escJsAttr(card.tag)}', ${Boolean(card.needPhoto)})">
          📨 送出請當事人＆見證人按確認
        </button>
      `;
      this.syncMissionTargetWitnessUI();
    },

    syncMissionTargetWitnessUI() {
      const targetId = document.getElementById("clm-target")?.value || "";
      document.querySelectorAll(".msn-wit-lbl").forEach((lbl) => {
        const pid = lbl.getAttribute("data-pid");
        const chk = lbl.querySelector("input.msn-wit-chk");
        if (!chk) return;
        if (pid === targetId) {
          chk.checked = false;
          chk.disabled = true;
          lbl.style.opacity = "0.4";
        } else {
          chk.disabled = false;
          lbl.style.opacity = "1";
        }
      });
    },

    async submitMissionClaim(cardId, cardTag, needPhoto) {
      return window.PartyDB.withLock(`msn_claim_${cardId}`, async () => {
        const ctx = this.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling" || ctx.sceneInfo?.scene === "viewer") {
          this.toast("🏆 活動已進入終局結算鎖定，無法再申請任務積分！");
          window.PartyGamesUI.closeModal();
          return;
        }
        const targetId = document.getElementById("clm-target")?.value || "";
        const witnessIds = [...document.querySelectorAll(".msn-wit-chk:checked")]
          .map((el) => el.value)
          .filter((id) => id && id !== targetId);
        if (!targetId || witnessIds.length < 1) {
          this.toast("請至少勾選 1 位「當事人以外」的現場見證人喔！");
          return;
        }
        let photoUrl = "";
        if (needPhoto) {
          const lineChecked = Boolean(document.getElementById("clm-line-chk")?.checked);
          if (!lineChecked) {
            this.toast("📸 此為拍照類任務，請先將照片傳到派對群組相簿並打勾確認！");
            return;
          }
          photoUrl = "LINE_ALBUM";
        }

        const g = { ...CFG.DEFAULTS, ...(ctx.globalCfg || {}) };
        const dayKey = this.getEffectiveDayKey(ctx);
        const myM = (ctx.missions || []).find((m) => m.id === `${ctx.me.id}_${dayKey}`);
        const cardObj = (myM?.cards || []).find((c) => c.id === cardId);

        // f: 從雲端強制檢查，若該任務卡已送出或已完成認證，絕不可重複建立第二次申請！
        const freshClaims = await window.PartyDB.select(
          "claims",
          `applicant_id=eq.${encodeURIComponent(ctx.me.id)}`,
          { forceNetwork: true }
        ).catch(() => ctx.claims || []);
        const dup = (freshClaims || []).some(
          (c) =>
            c.applicant_id === ctx.me.id &&
            c.mission_card_id === cardId &&
            c.day_key === dayKey &&
            c.status !== "rejected"
        );
        if (dup) {
          this.toast("ℹ️ 這張任務已經送出或已完成認證囉！");
          window.PartyGamesUI.closeModal();
          await this.refreshAll();
          return;
        }
        const claimId = `clm_${ctx.me.id}_${cardId}_${dayKey}`;
        const claimCreatedAt = new Date(window.PartyDB.serverNowMs).toISOString();
        const claimKey = `${claimId}_${claimCreatedAt}`;

        await window.PartyDB.upsert(
          "claims",
          [
            {
              id: claimId,
              claim_type: "hidden_mission",
              applicant_id: ctx.me.id,
              title: `隱藏任務【${cardTag}】`,
              card_text: cardObj?.text || "",
              points: Number(g.hiddenMissionPoints) || 35,
              target_id: targetId,
              witness_ids: witnessIds,
              required_approvals: 2,
              photo_url: photoUrl,
              day_key: dayKey,
              mission_card_id: cardId,
              status: "pending",
              created_at: claimCreatedAt,
            },
          ],
          { ignoreDuplicates: true }
        );

        window.PartyDB.pushNotifEvent({
          kind: "claim_new",
          actorId: ctx.me.id,
          targetIds: [...new Set([targetId, ...witnessIds].filter(Boolean))],
          title: "🕵️ 收到好友認證請求！",
          body: `${ctx.me.name || "朋友"} 請你幫忙確認「隱藏任務【${cardTag}】」，點此直接幫他認證！`,
          payload: { action: "verify_claim", claimId, claimKey },
          dedupBucket: "claims",
          dedupKey: claimKey,
        });
        window.PartyGamesUI.closeModal();
        window.PartyFX.playTone("bell");
        this.toast("📨 已送出認證請求！若選錯人可於通過前點「撤回重選見證人」！");
        await this.refreshAll();
      });
    },

    // f: 申請人主動撤回重選見證人（雲端 CAS 鎖保護：一旦 status === 'approved' 絕對禁止撤回刪除！）
    async cancelMyPendingClaim(claimId) {
      return window.PartyDB.withLock(`cancel_clm_${claimId}`, async () => {
        const ctx = this.getContext();
        const tx = await window.PartyDB.transactRow("claims", claimId, (cur) => {
          if (!cur) return undefined;
          if (cur.applicant_id !== ctx.me?.id) return undefined;
          if (cur.status !== "pending") return undefined;
          return null;
        });
        if (!tx.committed) {
          if (tx.snapshot && tx.snapshot.status === "approved") {
            this.toast("🎉 該任務剛剛已經認證通過並入帳，無法撤回囉！");
          }
          await this.refreshAll();
          return;
        }
        await window.PartyDB.remove(
          "claim_approvals",
          `claim_id=eq.${encodeURIComponent(claimId)}`
        );
        this.seenClaimIds.delete(claimId);
        window.PartyFX.haptic("medium");
        this.toast("↺ 已撤回該筆認證申請！原見證人畫面已同步移除，你可以重新選擇見證人囉！");
        await this.refreshAll();
      });
    },

    // f: 被點名的當事人／見證人退回重選（雲端 CAS 鎖保護：若已通過認證則絕不可退回刪除！）
    async rejectClaim(claimId) {
      return window.PartyDB.withLock(`reject_clm_${claimId}`, async () => {
        const tx = await window.PartyDB.transactRow("claims", claimId, (cur) => {
          if (!cur || cur.status !== "pending") return undefined;
          return null;
        });
        if (!tx.committed) {
          if (tx.snapshot && tx.snapshot.status === "approved") {
            this.toast("🎉 該筆認證剛剛已完成通過並入帳！");
          }
          await this.refreshAll();
          return;
        }
        await window.PartyDB.remove(
          "claim_approvals",
          `claim_id=eq.${encodeURIComponent(claimId)}`
        );
        this.seenClaimIds.delete(claimId);
        window.PartyFX.haptic("medium");
        this.toast("↩️ 已退回該筆認證邀請，方便對方重新選擇正確見證人！");
        await this.refreshAll();
      });
    },

    // --- 民宿神隊友 & 晨間陽光鳥申請（神隊友 08:00 刷新；晨間陽光鳥嚴格限 06:30～09:00 自然日每日 1 次！） ---
    openChoreClaimModal(badgeCode) {
      const ctx = this.getContext();
      if (!ctx?.me) return;
      const badge = CFG.BADGE_CATALOG.find((b) => b.code === badgeCode);
      if (!badge) return;
      const isMb = badgeCode === "morning_bird";
      const mbInfo = this.getMorningBirdWindowInfo(ctx);
      if (isMb && !mbInfo.open) {
        this.toast(`⏰【晨間陽光鳥】僅限每天早上 06:30～09:00 開放打卡喔（目前 ${mbInfo.timeStr}）！`);
        return;
      }
      const dayKey = isMb ? mbInfo.calDate : this.getEffectiveDayKey(ctx);

      const todayClaims = (ctx.claims || []).filter(
        (c) =>
          c.applicant_id === ctx.me.id &&
          c.badge_code === badgeCode &&
          c.status !== "rejected" &&
          (isMb
            ? this.getMorningBirdCalDate(c, dayKey) === dayKey
            : (c.day_key || this.getMorningBirdCalDate(c, dayKey)) === dayKey)
      );
      if (todayClaims.length >= (badge.dailyLimit || 1)) {
        this.toast(
          isMb
            ? `✅ 今日（${dayKey}）已申請過【${badge.name}】囉（每日早上限領 1 次）！`
            : `✅ 今日（${dayKey}）已申請過【${badge.name}】囉（每日限領 1 次，明日 08:00 刷新）！`
        );
        return;
      }

      const others = (ctx.players || []).filter((p) => p.id !== ctx.me.id);
      if (others.length < badge.needWitness) {
        this.toast(`需要至少 ${badge.needWitness} 位其他夥伴在場才能認證！`);
        return;
      }

      const modal = document.getElementById("party-modal");
      const box = document.getElementById("party-modal-body");
      modal.classList.remove("hidden");

      box.innerHTML = `
        <div class="modal-head">
          <h3>${badge.icon} 申請【${esc(badge.name)}】(+${badge.points} PT)</h3>
          <button class="btn-close" onclick="PartyGamesUI.closeModal()">✕</button>
        </div>
        <p class="muted-sm" style="margin-bottom:8px;">${esc(badge.desc)}</p>
        <div class="field-hint">💡 補充說明舉例：幫忙收拾火鍋碗盤 ／ 幫大家訂飲料</div>
        <input id="chore-note" class="input-dark" style="margin-bottom:10px;" placeholder="選填簡短說明…">
        <div class="sub-label">勾選現場 ${badge.needWitness} 位見證夥伴幫忙按感謝認證：</div>
        <div class="owner-pick-grid" style="margin:8px 0 12px;">
          ${others
            .map(
              (p, i) => `<label class="chip-select" style="display:flex;align-items:center;gap:5px;">
                <input type="checkbox" class="chore-wit-chk" value="${esc(p.id)}" ${i < badge.needWitness ? "checked" : ""}>
                ${esc(p.name)}
              </label>`
            )
            .join("")}
        </div>
        ${
          badge.needLineAlbumCheck
            ? `<label class="line-check-box">
                 <input type="checkbox" id="chore-line-chk">
                 <span>📸 我已將精選照片／短片上傳至 <b>派對群組相簿</b>！</span>
               </label>`
            : ""
        }
        <button class="btn btn-gold" style="width:100%;" onclick="PartyApp.submitChoreClaim('${badge.code}')">
          🙌 發送感謝認證請求
        </button>
      `;
    },

    async submitChoreClaim(badgeCode) {
      return window.PartyDB.withLock(`chore_claim_${badgeCode}`, async () => {
        const ctx = this.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling" || ctx.sceneInfo?.scene === "viewer") {
          this.toast("🏆 活動已進入終局結算鎖定，無法再申請打卡積分！");
          window.PartyGamesUI.closeModal();
          return;
        }
        const badge = CFG.BADGE_CATALOG.find((b) => b.code === badgeCode);
        if (!badge) return;
        const isMb = badgeCode === "morning_bird";
        const mbInfo = this.getMorningBirdWindowInfo(ctx);
        if (isMb && !mbInfo.open) {
          this.toast(`⏰【晨間陽光鳥】僅限每天早上 06:30～09:00 開放打卡喔（目前 ${mbInfo.timeStr}）！`);
          window.PartyGamesUI.closeModal();
          return;
        }
        const checked = [...document.querySelectorAll(".chore-wit-chk:checked")].map((el) => el.value);
        if (checked.length < badge.needWitness) {
          this.toast(`請至少勾選 ${badge.needWitness} 位夥伴幫忙認證！`);
          return;
        }
        if (badge.needLineAlbumCheck && !document.getElementById("chore-line-chk")?.checked) {
          this.toast("📸 請先將照片上傳至派對群組相簿，並勾選確認框喔！");
          return;
        }
        const note = document.getElementById("chore-note")?.value.trim() || "";
        if (note && this.containsObjectionableText(note)) {
          this.toast("⚠️ 備註內容含不適當字詞，請修改後再送出！");
          return;
        }
        const dayKey = isMb ? mbInfo.calDate : this.getEffectiveDayKey(ctx);
        const freshClaims = await window.PartyDB.select(
          "claims",
          `applicant_id=eq.${encodeURIComponent(ctx.me.id)}`,
          { forceNetwork: true }
        ).catch(() => ctx.claims || []);
        const todayClaims = (freshClaims || []).filter(
          (c) =>
            c.applicant_id === ctx.me.id &&
            c.badge_code === badgeCode &&
            c.status !== "rejected" &&
            (isMb
              ? this.getMorningBirdCalDate(c, dayKey) === dayKey
              : (c.day_key || this.getMorningBirdCalDate(c, dayKey)) === dayKey)
        );
        if (todayClaims.length >= (badge.dailyLimit || 1)) {
          this.toast(
            isMb
              ? `✅ 今日（${dayKey}）已申請過【${badge.name}】囉（每日早上限領 1 次）！`
              : `✅ 今日（${dayKey}）已申請過【${badge.name}】囉（每日限領 1 次，明日 08:00 刷新）！`
          );
          window.PartyGamesUI.closeModal();
          await this.refreshAll();
          return;
        }
        const cid = `chore_${badgeCode}_${ctx.me.id}_${dayKey}`;
        const choreCreatedAt = new Date(window.PartyDB.serverNowMs).toISOString();
        const choreKey = `${cid}_${choreCreatedAt}`;
        const choreTitle = `${badge.name}${note ? `（${note}）` : ""}`;

        await window.PartyDB.upsert(
          "claims",
          [
            {
              id: cid,
              claim_type: isMb ? "morning_bird" : "chore_badge",
              badge_code: badgeCode,
              applicant_id: ctx.me.id,
              title: choreTitle,
              points: badge.points,
              target_id: null,
              witness_ids: checked,
              required_approvals: badge.needWitness,
              photo_url: badge.needLineAlbumCheck ? "LINE_ALBUM" : "",
              day_key: dayKey,
              calendar_date: mbInfo.calDate,
              status: "pending",
              created_at: choreCreatedAt,
            },
          ],
          { ignoreDuplicates: true }
        );

        window.PartyDB.pushNotifEvent({
          kind: "claim_new",
          actorId: ctx.me.id,
          targetIds: [...new Set(checked.filter(Boolean))],
          title: "🕵️ 收到好友認證請求！",
          body: `${ctx.me.name || "朋友"} 請你幫忙確認「${choreTitle}」，點此直接幫他認證！`,
          payload: { action: "verify_claim", claimId: cid, claimKey: choreKey },
          dedupBucket: "claims",
          dedupKey: choreKey,
        });
        window.PartyGamesUI.closeModal();
        window.PartyFX.playTone("bell");
        this.toast("🙌 已發送認證請求！");
        await this.refreshAll();
      });
    },

    // --- p & S7: 當事人／見證人按下同意認證（強制雲端直連驗票 + CAS 原子結算 + 即時入帳存摺與後台！） ---
    async approveClaim(claimId, role) {
      return window.PartyDB.withLock(`approve_clm_${claimId}`, async () => {
        const ctx = this.getContext();
        if (ctx.globalCfg?.seasonStatus === "settled" || ctx.globalCfg?.seasonStatus === "settling" || ctx.sceneInfo?.scene === "viewer") {
          this.toast("🏆 活動已完成終局結算並永久鎖定，無法再異動積分！");
          await this.refreshAll();
          return;
        }
        const nowIso = new Date(window.PartyDB.serverNowMs).toISOString();

        // 1. 強制從雲端抓取最新 claim，絕不讀過期快取！
        const freshClaims = await window.PartyDB.select(
          "claims",
          `id=eq.${encodeURIComponent(claimId)}`,
          { forceNetwork: true }
        );
        const claim = freshClaims && freshClaims[0];
        if (!claim) {
          this.toast("ℹ️ 該筆認證申請已被撤回！");
          await this.refreshAll();
          return;
        }

        // 2. 寫入本人的同意票（附帶精確投票時間與暱稱）
        if (claim.status === "pending") {
          await window.PartyDB.upsert(
            "claim_approvals",
            [
              {
                id: `${claimId}_${ctx.me.id}`,
                claim_id: claimId,
                approver_id: ctx.me.id,
                approver_name: ctx.me.name || "",
                role,
                approved_at: nowIso,
              },
            ],
            { ignoreDuplicates: true }
          );
        }

        // 3. 強制從雲端直連撈取該筆 claim 目前全部同意票（徹底根除雙人同時按確認漏讀彼此選票的 Bug！）
        const approvals = await window.PartyDB.select(
          "claim_approvals",
          `claim_id=eq.${encodeURIComponent(claimId)}`,
          { forceNetwork: true }
        );
        const approverIds = new Set((approvals || []).map((a) => a.approver_id));

        const validWitnessSet =
          Array.isArray(claim.witness_ids) && claim.witness_ids.length > 0
            ? new Set(claim.witness_ids)
            : null;
        let passed = false;
        if (claim.claim_type === "hidden_mission") {
          const hasTarget = claim.target_id && approverIds.has(claim.target_id);
          const witnessApproved = [...approverIds].filter(
            (id) =>
              id !== claim.target_id &&
              id !== claim.applicant_id &&
              (!validWitnessSet || validWitnessSet.has(id))
          );
          passed = Boolean(hasTarget && witnessApproved.length >= 1);
        } else {
          const validApprovers = [...approverIds].filter(
            (id) => id !== claim.applicant_id && (!validWitnessSet || validWitnessSet.has(id))
          );
          passed = validApprovers.length >= (claim.required_approvals || 1);
        }

        if (passed || claim.status === "approved") {
          const approvalsSnapshot = (approvals || []).map((a) => ({
            approver_id: a.approver_id,
            approver_name: a.approver_name || "",
            role: a.role || "",
            approved_at: a.approved_at || a.created_at || nowIso,
          }));
          const tx = await window.PartyDB.transactRow("claims", claimId, (cur) => {
            if (!cur || cur.status !== "pending") return undefined;
            cur.status = "approved";
            cur.approved_at = nowIso;
            cur.updated_at = nowIso;
            cur.approvals_snapshot = approvalsSnapshot;
            return cur;
          });

          const settledClaim = tx.snapshot || (tx.committed ? claim : null);
          const settledAt = settledClaim?.approved_at || nowIso;
          const finalApprovals = settledClaim?.approvals_snapshot || approvalsSnapshot;

          // 冪等確保積分與徽章 100% 立即寫入 ledger 與後台（即使前一台手機中途斷網也會自動補齊，且絕不重複發分！）
          if (tx.committed || settledClaim?.status === "approved") {
            if (claim.badge_code) {
              await window.PartyEngine.awardBadgeOnce(
                `${claim.badge_code}_${claimId}`,
                claim.badge_code,
                claim.applicant_id,
                claim.points,
                claim.title,
                "同伴見證認證通過",
                claim.day_key,
                {
                  claimId: claim.id,
                  approvedAt: settledAt,
                  approvals: finalApprovals,
                }
              );
            } else {
              const rewardId = claim.mission_card_id
                ? `msn_reward_${claim.applicant_id}_${claim.day_key}_${claim.mission_card_id}`
                : `claim_reward_${claim.id}`;
              await window.PartyDB.upsert(
                "ledger",
                [
                  {
                    id: rewardId,
                    player_id: claim.applicant_id,
                    delta: Number(claim.points) || 35,
                    category: "mission",
                    reason: `🕵️ 達成${claim.title}`,
                    day_key: claim.day_key,
                    meta: {
                      claimId: claim.id,
                      missionCardId: claim.mission_card_id || "",
                      approvedAt: settledAt,
                      targetId: claim.target_id || null,
                      approvals: finalApprovals,
                    },
                  },
                ],
                { ignoreDuplicates: true }
              );
            }
            if (tx.committed) {
              window.PartyDB.pushNotifEvent({
                kind: "claim_approved",
                actorId: ctx.me.id,
                targetIds: [claim.applicant_id],
                title: `🎉 認證通過！+${claim.points} PT 已入帳！`,
                body: `你的「${claim.title}」已完成見證認證，點此查看入帳與明細！`,
                payload: { action: "open_claim_detail", claimId: claim.id },
                dedupBucket: "approvedClaims",
                dedupKey: claim.id,
              });
            }
            window.PartyFX.playTone("win");
            this.toast(`🎉 認證達標通過！已立即為對方入帳 +${claim.points} PT！`);
          } else {
            // 若認證在寫入同意票期間被申請人撤回／他人退回，立即清掉孤兒同意票防下次重送自動通過！
            await window.PartyDB.remove(
              "claim_approvals",
              `id=eq.${encodeURIComponent(`${claimId}_${ctx.me.id}`)}`
            ).catch(() => {});
            this.toast("ℹ️ 該筆認證申請已被撤回或退回！");
          }
        } else {
          // 單鍵確認申請單是否於同意同時遭撤回，若是則清理孤兒同意票！
          const stillExists = await window.PartyDB.select(
            "claims",
            `id=eq.${encodeURIComponent(claimId)}`,
            { forceNetwork: true }
          ).catch(() => null);
          if (Array.isArray(stillExists) && stillExists.length === 0) {
            await window.PartyDB.remove(
              "claim_approvals",
              `id=eq.${encodeURIComponent(`${claimId}_${ctx.me.id}`)}`
            ).catch(() => {});
            this.toast("ℹ️ 該筆認證申請已被撤回或退回！");
          } else {
            window.PartyFX.haptic("medium");
            this.toast("✅ 已送出你的認證！（等待另一位見證夥伴確認）");
          }
        }

        await this.refreshAll({ isFirst: false, background: false });
      });
    },
  };

  window.PartyApp = PartyApp;
  document.addEventListener("DOMContentLoaded", () => PartyApp.init());
})();
