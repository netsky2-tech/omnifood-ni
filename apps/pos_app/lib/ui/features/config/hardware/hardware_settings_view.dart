import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../../../../domain/models/config/printer_config.dart';
import '../../../../domain/models/config/tax_regime.dart';
import '../../../../domain/models/printer/esc_pos_code_page.dart';
import '../../../../domain/ports/printer_port.dart';
import '../../../../data/adapters/printer/transports/bluetooth_esc_pos_transport.dart';
import '../../../widgets/receipt_preview_dialog.dart';
import 'hardware_settings_view_model.dart';

class HardwareSettingsView extends StatelessWidget {
  const HardwareSettingsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Ajustes de Hardware e Impresora'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () =>
                context.read<HardwareSettingsViewModel>().loadConfig(),
            tooltip: 'Refrescar Estado',
          ),
        ],
      ),
      body: Consumer<HardwareSettingsViewModel>(
        builder: (context, viewModel, child) {
          if (viewModel.isLoading) {
            return const Center(child: CircularProgressIndicator());
          }

          final config = viewModel.config;
          final status = viewModel.printerStatus;
          final profileUnconfigured = !viewModel.isProfileConfigured;

          return SingleChildScrollView(
            padding: const EdgeInsets.all(16.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Explicit unconfigured-profile state (L1-08b): never present
                // pre-selected driver/width as if they were the device config.
                if (profileUnconfigured) ...[
                  _buildUnconfiguredProfileCard(context, viewModel),
                  const SizedBox(height: 16),
                ],

                // Hardware Status Badge Card
                _buildStatusCard(context, status, viewModel),
                const SizedBox(height: 16),

                // Driver Selection Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Controlador de Impresión (Driver)',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Seleccione el tipo de impresora conectada al terminal.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 12),
                        SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: SegmentedButton<PrinterDriverType>(
                            segments: const [
                              ButtonSegment(
                                value: PrinterDriverType.sunmiV2s,
                                label: Text('Sunmi V2s'),
                                icon: Icon(Icons.phone_android),
                              ),
                              ButtonSegment(
                                value: PrinterDriverType.iPosQ80,
                                label: Text('Q80 / iPos'),
                                icon: Icon(Icons.point_of_sale),
                              ),
                              ButtonSegment(
                                value: PrinterDriverType.escPosNetwork,
                                label: Text('Red TCP/IP'),
                                icon: Icon(Icons.router),
                              ),
                              ButtonSegment(
                                value: PrinterDriverType.escPosBluetooth,
                                label: Text('Bluetooth ESC/POS'),
                                icon: Icon(Icons.bluetooth),
                              ),
                              ButtonSegment(
                                value: PrinterDriverType.none,
                                label: Text('Sin impresora'),
                                icon: Icon(Icons.print_disabled),
                              ),
                              ButtonSegment(
                                value: PrinterDriverType.mock,
                                label: Text('Simulador'),
                                icon: Icon(Icons.computer),
                              ),
                            ],
                            emptySelectionAllowed: profileUnconfigured,
                            selected: profileUnconfigured
                                ? (viewModel.pendingDriverType == null
                                      ? <PrinterDriverType>{}
                                      : {viewModel.pendingDriverType!})
                                : {config.driverType},
                            onSelectionChanged: profileUnconfigured
                                ? (set) {
                                    if (set.isNotEmpty) {
                                      viewModel.selectDriverType(set.first);
                                    }
                                  }
                                : (set) {
                                    if (set.isNotEmpty) {
                                      viewModel.setDriverType(set.first);
                                    }
                                  },
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (viewModel.selectedDriverCompatibilityWarning !=
                            null) ...[
                          Container(
                            key: const Key(
                                'driver_hardware_incompatible_banner'),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: Colors.amber.shade50,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: Colors.amber.shade700),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Icon(
                                      Icons.warning_amber_rounded,
                                      color: Colors.amber.shade900,
                                      size: 20,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        viewModel
                                            .selectedDriverCompatibilityWarning!,
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall
                                            ?.copyWith(
                                              color: Colors.amber.shade900,
                                              fontWeight: FontWeight.w600,
                                            ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                TextButton(
                                  key: const Key(
                                      'switch_to_none_driver_button'),
                                  onPressed: () {
                                    if (profileUnconfigured) {
                                      viewModel.selectDriverType(
                                          PrinterDriverType.none);
                                    } else {
                                      viewModel
                                          .setDriverType(PrinterDriverType.none);
                                    }
                                  },
                                  style: TextButton.styleFrom(
                                    foregroundColor: Colors.amber.shade900,
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 8, vertical: 4),
                                    minimumSize: Size.zero,
                                    tapTargetSize:
                                        MaterialTapTargetSize.shrinkWrap,
                                  ),
                                  child: const Text(
                                    'Usar "Sin impresora (BYOD)"',
                                    style:
                                        TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                        ],
                        Text(
                          'Simulador: Impresión simulada (solo pruebas / demo) — no válida para activación en producción.',
                          key: const Key('mock_driver_hint'),
                          style: Theme.of(context)
                              .textTheme
                              .bodySmall
                              ?.copyWith(color: Colors.blueGrey.shade700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Sin impresora (BYOD): operación solo digital sin impresora física (activa con advertencia).',
                          key: const Key('none_driver_hint'),
                          style: Theme.of(context)
                              .textTheme
                              .bodySmall
                              ?.copyWith(color: Colors.blueGrey.shade700),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                if (config.driverType == PrinterDriverType.escPosNetwork) ...[
                  _NetworkConfigCard(viewModel: viewModel, config: config),
                  const SizedBox(height: 16),
                ],
                if (config.driverType == PrinterDriverType.escPosBluetooth) ...[
                  _BluetoothConfigCard(viewModel: viewModel, config: config),
                  const SizedBox(height: 16),
                ],

                // Automation & Printing Rules Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Reglas de Impresión Automática',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        SwitchListTile(
                          title: const Text('Impresión automática de Factura'),
                          subtitle: const Text(
                            'Emite el ticket fiscal DGI al finalizar el cobro.',
                          ),
                          value: config.autoPrintInvoice,
                          onChanged: (val) =>
                              viewModel.toggleAutoPrintInvoice(val),
                        ),
                        const Divider(),
                        SwitchListTile(
                          title: const Text('Impresión automática a Cocina'),
                          subtitle: const Text(
                            'Emite la comanda física al registrar la orden.',
                          ),
                          value: config.autoPrintKitchen,
                          onChanged: (val) =>
                              viewModel.toggleAutoPrintKitchen(val),
                        ),
                        const Divider(),
                        SwitchListTile(
                          title: const Text(
                            'Apertura de gaveta en pagos en efectivo',
                          ),
                          subtitle: const Text(
                            'Envía pulso a la gaveta de dinero al cobrar.',
                          ),
                          value: config.openDrawerOnCash,
                          onChanged: (val) =>
                              viewModel.toggleOpenDrawerOnCash(val),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Company Logo Configuration Card
                _buildLogoCard(context, config, viewModel),
                const SizedBox(height: 16),

                // Paper Width Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Ancho de Papel Térmico',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        SegmentedButton<int>(
                          segments: const [
                            ButtonSegment(
                              value: 58,
                              label: Text('58 mm (32 columnas)'),
                            ),
                            ButtonSegment(
                              value: 80,
                              label: Text('80 mm (44 columnas)'),
                            ),
                          ],
                          emptySelectionAllowed: profileUnconfigured,
                          selected: profileUnconfigured
                              ? (viewModel.pendingPaperWidth == null
                                  ? <int>{}
                                  : {viewModel.pendingPaperWidth!})
                              : {config.paperWidthMm},
                          onSelectionChanged: profileUnconfigured
                              ? (set) {
                                  if (set.isNotEmpty) {
                                    viewModel.selectPaperWidth(set.first);
                                  }
                                }
                              : (set) {
                                  if (set.isNotEmpty) {
                                    viewModel.setPaperWidth(set.first);
                                  }
                                },
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 24),

                // Hardware Test Actions
                Text(
                  'Pruebas y Diagnóstico de Hardware',
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        key: const Key('test_print_button'),
                        icon: const Icon(Icons.print),
                        label: const Text('PROBAR IMPRESIÓN'),
                        onPressed: viewModel.isTesting
                            ? null
                            : () async {
                                final ok = await viewModel.testPrintReceipt();
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        viewModel.statusMessage ??
                                            (ok
                                                ? 'Impresión enviada'
                                                : 'Error'),
                                      ),
                                      backgroundColor: ok
                                          ? Colors.green
                                          : Colors.red,
                                    ),
                                  );
                                }
                              },
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: OutlinedButton.icon(
                        key: const Key('test_drawer_button'),
                        icon: const Icon(Icons.point_of_sale),
                        label: const Text('PROBAR GAVETA'),
                        onPressed: viewModel.isTesting
                            ? null
                            : () async {
                                final ok = await viewModel.testOpenDrawer();
                                if (context.mounted) {
                                  // A generic ESC/POS transport only writes a
                                  // pulse: it cannot confirm that a drawer
                                  // exists or opened, so the feedback never uses
                                  // the green "success" colour for it.
                                  final driver =
                                      viewModel.config.driverType;
                                  final cannotConfirm =
                                      driver ==
                                          PrinterDriverType.escPosNetwork ||
                                      driver ==
                                          PrinterDriverType.escPosBluetooth;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        viewModel.statusMessage ??
                                            (ok
                                                ? (cannotConfirm
                                                      ? 'Pulso de apertura enviado; la gaveta no confirma'
                                                      : 'Gaveta abierta')
                                                : 'Error'),
                                      ),
                                      backgroundColor: !ok
                                          ? Colors.red
                                          : cannotConfirm
                                          ? Colors.orange
                                          : Colors.green,
                                    ),
                                  );
                                }
                              },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  key: const Key('preview_receipt_button'),
                  icon: const Icon(Icons.preview),
                  label: const Text('PREVIEW Y DIAGNÓSTICO DE TICKET'),
                  onPressed: () async {
                    // #76: the regime can change outside this screen
                    // (Business Profile). Re-read it from the source of
                    // truth so the preview shows the regime the owner last
                    // saved, not this screen's load-time snapshot.
                    await viewModel.refreshTaxRegime();
                    final taxRegime =
                        TaxRegime.fromString(viewModel.config.taxRegime);
                    if (taxRegime == null) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text(
                            'Empresa sin régimen fiscal DGI configurado. Configure Información de Empresa primero.',
                          ),
                          backgroundColor: Colors.orange,
                        ),
                      );
                      return;
                    }
                    ReceiptPreviewDialog.show(
                      context,
                      initialPaperWidthMm: config.paperWidthMm,
                      initialTaxRegime: taxRegime,
                      printerPort: viewModel.printerPort,
                      // D-17: the preview must show what the paper will
                      // show. The preview and the hardware test print read
                      // the SAME tax regime value at the SAME moment,
                      // freshly from the current source of truth — not from
                      // a stale load-time snapshot — so the two can never
                      // diverge.
                      fiscalAuthorizationNumber: config.dgiAuthorizationCode,
                    );
                  },
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildUnconfiguredProfileCard(
    BuildContext context,
    HardwareSettingsViewModel viewModel,
  ) {
    return Card(
      color: Colors.orange.withOpacity(0.08),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.warning_amber_rounded,
                  color: Colors.orange,
                  size: 28,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Perfil de impresora sin configurar',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: Colors.orange.shade900,
                        ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'Este terminal nunca configuró su perfil de impresión. '
              'Mientras no lo confirme, el terminal no imprimirá '
              'correctamente. Seleccione el controlador y el ancho de papel '
              'y confirme para habilitar la impresión.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              key: const Key('confirm_printer_profile_button'),
              icon: const Icon(Icons.check_circle),
              label: const Text('CONFIRMAR PERFIL DE IMPRESORA'),
              onPressed: viewModel.canConfirmPrinterProfile
                  ? () => viewModel.confirmPrinterProfile()
                  : null,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStatusCard(
    BuildContext context,
    PrinterStatus status,
    HardwareSettingsViewModel viewModel,
  ) {
    Color statusColor;
    String statusTitle;
    String statusDescription;
    IconData statusIcon;

    switch (status) {
      case PrinterStatus.ready:
        statusColor = Colors.green;
        statusTitle = 'Impresora Conectada y Lista';
        statusDescription =
            'El cabezal térmico está disponible y cuenta con papel.';
        statusIcon = Icons.check_circle;
        break;
      case PrinterStatus.outOfPaper:
        statusColor = Colors.red;
        statusTitle = 'Sin Papel';
        statusDescription =
            'La impresora no detecta papel. Inserte un rollo de 58mm.';
        statusIcon = Icons.warning;
        break;
      case PrinterStatus.overheating:
        statusColor = Colors.orange;
        statusTitle = 'Cabezal Sobrecalentado';
        statusDescription =
            'Temperatura alta en cabezal térmico. Espere unos segundos.';
        statusIcon = Icons.thermostat;
        break;
      case PrinterStatus.busy:
        statusColor = Colors.amber;
        statusTitle = 'Impresora Ocupada';
        statusDescription = 'Procesando trabajos en cola.';
        statusIcon = Icons.hourglass_top;
        break;
      case PrinterStatus.offline:
      case PrinterStatus.error:
        statusColor = Colors.blueGrey;
        statusTitle = 'Impresora No Detectada (Modo Simulado Activo)';
        statusDescription =
            'El terminal operará en modo simulado para no interrumpir ventas.';
        statusIcon = Icons.info;
        break;
    }

    // Generic ESC/POS transports only know whether the socket/SPP link is
    // reachable. They cannot sense paper, head temperature or a queue, so the
    // copy must never claim physical printer health.
    final driver = viewModel.config.driverType;
    if (driver == PrinterDriverType.escPosNetwork ||
        driver == PrinterDriverType.escPosBluetooth) {
      if (status == PrinterStatus.ready) {
        statusColor = Colors.green;
        statusTitle = 'Impresora ESC/POS conectada';
        statusDescription =
            'Conexión establecida. Este transporte no informa el estado del '
            'papel; revise el rollo antes de cobrar.';
        statusIcon = Icons.check_circle;
      } else {
        statusColor = Colors.blueGrey;
        statusTitle = 'Impresora ESC/POS no alcanzable';
        statusDescription = driver == PrinterDriverType.escPosNetwork
            ? 'Revise la IP, el puerto y que la impresora esté encendida. '
                  'La venta sigue operando; puede reimprimir cuando vuelva.'
            : 'Revise que la impresora esté encendida y emparejada. '
                  'La venta sigue operando; puede reimprimir cuando vuelva.';
        statusIcon = Icons.print_disabled;
      }
    }

    // Round-2 F-6: the mock adapter reports `ready` unconditionally (it is an
    // in-memory test double), and this card turned that into a PHYSICAL claim
    // — "the thermal head is available and has paper" — on a terminal with no
    // printer at all. The simulator is a legitimate mode, but the DRIVER
    // decides the copy, never the status the double reports.
    if (viewModel.config.driverType == PrinterDriverType.mock) {
      statusColor = Colors.blueGrey;
      statusTitle = 'Modo Simulador — Impresión simulada (solo pruebas / demo)';
      statusDescription =
          'Este terminal no tiene una impresora física configurada: los '
          'comprobantes no se imprimen y no es válida para activación en '
          'producción. Elegí Sunmi V2s o Q80 / iPos cuando la impresora '
          'esté conectada.';
      statusIcon = Icons.info;
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: statusColor.withOpacity(0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: statusColor.withOpacity(0.5)),
      ),
      child: Row(
        children: [
          Icon(statusIcon, color: statusColor, size: 36),
          const SizedBox(width: 16),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  statusTitle,
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 15,
                    color: statusColor.shade900,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  statusDescription,
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade800),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLogoCard(
    BuildContext context,
    PrinterConfig config,
    HardwareSettingsViewModel viewModel,
  ) {
    final hasLogo = config.logoBase64 != null && config.logoBase64!.isNotEmpty;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                // Flexible so a long title + the dimensions chip can never
                // overflow the card on narrow surfaces (the chip only
                // renders when a logo exists).
                Expanded(
                  child: Text(
                    'Logo de la Empresa (Factura Térmica)',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                if (hasLogo)
                  Chip(
                    avatar: const Icon(
                      Icons.check,
                      size: 14,
                      color: Colors.green,
                    ),
                    label: Text(
                      '${config.logoWidth ?? 384}x${config.logoHeight ?? 0} px (1-bit)',
                      style: const TextStyle(fontSize: 11),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Requisitos estrictos para impresión térmica:\n'
              '• Ancho máximo: 384 px (ancho exacto del cabezal de 58 mm)\n'
              '• Formato: PNG monocromático (1-bit / Black & White)\n'
              '• Fondo: Blanco o transparente (con dithering Floyd-Steinberg)',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: Colors.grey.shade700),
            ),
            const SizedBox(height: 12),
            // Company identity parity P4 (S7/L4): the cloud logo adoption
            // affordance. Shown ONLY when the adoption service is wired AND
            // the fiscal snapshot declares a cloud logo — a terminal with no
            // cloud logo (the production tenant today) renders nothing here
            // and nothing is ever written without an explicit human tap.
            if (viewModel.canAdoptCompanyLogo) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.blue.withValues(alpha: 0.06),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: Colors.blue.withValues(alpha: 0.3)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.cloud_done_outlined,
                            size: 18, color: Colors.blue),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'La empresa tiene un logo configurado en la nube.',
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Al aplicarlo se descarga el original, se convierte con el mismo ' 
                      'procesador térmico de esta pantalla y reemplaza SOLO el gráfico: '
                      'tu ancho, alto y switch de impresión locales se conservan.',
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: Colors.grey.shade700),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.download),
                      label: const Text('Aplicar logo de la empresa'),
                      onPressed: viewModel.isLoading
                          ? null
                          : () async {
                              final success = await viewModel.adoptCompanyLogo();
                              if (context.mounted && viewModel.statusMessage != null) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(viewModel.statusMessage!),
                                    backgroundColor: success ? Colors.green : Colors.red,
                                    behavior: SnackBarBehavior.floating,
                                  ),
                                );
                              }
                            },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
            if (hasLogo) ...[
              SwitchListTile(
                title: const Text('Imprimir Logo en Cabecera'),
                subtitle: const Text(
                  'Inserta el gráfico en el encabezado de las facturas DGI.',
                ),
                value: config.isLogoEnabled,
                onChanged: (val) => viewModel.toggleLogoEnabled(val),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  OutlinedButton.icon(
                    icon: const Icon(Icons.upload_file),
                    label: const Text('Reemplazar Logo'),
                    onPressed: () => _showUploadLogoDialog(context, viewModel),
                  ),
                  const SizedBox(width: 12),
                  TextButton.icon(
                    icon: const Icon(Icons.delete_outline, color: Colors.red),
                    label: const Text(
                      'Eliminar Logo',
                      style: TextStyle(color: Colors.red),
                    ),
                    onPressed: () => viewModel.removeLogo(),
                  ),
                ],
              ),
            ] else ...[
              const SizedBox(height: 8),
              ElevatedButton.icon(
                icon: const Icon(Icons.add_photo_alternate),
                label: const Text('Subir Logo PNG (Máx 384 px)'),
                onPressed: () => _showUploadLogoDialog(context, viewModel),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _pickImageFromDevice(
    BuildContext context,
    HardwareSettingsViewModel viewModel,
    ImageSource source,
  ) async {
    try {
      final picker = ImagePicker();
      final pickedFile = await picker.pickImage(
        source: source,
        maxWidth: 384,
        imageQuality: 100,
      );

      if (pickedFile == null) return;

      final bytes = await pickedFile.readAsBytes();
      final error = await viewModel.uploadAndProcessLogo(bytes);

      if (context.mounted) {
        if (error != null) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(error), backgroundColor: Colors.red),
          );
        } else {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Logo cargado y optimizado correctamente.'),
              backgroundColor: Colors.green,
            ),
          );
        }
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al seleccionar imagen: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  void _showUploadLogoDialog(
    BuildContext context,
    HardwareSettingsViewModel viewModel,
  ) {
    showModalBottomSheet(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 16.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Seleccionar Logo para Facturas',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 24.0),
                child: Text(
                  'El logo se optimizará automáticamente a formato monocromático de 1-bit para el cabezal térmico.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Colors.grey),
                ),
              ),
              const SizedBox(height: 16),
              ListTile(
                leading: const CircleAvatar(child: Icon(Icons.photo_library)),
                title: const Text('Galería de Imágenes / Archivos'),
                subtitle: const Text(
                  'Seleccionar imagen PNG/JPEG desde el almacenamiento del dispositivo',
                ),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _pickImageFromDevice(context, viewModel, ImageSource.gallery);
                },
              ),
              ListTile(
                leading: const CircleAvatar(child: Icon(Icons.camera_alt)),
                title: const Text('Tomar Foto con Cámara'),
                subtitle: const Text(
                  'Capturar imagen directamente con la cámara del POS',
                ),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _pickImageFromDevice(context, viewModel, ImageSource.camera);
                },
              ),
              ListTile(
                leading: const CircleAvatar(child: Icon(Icons.code)),
                title: const Text('Pegar Texto Base64'),
                subtitle: const Text('Introducir código Base64 manualmente'),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _showBase64InputDialog(context, viewModel);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showBase64InputDialog(
    BuildContext context,
    HardwareSettingsViewModel viewModel,
  ) {
    final textController = TextEditingController();
    showDialog(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Pegar Logo en Base64'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Pegue los datos Base64 de la imagen PNG.',
                style: TextStyle(fontSize: 12),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: textController,
                maxLines: 4,
                decoration: const InputDecoration(
                  labelText: 'Base64 PNG',
                  hintText: 'iVBORw0KGgoAAAANSUhEUgAAAYAAAA...',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(),
            child: const Text('Cancelar'),
          ),
          ElevatedButton(
            onPressed: () async {
              final text = textController.text.trim();
              if (text.isEmpty) return;
              try {
                final bytes = base64Decode(text);
                final error = await viewModel.uploadAndProcessLogo(
                  Uint8List.fromList(bytes),
                );
                if (dialogCtx.mounted) {
                  Navigator.of(dialogCtx).pop();
                }
                if (error != null && context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(error), backgroundColor: Colors.red),
                  );
                } else if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Logo validado y guardado correctamente.'),
                      backgroundColor: Colors.green,
                    ),
                  );
                }
              } catch (e) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text('Error al decodificar Base64: $e'),
                      backgroundColor: Colors.red,
                    ),
                  );
                }
              }
            },
            child: const Text('Validar y Guardar'),
          ),
        ],
      ),
    );
  }
}

