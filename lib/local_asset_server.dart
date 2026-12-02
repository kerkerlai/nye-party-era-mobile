import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

/// 內建於手機 App 本機 (127.0.0.1) 的極速離線資源伺服器！
/// 優點：
///   1. 完全免架 Vercel / 免外部網站，手機打開 0.03 秒瞬間載入畫面！
///   2. 固定本機 Origin (127.0.0.1:18765)，確保 localStorage 登入綁定永久保存！
///   3. 在回傳 index.html 第一時間同步注入 Firebase 網址與硬體 Device ID，零非同步競爭！
class LocalAssetServer {
  HttpServer? _server;
  Future<String>? _startInFlight;
  Future<String>? _ensureInFlight;
  int _stopEpoch = 0;
  String firebaseDbUrl;
  String nativeDeviceId;
  String loggedInPlayerId;
  bool iosNativeAudio;

  LocalAssetServer({
    required this.firebaseDbUrl,
    required this.nativeDeviceId,
    this.loggedInPlayerId = '',
    this.iosNativeAudio = false,
  });

  int get port => _server?.port ?? 0;
  String get origin => 'http://127.0.0.1:$port';

  Future<String> start({int preferredPort = 18765}) async {
    if (_server != null) return origin;
    if (_startInFlight != null) return await _startInFlight!;
    final job = _doStart(preferredPort: preferredPort);
    _startInFlight = job;
    try {
      return await job;
    } finally {
      if (identical(_startInFlight, job)) _startInFlight = null;
    }
  }

  Future<String> _doStart({required int preferredPort}) async {
    if (_server != null) return origin;
    final epoch = _stopEpoch;
    HttpServer bound;
    try {
      bound = await HttpServer.bind(
        InternetAddress.loopbackIPv4,
        preferredPort,
        shared: true,
      );
    } catch (_) {
      bound = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    }
    if (_stopEpoch != epoch) {
      await bound.close(force: true);
      return origin;
    }
    _server = bound;
    _server!.listen(_handleRequest, onError: (_) {});
    return origin;
  }

  /// 檢查 iOS 長時間背景後本機 loopback socket 是否被系統收回；若已失效自動重啟（單飛保護避免並發重複綁定）！
  Future<String> ensureAlive({int preferredPort = 18765}) async {
    if (_ensureInFlight != null) return await _ensureInFlight!;
    final job = _doEnsureAlive(preferredPort: preferredPort);
    _ensureInFlight = job;
    try {
      return await job;
    } finally {
      if (identical(_ensureInFlight, job)) _ensureInFlight = null;
    }
  }

  Future<String> _doEnsureAlive({required int preferredPort}) async {
    final epoch = _stopEpoch;
    final curPort = port;
    if (_server != null && curPort > 0) {
      try {
        final sock = await Socket.connect(
          InternetAddress.loopbackIPv4,
          curPort,
          timeout: const Duration(milliseconds: 350),
        );
        await sock.close();
        if (_stopEpoch != epoch) return origin;
        return origin;
      } catch (_) {
        await _closeServer();
      }
    }
    if (_stopEpoch != epoch) return origin;
    return await start(preferredPort: preferredPort);
  }

  Future<void> _closeServer() async {
    final srv = _server;
    _server = null;
    if (srv != null) {
      await srv.close(force: true);
    }
  }

  Future<void> stop() async {
    _stopEpoch++;
    await _closeServer();
  }

  static String contentTypeForPath(String path) {
    final lower = path.toLowerCase();
    if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
    if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.js')) return 'application/javascript; charset=utf-8';
    if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    return 'application/octet-stream';
  }

  Future<void> _handleRequest(HttpRequest req) async {
    var headersSent = false;
    try {
      var rel = Uri.decodeComponent(req.uri.path);
      if (rel.isEmpty || rel == '/') {
        rel = '/index.html';
      }
      // 防路徑穿越保護
      final cleanRel = rel
          .split('/')
          .where((seg) => seg.isNotEmpty && seg != '.' && seg != '..')
          .join('/');
      final assetKey = 'assets/web/$cleanRel';

      final data = await rootBundle.load(assetKey);
      final rawBytes = data.buffer.asUint8List(
        data.offsetInBytes,
        data.lengthInBytes,
      );

      req.response.statusCode = HttpStatus.ok;
      req.response.headers.set('Cache-Control', 'no-store');
      req.response.headers.set(
        HttpHeaders.contentTypeHeader,
        contentTypeForPath(cleanRel),
      );

      if (cleanRel == 'index.html') {
        final html = utf8.decode(rawBytes);
        final restorePlayerJs = loggedInPlayerId.trim().isNotEmpty
            ? 'if (!localStorage.getItem("nye_party_player_id")) localStorage.setItem("nye_party_player_id", ${jsonEncode(loggedInPlayerId)});'
            : '';
        final injectedScript =
            '<script>'
            'window.__NYE_FIREBASE_DB_URL__ = ${jsonEncode(firebaseDbUrl)};'
            'window.__NYE_NATIVE_DEVICE_ID__ = ${jsonEncode(nativeDeviceId)};'
            'window.__NYE_IOS_NATIVE_AUDIO__ = ${iosNativeAudio ? "true" : "false"};'
            'try { localStorage.setItem("nye_device_id", ${jsonEncode(nativeDeviceId)}); $restorePlayerJs } catch (_) {}'
            '</script>';
        final patched = html.replaceFirst('</head>', '$injectedScript</head>');
        final outBytes = utf8.encode(patched);
        req.response.headers.contentLength = outBytes.length;
        headersSent = true;
        req.response.add(outBytes);
      } else {
        req.response.headers.contentLength = rawBytes.length;
        headersSent = true;
        req.response.add(rawBytes);
      }
      await req.response.close();
    } catch (_) {
      try {
        if (!headersSent) {
          req.response.statusCode = HttpStatus.notFound;
          req.response.write('Not found');
        }
        await req.response.close();
      } catch (_) {}
    }
  }
}
