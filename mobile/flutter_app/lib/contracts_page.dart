import 'dart:math';

import 'package:flutter/material.dart';
import 'services/app_language.dart';
import 'package:flutter/services.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import 'services/company_realtime.dart';
import 'services/address_formatters.dart';
import 'widgets/pagination_controls.dart';
Future<List<Map<String, dynamic>>> _fetchAllRows(
  Future<dynamic> Function(int from, int to) fetchPage,
) async {
  final rows = <Map<String, dynamic>>[];
  for (var offset = 0;; offset += 500) {
    final batch = await fetchPage(offset, offset + 499) as List<dynamic>;
    rows.addAll(batch.map((row) => Map<String, dynamic>.from(row as Map)));
    if (batch.length < 500) return rows;
  }
}

Map<String, String> _parseContractAddress(String? value) {
  const labels = {'Rua': 'street', 'Número': 'number', 'Complemento': 'complement', 'Bairro': 'neighborhood', 'Cidade': 'city', 'Estado': 'state', 'CEP': 'zip', 'Referência': 'reference'};
  final parsed = <String, String>{};
  final raw = (value ?? '').trim();
  for (final part in raw.split(' | ')) {
    final separator = part.indexOf(': ');
    if (separator < 0) continue;
    final key = labels[part.substring(0, separator)];
    if (key != null) parsed[key] = part.substring(separator + 2);
  }
  return parsed.isEmpty ? {'street': raw} : parsed;
}

String _formatContractAddress(Map<String, String> parts) {
  const labels = {'street': 'Rua', 'number': 'Número', 'complement': 'Complemento', 'neighborhood': 'Bairro', 'city': 'Cidade', 'state': 'Estado', 'zip': 'CEP', 'reference': 'Referência'};
  return labels.entries.where((entry) => (parts[entry.key] ?? '').trim().isNotEmpty)
      .map((entry) => '${entry.value}: ${parts[entry.key]!.trim()}').join(' | ');
}


class ContractsPage extends StatefulWidget {
  const ContractsPage({super.key, required this.companyId});
  final String companyId;

  @override
  State<ContractsPage> createState() => _ContractsPageState();
}


class _ContractSignaturePainter extends CustomPainter {
  const _ContractSignaturePainter(this.svg);
  final String svg;

  @override
  void paint(Canvas canvas, Size size) {
    final match = RegExp(r'<path[^>]*d="([^"]*)"').firstMatch(svg);
    if (match == null) return;
    final tokens = RegExp(r'[ML]|-?\d+(?:\.\d+)?').allMatches(match.group(1)!).map((m) => m.group(0)!).toList();
    final path = Path();
    var index = 0;
    while (index < tokens.length) {
      final command = tokens[index++];
      if ((command == 'M' || command == 'L') && index + 1 < tokens.length) {
        final x = double.tryParse(tokens[index++]) ?? 0;
        final y = double.tryParse(tokens[index++]) ?? 0;
        final point = Offset(x * size.width / 600, y * size.height / 180);
        if (command == 'M') {path.moveTo(point.dx, point.dy);} else {path.lineTo(point.dx, point.dy);}
      }
    }
    canvas.drawPath(path, Paint()..color=const Color(0xFF111827)..style=PaintingStyle.stroke..strokeWidth=2.5..strokeCap=StrokeCap.round..strokeJoin=StrokeJoin.round);
  }

  @override
  bool shouldRepaint(covariant _ContractSignaturePainter oldDelegate) => oldDelegate.svg != svg;
}

class _ContractsPageState extends State<ContractsPage> {
  bool _loading = true;
  bool _saving = false;
  String? _pdfDownloadingId;
  bool _isAdmin = false;
  String? _error;
  String? _notice;
  String? _selectedRentalId;
  String _companyName = 'Empresa';
  Map<String, dynamic> _companySettings = {};
  final TextEditingController _searchController = TextEditingController();
  String _statusFilter = 'all';
  int _page = 0;
  final TextEditingController _termsController = TextEditingController();
  List<Map<String, dynamic>> _rentals = [];
  List<Map<String, dynamic>> _contracts = [];
  Map<String, Map<String, dynamic>> _customers = {};
  Map<String, List<Map<String, dynamic>>> _itemsByRental = {};
  CompanyRealtimeSubscription? _realtime;

  @override
  void dispose() {
    _realtime?.dispose();
    _termsController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _load();
    _realtime = CompanyRealtimeSubscription.listen(
      client: Supabase.instance.client,
      companyId: widget.companyId,
      channelName: 'kidsloc-mobile-contracts-${widget.companyId}',
      tables: const ['rental_contracts', 'rentals', 'rental_items', 'customers', 'products'],
      onChange: () { if (mounted) _load(showLoading: false); },
    );
  }

  String _date(dynamic value) {
    if (value == null) return '';
    final text = value.toString();
    return text.contains('T') ? text.split('T').first : text;
  }

  String _money(dynamic value) =>
      'R\$ ${(value is num ? value : num.tryParse(value?.toString() ?? '') ?? 0).toStringAsFixed(2).replaceAll('.', ',')}';

