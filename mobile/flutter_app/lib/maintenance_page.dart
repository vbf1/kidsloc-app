import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'services/company_realtime.dart';

class MaintenancePage extends StatefulWidget {
  const MaintenancePage({super.key, required this.companyId});
  final String companyId;

  @override
  State<MaintenancePage> createState() => _MaintenancePageState();
}

class _MaintenancePageState extends State<MaintenancePage> {
  final _description = TextEditingController();
  final _cost = TextEditingController(text: '0');
  final _notes = TextEditingController();
  DateTime _startedAt = DateUtils.dateOnly(DateTime.now());
  String? _productId;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _notice;
  List<Map<String, dynamic>> _products = [];
  List<Map<String, dynamic>> _records = [];
  CompanyRealtimeSubscription? _realtime;

  String _dateKey(DateTime value) =>
      '${value.year.toString().padLeft(4, '0')}-${value.month.toString().padLeft(2, '0')}-${value.day.toString().padLeft(2, '0')}';

  String _dateLabel(dynamic value) {
    final date = DateTime.parse(value.toString().split('T').first);
    return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
  }

  @override
  void initState() {
    super.initState();
    _load();
    _realtime = CompanyRealtimeSubscription.listen(
      client: Supabase.instance.client,
      companyId: widget.companyId,
      channelName: 'kidsloc-mobile-maintenance-${widget.companyId}',
      tables: const ['maintenance_records', 'products'],
      onChange: () { if (mounted) _load(showLoading: false); },
    );
  }

