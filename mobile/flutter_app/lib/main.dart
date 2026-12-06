import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'services/address_formatters.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'auth_validation.dart';
import 'quote_create_page.dart';
import 'rental_create_page.dart';
import 'finance_page.dart';
import 'reports_page.dart';
import 'contracts_page.dart';
import 'agenda_page.dart';
import 'maintenance_page.dart';
import 'widgets/pagination_controls.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'settings_page.dart';
import 'services/app_theme.dart';
import 'services/app_language.dart';
import 'services/push_notifications.dart';
import 'services/company_realtime.dart';
import 'web_app_shell.dart';

const _webAppBaseUrl = 'https://vbf1.github.io/kidsloc-app';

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
  runApp(const ProviderScope(child: KidsLocApp()));
  if (defaultTargetPlatform == TargetPlatform.android) {
    unawaited(PushNotifications.initialize().catchError((Object error) {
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
  const _BrandHeader({this.size = 72});

  final double size;

  @override
  Widget build(BuildContext context) => Image.asset(
        'assets/brand/kidsloc-logo.jpg',
        width: size,
        height: size,
        fit: BoxFit.contain,
        filterQuality: FilterQuality.high,
      );
}

class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    final client = Supabase.instance.client;
    return StreamBuilder<AuthState>(
      stream: client.auth.onAuthStateChange,
      builder: (context, _) {
        if (client.auth.currentSession == null) return const AuthPage();
        return const CompanySetupPage();
      },
    );
  }
}

class AuthPage extends StatefulWidget {
  const AuthPage({super.key});

  @override
  State<AuthPage> createState() => _AuthPageState();
}

class _AuthPageState extends State<AuthPage> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirmPassword = TextEditingController();
  bool _creating = false;
  bool _busy = false;
  bool _obscurePassword = true;
  String? _message;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    _confirmPassword.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final auth = Supabase.instance.client.auth;
      if (_creating) {
        final response = await auth.signUp(
          email: _email.text.trim(),
          password: _password.text,
          emailRedirectTo: '$_webAppBaseUrl/app/company/',
          data: {'full_name': _name.text.trim()},
        );
        if (response.session == null && mounted) {
          setState(() =>
              _message = 'Conta criada. Confirme seu e-mail para continuar.');
        }
      } else {
        await auth.signInWithPassword(
          email: _email.text.trim(),
          password: _password.text,
        );
      }
    } on AuthException catch (_) {
      if (mounted) {
        setState(() => _message =
            'Não foi possível autenticar. Confira os dados e tente novamente.');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _message = 'Ocorreu um erro. Tente novamente.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isCompact = MediaQuery.sizeOf(context).width < 380;

    return Scaffold(
      backgroundColor: const Color(0xFFF8F7FC),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => Center(
            child: SingleChildScrollView(
              padding: EdgeInsets.symmetric(
                horizontal: isCompact ? 16 : 24,
                vertical: 28,
              ),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 448),
                child: Container(
                  width: double.infinity,
                  padding: EdgeInsets.all(isCompact ? 22 : 30),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surface,
                    borderRadius: BorderRadius.circular(26),
                    border: Border.all(color: const Color(0xFFECE8F3)),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x10000000),
                        blurRadius: 28,
                        offset: Offset(0, 12),
                      ),
                    ],
                  ),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Center(child: _BrandHeader(size: 72)),
                        const SizedBox(height: 28),
                        Text(
                          _creating ? 'Criar sua conta' : 'Entrar na sua conta',
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: const Color(0xFF29243A),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          _creating
                              ? 'Crie seu acesso para organizar sua locadora e seus eventos.'
                              : 'Acesse o KidsLoc para organizar sua locadora e seus eventos.',
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: const Color(0xFF777184),
                            height: 1.5,
                          ),
                        ),
                        const SizedBox(height: 26),
                        if (_creating) ...[
                          TextFormField(
                            controller: _name,
                            textCapitalization: TextCapitalization.words,
                            textInputAction: TextInputAction.next,
                            autofillHints: const [AutofillHints.name],
                            decoration: const InputDecoration(
                              labelText: 'Seu nome',
                              prefixIcon: Icon(Icons.person_outline),
                            ),
                            validator: (value) =>
                                (value == null || value.trim().length < 2)
                                    ? 'Informe seu nome.'
                                    : null,
                          ),
                          const SizedBox(height: 16),
                        ],
                        TextFormField(
                          controller: _email,
                          keyboardType: TextInputType.emailAddress,
                          textInputAction: TextInputAction.next,
                          autocorrect: false,
                          autofillHints: const [AutofillHints.email],
                          decoration: const InputDecoration(
                            labelText: 'E-mail',
                            hintText: 'voce@empresa.com',
                            prefixIcon: Icon(Icons.mail_outline),
                          ),
                          validator: validateAuthEmail,
                        ),
                        const SizedBox(height: 16),
                        TextFormField(
                          controller: _password,
                          obscureText: _obscurePassword,
                          textInputAction: _creating
                              ? TextInputAction.next
                              : TextInputAction.done,
                          autofillHints: [
                            _creating
                                ? AutofillHints.newPassword
                                : AutofillHints.password,
                          ],
                          onFieldSubmitted: (_) {
                            if (!_creating && !_busy) _submit();
                          },
                          decoration: InputDecoration(
                            labelText: 'Senha',
                            prefixIcon: const Icon(Icons.lock_outline),
                            suffixIcon: IconButton(
                              tooltip: _obscurePassword
                                  ? 'Mostrar senha'
                                  : 'Ocultar senha',
                              onPressed: () => setState(
                                () => _obscurePassword = !_obscurePassword,
                              ),
                              icon: Icon(
                                _obscurePassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined,
                              ),
                            ),
                          ),
                          validator: (value) => validateAuthPassword(
                            value,
                            isCreatingAccount: _creating,
                          ),
                        ),
                        if (_creating) ...[
                          const SizedBox(height: 16),
                          TextFormField(
                            controller: _confirmPassword,
                            obscureText: true,
                            textInputAction: TextInputAction.done,
                            decoration: const InputDecoration(
                              labelText: 'Confirmar senha',
                              prefixIcon: Icon(Icons.lock_reset_outlined),
                            ),
                            validator: (value) =>
                                validateAuthPasswordConfirmation(
                              value,
                              _password.text,
                            ),
                          ),
                        ],
                        if (_message != null) ...[
                          const SizedBox(height: 18),
                          Container(
                            padding: const EdgeInsets.all(13),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFF1F1),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: const Color(0xFFF4CCCC),
                              ),
                            ),
                            child: Text(
                              _message!,
                              style: const TextStyle(
                                color: Color(0xFFB42318),
                                height: 1.4,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 22),
                        SizedBox(
                          height: 50,
                          child: FilledButton(
                            onPressed: _busy ? null : _submit,
                            child: _busy
                                ? const SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : Text(
                                    _creating ? 'Criar conta' : 'Entrar',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        if (!_creating)
                          Align(
                            alignment: Alignment.center,
                            child: TextButton(
                              onPressed: _busy
                                  ? null
                                  : () async {
                                      final email = _email.text.trim();
                                      final emailError =
                                          validateAuthEmail(email);
                                      if (emailError != null) {
                                        setState(
                                          () => _message = emailError,
                                        );
                                        return;
                                      }
                                      try {
                                        await Supabase.instance.client.auth
                                            .resetPasswordForEmail(
                                          email,
                                          redirectTo:
                                              '$_webAppBaseUrl/reset-password/',
                                        );
                                        if (mounted) {
                                          setState(
                                            () => _message =
                                                'Se o e-mail estiver cadastrado, você receberá o link de recuperação.',
                                          );
                                        }
                                      } catch (_) {
                                        if (mounted) {
                                          setState(
                                            () => _message =
                                                'Não foi possível solicitar a recuperação.',
                                          );
                                        }
                                      }
                                    },
                              child: const Text('Esqueci minha senha'),
                            ),
                          ),
                        const Divider(height: 24, color: Color(0xFFECE8F3)),
                        TextButton(
                          onPressed: _busy
                              ? null
                              : () => setState(() {
                                    _creating = !_creating;
                                    _message = null;
                                    _obscurePassword = true;
                                  }),
                          child: Text(
                            _creating
                                ? 'Já tenho uma conta · Entrar'
                                : 'Ainda não tenho conta · Criar conta',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class CompanySetupPage extends StatefulWidget {
  const CompanySetupPage({super.key});

  @override
  State<CompanySetupPage> createState() => _CompanySetupPageState();
}

class _CompanySetupPageState extends State<CompanySetupPage> {
  final _name = TextEditingController();
  bool _busy = false;
  bool _checking = true;
  bool _isPlatformOwner = false;
  String? _message;

  @override
  void initState() {
    super.initState();
    _checkMembership();
  }

  Future<void> _checkMembership() async {
    try {
      final client = Supabase.instance.client;
      final user = client.auth.currentUser;
      if (user == null) return;

      final isPlatformOwner =
          await client.rpc('is_platform_owner_for_company');
      if (!mounted) return;
      if (isPlatformOwner == true) {
        setState(() => _isPlatformOwner = true);
        return;
      }

      final rows = await client
          .from('company_members')
          .select('company_id')
          .eq('user_id', user.id)
          .limit(1);
      if (!mounted) return;
      if (rows.isNotEmpty) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute<void>(builder: (_) => const HomePage()),
        );
        return;
      }
    } on PostgrestException catch (_) {
      if (mounted) {
        setState(() => _message =
            'Não foi possível verificar suas permissões e seu vínculo com a empresa. Tente novamente.');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _message = 'Não foi possível verificar a empresa.');
      }
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _createCompany() async {
    final name = _name.text.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (name.runes.length < 2 || name.runes.length > 160) {
      setState(() =>
          _message = 'Informe um nome de empresa entre 2 e 160 caracteres.');
      return;
    }
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await Supabase.instance.client.rpc('create_company', params: {
        'p_name': name,
      });
      if (mounted) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute<void>(builder: (_) => const HomePage()),
        );
      }
    } on PostgrestException catch (_) {
      if (mounted) {
        setState(() => _message =
            'Não foi possível cadastrar a empresa. Confira os dados e tente novamente.');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _message = 'Ocorreu um erro. Tente novamente.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const Text('Cadastro da empresa'),
          actions: [
            IconButton(
              tooltip: 'Sair',
              onPressed: () async {
                await PushNotifications.unregisterCurrentDevice();
                await Supabase.instance.client.auth.signOut();
              },
              icon: const Icon(Icons.logout),
            ),
          ],
        ),
        body: _checking
            ? const Center(child: CircularProgressIndicator())
            : _isPlatformOwner
                ? Center(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(24),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 440),
                        child: const Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _BrandHeader(),
                            SizedBox(height: 28),
                            Text(
                              'Acesso administrativo pela web',
                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            SizedBox(height: 12),
                            Text(
                              'Esta conta é proprietária da plataforma e não deve cadastrar uma empresa por este aplicativo.',
                            ),
                            SizedBox(height: 12),
                            SelectableText(
                              'https://vbf1.github.io/kidsloc-app/app/admin/',
                              textAlign: TextAlign.center,
                            ),
                            SizedBox(height: 8),
                            Text(
                              'Abra o endereço acima no navegador para acessar o painel administrativo.',
                              textAlign: TextAlign.center,
                            ),
                          ],
                        ),
                      ),
                    ),
                  )
                : Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 440),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const _BrandHeader(),
                        const SizedBox(height: 28),
                        Text(
                          'Cadastre sua empresa',
                          style: Theme.of(context).textTheme.headlineSmall,
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Essas informações serão usadas para organizar seus clientes, brinquedos, serviços e reservas.',
                        ),
                        const SizedBox(height: 20),
                        TextField(
                          controller: _name,
                          decoration: const InputDecoration(
                            labelText: 'Nome da empresa',
                          ),
                          maxLength: 160,
                        ),
                        const SizedBox(height: 12),
                        if (_message != null) ...[
                          const SizedBox(height: 16),
                          Text(
                            _message!,
                            style: const TextStyle(color: Colors.red),
                          ),
                        ],
                        const SizedBox(height: 20),
                        FilledButton(
                          onPressed: _busy ? null : _createCompany,
                          child: Text(
                            _busy ? 'Salvando...' : 'Cadastrar empresa',
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
      );
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  String? _companyId;
  String _companyName = 'Minha empresa';
  String _role = 'staff';
  bool _loading = true;
  String? _error;
  final Map<String, int> _counts = {};
  int _rentalsToday = 0;
  int _rentalsNext7Days = 0;
  int _pendingQuotes = 0;
  double _pendingReceivables = 0;
  List<Map<String, dynamic>> _upcomingRentals = [];
  bool _dashboardLoading = true;
  String? _dashboardError;
  int _dashboardRefreshToken = 0;
  CompanyRealtimeSubscription? _realtime;
  String? _realtimeCompanyId;
  static final _modules = [
    ['Clientes', 'customers'],
    [appText('Brinquedos e serviços'), 'products'],
    ['Locações', 'rentals'],
    ['Orçamentos', 'rental_quotes'],
    ['Contratos', 'rental_contracts'],
    ['Financeiro', 'financial_transactions'],
    ['Agenda', 'rentals'],
    ['Manutenção', 'maintenance_records'],
  ];

  List<List<String>> get _visibleModules => _role == 'admin'
      ? [..._modules, ['Relatórios avançados', 'reports']]
      : _modules.where((module) => module[1] != 'financial_transactions').toList();

  @override
  void initState() { super.initState(); _load(); }

  int _countsRefreshToken = 0;

  Future<void> _load({bool showLoading = true}) async {
    if (showLoading) setState(() { _loading = true; _error = null; });
    try {
      final client = Supabase.instance.client;
      final user = client.auth.currentUser;
      if (user == null) {
        if (mounted) Navigator.of(context).pushReplacement(
          MaterialPageRoute<void>(builder: (_) => const AuthPage()));
        return;
      }
      final membership = await client.from('company_members')
          .select('company_id, role, companies(name)')
          .eq('user_id', user.id).limit(1).maybeSingle();
      if (membership == null) {
        if (mounted) Navigator.of(context).pushReplacement(
          MaterialPageRoute<void>(builder: (_) => const CompanySetupPage()));
        return;
      }
      final company = membership['companies'];
      final name = company is Map ? company['name']?.toString() : null;
      final companyId = membership['company_id'].toString();
      final role = membership['role']?.toString() ?? 'staff';
      final isNewCompany = _realtimeCompanyId != companyId;
      _subscribeToCompany(companyId);
      if (isNewCompany) {
        unawaited(PushNotifications.registerDevice(companyId: companyId));
      }
      if (!mounted) return;
      setState(() {
        _companyId = companyId;
        _companyName = name ?? 'Minha empresa';
        _role = role;
        _loading = false;
        _error = null;
      });
      // Não bloqueia a abertura do painel aguardando contagens secundárias.
      unawaited(_refreshCounts(companyId, role));
      unawaited(_refreshDashboard(companyId, role));
    } on PostgrestException catch (_) {
      if (mounted) setState(() {
        _error = 'Não foi possível carregar os módulos. Verifique sua conexão e as permissões.';
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() {
        _error = 'Ocorreu um erro ao carregar o aplicativo.';
        _loading = false;
      });
    }
  }

  Future<void> _refreshCounts(String companyId, String role) async {
    final requestToken = ++_countsRefreshToken;
    final tables = _modules
        .where((module) =>
            module[1] != 'financial_transactions' || role == 'admin')
        .map((module) => module[1])
        .toSet()
        .toList();
    try {
      final responses = await Future.wait(
        tables.map((table) async {
          var count = 0;
          for (var offset = 0;; offset += 500) {
            final batch = await Supabase.instance.client
                .from(table)
                .select('id')
                .eq('company_id', companyId)
                .order('id')
                .range(offset, offset + 499);
            count += batch.length;
            if (batch.length < 500) return count;
          }
        }),
      );
      if (!mounted ||
          requestToken != _countsRefreshToken ||
          _companyId != companyId) {
        return;
      }
      final counts = <String, int>{};
      for (final module in _modules) {
        if (module[1] == 'financial_transactions' && role != 'admin') {
          continue;
        }
        final index = tables.indexOf(module[1]);
        counts[module[0]] = responses[index];
      }
      setState(() {
        _counts
          ..clear()
          ..addAll(counts);
      });
    } catch (_) {
      if (mounted &&
          requestToken == _countsRefreshToken &&
          _companyId == companyId) {
        setState(() {
          _error = 'Não foi possível atualizar os indicadores. Tente novamente.';
        });
      }
    }
  }

  String _dateKey(DateTime value) =>
      '${value.year}-${value.month.toString().padLeft(2, '0')}-${value.day.toString().padLeft(2, '0')}';

  Future<void> _refreshDashboard(String companyId, String role) async {
    final requestToken = ++_dashboardRefreshToken;
    final now = DateTime.now();
    final today = _dateKey(now);
    final nextWeek = _dateKey(now.add(const Duration(days: 7)));
    try {
      final client = Supabase.instance.client;
      Future<int> countRows(
        Future<List<Map<String, dynamic>>> Function(int start, int end) fetchPage,
      ) async {
        var count = 0;
        for (var offset = 0;; offset += 500) {
          final batch = await fetchPage(offset, offset + 499);
          count += batch.length;
          if (batch.length < 500) return count;
        }
      }

      final results = await Future.wait<dynamic>([
        countRows((start, end) => client.from('rentals').select('id')
            .eq('company_id', companyId).eq('start_date', today)
            .neq('status', 'cancelled').order('id').range(start, end)),
        countRows((start, end) => client.from('rentals').select('id')
            .eq('company_id', companyId).gte('start_date', today)
            .lte('start_date', nextWeek).neq('status', 'cancelled')
            .order('id').range(start, end)),
        client.from('rentals').select('id,rental_number,customer_id,start_date,status,total_amount')
            .eq('company_id', companyId).gte('start_date', today).neq('status', 'cancelled')
            .order('start_date').order('id').limit(5),
        countRows((start, end) => client.from('rental_quotes').select('id')
            .eq('company_id', companyId).inFilter('status', ['draft', 'sent'])
            .order('id').range(start, end)),
      ]);
      final upcomingRows = (results[2] as List<dynamic>)
          .map((row) => Map<String, dynamic>.from(row)).toList();
      final customerIds = upcomingRows
          .map((row) => row['customer_id']?.toString() ?? '')
          .where((id) => id.isNotEmpty).toSet().toList();
      final customerNames = <String, String>{};
      if (customerIds.isNotEmpty) {
        final customers = await client.from('customers').select('id,name')
            .eq('company_id', companyId).inFilter('id', customerIds);
        for (final customer in customers) {
          customerNames[customer['id'].toString()] = customer['name']?.toString() ?? 'Cliente';
        }
      }
      for (final rental in upcomingRows) {
        rental['customer_name'] = customerNames[rental['customer_id']?.toString()] ?? 'Cliente';
      }
      if (!mounted || requestToken != _dashboardRefreshToken || _companyId != companyId) return;
      var pending = 0.0;
      if (role == 'admin') {
        final financeRows = <dynamic>[];
        for (var offset = 0;; offset += 500) {
          final batch = await client.from('financial_transactions')
              .select('id,rental_id,amount,status,transaction_type')
              .eq('company_id', companyId).eq('transaction_type', 'income')
              .neq('status', 'cancelled').order('id').range(offset, offset + 499);
          financeRows.addAll(batch);
          if (batch.length < 500) break;
        }
        final transactionByRental = <String, String>{};
        for (final row in financeRows) {
          final rentalId = row['rental_id']?.toString();
          if (rentalId != null && rentalId.isNotEmpty) {
            transactionByRental.putIfAbsent(rentalId, () => row['id'].toString());
          }
        }
        final paidByTransaction = <String, double>{};
        final paymentHistory = <String>{};
        for (var offset = 0;; offset += 500) {
          final batch = await client.from('payments')
              .select('transaction_id,rental_id,amount,reversed_at')
              .eq('company_id', companyId).order('id').range(offset, offset + 499);
          for (final payment in batch) {
            final transactionId = payment['transaction_id']?.toString()
                ?? transactionByRental[payment['rental_id']?.toString()];
            if (transactionId == null || transactionId.isEmpty) continue;
            paymentHistory.add(transactionId);
            if (payment['reversed_at'] == null) {
              paidByTransaction[transactionId] = (paidByTransaction[transactionId] ?? 0)
                  + ((payment['amount'] as num?)?.toDouble() ?? 0);
            }
          }
          if (batch.length < 500) break;
        }
        for (final row in financeRows) {
          final id = row['id'].toString();
          final amount = (row['amount'] as num?)?.toDouble() ?? 0;
          final paid = paymentHistory.contains(id)
              ? (paidByTransaction[id] ?? 0)
              : (row['status'] == 'paid' ? amount : 0);
          pending += (amount - paid).clamp(0, double.infinity).toDouble();
        }
      }
      setState(() {
        _rentalsToday = results[0] as int;
        _rentalsNext7Days = results[1] as int;
        _upcomingRentals = upcomingRows;
        _pendingQuotes = results[3] as int;
        _pendingReceivables = pending;
        _dashboardError = null;
        _dashboardLoading = false;
      });
    } catch (_) {
      if (mounted && requestToken == _dashboardRefreshToken && _companyId == companyId) {
        setState(() {
          _dashboardError = 'Não foi possível atualizar os indicadores do painel.';
          _dashboardLoading = false;
        });
      }
    }
  }

  Future<void> _openQuickAction(String action) async {
    final companyId = _companyId;
    if (companyId == null) return;
    if (action == 'new_rental') {
      await Navigator.of(context).push<bool>(MaterialPageRoute(
        builder: (_) => RentalCreatePage(companyId: companyId),
      ));
    } else if (action == 'new_quote') {
      await Navigator.of(context).push<bool>(MaterialPageRoute(
        builder: (_) => QuoteCreatePage(companyId: companyId),
      ));
    } else if (action == 'new_customer') {
      await _openModule('Clientes', 'customers');
      return;
    } else if (action == 'calendar') {
      await _openModule('Agenda', 'rentals');
      return;
    }
    if (mounted && _companyId == companyId) {
      unawaited(_refreshDashboard(companyId, _role));
      unawaited(_refreshCounts(companyId, _role));
    }
  }

  void _subscribeToCompany(String companyId) {
    if (_realtimeCompanyId == companyId && _realtime != null) return;
    _realtime?.dispose();
    _realtimeCompanyId = companyId;
    _realtime = CompanyRealtimeSubscription.listen(
      client: Supabase.instance.client,
      companyId: companyId,
      channelName: 'kidsloc-mobile-home-$companyId',
      tables: const [
        'company_members', 'customers', 'products', 'product_units', 'rentals',
        'rental_items', 'rental_item_units', 'rental_responsibles', 'rental_events',
        'rental_quotes', 'rental_quote_items', 'rental_contracts',
        'financial_transactions', 'payments', 'leads', 'lead_activities',
      ],
      onChange: () {
        if (!mounted) return;
        unawaited(_refreshCounts(companyId, _role));
        unawaited(_refreshDashboard(companyId, _role));
      },
    );
  }

  @override
  void dispose() {
    _realtime?.dispose();
    super.dispose();
  }

  Future<void> _openModule(String title, String table) async {
    if (_companyId == null) return;
    if (table == 'financial_transactions' && _role != 'admin') return;
    if (table == 'reports' && _role == 'admin') {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => ReportsPage(companyId: _companyId!),
      ));
    } else if (table == 'financial_transactions') {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => FinancePage(companyId: _companyId!),
      ));
    } else if (table == 'rental_contracts') {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => ContractsPage(companyId: _companyId!),
      ));
    } else if (title == 'Manutenção') {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => MaintenancePage(companyId: _companyId!),
      ));
    } else if (title == 'Agenda') {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => AgendaPage(companyId: _companyId!),
      ));
    } else {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => _RecordsPage(title: title, table: table, companyId: _companyId!, canViewFinance: _role == 'admin'),
      ));
    }
    // A tela inicial permanece montada; atualize apenas os dados operacionais.
    if (mounted && _companyId != null) {
      unawaited(_refreshDashboard(_companyId!, _role));
      unawaited(_refreshCounts(_companyId!, _role));
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: Image.asset(
              'assets/brand/kidsloc-logo.jpg',
              width: 32,
              height: 32,
              fit: BoxFit.contain,
            ),
          ),
          const SizedBox(width: 10),
          const Text('KidsLoc'),
        ],
      ),
      actions: [
      IconButton(tooltip: 'Atualizar', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
      if (_companyId != null) IconButton(
        tooltip: 'Configurações',
        onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(
          builder: (_) => SettingsPage(companyId: _companyId!, role: _role),
        )),
        icon: const Icon(Icons.settings_outlined),
      ),
      IconButton(
        tooltip: 'Sair',
        onPressed: () async {
          await PushNotifications.unregisterCurrentDevice();
          await Supabase.instance.client.auth.signOut();
        },
        icon: const Icon(Icons.logout),
      ),
    ]),
    body: _loading ? const Center(child: CircularProgressIndicator()) : RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(20), children: [
        Text('Painel da empresa', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 4),
        Text(_companyName, style: Theme.of(context).textTheme.bodyLarge),
        const SizedBox(height: 16),
        if (_error != null) Card(color: Theme.of(context).colorScheme.errorContainer,
          child: Padding(padding: const EdgeInsets.all(16), child: Text(_error!))),
        Text('O que precisa de atenção?', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 10),
        LayoutBuilder(builder: (context, constraints) {
          final columns = constraints.maxWidth >= 900
              ? 4
              : constraints.maxWidth >= 600
                  ? 3
                  : 2;
          final metrics = <Widget>[
            _DashboardMetric(
              title: 'Locações hoje',
              value: _dashboardLoading ? '...' : '$_rentalsToday',
              hint: 'Ver agenda',
              icon: Icons.today_outlined,
              onTap: () => _openQuickAction('calendar'),
            ),
            _DashboardMetric(
              title: 'Próximos 7 dias',
              value: _dashboardLoading ? '...' : '$_rentalsNext7Days',
              hint: 'Planejar eventos',
              icon: Icons.event_available_outlined,
              onTap: () => _openQuickAction('calendar'),
            ),
            _DashboardMetric(
              title: 'Orçamentos em aberto',
              value: _dashboardLoading ? '...' : '$_pendingQuotes',
              hint: 'Acompanhar propostas',
              icon: Icons.request_quote_outlined,
              onTap: () => _openModule('Orçamentos', 'rental_quotes'),
            ),
            if (_role == 'admin')
              _DashboardMetric(
                title: 'A receber',
                value: _dashboardLoading ? '...' : _currency(_pendingReceivables),
                hint: 'Abrir financeiro',
                icon: Icons.account_balance_wallet_outlined,
                onTap: () =>
                    _openModule('Financeiro', 'financial_transactions'),
              ),
          ];
          return GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: metrics.length,
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: columns,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              mainAxisExtent: 124,
            ),
            itemBuilder: (context, index) => metrics[index],
          );
        }),
        if (_dashboardError != null) Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(_dashboardError!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ),
        const SizedBox(height: 18),
        Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Próximos eventos', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
            const SizedBox(height: 4),
            Text('Locações programadas a partir de hoje.', style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 8),
            if (_dashboardLoading) const LinearProgressIndicator(),
            if (!_dashboardLoading && _upcomingRentals.isEmpty)
              const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Nenhum evento futuro programado.')),
            ..._upcomingRentals.map((rental) => ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text('${rental['customer_name']} · Locação #${rental['rental_number']}'),
              subtitle: Text('${_dateLabel(rental['start_date']?.toString())} · ${_statusLabel(rental['status']?.toString())}'),
              trailing: Text(_currency((rental['total_amount'] as num?)?.toDouble() ?? 0), style: const TextStyle(fontWeight: FontWeight.w600)),
            )),
            Align(alignment: Alignment.centerRight, child: TextButton(
              onPressed: () => _openQuickAction('calendar'), child: Text(appText('Ver agenda')),
            )),
          ],
        ))),
        const SizedBox(height: 16),
        Text('Acesso rápido', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          FilledButton.tonalIcon(onPressed: () => _openQuickAction('new_rental'), icon: const Icon(Icons.add), label: const Text('Nova locação')),
          FilledButton.tonalIcon(onPressed: () => _openQuickAction('new_quote'), icon: const Icon(Icons.request_quote_outlined), label: const Text('Novo orçamento')),
          OutlinedButton.icon(onPressed: () => _openQuickAction('new_customer'), icon: const Icon(Icons.person_add_alt_1), label: const Text('Novo cliente')),
          OutlinedButton.icon(onPressed: () => _openQuickAction('calendar'), icon: const Icon(Icons.calendar_month), label: const Text('Agenda')),
        ]),
        const SizedBox(height: 18),
        Text('Módulos de gestão', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 10),
        LayoutBuilder(builder: (context, constraints) {
          final columns = constraints.maxWidth >= 900 ? 4 : constraints.maxWidth >= 600 ? 3 : 2;
          return GridView.builder(
            shrinkWrap: true, physics: const NeverScrollableScrollPhysics(),
            itemCount: _visibleModules.length,
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: columns,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              mainAxisExtent: 122,
            ),
            itemBuilder: (context, index) {
              final module = _visibleModules[index];
              return Card(clipBehavior: Clip.antiAlias, child: InkWell(
                onTap: () => _openModule(module[0], module[1]),
                child: Padding(padding: const EdgeInsets.all(14), child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Icon(Icons.dashboard_customize_outlined, size: 27),
                    Text(module[0], style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text((_counts[module[0]] ?? 0).toString() + ' registros',
                      style: Theme.of(context).textTheme.bodySmall),
                  ],
                )),
              ));
            },
          );
        }),
        const SizedBox(height: 16),
        const Text('Os dados são compartilhados com a versão web e respeitam as permissões da sua empresa.', textAlign: TextAlign.center),
      ]),
    ),
  );
}

