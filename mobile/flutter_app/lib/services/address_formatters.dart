import 'package:dio/dio.dart';
import 'package:flutter/services.dart';

String onlyCpfDigits(String value) {
  final digits = value.replaceAll(RegExp(r'\D'), '');
  return digits.length > 11 ? digits.substring(0, 11) : digits;
}

String formatBrazilCpf(String value) {
  final digits = onlyCpfDigits(value);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return '${digits.substring(0, 3)}.${digits.substring(3)}';
  if (digits.length <= 9) return '${digits.substring(0, 3)}.${digits.substring(3, 6)}.${digits.substring(6)}';
  return '${digits.substring(0, 3)}.${digits.substring(3, 6)}.${digits.substring(6, 9)}-${digits.substring(9)}';
}

class BrazilCpfInputFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final formatted = formatBrazilCpf(newValue.text);
    return TextEditingValue(text: formatted, selection: TextSelection.collapsed(offset: formatted.length));
  }
}

String onlyPhoneDigits(String value) {
  final digits = value.replaceAll(RegExp(r'\D'), '');
  final national = (digits.length == 12 || digits.length == 13) && digits.startsWith('55')
      ? digits.substring(2)
      : digits;
  return national.length > 11 ? national.substring(0, 11) : national;
}

String formatBrazilPhone(String value) {
  final digits = onlyPhoneDigits(value);
  if (digits.isEmpty) return '';
  if (digits.length <= 2) return '($digits';
  final ddd = digits.substring(0, 2);
  final number = digits.substring(2);
  if (digits.length <= 10) {
    if (number.length <= 4) return '($ddd) $number';
    return '($ddd) ${number.substring(0, 4)}-${number.substring(4)}';
  }
  if (number.length <= 5) return '($ddd) $number';
  return '($ddd) ${number.substring(0, 5)}-${number.substring(5)}';
}

class BrazilPhoneInputFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final formatted = formatBrazilPhone(newValue.text);
    return TextEditingValue(text: formatted, selection: TextSelection.collapsed(offset: formatted.length));
  }
}

class CepInputFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    final value = digits.length > 5 ? '${digits.substring(0, 5)}-${digits.substring(5, digits.length > 8 ? 8 : digits.length)}' : digits;
    return TextEditingValue(text: value, selection: TextSelection.collapsed(offset: value.length));
  }
}

Future<Map<String, String>?> lookupBrazilCep(String value) async {
  final cep = value.replaceAll(RegExp(r'\D'), '');
  if (cep.length != 8) return null;
  final response = await Dio().get('https://brasilapi.com.br/api/cep/v1/$cep',
      options: Options(headers: {'Accept': 'application/json'}, receiveTimeout: const Duration(seconds: 12), validateStatus: (status) => status != null && status < 500));
  if (response.statusCode == 400 || response.statusCode == 404) return null;
  if (response.statusCode == null || response.statusCode! >= 500) throw Exception('CEP lookup failed');
  final data = Map<String, dynamic>.from(response.data as Map);
  return {
    'street': (data['street'] ?? '').toString(),
    'neighborhood': (data['neighborhood'] ?? '').toString(),
    'city': (data['city'] ?? '').toString(),
    'state': (data['state'] ?? '').toString().toUpperCase(),
  };
}