  @override
  void dispose() {
    _realtime?.dispose();
    _description.dispose();
    _cost.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _load({bool showLoading = true}) async {
    if (showLoading) setState(() { _loading = true; _error = null; });
    try {
      final client = Supabase.instance.client;
      final values = await Future.wait([
        client.from('products').select('id,name').eq('company_id', widget.companyId)
            .eq('active', true).inFilter('item_type', ['toy', 'machine'])
            .order('name').order('id'),
        client.from('maintenance_records')
            .select('id,product_id,status,description,started_at,completed_at,cost,notes,products!maintenance_records_company_product_fkey(name)')
            .eq('company_id', widget.companyId).order('started_at', ascending: false)
            .order('created_at', ascending: false),
      ]);
      if (!mounted) return;
      final products = List<Map<String, dynamic>>.from(values[0]);
      setState(() {
        _products = products;
        _records = List<Map<String, dynamic>>.from(values[1]);
        if (_productId == null || !products.any((p) => p['id'] == _productId)) {
          _productId = products.isEmpty ? null : products.first['id'].toString();
        }
        _loading = false;
      });
    } on PostgrestException catch (e) {
      if (mounted) setState(() { _error = e.message; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = 'Não foi possível carregar as manutenções.'; _loading = false; });
    }
  }

  Future<void> _chooseDate() async {
    final selected = await showDatePicker(
      context: context,
      initialDate: _startedAt,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
      helpText: 'Data de início da manutenção',
    );
    if (selected != null && mounted) setState(() => _startedAt = DateUtils.dateOnly(selected));
  }

  Future<void> _save() async {
    final description = _description.text.trim();
    final cost = double.tryParse(_cost.text.trim().replaceAll(',', '.'));
    if (_productId == null) {
      setState(() => _error = 'Cadastre um brinquedo ou equipamento ativo primeiro.');
      return;
    }
    if (description.isEmpty) {
      setState(() => _error = 'Informe o motivo da manutenção.');
      return;
    }
    if (cost == null || cost < 0) {
      setState(() => _error = 'Informe um custo válido, igual ou maior que zero.');
      return;
    }
    setState(() { _saving = true; _error = null; _notice = null; });
    try {
      await Supabase.instance.client.from('maintenance_records').insert({
        'company_id': widget.companyId,
        'product_id': _productId,
        'status': 'open',
        'description': description,
        'started_at': _dateKey(_startedAt),
        'cost': cost,
        'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim(),
      });
      if (!mounted) return;
      _description.clear();
      _cost.text = '0';
      _notes.clear();
      setState(() => _notice = 'Manutenção registrada.');
      await _load(showLoading: false);
    } on PostgrestException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Não foi possível registrar a manutenção.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _complete(Map<String, dynamic> record) async {
    if (!['open', 'in_progress'].contains(record['status'])) return;
    setState(() { _error = null; _notice = null; });
    try {
      await Supabase.instance.client.from('maintenance_records').update({
        'status': 'completed',
        'completed_at': _dateKey(DateTime.now()),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      }).eq('id', record['id']).eq('company_id', widget.companyId)
        .inFilter('status', ['open', 'in_progress']);
      if (!mounted) return;
      setState(() => _notice = 'Manutenção concluída.');
      await _load(showLoading: false);
    } on PostgrestException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Não foi possível concluir a manutenção.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final active = _records.where((r) => ['open', 'in_progress'].contains(r['status'])).toList();
    final completed = _records.where((r) => r['status'] == 'completed').toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Manutenção'), actions: [
        IconButton(tooltip: 'Atualizar', onPressed: _loading ? null : () => _load(), icon: const Icon(Icons.refresh)),
      ]),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (_error != null) _message(_error!, isError: true),
                  if (_notice != null) _message(_notice!),
                  Card(child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('Registrar manutenção', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
                      const SizedBox(height: 14),
                      DropdownButtonFormField<String>(
                        value: _productId,
                        isExpanded: true,
                        decoration: const InputDecoration(labelText: 'Brinquedo ou equipamento'),
                        items: _products.map((p) => DropdownMenuItem(
                          value: p['id'].toString(),
                          child: Text(p['name']?.toString() ?? 'Equipamento', overflow: TextOverflow.ellipsis),
                        )).toList(),
                        onChanged: (value) => setState(() => _productId = value),
                      ),
                      const SizedBox(height: 12),
                      TextField(controller: _description, maxLength: 500, decoration: const InputDecoration(labelText: 'Motivo / descrição')),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: _chooseDate,
                        icon: const Icon(Icons.calendar_month_outlined),
                        label: Text('Início: ${_dateLabel(_dateKey(_startedAt))}'),
                      ),
                      const SizedBox(height: 12),
                      TextField(controller: _cost, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Custo (R\$)', prefixText: 'R\$ ')),
                      const SizedBox(height: 12),
                      TextField(controller: _notes, maxLines: 3, maxLength: 2000, decoration: const InputDecoration(labelText: 'Observações (opcional)')),
                      const SizedBox(height: 8),
                      SizedBox(width: double.infinity, child: FilledButton.icon(
                        onPressed: _saving || _products.isEmpty ? null : _save,
                        icon: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.build_outlined),
                        label: Text(_saving ? 'Salvando...' : 'Registrar manutenção'),
                      )),
                      if (_products.isEmpty) const Padding(
                        padding: EdgeInsets.only(top: 10),
                        child: Text('Nenhum brinquedo ou equipamento ativo disponível.', style: TextStyle(color: Colors.orange)),
                      ),
                    ]),
                  )),
                  const SizedBox(height: 20),
                  _sectionTitle('Em aberto / em andamento', active.length),
                  if (active.isEmpty) const _EmptyState(text: 'Nenhuma manutenção ativa.'),
                  ...active.map((record) => _recordCard(record, isActive: true)),
                  const SizedBox(height: 16),
                  _sectionTitle('Concluídas', completed.length),
                  if (completed.isEmpty) const _EmptyState(text: 'Nenhuma manutenção concluída.'),
                  ...completed.map((record) => _recordCard(record, isActive: false)),
                  const SizedBox(height: 12),
                  const Text('A agenda indica equipamentos com manutenção ativa. O bloqueio definitivo ao salvar uma locação depende da migração de banco ainda não aplicada em produção.', style: TextStyle(fontSize: 12, color: Colors.orange)),
                ],
              ),
            ),
    );
  }

  Widget _sectionTitle(String title, int count) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Row(children: [
      Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold))),
      Chip(label: Text('$count')),
    ]),
  );

  String _productName(Map<String, dynamic> record) {
    final product = record['products'];
    if (product is Map && product['name'] != null) return product['name'].toString();
    for (final item in _products) {
      if (item['id'] == record['product_id']) return item['name']?.toString() ?? 'Equipamento';
    }
    return 'Equipamento';
  }

  Widget _recordCard(Map<String, dynamic> record, {required bool isActive}) {
    final name = _productName(record);
    final cost = (record['cost'] as num?)?.toDouble() ?? 0;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(name, style: const TextStyle(fontWeight: FontWeight.bold))),
            const SizedBox(width: 8),
            Chip(label: Text(record['status'] == 'open' ? 'Aguardando' : record['status'] == 'in_progress' ? 'Em manutenção' : 'Concluída')),
          ]),
          Text('Início: ${_dateLabel(record['started_at'])}  •  Custo: ${cost.toStringAsFixed(2).replaceAll('.', ',')}'),
          const SizedBox(height: 8),
          Text(record['description']?.toString() ?? ''),
          if ((record['notes']?.toString() ?? '').isNotEmpty) Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(record['notes'].toString(), style: Theme.of(context).textTheme.bodySmall),
          ),
          if (record['completed_at'] != null) Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text('Concluída em ${_dateLabel(record['completed_at'])}', style: const TextStyle(color: Colors.green)),
          ),
          if (isActive) Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: () => _complete(record),
              icon: const Icon(Icons.check_circle_outline),
              label: const Text('Marcar como concluída'),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _message(String text, {bool isError = false}) => Container(
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: isError ? Theme.of(context).colorScheme.errorContainer : const Color(0xFFEAF7EE),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Text(text),
  );
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({required this.text});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: Text(text, style: Theme.of(context).textTheme.bodySmall),
  );
}
