import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'kitchen_display_view_model.dart';
import 'widgets/kitchen_order_card_widget.dart';

class KitchenDisplayView extends StatefulWidget {
  const KitchenDisplayView({super.key});

  @override
  State<KitchenDisplayView> createState() => _KitchenDisplayViewState();
}

class _KitchenDisplayViewState extends State<KitchenDisplayView> {
  final ScrollController _scrollController = ScrollController();
  String? _trackedStation;

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  /// Only a station filter change changes the list identity, so it is the
  /// single case where the scroll position must jump back to the top.
  void _syncStationScrollReset(String station) {
    final stationChanged = _trackedStation != null && _trackedStation != station;
    _trackedStation = station;
    if (!stationChanged) return;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.jumpTo(0);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final vm = context.watch<KitchenDisplayViewModel>();
    _syncStationScrollReset(vm.selectedStation);

    return Scaffold(
      backgroundColor: const Color(0xFF0B1120), // Dark Navy Background
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A), // Slate 900
        iconTheme: const IconThemeData(color: Colors.white),
        elevation: 2,
        title: const Row(
          children: [
            Icon(Icons.restaurant_menu, color: Colors.amber, size: 22),
            SizedBox(width: 8),
            Expanded(
              child: Text(
                'KDS - Cocina / Barra',
                style: TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.bold,
                  fontSize: 17,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          Center(
            child: Container(
              key: const Key('kds_dispatch_mode_badge'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: vm.isAutoDispatch
                    ? Colors.green.shade900.withOpacity(0.55)
                    : const Color(0xFF1E293B),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(
                  color: vm.isAutoDispatch
                      ? Colors.green.shade500
                      : const Color(0xFF334155),
                ),
              ),
              child: Text(
                '${vm.dispatchMode.displayName} · Completadas hoy: ${vm.completedTodayCount}',
                style: const TextStyle(
                  color: Color(0xFFE2E8F0),
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
          const SizedBox(width: 4),
          IconButton(
            icon: const Icon(Icons.refresh, color: Colors.white),
            tooltip: 'Actualizar',
            onPressed: () => vm.loadOrders(),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Station Filter Header Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            color: const Color(0xFF0F172A),
            child: _buildStationFilterBar(context, vm),
          ),
          // Non-destructive refresh affordance: already-loaded comandas stay
          // mounted while the list reloads in the background.
          if (vm.isLoading)
            const LinearProgressIndicator(
              minHeight: 2,
              color: Colors.amber,
              backgroundColor: Color(0xFF334155),
            ),
          const Divider(height: 1, color: Color(0xFF334155)),
          // Main Body Content
          Expanded(
            child: _buildBody(context, vm),
          ),
        ],
      ),
    );
  }

  Widget _buildStationFilterBar(BuildContext context, KitchenDisplayViewModel vm) {
    final stations = [
      {'key': 'TODAS', 'label': 'Todas', 'count': vm.pendingCount},
      {'key': 'COCINA', 'label': 'Cocina', 'count': vm.cocinaCount},
      {'key': 'BARRA', 'label': 'Barra', 'count': vm.barraCount},
    ];

    return Wrap(
      spacing: 8,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: stations.map((st) {
        final key = st['key'] as String;
        final label = st['label'] as String;
        final count = st['count'] as int;
        final isSelected = vm.selectedStation == key;

        return ChoiceChip(
          selected: isSelected,
          label: Text(
            count > 0 ? '$label ($count)' : label,
            style: TextStyle(
              color: isSelected ? Colors.black : Colors.white,
              fontWeight: FontWeight.bold,
              fontSize: 13,
            ),
          ),
          selectedColor: Colors.amber,
          backgroundColor: const Color(0xFF1E293B),
          onSelected: (_) => vm.selectStation(key),
        );
      }).toList(),
    );
  }

  Widget _buildBody(BuildContext context, KitchenDisplayViewModel vm) {
    // Full-screen spinner only when there is nothing to show yet; an error
    // with no orders still renders the error UI below.
    if (vm.isLoading && vm.orders.isEmpty && vm.errorMessage == null) {
      return const Center(
        child: CircularProgressIndicator(color: Colors.amber),
      );
    }

    // A failure with nothing loaded yet gets the full-screen error. When the
    // cook already has comandas on screen, the failure is surfaced as a banner
    // instead: replacing the list would destroy its scroll position, which is
    // the exact usability loss reported for a card action that fails.
    if (vm.errorMessage != null && vm.orders.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.error_outline, size: 48, color: Colors.redAccent),
            const SizedBox(height: 12),
            Text(
              vm.errorMessage!,
              style: const TextStyle(color: Colors.white, fontSize: 16),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: () => vm.loadOrders(),
              child: const Text('Reintentar'),
            ),
          ],
        ),
      );
    }

    if (vm.orders.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.check_circle_outline, size: 64, color: Colors.green.shade400),
            const SizedBox(height: 16),
            Text(
              'No hay comandas pendientes en ${vm.selectedStation == "TODAS" ? "ninguna estación" : vm.selectedStation}.',
              style: const TextStyle(
                color: Color(0xFF94A3B8),
                fontSize: 16,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (vm.errorMessage != null) _buildInlineErrorBanner(vm),
        Expanded(
          child: _buildComandaList(vm),
        ),
      ],
    );
  }

  /// Non-destructive error affordance: the loaded comandas stay visible and
  /// scrollable while the failure is announced with a retry action.
  Widget _buildInlineErrorBanner(KitchenDisplayViewModel vm) {
    return Container(
      color: const Color(0xFF3F1D1D),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      child: Row(
        children: [
          const Icon(Icons.error_outline, size: 18, color: Colors.redAccent),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              vm.errorMessage!,
              style: const TextStyle(color: Colors.white, fontSize: 13),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(width: 8),
          TextButton(
            onPressed: () => vm.loadOrders(),
            style: TextButton.styleFrom(
              foregroundColor: Colors.amber,
              padding: const EdgeInsets.symmetric(horizontal: 12),
            ),
            child: const Text('Reintentar'),
          ),
        ],
      ),
    );
  }

  Widget _buildComandaList(KitchenDisplayViewModel vm) {
    return SingleChildScrollView(
      key: const PageStorageKey('kds-scroll'),
      controller: _scrollController,
      padding: const EdgeInsets.all(12),
      child: Wrap(
        spacing: 12,
        runSpacing: 12,
        children: vm.orders.map((order) {
          final sla = vm.getSlaStatus(order.createdAt);
          final elapsed = vm.getElapsedMinutes(order.createdAt);

          return KitchenOrderCardWidget(
            key: ValueKey(order.id),
            order: order,
            slaStatus: sla,
            elapsedMinutes: elapsed,
            autoDispatchOnComplete: vm.isAutoDispatch,
            onStartPreparation: () => vm.startPreparation(order.id),
            onMarkReady: () => vm.markOrderReady(order.id),
            onBump: () => vm.bumpOrder(order.id),
            onCompleteAndDispatch: () => vm.completeOrder(order.id),
            onToggleItem: (itemId) => vm.markItemReady(order.id, itemId),
          );
        }).toList(),
      ),
    );
  }
}