class _DashboardMetric extends StatelessWidget {
  const _DashboardMetric({required this.title, required this.value, required this.hint, required this.icon, required this.onTap});
  final String title;
  final String value;
  final String hint;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
            child: Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    color: Theme.of(context)
                        .colorScheme
                        .primary
                        .withValues(alpha: 0.10),
                    borderRadius: BorderRadius.circular(13),
                  ),
                  child: Icon(
                    icon,
                    color: Theme.of(context).colorScheme.primary,
                    size: 22,
                  ),
                ),
                const SizedBox(width: 11),
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        value,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style:
                            Theme.of(context).textTheme.titleLarge?.copyWith(
                                  fontWeight: FontWeight.w800,
                                ),
                      ),
                      Text(
                        hint,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                              color: Theme.of(context).colorScheme.primary,
                            ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      );
}

String _currency(double value) => 'R\$ ${value.toStringAsFixed(2).replaceAll('.', ',')}';
String _dateLabel(String? value) {
  if (value == null || value.isEmpty) return 'Data não informada';
  final parts = value.split('-');
  return parts.length == 3 ? '${parts[2]}/${parts[1]}/${parts[0]}' : value;
}
String _statusLabel(String? value) => switch (value) {
  'pending' => 'Pendente',
  'confirmed' => 'Confirmada',
  'ongoing' || 'in_progress' => 'Em andamento',
  'completed' => 'Concluída',
  _ => value ?? 'Situação não informada',
};

