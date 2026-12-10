package com.esd.doorlock

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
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

    private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#0F1012"))
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.textZoom = 100
        webView.webViewClient = WebViewClient()
        webView.addJavascriptInterface(Bridge(), "Android")
        setContentView(webView)
        askPermissions()
        webView.loadUrl("file:///android_asset/index.html")
    }

    override fun onDestroy() {
        closeSocket()
        recognizer?.destroy()
        recognizer = null
        super.onDestroy()
    }

    private fun askPermissions() {
        val need = ArrayList<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            need.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= 31 &&
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) {
            need.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (need.isNotEmpty()) requestPermissions(need.toTypedArray(), 1)
    }

    private fun btAllowed(): Boolean {
        return Build.VERSION.SDK_INT < 31 ||
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    }

    private fun adapter(): BluetoothAdapter? {
        val m = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return m?.adapter
    }

    private fun emit(fn: String, vararg args: String) {
        val a = args.joinToString(",") { JSONObject.quote(it) }
        val code = "window.__native&&window.__native.${fn}&&window.__native.${fn}($a)"
        runOnUiThread { webView.evaluateJavascript(code, null) }
    }

    private fun closeSocket() {
        try { output?.close() } catch (_: IOException) {}
        try { socket?.close() } catch (_: IOException) {}
        output = null
        socket = null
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
            askPermissions()
            emit("onSpeechError", "9")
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

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun getPaired(): String {
            if (!btAllowed()) {
                runOnUiThread { askPermissions() }
                return "null"
            }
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
            Thread {
                closeSocket()
                try {
                    val a = adapter() ?: throw IOException("No Bluetooth")
                    a.cancelDiscovery()
                    val dev = a.getRemoteDevice(address)
                    val s = openSocket(dev)
                    socket = s
                    output = s.outputStream
                    emit("onState", "connected", dev.name ?: "HC-05")
                    watch(s)
                } catch (e: Exception) {
                    closeSocket()
                    emit("onState", "failed", e.message ?: "failed")
                }
            }.start()
        }

        private fun watch(s: BluetoothSocket) {
            Thread {
                try {
                    val input = s.inputStream
                    val buf = ByteArray(64)
                    while (input.read(buf) >= 0) { /* HC-05 sends nothing; read blocks until the link drops */ }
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
                o.write(text.toByteArray(Charsets.UTF_8))
                o.flush()
                true
            } catch (e: IOException) {
                closeSocket()
                false
            }
        }

        @JavascriptInterface
        fun isConnected(): Boolean {
            return socket?.isConnected == true && output != null
        }

        @JavascriptInterface
        fun disconnect() {
            closeSocket()
        }

        @JavascriptInterface
        fun listen() {
            runOnUiThread { startListening() }
        }
    }
}
