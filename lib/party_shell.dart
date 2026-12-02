import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:image_picker/image_picker.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

import 'config.dart';
import 'firebase_background_watcher.dart';
import 'local_asset_server.dart';

abstract class PartyNativeAdapter {
  Future<void> setWakelock(bool enabled);
  Future<void> triggerHaptic(String style);
  Future<void> playNativeWav(String wavBase64);
  Future<void> copyToClipboard(String text);
  Future<void> requestNotificationPermission();
  Future<void> showNotification(
    int id,
    String title,
    String body, {
    String? payload,
  });
  Future<void> launchExternalUrl(Uri uri);
  Future<void> exitApp();
  Future<String> startEmbeddedServer({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  });
  Future<String> ensureEmbeddedServerAlive({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  });
  void updateEmbeddedServerFirebaseUrl(String firebaseDbUrl);
  void updateEmbeddedServerPlayerId(String playerId) {}
  Future<void> stopEmbeddedServer();
  Future<PartyWebSession> createWebSession({
    required String initialUrl,
    required void Function(int progress) onProgress,
    required VoidCallback onPageStarted,
    required VoidCallback onPageFinished,
    required void Function(bool isMainFrame) onError,
    required bool Function(String url, bool isMainFrame) onNavigationRequest,
    required void Function(String message) onBridgeMessage,
    required Future<List<String>> Function() onPickAvatarFile,
  });
}

abstract class PartyWebSession {
  Widget buildView();
  Future<void> loadUrl(String url);
  Future<void> reload();
  Future<void> runJs(String script);
  Future<Object> runJsWithResult(String script);
  Future<bool> canGoBack();
  Future<void> goBack();
}

class RealPartyWebSession implements PartyWebSession {
  final WebViewController controller;
  RealPartyWebSession(this.controller);

  @override
  Widget buildView() => WebViewWidget(controller: controller);

  @override
  Future<void> loadUrl(String url) => controller.loadRequest(Uri.parse(url));

  @override
  Future<void> reload() => controller.reload();

  @override
  Future<void> runJs(String script) => controller.runJavaScript(script);

  @override
  Future<Object> runJsWithResult(String script) =>
      controller.runJavaScriptReturningResult(script);

  @override
  Future<bool> canGoBack() => controller.canGoBack();

  @override
  Future<void> goBack() => controller.goBack();
}

class RealPartyNativeAdapter implements PartyNativeAdapter {
  final FlutterLocalNotificationsPlugin notifications;
  LocalAssetServer? _assetServer;
  Future<void>? _permInFlight;

  RealPartyNativeAdapter(this.notifications);

  @override
  Future<void> setWakelock(bool enabled) async {
    if (enabled) {
      await WakelockPlus.enable();
    } else {
      await WakelockPlus.disable();
    }
  }

  static const MethodChannel _iosAudioChannel = MethodChannel(
    'com.kerkerlai.nyepartyera/audio',
  );

  @override
  Future<void> triggerHaptic(String style) async {
    if (style == 'heavy') {
      await HapticFeedback.heavyImpact();
    } else {
      await HapticFeedback.mediumImpact();
    }
  }

  @override
  Future<void> playNativeWav(String wavBase64) async {
    if (kIsWeb || !Platform.isIOS || wavBase64.isEmpty) return;
    try {
      await _iosAudioChannel.invokeMethod<bool>('playWav', <String, Object>{
        'wavBase64': wavBase64,
      });
    } catch (_) {}
  }

  @override
  Future<void> copyToClipboard(String text) async {
    try {
      await Clipboard.setData(ClipboardData(text: text));
    } catch (_) {}
  }

  Future<void> _doRequestNotificationPermission() async {
    try {
      await notifications
          .resolvePlatformSpecificImplementation<
            IOSFlutterLocalNotificationsPlugin
          >()
          ?.requestPermissions(alert: true, badge: true, sound: true);
    } catch (_) {}
    try {
      await notifications
          .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin
          >()
          ?.requestNotificationsPermission();
    } catch (_) {}
  }

  @override
  Future<void> requestNotificationPermission() async {
    _permInFlight ??= _doRequestNotificationPermission().whenComplete(() {
      _permInFlight = null;
    });
    await _permInFlight;
  }

