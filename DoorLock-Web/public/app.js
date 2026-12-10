(function () {
  "use strict";
  var CFG = window.DOORLOCK_CONFIG;
  var L = window.DoorLogic;
  var $ = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  var el = {
    app: $("app"), status: $("status"), statusText: $("statusText"), orb: $("orb"),
    state: $("state"), sub: $("sub"), connect: $("btnConnect"), pw: $("pw"),
    open: $("btnOpen"), close: $("btnClose"), speak: $("btnSpeak"), hint: $("hint"),
    demo: $("btnDemo"), toast: $("toast"), sheetBg: $("sheetBg"), devList: $("devList"),
    cancel: $("btnCancel"), row: $("rowBtns")
  };

  var native = window.Android || null;
  var transport = null;
  var busy = false;
  var voiceActive = false;
  var toastTimer = 0;

  /* ---------- UI helpers ---------- */
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove("show"); }, 2600);
  }
  function setSub(t) { el.sub.textContent = t; }
  function setHint(t) { el.hint.textContent = t; }
  function shake() {
    el.pw.classList.remove("shake"); void el.pw.offsetWidth; el.pw.classList.add("shake");
    if (navigator.vibrate) navigator.vibrate(120);
  }
  function setSent(open) {
    el.orb.className = "orb " + (open ? "open" : "closed");
    el.state.textContent = open ? "Open sent" : "Close sent";
    setSub("Code sent to the lock. Check the door");
  }
  function setConnected(on, name) {
    el.status.classList.toggle("on", on);
    el.statusText.textContent = on ? "Connected to " + (name || "HC-05") : "Not connected";
    el.connect.textContent = on ? "Disconnect" : "Connect to HC-05";
    el.open.disabled = el.close.disabled = el.speak.disabled = !on;
    if (!on) { setSub("Connect to HC-05 to start"); setHint("Tap Speak, say open or close"); }
    else { setSub("Ready"); }
  }

  /* ---------- transports ---------- */
  function DemoTransport() {
    var on = false;
    return {
      name: "Demo",
      connect: function () { on = true; return Promise.resolve("Demo"); },
      send: function (t) { console.log("[demo send]", t); return Promise.resolve(true); },
      close: function () { on = false; return Promise.resolve(); },
      isOpen: function () { return on; }
    };
  }

  function SerialTransport() {
    var port = null, writer = null, enc = new TextEncoder();
    return {
      name: "HC-05",
      connect: function () {
        return navigator.serial.requestPort().then(function (p) {
          port = p;
          return port.open({ baudRate: CFG.BAUD });
        }).then(function () {
          writer = port.writable.getWriter();
          port.addEventListener("disconnect", function () { onLost("Connection lost"); });
          return "HC-05";
        });
      },
      send: function (t) {
        if (!writer) return Promise.resolve(false);
        return writer.write(enc.encode(t)).then(function () { return true; }, function () { return false; });
      },
      close: function () {
        var w = writer, p = port; writer = null; port = null;
        return Promise.resolve().then(function () { if (w) { w.releaseLock(); } })
          .then(function () { if (p) return p.close(); }).catch(function () {});
      },
      isOpen: function () { return !!writer; }
    };
  }

  function NativeTransport() {
    var connected = false, pending = null;
    window.__native = window.__native || {};
    window.__native.onState = function (state, msg) {
      if (state === "connected") { connected = true; if (pending) pending.ok(msg || "HC-05"); }
      else if (state === "failed") { connected = false; if (pending) pending.fail(new Error(msg || "failed")); }
      else if (state === "disconnected") { var was = connected; connected = false; if (was) onLost("Connection lost"); }
      if (state !== "disconnected") pending = null;
    };
    return {
      name: "HC-05",
      listDevices: function () {
        try { return JSON.parse(native.getPaired()); } catch (e) { return null; }
      },
      connect: function (address) {
        return new Promise(function (ok, fail) { pending = { ok: ok, fail: fail }; native.connect(address); });
      },
      send: function (t) { return Promise.resolve(!!native.send(t)); },
      close: function () { native.disconnect(); connected = false; return Promise.resolve(); },
      isOpen: function () { return connected && !!native.isConnected(); }
    };
  }

  function onLost(msg) {
    if (!transport) return;
    transport = null;
    setConnected(false);
    toast(msg || "Disconnected");
  }

  /* ---------- connect / disconnect ---------- */
  function connectWith(t, arg, label) {
    el.connect.disabled = true; el.connect.textContent = "Connecting...";
    return t.connect(arg).then(function (name) {
      transport = t; setConnected(true, label || name);
    }).catch(function (e) {
      transport = null; setConnected(false);
      var m = (e && e.name === "NotFoundError") ? null : "Could not connect" + (e && e.message ? ": " + e.message : ". Check HC-05 is paired and powered.");
      if (e && e.name === "InvalidStateError") m = "Port is busy. Close Serial Monitor and try again.";
      if (m) toast(m);
    }).then(function () { el.connect.disabled = false; });
  }

  function showSheet(list) {
    el.devList.innerHTML = "";
    list.forEach(function (d) {
      var b = document.createElement("button");
      b.className = "dev";
      var n = document.createElement("span"); n.textContent = d.name || "Unknown";
      var a = document.createElement("small"); a.textContent = d.address;
      b.appendChild(n); b.appendChild(a);
      b.onclick = function () { hideSheet(); connectWith(NativeTransport(), d.address, d.name); };
      el.devList.appendChild(b);
    });
    el.sheetBg.classList.add("show");
  }
  function hideSheet() { el.sheetBg.classList.remove("show"); }

  el.connect.onclick = function () {
    if (transport) { var t = transport; transport = null; t.close(); setConnected(false); return; }
    if (native) {
      if (native.isBtOn && !native.isBtOn()) { toast("Turn on Bluetooth first"); return; }
      var nt = NativeTransport();
      var list = nt.listDevices();
      if (list === null) { toast("Allow Bluetooth permission and try again"); return; }
      if (!list.length) { toast("Pair HC-05 in phone Bluetooth settings first (PIN 1234 or 0000)"); return; }
      var hc = list.filter(function (d) { return /hc-?0?5/i.test(d.name || ""); });
      if (hc.length === 1) { connectWith(nt, hc[0].address, hc[0].name); return; }
      showSheet(list); return;
    }
    if (navigator.serial) { connectWith(SerialTransport()); return; }
    toast("This browser has no Bluetooth serial. Use Chrome or Edge on a laptop, or the Android app.");
  };
  el.cancel.onclick = hideSheet;
  el.sheetBg.onclick = function (e) { if (e.target === el.sheetBg) hideSheet(); };
  el.demo.onclick = function () {
    if (transport) return;
    connectWith(DemoTransport(), null, "Demo");
  };

  /* ---------- door actions ---------- */
  function perform(action, code) {
    if (!transport || busy) return Promise.resolve(false);
    busy = true;
    var cmd = (action === "open" ? CFG.OPEN_COMMAND : CFG.CLOSE_COMMAND) + code;
    return transport.send(cmd).then(function (ok) {
      busy = false;
      if (!ok) { onLost("Not sent. Connect again."); return false; }
      setSent(action === "open");
      return true;
    });
  }
  function typed(action) {
    var c = L.normalizePass(el.pw.value);
    if (c.length !== CFG.CODE_LENGTH) { shake(); toast("Enter " + CFG.CODE_LENGTH + " digit code"); return; }
    perform(action, c);
  }
  el.open.onclick = function () { typed("open"); };
  el.close.onclick = function () { typed("close"); };

  /* ---------- speech ---------- */
  var speech = (function () {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var job = null;
    window.__native = window.__native || {};
    window.__native.onSpeech = function (t) { if (job) { var j = job; job = null; j.ok(t); } };
    window.__native.onSpeechError = function (code) { if (job) { var j = job; job = null; j.fail({ code: code }); } };
    return {
      supported: function () { return !!native || !!SR; },
      listen: function () {
        return new Promise(function (ok, fail) {
          if (native) { job = { ok: ok, fail: fail }; native.listen(); return; }
          var r = new SR();
          r.lang = CFG.SPEECH_LANG; r.interimResults = false; r.maxAlternatives = 3;
          var done = false;
          r.onresult = function (e) {
            done = true;
            var best = [], res = e.results[0];
            for (var i = 0; i < res.length; i++) best.push(res[i].transcript);
            ok(best.join(" | "));
          };
          r.onerror = function (e) { if (!done) { done = true; fail({ code: e.error }); } };
          r.onend = function () { if (!done) { done = true; fail({ code: "no-speech" }); } };
          try { r.start(); } catch (err) { fail({ code: "start" }); }
        });
      }
    };
  })();

  function speechMessage(e) {
    var c = String(e && e.code);
    if (c === "not-allowed" || c === "service-not-allowed" || c === "permission" || c === "9") return "Allow microphone permission";
    if (c === "no-speech" || c === "6" || c === "7" || c === "nomatch") return "Did not hear anything. Tap Speak and try again";
    if (c === "network" || c === "2" || c === "network-error") return "Speech needs internet on the phone";
    if (c === "unavailable") return "Speech recognition is not available on this device";
    return "Speech did not work. Tap Speak and try again";
  }

  function pickCommand(heard) {
    var parts = String(heard).split(" | "), i, c;
    for (i = 0; i < parts.length; i++) { c = L.parseCommand(parts[i]); if (c) return c; }
    return null;
  }
  function pickCode(heard) {
    var parts = String(heard).split(" | "), i, c;
    for (i = 0; i < parts.length; i++) { c = L.normalizePass(parts[i]); if (c.length === CFG.CODE_LENGTH) return c; }
    return null;
  }

  function listening(on) {
    el.speak.classList.toggle("live", on);
    el.speak.textContent = on ? "Listening..." : "Speak command";
  }

  el.speak.onclick = function () {
    if (!transport || voiceActive) return;
    if (!speech.supported()) { toast("Voice needs Chrome/Edge or the Android app"); return; }
    voiceActive = true;
    var heard;
    listening(true); setHint("Say open or close");
    speech.listen().then(function (t) {
      heard = t;
      var cmd = pickCommand(t);
      if (!cmd) { listening(false); setHint("Heard: " + String(t).split(" | ")[0] + ". Say open or close"); return null; }
      setHint("Heard: " + cmd + ". Now say the code"); setSub("Say the 4 digit code");
      listening(false);
      return sleep(700).then(function () {
        listening(true);
        return speech.listen();
      }).then(function (p) {
        listening(false);
        var code = pickCode(p);
        if (code) { setHint("Code sent to the lock"); return perform(cmd, code); }
        shake(); toast("Say the " + CFG.CODE_LENGTH + " digit code"); setHint("Heard: " + String(p).split(" | ")[0] + ". Tap Speak and try again");
        return null;
      });
    }).catch(function (e) {
      listening(false); setHint(speechMessage(e)); toast(speechMessage(e));
      if (transport) setSub("Ready");
    }).then(function () {
      voiceActive = false; listening(false);
    });
  };

  /* ---------- start ---------- */
  setConnected(false);
  window.__doorlock = { transport: function () { return transport; } };
})();
