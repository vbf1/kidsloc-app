import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kidsloc_app/services/address_formatters.dart';

void main() {
  group('CPF formatting', () {
    test('keeps only the first eleven digits', () {
      expect(onlyCpfDigits('123.456.789-01'), '12345678901');
      expect(onlyCpfDigits('123456789012345'), '12345678901');
    });

    test('formats complete and partial CPF values', () {
      expect(formatBrazilCpf('123'), '123');
      expect(formatBrazilCpf('1234'), '123.4');
      expect(formatBrazilCpf('1234567'), '123.456.7');
      expect(formatBrazilCpf('123456789'), '123.456.789');
      expect(formatBrazilCpf('12345678901'), '123.456.789-01');
    });

    test('CPF input formatter places the cursor at the end', () {
      const formatter = BrazilCpfInputFormatter();
      final value = formatter.formatEditUpdate(
        const TextEditingValue(text: ''),
        const TextEditingValue(text: '12345678901'),
      );
      expect(value.text, '123.456.789-01');
      expect(value.selection, const TextSelection.collapsed(offset: 14));
    });
  });

  group('Phone formatting', () {
    test('removes the Brazil country code only when it is present', () {
      expect(onlyPhoneDigits('+55 (31) 99999-0000'), '31999990000');
      expect(onlyPhoneDigits('(31) 3333-4444'), '3133334444');
      expect(onlyPhoneDigits('319999900001234'), '31999990000');
      expect(onlyPhoneDigits('+55 31 99999 0000 123'), '31999990000');
    });

    test('formats mobile and landline numbers', () {
      expect(formatBrazilPhone('31999990000'), '(31) 99999-0000');
      expect(formatBrazilPhone('3133334444'), '(31) 3333-4444');
      expect(formatBrazilPhone(''), '');
    });

    test('formats partial phone values without throwing', () {
      expect(formatBrazilPhone('3'), '(3');
      expect(formatBrazilPhone('31'), '(31');
      expect(formatBrazilPhone('319'), '(31) 9');
    });

    test('phone input formatter places the cursor at the end', () {
      const formatter = BrazilPhoneInputFormatter();
      final value = formatter.formatEditUpdate(
        const TextEditingValue(text: ''),
        const TextEditingValue(text: '31999990000'),
      );
      expect(value.text, '(31) 99999-0000');
      expect(value.selection, const TextSelection.collapsed(offset: 15));
    });
  });

  group('CEP formatting', () {
    test('formats CEP and limits the value to eight digits', () {
      const formatter = CepInputFormatter();
      final value = formatter.formatEditUpdate(
        const TextEditingValue(text: ''),
        const TextEditingValue(text: '3012345699'),
      );
      expect(value.text, '30123-456');
      expect(value.selection, const TextSelection.collapsed(offset: 9));
    });

    test('formats partial CEP values', () {
      const formatter = CepInputFormatter();
      final value = formatter.formatEditUpdate(
        const TextEditingValue(text: ''),
        const TextEditingValue(text: '30123'),
      );
      expect(value.text, '30123');
    });
  });
}
