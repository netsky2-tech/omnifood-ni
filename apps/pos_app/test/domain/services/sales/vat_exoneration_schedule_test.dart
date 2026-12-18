import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/services/sales/vat_exoneration_schedule.dart';

void main() {
  group('VatExonerationSchedule (#1042)', () {
    // Semana Santa 2027 in America/Managua (UTC-6):
    // 2027-03-24 00:00:00-06:00 = 2027-03-24T06:00:00Z
    // 2027-03-29 00:00:00-06:00 = 2027-03-29T06:00:00Z (exclusive end for 2027-03-28)
    final semanaSanta = VatExonerationCampaign(
      id: 'camp-ss-2027',
      acuerdoMinisterial: 'Acuerdo Interinstitucional MHCP-INTUR-DGI 01-2027',
      startsAt: DateTime.utc(2027, 3, 24, 6, 0, 0),
      endsAt: DateTime.utc(2027, 3, 29, 6, 0, 0),
    );

    final fiestasPatrias = VatExonerationCampaign(
      id: 'camp-fp-2027',
      acuerdoMinisterial: 'Acuerdo Interinstitucional MHCP-INTUR-DGI 02-2027',
      startsAt: DateTime.utc(2027, 9, 14, 6, 0, 0),
      endsAt: DateTime.utc(2027, 9, 16, 6, 0, 0),
    );

    test('evaluates half-open [startsAt, endsAt) boundaries in America/Managua', () {
      // 1 ms before start -> inactive
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 24, 5, 59, 59, 999),
          [semanaSanta],
        ),
        isNull,
      );

      // Exact start (00:00:00 Managua) -> active
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 24, 6, 0, 0),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );

      // Mid-window -> active
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 26, 18, 0, 0),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );

      // 1 ms before exclusive end (23:59:59.999 Managua on 2027-03-28) -> active
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 29, 5, 59, 59, 999),
          [semanaSanta],
        ),
        equals(semanaSanta),
      );

      // Exact exclusive end (00:00:00 Managua on 2027-03-29) -> inactive
      expect(
        VatExonerationSchedule.activeAt(
          DateTime.utc(2027, 3, 29, 6, 0, 0),
          [semanaSanta],
        ),
        isNull,
      );
    });

    test('returns earliest upcoming campaign and formats Managua dd/MM dates', () {
      final nowBefore = DateTime.utc(2027, 3, 1, 12, 0, 0);
      final upcoming = VatExonerationSchedule.nextUpcomingAt(
        nowBefore,
        [fiestasPatrias, semanaSanta],
      );
      expect(upcoming?.id, equals('camp-ss-2027'));

      expect(
        VatExonerationSchedule.formatManaguaDdMm(semanaSanta.startsAt),
        equals('24/03'),
      );
      expect(
        VatExonerationSchedule.formatManaguaInclusiveEndDdMm(semanaSanta.endsAt),
        equals('28/03'),
      );
    });

    test('handles malformed or empty JSON safely', () {
      expect(VatExonerationCampaign.parseListFromJson(null), isEmpty);
      expect(VatExonerationCampaign.parseListFromJson(''), isEmpty);
      expect(VatExonerationCampaign.parseListFromJson('not-json'), isEmpty);
      expect(
        VatExonerationCampaign.parseListFromJson('[{"id":"","acuerdoMinisterial":""}]'),
        isEmpty,
      );
    });
  });
}
