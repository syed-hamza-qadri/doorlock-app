package com.esd.doorlock

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.OutputStream
import java.util.UUID

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private var recognizer: SpeechRecognizer? = null

    @Volatile private var socket: BluetoothSocket? = null
    @Volatile private var output: OutputStream? = null
    @Volatile private var destroyed = false
    @Volatile private var epoch = 0
    private val writeLock = Any()

    private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    private val btReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != BluetoothAdapter.ACTION_STATE_CHANGED) return
            when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1)) {
                BluetoothAdapter.STATE_OFF -> {
                    val had = socket != null
                    epoch++
                    closeSocket()
                    emit("onBt", "0")
                    if (had) emit("onState", "disconnected", "bt-off")
                }
                BluetoothAdapter.STATE_ON -> emit("onBt", "1")
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        webView.setBackgroundColor(Color.WHITE)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.textZoom = 100
        webView.settings.setSupportZoom(false)
        webView.overScrollMode = WebView.OVER_SCROLL_NEVER
        webView.webViewClient = WebViewClient()
        webView.addJavascriptInterface(Bridge(), "Android")
        setContentView(webView)
        registerReceiver(btReceiver, IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED))
        webView.loadUrl("file:///android_asset/index.html")
    }

    override fun onDestroy() {
        destroyed = true
        try { unregisterReceiver(btReceiver) } catch (_: Exception) {}
        epoch++
        closeSocket()
        recognizer?.destroy()
        recognizer = null
        webView.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        webView.evaluateJavascript(
            "(window.__native&&window.__native.onBack&&window.__native.onBack())||false"
        ) { v -> if (v != "true") moveTaskToBack(true) }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_ENABLE_BT) emit("onBt", if (adapter()?.isEnabled == true) "1" else "0")
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val ok = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
        if (requestCode == REQ_BT_PERM) {
            emit("onPerm", if (ok) "1" else "0")
        } else if (requestCode == REQ_MIC_PERM) {
            if (ok) startListening() else emit("onSpeechError", "9")
        }
    }

    private fun emit(fn: String, vararg args: String) {
        if (destroyed) return
        val a = args.joinToString(",") { JSONObject.quote(it) }
        val code = "window.__native&&window.__native.$fn&&window.__native.$fn($a)"
        runOnUiThread { if (!destroyed) webView.evaluateJavascript(code, null) }
    }

    private fun btAllowed(): Boolean {
        return Build.VERSION.SDK_INT < 31 ||
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    }

    private fun adapter(): BluetoothAdapter? {
        val m = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return m?.adapter
    }

    private fun closeSocket() {
        val o = output
        val s = socket
        output = null
        socket = null
        try { o?.close() } catch (_: IOException) {}
        try { s?.close() } catch (_: IOException) {}
    }

    @SuppressLint("MissingPermission")
    private fun openSocket(dev: BluetoothDevice): BluetoothSocket {
        try {
            val s = dev.createRfcommSocketToServiceRecord(sppUuid)
            s.connect()
            return s
        } catch (first: Exception) {
            val m = dev.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
            val s = m.invoke(dev, 1) as BluetoothSocket
            s.connect()
            return s
        }
    }

    private fun createRecognizer(): SpeechRecognizer {
        val r = SpeechRecognizer.createSpeechRecognizer(this)
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
            override fun onError(error: Int) {
                emit("onSpeechError", error.toString())
            }
            override fun onResults(results: Bundle?) {
                val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                if (list == null || list.isEmpty()) emit("onSpeechError", "7")
                else emit("onSpeech", list.joinToString(" | "))
            }
        })
        recognizer = r
        return r
    }

    private fun startListening() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC_PERM)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emit("onSpeechError", "unavailable")
            return
        }
        val r = recognizer ?: createRecognizer()
        r.cancel()
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
        r.startListening(i)
    }

    inner class Bridge {

        @JavascriptInterface
        fun isBtOn(): Boolean {
            return try { adapter()?.isEnabled == true } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun hasBtPermission(): Boolean = btAllowed()

        @JavascriptInterface
        fun requestBtPermission() {
            runOnUiThread {
                if (btAllowed()) emit("onPerm", "1")
                else requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), REQ_BT_PERM)
            }
        }

        @JavascriptInterface
        fun enableBt() {
            runOnUiThread {
                try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), REQ_ENABLE_BT)
                } catch (e: Exception) {
                    try { startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) } catch (_: Exception) {}
                }
            }
        }

        @JavascriptInterface
        fun openBtSettings() {
            runOnUiThread {
                try { startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) } catch (_: Exception) {}
            }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun getPaired(): String {
            if (!btAllowed()) return "null"
            val arr = JSONArray()
            try {
                val a = adapter()
                if (a != null && a.isEnabled) {
                    for (d in a.bondedDevices) {
                        val o = JSONObject()
                        o.put("name", d.name ?: "Unknown")
                        o.put("address", d.address)
                        arr.put(o)
                    }
                }
            } catch (e: SecurityException) {
                return "null"
            }
            return arr.toString()
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun connect(address: String) {
            val my = ++epoch
            Thread {
                closeSocket()
                try {
                    if (!btAllowed()) throw IOException("Bluetooth permission missing")
                    val a = adapter() ?: throw IOException("No Bluetooth")
                    if (!a.isEnabled) throw IOException("Bluetooth is off")
                    try { a.cancelDiscovery() } catch (_: Exception) {}
                    val dev = a.getRemoteDevice(address)
                    val s = openSocket(dev)
                    if (my != epoch) {
                        try { s.close() } catch (_: IOException) {}
                        return@Thread
                    }
                    socket = s
                    output = s.outputStream
                    reader(s)
                    emit("onState", "connected", dev.name ?: "HC-05")
                } catch (e: Exception) {
                    if (my == epoch) {
                        closeSocket()
                        emit("onState", "failed", e.message ?: "failed")
                    }
                }
            }.start()
        }

        private fun reader(s: BluetoothSocket) {
            Thread {
                try {
                    val input = s.inputStream
                    val buf = ByteArray(256)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        if (n > 0) emit("onData", String(buf, 0, n, Charsets.UTF_8))
                    }
                } catch (e: IOException) {
                }
                if (socket === s) {
                    closeSocket()
                    emit("onState", "disconnected", "")
                }
            }.start()
        }

        @JavascriptInterface
        fun send(text: String): Boolean {
            val o = output ?: return false
            return try {
                synchronized(writeLock) {
                    o.write(text.toByteArray(Charsets.UTF_8))
                    o.flush()
                }
                true
            } catch (e: IOException) {
                false
            }
        }

        @JavascriptInterface
        fun isConnected(): Boolean {
            return socket?.isConnected == true && output != null
        }

        @JavascriptInterface
        fun disconnect() {
            epoch++
            closeSocket()
        }

        @JavascriptInterface
        fun listen() {
            runOnUiThread { startListening() }
        }
    }

    companion object {
        private const val REQ_BT_PERM = 7
        private const val REQ_MIC_PERM = 8
        private const val REQ_ENABLE_BT = 11
    }
}