class _RecordsPage extends StatefulWidget {
  const _RecordsPage({required this.title, required this.table, required this.companyId, required this.canViewFinance});
  final String title;
  final String table;
  final String companyId;
  final bool canViewFinance;
  @override
  State<_RecordsPage> createState() => _RecordsPageState();
}

class _RecordsPageState extends State<_RecordsPage> {
  CompanyRealtimeSubscription? _realtime;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  List<Map<String, dynamic>> _rows = [];
  bool get _editable => widget.table == 'customers' || widget.table == 'products';
  final TextEditingController _searchController = TextEditingController();
  String _search = '';
  int _page = 0;

  @override
  void initState() {
    super.initState();
    _load();
    final tables = switch (widget.table) {
      'products' => ['products', 'product_units'],
      'rentals' => ['rentals', 'rental_items', 'rental_item_units', 'rental_events', 'rental_responsibles'],
      'rental_quotes' => ['rental_quotes', 'rental_quote_items'],
      'rental_contracts' => ['rental_contracts'],
      _ => [widget.table],
    };
    _realtime = CompanyRealtimeSubscription.listen(
      client: Supabase.instance.client,
      companyId: widget.companyId,
      channelName: 'kidsloc-mobile-records-${widget.table}-${widget.companyId}',
      tables: tables,
      onChange: () { if (mounted) _load(showLoading: false); },
    );
  }

