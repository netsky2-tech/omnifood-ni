import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';
import 'package:pos_app/data/models/user_entity.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/sales/hold_ticket.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

import 'sale_view_security_flows_test.mocks.dart';

final _dummyTicket = HoldTicket(
  id: 'dummy',
  name: 'Dummy',
  createdAt: DateTime(2026, 1, 1),
  items: const [],
);

class MockSaleViewModelF9 extends MockSaleViewModel {
  @override
  Future<HoldTicket> mergeHoldTickets({
    required HoldTicket? targetTicket,
    required List<HoldTicket>? sourceTickets,
  }) =>
      super.noSuchMethod(
        Invocation.method(#mergeHoldTickets, null, {
          #targetTicket: targetTicket,
          #sourceTickets: sourceTickets,
        }),
        returnValue: Future<HoldTicket>.value(_dummyTicket),
        returnValueForMissingStub: Future<HoldTicket>.value(_dummyTicket),
      ) as Future<HoldTicket>;

  @override
  Future<HoldTicket> transferHoldTicket({
    required HoldTicket? ticket,
    String? targetTableId,
    bool? clearTable = false,
    String? waiterId,
    String? waiterName,
    bool? clearWaiter = false,
  }) =>
      super.noSuchMethod(
        Invocation.method(#transferHoldTicket, null, {
          #ticket: ticket,
          #targetTableId: targetTableId,
          #clearTable: clearTable,
          #waiterId: waiterId,
          #waiterName: waiterName,
          #clearWaiter: clearWaiter,
        }),
        returnValue: Future<HoldTicket>.value(_dummyTicket),
        returnValueForMissingStub: Future<HoldTicket>.value(_dummyTicket),
      ) as Future<HoldTicket>;

  @override
  Future<SplitOrderResult> splitHoldTicket({
    required HoldTicket? ticket,
    required Set<int>? selectedIndices,
    required String? firstAccountName,
    required String? secondAccountName,
  }) =>
      super.noSuchMethod(
        Invocation.method(#splitHoldTicket, null, {
          #ticket: ticket,
          #selectedIndices: selectedIndices,
          #firstAccountName: firstAccountName,
          #secondAccountName: secondAccountName,
        }),
        returnValue: Future<SplitOrderResult>.value(
          SplitOrderResult(
            updatedSourceTicket: _dummyTicket,
            newTicket: _dummyTicket,
          ),
        ),
        returnValueForMissingStub: Future<SplitOrderResult>.value(
          SplitOrderResult(
            updatedSourceTicket: _dummyTicket,
            newTicket: _dummyTicket,
          ),
        ),
      ) as Future<SplitOrderResult>;

  @override
  Future<List<RestaurantTableEntity>> getTransferableTables(
    String? currentTableId,
  ) =>
      super.noSuchMethod(
        Invocation.method(#getTransferableTables, [currentTableId]),
        returnValue: Future<List<RestaurantTableEntity>>.value([]),
        returnValueForMissingStub:
            Future<List<RestaurantTableEntity>>.value([]),
      ) as Future<List<RestaurantTableEntity>>;

  @override
  Future<List<UserEntity>> getActiveWaitersForTransfer() =>
      super.noSuchMethod(
        Invocation.method(#getActiveWaitersForTransfer, []),
        returnValue: Future<List<UserEntity>>.value([]),
        returnValueForMissingStub: Future<List<UserEntity>>.value([]),
      ) as Future<List<UserEntity>>;
}

void main() {
  late MockSaleViewModelF9 mockVm;

  final item1 = CartItem(
    productId: 'p1',
    productName: 'Café Latte',
    quantity: 1,
    unitPrice: 80,
    taxRate: 0.15,
  );
  final item2 = CartItem(
    productId: 'p2',
    productName: 'Croissant',
    quantity: 2,
    unitPrice: 50,
    taxRate: 0.15,
  );

  final ticketA = HoldTicket(
    id: 't-a',
    name: 'Cuenta A',
    tableId: 'tbl-3',
    areaId: 'area-1',
    waiterId: 'w-1',
    waiterName: 'Juan',
    createdAt: DateTime(2026, 12, 10),
    items: [item1, item2],
  );
  final ticketB = HoldTicket(
    id: 't-b',
    name: 'Cuenta B',
    createdAt: DateTime(2026, 12, 10),
    items: [item1],
  );

  setUp(() {
    mockVm = MockSaleViewModelF9();
    when(mockVm.holdTickets).thenReturn([ticketA, ticketB]);
    when(mockVm.getTransferableTables(any)).thenAnswer(
      (_) async => [
        RestaurantTableEntity(
          id: 'tbl-3',
          areaId: 'area-1',
          tableNumber: '3',
          capacity: 4,
          status: 'OCUPADA',
          currentTicketId: 't-a',
        ),
        RestaurantTableEntity(
          id: 'tbl-4',
          areaId: 'area-1',
          tableNumber: '4',
          capacity: 4,
          status: 'DISPONIBLE',
        ),
      ],
    );
    when(mockVm.getActiveWaitersForTransfer()).thenAnswer(
      (_) async => [
        UserEntity(
          id: 'w-1',
          name: 'Juan',
          role: 'WAITER',
          pinHash: 'h',
          isActive: true,
        ),
        UserEntity(
          id: 'w-2',
          name: 'María',
          role: 'WAITER',
          pinHash: 'h',
          isActive: true,
        ),
      ],
    );
  });

  Widget buildSubject() {
    return MaterialApp(
      home: Scaffold(
        body: ChangeNotifierProvider<SaleViewModel>.value(
          value: mockVm,
          child: const RecallTicketsDialog(),
        ),
      ),
    );
  }

  testWidgets('MergeAccountsDialog selects source account and calls mergeHoldTickets', (tester) async {
    when(
      mockVm.mergeHoldTickets(
        targetTicket: anyNamed('targetTicket'),
        sourceTickets: anyNamed('sourceTickets'),
      ),
    ).thenAnswer((_) async => ticketA);

    await tester.pumpWidget(buildSubject());
    await tester.tap(find.byTooltip('Acciones de cuenta').first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Fusionar cuentas'));
    await tester.pumpAndSettle();

    expect(find.text('Fusionar Cuentas'), findsOneWidget);
    await tester.tap(find.text('Cuenta B').last);
    await tester.pumpAndSettle();

    await tester.tap(find.text('FUSIONAR'));
    await tester.pumpAndSettle();

    verify(
      mockVm.mergeHoldTickets(
        targetTicket: ticketA,
        sourceTickets: [ticketB],
      ),
    ).called(1);
  });

  testWidgets('TransferAccountDialog updates table and waiter and calls transferHoldTicket', (tester) async {
    when(
      mockVm.transferHoldTicket(
        ticket: anyNamed('ticket'),
        targetTableId: anyNamed('targetTableId'),
        clearTable: false,
        waiterId: anyNamed('waiterId'),
        waiterName: anyNamed('waiterName'),
        clearWaiter: false,
      ),
    ).thenAnswer((_) async => ticketA);

    await tester.pumpWidget(buildSubject());
    await tester.tap(find.byTooltip('Acciones de cuenta').first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Transferir cuenta'));
    await tester.pumpAndSettle();

    expect(find.text('Transferir "Cuenta A"'), findsOneWidget);
    await tester.tap(find.text('TRANSFERIR'));
    await tester.pumpAndSettle();

    verify(
      mockVm.transferHoldTicket(
        ticket: ticketA,
        targetTableId: 'tbl-3',
        clearTable: false,
        waiterId: 'w-1',
        waiterName: 'Juan',
        clearWaiter: false,
      ),
    ).called(1);
  });

  testWidgets('SplitAccountDialog selects item line and calls splitHoldTicket', (tester) async {
    when(
      mockVm.splitHoldTicket(
        ticket: anyNamed('ticket'),
        selectedIndices: anyNamed('selectedIndices'),
        firstAccountName: anyNamed('firstAccountName'),
        secondAccountName: anyNamed('secondAccountName'),
      ),
    ).thenAnswer(
      (_) async => SplitOrderResult(
        updatedSourceTicket: ticketA,
        newTicket: ticketB,
      ),
    );

    await tester.pumpWidget(buildSubject());
    await tester.tap(find.byTooltip('Acciones de cuenta').first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Dividir cuenta'));
    await tester.pumpAndSettle();

    expect(find.text('Dividir Cuenta'), findsOneWidget);
    await tester.tap(find.text('2.0x Croissant'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('DIVIDIR'));
    await tester.pumpAndSettle();

    verify(
      mockVm.splitHoldTicket(
        ticket: ticketA,
        selectedIndices: {1},
        firstAccountName: 'Cuenta A (1)',
        secondAccountName: 'Cuenta A (2)',
      ),
    ).called(1);
  });
}
