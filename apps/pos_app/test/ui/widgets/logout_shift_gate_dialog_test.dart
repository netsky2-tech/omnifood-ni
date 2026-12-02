import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/ui/widgets/logout_shift_gate_dialog.dart';

/// Regression test for the shift-abandon reason dialog.
///
/// The dialog autofocuses a TextField, so on a real device the keyboard opens
/// immediately and shrinks the available height. Before the fix the content was
/// a non-scrollable Column, so the layout could not reflow: the primary action
/// ended up drawn on top of the required input.
void main() {
  const inputKey = Key('shift_abandon_reason_input');
  const confirmKey = Key('shift_abandon_confirm_button');

  Future<void> openDialogWithKeyboard(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1080, 2316);
    tester.view.devicePixelRatio = 3.0;
    // Simulates the on-screen keyboard raising the bottom inset, which is what
    // autofocus triggers on the device.
    tester.view.viewInsets = const FakeViewPadding(bottom: 1100);
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: ElevatedButton(
                onPressed: () => showShiftAbandonReasonDialog(context),
                child: const Text('ABRIR'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ABRIR'));
    await tester.pumpAndSettle();
  }

  testWidgets('el boton de confirmar no se superpone al campo de motivo',
      (tester) async {
    await openDialogWithKeyboard(tester);

    expect(find.byKey(inputKey), findsOneWidget);
    expect(find.byKey(confirmKey), findsOneWidget);

    final inputRect = tester.getRect(find.byKey(inputKey));
    final confirmRect = tester.getRect(find.byKey(confirmKey));

    expect(
      inputRect.overlaps(confirmRect),
      isFalse,
      reason: 'La accion primaria ($confirmRect) se dibuja encima del campo '
          'obligatorio ($inputRect).',
    );
  });

  testWidgets('el campo de motivo queda visible dentro de la pantalla',
      (tester) async {
    await openDialogWithKeyboard(tester);

    final inputRect = tester.getRect(find.byKey(inputKey));
    final screen = Offset.zero & tester.view.physicalSize / tester.view.devicePixelRatio;

    expect(
      screen.contains(inputRect.topLeft) && screen.contains(inputRect.bottomRight),
      isTrue,
      reason: 'El campo obligatorio quedo fuera del area visible: $inputRect '
          'contra pantalla $screen.',
    );
  });
}
