import 'dart:convert';

/// Scheduled temporary VAT exoneration campaign (MHCP–INTUR–DGI, #1042).
///
/// Window semantics: half-open interval `[startsAt, endsAt)` in UTC, where
/// dashboard calendar days are normalized in `America/Managua` (UTC-6, no DST).
class VatExonerationCampaign {
  const VatExonerationCampaign({
    required this.id,
    required this.acuerdoMinisterial,
    required this.startsAt,
    required this.endsAt,
  });

  final String id;
  final String acuerdoMinisterial;
  final DateTime startsAt;
  final DateTime endsAt;

  Map<String, dynamic> toJson() => <String, dynamic>{
        'id': id,
        'acuerdoMinisterial': acuerdoMinisterial,
        'startsAt': startsAt.toUtc().toIso8601String(),
        'endsAt': endsAt.toUtc().toIso8601String(),
      };

  static VatExonerationCampaign? tryFromJson(dynamic raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString().trim() ?? '';
    final acuerdo = raw['acuerdoMinisterial']?.toString().trim() ?? '';
    final rawStarts = raw['startsAt']?.toString().trim() ?? '';
    final rawEnds = raw['endsAt']?.toString().trim() ?? '';
    if (id.isEmpty || acuerdo.isEmpty || rawStarts.isEmpty || rawEnds.isEmpty) {
      return null;
    }
    final startsAt = DateTime.tryParse(rawStarts)?.toUtc();
    final endsAt = DateTime.tryParse(rawEnds)?.toUtc();
    if (startsAt == null || endsAt == null || !endsAt.isAfter(startsAt)) {
      return null;
    }
    return VatExonerationCampaign(
      id: id,
      acuerdoMinisterial: acuerdo,
      startsAt: startsAt,
      endsAt: endsAt,
    );
  }

  static List<VatExonerationCampaign> tryParseEnvelopeList(dynamic raw) {
    if (raw is! List) return const [];
    final parsed = <VatExonerationCampaign>[];
    for (final item in raw) {
      final campaign = tryFromJson(item);
      if (campaign != null) {
        parsed.add(campaign);
      }
    }
    parsed.sort((a, b) {
      final cmp = a.startsAt.compareTo(b.startsAt);
      return cmp != 0 ? cmp : a.id.compareTo(b.id);
    });
    return List<VatExonerationCampaign>.unmodifiable(parsed);
  }

  static List<VatExonerationCampaign> parseListFromJson(String? rawJson) {
    if (rawJson == null || rawJson.trim().isEmpty) {
      return const [];
    }
    try {
      final decoded = jsonDecode(rawJson);
      return tryParseEnvelopeList(decoded);
    } catch (_) {
      return const [];
    }
  }

  static String encodeList(List<VatExonerationCampaign> campaigns) {
    return jsonEncode(campaigns.map((c) => c.toJson()).toList());
  }
}

/// Pure, clock-independent evaluator for scheduled VAT exoneration windows.
class VatExonerationSchedule {
  const VatExonerationSchedule._();

  static const Duration managuaOffset = Duration(hours: 6);

  /// Returns the campaign active at [now] (`startsAt <= now < endsAt`), or null.
  static VatExonerationCampaign? activeAt(
    DateTime now,
    List<VatExonerationCampaign> campaigns,
  ) {
    final nowUtc = now.toUtc();
    for (final campaign in campaigns) {
      final start = campaign.startsAt.toUtc();
      final end = campaign.endsAt.toUtc();
      if (!nowUtc.isBefore(start) && nowUtc.isBefore(end)) {
        return campaign;
      }
    }
    return null;
  }

  /// Returns the earliest upcoming campaign (`startsAt > now`), or null.
  static VatExonerationCampaign? nextUpcomingAt(
    DateTime now,
    List<VatExonerationCampaign> campaigns,
  ) {
    final nowUtc = now.toUtc();
    VatExonerationCampaign? earliest;
    for (final campaign in campaigns) {
      final start = campaign.startsAt.toUtc();
      if (start.isAfter(nowUtc)) {
        if (earliest == null || start.isBefore(earliest.startsAt.toUtc())) {
          earliest = campaign;
        }
      }
    }
    return earliest;
  }

  /// Whether the tenant has any configured campaigns (disables manual toggle).
  static bool hasConfiguredCampaigns(List<VatExonerationCampaign> campaigns) =>
      campaigns.isNotEmpty;

  /// Formats a UTC instant as `dd/MM` in `America/Managua` (UTC-6).
  static String formatManaguaDdMm(DateTime utc) {
    final local = utc.toUtc().subtract(managuaOffset);
    final dd = local.day.toString().padLeft(2, '0');
    final mm = local.month.toString().padLeft(2, '0');
    return '$dd/$mm';
  }

  /// Formats an exclusive `endsAt` instant as inclusive `dd/MM` in Managua.
  static String formatManaguaInclusiveEndDdMm(DateTime endsAtUtc) {
    final inclusiveLocal = endsAtUtc
        .toUtc()
        .subtract(managuaOffset)
        .subtract(const Duration(milliseconds: 1));
    final dd = inclusiveLocal.day.toString().padLeft(2, '0');
    final mm = inclusiveLocal.month.toString().padLeft(2, '0');
    return '$dd/$mm';
  }
}
