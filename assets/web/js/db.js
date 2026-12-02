/**
 * 《跨年英雄紀元》統一資料庫與即時推播／原生橋接層 (db.js)
 * 同時相容三種模式：
 *   1. 🔥 Google Firebase Realtime Database（免費 Spark 方案免綁卡！專為純手機 App 打造，SSE 即時推播 + 單請求快照合併）
 *   2. ⚡ 本機開發預覽 server.py（PostgREST / Firebase 雙協定模擬 + SSE）
 *   3. ☁️ Supabase PostgREST（向下相容）
 * 並內建 WebAudio 派對音效合成器 + Flutter Native Bridge (震動 & 系統本地通知)！
 */

(function () {
  const cfg = window.PARTY_CONFIG || {};
  const urlParams = new URLSearchParams(window.location.search);

  function cleanFirebaseUrl(raw) {
    const s = String(raw || "").trim().replace(/\/+$/, "");
    if (!s || s.includes("YOUR-PROJECT") || s.includes("你的")) return "";
    return s;
  }

  function getFirebaseUrl() {
    const fromQuery = cleanFirebaseUrl(urlParams.get("fb"));
    if (fromQuery) return fromQuery;
    const fromNative = cleanFirebaseUrl(window.__NYE_FIREBASE_DB_URL__);
    if (fromNative) return fromNative;
    try {
      const fromLocal = cleanFirebaseUrl(localStorage.getItem("nye_firebase_db_url"));
      if (fromLocal) return fromLocal;
    } catch (_) {}
    return cleanFirebaseUrl(cfg.FIREBASE_DB_URL);
  }

  const isSupabase = Boolean(!getFirebaseUrl() && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const baseUrl = isSupabase
    ? cfg.SUPABASE_URL.replace(/\/+$/, "")
    : window.location.origin;

  function buildHeaders(extra = {}) {
    const h = { "Content-Type": "application/json", ...extra };
    if (isSupabase) {
      h["apikey"] = cfg.SUPABASE_ANON_KEY;
      h["Authorization"] = `Bearer ${cfg.SUPABASE_ANON_KEY}`;
    }
    return h;
  }

  // ==================== Firebase Realtime Database 輔助與正規化 ====================
  function encodeFbKey(k) {
    return String(k ?? "").replace(/[.$#[\]/%]/g, (ch) =>
      `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`
    );
  }

  function toDenseArray(val) {
    if (Array.isArray(val)) return val.filter((x) => x !== undefined && x !== null);
    if (val && typeof val === "object") {
      const keys = Object.keys(val);
      if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
        return keys
          .sort((a, b) => Number(a) - Number(b))
          .map((k) => val[k])
          .filter((x) => x !== undefined && x !== null);
      }
    }
    return [];
  }

  // Firebase 會自動省略空陣列 [] 與空物件 {}，讀取時自動補回標準結構確保遊戲引擎 100% 一致！
  function normalizeFirebaseRow(table, raw) {
    if (!raw || typeof raw !== "object") return null;
    const row = { ...raw };
    if (table === "players") {
      if (!row.id || !row.name) return null;
      row.room = row.room ?? "";
      row.bound_device_id = row.bound_device_id ?? "";
      row.thigh_id = row.thigh_id ?? null;
      row.second_thigh_id = row.second_thigh_id ?? null;
      row.tested_games = toDenseArray(row.tested_games);
    } else if (table === "tables") {
      row.participants = toDenseArray(row.participants);
      row.winner_ids = toDenseArray(row.winner_ids);
      row.game_state = row.game_state && typeof row.game_state === "object" ? row.game_state : {};
    } else if (table === "claims") {
      row.witness_ids = toDenseArray(row.witness_ids);
    } else if (table === "missions") {
      row.cards = toDenseArray(row.cards);
    } else if (table === "theme_sessions") {
      row.participants = toDenseArray(row.participants);
      row.state = row.state && typeof row.state === "object" ? row.state : {};
    } else if (table === "config" && row.key === "schedule") {
      row.value = toDenseArray(row.value);
    }
    return row;
  }

  function prepareRowForFirebase(table, rawRow) {
    const nowIso = new Date(Date.now() + clockOffsetMs).toISOString();
    const r = { ...rawRow };
    if (table === "players") {
      if (!r.joined_at) r.joined_at = nowIso;
      if (r.room === undefined) r.room = "";
      if (r.bound_device_id === undefined) r.bound_device_id = "";
    } else if (table !== "config") {
      if (!r.created_at) r.created_at = nowIso;
    } else {
      r.updated_at = nowIso;
    }
    return r;
  }

  function matchPostgrestQuery(row, queryStr) {
    if (!queryStr) return true;
    const params = new URLSearchParams(queryStr);
    for (const [k, expr] of params.entries()) {
      if (k === "select" || k === "order" || k === "limit" || k === "offset" || k === "on_conflict") {
        continue;
      }
      const val = row[k];
      if (expr.startsWith("eq.")) {
        const target = expr.slice(3);
        if (typeof val === "boolean") {
          if (String(val).toLowerCase() !== target.toLowerCase()) return false;
        } else if (String(val ?? "") !== target) {
          return false;
        }
      } else if (expr.startsWith("neq.")) {
        const target = expr.slice(4);
        if (String(val ?? "") === target) return false;
      } else if (expr.startsWith("in.(") && expr.endsWith(")")) {
        const items = expr
          .slice(4, -1)
          .split(",")
          .map((s) => s.trim().replace(/^"|"$/g, ""))
          .filter(Boolean);
        if (!items.includes(String(val ?? ""))) return false;
      } else if (expr === "is.null") {
        if (val !== null && val !== undefined) return false;
      } else if (expr === "not.is.null") {
        if (val === null || val === undefined) return false;
      }
    }
    return true;
  }

  function sortAndLimitRows(rows, queryStr) {
    if (!queryStr) return rows;
    const params = new URLSearchParams(queryStr);
    const orderParam = params.get("order");
    let out = rows;
    if (orderParam) {
      const parts = orderParam.split(",").reverse();
      for (const part of parts) {
        const [col, dir] = part.trim().split(".");
        const desc = dir && dir.toLowerCase() === "desc";
        out = [...out].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av == null && bv == null) return 0;
          if (av == null) return desc ? 1 : -1;
          if (bv == null) return desc ? -1 : 1;
          const as = String(av);
          const bs = String(bv);
          const cmp = as < bs ? -1 : as > bs ? 1 : 0;
          return desc ? -cmp : cmp;
        });
      }
    }
    const lim = params.get("limit");
    if (lim && /^\d+$/.test(lim)) {
      out = out.slice(0, Number(lim));
    }
    return out;
  }

  // ==================== 零延遲記憶體增量快取（消除 16 人連線重複整包下載！） ====================
  let _fbRootCache = null;
  let _fbCacheUrl = "";
  let _fbCacheAt = 0;
  let _fbBatchQueue = null;
  let _fbStreamPrimeWaiters = [];
  function resolveStreamPrimeWaiters() {
    if (_fbStreamPrimeWaiters.length === 0) return;
    const list = _fbStreamPrimeWaiters;
    _fbStreamPrimeWaiters = [];
    list.forEach((fn) => {
      try {
        fn();
      } catch (_) {}
    });
  }
  // 本機剛寫入、尚未收到伺服器回音的資料列：避免較舊的 SSE 回音把快取暫時倒退成舊值
  const _pendingLocalWrites = new Map();
  const PENDING_TTL_MS = 1800;
  const _activeSubscribers = new Set();
  let _activeSseReconnect = null;
  let _activeSsePause = null;
  let _activeSseResume = null;
  let _isSsePaused = false;
  let _sseReconnectStartedAt = 0;
  let _lastNativeLifecycleEpoch = 0;
  let _nativeResumeDeferTimer = null;

  let _lastResumeSyncAt = 0;
  let _lastClockSyncAt = 0;
  let _resumeFallbackTimer = null;

  function notifyAllSubscribers(payload) {
    _activeSubscribers.forEach((fn) => {
      try {
        fn(payload);
      } catch (_) {}
    });
  }

  function fbCanon(val) {
    const strip = (v) => {
      if (Array.isArray(v)) {
        const arr = v.map(strip).filter((x) => x !== undefined && x !== null);
        return arr.length ? arr : undefined;
      }
      if (v && typeof v === "object") {
        const out = {};
        Object.keys(v)
          .sort()
          .forEach((k) => {
            const sv = strip(v[k]);
            if (sv !== undefined && sv !== null) out[k] = sv;
          });
        return Object.keys(out).length ? out : undefined;
      }
      return v === null ? undefined : v;
    };
    const s = strip(val);
    return s === undefined ? "null" : JSON.stringify(s);
  }

  function ensureCacheBucket(fbUrl, table) {
    if (!_fbRootCache || _fbCacheUrl !== fbUrl) return null;
    if (!_fbRootCache[table] || typeof _fbRootCache[table] !== "object") {
      _fbRootCache[table] = {};
    }
    return _fbRootCache[table];
  }

  function cacheSetRow(fbUrl, table, fbKey, rawVal, authoritative = false) {
    const pathKey = `/${table}/${fbKey}`;
    if (authoritative) {
      _pendingLocalWrites.delete(pathKey);
    } else {
      const prev = _pendingLocalWrites.get(pathKey);
      if (prev && prev.timer) clearTimeout(prev.timer);
      const entry = {
        canon: fbCanon(rawVal),
        updatedAt: rawVal && typeof rawVal === "object" ? String(rawVal.updated_at || rawVal.created_at || "") : "",
        status: rawVal && typeof rawVal === "object" ? String(rawVal.status || "") : "",
        until: Date.now() + PENDING_TTL_MS,
        timer: null,
      };
      // 若遲遲等不到相符的回音（例如期間被 Host 或其他玩家推進了新狀態），到期後主動向伺服器校準並立即觸發 UI 重繪！
      entry.timer = setTimeout(() => {
        const cur = _pendingLocalWrites.get(pathKey);
        if (cur !== entry) return;
        _pendingLocalWrites.delete(pathKey);
        fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : undefined))
          .then((v) => {
            if (v === undefined || _pendingLocalWrites.has(pathKey)) return;
            const b = ensureCacheBucket(fbUrl, table);
            if (!b) return;
            const prevCanon = fbCanon(b[fbKey]);
            const nextCanon = fbCanon(v);
            if (v === null) delete b[fbKey];
            else b[fbKey] = v;
            if (prevCanon !== nextCanon) {
              _fbCacheAt = Date.now();
              notifyAllSubscribers({ reconciled: true, table, key: fbKey });
            }
          })
          .catch(() => {});
      }, PENDING_TTL_MS + 150);
      _pendingLocalWrites.set(pathKey, entry);
    }
    const bucket = ensureCacheBucket(fbUrl, table);
    if (!bucket) return;
    if (rawVal === null || rawVal === undefined) {
      delete bucket[fbKey];
    } else {
      bucket[fbKey] = rawVal;
    }
  }

  // 回音比對：若收到他人更新後的較新時間戳或狀態推進（如 Host 按下開局 lobby -> active），立即放行絕不吞掉事件！
  function shouldApplyRowEvent(table, key, resultingVal) {
    const pathKey = `/${table}/${key}`;
    const encPathKey = `/${table}/${encodeFbKey(key)}`;
    const pend = _pendingLocalWrites.get(pathKey) || _pendingLocalWrites.get(encPathKey);
    const clearPend = () => {
      if (pend && pend.timer) clearTimeout(pend.timer);
      _pendingLocalWrites.delete(pathKey);
      _pendingLocalWrites.delete(encPathKey);
    };
    if (!pend) return true;
    if (Date.now() > pend.until) {
      clearPend();
      return true;
    }
    if (fbCanon(resultingVal) === pend.canon) {
      clearPend();
      return true;
    }
    if (resultingVal && typeof resultingVal === "object") {
      const incomingTs = String(resultingVal.updated_at || resultingVal.created_at || "");
      if (incomingTs && pend.updatedAt && incomingTs > pend.updatedAt) {
        clearPend();
        return true;
      }
      if (pend.status && resultingVal.status && String(resultingVal.status) !== pend.status) {
        clearPend();
        return true;
      }
      if (
        table === "theme_sessions" &&
        resultingVal.state &&
        Object.keys(resultingVal.state).length > 0
      ) {
        clearPend();
        return true;
      }
    }
    return false;
  }

  function applyRowValue(tableObj, table, key, newVal) {
    if (!shouldApplyRowEvent(table, key, newVal)) return;
    if (newVal === null || newVal === undefined) delete tableObj[key];
    else tableObj[key] = newVal;
  }

  function applyTableObject(table, incoming, isPatch) {
    if (!_fbRootCache[table] || typeof _fbRootCache[table] !== "object") _fbRootCache[table] = {};
    const tbl = _fbRootCache[table];
    if (!isPatch) {
      // 整表替換：保留仍在等待回音的本機列
      Object.keys(tbl).forEach((k) => {
        if (!incoming || !(k in incoming)) applyRowValue(tbl, table, k, null);
      });
    }
    Object.entries(incoming || {}).forEach(([k, v]) => applyRowValue(tbl, table, k, v));
  }

  function applyFirebaseSseEvent(fbUrl, eventType, rawPath, data) {
    const cleanPath = String(rawPath || "/").replace(/^\/+|\/+$/g, "");
    if (!cleanPath) {
      if (eventType === "patch") {
        // 根目錄 patch（如 resetRehearsal(false)）僅含部分鍵，若快取為空絕不可建出殘缺根快取（避免遺失 config/schedule & question_banks）！
        if (!_fbRootCache || _fbCacheUrl !== fbUrl) return false;
        if (data && typeof data === "object") {
          Object.entries(data).forEach(([t, v]) => {
            if (t.includes("/")) {
              applyFirebaseSseEvent(fbUrl, "put", `/${t}`, v);
            } else {
              applyTableObject(t, v && typeof v === "object" ? v : {}, false);
            }
          });
        }
        _fbCacheAt = Date.now();
        return true;
      }
      if (!_fbRootCache || _fbCacheUrl !== fbUrl) {
        _fbRootCache = {};
        _fbCacheUrl = fbUrl;
      }
      if (eventType === "put") {
        const root = data && typeof data === "object" ? data : {};
        Object.keys(_fbRootCache).forEach((t) => {
          if (!(t in root)) applyTableObject(t, {}, false);
        });
        Object.entries(root).forEach(([t, v]) => applyTableObject(t, v && typeof v === "object" ? v : {}, false));
      }
      _fbCacheAt = Date.now();
      return true;
    }
    if (!_fbRootCache || _fbCacheUrl !== fbUrl) return false;
    const segs = cleanPath.split("/").map((s) => {
      try {
        return decodeURIComponent(s);
      } catch (_) {
        return s;
      }
    });
    const table = segs[0];
    if (segs.length === 1) {
      applyTableObject(table, data && typeof data === "object" ? data : {}, eventType === "patch");
      _fbCacheAt = Date.now();
      return true;
    }
    if (!_fbRootCache[table] || typeof _fbRootCache[table] !== "object") _fbRootCache[table] = {};
    const tbl = _fbRootCache[table];
    const rowKeyRaw = segs[1];
    const rowKey = tbl[rowKeyRaw] !== undefined ? rowKeyRaw : encodeFbKey(rowKeyRaw);
    if (segs.length === 2) {
      let resulting;
      if (eventType === "put") {
        resulting = data;
      } else {
        resulting = { ...(tbl[rowKey] && typeof tbl[rowKey] === "object" ? tbl[rowKey] : {}) };
        Object.entries(data || {}).forEach(([k, v]) => {
          if (v === null) delete resulting[k];
          else resulting[k] = v;
        });
      }
      applyRowValue(tbl, table, rowKey, resulting);
      _fbCacheAt = Date.now();
      return true;
    }
    // 更深層欄位路徑：在該列副本上套用後整列比對
    const rowCopy = JSON.parse(JSON.stringify(tbl[rowKey] || {}));
    let cur = rowCopy;
    for (let i = 2; i < segs.length - 1; i++) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== "object") cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    const leaf = segs[segs.length - 1];
    if (eventType === "put") {
      if (data === null) delete cur[leaf];
      else cur[leaf] = data;
    } else if (data && typeof data === "object") {
      if (!cur[leaf] || typeof cur[leaf] !== "object") cur[leaf] = {};
      Object.entries(data).forEach(([k, v]) => {
        if (v === null) delete cur[leaf][k];
        else cur[leaf][k] = v;
      });
    }
    applyRowValue(tbl, table, rowKey, rowCopy);
    _fbCacheAt = Date.now();
    return true;
  }

  // 對應 mobile/firebase_rules.json 的 .indexOn 欄位白名單（forceNetwork 查詢直接走伺服器索引，省去整表下載 10GB 流量）
  const FB_INDEXED_COLS = {
    theme_responses: ["session_id", "player_id"],
    cheers: ["table_id", "supporter_id"],
    claims: ["applicant_id", "status"],
    claim_approvals: ["claim_id", "approver_id"],
    ledger: ["player_id", "day_key"],
    tables: ["status"],
    missions: ["player_id"],
    badges_awarded: ["player_id"],
  };
  const _fbIndexFallbackTables = new Set();

  function pickFirebaseIndexedFilter(table, query) {
    const allowed = FB_INDEXED_COLS[table];
    if (!allowed || !query || _fbIndexFallbackTables.has(table)) return null;
    const params = new URLSearchParams(query);
    for (const col of allowed) {
      const expr = params.get(col);
      if (expr && expr.startsWith("eq.")) {
        return { col, val: expr.slice(3) };
      }
    }
    return null;
  }

  function applyPendingWritesToTable(table, tblObj, idxFilter = null) {
    if (!_fbRootCache || _pendingLocalWrites.size === 0) return tblObj;
    const localTbl = _fbRootCache[table] || {};
    const keys = [..._pendingLocalWrites.keys()];
    keys.forEach((pathKey) => {
      const [, t, k] = pathKey.split("/");
      if (t !== table) return;
      if (idxFilter) {
        if (k in tblObj) {
          if (shouldApplyRowEvent(table, k, tblObj[k])) return;
          if (k in localTbl) tblObj[k] = localTbl[k];
          else delete tblObj[k];
        } else if (
          k in localTbl &&
          localTbl[k] &&
          typeof localTbl[k] === "object" &&
          String(localTbl[k][idxFilter.col] ?? "") === String(idxFilter.val)
        ) {
          if (!shouldApplyRowEvent(table, k, null)) {
            tblObj[k] = localTbl[k];
          }
        }
        return;
      }
      const serverVal = k in tblObj ? tblObj[k] : null;
      if (shouldApplyRowEvent(table, k, serverVal)) return;
      if (k in localTbl) tblObj[k] = localTbl[k];
      else delete tblObj[k];
    });
    return tblObj;
  }

  // 同一事件迴圈 (Promise.all) 內的多表查詢：優先秒讀記憶體增量快取，未命中才發單次 GET /.json！
  function fetchFirebaseTableMap(fbUrl, table, forceNetwork = false) {
    if (!forceNetwork && _fbRootCache && _fbCacheUrl === fbUrl) {
      return Promise.resolve(_fbRootCache[table] || {});
    }
    if (forceNetwork && table !== "__all__") {
      return fetch(`${fbUrl}/${table}.json`, { cache: "no-store" }).then(async (res) => {
        if (!res.ok) throw new Error(`Firebase GET ${table} failed (${res.status})`);
        const tblObj = (await res.json()) || {};
        if (_fbRootCache && _fbCacheUrl === fbUrl) {
          applyPendingWritesToTable(table, tblObj);
          _fbRootCache[table] = tblObj;
        }
        return tblObj;
      });
    }
    if (!_fbBatchQueue) {
      const q = { tables: new Set(), resolvers: [] };
      _fbBatchQueue = q;
      Promise.resolve().then(async () => {
        _fbBatchQueue = null;
        try {
          if (q.tables.size > 1) {
            const res = await fetch(`${fbUrl}/.json`, { cache: "no-store" });
            if (!res.ok) throw new Error(`Firebase root GET failed (${res.status})`);
            const root = (await res.json()) || {};
            if (_fbRootCache && _fbCacheUrl === fbUrl && _pendingLocalWrites.size > 0) {
              [..._pendingLocalWrites.keys()].forEach((pathKey) => {
                const [, t, k] = pathKey.split("/");
                const localTbl = _fbRootCache[t] || {};
                const serverVal = root[t] && typeof root[t] === "object" && k in root[t] ? root[t][k] : null;
                if (shouldApplyRowEvent(t, k, serverVal)) return;
                if (!root[t] || typeof root[t] !== "object") root[t] = {};
                if (k in localTbl) root[t][k] = localTbl[k];
                else delete root[t][k];
              });
            }
            _fbRootCache = root;
            _fbCacheUrl = fbUrl;
            _fbCacheAt = Date.now();
            q.resolvers.forEach(({ t, resolve }) => resolve(root[t] || {}));
          } else {
            const onlyTable = [...q.tables][0];
            const res = await fetch(`${fbUrl}/${onlyTable}.json`, { cache: "no-store" });
            if (!res.ok) throw new Error(`Firebase GET ${onlyTable} failed (${res.status})`);
            const tblObj = (await res.json()) || {};
            if (_fbRootCache && _fbCacheUrl === fbUrl) {
              applyPendingWritesToTable(onlyTable, tblObj);
              _fbRootCache[onlyTable] = tblObj;
            }
            q.resolvers.forEach(({ resolve }) => resolve(tblObj));
          }
        } catch (err) {
          q.resolvers.forEach(({ reject }) => reject(err));
        }
      });
    }
    _fbBatchQueue.tables.add(table);
    return new Promise((resolve, reject) => {
      _fbBatchQueue.resolvers.push({ t: table, resolve, reject });
    });
  }

  let clockOffsetMs = 0;
  const _inFlightLocks = new Set();

  const PartyDB = {
    get isFirebase() {
      return Boolean(getFirebaseUrl());
    },

    async waitForInitialStream(timeoutMs = 1800) {
      if (!getFirebaseUrl() || urlParams.get("nosse") === "1") return false;
      if (_fbRootCache && _fbCacheUrl === getFirebaseUrl()) return true;
      return await new Promise((resolve) => {
        let done = false;
        const onPrime = () => finish(true);
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          const idx = _fbStreamPrimeWaiters.indexOf(onPrime);
          if (idx >= 0) _fbStreamPrimeWaiters.splice(idx, 1);
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        _fbStreamPrimeWaiters.push(onPrime);
      });
    },
    get isCloud() {
      return Boolean(getFirebaseUrl() || isSupabase);
    },
    get firebaseUrl() {
      return getFirebaseUrl();
    },
    baseUrl,
    get serverNowMs() {
      return Date.now() + clockOffsetMs;
    },

    // 防連點／同客戶端併發互撞保護鎖（避免玩家手滑連點兩下按鈕重複送出！）
    async withLock(lockKey, asyncFn) {
      if (_inFlightLocks.has(lockKey)) return null;
      _inFlightLocks.add(lockKey);
      try {
        return await asyncFn();
      } finally {
        _inFlightLocks.delete(lockKey);
      }
    },

    getDeviceId() {
      const asSlot = urlParams.get("as");
      if (asSlot) {
        const sk = `slot_${asSlot}_device_id`;
        let sid = sessionStorage.getItem(sk);
        if (!sid) {
          sid = `dev_slot_${asSlot}_${Math.random().toString(36).slice(2, 10)}`;
          sessionStorage.setItem(sk, sid);
        }
        return sid;
      }
      if (window.__NYE_NATIVE_DEVICE_ID__ && String(window.__NYE_NATIVE_DEVICE_ID__).trim()) {
        const nid = String(window.__NYE_NATIVE_DEVICE_ID__).trim();
        try {
          localStorage.setItem("nye_device_id", nid);
        } catch (_) {}
        return nid;
      }
      let did = localStorage.getItem("nye_device_id");
      if (!did) {
        did = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem("nye_device_id", did);
      }
      return did;
    },

    async syncClock() {
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        try {
          const probeId = encodeURIComponent(this.getDeviceId());
          const url = `${fbUrl}/__clock_probe__/${probeId}.json`;
          let bestRtt = Infinity;
          let bestOffset = clockOffsetMs;
          // 連續取樣 2 次（第 1 次建立 TLS 連線，第 2 次取得純網路最低 RTT），實現 ±25ms 級跨手機時鐘對齊！
          for (let i = 0; i < 2; i++) {
            const t0 = Date.now();
            const res = await fetch(url, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ".sv": "timestamp" }),
              cache: "no-store",
            });
            if (res.ok) {
              const serverMs = await res.json();
              const t1 = Date.now();
              const rtt = Math.max(0, t1 - t0);
              if (typeof serverMs === "number" && Number.isFinite(serverMs) && rtt < bestRtt) {
                bestRtt = rtt;
                bestOffset = Math.round(serverMs - (t0 + rtt / 2));
              }
            }
          }
          clockOffsetMs = bestOffset;
          _lastClockSyncAt = Date.now();
        } catch (_) {}
        return;
      }
      if (this.isCloud) return;
      try {
        const t0 = Date.now();
        const res = await fetch(`${baseUrl}/api/time`);
        if (res.ok) {
          const data = await res.json();
          const t1 = Date.now();
          const rtt = t1 - t0;
          clockOffsetMs = data.now_ms - (t0 + Math.round(rtt / 2));
          _lastClockSyncAt = Date.now();
        }
      } catch (_) {}
    },

    async select(table, query = "", opts = {}) {
      const forceNetwork = Boolean(opts && opts.forceNetwork);
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        // 單鍵精準查詢快速通道 (如 key=eq.__e2e_report__ 或 id=eq.xxx)
        const singleMatch = /^([a-zA-Z0-9_]+)=eq\.([^&]+)$/.exec(query);
        const pk = table === "config" ? "key" : "id";
        if (singleMatch && singleMatch[1] === pk) {
          const keyVal = decodeURIComponent(singleMatch[2]);
          const fbKey = encodeFbKey(keyVal);
          if (!forceNetwork && _fbRootCache && _fbCacheUrl === fbUrl) {
            const cachedTbl = _fbRootCache[table];
            const cachedItem = cachedTbl ? (cachedTbl[fbKey] ?? cachedTbl[keyVal]) : null;
            const normCached = cachedItem ? normalizeFirebaseRow(table, cachedItem) : null;
            return normCached ? [normCached] : [];
          }
          const res = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`, { cache: "no-store" });
          if (!res.ok) throw new Error(`Firebase select ${table} key failed (${res.status})`);
          const item = await res.json();
          cacheSetRow(fbUrl, table, fbKey, item, true);
          if (!item) return [];
          const normItem = normalizeFirebaseRow(table, item);
          return normItem ? [normItem] : [];
        }
        // 🔥 索引查詢快速通道：當 forceNetwork 且條件命中 .indexOn 欄位時，改發 orderBy/equalTo 僅拉取子集（大幅節省 10GB 流量）
        if (forceNetwork && query) {
          const idxFilter = pickFirebaseIndexedFilter(table, query);
          if (idxFilter) {
            const idxUrl = `${fbUrl}/${table}.json?orderBy=${encodeURIComponent(
              JSON.stringify(idxFilter.col)
            )}&equalTo=${encodeURIComponent(JSON.stringify(idxFilter.val))}`;
            try {
              const res = await fetch(idxUrl, { cache: "no-store" });
              if (res.status === 400) {
                // 若遠端尚未發佈 .indexOn 規則，自動降級回整表查詢並記錄避免重試 400
                _fbIndexFallbackTables.add(table);
              } else if (res.ok) {
                const subObj = (await res.json()) || {};
                const working = typeof subObj === "object" && subObj ? { ...subObj } : {};
                applyPendingWritesToTable(table, working, idxFilter);
                // 若快取已存在，同步合併本批新鮮子集回 _fbRootCache（並清除伺服器已刪除、符合同一索引條件的過期列）
                const bucket = ensureCacheBucket(fbUrl, table);
                if (bucket && typeof subObj === "object" && subObj) {
                  Object.keys(bucket).forEach((k) => {
                    const row = bucket[k];
                    if (
                      row &&
                      typeof row === "object" &&
                      String(row[idxFilter.col] ?? "") === String(idxFilter.val) &&
                      !(k in subObj) &&
                      shouldApplyRowEvent(table, k, null)
                    ) {
                      delete bucket[k];
                    }
                  });
                  Object.entries(subObj).forEach(([k, v]) => {
                    if (shouldApplyRowEvent(table, k, v)) {
                      if (v === null || v === undefined) delete bucket[k];
                      else bucket[k] = v;
                    }
                  });
                }
                const rawList = Array.isArray(working)
                  ? working.filter(Boolean)
                  : Object.values(working || {}).filter(Boolean);
                const normalized = rawList
                  .map((r) => normalizeFirebaseRow(table, r))
                  .filter((r) => r && matchPostgrestQuery(r, query));
                return sortAndLimitRows(normalized, query);
              }
            } catch (_) {
              // 網路異常時仍交由下方主路徑統一報錯或降級
            }
          }
        }
        const tblMap = await fetchFirebaseTableMap(fbUrl, table, forceNetwork);
        const rawList = Array.isArray(tblMap)
          ? tblMap.filter(Boolean)
          : Object.values(tblMap || {}).filter(Boolean);
        const normalized = rawList
          .map((r) => normalizeFirebaseRow(table, r))
          .filter((r) => r && matchPostgrestQuery(r, query));
        return sortAndLimitRows(normalized, query);
      }

      const url = `${baseUrl}/rest/v1/${table}${query ? `?${query}` : ""}`;
      const res = await fetch(url, { headers: buildHeaders() });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`select ${table} failed (${res.status}): ${txt}`);
      }
      return await res.json();
    },

    async upsert(table, rows, { ignoreDuplicates = false } = {}) {
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        if (!rows || rows.length === 0) return [];
        const pk = table === "config" ? "key" : "id";
        if (ignoreDuplicates) {
          const inserted = [];
          await Promise.all(
            rows.map(async (raw) => {
              const prepared = prepareRowForFirebase(table, raw);
              const fbKey = encodeFbKey(prepared[pk]);
              const chk = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`, {
                headers: { "X-Firebase-ETag": "true" },
                cache: "no-store",
              });
              if (!chk.ok) {
                throw new Error(`Firebase GET ${table}/${fbKey} failed (${chk.status})`);
              }
              const etag = chk.headers ? chk.headers.get("ETag") : null;
              const existing = await chk.json();
              if (existing !== null && existing !== undefined) {
                cacheSetRow(fbUrl, table, fbKey, existing, true);
                return;
              }
              const putHeaders = { "Content-Type": "application/json" };
              if (etag) putHeaders["If-Match"] = etag;
              // Firebase RTDB 禁止將 If-Match 與 ?print=silent 混用（會回傳 HTTP 400）
              const putUrl = etag
                ? `${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`
                : `${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json?print=silent`;
              const putRes = await fetch(putUrl, {
                method: "PUT",
                headers: putHeaders,
                body: JSON.stringify(prepared),
              });
              if (putRes.status === 412) {
                // 另一台手機在同毫秒搶先寫入相同冪等鍵，安全略過不報錯！
                return;
              }
              if (!putRes.ok) {
                const errTxt = await putRes.text().catch(() => "");
                throw new Error(`Firebase PUT ${table}/${fbKey} failed (${putRes.status})${errTxt ? `: ${errTxt}` : ""}`);
              }
              cacheSetRow(fbUrl, table, fbKey, prepared);
              inserted.push(normalizeFirebaseRow(table, prepared));
            })
          );
          return inserted;
        }

        const batchPatch = {};
        const pendingEntries = [];
        const out = [];
        for (const raw of rows) {
          const prepared = prepareRowForFirebase(table, raw);
          const fbKey = encodeFbKey(prepared[pk]);
          batchPatch[fbKey] = prepared;
          pendingEntries.push([fbKey, prepared]);
          out.push(normalizeFirebaseRow(table, prepared));
        }
        const res = await fetch(`${fbUrl}/${table}.json?print=silent`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batchPatch),
        });
        if (!res.ok) {
          const txt = await res.text();
          throw new Error(`Firebase upsert ${table} failed (${res.status}): ${txt}`);
        }
        pendingEntries.forEach(([fbKey, prepared]) => cacheSetRow(fbUrl, table, fbKey, prepared));
        return out;
      }

      const prefer = ignoreDuplicates
        ? "resolution=ignore-duplicates,return=representation"
        : "resolution=merge-duplicates,return=representation";
      const pk = table === "config" ? "key" : "id";
      const url = `${baseUrl}/rest/v1/${table}?on_conflict=${pk}`;
      const res = await fetch(url, {
        method: "POST",
        headers: buildHeaders({ Prefer: prefer }),
        body: JSON.stringify(rows),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`upsert ${table} failed (${res.status}): ${txt}`);
      }
      return await res.json();
    },

    async update(table, matchQuery, patch) {
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        const pk = table === "config" ? "key" : "id";
        const nowIso = new Date(Date.now() + clockOffsetMs).toISOString();
        const patchWithTs =
          table === "tables" ||
          table === "config" ||
          table === "players" ||
          table === "theme_sessions" ||
          table === "claims"
            ? { ...patch, updated_at: nowIso }
            : { ...patch };

        const singleMatch = /^([a-zA-Z0-9_]+)=eq\.([^&]+)$/.exec(matchQuery);
        if (singleMatch && singleMatch[1] === pk) {
          const keyVal = decodeURIComponent(singleMatch[2]);
          const fbKey = encodeFbKey(keyVal);
          let cur = null;
          const cachedBucket =
            _fbRootCache && _fbCacheUrl === fbUrl && _fbRootCache[table] && typeof _fbRootCache[table] === "object"
              ? _fbRootCache[table]
              : null;
          if (cachedBucket && (fbKey in cachedBucket || keyVal in cachedBucket)) {
            // 僅拉取 6 bytes 的主鍵欄位確認伺服器該列仍存在（99.9% 省流且徹底杜絕 PATCH 復活已刪玩家變幽靈列！）
            const pkChk = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}/${pk}.json`, {
              cache: "no-store",
            });
            if (!pkChk.ok) throw new Error(`Firebase GET ${table}/${fbKey}/${pk} failed (${pkChk.status})`);
            const pkVal = await pkChk.json();
            if (pkVal === null || pkVal === undefined) {
              cacheSetRow(fbUrl, table, fbKey, null, true);
              return [];
            }
            cur = cachedBucket[fbKey] ?? cachedBucket[keyVal];
          } else {
            const chk = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`, { cache: "no-store" });
            if (!chk.ok) throw new Error(`Firebase GET ${table}/${fbKey} failed (${chk.status})`);
            cur = await chk.json();
          }
          if (!cur || typeof cur !== "object" || cur[pk] === undefined || cur[pk] === null) {
            cacheSetRow(fbUrl, table, fbKey, null, true);
            return [];
          }
          const res = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json?print=silent`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchWithTs),
          });
          if (!res.ok) throw new Error(`Firebase PATCH ${table}/${fbKey} failed (${res.status})`);
          const mergedSingle = { ...cur, ...patchWithTs };
          cacheSetRow(fbUrl, table, fbKey, mergedSingle);
          const normSingle = normalizeFirebaseRow(table, mergedSingle);
          return normSingle ? [normSingle] : [];
        }

        const matched = await this.select(table, matchQuery, { forceNetwork: true });
        if (!matched.length) return [];
        const multiPatch = {};
        const pendingUpdates = [];
        const updatedRows = [];
        for (const r of matched) {
          const merged = { ...r, ...patchWithTs };
          const fbKey = encodeFbKey(r[pk]);
          multiPatch[fbKey] = merged;
          pendingUpdates.push([fbKey, merged]);
          const normRow = normalizeFirebaseRow(table, merged);
          if (normRow) updatedRows.push(normRow);
        }
        const res = await fetch(`${fbUrl}/${table}.json?print=silent`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(multiPatch),
        });
        if (!res.ok) throw new Error(`Firebase multi-update ${table} failed (${res.status})`);
        pendingUpdates.forEach(([fbKey, merged]) => cacheSetRow(fbUrl, table, fbKey, merged));
        return updatedRows;
      }

      const url = `${baseUrl}/rest/v1/${table}?${matchQuery}`;
      const res = await fetch(url, {
        method: "PATCH",
        headers: buildHeaders({ Prefer: "return=representation" }),
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`update ${table} failed (${res.status}): ${txt}`);
      }
      return await res.json();
    },

    async remove(table, matchQuery) {
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        if (matchQuery === "id=neq.__never__") {
          const res = await fetch(`${fbUrl}/${table}.json?print=silent`, { method: "DELETE" });
          if (!res.ok) throw new Error(`Firebase DELETE ${table} failed (${res.status})`);
          if (_fbRootCache && _fbCacheUrl === fbUrl) delete _fbRootCache[table];
          return true;
        }
        const pk = table === "config" ? "key" : "id";
        const singleMatch = /^([a-zA-Z0-9_]+)=eq\.([^&]+)$/.exec(matchQuery);
        if (singleMatch && singleMatch[1] === pk) {
          const rawKey = decodeURIComponent(singleMatch[2]);
          const fbKey = encodeFbKey(rawKey);
          const existedInCache = Boolean(
            _fbRootCache &&
              _fbCacheUrl === fbUrl &&
              _fbRootCache[table] &&
              (fbKey in _fbRootCache[table] || rawKey in _fbRootCache[table])
          );
          const res = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json?print=silent`, { method: "DELETE" });
          if (!res.ok) throw new Error(`Firebase DELETE ${table}/${fbKey} failed (${res.status})`);
          cacheSetRow(fbUrl, table, fbKey, null, !existedInCache);
          if (rawKey !== fbKey && _fbRootCache && _fbRootCache[table]) delete _fbRootCache[table][rawKey];
          return true;
        }
        const matched = await this.select(table, matchQuery, { forceNetwork: true });
        if (!matched.length) return true;
        const delPatch = {};
        const keysToClear = [];
        matched.forEach((r) => {
          const fbKey = encodeFbKey(r[pk]);
          delPatch[fbKey] = null;
          keysToClear.push([fbKey, r[pk]]);
        });
        const res = await fetch(`${fbUrl}/${table}.json?print=silent`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(delPatch),
        });
        if (!res.ok) throw new Error(`Firebase multi-delete ${table} failed (${res.status})`);
        keysToClear.forEach(([fbKey, rawId]) => {
          cacheSetRow(fbUrl, table, fbKey, null);
          if (rawId !== fbKey && _fbRootCache && _fbRootCache[table]) delete _fbRootCache[table][rawId];
        });
        return true;
      }

      const url = `${baseUrl}/rest/v1/${table}?${matchQuery}`;
      const res = await fetch(url, {
        method: "DELETE",
        headers: buildHeaders(),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`delete ${table} failed (${res.status}): ${txt}`);
      }
      return true;
    },

    // 🔒 商用級多人同時按壓 CAS 樂觀鎖交易 (X-Firebase-ETag + If-Match 412 自動重試)
    // 確保 10 台手機同毫秒搶進 3 人房、同時加入主題房、同時按互認結算時 100% 不掉資料、不超收！
    async transactRow(table, keyVal, mutatorFn) {
      const pk = table === "config" ? "key" : "id";
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        const fbKey = encodeFbKey(keyVal);
        for (let attempt = 0; attempt < 10; attempt++) {
          const chk = await fetch(`${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`, {
            headers: { "X-Firebase-ETag": "true" },
            cache: "no-store",
          });
          if (!chk.ok) throw new Error(`Firebase transact GET ${table}/${fbKey} failed (${chk.status})`);
          const etag = chk.headers ? chk.headers.get("ETag") : null;
          const rawCur = await chk.json();
          const cur = rawCur ? normalizeFirebaseRow(table, rawCur) : null;
          const draft = cur ? JSON.parse(JSON.stringify(cur)) : null;
          const next = mutatorFn(draft);
          if (next === undefined) {
            cacheSetRow(fbUrl, table, fbKey, rawCur, true);
            return { committed: false, snapshot: cur };
          }
          const nowIso = new Date(Date.now() + clockOffsetMs).toISOString();
          let bodyVal = null;
          if (next !== null) {
            bodyVal = prepareRowForFirebase(table, next);
            if (
              table === "tables" ||
              table === "config" ||
              table === "players" ||
              table === "theme_sessions" ||
              table === "claims"
            ) {
              bodyVal.updated_at = nowIso;
            }
          }
          const putHeaders = { "Content-Type": "application/json" };
          if (etag) putHeaders["If-Match"] = etag;
          // Firebase RTDB 禁止將 If-Match 與 ?print=silent 混用（會回傳 HTTP 400）
          const putUrl = etag
            ? `${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`
            : `${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json?print=silent`;
          const putRes = await fetch(putUrl, {
            method: "PUT",
            headers: putHeaders,
            body: JSON.stringify(bodyVal),
          });
          if (putRes.status === 412) {
            await new Promise((r) => setTimeout(r, 15 + Math.floor(Math.random() * 45)));
            continue;
          }
          if (!putRes.ok) {
            const errTxt = await putRes.text().catch(() => "");
            throw new Error(`Firebase transact PUT ${table}/${fbKey} failed (${putRes.status})${errTxt ? `: ${errTxt}` : ""}`);
          }
          cacheSetRow(fbUrl, table, fbKey, bodyVal);
          return {
            committed: true,
            snapshot: bodyVal ? normalizeFirebaseRow(table, bodyVal) : null,
          };
        }
        throw new Error(`Firebase transact ${table}/${fbKey} exceeded max retries`);
      }

      // PostgREST / Local server fallback
      const rows = await this.select(table, `${pk}=eq.${encodeURIComponent(keyVal)}`);
      const cur = (rows && rows[0]) || null;
      const draft = cur ? JSON.parse(JSON.stringify(cur)) : null;
      const next = mutatorFn(draft);
      if (next === undefined) {
        return { committed: false, snapshot: cur };
      }
      if (next === null) {
        await this.remove(table, `${pk}=eq.${encodeURIComponent(keyVal)}`);
        return { committed: true, snapshot: null };
      }
      const saved = await this.upsert(table, [next]);
      return { committed: true, snapshot: (saved && saved[0]) || next };
    },

    async uploadAvatar(file) {
      // Firebase 免綁卡免費方案：前端置中壓縮成 96x96 輕量清晰 JPEG (~3-6KB DataURL，16人總計僅 ~55KB)，嚴禁將未壓縮原圖寫入 DB！
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        let smallBlob = await compressAvatarSquare(file, 96, 0.6);
        let dataUrl = await blobToDataURL(smallBlob);
        if (dataUrl.length > 12000) {
          smallBlob = await compressAvatarSquare(file, 80, 0.48);
          dataUrl = await blobToDataURL(smallBlob);
        }
        if (dataUrl.length > 12000) {
          throw new Error("頭貼圖片過大或格式不支援，請換一張 JPG／PNG 照片或改選可愛 Emoji 頭貼！");
        }
        return dataUrl;
      }
      const blob = await compressAvatarSquare(file, 256, 0.84);
      const path = `avatars/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
      const url = `${baseUrl}/storage/v1/object/party-media/${path}`;
      const headers = { "Content-Type": "image/jpeg", "x-upsert": "true" };
      try {
        const res = await fetch(url, { method: "POST", headers, body: blob });
        if (res.ok) {
          return `/storage/v1/object/public/party-media/${path}`;
        }
      } catch (_) {}
      const fallbackUrl = await blobToDataURL(blob);
      if (fallbackUrl.length > 60000) {
        throw new Error("頭貼圖片過大或格式不支援，請換一張 JPG／PNG 照片！");
      }
      return fallbackUrl;
    },

    // 🔥 極致省流鎖屏推播頻道 (/notif_feed)：每次僅寫 ~220B 並自動修剪保留最新 20 筆 (~4KB)，供 App 背景守護器 0.2% 流量即時監聽！
    async pushNotifEvent(ev) {
      const fbUrl = getFirebaseUrl();
      if (!fbUrl || !ev || !ev.kind) return;
      try {
        const nowMs = this.serverNowMs;
        const id = `n_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const entry = {
          id,
          kind: String(ev.kind),
          ts: nowMs,
          actorId: String(ev.actorId || ""),
          targetIds: Array.isArray(ev.targetIds) && ev.targetIds.length ? ev.targetIds : null,
          excludeIds: Array.isArray(ev.excludeIds) && ev.excludeIds.length ? ev.excludeIds : null,
          title: String(ev.title || ""),
          body: String(ev.body || ""),
          payload: typeof ev.payload === "string" ? ev.payload : JSON.stringify(ev.payload || {}),
          dedupBucket: String(ev.dedupBucket || ""),
          dedupKey: String(ev.dedupKey || ""),
        };
        const patch = { [id]: entry };
        const existing =
          _fbRootCache && _fbCacheUrl === fbUrl && _fbRootCache.notif_feed && typeof _fbRootCache.notif_feed === "object"
            ? _fbRootCache.notif_feed
            : null;
        if (existing) {
          const sorted = Object.entries(existing)
            .filter(([, v]) => v && typeof v === "object")
            .sort((a, b) => Number(a[1].ts || 0) - Number(b[1].ts || 0));
          const excess = sorted.length - 19;
          for (let i = 0; i < excess; i++) {
            patch[sorted[i][0]] = null;
          }
        }
        await fetch(`${fbUrl}/notif_feed.json?print=silent`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
      } catch (_) {}
    },

    async resetRehearsal(wipePlayers = false, cleanGlobalValue = null) {
      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        const nowIso = new Date(Date.now() + clockOffsetMs).toISOString();
        const rootPatch = {
          ledger: null,
          missions: null,
          claims: null,
          claim_approvals: null,
          tables: null,
          cheers: null,
          theme_sessions: null,
          theme_responses: null,
          badges_awarded: null,
          notif_feed: null,
          __clock_probe__: null,
        };
        if (cleanGlobalValue && typeof cleanGlobalValue === "object") {
          rootPatch["config/global"] = {
            key: "global",
            value: cleanGlobalValue,
            updated_at: nowIso,
          };
        }
        if (wipePlayers) {
          rootPatch.players = null;
        } else {
          const curPlayers = await this.select("players", "", { forceNetwork: true });
          const cleanedPlayers = {};
          curPlayers.forEach((p) => {
            cleanedPlayers[encodeFbKey(p.id)] = {
              ...p,
              thigh_id: null,
              second_thigh_id: null,
              tested_games: [],
              updated_at: nowIso,
            };
          });
          rootPatch.players = Object.keys(cleanedPlayers).length ? cleanedPlayers : null;
        }
        const res = await fetch(`${fbUrl}/.json?print=silent`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(rootPatch),
        });
        if (!res.ok) {
          throw new Error(`Firebase 彩排清空失敗 (HTTP ${res.status})`);
        }
        _pendingLocalWrites.forEach((entry) => {
          if (entry && entry.timer) clearTimeout(entry.timer);
        });
        _pendingLocalWrites.clear();
        _fbRootCache = null;
        return true;
      }

      if (cleanGlobalValue && typeof cleanGlobalValue === "object") {
        await PartyDB.upsert("config", [{ key: "global", value: cleanGlobalValue }]);
      }
      if (!isSupabase) {
        try {
          const res = await fetch(`${baseUrl}/api/reset`, {
            method: "POST",
            headers: buildHeaders(),
            body: JSON.stringify({ wipePlayers }),
          });
          if (res.ok) return true;
        } catch (_) {}
      }
      const tablesToClear = [
        "ledger",
        "missions",
        "claims",
        "claim_approvals",
        "tables",
        "cheers",
        "theme_sessions",
        "theme_responses",
        "badges_awarded",
      ];
      for (const t of tablesToClear) {
        await PartyDB.remove(t, "id=neq.__never__");
      }
      if (wipePlayers) {
        await PartyDB.remove("players", "id=neq.__never__");
      } else {
        await PartyDB.update("players", "id=neq.__never__", {
          thigh_id: null,
          second_thigh_id: null,
          tested_games: [],
        });
      }
      return true;
    },

    pauseStream(nativeEpoch = 0) {
      // 防 iOS WKWebView 凍結排隊的 pauseStream() 在解鎖回前景後誤殺剛恢復的 SSE！
      if (document.visibilityState === "visible") return;
      if (nativeEpoch > 0 && nativeEpoch < _lastNativeLifecycleEpoch) return;
      if (nativeEpoch > _lastNativeLifecycleEpoch) _lastNativeLifecycleEpoch = nativeEpoch;
      if (typeof _activeSsePause === "function") {
        try {
          _activeSsePause();
        } catch (_) {}
      }
    },

    resumeStream(nativeEpoch = 0) {
      if (nativeEpoch > _lastNativeLifecycleEpoch) _lastNativeLifecycleEpoch = nativeEpoch;
      if (typeof _activeSseResume === "function") {
        try {
          _activeSseResume();
        } catch (_) {}
      }
    },

    invalidateCacheAndSync(forceReload = false, nativeEpoch = 0) {
      if (_nativeResumeDeferTimer) {
        clearTimeout(_nativeResumeDeferTimer);
        _nativeResumeDeferTimer = null;
      }
      if (nativeEpoch > _lastNativeLifecycleEpoch) {
        _lastNativeLifecycleEpoch = nativeEpoch;
      }
      const now = Date.now();
      const wasPaused = _isSsePaused;
      // 若剛從背景暫停解除，絕不可被 800ms 防抖或 2s 去重鎖攔截，必須立刻喚醒 SSE！
      if (!wasPaused) {
        if (!forceReload && now - _lastResumeSyncAt < 800) {
          return;
        }
        // 若過去 2 秒內已剛啟動 SSE 重連，勿因重複事件中止再拉一次整包
        if (_sseReconnectStartedAt > 0 && now - _sseReconnectStartedAt < 2000) {
          return;
        }
      }
      _lastResumeSyncAt = now;
      _pendingLocalWrites.forEach((p) => {
        if (p && p.timer) clearTimeout(p.timer);
      });
      _pendingLocalWrites.clear();

      if (getFirebaseUrl() && typeof _activeSseReconnect === "function") {
        let state = "disconnected";
        try {
          state = _activeSseReconnect(Boolean(forceReload));
        } catch (_) {}
        if (state === "healthy" && _fbRootCache && !forceReload) {
          // SSE 在 35 秒心跳週期內健康連線且快取完整：0 流量直接同步畫面！
          notifyAllSubscribers({ resume: true });
          return;
        }
        // 已觸發 SSE 重連：直接吃 SSE 連上後帶回的 put / 填快取（不並發重複 GET /.json），8 秒仍未到才降級拉一次
        if (_resumeFallbackTimer) clearTimeout(_resumeFallbackTimer);
        _resumeFallbackTimer = setTimeout(() => {
          _resumeFallbackTimer = null;
          if (_isSsePaused) return;
          _fbRootCache = null;
          notifyAllSubscribers({ forceResume: true });
        }, 8000);
        return;
      }
      _fbRootCache = null;
      notifyAllSubscribers({ forceResume: true });
    },

    subscribeChanges(onChange) {
      if (urlParams.get("nosse") === "1") {
        return () => {};
      }
      let debounceTimer = null;
      const scheduleEmit = (payload) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          onChange(payload);
        }, 100);
      };
      _activeSubscribers.add(scheduleEmit);

      const fbUrl = getFirebaseUrl();
      if (fbUrl) {
        // 🔥 Firebase Realtime Database 原生 SSE 增量串流監聽 + 退避重連 + 退背景暫停（徹底守住 10GB 免費額度！）
        let stopped = false;
        let pausedByNative = false;
        let abortCtrl = null;
        let sseConnected = false;
        let isFirstConnect = true;
        let skipInitialEmit = true;
        let lastSseActivityAt = 0;
        let fastReconnect = false;
        let backoffAttempt = 0;
        let wakeRetrySleep = null;
        let wakePauseSleep = null;

        const wakeAllSleeps = () => {
          if (wakePauseSleep) {
            const wp = wakePauseSleep;
            wakePauseSleep = null;
            wp();
          }
          if (wakeRetrySleep) {
            const w = wakeRetrySleep;
            wakeRetrySleep = null;
            w();
          }
        };

        _activeSsePause = () => {
          if (stopped || pausedByNative) return;
          pausedByNative = true;
          _isSsePaused = true;
          sseConnected = false;
          _sseReconnectStartedAt = 0;
          if (_resumeFallbackTimer) {
            clearTimeout(_resumeFallbackTimer);
            _resumeFallbackTimer = null;
          }
          if (abortCtrl) {
            try {
              abortCtrl.abort();
            } catch (_) {}
          }
        };

        _activeSseResume = () => {
          if (stopped || !pausedByNative) return;
          pausedByNative = false;
          _isSsePaused = false;
          fastReconnect = true;
          backoffAttempt = 0;
          _sseReconnectStartedAt = Date.now();
          wakeAllSleeps();
        };

        _activeSseReconnect = (force = false) => {
          if (stopped) return "stopped";
          const wasPaused = pausedByNative;
          pausedByNative = false;
          _isSsePaused = false;
          const staleMs = lastSseActivityAt > 0 ? Date.now() - lastSseActivityAt : Infinity;
          // Firebase RTDB keep-alive 為每 30 秒一次，門檻設 35 秒避免健康長連線每次切回前景都被誤砍重抓全庫！
          if (!force && !wasPaused && sseConnected && staleMs <= 35000) {
            return "healthy";
          }
          fastReconnect = true;
          backoffAttempt = 0;
          sseConnected = false;
          _sseReconnectStartedAt = Date.now();
          wakeAllSleeps();
          if (abortCtrl) {
            try {
              abortCtrl.abort();
            } catch (_) {}
          }
          return "reconnecting";
        };

        const connectFirebaseStream = async () => {
          const BACKOFF_MS = [2500, 5000, 10000, 20000, 60000];
          while (!stopped) {
            if (pausedByNative) {
              await new Promise((resolve) => {
                wakePauseSleep = resolve;
              });
              continue;
            }
            fastReconnect = false;
            let connectTimer = null;
            try {
              abortCtrl = new AbortController();
              const curCtrl = abortCtrl;
              // 12 秒連線逾時：防止切換 Wi-Fi/5G 時 fetch() 永久卡死退化成長時間輪詢
              connectTimer = setTimeout(() => {
                try {
                  curCtrl.abort();
                } catch (_) {}
              }, 12000);
              skipInitialEmit = false;
              // 冷啟動與重連啟動 fetch 前一律標記起始時間，避免 1.2s fallback 或短暫喚醒重複砍掉進行中的 /.json 串流
              _sseReconnectStartedAt = Date.now();
              const res = await fetch(`${fbUrl}/.json`, {
                headers: { Accept: "text/event-stream" },
                signal: curCtrl.signal,
              });
              clearTimeout(connectTimer);
              connectTimer = null;
              if (!res.ok || !res.body) throw new Error("SSE stream unavailable");
              sseConnected = true;
              backoffAttempt = 0;
              lastSseActivityAt = Date.now();
              const reader = res.body.getReader();
              const decoder = new TextDecoder();
              let buf = "";
              while (!stopped && !pausedByNative) {
                const { value, done } = await reader.read();
                if (done) break;
                lastSseActivityAt = Date.now();
                backoffAttempt = 0;
                buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
                let idx;
                while ((idx = buf.indexOf("\n\n")) !== -1) {
                  const block = buf.slice(0, idx);
                  buf = buf.slice(idx + 2);
                  let evType = "";
                  let dataLines = [];
                  block.split("\n").forEach((ln) => {
                    if (ln.startsWith("event:")) evType = ln.slice(6).trim();
                    else if (ln.startsWith("data:")) dataLines.push(ln.slice(5).trim());
                  });
                  if (evType === "cancel" || evType === "auth_revoked") {
                    throw new Error(`SSE ${evType}`);
                  }
                  if (evType === "keep-alive") {
                    _fbCacheAt = Date.now();
                    continue;
                  }
                  if (evType === "put" || evType === "patch") {
                    if (_resumeFallbackTimer) {
                      clearTimeout(_resumeFallbackTimer);
                      _resumeFallbackTimer = null;
                    }
                    _sseReconnectStartedAt = 0;
                    let applied = false;
                    let silentEvent = false;
                    try {
                      const parsed = JSON.parse(dataLines.join("\n"));
                      if (parsed && typeof parsed === "object" && "path" in parsed) {
                        const pStr = String(parsed.path || "");
                        if (pStr.startsWith("/__clock_probe__")) {
                          silentEvent = true;
                        } else if (pStr.startsWith("/notif_feed")) {
                          // 靜默更新 /notif_feed 供自動修剪參考，不觸發 UI 重繪
                          applyFirebaseSseEvent(fbUrl, evType, parsed.path, parsed.data);
                          silentEvent = true;
                        } else {
                          applied = applyFirebaseSseEvent(fbUrl, evType, parsed.path, parsed.data);
                        }
                      }
                    } catch (_) {
                      _fbRootCache = null;
                    }
                    if (silentEvent) continue;
                    const hadPrimeWaiters = _fbStreamPrimeWaiters.length > 0;
                    if (!applied) _fbRootCache = null;
                    else resolveStreamPrimeWaiters();
                    const wasFirstConnect = isFirstConnect;
                    isFirstConnect = false;
                    if (skipInitialEmit || (wasFirstConnect && hadPrimeWaiters)) {
                      skipInitialEmit = false;
                    } else {
                      scheduleEmit({ firebaseStream: true });
                    }
                  }
                }
              }
            } catch (_) {
              if (connectTimer) clearTimeout(connectTimer);
              sseConnected = false;
              // 若是主動 fastReconnect 觸發 abort()，保留 _sseReconnectStartedAt 2 秒防重鎖不歸零
              if (!fastReconnect) _sseReconnectStartedAt = 0;
            }
            sseConnected = false;
            if (!stopped && !pausedByNative) {
              const delayMs = fastReconnect
                ? 120
                : BACKOFF_MS[Math.min(backoffAttempt, BACKOFF_MS.length - 1)];
              if (!fastReconnect) backoffAttempt = Math.min(backoffAttempt + 1, BACKOFF_MS.length - 1);
              await new Promise((resolve) => {
                const t = setTimeout(() => {
                  wakeRetrySleep = null;
                  resolve();
                }, delayMs);
                wakeRetrySleep = () => {
                  clearTimeout(t);
                  resolve();
                };
              });
            }
          }
        };
        connectFirebaseStream();
        const onVisibilityResume = () => {
          if (document.visibilityState === "visible") {
            const now = Date.now();
            // 手機時鐘不需每分鐘寫庫廣播，每 30 分鐘重校一次即可（大幅減少全場 __clock_probe__ 廣播）
            if (now - _lastClockSyncAt > 1800000) {
              _lastClockSyncAt = now;
              this.syncClock().catch(() => {});
            }
            // 原生 Android/iOS App 內統一交由 Flutter onNativeResume(seenMap) 先灌入已看推播鍵再喚醒 SSE（避開雙重推播與搶跑！），保留 1.2s 保底備援
            const inNativeApp = Boolean(
              window.__NYE_NATIVE_DEVICE_ID__ && String(window.__NYE_NATIVE_DEVICE_ID__).trim()
            );
            if (inNativeApp) {
              if (_nativeResumeDeferTimer) clearTimeout(_nativeResumeDeferTimer);
              _nativeResumeDeferTimer = setTimeout(() => {
                _nativeResumeDeferTimer = null;
                if (document.visibilityState === "visible") {
                  this.invalidateCacheAndSync(false);
                }
              }, 1200);
              return;
            }
            this.invalidateCacheAndSync(false);
          }
        };
        document.addEventListener("visibilitychange", onVisibilityResume);
        window.addEventListener("pageshow", onVisibilityResume);

        // 僅在 SSE 斷線或半開逾時 (>45s) 時重連；退背景暫停時 0 輪詢，斷線降級輪詢拉長至 60s 徹底防爆流！
        const pollTimer = setInterval(() => {
          if (pausedByNative) return;
          const now = Date.now();
          if (sseConnected && lastSseActivityAt > 0 && now - lastSseActivityAt > 45000) {
            if (typeof _activeSseReconnect === "function") _activeSseReconnect(true);
            return;
          }
          if (!sseConnected && (!_fbRootCache || now - _fbCacheAt > 60000)) {
            _fbRootCache = null;
            scheduleEmit({ poll: true });
          }
        }, 12000);
        return () => {
          stopped = true;
          pausedByNative = false;
          _isSsePaused = false;
          wakeAllSleeps();
          _activeSubscribers.delete(scheduleEmit);
          if (_activeSseReconnect) _activeSseReconnect = null;
          if (_activeSsePause) _activeSsePause = null;
          if (_activeSseResume) _activeSseResume = null;
          if (_nativeResumeDeferTimer) {
            clearTimeout(_nativeResumeDeferTimer);
            _nativeResumeDeferTimer = null;
          }
          if (_resumeFallbackTimer) {
            clearTimeout(_resumeFallbackTimer);
            _resumeFallbackTimer = null;
          }
          document.removeEventListener("visibilitychange", onVisibilityResume);
          window.removeEventListener("pageshow", onVisibilityResume);
          if (debounceTimer) clearTimeout(debounceTimer);
          if (abortCtrl) abortCtrl.abort();
          clearInterval(pollTimer);
        };
      }

      let pollTimer = null;
      if (!isSupabase && window.EventSource) {
        const es = new EventSource(`${baseUrl}/api/events`);
        es.addEventListener("db_change", (ev) => {
          try {
            scheduleEmit(JSON.parse(ev.data));
          } catch (_) {
            scheduleEmit({});
          }
        });
        pollTimer = setInterval(() => scheduleEmit({ poll: true }), 15000);
        return () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          es.close();
          clearInterval(pollTimer);
        };
      }
      pollTimer = setInterval(() => scheduleEmit({ poll: true }), 6000);
      return () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        clearInterval(pollTimer);
      };
    },
  };

  function compressAvatarSquare(file, size = 256, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const minSide = Math.min(img.width, img.height) || 1;
          const sx = Math.floor((img.width - minSide) / 2);
          const sy = Math.floor((img.height - minSide) / 2);
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error("頭貼圖片壓縮失敗，請改選其他照片或 Emoji 頭貼！"));
            },
            "image/jpeg",
            quality
          );
        };
        img.onerror = () =>
          reject(new Error("此圖片格式瀏覽器無法解碼（例如部分 HEIC），請改選 JPG／PNG 或先截圖後再上傳！"));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error("讀取頭貼照片失敗，請重試！"));
      reader.readAsDataURL(file);
    });
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error("圖片編碼失敗，請重試！"));
      r.readAsDataURL(blob);
    });
  }

  let audioCtx = null;
  let _audioSilentUnlocked = false;
  const _wavB64Cache = {};
  const _htmlAudioPool = [];

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted")) {
      audioCtx.resume().catch(() => {});
    }
    if (audioCtx && !_audioSilentUnlocked && audioCtx.state === "running") {
      try {
        const silent = audioCtx.createBuffer(1, 1, 22050);
        const src = audioCtx.createBufferSource();
        src.buffer = silent;
        src.connect(audioCtx.destination);
        src.start(0);
        _audioSilentUnlocked = true;
      } catch (_) {}
    }
    return audioCtx;
  }

  // 純前端 16-bit PCM WAV 音效合成器：支援 iOS 原生 AVAudioSession.playback 穿透實體靜音鍵與 HTML5 Audio 播放！
  function buildToneWavBase64(type) {
    if (_wavB64Cache[type]) return _wavB64Cache[type];
    const sr = 22050;
    const durSec =
      type === "firecrackers" ? 1.95 : type === "win" ? 0.68 : type === "thunder" ? 0.65 : 0.42;
    const numSamples = Math.floor(sr * durSec);
    const samples = new Float32Array(numSamples);

    const addTone = (freqStart, freqEnd, startSec, lenSec, amp, wave = "tri") => {
      const s0 = Math.max(0, Math.floor(startSec * sr));
      const s1 = Math.min(numSamples, Math.floor((startSec + lenSec) * sr));
      let phase = 0;
      for (let i = s0; i < s1; i++) {
        const prog = (i - s0) / Math.max(1, s1 - s0);
        const freq = freqStart + (freqEnd - freqStart) * prog;
        phase += (2 * Math.PI * freq) / sr;
        const env = Math.exp(-prog * 4.8) * Math.min(1, (i - s0) / (0.004 * sr));
        let v = 0;
        if (wave === "saw") v = ((phase / Math.PI) % 2) - 1;
        else if (wave === "tri") v = (2 / Math.PI) * Math.asin(Math.sin(phase));
        else v = Math.sin(phase);
        samples[i] += v * amp * env;
      }
    };

    const addNoiseBurst = (startSec, lenSec, amp, decayRate = 18) => {
      const s0 = Math.max(0, Math.floor(startSec * sr));
      const s1 = Math.min(numSamples, Math.floor((startSec + lenSec) * sr));
      let prev = 0;
      for (let i = s0; i < s1; i++) {
        const prog = (i - s0) / Math.max(1, s1 - s0);
        const white = Math.random() * 2 - 1;
        prev = prev * 0.55 + white * 0.45;
        samples[i] += prev * amp * Math.exp(-prog * decayRate);
      }
    };

    if (type === "bell") {
      [587.33, 880, 1174.66].forEach((f, idx) => addTone(f, f, idx * 0.085, 0.26, 0.36, "tri"));
    } else if (type === "win") {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) =>
        addTone(f, f, idx * 0.09, idx === 3 ? 0.38 : 0.24, 0.38, "tri")
      );
    } else if (type === "fire") {
      addTone(880, 880, 0, 0.16, 0.4, "saw");
      addTone(987.77, 880, 0.14, 0.22, 0.4, "saw");
    } else if (type === "thunder") {
      addNoiseBurst(0, 0.14, 0.72, 9);
      addTone(190, 46, 0.01, 0.58, 0.48, "saw");
      addNoiseBurst(0.11, 0.48, 0.46, 5.5);
    } else if (type === "firecrackers") {
      for (let p = 0; p < 24; p++) {
        addNoiseBurst(p * 0.068 + (p % 3) * 0.011, 0.075, 0.55, 14);
      }
      [0.05, 0.65, 1.25].forEach((off) => addTone(165, 38, off, 0.35, 0.48, "sine"));
      [523.25, 587.33, 659.25, 783.99, 880, 1046.5].forEach((f, idx) =>
        addTone(f, f, 0.16 + idx * 0.125, idx === 5 ? 0.55 : 0.22, 0.32, "tri")
      );
    } else {
      [440, 554.37].forEach((f, idx) => addTone(f, f, idx * 0.09, 0.24, 0.34, "tri"));
    }

    const dataBytes = numSamples * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buf);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataBytes, true);
    for (let i = 0; i < numSamples; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    }

    const bytes = new Uint8Array(buf);
    let bin = "";
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    const b64 = btoa(bin);
    _wavB64Cache[type] = b64;
    return b64;
  }

  function playSynthesizedSound(type) {
    const b64 = buildToneWavBase64(type);
    // 1. iOS 原生 App 通道：直接由 Swift AVAudioPlayer (.playback) 播放，100% 無視 iPhone 側邊靜音鍵！
    if (window.__NYE_IOS_NATIVE_AUDIO__ && window.NYEPartyBridge && window.NYEPartyBridge.postMessage) {
      try {
        window.NYEPartyBridge.postMessage(JSON.stringify({ type: "play_wav", wavBase64: b64 }));
        return true;
      } catch (_) {}
    }
    // 2. HTML5 Audio (AVPlayer / Android MediaPlayer) 優先播放，失敗時自動降級至 WebAudio
    try {
      if (typeof Audio !== "undefined") {
        let el = _htmlAudioPool.find((a) => a.paused || a.ended);
        if (!el) {
          el = new Audio();
          el.preload = "auto";
          if (_htmlAudioPool.length < 6) _htmlAudioPool.push(el);
        }
        el.volume = 0.92;
        el.src = `data:audio/wav;base64,${b64}`;
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => playWebAudioFallback(type));
        }
        return true;
      }
    } catch (_) {}
    playWebAudioFallback(type);
    return true;
  }

  function playWebAudioFallback(type) {
    try {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes =
        type === "bell"
          ? [587.33, 880, 1174.66]
          : type === "win"
          ? [523.25, 659.25, 783.99, 1046.5]
          : type === "fire"
          ? [880, 880]
          : type === "thunder"
          ? [180, 92, 55]
          : type === "firecrackers"
          ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98]
          : [440, 554.37];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type === "fire" || type === "thunder" ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.09);
        gain.gain.setValueAtTime(0.2, now + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.34);
      });
    } catch (_) {}
  }

  let _fwAnimId = null;
  let _fwBurstTimers = [];

  function stopCanvasFx() {
    if (_fwAnimId) {
      cancelAnimationFrame(_fwAnimId);
      _fwAnimId = null;
    }
    _fwBurstTimers.forEach((tid) => clearTimeout(tid));
    _fwBurstTimers = [];
  }

  const PartyFX = {
    isMuted() {
      try {
        return localStorage.getItem("nye_fx_muted") === "1";
      } catch (_) {
        return false;
      }
    },

    toggleMute() {
      const next = !this.isMuted();
      try {
        localStorage.setItem("nye_fx_muted", next ? "1" : "0");
      } catch (_) {}
      if (!next) {
        this.unlockAudio();
        this.playTone("bell");
      }
      return next;
    },

    unlockAudio() {
      if (this.isMuted()) return;
      ensureAudio();
    },

    playTone(type = "bell") {
      if (this.isMuted()) return;
      playSynthesizedSound(type);
    },

    // 🧨 喜慶跨年鞭炮霹靂啪啦聲 ＋ 煙火升空砲響 ＋ 新年五聲音階號角
    playFirecrackers() {
      this.haptic("heavy");
      setTimeout(() => this.haptic("medium"), 220);
      setTimeout(() => this.haptic("heavy"), 480);
      setTimeout(() => this.haptic("medium"), 820);
      if (this.isMuted()) return true;
      playSynthesizedSound("firecrackers");
      return true;
    },

    // 🎆 全螢幕繽紛跨年煙火 ＋ 慶典星光粒子動畫引擎
    launchFireworksShow(opts = {}) {
      const canvas = document.getElementById("fx-canvas");
      if (!canvas) return false;
      const showCelebration = Boolean(opts.celebration || opts.confetti);
      const durationMs = Number(opts.durationMs) || 2600;

      stopCanvasFx();

      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.display = "block";
      canvas.classList.remove("hidden");
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;

      const palette = ["#fbbf24", "#fb7185", "#38bdf8", "#34d399", "#fde047", "#f472b6", "#c084fc"];
      const sparks = [];
      const floaters = [];

      const spawnBurst = (cx, cy) => {
        const count = 28;
        const baseColor = palette[Math.floor(Math.random() * palette.length)];
        for (let i = 0; i < count; i++) {
          const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
          const spd = (2.2 + Math.random() * 5.0) * dpr;
          sparks.push({
            x: cx,
            y: cy,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            alpha: 1,
            decay: 0.018 + Math.random() * 0.012,
            radius: (2.2 + Math.random() * 2.0) * dpr,
            color: Math.random() < 0.3 ? "#fef08a" : baseColor,
          });
        }
      };

      const w = () => canvas.width;
      const h = () => canvas.height;
      spawnBurst(w() * 0.5, h() * 0.26);
      const delays = durationMs <= 2000 ? [220, 560] : [260, 620, 1020, 1480];
      _fwBurstTimers = delays
        .filter((d) => d < durationMs - 200)
        .map((delay) =>
          setTimeout(() => {
            spawnBurst(
              w() * (0.18 + Math.random() * 0.64),
              h() * (0.16 + Math.random() * 0.34)
            );
          }, delay)
        );

      if (showCelebration) {
        const icons = ["🎆", "✨", "🎉", "🥂", "🌟"];
        for (let i = 0; i < 20; i++) {
          floaters.push({
            x: Math.random() * w(),
            y: -Math.random() * h() * 0.8 - 20 * dpr,
            vy: (2.3 + Math.random() * 2.8) * dpr,
            vx: (Math.random() - 0.5) * 1.4 * dpr,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.07,
            size: (20 + Math.random() * 12) * dpr,
            icon: icons[i % icons.length],
          });
        }
      }

      const startTs = performance.now();
      const step = (now) => {
        const elapsed = now - startTs;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = sparks.length - 1; i >= 0; i--) {
          const p = sparks[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.09 * dpr;
          p.vx *= 0.985;
          p.alpha -= p.decay;
          if (p.alpha <= 0) {
            sparks.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = Math.max(0, p.alpha * 0.35);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 2.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (showCelebration) {
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          for (const f of floaters) {
            f.x += f.vx + Math.sin(elapsed * 0.004 + f.rot) * 0.5 * dpr;
            f.y += f.vy;
            f.rot += f.vrot;
            if (elapsed < durationMs * 0.65 && f.y > canvas.height + 30 * dpr) {
              f.y = -25 * dpr;
              f.x = Math.random() * canvas.width;
            }
            ctx.save();
            ctx.translate(f.x, f.y);
            ctx.rotate(f.rot * 0.25);
            ctx.font = `${Math.round(f.size)}px sans-serif`;
            ctx.globalAlpha = elapsed > durationMs - 600 ? Math.max(0, (durationMs - elapsed) / 600) : 0.96;
            ctx.fillText(f.icon, 0, 0);
            ctx.restore();
          }
        }

        if (elapsed < durationMs || sparks.length > 0) {
          _fwAnimId = requestAnimationFrame(step);
        } else {
          stopCanvasFx();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.classList.add("hidden");
          canvas.style.display = "none";
        }
      };
      _fwAnimId = requestAnimationFrame(step);
      return true;
    },

    // ⚡ 落敗／踩雷／未命中專屬：全螢幕雷霆閃電劈落視覺動畫
    launchLightningShow(opts = {}) {
      const canvas = document.getElementById("fx-canvas");
      if (!canvas) return false;
      const durationMs = Number(opts.durationMs) || 1550;

      stopCanvasFx();

      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.display = "block";
      canvas.classList.remove("hidden");
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;

      const bolts = [];
      const buildBolt = (startX) => {
        const pts = [{ x: startX, y: 0 }];
        let cx = startX;
        let cy = 0;
        const targetY = canvas.height * (0.68 + Math.random() * 0.22);
        while (cy < targetY) {
          cy += (22 + Math.random() * 28) * dpr;
          cx += (Math.random() - 0.5) * 68 * dpr;
          pts.push({ x: cx, y: cy });
        }
        bolts.push({ pts, alpha: 1, width: (3.2 + Math.random() * 2.2) * dpr });
      };

      buildBolt(canvas.width * (0.32 + Math.random() * 0.36));
      _fwBurstTimers = [180, 420].map((d) =>
        setTimeout(() => buildBolt(canvas.width * (0.2 + Math.random() * 0.6)), d)
      );

      const startTs = performance.now();
      const step = (now) => {
        const elapsed = now - startTs;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (elapsed < 260) {
          const flashAlpha = (1 - elapsed / 260) * 0.22;
          ctx.fillStyle = `rgba(125, 211, 252, ${flashAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i];
          b.alpha -= 0.038;
          if (b.alpha <= 0) {
            bolts.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.lineJoin = "round";
          ctx.beginPath();
          b.pts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.globalAlpha = Math.max(0, b.alpha * 0.35);
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = b.width * 2.4;
          ctx.stroke();
          ctx.globalAlpha = Math.max(0, b.alpha);
          ctx.strokeStyle = "#e0f2fe";
          ctx.lineWidth = b.width;
          ctx.stroke();
          ctx.restore();
        }

        if (elapsed < durationMs || bolts.length > 0) {
          _fwAnimId = requestAnimationFrame(step);
        } else {
          stopCanvasFx();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.classList.add("hidden");
          canvas.style.display = "none";
        }
      };
      _fwAnimId = requestAnimationFrame(step);
      return true;
    },

    haptic(style = "medium") {
      try {
        if (window.NYEPartyBridge && window.NYEPartyBridge.postMessage) {
          window.NYEPartyBridge.postMessage(JSON.stringify({ type: "haptic", style }));
        } else if (navigator.vibrate) {
          navigator.vibrate(style === "heavy" ? [80, 40, 120] : 35);
        }
      } catch (_) {}
    },

    syncPlayerToNative(playerId) {
      try {
        if (window.NYEPartyBridge && window.NYEPartyBridge.postMessage) {
          window.NYEPartyBridge.postMessage(
            JSON.stringify({
              type: "sync_player",
              playerId: String(playerId || ""),
            })
          );
        }
      } catch (_) {}
    },

    async notify(title, body, target = null) {
      PartyFX.playTone("bell");
      PartyFX.haptic("heavy");
      const payloadStr =
        target && typeof target === "object"
          ? JSON.stringify(target)
          : typeof target === "string"
          ? target
          : "";
      try {
        const bridge = window.NYEPartyBridge;
        if (bridge && bridge.postMessage) {
          try {
            bridge.postMessage(
              JSON.stringify({ type: "notify", title, body, payload: payloadStr })
            );
          } catch (_) {}
          return;
        }
        if ("Notification" in window) {
          if (Notification.permission === "default") {
            await Notification.requestPermission();
          }
          if (Notification.permission === "granted") {
            const n = new Notification(title, { body });
            if (payloadStr) {
              n.onclick = () => {
                try {
                  window.focus();
                  if (window.PartyApp && window.PartyApp.handleNotificationTap) {
                    window.PartyApp.handleNotificationTap(payloadStr);
                  }
                } catch (_) {}
              };
            }
          }
        }
      } catch (_) {}
    },

    async requestNotifyPermission() {
      PartyFX.unlockAudio();
      try {
        if (window.NYEPartyBridge && window.NYEPartyBridge.postMessage) {
          window.NYEPartyBridge.postMessage(
            JSON.stringify({ type: "request_permission" })
          );
          return true;
        }
        if ("Notification" in window && Notification.permission === "default") {
          await Notification.requestPermission();
        }
      } catch (_) {}
      return true;
    },
  };

  window.PartyDB = PartyDB;
  window.PartyFX = PartyFX;
})();
