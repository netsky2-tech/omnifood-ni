import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/services/sales/vat_exoneration_schedule.dart';

/// #1042 (T6, D3) — durable boundary contract for the pure window evaluator
/// and the JSON envelope parser that feeds it.
///
/// The window is the half-open interval `[startsAt, endsAt)` expressed in
/// UTC over `America/Managua` calendar days (fixed UTC-6, no DST):
/// a Semana Santa 2027 window of `2027-03-24 .. 2027-03-28` (Managua days)
/// maps to `2027-03-24T06:00:00Z` .. `2027-03-29T06:00:00Z` — start
/// INCLUSIVE, end EXCLUSIVE.
void main() {
  group('VatExonerationSchedule.activeAt — Managua window boundaries', () {
    final semanaSanta = VatExonerationCampaign(
      id: 'camp-ss-2027',
      acuerdoMinisterial: 'Acuerdo Interinstitucional MHCP-INTUR-DGI 01-2027',
      startsAt: DateTime.utc(2027, 3, 24, 6, 0, 0),
      endsAt: DateTime.utc(2027, 3, 29, 6, 0, 0),
    );

    test('1 ms before start (05:59:59.999Z) is OUTSIDE the window', () {
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 24, 5, 59, 59, 999),
          [semanaSanta],
        ),
        isNull,
      );
    });

    test('exact start (06:00:00Z = 00:00 Managua 2027-03-24) is INSIDE', () {
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 24, 6, 0, 0),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );
    });

    test('mid-window (Managua 2027-03-26) is INSIDE', () {
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 26, 18, 0, 0),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );
    });

    test('1 ms before exclusive end (2027-03-29T05:59:59.999Z) is INSIDE', () {
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 29, 5, 59, 59, 999),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );
    });

    test('exact end (06:00:00Z = 00:00 Managua 2027-03-29) is OUTSIDE', () {
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 29, 6, 0, 0),
          [semanaSanta],
        ),
        isNull,
      );
    });

    test('UTC-6 mapping: an instant interpreted as the previous Managua day '
        'stays outside', () {
      // 2027-03-24T05:00:00Z = 2027-03-23 23:00 Managua — before the window.
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 24, 5, 0, 0),
          [semanaSanta],
        ),
        isNull,
      );
    });
  });

  group('VatExonerationCampaign envelope parsing (#1042 T6)', () {
    test('malformed, blank and inverted campaign entries are DROPPED', () {
      final parsed = VatExonerationCampaign.tryParseEnvelopeList([
        // Malformed: not even an object.
        'not-a-campaign',
        // Blank ids/acuerdo are dropped.
        <String, dynamic>{'id': '', 'acuerdoMinisterial': 'Acuerdo X'},
        <String, dynamic>{'id': 'camp-1', 'acuerdoMinisterial': '   '},
        // Inverted window (endsAt <= startsAt) is dropped.
        <String, dynamic>{
          'id': 'camp-inverted',
          'acuerdoMinisterial': 'Acuerdo Invertido',
          'startsAt': '2027-03-29T06:00:00.000Z',
          'endsAt': '2027-03-24T06:00:00.000Z',
        },
        // Zero-length window is dropped.
        <String, dynamic>{
          'id': 'camp-zero',
          'acuerdoMinisterial': 'Acuerdo Cero',
          'startsAt': '2027-03-24T06:00:00.000Z',
          'endsAt': '2027-03-24T06:00:00.000Z',
        },
        // Unparseable timestamps are dropped.
        <String, dynamic>{
          'id': 'camp-garbage',
          'acuerdoMinisterial': 'Acuerdo Basura',
          'startsAt': 'not-a-date',
          'endsAt': '2027-03-29T06:00:00.000Z',
        },
        // A valid campaign survives.
        <String, dynamic>{
          'id': 'camp-valid',
          'acuerdoMinisterial': 'Acuerdo Válido',
          'startsAt': '2027-03-24T06:00:00.000Z',
          'endsAt': '2027-03-29T06:00:00.000Z',
        },
      ]);

      expect(parsed, hasLength(1));
      expect(parsed.single.id, 'camp-valid');
      expect(parsed.single.acuerdoMinisterial, 'Acuerdo Válido');
    });

    test('an empty or malformed envelope yields an empty list, never a throw',
        () {
      expect(VatExonerationCampaign.tryParseEnvelopeList(null), isEmpty);
      expect(VatExonerationCampaign.tryParseEnvelopeList(<dynamic>[]), isEmpty);
      expect(VatExonerationCampaign.parseListFromJson(null), isEmpty);
      expect(VatExonerationCampaign.parseListFromJson('   '), isEmpty);
      expect(VatExonerationCampaign.parseListFromJson('not-json'), isEmpty);
      expect(
        VatExonerationCampaign.parseListFromJson('{"id":"oops"'),
        isEmpty,
      );
    });

    test('the parsed list is sorted by startsAt ASC (id tiebreak), never by '
        'arrival order', () {
      final sorted = VatExonerationCampaign.tryParseEnvelopeList([
        <String, dynamic>{
          'id': 'camp-late',
          'acuerdoMinisterial': 'Acuerdo Tardío',
          'startsAt': '2027-09-14T06:00:00.000Z',
          'endsAt': '2027-09-16T06:00:00.000Z',
        },
        <String, dynamic>{
          'id': 'camp-early',
          'acuerdoMinisterial': 'Acuerdo Temprano',
          'startsAt': '2027-03-24T06:00:00.000Z',
          'endsAt': '2027-03-29T06:00:00.000Z',
        },
        <String, dynamic>{
          'id': 'camp-mid',
          'acuerdoMinisterial': 'Acuerdo Medio',
          'startsAt': '2027-05-01T06:00:00.000Z',
          'endsAt': '2027-05-05T06:00:00.000Z',
        },
      ]);

      expect(
        sorted.map((c) => c.id).toList(),
        ['camp-early', 'camp-mid', 'camp-late'],
      );
    });
  });
}