class _NetworkConfigCard extends StatefulWidget {
  const _NetworkConfigCard({required this.viewModel, required this.config});

  final HardwareSettingsViewModel viewModel;
  final PrinterConfig config;

  @override
  State<_NetworkConfigCard> createState() => _NetworkConfigCardState();
}

class _NetworkConfigCardState extends State<_NetworkConfigCard> {
  late final TextEditingController _ipController;
  late final TextEditingController _portController;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _ipController = TextEditingController(text: widget.config.networkIp ?? '');
    _portController = TextEditingController(
      text: widget.config.networkPort.toString(),
    );
  }

  @override
  void didUpdateWidget(covariant _NetworkConfigCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if ((oldWidget.config.networkIp ?? '') !=
        (widget.config.networkIp ?? '')) {
      _ipController.text = widget.config.networkIp ?? '';
    }
    if (oldWidget.config.networkPort != widget.config.networkPort) {
      _portController.text = widget.config.networkPort.toString();
    }
  }

  @override
  void dispose() {
    _ipController.dispose();
    _portController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final port = int.tryParse(_portController.text.trim()) ?? 9100;
    await widget.viewModel.updateNetworkConfig(
      ip: _ipController.text,
      port: port,
    );
    if (!mounted) return;
    setState(() => _saving = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          widget.viewModel.statusMessage ?? 'Conexión de red guardada.',
        ),
        backgroundColor:
            widget.viewModel.printerStatus == PrinterStatus.ready
            ? Colors.green
            : Colors.orange,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Impresora de red (ESC/POS)',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Text(
              'Conectá una impresora Ethernet/WiFi al mismo equipo. '
              'El puerto típico es 9100.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ipController,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                labelText: 'IP o host',
                hintText: '192.168.1.50',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _portController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Puerto',
                hintText: '9100',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  onPressed: _saving ? null : _save,
                  icon: const Icon(Icons.save),
                  label: Text(_saving ? 'Guardando...' : 'Guardar conexión'),
                ),
                OutlinedButton.icon(
                  onPressed: widget.viewModel.isLoading
                      ? null
                      : () => widget.viewModel.refreshHardwareStatus(),
                  icon: const Icon(Icons.network_check),
                  label: const Text('Probar conexión'),
                ),
              ],
            ),
            if (widget.viewModel.statusMessage != null) ...[
              const SizedBox(height: 8),
              Text(
                widget.viewModel.statusMessage!,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            _EscPosCodePageField(
              viewModel: widget.viewModel,
              config: widget.config,
            ),
          ],
        ),
      ),
    );
  }
}