  @override
  Future<void> showNotification(
    int id,
    String title,
    String body, {
    String? payload,
  }) async {
    // 絕不在 showNotification（特別是背景推播執行緒）內彈 Android 權限視窗，避免鎖屏無法回應造成 _permInFlight 永久卡死！
    // 權限統一由前景啟動／點擊「通知測試」時透過 requestNotificationPermission() 申請。
    const androidDetails = AndroidNotificationDetails(
      'nye_party_live_v2',
      '跨年賽桌與任務即時通知',
      channelDescription: '新賽桌開盤揪團、隱藏任務見證與時段自動切換鎖屏通知',
      importance: Importance.max,
      priority: Priority.max,
      visibility: NotificationVisibility.public,
      category: AndroidNotificationCategory.social,
      groupKey: 'nye_party_live_group',
      color: Color(0xFFFBBF24),
      playSound: true,
      enableVibration: true,
    );
    const iosDetails = DarwinNotificationDetails(
      presentAlert: true,
      presentBanner: true,
      presentList: true,
      presentBadge: false,
      presentSound: true,
      interruptionLevel: InterruptionLevel.active,
    );
    try {
      await notifications.show(
        id,
        title,
        body,
        const NotificationDetails(android: androidDetails, iOS: iosDetails),
        payload: payload,
      );
    } catch (_) {}
  }

  @override
  Future<void> launchExternalUrl(Uri uri) async {
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {}
  }

  @override
  Future<void> exitApp() async {
    await SystemNavigator.pop();
  }

  @override
  Future<String> startEmbeddedServer({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  }) async {
    final useIosAudio = !kIsWeb && Platform.isIOS;
    _assetServer ??= LocalAssetServer(
      firebaseDbUrl: firebaseDbUrl,
      nativeDeviceId: nativeDeviceId,
      loggedInPlayerId: loggedInPlayerId,
      iosNativeAudio: useIosAudio,
    );
    _assetServer!.firebaseDbUrl = firebaseDbUrl;
    _assetServer!.nativeDeviceId = nativeDeviceId;
    _assetServer!.loggedInPlayerId = loggedInPlayerId;
    _assetServer!.iosNativeAudio = useIosAudio;
    return await _assetServer!.start();
  }

  @override
  Future<String> ensureEmbeddedServerAlive({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  }) async {
    final useIosAudio = !kIsWeb && Platform.isIOS;
    _assetServer ??= LocalAssetServer(
      firebaseDbUrl: firebaseDbUrl,
      nativeDeviceId: nativeDeviceId,
      loggedInPlayerId: loggedInPlayerId,
      iosNativeAudio: useIosAudio,
    );
    _assetServer!.firebaseDbUrl = firebaseDbUrl;
    _assetServer!.nativeDeviceId = nativeDeviceId;
    _assetServer!.loggedInPlayerId = loggedInPlayerId;
    _assetServer!.iosNativeAudio = useIosAudio;
    return await _assetServer!.ensureAlive();
  }

  @override
  void updateEmbeddedServerFirebaseUrl(String firebaseDbUrl) {
    _assetServer?.firebaseDbUrl = firebaseDbUrl;
  }

  @override
  void updateEmbeddedServerPlayerId(String playerId) {
    _assetServer?.loggedInPlayerId = playerId;
  }

  @override
  Future<void> stopEmbeddedServer() async {
    await _assetServer?.stop();
    _assetServer = null;
  }

