import 'package:flutter/material.dart';
import '../../../data/models/sales/restaurant_table_entity.dart';
import '../../../data/models/user_entity.dart';
import '../../../domain/models/sales/cart_item.dart';
import '../../../domain/models/sales/hold_ticket.dart';
import '../../../presentation/features/sales/view_models/sale_view_model.dart';

double _ticketTotal(HoldTicket ticket) =>
    ticket.items.fold<double>(0.0, (sum, i) => sum + i.grossAmount);

/// Dialog to merge one or more open accounts into [targetTicket] (F9, #777).
class MergeAccountsDialog extends StatefulWidget {
  final SaleViewModel viewModel;
  final HoldTicket targetTicket;

  const MergeAccountsDialog({
    super.key,
    required this.viewModel,
    required this.targetTicket,
  });

  @override
  State<MergeAccountsDialog> createState() => _MergeAccountsDialogState();
}

class _MergeAccountsDialogState extends State<MergeAccountsDialog> {
  final Set<String> _selectedSourceIds = {};
  bool _submitting = false;
  String? _errorMessage;

  @override
  Widget build(BuildContext context) {
    final candidates = widget.viewModel.holdTickets
        .where((t) => t.id != widget.targetTicket.id)
        .toList();

    final targetTotal = _ticketTotal(widget.targetTicket);
    final selectedTotal = candidates
        .where((t) => _selectedSourceIds.contains(t.id))
        .fold<double>(0.0, (sum, t) => sum + _ticketTotal(t));
    final combinedTotal = targetTotal + selectedTotal;

    return AlertDialog(
      title: const Text('Fusionar Cuentas'),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Cuenta destino: ${widget.targetTicket.name} '
                '(C\$ ${targetTotal.toStringAsFixed(2)})',
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: 8),
              const Text(
                'Seleccioná las cuentas que querés combinar en la cuenta destino. '
                'Las cuentas seleccionadas desaparecerán de la lista.',
                style: TextStyle(fontSize: 12),
              ),
              const SizedBox(height: 12),
              if (candidates.isEmpty)
                const Text('No hay otras cuentas abiertas para fusionar.')
              else
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 260),
                  child: SingleChildScrollView(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        for (final candidate in candidates)
                          CheckboxListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            value: _selectedSourceIds.contains(candidate.id),
                            title: Text(candidate.name),
                            subtitle: Text(
                              '${candidate.items.length} productos · '
                              'C\$ ${_ticketTotal(candidate).toStringAsFixed(2)}',
                            ),
                            onChanged: _submitting
                                ? null
                                : (checked) {
                                    setState(() {
                                      if (checked == true) {
                                        _selectedSourceIds.add(candidate.id);
                                      } else {
                                        _selectedSourceIds.remove(candidate.id);
                                      }
                                    });
                                  },
                          ),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                'Total combinado: C\$ ${combinedTotal.toStringAsFixed(2)}',
                style: Theme.of(context)
                    .textTheme
                    .titleSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              if (_errorMessage != null) ...[
                const SizedBox(height: 8),
                Text(
                  _errorMessage!,
                  style: TextStyle(
                    color: Theme.of(context).colorScheme.error,
                    fontSize: 12,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('CANCELAR'),
        ),
        ElevatedButton(
          onPressed: _submitting || _selectedSourceIds.isEmpty
              ? null
              : () => _handleMerge(candidates),
          child: _submitting
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('FUSIONAR'),
        ),
      ],
    );
  }

  Future<void> _handleMerge(List<HoldTicket> candidates) async {
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      final sources = candidates
          .where((t) => _selectedSourceIds.contains(t.id))
          .toList();
      await widget.viewModel.mergeHoldTickets(
        targetTicket: widget.targetTicket,
        sourceTickets: sources,
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _errorMessage = e.toString();
        });
      }
    }
  }
}

/// Dialog to transfer an open account's table and/or waiter (F9, #777).
class TransferAccountDialog extends StatefulWidget {
  final SaleViewModel viewModel;
  final HoldTicket ticket;

