import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nye_party_era/config.dart';
import 'package:nye_party_era/firebase_background_watcher.dart';
import 'package:nye_party_era/local_asset_server.dart';
import 'package:nye_party_era/party_shell.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FakePartyWebSession implements PartyWebSession {
  final List<String> loadedUrls = <String>[];
  final List<String> executedJs = <String>[];
  int reloadCount = 0;
  int goBackCount = 0;
  bool mockCanGoBack = false;
  Object mockBackButtonResult = false;

  @override
  Widget buildView() => const ColoredBox(
    key: Key('fake-webview-surface'),
    color: Color(0xFF080C16),
    child: Center(child: Text('NYE Embedded WebView')),
  );

  @override
  Future<void> loadUrl(String url) async {
    loadedUrls.add(url);
  }

  @override
  Future<void> reload() async {
    reloadCount++;
  }

  @override
  Future<void> runJs(String script) async {
    executedJs.add(script);
  }

  @override
  Future<Object> runJsWithResult(String script) async {
    executedJs.add(script);
    return mockBackButtonResult;
  }

  @override
  Future<bool> canGoBack() async => mockCanGoBack;

  @override
  Future<void> goBack() async {
    goBackCount++;
  }
}

class FakePartyNativeAdapter implements PartyNativeAdapter {
  final FakePartyWebSession session = FakePartyWebSession();
  final List<bool> wakelockCalls = <bool>[];
  final List<String> haptics = <String>[];
  final List<Map<String, Object>> shownNotifications = <Map<String, Object>>[];
  final List<Uri> externalUrls = <Uri>[];
  String lastEmbeddedFirebaseUrl = '';
  int permissionRequests = 0;
  int exitAppCount = 0;
  bool serverStopped = false;

  late void Function(int progress) emitProgress;
  late VoidCallback emitPageStarted;
  late VoidCallback emitPageFinished;
  late void Function(bool isMainFrame) emitError;
  late bool Function(String url, bool isMainFrame) checkNavigation;
  late void Function(String message) emitBridgeMessage;
  late Future<List<String>> Function() triggerPickAvatarFile;

  @override
  Future<void> setWakelock(bool enabled) async {
    wakelockCalls.add(enabled);
  }

  @override
  Future<void> triggerHaptic(String style) async {
    haptics.add(style);
  }

  final List<int> nativeWavPlays = <int>[];
  final List<String> copiedTexts = <String>[];

  @override
  Future<void> playNativeWav(String wavBase64) async {
    nativeWavPlays.add(wavBase64.length);
  }

  @override
  Future<void> copyToClipboard(String text) async {
    copiedTexts.add(text);
  }

  @override
  Future<void> requestNotificationPermission() async {
    permissionRequests++;
  }

  @override
  Future<void> showNotification(
    int id,
    String title,
    String body, {
    String? payload,
  }) async {
    shownNotifications.add(<String, Object>{
      'id': id,
      'title': title,
      'body': body,
      if (payload != null) 'payload': payload,
    });
  }

  @override
  Future<void> launchExternalUrl(Uri uri) async {
    externalUrls.add(uri);
  }

  @override
  Future<void> exitApp() async {
    exitAppCount++;
  }

  @override
  Future<String> startEmbeddedServer({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  }) async {
    lastEmbeddedFirebaseUrl = firebaseDbUrl;
    return 'http://127.0.0.1:18765';
  }

  @override
  Future<String> ensureEmbeddedServerAlive({
    required String firebaseDbUrl,
    required String nativeDeviceId,
    String loggedInPlayerId = '',
  }) async {
    lastEmbeddedFirebaseUrl = firebaseDbUrl;
    return 'http://127.0.0.1:18765';
  }

  @override
  void updateEmbeddedServerFirebaseUrl(String firebaseDbUrl) {
    lastEmbeddedFirebaseUrl = firebaseDbUrl;
  }

  @override
  void updateEmbeddedServerPlayerId(String playerId) {}

  @override
  Future<void> stopEmbeddedServer() async {
    serverStopped = true;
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
    session.loadedUrls.add(initialUrl);
    emitProgress = onProgress;
    emitPageStarted = onPageStarted;
    emitPageFinished = onPageFinished;
    emitError = onError;
    checkNavigation = onNavigationRequest;
    emitBridgeMessage = onBridgeMessage;
    triggerPickAvatarFile = onPickAvatarFile;
    return session;
  }
}