  @override
  Future<PartyWebSession> createWebSession({
    required String initialUrl,
    required void Function(int progress) onProgress,
    required VoidCallback onPageStarted,
    required VoidCallback onPageFinished,
    required void Function(bool isMainFrame) onError,
    required bool Function(String url, bool isMainFrame) onNavigationRequest,
    required void Function(String message) onBridgeMessage,
    required Future<List<String>> Function() onPickAvatarFile,
  }) async {
    late final PlatformWebViewControllerCreationParams params;
    if (!kIsWeb &&
        Platform.isIOS &&
        WebViewPlatform.instance is WebKitWebViewPlatform) {
      params = WebKitWebViewControllerCreationParams(
        allowsInlineMediaPlayback: true,
        mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
      );
    } else {
      params = const PlatformWebViewControllerCreationParams();
    }

    final ctrl = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFF080C16))
      ..addJavaScriptChannel(
        'NYEPartyBridge',
        onMessageReceived: (JavaScriptMessage msg) {
          onBridgeMessage(msg.message);
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: onProgress,
          onPageStarted: (_) => onPageStarted(),
          onPageFinished: (_) => onPageFinished(),
          onWebResourceError: (err) => onError(err.isForMainFrame ?? true),
          onNavigationRequest: (req) =>
              onNavigationRequest(req.url, req.isMainFrame)
              ? NavigationDecision.navigate
              : NavigationDecision.prevent,
        ),
      );

    if (!kIsWeb &&
        Platform.isAndroid &&
        ctrl.platform is AndroidWebViewController) {
      final androidCtrl = ctrl.platform as AndroidWebViewController;
      await androidCtrl.setMediaPlaybackRequiresUserGesture(false);
      await androidCtrl.enableZoom(true);
      await androidCtrl.setOnShowFileSelector((_) => onPickAvatarFile());
    }

    await ctrl.loadRequest(Uri.parse(initialUrl));
    return RealPartyWebSession(ctrl);
  }
}

class PartyShellScreen extends StatefulWidget {
  final FlutterLocalNotificationsPlugin notifications;
  final PartyNativeAdapter? adapterOverride;
  final HttpClient Function()? backgroundHttpClientFactory;
  const PartyShellScreen({
    super.key,
    required this.notifications,
    this.adapterOverride,
    this.backgroundHttpClientFactory,
  });

  @override
  State<PartyShellScreen> createState() => _PartyShellScreenState();
}