  const TransferAccountDialog({
    super.key,
    required this.viewModel,
    required this.ticket,
  });

  @override
  State<TransferAccountDialog> createState() => _TransferAccountDialogState();
}

class _TransferAccountDialogState extends State<TransferAccountDialog> {
  static const String _noneValue = '__NONE__';

  bool _loading = true;
  bool _submitting = false;
  String? _errorMessage;

  List<RestaurantTableEntity> _tables = [];
  List<UserEntity> _waiters = [];

  late String _selectedTableId;
  late String _selectedWaiterId;

  @override
  void initState() {
    super.initState();
    _selectedTableId = widget.ticket.tableId ?? _noneValue;
    _selectedWaiterId = widget.ticket.waiterId ?? _noneValue;
    _loadOptions();
  }

  Future<void> _loadOptions() async {
    try {
      final results = await Future.wait([
        widget.viewModel.getTransferableTables(widget.ticket.tableId),
        widget.viewModel.getActiveWaitersForTransfer(),
      ]);
      if (!mounted) return;
      final tables = results[0] as List<RestaurantTableEntity>;
      final waiters = results[1] as List<UserEntity>;
      setState(() {
        _tables = tables;
        _waiters = waiters;
        if (_selectedTableId != _noneValue &&
            !tables.any((t) => t.id == _selectedTableId)) {
          _selectedTableId = _noneValue;
        }
        if (_selectedWaiterId != _noneValue &&
            !waiters.any((w) => w.id == _selectedWaiterId)) {
          _selectedWaiterId = _noneValue;
        }
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _errorMessage = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Transferir "${widget.ticket.name}"'),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 400),
        child: _loading
            ? const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(child: CircularProgressIndicator()),
              )
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: _selectedTableId,
                      decoration: const InputDecoration(
                        labelText: 'Mesa asignada',
                        border: OutlineInputBorder(),
                      ),
                      items: [
                        const DropdownMenuItem<String>(
                          value: _noneValue,
                          child: Text('Sin mesa (cuenta libre)'),
                        ),
                        for (final table in _tables)
                          DropdownMenuItem<String>(
                            value: table.id,
                            child: Text(
                              'Mesa ${table.tableNumber} (Cap. ${table.capacity})',
                            ),
                          ),
                      ],
                      onChanged: _submitting
                          ? null
                          : (val) {
                              if (val != null) {
                                setState(() => _selectedTableId = val);
                              }
                            },
                    ),
                    const SizedBox(height: 16),
                    DropdownButtonFormField<String>(
                      initialValue: _selectedWaiterId,
                      decoration: const InputDecoration(
                        labelText: 'Mesero / Operador',
                        border: OutlineInputBorder(),
                      ),
                      items: [
                        const DropdownMenuItem<String>(
                          value: _noneValue,
                          child: Text('Sin mesero asignado'),
                        ),
                        for (final waiter in _waiters)
                          DropdownMenuItem<String>(
                            value: waiter.id,
                            child: Text('${waiter.name} (${waiter.role})'),
                          ),
                      ],
                      onChanged: _submitting
                          ? null
                          : (val) {
                              if (val != null) {
                                setState(() => _selectedWaiterId = val);
                              }
                            },
                    ),
                    if (_errorMessage != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _errorMessage!,
                        style: TextStyle(
                          color: Theme.of(context).colorScheme.error,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('CANCELAR'),
        ),
        ElevatedButton(
          onPressed: _loading || _submitting ? null : _handleTransfer,
          child: _submitting
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('TRANSFERIR'),
        ),
      ],
    );
  }

