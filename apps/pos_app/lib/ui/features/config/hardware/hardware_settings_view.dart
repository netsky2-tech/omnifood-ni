import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../../../../domain/models/config/printer_config.dart';
import '../../../../domain/models/config/tax_regime.dart';
import '../../../../domain/ports/printer_port.dart';
import '../../../../data/adapters/printer/unavailable_printer_adapter.dart';
import '../../../widgets/receipt_preview_dialog.dart';
import 'hardware_settings_view_model.dart';

class HardwareSettingsView extends StatelessWidget {
  const HardwareSettingsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Hardware e Impresora'),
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

                // #70 T1: a persisted 'Red TCP/IP' profile has no working
                // driver in this version. Never present it as a printer.
                if (viewModel.isPersistedDriverUnsupported) ...[
                  _buildUnsupportedDriverCard(context),
                  const SizedBox(height: 16),
                ],

                // Driver Selection Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Tipo de Impresora',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Seleccione el tipo de impresora conectada al terminal.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 12),
                        _buildDriverSelector(
                          context: context,
                          selectedDriver: profileUnconfigured
                              ? viewModel.pendingDriverType
                              : (viewModel.isPersistedDriverUnsupported
                                  ? null
                                  : config.driverType),
                          onSelected: profileUnconfigured
                              ? viewModel.selectDriverType
                              : viewModel.setDriverType,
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
                                    'Usar "Sin impresora"',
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
                          'Sin impresora: operación solo digital sin impresora física (activa con advertencia).',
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
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        viewModel.statusMessage ??
                                            (ok ? 'Gaveta abierta' : 'Error'),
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

  Widget _buildUnsupportedDriverCard(BuildContext context) {
    return Card(
      color: Colors.red.withOpacity(0.08),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.error_outline,
                  color: Colors.red,
                  size: 28,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Controlador configurado no disponible: Red TCP/IP',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: Colors.red.shade900,
                        ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              '$kNetworkPrinterUnavailableMessage '
              'Seleccione otro controlador en esta pantalla para poder '
              'imprimir.',
              style: TextStyle(fontSize: 12),
            ),
          ],
        ),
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
              'correctamente. Seleccione el tipo de impresora y el ancho de papel '
              'y confirme para continuar.',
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
        statusTitle = 'Impresora No Detectada';
        statusDescription =
            'No se detectó una impresora activa en este dispositivo. Las ventas '
            'continúan sin interrupciones, pero no se imprimirán tickets.';
        statusIcon = Icons.info;
        break;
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
          'Este terminal está en modo simulador: los comprobantes no se '
          'imprimen en papel y este modo no es válido para activación en '
          'producción. Seleccioná una impresora integrada compatible o '
          '"Sin impresora" según tu equipo.';
      statusIcon = Icons.info;
    } else if (viewModel.config.driverType == PrinterDriverType.none) {
      statusColor = Colors.blueGrey;
      statusTitle = 'Modo sin impresora';
      statusDescription =
          'Operación solo digital sin impresora física. Las ventas y '
          'comprobantes se registran con normalidad en el terminal.';
      statusIcon = Icons.phonelink_setup;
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

  Widget _buildDriverSelector({
    required BuildContext context,
    required PrinterDriverType? selectedDriver,
    required ValueChanged<PrinterDriverType> onSelected,
  }) {
    const options = <({PrinterDriverType value, String label, IconData icon})>[
      (
        value: PrinterDriverType.sunmiV2s,
        label: 'Portátil',
        icon: Icons.phone_android,
      ),
      (
        value: PrinterDriverType.mock,
        label: 'Simulador',
        icon: Icons.computer,
      ),
      (
        value: PrinterDriverType.iPosQ80,
        label: 'Mostrador',
        icon: Icons.point_of_sale,
      ),
      (
        value: PrinterDriverType.none,
        label: 'Sin impresora',
        icon: Icons.print_disabled,
      ),
    ];

    final colorScheme = Theme.of(context).colorScheme;

    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth >= 560 ? 4 : 2;
        const spacing = 10.0;
        final tileWidth =
            (constraints.maxWidth - spacing * (columns - 1)) / columns;

        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: options.map((option) {
            final isSelected = selectedDriver == option.value;
            final foregroundColor = isSelected
                ? colorScheme.onSecondaryContainer
                : colorScheme.onSurfaceVariant;

            return SizedBox(
              width: tileWidth,
              child: Semantics(
                button: true,
                selected: isSelected,
                child: Material(
                  color: isSelected
                      ? colorScheme.secondaryContainer
                      : colorScheme.surface,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: BorderSide(
                      color: isSelected
                          ? colorScheme.primary
                          : colorScheme.outlineVariant,
                      width: isSelected ? 1.5 : 1.0,
                    ),
                  ),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => onSelected(option.value),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 52),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 10,
                        ),
                        child: Row(
                          children: [
                            Icon(option.icon, size: 18, color: foregroundColor),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                option.label,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context)
                                    .textTheme
                                    .labelLarge
                                    ?.copyWith(
                                      fontSize: 13,
                                      color: foregroundColor,
                                      fontWeight: isSelected
                                          ? FontWeight.w600
                                          : FontWeight.w500,
                                    ),
                              ),
                            ),
                            if (isSelected) ...[
                              const SizedBox(width: 4),
                              Icon(
                                Icons.check_circle,
                                size: 18,
                                color: colorScheme.primary,
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          }).toList(),
        );
      },
    );
  }
}

extension on Color {
  Color get shade900 =>
      this is MaterialColor ? (this as MaterialColor).shade900 : this;
}
