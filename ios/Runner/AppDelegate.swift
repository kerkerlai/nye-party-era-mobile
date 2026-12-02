import AVFoundation
import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private var activePlayers: [AVAudioPlayer] = []
  private var wavCache: [String: Data] = [:]
  private var bgTaskId: UIBackgroundTaskIdentifier = .invalid
  private var audioSessionReady: Bool = false

  private func activatePlaybackAudioSession(force: Bool = false) {
    if audioSessionReady && !force { return }
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
      try session.setActive(true)
      audioSessionReady = true
    } catch {
      audioSessionReady = false
      // Ignore non-fatal audio session errors in simulator/headless runs
    }
  }

  private func beginShortBackgroundKeepAlive() {
    endShortBackgroundKeepAlive()
    bgTaskId = UIApplication.shared.beginBackgroundTask(withName: "NYEPartyLiveWatcher") { [weak self] in
      self?.endShortBackgroundKeepAlive()
    }
  }

  private func endShortBackgroundKeepAlive() {
    if bgTaskId != .invalid {
      UIApplication.shared.endBackgroundTask(bgTaskId)
      bgTaskId = .invalid
    }
  }

  private func playWavBase64(_ b64: String) {
    let cacheKey = "\(b64.count):\(b64.hashValue):\(b64.prefix(24)):\(b64.suffix(16))"
    let data: Data
    if let cached = wavCache[cacheKey] {
      data = cached
    } else {
      guard let decoded = Data(base64Encoded: b64) else { return }
      if wavCache.count >= 16 { wavCache.removeAll() }
      wavCache[cacheKey] = decoded
      data = decoded
    }
    activatePlaybackAudioSession()
    activePlayers.removeAll { !$0.isPlaying }
    if activePlayers.count >= 4 {
      activePlayers.first?.stop()
      activePlayers.removeFirst()
    }
    if let player = try? AVAudioPlayer(data: data) {
      player.volume = 0.95
      player.prepareToPlay()
      player.play()
      activePlayers.append(player)
    }
  }

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    activatePlaybackAudioSession()
    NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] note in
      guard let info = note.userInfo,
            let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
      if type == .began {
        self?.audioSessionReady = false
      } else if type == .ended {
        self?.audioSessionReady = false
        self?.activatePlaybackAudioSession(force: true)
      }
    }
    NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.endShortBackgroundKeepAlive()
      self?.activatePlaybackAudioSession(force: true)
    }
    NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.audioSessionReady = false
      self?.beginShortBackgroundKeepAlive()
    }
    if #available(iOS 10.0, *) {
      UNUserNotificationCenter.current().delegate = self
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  @available(iOS 10.0, *)
  override func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if #available(iOS 14.0, *) {
      completionHandler([.banner, .list, .sound])
    } else {
      completionHandler([.alert, .sound])
    }
  }

  @available(iOS 10.0, *)
  override func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    super.userNotificationCenter(center, didReceive: response, withCompletionHandler: completionHandler)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "PartyNativeAudioBridge") {
      let channel = FlutterMethodChannel(
        name: "com.kerkerlai.nyepartyera/audio",
        binaryMessenger: registrar.messenger()
      )
      channel.setMethodCallHandler { [weak self] call, result in
        if call.method == "playWav",
           let args = call.arguments as? [String: Any],
           let b64 = args["wavBase64"] as? String {
          self?.playWavBase64(b64)
          result(true)
        } else {
          result(FlutterMethodNotImplemented)
        }
      }
    }
  }
}