  Future<void> _downloadSignedPdf(Map<String, dynamic> contract) async {
    final id = contract['id']?.toString();
    if (id == null || id.isEmpty || !_isAdmin || _pdfDownloadingId != null) return;
    setState(() { _pdfDownloadingId = id; _error = null; _notice = null; });
    try {
      final response = await Supabase.instance.client.functions.invoke(
        'rental-contract-pdf',
        body: {'contract_id': id},
      );
      final data = response.data;
      if (response.status < 200 || response.status >= 300 ||
          data is! Map || data['signed_url'] is! String) {
        final message = data is Map ? data['error']?.toString() : null;
        throw Exception(message?.isNotEmpty == true ? message : 'Não foi possível recuperar o PDF assinado.');
      }
      final uri = Uri.tryParse(data['signed_url'] as String);
      if (uri == null || !uri.hasScheme || !['https', 'http'].contains(uri.scheme)) {
        throw Exception('O link do PDF retornado é inválido.');
      }
      final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!opened) throw Exception('Não foi possível abrir o PDF. Verifique o navegador ou leitor de documentos.');
      if (mounted) {
        setState(() => _notice = data['recovered'] == true
            ? 'PDF assinado recuperado e aberto com sucesso.'
            : 'PDF assinado aberto com sucesso.');
        await _load(showLoading: false);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _pdfDownloadingId = null);
    }
  }

  Future<void> _load({bool showLoading = true}) async {
    if (showLoading) setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final client = Supabase.instance.client;
      final companyFuture = client.from('companies').select('name,contract_settings').eq('id', widget.companyId).maybeSingle();
      final membershipFuture = client.from('company_members').select('role').eq('company_id', widget.companyId).eq('user_id', client.auth.currentUser!.id).maybeSingle();
      final rentalsFuture = _fetchAllRows((from, to) => client.from('rentals').select('id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,delivery_method,delivery_address,total_amount,deposit_amount,deposit_percentage,delivery_fee,discount').eq('company_id', widget.companyId).neq('status', 'cancelled').order('start_date', ascending: false).order('id').range(from, to));
      final customersFuture = _fetchAllRows((from, to) => client.from('customers').select('id,name,phone,email,address,cpf,rg,zip,neighborhood,city_state').eq('company_id', widget.companyId).order('id').range(from, to));
      final contractsFuture = _fetchAllRows((from, to) => client.from('rental_contracts').select('id,contract_number,rental_id,status,created_at,contract_snapshot,token_expires_at,signed_at,signer_name,signer_document,signature_svg,signed_pdf_path').eq('company_id', widget.companyId).order('created_at', ascending: false).order('id').range(from, to));
      final results = await Future.wait<dynamic>([
        companyFuture,
        membershipFuture,
        rentalsFuture,
        customersFuture,
        contractsFuture,
      ]);
      final company = results[0] as Map<String, dynamic>?;
      final membership = results[1] as Map<String, dynamic>?;
      final rentals = results[2] as List<Map<String, dynamic>>;
      final customers = <String, Map<String, dynamic>>{
        for (final customer in results[3] as List<Map<String, dynamic>>)
          customer['id'].toString(): customer,
      };
      final contractRows = results[4] as List<Map<String, dynamic>>;
      final ids = rentals.map((e) => e['id'].toString()).toList();
      final Map<String, List<Map<String, dynamic>>> itemsByRental = {};
      if (ids.isNotEmpty) {
        final itemParts = <List<Map<String, dynamic>>>[];
        for (var start = 0; start < ids.length; start += 300) {
          final batchIds = ids.skip(start).take(300).toList();
          itemParts.add(await _fetchAllRows((from, to) => client
              .from('rental_items')
              .select('rental_id,product_id,quantity,unit_price,subtotal')
              .eq('company_id', widget.companyId)
              .inFilter('rental_id', batchIds)
              .order('rental_id')
              .order('product_id')
              .range(from, to)));
        }
        final productRows = await _fetchAllRows((from, to) => client
            .from('products')
            .select('id,name')
            .eq('company_id', widget.companyId)
            .order('id')
            .range(from, to));
        final productNames = {
          for (final product in productRows)
            product['id'].toString(): product['name']?.toString() ?? 'Item',
        };
        for (final raw in itemParts.expand((part) => part)) {
          final item = Map<String, dynamic>.from(raw);
          final id = item['rental_id'].toString();
          item['name'] = productNames[item['product_id'].toString()] ?? 'Item';
          (itemsByRental[id] ??= []).add(item);
        }
      }
      if (!mounted) return;
      setState(() {
        _companyName = company?['name']?.toString() ?? 'Empresa';
        _isAdmin = ['owner', 'admin'].contains(membership?['role']);
        _companySettings = {...Map<String, dynamic>.from(company?['contract_settings'] ?? {}), 'legal_type': (company?['contract_settings']?['legal_type'] ?? 'individual')};
        _rentals = rentals;
        _customers = customers;
        _contracts = contractRows.map((e) => Map<String, dynamic>.from(e)).toList();
        _itemsByRental = itemsByRental;
        _loading = false;
      });
    } on PostgrestException catch (e) {
      if (mounted) setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() {
        _error = 'Não foi possível carregar os contratos e locações.';
        _loading = false;
      });
    }
  }

  String _newToken() {
    final random = Random.secure();
    return List<int>.generate(32, (_) => random.nextInt(256))
        .map((value) => value.toRadixString(16).padLeft(2, '0'))
        .join();
  }

  Future<void> _createDraft() async {
    if (_selectedRentalId == null || _saving) return;
        final rental = _rentals.firstWhere((e) => e['id'].toString() == _selectedRentalId);
    final customer = _customers[rental['customer_id']?.toString()];
    if (customer == null) {
      setState(() => _error = 'A locação precisa estar vinculada a um cliente.');
      return;
    }
    final items = _itemsByRental[rental['id'].toString()] ?? [];
    if (items.isEmpty) {
      setState(() => _error = 'Inclua ao menos um item na locação antes de gerar o contrato.');
      return;
    }
    final snapshot = {
      'template_version': 3,
      'company': {'name': _companyName, ..._companySettings},
      'customer': customer,
      'rental': rental,
      'items': items,
      'generated_at': DateTime.now().toUtc().toIso8601String(),
      'terms': _termsController.text.trim(),
    };
    setState(() {
      _saving = true;
      _error = null;
      _notice = null;
    });
    try {
      await Supabase.instance.client.from('rental_contracts').insert({
        'company_id': widget.companyId,
        'rental_id': rental['id'],
        'status': 'draft',
        'signature_method': 'external',
        'contract_snapshot': snapshot,
        'created_by': Supabase.instance.client.auth.currentUser?.id,
      });
      if (!mounted) return;
      setState(() {
        _selectedRentalId = null;
        _notice = 'Rascunho de contrato criado. Agora gere o link para assinatura.';
      });
      await _load();
    } on PostgrestException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Não foi possível criar o contrato.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _generateLink(Map<String, dynamic> contract) async {
    if (_saving || contract['status'] == 'signed' || contract['status'] == 'cancelled') return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final token = _newToken();
    try {
      final result = await Supabase.instance.client.rpc('send_public_rental_contract_link', params: {
        'p_contract_id': contract['id'],
        'p_token': token,
      });
      if (result != true) throw PostgrestException(message: 'Não foi possível gerar o link de assinatura.');
      if (!mounted) return;
      final url = 'https://vbf1.github.io/kidsloc-app/assinar/?token=$token';
      await Clipboard.setData(ClipboardData(text: url));
      setState(() => _notice = 'Link seguro gerado e copiado. Ele expira em 7 dias.');
      await _load();
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Link de assinatura'),
          content: SelectableText(url),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Fechar')),
            FilledButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: url));
                if (context.mounted) Navigator.pop(context);
              },
              icon: const Icon(Icons.copy),
              label: const Text('Copiar link'),
            ),
          ],
        ),
      );
    } on PostgrestException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Não foi possível gerar o link de assinatura.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }


  Future<void> _editCompanyDetails() async {
    final name = TextEditingController(text: _companyName);
    final legal = TextEditingController(text: _companySettings['legal_name']?.toString() ?? '');
    var legalType = _companySettings['legal_type']?.toString() ?? 'individual';
    final document = TextEditingController(text: legalType == 'individual' ? formatBrazilCpf(_companySettings['document']?.toString() ?? '') : (_companySettings['document']?.toString() ?? ''));
    final phone = TextEditingController(text: formatBrazilPhone(_companySettings['phone']?.toString() ?? ''));
    final email = TextEditingController(text: _companySettings['email']?.toString() ?? '');
    final street = TextEditingController(text: _companySettings['street']?.toString() ?? _companySettings['address']?.toString() ?? '');
    final number = TextEditingController(text: _companySettings['number']?.toString() ?? '');
    final complement = TextEditingController(text: _companySettings['complement']?.toString() ?? '');
    final neighborhood = TextEditingController(text: _companySettings['neighborhood']?.toString() ?? '');
    final city = TextEditingController(text: _companySettings['city']?.toString() ?? '');
    final state = TextEditingController(text: _companySettings['state']?.toString() ?? '');
    final zip = TextEditingController(text: _companySettings['zip']?.toString() ?? '');
    var cepLoading = false;
    var cepMessage = '';
    var lastCep = '';
    final saved = await showDialog<bool>(context: context, builder: (dialogContext) => StatefulBuilder(
      builder: (context, refreshDialog) => AlertDialog(
        title: const Text('Dados da empresa no contrato'),
        content: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 480), child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(padding: const EdgeInsets.only(bottom: 10), child: DropdownButtonFormField<String>(value: legalType, decoration: const InputDecoration(labelText: 'Tipo de locadora', border: OutlineInputBorder()), items: const [DropdownMenuItem(value: 'individual', child: Text('Pessoa física (sem CNPJ)')), DropdownMenuItem(value: 'company', child: Text('Pessoa jurídica (com CNPJ)'))], onChanged: (value) { if (value != null) refreshDialog(() => legalType = value); })),
          for (final entry in <(String, TextEditingController)>[('Nome comercial da empresa',name),('Nome completo do responsável / razão social',legal),('CPF do responsável / CNPJ',document),('E-mail',email)])
            Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: entry.$2, inputFormatters: entry.$1 == 'CPF do responsável / CNPJ' && legalType == 'individual' ? [BrazilCpfInputFormatter()] : null, keyboardType: entry.$1 == 'CPF do responsável / CNPJ' ? TextInputType.number : TextInputType.text, decoration: InputDecoration(labelText: entry.$1, border: const OutlineInputBorder()))),
          Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: phone, keyboardType: TextInputType.phone, inputFormatters: [BrazilPhoneInputFormatter()], decoration: const InputDecoration(labelText: 'Telefone', hintText: '(31) 99999-9999', border: OutlineInputBorder()))),
          Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: zip, keyboardType: TextInputType.number, inputFormatters: [CepInputFormatter()], decoration: InputDecoration(labelText: 'CEP', hintText: '00000-000', border: const OutlineInputBorder(), suffixIcon: cepLoading ? const Padding(padding: EdgeInsets.all(12), child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))) : null), onChanged: (value) async {
            final digits = value.replaceAll(RegExp(r'\D'), '');
            if (digits.length != 8 || digits == lastCep) return;
            lastCep = digits;
            refreshDialog(() { cepLoading = true; cepMessage = ''; });
            try {
              final result = await lookupBrazilCep(digits);
              if (result == null) { refreshDialog(() => cepMessage = 'CEP não encontrado. Preencha manualmente.'); }
              else {
                street.text = result['street']!.isNotEmpty ? result['street']! : street.text;
                neighborhood.text = result['neighborhood']!.isNotEmpty ? result['neighborhood']! : neighborhood.text;
                city.text = result['city']!.isNotEmpty ? result['city']! : city.text;
                state.text = result['state']!.isNotEmpty ? result['state']! : state.text;
                refreshDialog(() => cepMessage = 'Endereço localizado. Informe o número e confira os campos.');
              }
            } catch (_) { refreshDialog(() => cepMessage = 'Consulta indisponível. Preencha manualmente.'); }
            finally { refreshDialog(() => cepLoading = false); }
          })),
          if (cepMessage.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 10), child: Align(alignment: Alignment.centerLeft, child: Text(cepMessage, style: Theme.of(context).textTheme.bodySmall))),
          for (final entry in <(String, TextEditingController)>[('Rua / Avenida',street),('Número',number),('Complemento',complement),('Bairro',neighborhood),('Cidade',city),('Estado (UF)',state)])
            Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: entry.$2, textCapitalization: entry.$1 == 'Estado (UF)' ? TextCapitalization.characters : TextCapitalization.sentences, maxLength: entry.$1 == 'Estado (UF)' ? 2 : null, decoration: InputDecoration(labelText: entry.$1, border: const OutlineInputBorder(), counterText: ''))),
        ]))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Salvar')),
        ],
      ),
    ));
    if (saved == true && mounted) {
      try {
        final fullAddress = [street.text.trim(), number.text.trim(), complement.text.trim(), neighborhood.text.trim(), city.text.trim(), state.text.trim().toUpperCase()].where((part) => part.isNotEmpty).join(', ');
        final settings = {'legal_type':legalType,'legal_name':legal.text.trim(),'document':legalType == 'individual' ? onlyCpfDigits(document.text) : document.text.trim().toUpperCase(),'phone':phone.text.trim(),'email':email.text.trim(),'address':fullAddress,'street':street.text.trim(),'number':number.text.trim(),'complement':complement.text.trim(),'neighborhood':neighborhood.text.trim(),'city':city.text.trim(),'state':state.text.trim().toUpperCase(),'zip':zip.text.replaceAll(RegExp(r'\D'), '')};
        await Supabase.instance.client.from('companies').update({'name':name.text.trim(),'contract_settings':settings}).eq('id',widget.companyId);
        setState(() {_companyName=name.text.trim();_companySettings=settings;_notice='Dados da empresa atualizados.';});
      } on PostgrestException catch (e) {setState(() => _error=e.message);}
    }
    for (final controller in [name,legal,document,phone,email,street,number,complement,neighborhood,city,state,zip]) {controller.dispose();}
  }

  Future<void> _editContract(Map<String, dynamic> contract) async {
    if (contract['status'] == 'signed') return;
    final snapshot = Map<String, dynamic>.from(contract['contract_snapshot'] ?? {});
    final customer = Map<String, dynamic>.from(snapshot['customer'] ?? {});
    final rental = Map<String, dynamic>.from(snapshot['rental'] ?? {});
    final name = TextEditingController(text: customer['name']?.toString() ?? '');
    final cpf = TextEditingController(text: formatBrazilCpf(customer['cpf']?.toString() ?? ''));
    final phone = TextEditingController(text: formatBrazilPhone(customer['phone']?.toString() ?? ''));
    final email = TextEditingController(text: customer['email']?.toString() ?? '');
    final date = TextEditingController(text: _date(rental['start_date']));
    final start = TextEditingController(text: rental['start_time']?.toString() ?? '');
    final end = TextEditingController(text: rental['end_time']?.toString() ?? '');
    final addressParts = _parseContractAddress(rental['delivery_address']?.toString());
    final street = TextEditingController(text: addressParts['street'] ?? '');
    final number = TextEditingController(text: addressParts['number'] ?? '');
    final complement = TextEditingController(text: addressParts['complement'] ?? '');
    final neighborhood = TextEditingController(text: addressParts['neighborhood'] ?? '');
    final city = TextEditingController(text: addressParts['city'] ?? '');
    final state = TextEditingController(text: addressParts['state'] ?? '');
    final zip = TextEditingController(text: addressParts['zip'] ?? '');
    final reference = TextEditingController(text: addressParts['reference'] ?? '');
    final terms = TextEditingController(text: snapshot['terms']?.toString() ?? '');
    final itemLines = TextEditingController(text: ((snapshot['items'] as List<dynamic>? ?? []).map((item) {final value=Map<String,dynamic>.from(item);return '${value['name']} | ${value['quantity']} | ${value['unit_price']}';})).join('\n'));
    final deliveryFee = TextEditingController(text: rental['delivery_fee']?.toString() ?? '0');
    final discount = TextEditingController(text: rental['discount']?.toString() ?? '0');
    final saved = await showDialog<bool>(context: context, builder: (dialogContext) => AlertDialog(
      title: Text('Editar contrato #${contract['contract_number']}'),
      content: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 480), child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        for (final entry in <(String, TextEditingController)>[('Nome do cliente',name),('CPF / documento',cpf),('Telefone',phone),('E-mail',email),('Data do evento (AAAA-MM-DD)',date),('Horário inicial',start),('Horário final',end),('Rua / Avenida',street),('Número',number),('Complemento',complement),('Bairro',neighborhood),('Cidade',city),('Estado (UF)',state),('Ponto de referência',reference),('Itens (descrição | quantidade | valor unitário)',itemLines),('Taxa de entrega',deliveryFee),('Desconto',discount),('Condições adicionais',terms)])
          Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: entry.$2, inputFormatters: entry.$1 == 'Telefone' ? [BrazilPhoneInputFormatter()] : (entry.$1 == 'CPF / documento' ? [BrazilCpfInputFormatter()] : null), keyboardType: entry.$1 == 'Telefone' ? TextInputType.phone : (entry.$1 == 'CPF / documento' ? TextInputType.number : TextInputType.text), maxLines: entry.$1=='Condições adicionais'||entry.$1.startsWith('Itens ')?4:1, decoration: InputDecoration(labelText: entry.$1, border: const OutlineInputBorder()))),
        Padding(padding: const EdgeInsets.only(bottom: 10), child: TextField(controller: zip, keyboardType: TextInputType.number, inputFormatters: [CepInputFormatter()], decoration: const InputDecoration(labelText: 'CEP', border: OutlineInputBorder()), onChanged: (value) async {
          final digits = value.replaceAll(RegExp(r'\D'), '');
          if (digits.length != 8) return;
          try {
            final result = await lookupBrazilCep(digits);
            if (!dialogContext.mounted || result == null) return;
            if (result['street']!.isNotEmpty) street.text = result['street']!;
            if (result['neighborhood']!.isNotEmpty) neighborhood.text = result['neighborhood']!;
            if (result['city']!.isNotEmpty) city.text = result['city']!;
            if (result['state']!.isNotEmpty) state.text = result['state']!;
          } catch (_) {}
        })),
      ]))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancelar')),
        FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Salvar alterações')),
      ],
    ));
    if (saved == true && mounted) {
      try {
        customer.addAll({'name':name.text.trim(),'cpf':onlyCpfDigits(cpf.text),'phone':phone.text.trim(),'email':email.text.trim()});
        num parseAmount(String raw) {final value=raw.trim();return num.tryParse(value.contains(',')?value.replaceAll('.', '').replaceAll(',', '.'):value) ?? 0;}
        final existingItems = (snapshot['items'] as List<dynamic>? ?? []).map((item)=>Map<String,dynamic>.from(item)).toList();
        final editedItems = <Map<String,dynamic>>[];
        for (final entry in itemLines.text.split('\n').asMap().entries) {final parts=entry.value.split('|').map((part)=>part.trim()).toList();if(parts.isEmpty||parts[0].isEmpty)continue;final previous=entry.key<existingItems.length?existingItems[entry.key]:<String,dynamic>{'product_id':'manual'};final quantity=(parts.length>1?num.tryParse(parts[1]):null)??1;final unitPrice=parseAmount(parts.length>2?parts[2]:'0');editedItems.add({...previous,'name':parts[0],'quantity':quantity,'unit_price':unitPrice,'subtotal':quantity*unitPrice});}
        final fee=parseAmount(deliveryFee.text);final discountValue=parseAmount(discount.text);final total=editedItems.fold<num>(0,(sum,item)=>sum+(item['subtotal'] as num? ?? 0))+fee-discountValue;
        rental.addAll({'start_date':date.text.trim(),'end_date':date.text.trim(),'start_time':start.text.trim().isEmpty?null:start.text.trim(),'end_time':end.text.trim().isEmpty?null:end.text.trim(),'delivery_address':_formatContractAddress({'street':street.text,'number':number.text,'complement':complement.text,'neighborhood':neighborhood.text,'city':city.text,'state':state.text.toUpperCase(),'zip':zip.text,'reference':reference.text}).isEmpty?null:_formatContractAddress({'street':street.text,'number':number.text,'complement':complement.text,'neighborhood':neighborhood.text,'city':city.text,'state':state.text.toUpperCase(),'zip':zip.text,'reference':reference.text}),'delivery_fee':fee,'discount':discountValue,'total_amount':total<0?0:total});
        snapshot.addAll({'company':{'name':_companyName,..._companySettings},'customer':customer,'rental':rental,'items':editedItems,'terms':terms.text.trim()});
        final invalidate = ['sent','viewed','expired'].contains(_contractStatus(contract));
        final updated = await Supabase.instance.client.rpc('update_rental_contract_snapshot', params: {
          'p_contract_id': contract['id'],
          'p_snapshot': snapshot,
          'p_invalidate_link': invalidate,
        });
        if (updated != true) {
          throw PostgrestException(message: 'Este contrato não foi alterado. Ele pode ter sido assinado ou atualizado em outra sessão. Atualize a lista e tente novamente.');
        }
        setState(() => _notice='Contrato atualizado. Gere um novo link se o anterior já havia sido enviado.');
        await _load();
      } on PostgrestException catch (e) {setState(() => _error=e.message);}
    }
    for (final controller in [name,cpf,phone,email,date,start,end,street,number,complement,neighborhood,city,state,zip,reference,terms,itemLines,deliveryFee,discount]) {controller.dispose();}
  }

  Future<void> _deleteContract(Map<String, dynamic> contract) async {
    if (contract['status'] == 'signed') return;
    final confirm = await showDialog<bool>(context: context, builder: (dialogContext) => AlertDialog(
      title: const Text('Excluir contrato?'),
      content: Text('O contrato #${contract['contract_number']} será removido permanentemente.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancelar')),
        FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Excluir')),
      ],
    ));
    if (confirm != true || !mounted) return;
    try {
      await Supabase.instance.client.from('rental_contracts').delete().eq('id',contract['id']).eq('company_id',widget.companyId).neq('status','signed');
      setState(() => _notice='Contrato excluído.');
      await _load();
    } on PostgrestException catch (e) {setState(() => _error=e.message);}
  }

  Future<void> _showContractDetails(Map<String, dynamic> contract) async {
    final snapshot = Map<String, dynamic>.from(contract['contract_snapshot'] ?? {});
    final customer = Map<String, dynamic>.from(snapshot['customer'] ?? {});
    final rental = Map<String, dynamic>.from(snapshot['rental'] ?? {});
    final totalAmount = (rental['total_amount'] is num ? rental['total_amount'] as num : num.tryParse(rental['total_amount']?.toString() ?? '') ?? 0).toDouble().clamp(0, double.infinity).toDouble();
    final storedDeposit = rental['deposit_amount'] == null ? null : (rental['deposit_amount'] is num ? (rental['deposit_amount'] as num).toDouble() : double.tryParse(rental['deposit_amount'].toString()));
    final storedPercentage = rental['deposit_percentage'] == null ? null : (rental['deposit_percentage'] is num ? (rental['deposit_percentage'] as num).toDouble() : double.tryParse(rental['deposit_percentage'].toString()));
    final candidateDeposit = snapshot['template_version'] == 3 ? (storedDeposit != null && storedDeposit > 0 ? storedDeposit : storedPercentage != null ? totalAmount * storedPercentage / 100 : storedDeposit ?? totalAmount * 0.30) : totalAmount * 0.30;
    final signalAmount = (candidateDeposit.clamp(0, totalAmount) * 100).roundToDouble() / 100;
    final balanceAmount = ((totalAmount - signalAmount).clamp(0, double.infinity) * 100).roundToDouble() / 100;
    final signalPercentage = totalAmount > 0 ? signalAmount / totalAmount * 100 : 0.0;
    final balancePercentage = (100 - signalPercentage).clamp(0, 100).toDouble();
    final company = Map<String, dynamic>.from(snapshot['company'] ?? {});
    final items = (snapshot['items'] as List<dynamic>? ?? [])
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
    final expiry = DateTime.tryParse(contract['token_expires_at']?.toString() ?? '');
    final isExpired = expiry != null && expiry.isBefore(DateTime.now().toUtc()) &&
        ['sent', 'viewed'].contains(contract['status']);
    final status = isExpired ? 'Link expirado' : _status(contract['status'].toString());
    final lines = <String>[
      'CONTRATO DE LOCAÇÃO #${contract['contract_number']}',
      company['legal_name']?.toString() ?? company['name']?.toString() ?? _companyName,
      '${company['legal_type'] == 'individual' ? 'CPF do responsável' : 'CNPJ'}: ${company['document'] ?? 'Não informado'}',
      if (company['legal_type'] == 'individual') 'Atua sob o nome comercial: ${company['name']?.toString() ?? _companyName}',
      'Telefone: ${company['phone'] ?? 'Não informado'}',
      'E-mail: ${company['email'] ?? 'Não informado'}',
      'Endereço: ${company['address'] ?? 'Não informado'} · CEP ${company['zip'] ?? 'Não informado'}',
      '',
      'LOCATÁRIO',
      customer['name']?.toString() ?? 'Não informado',
      if ((customer['cpf']?.toString() ?? '').isNotEmpty) 'CPF: ${customer['cpf']}',
      if ((customer['phone']?.toString() ?? '').isNotEmpty) 'Telefone: ${customer['phone']}',
      '',
      'DADOS DA LOCAÇÃO',
      'Data: ${_date(rental['start_date'])} a ${_date(rental['end_date'])}',
      'Horário: ${rental['start_time'] ?? '—'} a ${rental['end_time'] ?? '—'}',
      'Endereço do evento: ${rental['delivery_method'] == 'delivery' ? rental['delivery_address'] ?? 'Não informado' : 'Retirada pelo cliente'}',
      'Taxa de entrega: ${_money(rental['delivery_fee'])}',
      'Desconto: ${_money(rental['discount'])}',
      'Sinal (${signalPercentage.toStringAsFixed(2).replaceAll('.', ',')}%): ${_money(signalAmount)}',
      'Saldo (${balancePercentage.toStringAsFixed(2).replaceAll('.', ',')}%): ${_money(balanceAmount)}',
      'Total: ${_money(rental['total_amount'])}',
      '',
      'ITENS',
      ...items.map((item) => '${item['quantity'] ?? 1}x ${item['name'] ?? 'Item'} · ${_money(item['subtotal'])}'),
      '',
      if (snapshot['template_version'] == 2 || snapshot['template_version'] == 3) ...[
        'CLÁUSULA 1ª – DO OBJETO',
        'A LOCADORA disponibilizará os brinquedos, equipamentos e serviços descritos neste contrato para utilização no evento e período indicados.',
        '',
        'CLÁUSULA 2ª – DA DATA E DO LOCAL DO EVENTO',
        'A locação observará a data, os horários e o endereço informados. Alterações dependerão de comunicação prévia e confirmação entre as partes.',
        '',
        'CLÁUSULA 3ª – DO VALOR E DA FORMA DE PAGAMENTO',
        'O valor e sua composição estão discriminados neste contrato. Sinal, saldo, vencimentos e meios de pagamento seguirão o registro da locação ou o acordo escrito entre as partes.',
        '',
        'CLÁUSULA 4ª – DA ENTREGA, MONTAGEM E UTILIZAÇÃO',
        'A LOCADORA realizará entrega, montagem e retirada quando contratadas. O LOCATÁRIO deverá disponibilizar espaço adequado e seguro, informar restrições de acesso e observar as orientações de segurança. Equipamentos com operação específica deverão ser manuseados por pessoa orientada e autorizada; brinquedos deverão contar com supervisão de adulto responsável.',
        '',
        'CLÁUSULA 5ª – DAS RESPONSABILIDADES',
        'A LOCADORA disponibilizará os itens em condições adequadas e orientará sobre o uso seguro. O LOCATÁRIO deverá zelar pelos equipamentos e comunicar falhas, acidentes ou danos. Danos por uso inadequado poderão ser apurados mediante demonstração dos prejuízos, respeitada a legislação aplicável. Desgaste natural e defeitos não causados pelo LOCATÁRIO não serão atribuídos a ele.',
        '',
        'CLÁUSULA 6ª – DO CANCELAMENTO E DA ALTERAÇÃO DA DATA',
        'Cancelamentos e alterações deverão ser comunicados assim que possível. As partes buscarão solução de comum acordo, considerando antecedência, custos efetivamente realizados e possibilidade de remarcação, respeitada a legislação aplicável e os direitos do consumidor.',
        '',
        'CLÁUSULA 7ª – DAS DISPOSIÇÕES GERAIS',
        'Alterações deverão ser acordadas, preferencialmente por escrito. Este instrumento registra as condições da locação e produz efeitos após a aceitação das partes.',
        '',
        'CLÁUSULA 8ª – DA ASSINATURA',
        'A assinatura poderá ser física ou eletrônica, desde que seja possível identificar os signatários e preservar a integridade do documento. Cada parte deverá receber uma cópia do contrato assinado.',
      ] else ...[
        'CONDIÇÕES',
        snapshot['terms']?.toString() ?? 'Condições não informadas.',
      ],
      if ((snapshot['terms']?.toString() ?? '').trim().isNotEmpty) ...[
        '',
        'CONDIÇÕES ADICIONAIS ACORDADAS',
        snapshot['terms'].toString(),
      ],
      '',
      'Situação: $status',
      if (contract['signer_name'] != null) 'Assinado por: ${contract['signer_name']}',
      if (contract['signed_at'] != null) 'Data da assinatura: ${_date(contract['signed_at'])}',
      if (contract['signature_svg'] != null) 'Assinatura eletrônica do cliente: registrada no sistema.',
      '',
      'LOCADORA – ${company['legal_name']?.toString() ?? company['name']?.toString() ?? _companyName} (${company['name']?.toString() ?? _companyName})',
      'Assinatura: __________________________________',
      '',
      'LOCATÁRIO – ${customer['name']?.toString() ?? 'Cliente'}',
      'Assinatura: __________________________________',
      '',
      'TESTEMUNHA 1 – Nome: __________________ CPF: __________________',
      'TESTEMUNHA 2 – Nome: __________________ CPF: __________________',
    ];
    final content = lines.join('\n');
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text('Contrato #${contract['contract_number']}'),
        content: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SelectableText(content, style: const TextStyle(height: 1.5)),
              if (contract['signature_svg'] != null) ...[
                const SizedBox(height: 12),
                const Text('ASSINATURA ELETRÔNICA DO CLIENTE', style: TextStyle(fontWeight: FontWeight.bold)),
                SizedBox(height: 100, width: double.infinity, child: CustomPaint(painter: _ContractSignaturePainter(contract['signature_svg'].toString()))),
              ],
            ]),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Fechar'),
          ),
          FilledButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: content));
              if (dialogContext.mounted) Navigator.pop(dialogContext);
              if (mounted) ScaffoldMessenger.of(this.context).showSnackBar(
                const SnackBar(content: Text('Dados do contrato copiados.')),
              );
            },
            icon: const Icon(Icons.copy),
            label: const Text('Copiar'),
          ),
        ],
      ),
    );
  }

  String _contractStatus(Map<String, dynamic> contract) {
    final expiry = DateTime.tryParse(contract['token_expires_at']?.toString() ?? '');
    if (expiry != null && expiry.isBefore(DateTime.now().toUtc()) &&
        ['sent', 'viewed'].contains(contract['status'])) return 'expired';
    return contract['status']?.toString() ?? '';
  }

  String _status(String value) => switch (value) {
    'draft' => 'Rascunho',
    'sent' => 'Enviado',
    'viewed' => 'Visualizado',
    'signed' => 'Assinado',
    'cancelled' => 'Cancelado',
    'expired' => 'Expirado',
    _ => value,
  };

  List<Map<String, dynamic>> get _filteredContracts {
    final query = _searchController.text.trim().toLowerCase();
    return _contracts.where((contract) {
      final snapshot = Map<String, dynamic>.from(contract['contract_snapshot'] ?? {});
      final customer = Map<String, dynamic>.from(snapshot['customer'] ?? {});
      final name = customer['name']?.toString().toLowerCase() ?? '';
      final number = contract['contract_number']?.toString() ?? '';
      final status = _contractStatus(contract);
      final matchesQuery = query.isEmpty || name.contains(query) || number.contains(query);
      final matchesStatus = _statusFilter == 'all' || status == _statusFilter;
      return matchesQuery && matchesStatus;
    }).toList();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(appText('Contratos')),
      actions: [IconButton(tooltip: 'Atualizar', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh))],
    ),
    body: _loading
        ? const Center(child: CircularProgressIndicator())
        : _error != null && _contracts.isEmpty
            ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_error!, textAlign: TextAlign.center),
                const SizedBox(height: 12),
                FilledButton(onPressed: _load, child: const Text('Tentar novamente')),
              ])))
            : RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Row(children: [Expanded(child: Text('Criar contrato a partir de uma locação', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold))), IconButton(tooltip: 'Editar dados da empresa', onPressed: _editCompanyDetails, icon: const Icon(Icons.business_outlined))]),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: _selectedRentalId,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Selecione uma locação', border: OutlineInputBorder()),
                      items: _rentals.map((r) {
                        final customer = _customers[r['customer_id']?.toString()]?['name'] ?? 'Cliente';
                        return DropdownMenuItem(value: r['id'].toString(), child: Text('#${r['rental_number']} · $customer · ${_date(r['start_date'])}', overflow: TextOverflow.ellipsis));
                      }).toList(),
                      onChanged: _saving ? null : (v) => setState(() => _selectedRentalId = v),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _termsController,
                      minLines: 3,
                      maxLines: 6,
                      maxLength: 5000,
                      onChanged: (_) => setState(() => _page = 0),
                      decoration: const InputDecoration(
                        labelText: 'Condições adicionais (opcional)',
                        hintText: 'Inclua condições específicas combinadas com o cliente, se houver.',
                        border: OutlineInputBorder(),
                        helperText: 'O contrato já inclui cláusulas gerais. Use este campo apenas para condições específicas.',
                      ),
                    ),
                    const SizedBox(height: 8),
                    FilledButton.icon(
                      onPressed: _saving || _selectedRentalId == null ? null : _createDraft,
                      icon: const Icon(Icons.description_outlined),
                      label: Text(_saving ? 'Salvando...' : 'Criar rascunho'),
                    ),
                    if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                    if (_notice != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_notice!, style: TextStyle(color: Theme.of(context).colorScheme.primary))),
                    const SizedBox(height: 20),
                    Text('Contratos da empresa', style: Theme.of(context).textTheme.titleLarge),
                    const SizedBox(height: 8),
                    if (_contracts.isNotEmpty) ...[
                      TextField(
                        controller: _searchController,
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(
                          prefixIcon: Icon(Icons.search),
                          hintText: 'Buscar por cliente ou número',
                          border: OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                      const SizedBox(height: 8),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Padding(padding: const EdgeInsets.only(bottom: 10), child: Row(children: [
                          for (final filter in const [
                            ('all', 'Todos'),
                            ('draft', 'Rascunhos'),
                            ('sent', 'Enviados'),
                            ('viewed', 'Visualizados'),
                            ('signed', 'Assinados'),
                            ('expired', 'Expirados'),
                            ('cancelled', 'Cancelados'),
                          ])
                            Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: ChoiceChip(
                                label: Text(filter.$2),
                                selected: _statusFilter == filter.$1,
                                onSelected: (_) => setState(() { _statusFilter = filter.$1; _page = 0; }),
                              ),
                            ),
                        ])),
                      ),
                    ],
                    if (_contracts.isEmpty)
                      const Padding(padding: EdgeInsets.symmetric(vertical: 40), child: Center(child: Text('Nenhum contrato criado.')))
                    else if (_filteredContracts.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 28),
                        child: Center(child: Text('Nenhum contrato corresponde à busca ou ao filtro.')),
                      )
                    else
                      ..._filteredContracts.skip(_page * 6).take(6).map((contract) {
                        final snapshot = Map<String, dynamic>.from(contract['contract_snapshot'] ?? {});
                        final customer = Map<String, dynamic>.from(snapshot['customer'] ?? {});
                        final rental = Map<String, dynamic>.from(snapshot['rental'] ?? {});
                        final canSend = contract['status'] != 'signed' && contract['status'] != 'cancelled';
                        return Card(
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Row(children: [
                                Expanded(child: Text('Contrato #${contract['contract_number']} · ${customer['name'] ?? 'Cliente'}', style: const TextStyle(fontWeight: FontWeight.bold))),
                                Text(_contractStatus(contract) == 'expired' ? 'Link expirado' : _status(contract['status'].toString()), style: Theme.of(context).textTheme.labelMedium),
                              ]),
                              const SizedBox(height: 5),
                              Text('Locação em ${_date(rental['start_date'])} · ${_money(rental['total_amount'])}', style: Theme.of(context).textTheme.bodySmall),
                              if (contract['status'] == 'signed')
                                Padding(padding: const EdgeInsets.only(top: 6), child: Text('Assinado por ${contract['signer_name'] ?? 'cliente'}', style: const TextStyle(color: Colors.green))),
                              if (contract['status'] == 'signed' && _isAdmin)
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: TextButton.icon(
                                    onPressed: _pdfDownloadingId == null ? () => _downloadSignedPdf(contract) : null,
                                    icon: _pdfDownloadingId == contract['id']
                                        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                        : const Icon(Icons.picture_as_pdf_outlined),
                                    label: Text(_pdfDownloadingId == contract['id'] ? 'Preparando PDF...' : (contract['signed_pdf_path'] == null ? 'Recuperar PDF assinado' : 'Baixar PDF assinado')),
                                  ),
                                ),
                              Wrap(alignment: WrapAlignment.end, spacing: 4, children: [
                                TextButton.icon(
                                  onPressed: () => _showContractDetails(contract),
                                  icon: const Icon(Icons.visibility_outlined),
                                  label: const Text('Visualizar contrato'),
                                ),
                                if (contract['status'] != 'signed')
                                  TextButton.icon(
                                    onPressed: () => _editContract(contract),
                                    icon: const Icon(Icons.edit_outlined),
                                    label: const Text('Editar'),
                                  ),
                                if (contract['status'] != 'signed')
                                  TextButton.icon(
                                    onPressed: () => _deleteContract(contract),
                                    icon: const Icon(Icons.delete_outline, color: Colors.red),
                                    label: const Text('Excluir', style: TextStyle(color: Colors.red)),
                                  ),
                              ]),
                              if (canSend)
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: TextButton.icon(
                                    onPressed: _saving ? null : () => _generateLink(contract),
                                    icon: const Icon(Icons.link),
                                    label: Text(contract['status'] == 'draft' ? 'Gerar link de assinatura' : 'Gerar novo link'),
                                  ),
                                ),
                            ]),
                          ),
                        );
                      }),
                    PaginationControls(totalCount: _filteredContracts.length, page: _page, pageSize: 6, onPageChanged: (value) => setState(() => _page = value)),
                  ],
                ),
              ),
  );
}