class _BluetoothConfigCard extends StatelessWidget {
  const _BluetoothConfigCard({required this.viewModel, required this.config});

  final HardwareSettingsViewModel viewModel;
  final PrinterConfig config;

  @override
  Widget build(BuildContext context) {
    final selectedAddress = config.bluetoothAddress;
    final availableDevices = viewModel.bluetoothDevices
        .where((device) => device.address != selectedAddress)
        .toList();

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Impresora Bluetooth (ESC/POS)',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Text(
              'Empareje la impresora en Ajustes de Android. NHILOS solo '
              'lista equipos ya emparejados; no hace descubrimiento.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: viewModel.isLoadingBluetoothDevices
                      ? null
                      : () => viewModel.loadBluetoothDevices(),
                  icon: const Icon(Icons.bluetooth_searching),
                  label: const Text('Buscar emparejadas'),
                ),
                if (selectedAddress != null)
                  TextButton.icon(
                    onPressed: () => viewModel.clearBluetoothDevice(),
                    icon: const Icon(Icons.link_off),
                    label: const Text('Olvidar'),
                  ),
              ],
            ),
            if (viewModel.isLoadingBluetoothDevices) ...[
              const SizedBox(height: 12),
              const LinearProgressIndicator(),
            ],
            if (viewModel.bluetoothMessage != null) ...[
              const SizedBox(height: 12),
              Text(
                viewModel.bluetoothMessage!,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: Colors.orange.shade900),
              ),
            ],
            if (selectedAddress != null) ...[
              const SizedBox(height: 12),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.print),
                title: Text(
                  config.bluetoothDeviceName ?? 'Impresora seleccionada',
                ),
                subtitle: Text(selectedAddress),
              ),
            ],
            if (availableDevices.isNotEmpty) ...[
              const SizedBox(height: 8),
              const Divider(),
              ...availableDevices.map(
                (BluetoothPrinterDevice device) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.bluetooth),
                  title: Text(device.name),
                  subtitle: Text(device.address),
                  onTap: () => viewModel.setBluetoothDevice(device),
                ),
              ),
            ],
            _EscPosCodePageField(
              viewModel: viewModel,
              config: config,
            ),
          ],
        ),
      ),
    );
  }
}