  @override
  void dispose() {
    _realtime?.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load({bool showLoading = true}) async {
    if (showLoading) setState(() { _loading = true; _error = null; });
    try {
      final allRows = <Map<String, dynamic>>[];
      for (var offset = 0;; offset += 500) {
        final batch = await Supabase.instance.client.from(widget.table).select('*')
            .eq('company_id', widget.companyId)
            .order('id')
            .range(offset, offset + 499);
        allRows.addAll(batch.map((row) => Map<String, dynamic>.from(row)));
        if (batch.length < 500) break;
      }
      if (!mounted) return;
      setState(() {
        _rows = allRows;
        _rows.sort((a, b) => (a['name'] ?? a['description'] ?? '').toString()
            .toLowerCase().compareTo((b['name'] ?? b['description'] ?? '').toString().toLowerCase()));
        _loading = false;
      });
    } on PostgrestException catch (_) {
      if (mounted) setState(() { _error = 'Não foi possível consultar este módulo. Confira sua permissão e tente novamente.'; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = 'Ocorreu um erro ao consultar os registros.'; _loading = false; });
    }
  }

  String _title(Map<String, dynamic> row) {
    for (final key in ['name', 'description', 'title', 'customer_name']) {
      final value = row[key]?.toString().trim();
      if (value != null && value.isNotEmpty) return value;
    }
    for (final key in ['quote_number', 'rental_number', 'contract_number']) {
      if (row[key] != null) return widget.title + ' #' + row[key].toString();
    }
    return 'Registro';
  }

  Future<void> _updateQuoteStatus(Map<String, dynamic> row, String status) async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      await Supabase.instance.client.rpc('update_rental_quote_status', params: {
        'p_quote_id': row['id'],
        'p_status': status,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Situação do orçamento atualizada.')));
      await _load();
    } on PostgrestException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Não foi possível atualizar o orçamento.')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _convertQuote(Map<String, dynamic> row) async {
    if (_saving || row['status'] != 'accepted') return;
    setState(() => _saving = true);
    try {
      await Supabase.instance.client.rpc('convert_rental_quote_to_rental', params: {'p_quote_id': row['id']});
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Orçamento convertido em locação.')));
      await _load();
    } on PostgrestException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Não foi possível converter o orçamento.')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<Map<String, dynamic>> _loadCustomerHistory(String customerId) async {
    final client = Supabase.instance.client;
    final results = await Future.wait([
      client.from('rentals').select('id,rental_number,start_date,status,total_amount')
          .eq('company_id', widget.companyId).eq('customer_id', customerId)
          .order('start_date', ascending: false).limit(20),
      client.from('rental_quotes').select('id,quote_number,issue_date,event_date,status,total_amount')
          .eq('company_id', widget.companyId).eq('customer_id', customerId)
          .order('created_at', ascending: false).limit(20),
    ]);
    final rentals = results[0].map((row) => Map<String, dynamic>.from(row)).toList();
    final quotes = results[1].map((row) => Map<String, dynamic>.from(row)).toList();
    final rentalIds = rentals.map((row) => row['id'].toString()).toList();
    var contracts = <Map<String, dynamic>>[];
    var received = 0.0;
    var openBalance = 0.0;
    if (rentalIds.isNotEmpty) {
      final contractResult = await client.from('rental_contracts')
          .select('contract_number,rental_id,status,signed_at,token_expires_at')
          .eq('company_id', widget.companyId).inFilter('rental_id', rentalIds)
          .order('created_at', ascending: false).limit(20);
      contracts = contractResult.map((row) => Map<String, dynamic>.from(row)).toList();
      for (final contract in contracts) {
        final expiry = DateTime.tryParse(contract['token_expires_at']?.toString() ?? '');
        if (['sent', 'viewed'].contains(contract['status']) && expiry != null && expiry.isBefore(DateTime.now())) {
          contract['status'] = 'expired';
        }
      }
      if (widget.canViewFinance) {
        final transactionResult = await client.from('financial_transactions')
            .select('id,amount,status,transaction_type')
            .eq('company_id', widget.companyId).inFilter('rental_id', rentalIds)
            .eq('transaction_type', 'income').neq('status', 'cancelled');
        final transactions = transactionResult.map((row) => Map<String, dynamic>.from(row)).toList();
        final transactionIds = transactions.map((row) => row['id'].toString()).toList();
        final paymentRows = transactionIds.isEmpty ? <dynamic>[] :
          await client.from('payments').select('transaction_id,amount,reversed_at')
            .eq('company_id', widget.companyId).inFilter('transaction_id', transactionIds);
        final paidByTransaction = <String, double>{};
        final paymentHistoryIds = <String>{};
        for (final payment in paymentRows) {
          final id = payment['transaction_id']?.toString();
          if (id == null) continue;
          paymentHistoryIds.add(id);
          if (payment['reversed_at'] == null) {
            paidByTransaction[id] = (paidByTransaction[id] ?? 0) + ((payment['amount'] as num?)?.toDouble() ?? 0);
          }
        }
        for (final transaction in transactions) {
          final id = transaction['id'].toString();
          final amount = (transaction['amount'] as num?)?.toDouble() ?? 0;
          final paid = paymentHistoryIds.contains(id)
              ? (paidByTransaction[id] ?? 0)
              : (transaction['status'] == 'paid' ? amount : 0);
          received += paid;
          openBalance += (amount - paid).clamp(0, double.infinity).toDouble();
        }
      }
    }
    return {'rentals': rentals, 'quotes': quotes, 'contracts': contracts, 'received': received, 'openBalance': openBalance};
  }

  Future<void> _showCustomerHistory(Map<String, dynamic> customer) async {
    final customerId = customer['id']?.toString();
    if (customerId == null) return;
    final historyFuture = _loadCustomerHistory(customerId);
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(customer['name']?.toString() ?? 'Histórico do cliente'),
        content: SizedBox(
          width: 480,
          height: 500,
          child: FutureBuilder<Map<String, dynamic>>(
            future: historyFuture,
            builder: (context, snapshot) {
              if (snapshot.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
              if (snapshot.hasError) return const Center(child: Text('Não foi possível carregar o histórico deste cliente.'));
              final data = snapshot.data ?? {};
              final rentals = (data['rentals'] as List<Map<String, dynamic>>?) ?? [];
              final quotes = (data['quotes'] as List<Map<String, dynamic>>?) ?? [];
              final contracts = (data['contracts'] as List<Map<String, dynamic>>?) ?? [];
              String dateLabel(dynamic value) {
                if (value == null) return 'Data não informada';
                final parts = value.toString().split('-');
                return parts.length == 3 ? '${parts[2]}/${parts[1]}/${parts[0]}' : value.toString();
              }
              String money(dynamic value) => 'R\$ ${((value as num?)?.toDouble() ?? 0).toStringAsFixed(2).replaceAll('.', ',')}';
              return ListView(children: [
                if (customer['phone'] != null || customer['email'] != null)
                  Card(color: Theme.of(context).colorScheme.surfaceContainerHighest, child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      if (customer['phone'] != null) Text('Telefone: ${customer['phone']}'),
                      if (customer['email'] != null) Text('E-mail: ${customer['email']}'),
                    ]),
                  )),
                if (widget.canViewFinance) Row(children: [
                  Expanded(child: Card(child: Padding(padding: const EdgeInsets.all(10), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Recebido', style: TextStyle(fontSize: 12)), Text(money(data['received']), style: const TextStyle(fontWeight: FontWeight.bold)),
                  ])))),
                  Expanded(child: Card(child: Padding(padding: const EdgeInsets.all(10), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Em aberto', style: TextStyle(fontSize: 12)), Text(money(data['openBalance']), style: const TextStyle(fontWeight: FontWeight.bold)),
                  ])))),
                ]),
                Text('Locações (${rentals.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
                if (rentals.isEmpty) const Text('Nenhuma locação vinculada.'),
                ...rentals.map((r) => ListTile(
                  dense: true, contentPadding: EdgeInsets.zero,
                  title: Text('Locação #${r['rental_number']} · ${r['status']}'),
                  subtitle: Text('${dateLabel(r['start_date'])} · ${money(r['total_amount'])}'),
                )),
                const Divider(),
                Text('Orçamentos (${quotes.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
                if (quotes.isEmpty) const Text('Nenhum orçamento vinculado.'),
                ...quotes.map((q) => ListTile(
                  dense: true, contentPadding: EdgeInsets.zero,
                  title: Text('Orçamento #${q['quote_number']} · ${q['status']}'),
                  subtitle: Text('Evento: ${dateLabel(q['event_date'])} · ${money(q['total_amount'])}'),
                )),
                const Divider(),
                Text('Contratos (${contracts.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
                if (contracts.isEmpty) const Text('Nenhum contrato vinculado às locações.'),
                ...contracts.map((contract) {
                  final status = contract['status'] == 'expired' ? 'Expirado' : contract['status']?.toString() ?? 'Indefinido';
                  return ListTile(
                    dense: true, contentPadding: EdgeInsets.zero,
                    title: Text('Contrato #${contract['contract_number']} · $status'),
                    subtitle: contract['signed_at'] == null ? null : Text('Assinado em ${dateLabel(contract['signed_at'].toString().split('T').first)}'),
                  );
                }),
              ]);
            },
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Fechar'))],
      ),
    );
  }

  Future<void> _openRentalEditor(Map<String, dynamic> row) async {
    if (_saving) return;
    final updated = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => RentalCreatePage(
          companyId: widget.companyId,
          rentalId: row['id'].toString(),
        ),
      ),
    );
    if (updated == true && mounted) await _load();
  }

  Future<void> _openEditor([Map<String, dynamic>? row]) async {
    if (!_editable || _saving) return;
    final isCustomer = widget.table == 'customers';
    final definitions = isCustomer
        ? <String, String>{
            'name': 'Nome completo', 'phone': 'Telefone / WhatsApp',
            'email': 'E-mail', 'cpf': 'CPF', 'street': 'Rua / Avenida', 'number': 'Número', 'complement': 'Complemento', 'zip': 'CEP', 'neighborhood': 'Bairro', 'city': 'Cidade', 'state': 'Estado (UF)', 'notes': 'Observações',
          }
        : <String, String>{
            'name': 'Nome do brinquedo ou serviço', 'description': 'Descrição',
            'total_quantity': 'Quantidade disponível', 'daily_price': 'Preço por diária (R\$)',
            'event_price': 'Preço por evento (R\$)',
          };
    final fields = <String, TextEditingController>{};
    for (final entry in definitions.entries) {
      var initial = row?[entry.key]?.toString() ?? '';
      if (isCustomer && entry.key == 'street') initial = row?['address']?.toString() ?? '';
      if (isCustomer && entry.key == 'city') initial = (row?['city_state']?.toString() ?? '').split('/').first;
      if (isCustomer && entry.key == 'state') { final parts = (row?['city_state']?.toString() ?? '').split('/'); initial = parts.length > 1 ? parts.last : ''; }
      if (entry.key == 'phone') initial = formatBrazilPhone(initial);
      if (entry.key == 'cpf') initial = formatBrazilCpf(initial);
      fields[entry.key] = TextEditingController(text: initial);
    }
    String itemType = row?['item_type']?.toString() ?? 'toy';
    bool active = row?['active'] as bool? ?? true;
    String lastCustomerCep = '';
    bool customerCepLoading = false;
    String customerCepMessage = '';
    final formKey = GlobalKey<FormState>();
    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, refreshDialog) => AlertDialog(
          title: Text(row == null ? 'Novo registro' : 'Editar registro'),
          content: SizedBox(width: 440, child: SingleChildScrollView(
            child: Form(key: formKey, child: Column(mainAxisSize: MainAxisSize.min, children: [
              ...definitions.entries.map((entry) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: TextFormField(
                  controller: fields[entry.key],
                  decoration: InputDecoration(labelText: entry.value),
                  inputFormatters: entry.key == 'phone' ? [BrazilPhoneInputFormatter()] : (entry.key == 'cpf' ? [BrazilCpfInputFormatter()] : (entry.key == 'zip' ? [CepInputFormatter()] : null)),
                  keyboardType: entry.key == 'email' ? TextInputType.emailAddress
                    : (entry.key == 'cpf' || entry.key == 'zip' || entry.key.contains('price') || entry.key == 'total_quantity')
                        ? TextInputType.numberWithOptions(decimal: entry.key.contains('price'))
                        : TextInputType.text,
                  textCapitalization: entry.key == 'state' ? TextCapitalization.characters : TextCapitalization.sentences,
                  maxLength: entry.key == 'state' ? 2 : null,
                  onChanged: entry.key == 'zip' ? (value) async {
                    final digits = value.replaceAll(RegExp(r'\D'), '');
                    if (digits.length != 8 || digits == lastCustomerCep) return;
                    lastCustomerCep = digits;
                    refreshDialog(() { customerCepLoading = true; customerCepMessage = ''; });
                    try {
                      final result = await lookupBrazilCep(digits);
                      if (result == null) refreshDialog(() => customerCepMessage = 'CEP não encontrado. Preencha manualmente.');
                      else {
                        fields['street']!.text = result['street']!;
                        fields['neighborhood']!.text = result['neighborhood']!;
                        fields['city']!.text = result['city']!;
                        fields['state']!.text = result['state']!;
                        refreshDialog(() => customerCepMessage = 'Endereço localizado. Informe o número e confira os campos.');
                      }
                    } catch (_) { refreshDialog(() => customerCepMessage = 'Consulta indisponível. Preencha manualmente.'); }
                    finally { refreshDialog(() => customerCepLoading = false); }
                  } : null,
                  maxLines: entry.key == 'notes' || entry.key == 'description' ? 3 : 1,
                  validator: entry.key == 'name' ? (v) => v == null || v.trim().isEmpty ? 'Campo obrigatório.' : null : null,
                ),
              )),
              if (isCustomer && customerCepMessage.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: Align(alignment: Alignment.centerLeft, child: Text(customerCepMessage, style: Theme.of(context).textTheme.bodySmall))),
              if (isCustomer && customerCepLoading) const Padding(padding: EdgeInsets.only(bottom: 8), child: LinearProgressIndicator()),
              if (!isCustomer) ...[
                DropdownButtonFormField<String>(
                  value: itemType,
                  decoration: const InputDecoration(labelText: 'Tipo'),
                  items: const [
                    DropdownMenuItem(value: 'toy', child: Text('Brinquedo')),
                    DropdownMenuItem(value: 'machine', child: Text('Máquina')),
                    DropdownMenuItem(value: 'service', child: Text('Serviço')),
                  ],
                  onChanged: (v) => refreshDialog(() => itemType = v ?? 'toy'),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero, title: const Text('Ativo no catálogo'),
                  value: active, onChanged: (v) => refreshDialog(() => active = v),
                ),
              ],
            ])),
          )),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancelar')),
            FilledButton(onPressed: () {
              if (formKey.currentState!.validate()) Navigator.pop(dialogContext, true);
            }, child: const Text('Salvar')),
          ],
        ),
      ),
    );
    if (saved == true) {
      final values = <String, dynamic>{};
      for (final entry in fields.entries) {
        final value = entry.value.text.trim();
        if (isCustomer) {
          final normalizedValue = entry.key == 'phone' ? onlyPhoneDigits(value)
              : (entry.key == 'cpf' ? onlyCpfDigits(value) : (entry.key == 'zip' ? value.replaceAll(RegExp(r'\D'), '') : value));
          values[entry.key] = normalizedValue.isEmpty ? null : normalizedValue;
        } else if (entry.key == 'total_quantity') {
          values[entry.key] = int.tryParse(value) ?? 1;
        } else if (entry.key.contains('price')) {
          values[entry.key] = double.tryParse(value.replaceAll(',', '.')) ?? 0;
        } else {
          values[entry.key] = value.isEmpty ? null : value;
        }
      }
      if (!isCustomer) {
        values['item_type'] = itemType;
        values['inventory_mode'] = 'quantity';
        values['active'] = active;
        values['total_quantity'] = itemType == 'service' ? 0 : (values['total_quantity'] ?? 1);
        values['daily_price'] = itemType == 'service' ? 0 : (values['daily_price'] ?? 0);
        values['event_price'] = itemType == 'service' ? (values['event_price'] ?? 0) : values['event_price'];
      }
      values['company_id'] = widget.companyId;
      values['updated_at'] = DateTime.now().toUtc().toIso8601String();
      setState(() => _saving = true);
      try {
        final client = Supabase.instance.client;
        if (row == null) {
          await client.from(widget.table).insert(values);
        } else {
          await client.from(widget.table).update(values).eq('id', row['id']).eq('company_id', widget.companyId);
        }
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(isCustomer ? 'Cliente salvo.' : 'Item do catálogo salvo.')));
          await _load();
        }
      } on PostgrestException catch (_) {
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Não foi possível salvar. Confira os campos e suas permissões.')));
      } catch (_) {
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Ocorreu um erro ao salvar o registro.')));
      } finally {
        if (mounted) setState(() => _saving = false);
      }
    }
    for (final controller in fields.values) { controller.dispose(); }
  }

  String _normalizeSearch(String value) {
    var result = value.toLowerCase();
    const replacements = {
      'áàâãä': 'a', 'éèêë': 'e', 'íìîï': 'i', 'óòôõö': 'o',
      'úùûü': 'u', 'ç': 'c',
    };
    for (final entry in replacements.entries) {
      result = result.replaceAll(RegExp('[${entry.key}]'), entry.value);
    }
    return result;
  }

  @override
  Widget build(BuildContext context) {
    final query = _normalizeSearch(_search.trim());
    final filteredRows = _rows.where((row) =>
      query.isEmpty || _normalizeSearch('${_title(row)} ${row.values.join(' ')}').contains(query)
    ).toList();
    final pageSize = 6;
    final pageCount = (filteredRows.length / pageSize).ceil();
    final safePage = pageCount == 0 ? 0 : _page.clamp(0, pageCount - 1);
    final visibleRows = filteredRows.skip(safePage * pageSize).take(pageSize).toList();

    return Scaffold(
      appBar: AppBar(title: Text(widget.title), actions: [
        if (widget.table == 'rental_quotes') IconButton(
          tooltip: 'Novo orçamento',
          onPressed: _loading ? null : () async {
            final created = await Navigator.of(context).push<bool>(MaterialPageRoute(
              builder: (_) => QuoteCreatePage(companyId: widget.companyId),
            ));
            if (created == true && mounted) _load();
          },
          icon: const Icon(Icons.add_circle_outline),
        ),
        if (widget.table == 'rentals') IconButton(
          tooltip: 'Nova locação',
          onPressed: _loading ? null : () async {
            final created = await Navigator.of(context).push<bool>(MaterialPageRoute(
              builder: (_) => RentalCreatePage(companyId: widget.companyId),
            ));
            if (created == true && mounted) _load();
          },
          icon: const Icon(Icons.add_circle_outline),
        ),
        if (_editable) IconButton(tooltip: 'Novo cadastro', onPressed: _saving ? null : () => _openEditor(), icon: const Icon(Icons.add)),
        IconButton(tooltip: 'Atualizar', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
      ]),
      body: _loading ? const Center(child: CircularProgressIndicator()) :
        _error != null ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(
          mainAxisSize: MainAxisSize.min, children: [
            Text(_error!, textAlign: TextAlign.center), const SizedBox(height: 12),
            FilledButton(onPressed: _load, child: const Text('Tentar novamente')),
          ]))) :
        RefreshIndicator(onRefresh: _load, child: CustomScrollView(slivers: [
          SliverToBoxAdapter(child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
            child: TextField(
              controller: _searchController,
              onChanged: (value) => setState(() { _search = value; _page = 0; }),
              decoration: InputDecoration(
                hintText: 'Pesquisar por nome, descrição ou dados...',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.isEmpty ? null : IconButton(
                  tooltip: 'Limpar pesquisa',
                  onPressed: () => setState(() { _searchController.clear(); _search = ''; _page = 0; }),
                  icon: const Icon(Icons.close),
                ),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                filled: true, fillColor: Theme.of(context).colorScheme.surface,
              ),
            ),
          )),
          if (filteredRows.isEmpty)
            SliverFillRemaining(hasScrollBody: false, child: Center(child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_rows.isEmpty ? (_editable ? 'Nenhum registro cadastrado.' : 'Nenhum registro encontrado.') : 'Nenhum resultado para esta pesquisa.'),
                if (_editable && _rows.isEmpty) TextButton.icon(onPressed: () => _openEditor(), icon: const Icon(Icons.add), label: const Text('Adicionar primeiro registro')),
              ]),
            )))
          else
            SliverPadding(
              padding: const EdgeInsets.all(12),
              sliver: SliverList(delegate: SliverChildBuilderDelegate(
                (context, index) {
                  final row = visibleRows[index];
                  final status = row['status']?.toString();
                  final date = row['start_date'] ?? row['event_date'] ?? row['due_date'] ?? row['created_at'];
                  final amount = row['total_amount'] ?? row['amount'] ?? row['daily_price'] ?? row['event_price'];
                  final details = <String>[
                    if (row['phone'] != null) row['phone'].toString(),
                    if (row['email'] != null) row['email'].toString(),
                    if (status != null) 'Situação: ' + status,
                    if (date != null) 'Data: ' + date.toString().split('T').first,
                    if (amount != null) 'Valor: R\$ ' + amount.toString(),
                    if (row['active'] == false) 'Inativo',
                  ];
                  return Padding(
                    padding: EdgeInsets.only(bottom: index == visibleRows.length - 1 ? 0 : 6),
                    child: Card(child: ListTile(
                      onTap: widget.table == 'customers' ? () => _showCustomerHistory(row) : null,
                      title: Text(_title(row), maxLines: 2, overflow: TextOverflow.ellipsis),
                      subtitle: details.isEmpty ? null : Text(details.join(' · '), maxLines: 3, overflow: TextOverflow.ellipsis),
                      trailing: widget.table == 'rental_quotes' && ['draft', 'sent', 'accepted'].contains(status)
                          ? PopupMenuButton<String>(
                              enabled: !_saving,
                              onSelected: (action) {
                                if (action == 'sent' || action == 'accepted' || action == 'rejected') {
                                  _updateQuoteStatus(row, action);
                                } else if (action == 'convert') {
                                  _convertQuote(row);
                                }
                              },
                              itemBuilder: (_) => [
                                if (status == 'draft') const PopupMenuItem(value: 'sent', child: Text('Marcar como enviado')),
                                if (status == 'draft' || status == 'sent') ...[
                                  const PopupMenuItem(value: 'accepted', child: Text('Aprovar orçamento')),
                                  const PopupMenuItem(value: 'rejected', child: Text('Recusar orçamento')),
                                ],
                                if (status == 'accepted') const PopupMenuItem(value: 'convert', child: Text('Converter em locação')),
                              ],
                            )
                          : widget.table == 'rentals'
                              ? IconButton(tooltip: 'Editar locação', onPressed: _saving ? null : () => _openRentalEditor(row), icon: const Icon(Icons.edit_outlined))
                              : _editable
                                  ? IconButton(tooltip: 'Editar', onPressed: _saving ? null : () => _openEditor(row), icon: const Icon(Icons.edit_outlined))
                                  : null,
                    )),
                  );
                },
                childCount: visibleRows.length,
              )),
            ),
          if (filteredRows.length > pageSize)
            SliverToBoxAdapter(child: PaginationControls(
              totalCount: filteredRows.length, page: safePage, pageSize: pageSize,
              onPageChanged: (nextPage) => setState(() => _page = nextPage),
            )),
        ])),
    );
  }
}
