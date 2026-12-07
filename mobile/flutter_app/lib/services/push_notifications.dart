import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class PushNotifications {
  PushNotifications._();

  static const AndroidNotificationChannel _channel = AndroidNotificationChannel(
    'kidsloc_notifications',
    'Notificações do KidsLoc',
    description: 'Avisos importantes sobre locações e atividades da empresa.',
    importance: Importance.high,
  );

  static final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  static bool _initialized = false;
  static String? _companyId;
  static String? _userId;
  static String? _accessToken;
  static StreamSubscription<String>? _tokenRefreshSubscription;
  static String? _pendingCompanyId;
  static String? _pendingUserId;
  static String? _pendingAccessToken;
  static int _sessionGeneration = 0;
  static Future<void> _tokenWriteQueue = Future<void>.value();

  static Future<void> _enqueueTokenWrite(
    Future<void> Function() operation,
  ) async {
    final previous = _tokenWriteQueue;
    final completer = Completer<void>();
    _tokenWriteQueue = completer.future;

    try {
      try {
        await previous;
      } catch (_) {
        // A previous write must not permanently block device cleanup.
      }
      await operation();
    } finally {
      completer.complete();
    }
  }

  static Future<void> initialize() async {
    if (defaultTargetPlatform != TargetPlatform.android || _initialized) return;

    await Firebase.initializeApp();

    await _localNotifications.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      ),
    );

    await _localNotifications
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>()
        ?.createNotificationChannel(_channel);

    FirebaseMessaging.onMessage.listen(_showForegroundNotification);
    _initialized = true;
    final pendingCompanyId = _pendingCompanyId;
    final pendingUserId = _pendingUserId;
    final pendingAccessToken = _pendingAccessToken;
    _pendingCompanyId = null;
    _pendingUserId = null;
    _pendingAccessToken = null;
    if (pendingCompanyId != null && pendingUserId != null) {
      await registerDevice(
        companyId: pendingCompanyId,
        userId: pendingUserId,
        accessToken: pendingAccessToken,
      );
    }
  }

  static Future<void> _showForegroundNotification(RemoteMessage message) async {
    final title = message.notification?.title ?? message.data['title']?.toString();
    final body = message.notification?.body ?? message.data['body']?.toString();
    if (title == null || title.isEmpty) return;

    await _localNotifications.show(
      id: message.messageId?.hashCode ?? DateTime.now().millisecondsSinceEpoch ~/ 1000,
      title: title,
      body: body ?? '',
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(
          _channel.id,
          _channel.name,
          channelDescription: _channel.description,
          importance: Importance.high,
          priority: Priority.high,
          playSound: true,
        ),
      ),
    );
  }

  static Future<void> registerDevice({
    required String companyId,
    String? userId,
    String? accessToken,
  }) async {
    if (defaultTargetPlatform != TargetPlatform.android) return;
    if (!_initialized) {
      _pendingCompanyId = companyId;
      _pendingUserId = userId;
      _pendingAccessToken = accessToken;
      return;
    }

    final client = Supabase.instance.client;
    final resolvedUserId = userId ?? client.auth.currentUser?.id;
    if (resolvedUserId == null || resolvedUserId.isEmpty) return;
    final generation = ++_sessionGeneration;
    _companyId = companyId;
    _userId = resolvedUserId;
    _accessToken = accessToken;

    try {
      await _tokenRefreshSubscription?.cancel();
      _tokenRefreshSubscription = null;
      if (generation != _sessionGeneration) return;

      final permission = await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      if (generation != _sessionGeneration ||
          permission.authorizationStatus == AuthorizationStatus.denied) {
        return;
      }

      final token = await FirebaseMessaging.instance.getToken();
      if (generation != _sessionGeneration) return;
      if (token != null && token.isNotEmpty) {
        await _saveToken(token, generation: generation);
      }

      if (generation != _sessionGeneration) return;
      _tokenRefreshSubscription =
          FirebaseMessaging.instance.onTokenRefresh.listen((refreshedToken) {
        unawaited(_saveToken(refreshedToken, generation: generation));
      });
    } catch (error) {
      debugPrint('KidsLoc: não foi possível registrar o dispositivo para push: $error');
    }
  }

  static Future<void> _saveToken(
    String token, {
    required int generation,
  }) async {
    if (generation != _sessionGeneration) return;
    final companyId = _companyId;
    final userId = _userId;
    if (companyId == null || userId == null) return;

    try {
      await _enqueueTokenWrite(() async {
        // A logout or a newer login can invalidate a queued token write.
        if (generation != _sessionGeneration) return;
        if (_accessToken != null && _accessToken!.isNotEmpty) {
          Supabase.instance.client.rest.setAuth(_accessToken!);
        }
        await Supabase.instance.client.from('fcm_device_tokens').upsert(
          {
            'company_id': companyId,
            'user_id': userId,
            'token': token,
            'platform': 'android',
            'updated_at': DateTime.now().toUtc().toIso8601String(),
          },
          onConflict: 'token',
        );
      });
    } catch (error) {
      debugPrint('KidsLoc: não foi possível salvar o token FCM: $error');
    }
  }

  static Future<void> unregisterCurrentDevice() async {
    // Clear any registration waiting for Firebase initialization first.
    _pendingCompanyId = null;
    _pendingUserId = null;
    _pendingAccessToken = null;

    final client = Supabase.instance.client;
    final userId = _userId ?? client.auth.currentUser?.id;
    final accessToken = _accessToken;
    ++_sessionGeneration;
    _companyId = null;
    _userId = null;
    _accessToken = null;

    await _tokenRefreshSubscription?.cancel();
    _tokenRefreshSubscription = null;
    if (!_initialized || userId == null) return;

    try {
      // Queue cleanup immediately, before awaiting Firebase, so a new session
      // cannot enqueue its registration ahead of this deletion.
      await _enqueueTokenWrite(() async {
        final token = await FirebaseMessaging.instance.getToken();
        if (token == null || token.isEmpty) return;
        // Restore the departing web session's JWT for its cleanup request.
        // A newer login may already have changed the shared REST client's auth.
        if (accessToken != null && accessToken.isNotEmpty) {
          client.rest.setAuth(accessToken);
        }
        await client
            .from('fcm_device_tokens')
            .delete()
            .eq('token', token)
            .eq('user_id', userId);
      });
    } catch (error) {
      debugPrint('KidsLoc: não foi possível remover o registro deste dispositivo: $error');
    }
  }
}