Widget _wrapShell(FakePartyNativeAdapter adapter) {
  return MaterialApp(
    theme: ThemeData.dark(useMaterial3: true),
    home: PartyShellScreen(
      notifications: FlutterLocalNotificationsPlugin(),
      adapterOverride: adapter,
    ),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('0. Embedded LocalAssetServer (Zero-Vercel Offline Bundle) QA', () {
    test(
      'LocalAssetServer serves index.html with injected Firebase URL + Device ID, JS/CSS assets, and blocks missing files',
      () async {
        final prevOverrides = HttpOverrides.current;
        HttpOverrides.global = null;
        final srv = LocalAssetServer(
          firebaseDbUrl:
              'https://test-nye-rtdb.asia-southeast1.firebasedatabase.app',
          nativeDeviceId: 'app_ios_11223344',
        );
        final origin = await srv.start(preferredPort: 0);
        final client = HttpClient();
        try {
          final req1 = await client.getUrl(Uri.parse('$origin/'));
          final res1 = await req1.close();
          expect(res1.statusCode, 200);
          final html = await utf8.decoder.bind(res1).join();
          expect(html.contains('跨年英雄紀元'), isTrue);
          expect(
            html.contains(
              'window.__NYE_FIREBASE_DB_URL__ = "https://test-nye-rtdb.asia-southeast1.firebasedatabase.app"',
            ),
            isTrue,
          );
          expect(
            html.contains('window.__NYE_NATIVE_DEVICE_ID__ = "app_ios_11223344"'),
            isTrue,
          );

          final reqJs = await client.getUrl(Uri.parse('$origin/js/db.js'));
          final resJs = await reqJs.close();
          expect(resJs.statusCode, 200);
          final jsTxt = await utf8.decoder.bind(resJs).join();
          expect(jsTxt.contains('isFirebase'), isTrue);

          final reqCss = await client.getUrl(Uri.parse('$origin/css/app.css'));
          final resCss = await reqCss.close();
          expect(resCss.statusCode, 200);

          final req404 = await client.getUrl(
            Uri.parse('$origin/non_existent_file.js'),
          );
          final res404 = await req404.close();
          expect(res404.statusCode, 404);
        } finally {
          client.close(force: true);
          await srv.stop();
          HttpOverrides.global = prevOverrides;
        }
      },
    );
  });

  group('1. Flutter App Shell, Lifecycle & Device Lock Injection QA', () {
    testWidgets(
      'App boots embedded server, enables Wakelock, persists native device ID, and injects Firebase + Device ID',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('fake-webview-surface')), findsOneWidget);
        expect(adapter.wakelockCalls, <bool>[true]);
        expect(adapter.session.loadedUrls.first, 'http://127.0.0.1:18765');
        expect(adapter.lastEmbeddedFirebaseUrl, AppConfig.defaultFirebaseDbUrl);

        final prefs = await SharedPreferences.getInstance();
        final storedDeviceId = prefs.getString('nye_native_device_id') ?? '';
        expect(storedDeviceId.startsWith('app_'), isTrue);
        expect(
          adapter.session.executedJs.any(
            (js) =>
                js.contains('__NYE_NATIVE_DEVICE_ID__') &&
                js.contains('__NYE_FIREBASE_DB_URL__') &&
                js.contains(storedDeviceId),
          ),
          isTrue,
        );

        await tester.pumpWidget(const SizedBox.shrink());
        expect(adapter.wakelockCalls, <bool>[true, false]);
        expect(adapter.serverStopped, isTrue);
      },
    );

    testWidgets(
      'Top gold loading indicator appears during 1..99% and hides at 100%',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('top-loading-bar')), findsNothing);

        adapter.emitProgress(45);
        await tester.pump();
        expect(find.byKey(const Key('top-loading-bar')), findsOneWidget);

        adapter.emitProgress(100);
        await tester.pump();
        expect(find.byKey(const Key('top-loading-bar')), findsNothing);
      },
    );
  });

  group('2. Offline Resilience & Fixed Endpoint Security QA', () {
    testWidgets(
      'Subresource errors do NOT interrupt game; main-frame error reloads cleanly',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        adapter.emitError(false);
        await tester.pump();
        expect(find.text('正在重新載入本機遊戲引擎'), findsNothing);

        adapter.emitError(true);
        await tester.pump();
        expect(find.text('正在重新載入本機遊戲引擎'), findsOneWidget);

        // 冷啟動首次載入前失敗（!_pageReady）須改走 loadUrl 避免 iOS WKWebView reload no-op
        await tester.tap(find.byKey(const Key('btn-offline-reload')));
        await tester.pump();
        expect(adapter.session.loadedUrls.length, 2);
        expect(find.byKey(const Key('fake-webview-surface')), findsOneWidget);

        // 頁面已成功載入（_pageReady = true）後若再次遇到主畫面錯誤，則走 reload()
        adapter.emitPageFinished();
        adapter.emitError(true);
        await tester.pump();
        await tester.tap(find.byKey(const Key('btn-offline-reload')));
        await tester.pump();
        expect(adapter.session.reloadCount, 1);
      },
    );

    testWidgets(
      'App Store Guideline 5.6: runtime server-URL switching is disabled and fixed to AppConfig.defaultFirebaseDbUrl',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        adapter.emitBridgeMessage('{"type":"switch_server"}');
        await tester.pumpAndSettle();
        expect(find.text('🔥 Firebase 資料庫網址設定'), findsNothing);
        expect(adapter.lastEmbeddedFirebaseUrl, AppConfig.defaultFirebaseDbUrl);
        expect(adapter.session.reloadCount, 0);
      },
    );
  });

  group('3. Native Bridge (Haptics, Notifications, External URLs & Avatar BottomSheet) QA', () {
    testWidgets(
      'NYEPartyBridge handles haptic, request_permission, notify sequence, and malformed JSON safely',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        adapter.emitBridgeMessage('{"type":"haptic","style":"medium"}');
        adapter.emitBridgeMessage('{"type":"haptic","style":"heavy"}');
        adapter.emitBridgeMessage('{"type":"play_wav","wavBase64":"UklGRiQAAABXQVZF"}');
        adapter.emitBridgeMessage('{"type":"copy","text":"NYE2027WIFI"}');
        adapter.emitBridgeMessage('{"type":"request_permission"}');
        adapter.emitBridgeMessage('{"type":"sync_player","playerId":"p_alice"}');
        adapter.emitBridgeMessage(
          '{"type":"notify","title":"🔥 新賽桌開盤！","body":"終極密碼生死鬥集結中","payload":"{\\"action\\":\\"open_table\\",\\"tableId\\":\\"tbl_1\\"}"}',
        );
        adapter.emitBridgeMessage(
          '{"type":"notify","title":"🕵️ 好友見證","body":"Alice 請你確認任務","payload":"{\\"action\\":\\"verify_claim\\",\\"claimId\\":\\"clm_1\\"}"}',
        );
        adapter.emitBridgeMessage('{malformed_json_will_not_crash');
        await tester.pump();

        expect(adapter.haptics, <String>['medium', 'heavy']);
        expect(adapter.nativeWavPlays, <int>[16]);
        expect(adapter.copiedTexts, <String>['NYE2027WIFI']);
        // 啟動前景即請求 1 次（修補 Android 13+ POST_NOTIFICATIONS），加上 Bridge request_permission 共 2 次
        expect(adapter.permissionRequests, 2);
        expect(adapter.shownNotifications.length, 2);
        expect(adapter.shownNotifications[0]['id'], 1);
        expect(
          adapter.shownNotifications[0]['payload'],
          '{"action":"open_table","tableId":"tbl_1"}',
        );
        expect(adapter.shownNotifications[1]['id'], 2);
        expect(
          adapter.shownNotifications[1]['payload'],
          '{"action":"verify_claim","claimId":"clm_1"}',
        );

        final prefs = await SharedPreferences.getInstance();
        expect(prefs.getString('nye_logged_in_player_id'), 'p_alice');

        // 點擊推播通知後自動轉發 deep-link payload 至 WebView handleNotificationTap (g)
        NotificationTapHub.instance.emitTap(
          '{"action":"verify_claim","claimId":"clm_1"}',
        );
        await tester.pump();
        expect(
          adapter.session.executedJs.any(
            (js) =>
                js.contains('handleNotificationTap') && js.contains('clm_1'),
          ),
          isTrue,
        );
      },
    );

    test(
      'FirebaseBackgroundWatcher subscribes ONLY to /notif_feed.json, filters targets/excludes, and drains seenKeys on resume (v1.0.24)',
      () async {
        final prevOverrides = HttpOverrides.current;
        HttpOverrides.global = null;

        final requestedPaths = <String>[];
        final feedState = <String, dynamic>{
          'n_existing': <String, dynamic>{
            'id': 'n_existing',
            'kind': 'table_open',
            'ts': 1700000000,
            'actorId': 'p_bob',
            'title': '舊賽桌',
            'body': '已在鎖屏前建立',
            'payload': '{"action":"open_table","tableId":"tbl_existing"}',
            'dedupBucket': 'tables',
            'dedupKey': 'tbl_existing',
          },
        };

        int jsonPollGets = 0;
        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        server.listen((HttpRequest req) async {
          requestedPaths.add(req.uri.path);
          if (req.headers.value(HttpHeaders.acceptHeader) ==
              'text/event-stream') {
            req.response.statusCode = 200;
            req.response.bufferOutput = false;
            req.response.headers.contentType = ContentType(
              'text',
              'event-stream',
              charset: 'utf-8',
            );
            req.response.write(
              'event: put\ndata: ${jsonEncode(<String, dynamic>{'path': '/', 'data': feedState})}\n\n',
            );
            await req.response.flush();
            return;
          }
          jsonPollGets++;
          req.response.statusCode = 200;
          req.response.headers.contentType = ContentType.json;
          req.response.write(jsonEncode(feedState));
          await req.response.close();
        });

        final fired = <Map<String, String>>[];
        final watcher = FirebaseBackgroundWatcher(
          firebaseDbUrl: 'http://127.0.0.1:${server.port}',
          playerId: 'p_alice',
          pollInterval: const Duration(seconds: 120),
          onNotify: (title, body, payload) async {
            fired.add(<String, String>{
              'title': title,
              'body': body,
              'payload': payload,
            });
          },
        );

        try {
          await watcher.start();
          // 僅訂閱輕量 /notif_feed.json（絕不碰 2 MB 根目錄 /.json！），且首次靠 SSE put / 建立基準零重複 poll
          expect(requestedPaths, everyElement('/notif_feed.json'));
          expect(jsonPollGets, 0);
          expect(fired, isEmpty);

          // 模擬鎖屏期間：新賽桌 + 催人(未排除Alice) + 催人(排除已在房內的Alice) + 任務見證(對象含Alice) + 他人見證(不含Alice) + 我的認證通過
          feedState['n_1'] = <String, dynamic>{
            'id': 'n_1',
            'kind': 'table_nudge',
            'ts': 1700000001,
            'actorId': 'p_bob',
            'excludeIds': <String>['p_bob'],
            'title': '📢 房主【Bob】在催人開戰啦！',
            'body': '「舊賽桌」還差 1 人',
            'payload': '{"action":"open_table","tableId":"tbl_existing"}',
            'dedupBucket': 'nudges',
            'dedupKey': 'tbl_existing_1700000001',
          };
          feedState['n_1_skip'] = <String, dynamic>{
            'id': 'n_1_skip',
            'kind': 'table_nudge',
            'ts': 1700000002,
            'actorId': 'p_bob',
            'excludeIds': <String>['p_alice'],
            'title': '應被排除',
            'body': 'Alice 已在房內',
            'payload': '{"action":"open_table","tableId":"tbl_in"}',
            'dedupBucket': 'nudges',
            'dedupKey': 'tbl_in_1',
          };
          feedState['n_2'] = <String, dynamic>{
            'id': 'n_2',
            'kind': 'table_open',
            'ts': 1700000003,
            'actorId': 'p_bob',
            'title': '🔥 房主【Bob】開新賽桌囉！',
            'body': '終極密碼生死鬥',
            'payload': '{"action":"open_table","tableId":"tbl_new"}',
            'dedupBucket': 'tables',
            'dedupKey': 'tbl_new',
          };
          feedState['n_3'] = <String, dynamic>{
            'id': 'n_3',
            'kind': 'claim_new',
            'ts': 1700000004,
            'actorId': 'p_bob',
            'targetIds': <String>['p_alice'],
            'title': '🕵️ 收到好友認證請求！',
            'body': 'Bob 請你確認隱藏任務',
            'payload': '{"action":"verify_claim","claimId":"clm_verify","claimKey":"clm_verify_t1"}',
            'dedupBucket': 'claims',
            'dedupKey': 'clm_verify_t1',
          };
          feedState['n_3_other'] = <String, dynamic>{
            'id': 'n_3_other',
            'kind': 'claim_new',
            'ts': 1700000005,
            'actorId': 'p_bob',
            'targetIds': <String>['p_charlie'],
            'title': '別人的認證',
            'body': '與 Alice 無關',
            'payload': '{"action":"verify_claim","claimId":"clm_other"}',
            'dedupBucket': 'claims',
            'dedupKey': 'clm_other_t1',
          };
          feedState['n_4'] = <String, dynamic>{
            'id': 'n_4',
            'kind': 'claim_approved',
            'ts': 1700000006,
            'actorId': 'p_bob',
            'targetIds': <String>['p_alice'],
            'title': '🎉 認證通過！+35 PT 已入帳！',
            'body': '乾杯任務已通過',
            'payload': '{"action":"open_claim_detail","claimId":"clm_mine"}',
            'dedupBucket': 'approvedClaims',
            'dedupKey': 'clm_mine',
          };
          feedState['n_5_scene'] = <String, dynamic>{
            'id': 'n_5_scene',
            'kind': 'scene_switch',
            'ts': 1700000007,
            'actorId': 'p_bob',
            'title': '🎬 活動切換至【派對遊戲時間】',
            'body': 'GM 已切換全場活動時段',
            'payload': <String, dynamic>{'action': 'open_stage', 'scene': 'party'},
            'dedupBucket': 'scenes',
            'dedupKey': 'party',
          };
          feedState['n_6_theme'] = <String, dynamic>{
            'id': 'n_6_theme',
            'kind': 'theme_open',
            'ts': 1700000008,
            'actorId': 'p_bob',
            'title': '🎭 主題遊戲已開啟！',
            'body': '誰是臥底集結中',
            // 與真實 db.js pushNotifEvent 行為一致：payload 存為 JSON 字串
            'payload': '{"action":"open_stage","sessionId":"thm_99","scene":"theme"}',
            'dedupBucket': 'themes',
            'dedupKey': 'thm_99',
          };
          // A -> B -> A 來回切換：party -> theme -> party，最後一筆必須排回尾端 'party'！
          feedState['n_7_scene_back'] = <String, dynamic>{
            'id': 'n_7_scene_back',
            'kind': 'scene_switch',
            'ts': 1700000009,
            'actorId': 'p_bob',
            'title': '🎬 回到派對遊戲時間',
            'body': 'GM 切回 party',
            'payload': '{"action":"open_stage","scene":"party"}',
            'dedupBucket': 'scenes',
            'dedupKey': 'party',
          };

          await watcher.pollOnce();
          expect(fired.length, 7);
          expect(fired[0]['payload'], '{"action":"open_table","tableId":"tbl_existing"}');
          expect(fired[1]['payload'], '{"action":"open_table","tableId":"tbl_new"}');
          expect(fired[2]['payload'], contains('clm_verify'));
          expect(fired[3]['payload'], '{"action":"open_claim_detail","claimId":"clm_mine"}');
          expect(fired[4]['payload'], contains('"scene":"party"'));
          expect(fired[5]['payload'], contains('"sessionId":"thm_99"'));
          expect(fired[6]['payload'], contains('"scene":"party"'));

          final drained = watcher.stopAndDrainSeenKeys();
          expect(drained['tables'], contains('tbl_new'));
          expect(drained['nudges'], contains('p_alice_tbl_existing_1700000001'));
          expect(drained['claims'], contains('clm_verify_t1'));
          expect(drained['approvedClaims'], contains('clm_mine'));
          expect(drained['themes'], contains('thm_99'));
          expect(drained['scenes'], <String>['theme', 'party']);
        } finally {
          watcher.stopAndDrainSeenKeys();
          await server.close(force: true);
          HttpOverrides.global = prevOverrides;
        }
      },
    );

    test(
      'FirebaseBackgroundWatcher handles empty /notif_feed prime, null prune patch, and serialized SSE frames cleanly (v1.0.24)',
      () async {
        final prevOverrides = HttpOverrides.current;
        HttpOverrides.global = null;

        HttpResponse? sseRes;
        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        server.listen((HttpRequest req) async {
          if (req.headers.value(HttpHeaders.acceptHeader) ==
              'text/event-stream') {
            sseRes = req.response;
            req.response.statusCode = 200;
            req.response.bufferOutput = false;
            req.response.headers.contentType = ContentType(
              'text',
              'event-stream',
              charset: 'utf-8',
            );
            // 空頻道初始 put / data: null 也必須立即完成 prime（不可卡逾時或吞掉第一筆事件）
            req.response.write('event: put\ndata: {"path":"/","data":null}\n\n');
            await req.response.flush();
            return;
          }
          req.response.statusCode = 200;
          req.response.headers.contentType = ContentType.json;
          req.response.write('null');
          await req.response.close();
        });

        final fired = <String>[];
        final watcher = FirebaseBackgroundWatcher(
          firebaseDbUrl: 'http://127.0.0.1:${server.port}',
          playerId: 'p_alice',
          pollInterval: const Duration(seconds: 120),
          onNotify: (title, body, payload) async {
            await Future<void>.delayed(const Duration(milliseconds: 25));
            fired.add(payload);
          },
        );

        try {
          final sw = Stopwatch()..start();
          await watcher.start();
          sw.stop();
          expect(sw.elapsedMilliseconds, lessThan(1500));

          // 連續推送 / patch（含 null 舊通知修剪與新事件）驗證串行無併發錯誤
          sseRes!.write(
            'event: patch\ndata: ${jsonEncode(<String, dynamic>{
              'path': '/',
              'data': <String, dynamic>{
                'n_pruned_old': null,
                'n_ev_1': <String, dynamic>{
                  'id': 'n_ev_1',
                  'kind': 'table_open',
                  'ts': 1700000010,
                  'actorId': 'p_bob',
                  'title': '🔥 拔槍首戰',
                  'body': '快進房',
                  'payload': '{"action":"open_table","tableId":"tbl_1"}',
                  'dedupBucket': 'tables',
                  'dedupKey': 'tbl_1',
                },
              },
            })}\n\n',
          );
          sseRes!.write(
            'event: put\ndata: ${jsonEncode(<String, dynamic>{
              'path': '/n_ev_2',
              'data': <String, dynamic>{
                'id': 'n_ev_2',
                'kind': 'table_open',
                'ts': 1700000011,
                'actorId': 'p_bob',
                'title': '🔥 猜拳二戰',
                'body': '快進房',
                'payload': '{"action":"open_table","tableId":"tbl_2"}',
                'dedupBucket': 'tables',
                'dedupKey': 'tbl_2',
              },
            })}\n\n',
          );
          await sseRes!.flush();
          await Future<void>.delayed(const Duration(milliseconds: 220));
          expect(fired.length, 2);
          expect(fired[0], contains('tbl_1'));
          expect(fired[1], contains('tbl_2'));
        } finally {
          watcher.stopAndDrainSeenKeys();
          try {
            await sseRes?.close();
          } catch (_) {}
          await server.close(force: true);
          HttpOverrides.global = prevOverrides;
        }
      },
    );

    testWidgets(
      'Navigation delegate keeps 127.0.0.1 embedded pages inside WebView and opens Google Maps externally',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        expect(
          adapter.checkNavigation('http://127.0.0.1:18765/index.html', true),
          isTrue,
        );
        expect(adapter.checkNavigation('blob:http://127.0.0.1/1', true), isTrue);
        expect(adapter.checkNavigation('https://maps.google.com', false), isTrue);
        expect(adapter.externalUrls, isEmpty);

        expect(
          adapter.checkNavigation('https://maps.google.com/?q=Yilan', true),
          isFalse,
        );
        expect(adapter.externalUrls.length, 1);
      },
    );

    testWidgets(
      'Transient inactive->resumed ignores spurious sync, while logged-out background still pauses SSE (v1.0.26)',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();
        adapter.session.executedJs.clear();

        // 權限彈窗／控制中心僅觸發 inactive -> resumed：不應呼叫 onNativeResume 打斷進行中的整庫 SSE
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        await tester.pump();
        expect(
          adapter.session.executedJs.any((js) => js.contains('onNativeResume')),
          isFalse,
        );

        // 未登入玩家鎖屏（paused > 2.5s）：仍須呼叫 pauseStream 節省 Spark 免費流量，解鎖後再呼叫 onNativeResume 喚醒
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        await tester.pump(const Duration(milliseconds: 2600));
        expect(
          adapter.session.executedJs.any((js) => js.contains('pauseStream(')),
          isTrue,
        );

        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(
          adapter.session.executedJs.any((js) => js.contains('onNativeResume(')),
          isTrue,
        );
      },
    );

    testWidgets(
      'Android avatar file selector opens Camera / Gallery bottom sheet and cancels cleanly',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        final futurePick = adapter.triggerPickAvatarFile();
        await tester.pumpAndSettle();

        expect(find.text('📷 設定個人大頭貼照片'), findsOneWidget);
        expect(find.text('開啟相機自拍'), findsOneWidget);
        expect(find.text('從手機相簿挑選'), findsOneWidget);

        await tester.tap(find.text('取消'));
        await tester.pumpAndSettle();
        expect(await futurePick, isEmpty);
      },
    );
  });

  group('4. Android PopScope Back-Button 3-Stage Protection Chain QA', () {
    testWidgets(
      'Back button closes WebView modals/tabs first, then WebView history, then requires double-back within 2s to exit',
      (tester) async {
        SharedPreferences.setMockInitialValues(<String, Object>{});
        final adapter = FakePartyNativeAdapter();

        await tester.pumpWidget(_wrapShell(adapter));
        await tester.pumpAndSettle();

        adapter.session.mockBackButtonResult = true;
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.text('再按一次返回鍵離開《跨年英雄紀元》'), findsNothing);
        expect(adapter.exitAppCount, 0);

        adapter.session.mockBackButtonResult = false;
        adapter.session.mockCanGoBack = true;
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(adapter.session.goBackCount, 1);
        expect(adapter.exitAppCount, 0);

        adapter.session.mockCanGoBack = false;
        await tester.binding.handlePopRoute();
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 250));
        expect(find.text('再按一次返回鍵離開《跨年英雄紀元》'), findsOneWidget);
        expect(adapter.exitAppCount, 0);

        await tester.binding.handlePopRoute();
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));
        expect(adapter.exitAppCount, 1);
      },
    );
  });

  group('5. Static Android / iOS / Codemagic Native Build & Store Compliance Audit', () {
    test('AppConfig, Bundled Web Assets, Gradle, Xcode pbxproj, and Codemagic are complete & consistent', () {
      expect(AppConfig.appTitle, '跨年英雄紀元');
      expect(AppConfig.bundleId, 'com.kerkerlai.nyepartyera');
      expect(
        AppConfig.defaultFirebaseDbUrl.startsWith('https://') &&
            !AppConfig.defaultFirebaseDbUrl.endsWith('/'),
        isTrue,
      );

      for (final rel in <String>[
        'index.html',
        'css/app.css',
        'js/config.js',
        'js/db.js',
        'js/engine.js',
        'js/partyGames.js',
        'js/themeGames.js',
        'js/gmConsole.js',
        'js/app.js',
        'js/questionBanks.js',
        'assets/app_icon_192.png',
      ]) {
        final f = File('assets/web/$rel');
        expect(f.existsSync() && f.lengthSync() > 100, isTrue, reason: rel);
      }
      expect(File('docs/privacy.html').existsSync(), isTrue);
      expect(File('firebase_rules.json').existsSync(), isTrue);

      final gradle = File('android/app/build.gradle.kts').readAsStringSync();
      expect(gradle.contains('applicationId = "com.kerkerlai.nyepartyera"'), isTrue);
      expect(gradle.contains('proguard-rules.pro'), isTrue);
      final proguard = File('android/app/proguard-rules.pro').readAsStringSync();
      expect(proguard.contains('-dontwarn com.google.android.play.core.**'), isTrue);
      expect(File('android/app/src/main/res/raw/keep.xml').existsSync(), isTrue);
      expect(File('android/app/src/main/res/drawable/ic_stat_nye.xml').existsSync(), isTrue);
      expect(File('android/app/src/main/res/xml/network_security_config.xml').existsSync(), isTrue);

      final podfile = File('ios/Podfile');
      expect(podfile.existsSync(), isTrue);
      final podTxt = podfile.readAsStringSync();
      expect(podTxt.contains("platform :ios, '15.0'"), isTrue);
      expect(podTxt.contains("CODE_SIGNING_ALLOWED"), isTrue);

      final pbx = File('ios/Runner.xcodeproj/project.pbxproj').readAsStringSync();
      expect(pbx.contains('PRODUCT_BUNDLE_IDENTIFIER = com.kerkerlai.nyepartyera;'), isTrue);
      expect(
        pbx.contains('PRODUCT_BUNDLE_IDENTIFIER = com.kerkerlai.nyepartyera.RunnerTests;'),
        isTrue,
      );

      final codemagic = File('codemagic.yaml').readAsStringSync();
      expect(codemagic.contains('bundle_identifier: com.kerkerlai.nyepartyera'), isTrue);
      expect(codemagic.contains('APP_STORE_APPLE_ID: "6832899646"'), isTrue);
      expect(codemagic.contains('java: 21'), isTrue);
      expect(codemagic.contains('instance_type: linux_x2'), isFalse);
      expect(codemagic.contains('--project ios/Runner.xcodeproj'), isTrue);
      expect(codemagic.contains('testFlightInternalTestingOnly'), isTrue);
    });

    test('AndroidManifest, iOS Info.plist, AppDelegate, and RGB AppIcons meet store requirements', () {
      final manifest = File(
        'android/app/src/main/AndroidManifest.xml',
      ).readAsStringSync();
      expect(manifest.contains('android.permission.INTERNET'), isTrue);
      expect(manifest.contains('android.permission.POST_NOTIFICATIONS'), isTrue);
      expect(manifest.contains('android.permission.CAMERA'), isFalse);
      expect(manifest.contains('android.permission.READ_MEDIA_IMAGES'), isFalse);
      expect(manifest.contains('android:networkSecurityConfig="@xml/network_security_config"'), isTrue);
      expect(manifest.contains('android.media.action.IMAGE_CAPTURE'), isTrue);

      final plist = File('ios/Runner/Info.plist').readAsStringSync();
      expect(plist.contains('<key>NSCameraUsageDescription</key>'), isTrue);
      expect(plist.contains('<key>NSPhotoLibraryUsageDescription</key>'), isTrue);
      expect(plist.contains('NSPhotoLibraryAddUsageDescription'), isFalse);
      expect(plist.contains('UIBackgroundModes'), isFalse);
      expect(plist.contains('<key>NSAllowsLocalNetworking</key>'), isTrue);
      expect(plist.contains('NSAllowsArbitraryLoads'), isFalse);
      expect(plist.contains('UIInterfaceOrientationPortrait'), isTrue);
      expect(plist.contains('UIInterfaceOrientationPortraitUpsideDown'), isTrue);
      expect(plist.contains('UIInterfaceOrientationLandscapeLeft'), isTrue);
      expect(plist.contains('UIInterfaceOrientationLandscapeRight'), isTrue);

      final privacyManifest = File(
        'ios/Runner/PrivacyInfo.xcprivacy',
      ).readAsStringSync();
      expect(privacyManifest.contains('<key>NSPrivacyTracking</key>'), isTrue);
      expect(
        privacyManifest.contains('NSPrivacyAccessedAPICategoryUserDefaults'),
        isTrue,
      );
      expect(privacyManifest.contains('CA92.1'), isTrue);
      expect(
        privacyManifest.contains('NSPrivacyCollectedDataTypeUserID'),
        isTrue,
      );
      expect(
        privacyManifest.contains('NSPrivacyCollectedDataTypePhotosorVideos'),
        isTrue,
      );
      expect(
        privacyManifest.contains('NSPrivacyCollectedDataTypeGameplayContent'),
        isTrue,
      );
      final pbx = File('ios/Runner.xcodeproj/project.pbxproj').readAsStringSync();
      expect(pbx.contains('PrivacyInfo.xcprivacy in Resources'), isTrue);

      final appDelegate = File('ios/Runner/AppDelegate.swift').readAsStringSync();
      expect(
        appDelegate.contains('UNUserNotificationCenter.current().delegate'),
        isTrue,
      );
      expect(appDelegate.contains('setCategory(.playback'), isTrue);
      expect(appDelegate.contains('interruptionNotification'), isTrue);
      expect(appDelegate.contains('com.kerkerlai.nyepartyera/audio'), isTrue);

      final mainStoryboard = File('ios/Runner/Base.lproj/Main.storyboard').readAsStringSync();
      expect(mainStoryboard.contains('white="1"'), isFalse);
      final androidStyles = File('android/app/src/main/res/values/styles.xml').readAsStringSync();
      expect(androidStyles.contains('@drawable/launch_background'), isTrue);
      final fbRules = File('firebase_rules.json').readAsStringSync();
      expect(fbRules.contains('".indexOn"'), isTrue);

      final iosMarketingIcon = File(
        'ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png',
      );
      final bytes = iosMarketingIcon.readAsBytesSync();
      expect(bytes[25], 2);
    });

    test(
      'Private NYE Party App Audit: core safety, restored pre-event hiding & clean game modules',
      () {
        final forbidden = RegExp(
          r'(下注|押注|退注|對賭|賭聖|博弈|派彩|彩池|本金|總獎金|獎金|紅包|🧧|低保|黑盒|處決|宿醉|花雕|威力彩|瑪利歐|Switch\s*(自由|大魔王|主機|比賽)|數字順風耳\s*ito|頻率同步\s*Wavelength|LINE\s*(群組|相簿)|target="_blank"|handleLogoTap|_logoTap|reviewMode|isReviewMode|switch_server|custom_firebase_db_url|NSAllowsArbitraryLoads|\bbets?\b|\bbettor\w*\b|\bbetting\b|\bstakes?\b|\bpayout\w*\b|\bante\b|red_packet|redPacket|RedPacket|party_stake|bet_stake|partyPlayStake|partyBetStake)',
          caseSensitive: false,
        );
        final filesToScan = <File>[
          ...Directory('assets/web')
              .listSync(recursive: true)
              .whereType<File>()
              .where((f) => !f.path.endsWith('.png') && !f.path.endsWith('.ico')),
          ...Directory('lib')
              .listSync(recursive: true)
              .whereType<File>()
              .where((f) => f.path.endsWith('.dart')),
          File('docs/privacy.html'),
          File('ios/Runner/Info.plist'),
        ];
        for (final f in filesToScan) {
          final content = f.readAsStringSync();
          final m = forbidden.firstMatch(content);
          expect(
            m,
            isNull,
            reason:
                'Unexpected legacy term "${m?.group(0)}" found in ${f.path}',
          );
        }

        final appJs = File('assets/web/js/app.js').readAsStringSync();
        final dbJs = File('assets/web/js/db.js').readAsStringSync();
        expect(
          dbJs.contains(
            r'? `${fbUrl}/${table}/${encodeURIComponent(fbKey)}.json`',
          ),
          isTrue,
        );
        expect(
          RegExp(
            r'putHeaders\["If-Match"\]\s*=\s*etag;\s*const\s+putRes\s*=\s*await\s+fetch\([^)]*print=silent',
          ).hasMatch(dbJs),
          isFalse,
        );
        expect(appJs.contains('onClickHostTab'), isTrue);
        expect(appJs.contains('confirmDeleteMyAccount'), isTrue);
        expect(appJs.contains('openMemberSafetyModal'), isTrue);
        expect(appJs.contains('reportMemberContent'), isTrue);
        expect(appJs.contains('openMyClaimsListModal'), isTrue);
        expect(appJs.contains('openMyLedgerListModal'), isTrue);
        expect(appJs.contains('Rest 休息時段'), isTrue);
        expect(appJs.contains('login-eula-chk'), isFalse);
        expect(appJs.contains('為總冠軍施放禮砲煙火'), isFalse);

        final partyJs = File('assets/web/js/partyGames.js').readAsStringSync();
        expect(partyJs.contains('submitItoClue'), isTrue);
        expect(partyJs.contains('ito-scale-min'), isTrue);

        final themeJs = File('assets/web/js/themeGames.js').readAsStringSync();
        expect(themeJs.contains('renderRoomParticipantsBar'), isTrue);
        expect(themeJs.contains('全員身分大公開'), isTrue);
        expect(themeJs.contains('getDefaultUndercoverCounts'), isTrue);
      },
    );
  });
}
