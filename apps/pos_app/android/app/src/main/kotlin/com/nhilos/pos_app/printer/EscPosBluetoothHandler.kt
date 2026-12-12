package com.nhilos.pos_app.printer

import android.Manifest
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

class EscPosBluetoothHandler(
    private val activity: Activity,
) : MethodChannel.MethodCallHandler {
    companion object {
        private const val TAG = "NhilosPOSBluetooth"
        private const val CHANNEL_NAME = "com.nhilos.pos/escpos_bluetooth"
        private const val REQUEST_BLUETOOTH_PERMISSIONS = 4103

        /** See [writeChunked]: the class's receive buffer is small. */
        private const val WRITE_CHUNK_BYTES = 2048
        private const val WRITE_CHUNK_DELAY_MS = 20L
        private val SPP_UUID: UUID =
            UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }

    private var channel: MethodChannel? = null
    private val executor = Executors.newSingleThreadExecutor()
    private var pendingPermissionResult: MethodChannel.Result? = null

    @Volatile
    private var socket: BluetoothSocket? = null

    @Volatile
    private var currentAddress: String? = null

    fun register(messenger: BinaryMessenger) {
        channel = MethodChannel(messenger, CHANNEL_NAME).apply {
            setMethodCallHandler(this@EscPosBluetoothHandler)
        }
    }

    fun unregister() {
        channel?.setMethodCallHandler(null)
        channel = null
        closeSocket()
        executor.shutdownNow()
        pendingPermissionResult = null
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "listPairedDevices" -> handleListPairedDevices(result)
            "requestPermissions" -> handleRequestPermissions(result)
            "connect" -> handleConnect(call, result)
            "write" -> handleWrite(call, result)
            "isConnected" -> result.success(isConnected())
            "disconnect" -> {
                closeSocket()
                result.success(true)
            }
            else -> result.notImplemented()
        }
    }

    fun onRequestPermissionsResult(
        requestCode: Int,
        grantResults: IntArray,
    ) {
        if (requestCode != REQUEST_BLUETOOTH_PERMISSIONS) return
        val pending = pendingPermissionResult ?: return
        pendingPermissionResult = null
        pending.success(hasConnectPermission())
    }

    private fun handleListPairedDevices(result: MethodChannel.Result) {
        if (!hasConnectPermission()) {
            result.error(
                "PERMISSION_REQUIRED",
                "Conceda el permiso de Bluetooth para listar las impresoras emparejadas.",
                null,
            )
            return
        }

        val adapter = bluetoothAdapter()
        if (adapter == null) {
            result.error(
                "BLUETOOTH_UNAVAILABLE",
                "Este dispositivo no tiene Bluetooth disponible.",
                null,
            )
            return
        }

        try {
            val devices = adapter.bondedDevices.map { device ->
                mapOf(
                    "name" to (device.name ?: "Impresora Bluetooth"),
                    "address" to device.address,
                )
            }
            result.success(devices)
        } catch (error: SecurityException) {
            result.error(
                "PERMISSION_REQUIRED",
                "Conceda el permiso de Bluetooth para listar las impresoras emparejadas.",
                null,
            )
        } catch (error: Exception) {
            Log.e(TAG, "Error listing paired Bluetooth devices: ${error.message}", error)
            result.error("LIST_FAILED", error.message, null)
        }
    }

    private fun handleRequestPermissions(result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || hasConnectPermission()) {
            result.success(true)
            return
        }

        if (pendingPermissionResult != null) {
            result.error(
                "PERMISSION_PENDING",
                "Ya hay una solicitud de permisos de Bluetooth en curso.",
                null,
            )
            return
        }

        pendingPermissionResult = result
        activity.requestPermissions(
            arrayOf(Manifest.permission.BLUETOOTH_CONNECT),
            REQUEST_BLUETOOTH_PERMISSIONS,
        )
    }

    private fun handleConnect(call: MethodCall, result: MethodChannel.Result) {
        if (!hasConnectPermission()) {
            result.error(
                "PERMISSION_REQUIRED",
                "Conceda el permiso de Bluetooth para conectar la impresora.",
                null,
            )
            return
        }

        val address = call.argument<String>("address")?.trim()
        if (address.isNullOrEmpty()) {
            result.error("INVALID_ARGS", "La dirección Bluetooth es obligatoria.", null)
            return
        }

        val adapter = bluetoothAdapter()
        if (adapter == null) {
            result.error(
                "BLUETOOTH_UNAVAILABLE",
                "Este dispositivo no tiene Bluetooth disponible.",
                null,
            )
            return
        }

        executor.execute {
            val connected = try {
                if (isConnected() && currentAddress == address) {
                    true
                } else {
                    closeSocket()
                    val device = adapter.getRemoteDevice(address)
                    val nextSocket = connectSocket(device)
                    socket = nextSocket
                    currentAddress = address
                    true
                }
            } catch (error: Exception) {
                Log.e(TAG, "Bluetooth connect failed: ${error.message}", error)
                closeSocket()
                false
            }

            activity.runOnUiThread {
                if (connected) {
                    result.success(true)
                } else {
                    result.error(
                        "CONNECT_FAILED",
                        "No se pudo conectar a la impresora Bluetooth. Verifique que esté encendida y emparejada.",
                        null,
                    )
                }
            }
        }
    }

    private fun handleWrite(call: MethodCall, result: MethodChannel.Result) {
        val bytes = call.argument<ByteArray>("bytes")
        if (bytes == null) {
            result.error("INVALID_ARGS", "Los bytes de impresión son obligatorios.", null)
            return
        }

        executor.execute {
            val written = try {
                val current = socket
                if (current == null || !current.isConnected) {
                    false
                } else {
                    writeChunked(current, bytes)
                    true
                }
            } catch (error: Exception) {
                Log.e(TAG, "Bluetooth write failed: ${error.message}", error)
                closeSocket()
                false
            }

            activity.runOnUiThread {
                if (written) {
                    result.success(true)
                } else {
                    result.error(
                        "NOT_CONNECTED",
                        "La impresora Bluetooth no está conectada. Intente la impresión de nuevo.",
                        null,
                    )
                }
            }
        }
    }

    private fun connectSocket(device: BluetoothDevice): BluetoothSocket {        val secure = device.createRfcommSocketToServiceRecord(SPP_UUID)
        try {
            secure.connect()
            return secure
        } catch (error: IOException) {
            try {
                secure.close()
            } catch (_: IOException) {
                // The fallback socket still gets a chance.
            }
        }

        val insecure = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
        insecure.connect()
        return insecure
    }

    private fun bluetoothAdapter(): BluetoothAdapter? =
        (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private fun hasConnectPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun isConnected(): Boolean = socket?.isConnected == true

    /**
     * Sends the job in fixed chunks instead of one large write.
     *
     * Low-cost 58 mm thermal printers have a small receive buffer and no
     * application-level acknowledgement: a single write of a whole receipt (or
     * of a raster logo) can overflow it and the tail of the ticket is lost.
     * Writing 2 KiB at a time with a flush and a short pause lets the printer
     * drain its buffer, which is the accepted practice for this printer class.
     */
    private fun writeChunked(target: BluetoothSocket, bytes: ByteArray) {
        val stream = target.outputStream
        var offset = 0
        while (offset < bytes.size) {
            val end = minOf(offset + WRITE_CHUNK_BYTES, bytes.size)
            stream.write(bytes, offset, end - offset)
            stream.flush()
            offset = end
            if (offset < bytes.size) {
                Thread.sleep(WRITE_CHUNK_DELAY_MS)
            }
        }
    }

    @Synchronized
    private fun closeSocket() {
        try {
            socket?.close()
        } catch (_: Exception) {
            // The socket is already unusable.
        }
        socket = null
        currentAddress = null
    }
}
