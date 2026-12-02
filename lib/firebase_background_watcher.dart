import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// 全域推播點擊事件轉發中心（支援 App 冷啟動點擊通知 ＆ 背景喚醒點擊跳轉）
class NotificationTapHub {
  NotificationTapHub._();
  static final NotificationTapHub instance = NotificationTapHub._();

  final StreamController<String> _controller =
      StreamController<String>.broadcast();
  final List<String> _pendingPayloads = <String>[];

  Stream<String> get stream => _controller.stream;

  void emitTap(String? payload) {
    final trimmed = (payload ?? '').trim();
    if (trimmed.isEmpty) return;
    if (_controller.hasListener) {
      _controller.add(trimmed);
    } else {
      _pendingPayloads.add(trimmed);
    }
  }

  List<String> drainPending() {
    if (_pendingPayloads.isEmpty) return const <String>[];
    final copy = List<String>.from(_pendingPayloads);
    _pendingPayloads.clear();
    return copy;
  }
}

typedef BackgroundNotifyCallback = Future<void> Function(
  String title,
  String body,
  String payload,
);

/// 鎖屏／背景狀態下的原生 Firebase 極致省流即時推播守護器（v1.0.24）
/// 僅訂閱超輕量 `/notif_feed.json`（~4 KB 環形緩衝，非 2 MB 全庫 `/.json`），
/// 降低背景下載流量 99.7% 以上，徹底守住免費 Spark 10 GB 額度！
class FirebaseBackgroundWatcher {
  final String firebaseDbUrl;
  final String playerId;
  final BackgroundNotifyCallback onNotify;
  final HttpClient Function()? httpClientFactory;
  final Duration pollInterval;

  bool _running = false;
  bool _primed = false;
  bool _sseConnected = false;
  DateTime _lastSseActivity = DateTime.fromMillisecondsSinceEpoch(0);
  Completer<void>? _primeCompleter;
  Future<void> _frameChain = Future<void>.value();
  HttpClient? _pollClient;
  int _reconnectAttempts = 0;
  HttpClient? _sseClient;
  StreamSubscription<String>? _sseSub;
  Timer? _pollTimer;
  Timer? _reconnectTimer;

  final Map<String, Map<String, dynamic>> _feed =
      <String, Map<String, dynamic>>{};
  final Set<String> _seenEventIds = <String>{};

  final Set<String> _emittedTables = <String>{};
  final Set<String> _emittedNudges = <String>{};
  final Set<String> _emittedClaims = <String>{};
  final Set<String> _emittedApprovedClaims = <String>{};
  final Set<String> _emittedThemes = <String>{};
  final Set<String> _emittedScenes = <String>{};

  FirebaseBackgroundWatcher({
    required this.firebaseDbUrl,
    required this.playerId,
    required this.onNotify,
    this.httpClientFactory,
    this.pollInterval = const Duration(seconds: 120),
  });

  bool get isRunning => _running;

  String get _cleanBaseUrl => firebaseDbUrl.trim().replaceAll(RegExp(r'/+$'), '');

  Uri get _feedUri => Uri.parse('$_cleanBaseUrl/notif_feed.json');

  HttpClient _newClient() {
    final c = httpClientFactory != null ? httpClientFactory!() : HttpClient();
    c.connectionTimeout = const Duration(seconds: 8);
    return c;
  }

  Future<void> start() async {
    if (_running || playerId.trim().isEmpty || _cleanBaseUrl.isEmpty) return;
    _running = true;
    _primeCompleter = Completer<void>();
    await _connectSse();
    if (!_running) return;
    if (_sseConnected && !_primed && _primeCompleter != null) {
      await _primeCompleter!.future.timeout(
        const Duration(seconds: 8),
        onTimeout: () {},
      );
    }
    if (_running && !_primed) {
      await pollOnce();
    }
    if (!_running) return;
    _pollTimer = Timer.periodic(pollInterval, (_) {
      if (!_running) return;
      final stale =
          DateTime.now().difference(_lastSseActivity) >
          const Duration(seconds: 70);
      if (!_sseConnected) {
        pollOnce();
      } else if (stale) {
        _sseConnected = false;
        _connectSse();
      }
    });
  }