/// Character table selector shared by both generic ESC/POS transports.
///
/// The printer decodes bytes through one of its own tables, so the operator has
/// to tell us which one it offers. The card explains the symptom instead of
/// assuming the operator knows what a code page is.
class _EscPosCodePageField extends StatelessWidget {
  const _EscPosCodePageField({required this.viewModel, required this.config});

  final HardwareSettingsViewModel viewModel;
  final PrinterConfig config;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: DropdownButtonFormField<EscPosCodePage>(
        value: EscPosCodePage.fromConfig(config.codePage),
        isExpanded: true,
        decoration: const InputDecoration(
          labelText: 'Tabla de caracteres',
          helperText:
              'Si los acentos salen como símbolos raros, cambie la tabla. '
              'CP850 cubre todos los acentos del ticket y funciona en '
              'impresoras que ignoran el cambio de tabla.',
          helperMaxLines: 2,
          border: OutlineInputBorder(),
        ),
        items: [
          for (final page in EscPosCodePage.values)
            DropdownMenuItem(value: page, child: Text(page.label)),
        ],
        onChanged: (page) {
          if (page != null) viewModel.setCodePage(page);
        },
      ),
    );
  }
}

extension on Color {
  Color get shade900 =>
      this is MaterialColor ? (this as MaterialColor).shade900 : this;
}
