import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/loyalty/loyalty_program.dart';
import 'package:pos_app/domain/services/sales/post_paid_feedback_service.dart';

/// Issue #954: the LEALTAD block printed on first issuance is persisted as a
/// JSON snapshot and decoded verbatim on reprint. The codec must round-trip
/// every field the renderer reads, and fail closed (null) on anything it
/// cannot read back faithfully — never guess a unit label or a balance.
void main() {
  group('PostPaidFeedback snapshot codec', () {
    final full = PostPaidFeedback(
      programs: [
        ProgramFeedback(
          programId: 'prog-1',
          programName: 'Puntos SOHO',
          programType: LoyaltyProgramType.spendPoints,
          unitsEarned: 120,
          unitsRedeemed: 30,
          newBalance: 320,
          unitsToNextReward: 80,
          rewardAvailable: false,
          rewardName: 'Café gratis',
          rewardRedeemed: true,
          redeemedRewardName: 'Café gratis',
        ),
        ProgramFeedback(
          programId: 'prog-2',
          programName: 'Sellos NHILOS',
          programType: LoyaltyProgramType.visitStamps,
          unitsEarned: 1,
          newBalance: 9,
          unitsToNextReward: 1,
          rewardAvailable: true,
          rewardName: 'Postre gratis',
        ),
      ],
    );

    test('round-trips every rendered field verbatim', () {
      final decoded = PostPaidFeedback.tryFromJsonString(full.toJsonString());
      expect(decoded, isNotNull);
      expect(decoded, equals(full));
      expect(decoded!.programs.first.unitsRedeemed, 30);
      expect(decoded.programs.first.redeemedRewardName, 'Café gratis');
      expect(decoded.programs.first.rewardRedeemed, isTrue);
      expect(decoded.programs.first.unitsToNextReward, 80);
      expect(decoded.programs.last.programType, LoyaltyProgramType.visitStamps);
      expect(decoded.programs.last.rewardAvailable, isTrue);
      expect(decoded.programs.last.rewardName, 'Postre gratis');
    });

    test('hasContent is preserved across the round trip', () {
      final empty = PostPaidFeedback(
        programs: [
          ProgramFeedback(
            programId: 'prog-1',
            programName: 'Puntos SOHO',
            programType: LoyaltyProgramType.spendPoints,
            unitsEarned: 0,
            newBalance: 320,
          ),
        ],
      );
      final decoded = PostPaidFeedback.tryFromJsonString(empty.toJsonString());
      expect(decoded, equals(empty));
      expect(decoded!.hasContent, isFalse);
    });

    test('null or blank input decodes to null (no snapshot → no block)', () {
      expect(PostPaidFeedback.tryFromJsonString(null), isNull);
      expect(PostPaidFeedback.tryFromJsonString(''), isNull);
      expect(PostPaidFeedback.tryFromJsonString('   '), isNull);
    });

    test('malformed JSON decodes to null instead of throwing', () {
      expect(PostPaidFeedback.tryFromJsonString('not json'), isNull);
      expect(PostPaidFeedback.tryFromJsonString('[]'), isNull);
      expect(PostPaidFeedback.tryFromJsonString('{"programs":"x"}'), isNull);
      expect(PostPaidFeedback.tryFromJsonString('{"programs":[{}]}'), isNull);
    });

    test('an unknown programType fails closed instead of guessing a label',
        () {
      const unknownType =
          '{"programs":[{"programId":"p1","programName":"X","programType":"mystery",'
          '"unitsEarned":1,"newBalance":2}]}';
      expect(PostPaidFeedback.tryFromJsonString(unknownType), isNull);
    });
  });
}