  Future<void> _handleTransfer() async {
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      final clearTable = _selectedTableId == _noneValue;
      final clearWaiter = _selectedWaiterId == _noneValue;
      final selectedWaiter = clearWaiter
          ? null
          : _waiters.where((w) => w.id == _selectedWaiterId).firstOrNull;

      await widget.viewModel.transferHoldTicket(
        ticket: widget.ticket,
        targetTableId: clearTable ? null : _selectedTableId,
        clearTable: clearTable,
        waiterId: clearWaiter ? null : selectedWaiter?.id,
        waiterName: clearWaiter ? null : selectedWaiter?.name,
        clearWaiter: clearWaiter,
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _errorMessage = e.toString();
        });
      }
    }
  }
}

/// Dialog to split an open account's lines into two accounts (F9, #777).
class SplitAccountDialog extends StatefulWidget {
  final SaleViewModel viewModel;
  final HoldTicket ticket;

  const SplitAccountDialog({
    super.key,
    required this.viewModel,
    required this.ticket,
  });

  @override
  State<SplitAccountDialog> createState() => _SplitAccountDialogState();
}

class _SplitAccountDialogState extends State<SplitAccountDialog> {
  late final TextEditingController _firstNameController;
  late final TextEditingController _secondNameController;
  final Set<int> _selectedIndices = {};
  bool _submitting = false;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _firstNameController =
        TextEditingController(text: '${widget.ticket.name} (1)');
    _secondNameController =
        TextEditingController(text: '${widget.ticket.name} (2)');
  }

  @override
  void dispose() {
    _firstNameController.dispose();
    _secondNameController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.ticket.items;
    double firstTotal = 0.0;
    double secondTotal = 0.0;
    for (var i = 0; i < items.length; i++) {
      if (_selectedIndices.contains(i)) {
        secondTotal += items[i].grossAmount;
      } else {
        firstTotal += items[i].grossAmount;
      }
    }

    final canSubmit = !_submitting &&
        _selectedIndices.isNotEmpty &&
        _selectedIndices.length < items.length &&
        _firstNameController.text.trim().isNotEmpty &&
        _secondNameController.text.trim().isNotEmpty;

    return AlertDialog(
      title: const Text('Dividir Cuenta'),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _firstNameController,
                decoration: const InputDecoration(
                  labelText: 'Nombre Cuenta 1 (permanece)',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _secondNameController,
                decoration: const InputDecoration(
                  labelText: 'Nombre Cuenta 2 (nueva)',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 12),
              const Text(
                'Marcá los productos que pasan a Cuenta 2:',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 220),
                child: SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (var i = 0; i < items.length; i++)
                        CheckboxListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          value: _selectedIndices.contains(i),
                          title: Text(
                            '${items[i].quantity}x ${items[i].productName}',
                          ),
                          subtitle: Text(
                            'C\$ ${items[i].grossAmount.toStringAsFixed(2)}',
                          ),
                          onChanged: _submitting
                              ? null
                              : (checked) {
                                  setState(() {
                                    if (checked == true) {
                                      _selectedIndices.add(i);
                                    } else {
                                      _selectedIndices.remove(i);
                                    }
                                  });
                                },
                        ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 12,
                runSpacing: 4,
                alignment: WrapAlignment.spaceBetween,
                children: [
                  Text(
                    'Cuenta 1: C\$ ${firstTotal.toStringAsFixed(2)}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                  Text(
                    'Cuenta 2: C\$ ${secondTotal.toStringAsFixed(2)}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ],
              ),
              if (_errorMessage != null) ...[
                const SizedBox(height: 8),
                Text(
                  _errorMessage!,
                  style: TextStyle(
                    color: Theme.of(context).colorScheme.error,
                    fontSize: 12,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('CANCELAR'),
        ),
        ElevatedButton(
          onPressed: canSubmit ? _handleSplit : null,
          child: _submitting
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('DIVIDIR'),
        ),
      ],
    );
  }

  Future<void> _handleSplit() async {
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      await widget.viewModel.splitHoldTicket(
        ticket: widget.ticket,
        selectedIndices: _selectedIndices,
        firstAccountName: _firstNameController.text.trim(),
        secondAccountName: _secondNameController.text.trim(),
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _errorMessage = e.toString();
        });
      }
    }
  }
}