  Map<String, List<String>> stopAndDrainSeenKeys() {
    _running = false;
    _sseConnected = false;
    if (_primeCompleter != null && !_primeCompleter!.isCompleted) {
      _primeCompleter!.complete();
    }
    _primeCompleter = null;
    _pollTimer?.cancel();
    _pollTimer = null;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _sseSub?.cancel();
    _sseSub = null;
    _sseClient?.close(force: true);
    _sseClient = null;
    _pollClient?.close(force: true);
    _pollClient = null;

    final out = <String, List<String>>{
      'tables': _emittedTables.toList(),
      'nudges': _emittedNudges.toList(),
      'claims': _emittedClaims.toList(),
      'approvedClaims': _emittedApprovedClaims.toList(),
      'themes': _emittedThemes.toList(),
      'scenes': _emittedScenes.toList(),
    };
    _emittedTables.clear();
    _emittedNudges.clear();
    _emittedClaims.clear();
    _emittedApprovedClaims.clear();
    _emittedThemes.clear();
    _emittedScenes.clear();
    return out;
  }

  Future<void> pollOnce() async {
    if (!_running) return;
    final client = _newClient();
    _pollClient = client;
    try {
      final req = await client.getUrl(_feedUri);
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      final res = await req.close().timeout(const Duration(seconds: 8));
      if (!_running) return;
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final raw = await utf8.decoder.bind(res).join();
        if (!_running) return;
        final decoded = jsonDecode(raw);
        if (decoded == null) {
          await _enqueueWork(() => _replaceFeed(<String, dynamic>{}));
        } else if (decoded is Map) {
          await _enqueueWork(
            () => _replaceFeed(Map<String, dynamic>.from(decoded)),
          );
        }
      }
    } catch (_) {
      // 忽略背景暫時斷網，等待下一次輪詢或 SSE 重連
    } finally {
      if (identical(_pollClient, client)) _pollClient = null;
      client.close(force: true);
    }
  }

  Future<void> _enqueueWork(Future<void> Function() task) {
    final next = _frameChain.then((_) async {
      if (!_running) return;
      await task();
    });
    _frameChain = next.catchError((_) {});
    return next;
  }

  Future<void> _connectSse() async {
    if (!_running) return;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _sseSub?.cancel();
    _sseClient?.close(force: true);
    final client = _newClient();
    _sseClient = client;

    try {
      final req = await client.getUrl(_feedUri);
      req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
      req.headers.set(HttpHeaders.cacheControlHeader, 'no-cache');
      final res = await req.close().timeout(const Duration(seconds: 10));
      if (!identical(_sseClient, client)) {
        client.close(force: true);
        return;
      }
      if (!_running || res.statusCode != 200) {
        client.close(force: true);
        if (identical(_sseClient, client)) _sseClient = null;
        _sseConnected = false;
        if (_running) _scheduleReconnect();
        return;
      }

      _sseConnected = true;
      _reconnectAttempts = 0;
      _lastSseActivity = DateTime.now();
      String currentEvent = 'message';
      final dataLines = <String>[];

      _sseSub = utf8.decoder
          .bind(res)
          .transform(const LineSplitter())
          .listen(
            (line) {
              if (!_running || !identical(_sseClient, client)) return;
              _reconnectAttempts = 0;
              _lastSseActivity = DateTime.now();
              if (line.isEmpty) {
                if (dataLines.isNotEmpty) {
                  final rawData = dataLines.join('\n');
                  final ev = currentEvent;
                  dataLines.clear();
                  currentEvent = 'message';
                  _enqueueWork(() => _handleSseFrame(ev, rawData));
                }
                return;
              }
              if (line.startsWith('event:')) {
                currentEvent = line.substring(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.add(line.substring(5).trim());
              }
            },
            onError: (_) {
              if (!identical(_sseClient, client)) return;
              _sseConnected = false;
              _scheduleReconnect();
            },
            onDone: () {
              if (!identical(_sseClient, client)) return;
              _sseConnected = false;
              _scheduleReconnect();
            },
            cancelOnError: true,
          );
    } catch (_) {
      client.close(force: true);
      if (!identical(_sseClient, client)) return;
      _sseClient = null;
      _sseConnected = false;
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    if (!_running) return;
    _reconnectTimer?.cancel();
    final sec = (5 << _reconnectAttempts).clamp(5, 30);
    if (_reconnectAttempts < 4) _reconnectAttempts++;
    _reconnectTimer = Timer(Duration(seconds: sec), () {
      _reconnectTimer = null;
      if (_running) _connectSse();
    });
  }

  Future<void> _handleSseFrame(String eventType, String rawData) async {
    if (!_running) return;
    if (eventType != 'put' && eventType != 'patch') return;
    try {
      final decoded = jsonDecode(rawData);
      if (decoded is! Map) return;
      final path = (decoded['path'] as String?) ?? '/';
      final data = decoded['data'];
      if (path == '/') {
        if (data == null) {
          if (eventType == 'put') {
            await _replaceFeed(<String, dynamic>{});
          }
          return;
        }
        if (data is Map) {
          if (eventType == 'put') {
            await _replaceFeed(Map<String, dynamic>.from(data));
          } else {
            data.forEach((k, v) {
              final ks = k.toString();
              if (v == null) {
                _feed.remove(ks);
              } else if (v is Map) {
                final row = Map<String, dynamic>.from(v);
                row['id'] ??= ks;
                _feed[ks] = row;
              }
            });
            await _evaluateFeed();
          }
        }
        return;
      }

      final segs = path.split('/').where((s) => s.isNotEmpty).toList();
      if (segs.isEmpty) return;
      final evId = segs[0];
      if (data == null && eventType == 'put') {
        _feed.remove(evId);
      } else if (data is Map) {
        final row = Map<String, dynamic>.from(data);
        row['id'] ??= evId;
        _feed[evId] = row;
      }
      await _evaluateFeed();
    } catch (_) {}
  }

  Future<void> _replaceFeed(Map<String, dynamic> incoming) async {
    _feed.clear();
    incoming.forEach((k, v) {
      if (v is Map) {
        final row = Map<String, dynamic>.from(v);
        final id = (row['id']?.toString() ?? k.toString());
        row['id'] = id;
        _feed[id] = row;
      }
    });
    await _evaluateFeed();
  }

  List<String> _toStringList(dynamic raw) {
    if (raw is List) {
      return raw.where((e) => e != null).map((e) => e.toString()).toList();
    }
    if (raw is Map) {
      return raw.values
          .where((e) => e != null)
          .map((e) => e.toString())
          .toList();
    }
    return const <String>[];
  }

  void _recordDedup(String bucket, String key) {
    if (key.isEmpty) return;
    switch (bucket) {
      case 'tables':
        _emittedTables.add(key);
        break;
      case 'nudges':
        _emittedNudges.add('${playerId}_$key');
        break;
      case 'claims':
        _emittedClaims.add(key);
        break;
      case 'approvedClaims':
        _emittedApprovedClaims.add(key);
        break;
      case 'themes':
        _emittedThemes.add(key);
        break;
      case 'scenes':
        // 先刪再加確保最近一次場景永遠排在尾端（防鎖屏期間 A -> B -> A 來回切換時 lastKnownScene 誤指到 B）
        _emittedScenes
          ..remove(key)
          ..add(key);
        break;
      default:
        break;
    }
  }

  Future<void> _evaluateFeed() async {
    if (!_running) return;
    if (!_primed) {
      _seenEventIds.addAll(_feed.keys);
      _primed = true;
      if (_primeCompleter != null && !_primeCompleter!.isCompleted) {
        _primeCompleter!.complete();
      }
      return;
    }

    final entries = List.of(_feed.entries)
      ..sort((a, b) {
        final ta = (a.value['ts'] is num) ? (a.value['ts'] as num).toInt() : 0;
        final tb = (b.value['ts'] is num) ? (b.value['ts'] as num).toInt() : 0;
        return ta.compareTo(tb);
      });

    for (final entry in entries) {
      if (!_running) return;
      final id = entry.key;
      if (_seenEventIds.contains(id)) continue;
      _seenEventIds.add(id);

      final ev = entry.value;
      final actorId = ev['actorId']?.toString() ?? '';
      if (actorId == playerId) continue;

      final targetIds = _toStringList(ev['targetIds']).toSet();
      if (targetIds.isNotEmpty && !targetIds.contains(playerId)) continue;

      final excludeIds = _toStringList(ev['excludeIds']).toSet();
      if (excludeIds.contains(playerId)) continue;

      final title = ev['title']?.toString() ?? '';
      final body = ev['body']?.toString() ?? '';
      if (title.isEmpty) continue;

      final rawPayload = ev['payload'];
      final payload = rawPayload is String
          ? rawPayload
          : jsonEncode(rawPayload ?? const <String, dynamic>{});

      final bucket = ev['dedupBucket']?.toString() ?? '';
      final dedupKey = ev['dedupKey']?.toString() ?? '';
      _recordDedup(bucket, dedupKey);
      try {
        final decodedPayload = rawPayload is Map
            ? rawPayload
            : (rawPayload is String && rawPayload.trimLeft().startsWith('{')
                ? jsonDecode(rawPayload)
                : null);
        if (decodedPayload is Map && decodedPayload['scene'] != null) {
          final sc = decodedPayload['scene'].toString().trim();
          if (sc.isNotEmpty) {
            _recordDedup('scenes', sc);
          }
        }
      } catch (_) {}

      if (!_running) return;
      await onNotify(title, body, payload);
    }
  }
}