class _PartyShellScreenState extends State<PartyShellScreen>
    with WidgetsBindingObserver {
  final ImagePicker _imagePicker = ImagePicker();
  late final PartyNativeAdapter _adapter;
  PartyWebSession? _session;
  StreamSubscription<String>? _tapSub;
  FirebaseBackgroundWatcher? _bgWatcher;
  Timer? _bgStartTimer;
  bool _pickingAvatar = false;
  bool _isInBackground = false;
  bool _resumingSyncInFlight = false;
  int _lifecycleEpoch = 0;
  Map<String, Set<String>>? _pendingSeenMap;
  final List<String> _queuedTapPayloads = <String>[];
  String _embeddedOrigin = 'http://127.0.0.1:18765';
  final String _activeFirebaseUrl = AppConfig.defaultFirebaseDbUrl;
  String _nativeDeviceId = '';
  String _loggedInPlayerId = '';
  bool _pageReady = false;
  bool _hasCommittedPage = false;
  bool _offline = false;
  int _progress = 0;
  int _notifSeq = 1;
  DateTime? _lastBackPressAt;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _adapter =
        widget.adapterOverride ?? RealPartyNativeAdapter(widget.notifications);
    _adapter.setWakelock(true);
    for (final p in NotificationTapHub.instance.drainPending()) {
      _queuedTapPayloads.add(p);
    }
    _tapSub = NotificationTapHub.instance.stream.listen(_deliverTapPayload);
    _initSession();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tapSub?.cancel();
    _bgStartTimer?.cancel();
    _bgStartTimer = null;
    _bgWatcher?.stopAndDrainSeenKeys();
    _bgWatcher = null;
    _adapter.setWakelock(false);
    _adapter.stopEmbeddedServer();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // 僅在真正退至背景或鎖屏 (paused/hidden) 時啟動背景守護器並釋放 Wakelock；略過短暫 inactive 避免重複下載
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      _lifecycleEpoch++;
      _isInBackground = true;
      _adapter.setWakelock(false);
      _startBackgroundWatcherIfNeeded(_lifecycleEpoch);
    } else if (state == AppLifecycleState.resumed) {
      // 通知權限彈窗／控制中心／Face ID 僅會觸發 inactive -> resumed，並非真正從背景返回，略過重連以免中斷整庫 SSE
      final wasRealBg =
          _isInBackground ||
          _bgWatcher != null ||
          _bgStartTimer != null ||
          _pendingSeenMap != null ||
          _offline;
      _isInBackground = false;
      _adapter.setWakelock(true);
      if (!wasRealBg) return;
      _lifecycleEpoch++;
      _stopBackgroundWatcherAndSyncWeb(_lifecycleEpoch);
    }
  }

  void _mergeSeenMap(Map<String, List<String>>? incoming) {
    if (incoming == null) return;
    _pendingSeenMap ??= <String, Set<String>>{
      'tables': <String>{},
      'nudges': <String>{},
      'claims': <String>{},
      'approvedClaims': <String>{},
      'themes': <String>{},
      'scenes': <String>{},
    };
    incoming.forEach((k, list) {
      if (list.isNotEmpty) {
        final targetSet = _pendingSeenMap![k] ??= <String>{};
        if (k == 'scenes') {
          for (final sc in list) {
            targetSet
              ..remove(sc)
              ..add(sc);
          }
        } else {
          targetSet.addAll(list);
        }
      }
    });
  }

  void _startBackgroundWatcherIfNeeded(int pauseEpoch) {
    if (_pickingAvatar) return;
    if (_bgWatcher != null && _bgWatcher!.isRunning) return;
    if (_activeFirebaseUrl.trim().isEmpty) {
      return;
    }
    // 延遲 2.5 秒再暫停前景 SSE（並視登入狀態啟動背景守護器）：避開短暫切 App／開相機相簿，保護 10GB 免費額度
    _bgStartTimer?.cancel();
    _bgStartTimer = Timer(const Duration(milliseconds: 2500), () {
      _bgStartTimer = null;
      if (!mounted || !_isInBackground || _pickingAvatar) return;
      if (_lifecycleEpoch != pauseEpoch) return;
      if (_activeFirebaseUrl.trim().isEmpty) {
        return;
      }
      // 無論是否已登入皆暫停前景 WebView 整庫 SSE（帶 pauseEpoch，杜絕未登入 Android 鎖屏持續吃免費額度！）
      final sess = _session;
      if (sess != null && _pageReady) {
        sess
            .runJs(
              'if (window.PartyDB && window.PartyDB.pauseStream) { window.PartyDB.pauseStream($pauseEpoch); }',
            )
            .catchError((_) {});
      }
      if (_loggedInPlayerId.trim().isEmpty) return;
      if (_bgWatcher != null && _bgWatcher!.isRunning) return;
      _bgWatcher = FirebaseBackgroundWatcher(
        firebaseDbUrl: _activeFirebaseUrl,
        playerId: _loggedInPlayerId,
        httpClientFactory: widget.backgroundHttpClientFactory,
        onNotify: (title, body, payload) async {
          await _adapter.showNotification(
            _notifSeq++,
            title,
            body,
            payload: payload,
          );
        },
      );
      _bgWatcher!.start();
    });
  }

  Future<void> _stopBackgroundWatcherAndSyncWeb(int resumeEpoch) async {
    _resumingSyncInFlight = true;
    _bgStartTimer?.cancel();
    _bgStartTimer = null;
    _mergeSeenMap(_bgWatcher?.stopAndDrainSeenKeys());
    _bgWatcher = null;
    _adapter.setWakelock(true);

    for (final p in NotificationTapHub.instance.drainPending()) {
      _queuedTapPayloads.add(p);
    }

    var shouldFlushTaps = false;
    try {
      final sess = _session;
      if (sess != null) {
        final aliveOrigin = await _adapter.ensureEmbeddedServerAlive(
          firebaseDbUrl: _activeFirebaseUrl,
          nativeDeviceId: _nativeDeviceId,
          loggedInPlayerId: _loggedInPlayerId,
        );
        // 若喚醒途中又立刻鎖屏，保留 _pendingSeenMap 留待下次完整回前景一併送出不遺失！
        if (!mounted || _isInBackground || _lifecycleEpoch != resumeEpoch) {
          return;
        }
        if (aliveOrigin != _embeddedOrigin || _offline) {
          _embeddedOrigin = aliveOrigin;
          _pageReady = false;
          _pendingSeenMap = null;
          if (mounted && _offline) setState(() => _offline = false);
          await sess.loadUrl(_embeddedOrigin);
          return;
        }
        final toDeliver = _pendingSeenMap;
        _pendingSeenMap = null;
        if (toDeliver != null) {
          final seenPayload = toDeliver.map((k, v) => MapEntry(k, v.toList()));
          final seenJsonStr = jsonEncode(seenPayload);
          try {
            await sess.runJs(
              'if (window.PartyApp && window.PartyApp.onNativeResume) { window.PartyApp.onNativeResume(${jsonEncode(seenJsonStr)}, $resumeEpoch); }',
            );
          } catch (_) {}
        } else {
          try {
            await sess.runJs(
              'if (window.PartyApp && window.PartyApp.onNativeResume) { window.PartyApp.onNativeResume(null, $resumeEpoch); }',
            );
          } catch (_) {}
        }
        shouldFlushTaps = true;
      }
    } finally {
      if (_lifecycleEpoch == resumeEpoch) {
        _resumingSyncInFlight = false;
      }
    }
    if (shouldFlushTaps &&
        mounted &&
        !_isInBackground &&
        _lifecycleEpoch == resumeEpoch) {
      await _flushQueuedTapPayloads();
    }
  }

  Future<bool> _trySendTapPayload(PartyWebSession sess, String payload) async {
    try {
      final res = await sess.runJsWithResult(
        '(function(){ if (window.PartyApp && window.PartyApp.handleNotificationTap) { window.PartyApp.handleNotificationTap(${jsonEncode(payload)}); return "ok"; } return "not_ready"; })()',
      );
      if (res.toString().contains('not_ready')) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> _deliverTapPayload(String payload) async {
    if (payload.trim().isEmpty) return;
    final sess = _session;
    // 若 App 仍在背景、喚醒同步進行中，或背景監聽器尚未 drain 完 seenKeys，先排隊等 onNativeResume 完成再派發，杜絕重複通知與跳轉遺失！
    if (sess == null ||
        !_pageReady ||
        _offline ||
        _isInBackground ||
        _resumingSyncInFlight ||
        _bgWatcher != null) {
      _queuedTapPayloads.add(payload);
      return;
    }
    final sent = await _trySendTapPayload(sess, payload);
    if (!sent) {
      _queuedTapPayloads.add(payload);
    }
  }

  Future<void> _flushQueuedTapPayloads() async {
    final sess = _session;
    if (sess == null || !_pageReady || _offline || _queuedTapPayloads.isEmpty) {
      return;
    }
    final batch = List<String>.from(_queuedTapPayloads);
    _queuedTapPayloads.clear();
    for (final payload in batch) {
      final sent = await _trySendTapPayload(sess, payload);
      if (!sent) {
        _queuedTapPayloads.add(payload);
      }
    }
  }

  Future<String> _ensurePersistentDeviceId(SharedPreferences prefs) async {
    var existing = prefs.getString('nye_native_device_id') ?? '';
    if (existing.trim().isEmpty) {
      final rng = Random.secure();
      final hex = List.generate(
        16,
        (_) => rng.nextInt(16).toRadixString(16),
      ).join();
      final osTag = kIsWeb ? 'web' : Platform.operatingSystem;
      existing = 'app_${osTag}_$hex';
      await prefs.setString('nye_native_device_id', existing);
    }
    return existing;
  }

  Future<void> _injectRuntimeGlobals(PartyWebSession sess) async {
    final safeDevId = jsonEncode(_nativeDeviceId);
    final safeFbUrl = jsonEncode(_activeFirebaseUrl);
    final iosNativeAudio = (!kIsWeb && Platform.isIOS) ? 'true' : 'false';
    try {
      await sess.runJs('''
        window.__NYE_FIREBASE_DB_URL__ = $safeFbUrl;
        window.__NYE_NATIVE_DEVICE_ID__ = $safeDevId;
        window.__NYE_IOS_NATIVE_AUDIO__ = $iosNativeAudio;
        try {
          localStorage.setItem('nye_device_id', $safeDevId);
          localStorage.setItem('nye_firebase_db_url', $safeFbUrl);
        } catch (_) {}
      ''');
    } catch (_) {}
  }

  bool _decideNavigation(String rawUrl, bool isMainFrame) {
    if (!isMainFrame) return true;
    final uri = Uri.tryParse(rawUrl);
    if (uri == null) return false;
    final localHost = Uri.tryParse(_embeddedOrigin)?.host ?? '127.0.0.1';
    if (uri.host == localHost ||
        uri.host == 'localhost' ||
        uri.scheme == 'about' ||
        uri.scheme == 'data' ||
        uri.scheme == 'blob') {
      return true;
    }
    _adapter.launchExternalUrl(uri);
    return false;
  }

  Future<void> _initSession() async {
    final prefs = await SharedPreferences.getInstance();
    _nativeDeviceId = await _ensurePersistentDeviceId(prefs);
    _loggedInPlayerId = prefs.getString('nye_logged_in_player_id') ?? '';

    _embeddedOrigin = await _adapter.startEmbeddedServer(
      firebaseDbUrl: _activeFirebaseUrl,
      nativeDeviceId: _nativeDeviceId,
      loggedInPlayerId: _loggedInPlayerId,
    );

    PartyWebSession? created;
    created = await _adapter.createWebSession(
      initialUrl: _embeddedOrigin,
      onProgress: (p) {
        if (mounted) setState(() => _progress = p);
      },
      onPageStarted: () {
        if (mounted) {
          setState(() {
            _offline = false;
            _pageReady = false;
          });
        }
      },
      onPageFinished: () {
        _pageReady = true;
        _hasCommittedPage = true;
        final s = _session ?? created;
        if (s != null) _injectRuntimeGlobals(s);
        _flushQueuedTapPayloads();
      },
      onError: (isMainFrame) {
        if (isMainFrame && mounted) {
          setState(() => _offline = true);
        }
      },
      onNavigationRequest: _decideNavigation,
      onBridgeMessage: _handleBridgeMessage,
      onPickAvatarFile: _pickAvatarFromCameraOrGallery,
    );

    if (mounted) {
      setState(() {
        _session = created;
        _pageReady = true;
      });
      await _injectRuntimeGlobals(created);
      // 啟動於前景即請求通知權限（修補 Android 13+ POST_NOTIFICATIONS 從未請求導致推播靜默丟棄）
      await _adapter.requestNotificationPermission();
      await _flushQueuedTapPayloads();
    }
  }

  Future<List<String>> _pickAvatarFromCameraOrGallery() async {
    if (!mounted) return const <String>[];
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: const Color(0xFF111827),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                '📷 設定個人大頭貼照片',
                style: TextStyle(
                  color: Color(0xFFFDE047),
                  fontSize: 17,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 12),
              ListTile(
                leading: const Icon(
                  Icons.camera_alt_rounded,
                  color: Color(0xFFFBBF24),
                ),
                title: const Text(
                  '開啟相機自拍',
                  style: TextStyle(color: Colors.white),
                ),
                onTap: () => Navigator.pop(ctx, ImageSource.camera),
              ),
              ListTile(
                leading: const Icon(
                  Icons.photo_library_rounded,
                  color: Color(0xFF38BDF8),
                ),
                title: const Text(
                  '從手機相簿挑選',
                  style: TextStyle(color: Colors.white),
                ),
                onTap: () => Navigator.pop(ctx, ImageSource.gallery),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text(
                  '取消',
                  style: TextStyle(color: Colors.white70),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (source == null) return const <String>[];
    _pickingAvatar = true;
    try {
      final picked = await _imagePicker.pickImage(
        source: source,
        maxWidth: 768,
        maxHeight: 768,
        imageQuality: 85,
        preferredCameraDevice: CameraDevice.front,
      );
      if (picked == null) return const <String>[];
      return <String>[Uri.file(picked.path).toString()];
    } catch (_) {
      return const <String>[];
    } finally {
      _pickingAvatar = false;
    }
  }

  Future<void> _handleBridgeMessage(String raw) async {
    try {
      final data = jsonDecode(raw) as Map<String, dynamic>;
      final type = data['type'] as String? ?? '';
      if (type == 'haptic') {
        final style = data['style'] as String? ?? 'medium';
        await _adapter.triggerHaptic(style);
      } else if (type == 'play_wav') {
        final wavB64 = data['wavBase64'] as String? ?? '';
        await _adapter.playNativeWav(wavB64);
      } else if (type == 'copy') {
        final text = data['text'] as String? ?? '';
        if (text.isNotEmpty) {
          await _adapter.copyToClipboard(text);
        }
      } else if (type == 'request_permission') {
        await _adapter.requestNotificationPermission();
      } else if (type == 'sync_player') {
        final pid = (data['playerId'] as String? ?? '').trim();
        _loggedInPlayerId = pid;
        _adapter.updateEmbeddedServerPlayerId(pid);
        final prefs = await SharedPreferences.getInstance();
        if (pid.isEmpty) {
          await prefs.remove('nye_logged_in_player_id');
          _bgWatcher?.stopAndDrainSeenKeys();
          _bgWatcher = null;
        } else {
          await prefs.setString('nye_logged_in_player_id', pid);
        }
      } else if (type == 'notify') {
        final title = data['title'] as String? ?? '跨年英雄紀元';
        final body = data['body'] as String? ?? '';
        final payload = data['payload'] as String?;
        await _adapter.showNotification(
          _notifSeq++,
          title,
          body,
          payload: payload,
        );
      }
    } catch (_) {}
  }

  Future<void> _handleSystemBack() async {
    final sess = _session;
    if (sess != null && !_offline) {
      try {
        final res = await sess.runJsWithResult(
          '(window.PartyApp && window.PartyApp.handleBackButton) ? window.PartyApp.handleBackButton() : false',
        );
        if (res == true || res.toString() == 'true') {
          return;
        }
        if (await sess.canGoBack()) {
          await sess.goBack();
          return;
        }
      } catch (_) {}
    }

    final now = DateTime.now();
    if (_lastBackPressAt == null ||
        now.difference(_lastBackPressAt!) > const Duration(seconds: 2)) {
      _lastBackPressAt = now;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('再按一次返回鍵離開《跨年英雄紀元》'),
            duration: Duration(seconds: 2),
          ),
        );
      }
      return;
    }
    await _adapter.exitApp();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          _handleSystemBack();
        }
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF080C16),
        body: SafeArea(
          // Android 15+ 強制 Edge-to-Edge 時 WebView 的 env(safe-area-inset-*) 常回傳 0px，
          // 故於 Android 啟用原生 SafeArea 避免狀態列／鏡頭挖孔與底部三鍵遮擋介面；iOS 維持全滿版由 WKWebView CSS 處理。
          top: !kIsWeb && Platform.isAndroid,
          bottom: !kIsWeb && Platform.isAndroid,
          child: Stack(
            children: [
              if (_session == null && !_offline)
                const Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      CircularProgressIndicator(
                        color: Color(0xFFFBBF24),
                        strokeWidth: 2.5,
                      ),
                      SizedBox(height: 14),
                      Text(
                        '🥂 正在啟動《跨年英雄紀元》…',
                        style: TextStyle(
                          color: Color(0xFFFBBF24),
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              if (_session != null && !_offline) _session!.buildView(),
              if (_offline)
                Center(
                  child: Padding(
                    padding: const EdgeInsets.all(28),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.wifi_off_rounded,
                          color: Color(0xFFFBBF24),
                          size: 56,
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          '正在重新載入本機遊戲引擎',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 18),
                        ElevatedButton.icon(
                          key: const Key('btn-offline-reload'),
                          onPressed: () async {
                            setState(() => _offline = false);
                            final aliveOrigin = await _adapter
                                .ensureEmbeddedServerAlive(
                                  firebaseDbUrl: _activeFirebaseUrl,
                                  nativeDeviceId: _nativeDeviceId,
                                  loggedInPlayerId: _loggedInPlayerId,
                                );
                            if (aliveOrigin != _embeddedOrigin ||
                                !_hasCommittedPage) {
                              _embeddedOrigin = aliveOrigin;
                              await _session?.loadUrl(_embeddedOrigin);
                            } else {
                              await _session?.reload();
                            }
                          },
                          icon: const Icon(Icons.refresh),
                          label: const Text('重新整理'),
                        ),
                      ],
                    ),
                  ),
                ),
              if (_progress > 0 && _progress < 100 && !_offline)
                Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: LinearProgressIndicator(
                    key: const Key('top-loading-bar'),
                    value: _progress / 100.0,
                    minHeight: 2,
                    color: const Color(0xFFFBBF24),
                    backgroundColor: Colors.transparent,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
