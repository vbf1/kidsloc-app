import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'services/app_theme.dart';
import 'services/app_language.dart';
import 'services/push_notifications.dart';
import 'web_app_shell.dart';

const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const supabasePublishableKey =
    String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppThemeController.load();
  if (supabaseUrl.isNotEmpty && supabasePublishableKey.isNotEmpty) {
    await Supabase.initialize(
        url: supabaseUrl, publishableKey: supabasePublishableKey);
  }
  await AppLanguageController.load();
  runApp(const KidsLocApp());
  if (defaultTargetPlatform == TargetPlatform.android) {
    unawaited(PushNotifications.initialize(
      supabaseUrl: supabaseUrl,
      publishableKey: supabasePublishableKey,
    ).catchError((Object error) {
      debugPrint('KidsLoc: Firebase Messaging não foi inicializado: $error');
    }));
  }
}

class KidsLocApp extends StatelessWidget {
  const KidsLocApp({super.key});

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<Locale>(
        valueListenable: AppLanguageController.locale,
        builder: (context, locale, _) => ValueListenableBuilder<ThemeMode>(
        valueListenable: AppThemeController.mode,
        builder: (context, themeMode, _) => MaterialApp(
          title: 'KidsLoc App',
          debugShowCheckedModeBanner: false,
          locale: locale,
          supportedLocales: AppLanguageController.supportedLocales,
          localizationsDelegates: const [
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          themeMode: themeMode,
          theme: ThemeData(
            colorScheme: ColorScheme.fromSeed(
              seedColor: const Color(0xFF8054D8),
              primary: const Color(0xFF8054D8),
              secondary: const Color(0xFFFFC83D),
            ),
            useMaterial3: true,
            visualDensity: VisualDensity.standard,
            scaffoldBackgroundColor: const Color(0xFFFAF9FD),
            appBarTheme: const AppBarTheme(
              centerTitle: false,
              elevation: 0,
              scrolledUnderElevation: 0,
              backgroundColor: Colors.white,
              foregroundColor: Color(0xFF29243A),
              surfaceTintColor: Colors.transparent,
            ),
            cardTheme: CardThemeData(
              elevation: 0,
              color: Colors.white,
              surfaceTintColor: Colors.transparent,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: const BorderSide(color: Color(0xFFECE8F3)),
              ),
            ),
            inputDecorationTheme: InputDecorationTheme(
              filled: true,
              fillColor: Colors.white,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 15,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: Color(0xFFE5E1EE)),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: Color(0xFFE5E1EE)),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(
                  color: Color(0xFF8054D8),
                  width: 1.6,
                ),
              ),
              errorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: Color(0xFFD92D20)),
              ),
            ),
            filledButtonTheme: FilledButtonThemeData(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(48),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                textStyle: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
          ),
          darkTheme: ThemeData(
            colorScheme: ColorScheme.fromSeed(
              seedColor: const Color(0xFF8054D8),
              brightness: Brightness.dark,
              primary: const Color(0xFFB99AF5),
              secondary: const Color(0xFFFFD66B),
            ),
            useMaterial3: true,
            scaffoldBackgroundColor: const Color(0xFF11121D),
            cardTheme: const CardThemeData(color: Color(0xFF1D2030)),
          ),
          home: supabaseUrl.isNotEmpty && supabasePublishableKey.isNotEmpty
              ? const KidsLocWebApp()
              : const FoundationScreen(),
        ),
      ),
      );
}

class FoundationScreen extends StatelessWidget {
  const FoundationScreen({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(
    body: SafeArea(
      child: Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _BrandHeader(),
              SizedBox(height: 20),
              Text('Configure a conexão do aplicativo para começar.'),
            ],
          ),
        ),
      ),
    ),
  );
}

class _BrandHeader extends StatelessWidget {
  const _BrandHeader();

  @override
  Widget build(BuildContext context) => Image.asset(
        'assets/brand/kidsloc-logo.jpg',
        width: 72,
        height: 72,
        fit: BoxFit.contain,
        filterQuality: FilterQuality.high,
      );
}
