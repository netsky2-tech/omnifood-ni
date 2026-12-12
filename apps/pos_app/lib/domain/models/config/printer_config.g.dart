// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'printer_config.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_$PrinterConfigImpl _$$PrinterConfigImplFromJson(Map<String, dynamic> json) =>
    _$PrinterConfigImpl(
      driverType:
          $enumDecodeNullable(_$PrinterDriverTypeEnumMap, json['driverType']) ??
              PrinterDriverType.sunmiV2s,
      autoPrintInvoice: json['autoPrintInvoice'] as bool? ?? true,
      autoPrintKitchen: json['autoPrintKitchen'] as bool? ?? false,
      openDrawerOnCash: json['openDrawerOnCash'] as bool? ?? true,
      paperWidthMm: json['paperWidthMm'] as int? ?? 58,
      networkIp: json['networkIp'] as String?,
      networkPort: json['networkPort'] as int? ?? 9100,
      bluetoothAddress: json['bluetoothAddress'] as String?,
      bluetoothDeviceName: json['bluetoothDeviceName'] as String?,
      codePage: json['codePage'] as String? ?? 'CP850',
      copies: json['copies'] as int? ?? 1,
      headerBusinessName: json['headerBusinessName'] as String? ?? '',
      headerLegalName: json['headerLegalName'] as String?,
      fiscalRuc: json['fiscalRuc'] as String?,
      dgiAuthorizationCode: json['dgiAuthorizationCode'] as String?,
      legalFooter: json['legalFooter'] as String?,
      taxExemptionReason: json['taxExemptionReason'] as String?,
      headerRuc: json['headerRuc'] as String?,
      headerAddress: json['headerAddress'] as String?,
      headerPhone: json['headerPhone'] as String?,
      taxRegime: json['taxRegime'] as String?,
      logoBase64: json['logoBase64'] as String?,
      logoWidth: json['logoWidth'] as int?,
      logoHeight: json['logoHeight'] as int?,
      isLogoEnabled: json['isLogoEnabled'] as bool? ?? false,
    );

Map<String, dynamic> _$$PrinterConfigImplToJson(_$PrinterConfigImpl instance) =>
    <String, dynamic>{
      'driverType': _$PrinterDriverTypeEnumMap[instance.driverType]!,
      'autoPrintInvoice': instance.autoPrintInvoice,
      'autoPrintKitchen': instance.autoPrintKitchen,
      'openDrawerOnCash': instance.openDrawerOnCash,
      'paperWidthMm': instance.paperWidthMm,
      'networkIp': instance.networkIp,
      'networkPort': instance.networkPort,
      'bluetoothAddress': instance.bluetoothAddress,
      'bluetoothDeviceName': instance.bluetoothDeviceName,
      'codePage': instance.codePage,
      'copies': instance.copies,
      'headerBusinessName': instance.headerBusinessName,
      'headerLegalName': instance.headerLegalName,
      'fiscalRuc': instance.fiscalRuc,
      'dgiAuthorizationCode': instance.dgiAuthorizationCode,
      'legalFooter': instance.legalFooter,
      'taxExemptionReason': instance.taxExemptionReason,
      'headerRuc': instance.headerRuc,
      'headerAddress': instance.headerAddress,
      'headerPhone': instance.headerPhone,
      'taxRegime': instance.taxRegime,
      'logoBase64': instance.logoBase64,
      'logoWidth': instance.logoWidth,
      'logoHeight': instance.logoHeight,
      'isLogoEnabled': instance.isLogoEnabled,
    };

const _$PrinterDriverTypeEnumMap = {
  PrinterDriverType.sunmiV2s: 'SUNMI_V2S',
  PrinterDriverType.escPosNetwork: 'ESCPOS_NETWORK',
  PrinterDriverType.escPosBluetooth: 'ESCPOS_BLUETOOTH',
  PrinterDriverType.mock: 'MOCK',
  PrinterDriverType.iPosQ80: 'IPOS_Q80',
  PrinterDriverType.none: 'NONE',
};
