(function () {
  "use strict";
  var CFG = window.DOORLOCK_CONFIG;
  var L = window.DoorLogic;
  var native = window.Android || null;
  var $ = function (s) {
    return document.querySelector(s);
  };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }

  /* ---------- icons ---------- */
  var P = {
    lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock:
      '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.4-2.1"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    sliders:
      '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    back: '<path d="M21 5H9l-6 7 6 7h12z"/><path d="M12 9l5 6M17 9l-5 6"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    bt: '<path d="M7 7l10 10-5 5V2l5 5L7 17"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    keypad:
      '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    spk: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
    spkoff: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  };
  function ic(n, size, sw, col) {
    return (
      '<svg width="' +
      (size || 22) +
      '" height="' +
      (size || 22) +
      '" viewBox="0 0 24 24" fill="none" stroke="' +
      (col || "currentColor") +
      '" stroke-width="' +
      (sw || 2) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      P[n] +
      "</svg>"
    );
  }

  /* ---------- state ---------- */
  var S = {
    screen: "home",
    sheet: null,
    sheetData: null,
    conn: "off",
    devName: "",
    devAddr: "",
    silent: false,
    fw: 0,
    cfg: null,
    st: { door: "L", ring: 0, lock: 0, wrong: 0, at: 0 },
    events: [],
    filter: "all",
    guests: null,
    auth: { code: null, at: 0 },
    entry: "",
    devices: null,
    sel: "",
    busy: {},
    reconnect: 0,
    connecting: false,
    voiceOn: store("dl_voice") !== "0",
    btOn: true,
    perm: true,
    listening: false,
    serialOk: false,
  };
  try {
    S.events = JSON.parse(store("dl_events") || "[]") || [];
  } catch (e) {
    S.events = [];
  }
  var T = null,
    lineBuf = L.LineBuffer();
  var q = [],
    inflight = null,
    lastRx = 0,
    silentCount = 0,
    kaTimer = 0,
    reconTimer = 0,
    reconToken = 0,
    toastTimer = 0;
  var tmpGuests = null,
    incoming = null;

  /* ---------- helpers ---------- */
  function now() {
    return Date.now();
  }
  function today() {
    var d = new Date();
    return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate() };
  }
  function toast(msg, bad) {
    var t = $("#toast");
    t.textContent = msg;
    t.className = "toast on" + (bad ? " bad" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.className = "toast";
    }, 2800);
  }
  function lockLeft() {
    if (!S.st.lock) return 0;
    return Math.max(0, S.st.lock - Math.floor((now() - S.st.at) / 1000));
  }
  function mmss(s) {
    return L.pad2(Math.floor(s / 60)) + ":" + L.pad2(s % 60);
  }
  function authValid() {
    return !!S.auth.code && now() - S.auth.at < CFG.AUTH_IDLE_MS && S.conn === "on";
  }
  function saveEvents() {
    store("dl_events", JSON.stringify(S.events.slice(0, 100)));
  }

  /* ---------- transports ---------- */
  function makeNative() {
    var pend = null;
    window.__native = window.__native || {};
    window.__native.onState = function (state, msg) {
      if (state === "connected") {
        if (pend) {
          var p = pend;
          pend = null;
          p.ok(msg || "HC-05");
        }
      } else if (state === "failed") {
        if (pend) {
          var f = pend;
          pend = null;
          f.fail(new Error(msg || "failed"));
        }
      } else if (state === "disconnected") {
        if (S.conn === "on") linkLost("Connection lost");
      }
    };
    window.__native.onData = function (text) {
      onChunk(text);
    };
    return {
      list: function () {
        try {
          return JSON.parse(native.getPaired());
        } catch (e) {
          return null;
        }
      },
      connect: function (addr) {
        return new Promise(function (ok, fail) {
          pend = { ok: ok, fail: fail };
          native.connect(addr);
        });
      },
      send: function (t) {
        return !!native.send(t);
      },
      close: function () {
        try {
          native.disconnect();
        } catch (e) {}
      },
    };
  }
  function makeSerial() {
    var port = null,
      writer = null,
      reader = null,
      enc = new TextEncoder(),
      dec = new TextDecoder(),
      alive = false;
    function loop() {
      reader = port.readable.getReader();
      (function pump() {
        reader
          .read()
          .then(function (r) {
            if (r.done) {
              if (alive) {
                alive = false;
                linkLost("Connection lost");
              }
              return;
            }
            onChunk(dec.decode(r.value));
            pump();
          })
          .catch(function () {
            if (alive) {
              alive = false;
              linkLost("Connection lost");
            }
          });
      })();
    }
    return {
      list: function () {
        return null;
      },
      connect: function () {
        return navigator.serial
          .requestPort()
          .then(function (p) {
            port = p;
            return port.open({ baudRate: CFG.BAUD });
          })
          .then(function () {
            writer = port.writable.getWriter();
            alive = true;
            loop();
            return "HC-05";
          });
      },
      send: function (t) {
        if (!writer) return false;
        writer.write(enc.encode(t)).catch(function () {});
        return true;
      },
      close: function () {
        alive = false;
        var r = reader,
          w = writer,
          p = port;
        reader = writer = port = null;
        Promise.resolve()
          .then(function () {
            if (r) return r.cancel().catch(function () {});
          })
          .then(function () {
            if (r)
              try {
                r.releaseLock();
              } catch (e) {}
            if (w)
              try {
                w.releaseLock();
              } catch (e) {}
          })
          .then(function () {
            if (p) return p.close();
          })
          .catch(function () {});
      },
    };
  }
  if (native) T = makeNative();
  else if (navigator.serial) {
    T = makeSerial();
    S.serialOk = true;
  }

  /* ---------- request / reply ---------- */
  function onChunk(text) {
    L.LineBuffer && lineBuf.feed(text).forEach(onLine);
  }
  function request(line) {
    return new Promise(function (res, rej) {
      if (S.conn !== "on") {
        rej({ offline: true });
        return;
      }
      q.push({ line: line, res: res, rej: rej });
      pump();
    });
  }
  function pump() {
    if (inflight || !q.length || S.conn !== "on") return;
    inflight = q.shift();
    var job = inflight;
    if (!T.send(job.line + "\n")) {
      inflight = null;
      job.rej({ offline: true });
      linkLost("Connection lost");
      return;
    }
    job.timer = setTimeout(function () {
      if (inflight !== job) return;
      inflight = null;
      silentCount++;
      job.rej({ timeout: true });
      if (silentCount >= 2 && !S.silent && !S.probing && S.conn === "on")
        linkLost("The door stopped answering");
      pump();
    }, CFG.REPLY_TIMEOUT_MS);
  }
  function failAll(why) {
    if (inflight) {
      clearTimeout(inflight.timer);
      var j = inflight;
      inflight = null;
      j.rej(why);
    }
    var l = q;
    q = [];
    l.forEach(function (j) {
      j.rej(why);
    });
  }
  function onLine(line) {
    lastRx = now();
    silentCount = 0;
    var m = L.parseLine(line);
    if (S.silent && S.conn === "on" && m.t !== "unknown") {
      S.silent = false;
      handshake();
    }
    switch (m.t) {
      case "cfg":
        S.cfg = m;
        if (S.screen !== "home") render();
        else updateHome();
        break;
      case "st":
        S.st = { door: m.door, ring: m.ring, lock: m.lock, wrong: m.wrong, at: now() };
        if (S.screen === "home" || S.screen === "settings") render();
        break;
      case "ev":
        addEvent(m);
        break;
      case "log":
        incoming = [];
        break;
      case "gl":
        tmpGuests = [];
        break;
      case "g":
        if (tmpGuests) tmpGuests.push(m);
        break;
      case "ver":
        S.fw = m.v;
        break;
      case "ready":
        S.auth = { code: null, at: 0 };
        if (S.conn === "on") {
          toast("The door restarted");
          handshake();
        }
        break;
    }
    if ((m.t === "ok" || m.t === "err" || m.t === "pong") && inflight) {
      if (m.t === "err" && m.what === "LONG") return;
      var j = inflight;
      inflight = null;
      clearTimeout(j.timer);
      if (m.t === "ok" && m.what === "LOG") finishLog();
      if (m.t === "ok" && m.what === "GLIST") {
        S.guests = (tmpGuests || []).sort(function (a, b) {
          return a.idx - b.idx;
        });
        tmpGuests = null;
        if (S.screen === "access") render();
      }
      j.res(m);
      pump();
    }
  }
  function addEvent(ev) {
    if (incoming) incoming.push(ev);
    S.events = L.mergeEvents(S.events, [ev]);
    saveEvents();
    if (S.screen === "activity" || S.screen === "home") render();
  }
  function finishLog() {
    var inc = incoming || [];
    incoming = null;
    var maxCache = S.events.reduce(function (a, e) {
      return Math.max(a, e.seq);
    }, 0);
    var maxInc = inc.reduce(function (a, e) {
      return Math.max(a, e.seq);
    }, 0);
    if (!inc.length || maxInc < maxCache - 60000) S.events = [];
    else if (maxInc < maxCache && inc.length) S.events = [];
    S.events = L.mergeEvents(S.events, inc);
    saveEvents();
    if (S.screen === "activity" || S.screen === "home") render();
  }

  /* ---------- connection ---------- */
  function handshake() {
    silentCount = 0;
    S.probing = true;
    request(L.cmd.get())
      .catch(function (e) {
        if (e && e.timeout) return request(L.cmd.get());
        throw e;
      })
      .then(function (m) {
        if (m.t !== "ok") throw m;
        S.probing = false;
        return request(L.cmd.time(new Date()));
      })
      .then(function () {
        return request(L.cmd.log());
      })
      .then(function () {
        if (S.fw && S.fw < 2) toast("Door firmware is old. Upload the new Door_Lock.ino", true);
        render();
      })
      .catch(function (e) {
        S.probing = false;
        if (e && e.timeout && S.conn === "on") {
          S.silent = true;
          silentCount = 0;
          render();
        }
      });
  }
  function startKeepalive() {
    clearInterval(kaTimer);
    kaTimer = setInterval(function () {
      if (S.conn !== "on") return;
      if (now() - lastRx > CFG.KEEPALIVE_MS && !inflight && !q.length)
        request(L.cmd.ping()).catch(function () {});
    }, 2000);
  }
  function resetLink() {
    failAll({ offline: true });
    lineBuf.reset();
    incoming = null;
    tmpGuests = null;
    silentCount = 0;
    S.auth = { code: null, at: 0 };
    S.silent = false;
    S.probing = false;
  }
  function connectOnce(addr) {
    return T.connect(addr);
  }
  function connectTo(dev, opts) {
    opts = opts || {};
    if (!T || S.connecting) return;
    S.connecting = true;
    S.conn = "connecting";
    S.devAddr = dev.address || "";
    S.devName = dev.name || "HC-05";
    render();
    var tries = 0,
      token = ++reconToken;
    (function attempt() {
      tries++;
      connectOnce(dev.address)
        .then(function (name) {
          if (token !== reconToken) {
            T.close();
            return;
          }
          S.connecting = false;
          S.conn = "on";
          S.devName = dev.name || name || "HC-05";
          store("dl_last", JSON.stringify({ address: dev.address || "", name: S.devName }));
          lastRx = now();
          startKeepalive();
          S.screen = "home";
          render();
          handshake();
        })
        .catch(function (e) {
          if (token !== reconToken) return;
          if (tries < 3 && !(e && e.name === "NotFoundError")) {
            setTimeout(attempt, 1200);
            return;
          }
          S.connecting = false;
          S.conn = "off";
          var m =
            e && e.name === "NotFoundError"
              ? null
              : "Could not connect. Is the HC-05 powered and paired?";
          if (e && e.name === "InvalidStateError")
            m = "The port is busy. Close the Serial Monitor and try again.";
          S.screen = "connect";
          render();
          if (m) toast(m, true);
        });
    })();
  }
  function linkLost(msg) {
    if (S.conn !== "on") return;
    resetLink();
    try {
      T.close();
    } catch (e) {}
    S.conn = "lost";
    S.reconnect = 0;
    toast(msg || "Connection lost", true);
    render();
    reconnect();
  }
  function reconnect() {
    var token = ++reconToken;
    clearTimeout(reconTimer);
    (function next() {
      if (token !== reconToken) return;
      S.reconnect++;
      if (S.reconnect > CFG.RECONNECT_TRIES || (!S.devAddr && !S.serialOk)) {
        giveUp();
        return;
      }
      render();
      reconTimer = setTimeout(function () {
        if (token !== reconToken) return;
        if (!S.devAddr) {
          giveUp();
          return;
        }
        connectOnce(S.devAddr)
          .then(function () {
            if (token !== reconToken) {
              T.close();
              return;
            }
            S.conn = "on";
            lastRx = now();
            startKeepalive();
            render();
            handshake();
            toast("Reconnected");
          })
          .catch(function () {
            next();
          });
      }, CFG.RECONNECT_GAP_MS);
    })();
  }
  function giveUp() {
    S.conn = "off";
    S.screen = "connect";
    render();
    toast("Could not reach the door. Check the power and try again.", true);
  }
  function disconnect() {
    reconToken++;
    clearTimeout(reconTimer);
    var was = S.conn;
    resetLink();
    clearInterval(kaTimer);
    if (T) T.close();
    S.conn = "off";
    S.connecting = false;
    if (was !== "off") toast("Disconnected");
    render();
  }

  /* ---------- door actions ---------- */
  function feedback(m, fromAuth) {
    if (m.t === "err") {
      if (!fromAuth && (m.what === "CODE" || m.what === "GUEST" || m.what === "AUTH")) shakeDots();
      toast(L.errText(m), true);
    }
  }
  function shakeDots() {
    var d = $("#dots");
    if (!d) return;
    d.classList.remove("shake");
    void d.offsetWidth;
    d.classList.add("shake");
    if (navigator.vibrate) navigator.vibrate(120);
  }
  function sendDoor(kind, voiceCode, voice) {
    var code = voiceCode || S.entry;
    if (!L.isCode(code)) {
      shakeDots();
      toast("Enter the 4 digit code first", true);
      return;
    }
    request(kind === "open" ? L.cmd.open(code, voice) : L.cmd.close(code, voice))
      .then(function (m) {
        S.entry = "";
        updateDots();
        if (m.t === "ok") toast(kind === "open" ? "Door opened" : "Door locked");
        else feedback(m);
      })
      .catch(function (e) {
        toast(e && e.timeout ? "No answer from the door" : "Not connected", true);
      });
  }
  function silence() {
    request(L.cmd.mute())
      .then(function (m) {
        if (m.t === "ok") toast("Buzzer silenced");
      })
      .catch(function () {
        toast("No answer from the door", true);
      });
  }
  function manage(build) {
    if (!authValid()) {
      return Promise.reject({ auth: true });
    }
    return request(build(S.auth.code)).then(function (m) {
      if (m.t === "err") {
        if (m.what === "AUTH" || m.what === "LOCKOUT") S.auth.code = null;
        throw m;
      }
      S.auth.at = now();
      return m;
    });
  }
  function manageFail(e) {
    if (e && e.auth) {
      openSheet("auth", { then: S.screen });
      return;
    }
    if (e && e.timeout) {
      toast("No answer from the door", true);
      return;
    }
    if (e && e.t === "err") {
      toast(L.errText(e), true);
      return;
    }
    if (e && e.offline) {
      toast("Not connected", true);
      return;
    }
  }
  function setBusy(k, on) {
    S.busy[k] = on;
    render();
  }
  function change(key, build) {
    if (S.busy[key]) return;
    setBusy(key, true);
    manage(build)
      .then(function () {
        setBusy(key, false);
      })
      .catch(function (e) {
        setBusy(key, false);
        manageFail(e);
      });
  }
  function loadGuests() {
    if (!authValid()) return;
    manage(function (c) {
      return L.cmd.glist(c);
    }).catch(function (e) {
      S.guests = S.guests || [];
      manageFail(e);
      if (S.screen === "access") render();
    });
  }

  /* ---------- rendering ---------- */
  function chipHTML(t, kind) {
    return '<span class="chip ' + (kind || "") + '"><i></i>' + esc(t) + "</span>";
  }
  function lastDoorEvent() {
    for (var i = 0; i < S.events.length; i++) {
      var t = S.events[i].type;
      if (t === "O" || t === "C" || t === "A" || t === "N") return S.events[i];
    }
    return null;
  }
  function evAt(ev) {
    if (!ev.ts) return "";
    var p = L.epochToParts(ev.ts);
    return " at " + L.pad2(p.h) + ":" + L.pad2(p.mi);
  }
  function lastText(open) {
    var e = lastDoorEvent();
    if (!e) return open ? "The door is open" : "The door is locked";
    var by = { K: "keypad", P: "phone", V: "voice" }[e.src] || "";
    if (e.type === "O") return "Opened" + (by ? " by " + by : "") + evAt(e);
    if (e.type === "C") return "Closed" + (by ? " by " + by : "") + evAt(e);
    if (e.type === "A") return "Locked by the timer" + evAt(e);
    return "Locked at night" + evAt(e);
  }
  function heroState() {
    if (S.conn === "off") return "off";
    if (S.conn !== "on") return "link";
    if (lockLeft() > 0) return "lockout";
    if (S.st.ring) return "ring";
    if (S.st.door === "O") return "open";
    return "locked";
  }
  function openLeft() {
    var al = S.cfg ? S.cfg.al : 15;
    return Math.max(0, al - Math.floor((now() - S.st.at) / 1000));
  }
  function heroHTML() {
    var hs = heroState(),
      al = S.cfg ? S.cfg.al : 15;
    if (hs === "off" || hs === "link") {
      var title =
        hs === "off"
          ? "Not connected"
          : S.conn === "connecting"
            ? "Connecting..."
            : "Connection lost";
      var sub =
        hs === "off"
          ? "Connect to your door module to start"
          : S.conn === "connecting"
            ? "Talking to " + esc(S.devName || "HC-05")
            : "Trying again, " +
              Math.min(S.reconnect, CFG.RECONNECT_TRIES) +
              " of " +
              CFG.RECONNECT_TRIES;
      var pill =
        hs === "link" && S.conn !== "connecting" ? '<div class="p">Reconnecting...</div>' : "";
      return (
        '<section class="hero off" id="hero"><div class="orb off">' +
        ic("bt", 40, 2.2) +
        '</div><div><div class="t">' +
        title +
        '</div><div class="s">' +
        sub +
        "</div>" +
        pill +
        "</div></section>"
      );
    }
    if (hs === "lockout" || hs === "ring") {
      var lk = lockLeft(),
        w = S.st.wrong;
      var s2 =
        hs === "lockout"
          ? "3 wrong tries. The keypad is locked for " + mmss(lk) + "."
          : S.cfg && S.cfg.lo
            ? Math.max(0, 3 - w) + " tries left before the keypad locks."
            : "Press * on the keypad or silence below.";
      var p2 =
        hs === "ring"
          ? '<button class="pb" data-act="mute">' +
            ic("spkoff", 18, 2.4) +
            "Silence buzzer</button>"
          : '<div class="p">' + (S.st.ring ? "Buzzer ringing" : "Keypad locked") + "</div>";
      return (
        '<section class="hero bad" id="hero"><div class="orb bad">' +
        ic("alert", 38, 2.2) +
        '</div><div><div class="t">Wrong code</div><div class="s">' +
        s2 +
        "</div>" +
        p2 +
        "</div></section>"
      );
    }
    if (hs === "open") {
      var left = openLeft(),
        pct = al ? Math.round((271 * left) / al) : 0;
      return (
        '<section class="hero open" id="hero"><div class="ring"><svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="43" fill="#fff" stroke="#FFEACB" stroke-width="7"/><circle cx="48" cy="48" r="43" fill="none" stroke="#F5B94E" stroke-width="7" stroke-linecap="round" stroke-dasharray="' +
        pct +
        ' 271" transform="rotate(-90 48 48)"/></svg><div class="c">' +
        ic("unlock", 40, 2.2) +
        '</div></div><div><div class="t">Unlocked</div><div class="s">' +
        esc(lastText(true)) +
        '</div><div class="p">Locks again in ' +
        left +
        " s</div></div></section>"
      );
    }
    var pl =
      S.st.wrong > 0
        ? S.st.wrong + (S.st.wrong === 1 ? " wrong try" : " wrong tries")
        : "Auto lock " + al + " s";
    return (
      '<section class="hero" id="hero"><div class="orb">' +
      ic("lock", 40, 2.2) +
      '</div><div><div class="t">Locked</div><div class="s">' +
      esc(lastText(false)) +
      '</div><div class="p">' +
      pl +
      "</div></div></section>"
    );
  }
  function dotsHTML() {
    var bad = heroState() === "lockout" || heroState() === "ring",
      h = "";
    var n = bad && S.entry.length === 0 ? 4 : S.entry.length;
    for (var i = 0; i < 4; i++) h += "<i" + (i < n ? ' class="f"' : "") + "></i>";
    return (
      '<div class="dots' +
      (bad ? " bad" : "") +
      '" id="dots" aria-label="' +
      S.entry.length +
      ' of 4 digits entered">' +
      h +
      "</div>"
    );
  }
  function padHTML(dim) {
    var k = "",
      i;
    for (i = 1; i <= 9; i++)
      k += '<button class="key" data-act="d" data-v="' + i + '">' + i + "</button>";
    k +=
      '<button class="key fn" data-act="del" aria-label="Delete">' + ic("back", 24) + "</button>";
    k += '<button class="key" data-act="d" data-v="0">0</button>';
    k +=
      '<button class="key fn" data-act="voice" aria-label="Voice command"' +
      (S.voiceOn ? "" : " disabled") +
      ">" +
      ic("mic", 24) +
      "</button>";
    return '<div class="pad' + (dim ? " dim" : "") + '" id="pad">' + k + "</div>";
  }
  function homeHTML() {
    var hs = heroState(),
      h = heroHTML();
    var offline = hs === "off" || hs === "link";
    var dim = offline || hs === "lockout";
    var acts;
    if (hs === "off")
      acts = '<button class="btn" data-act="goconnect">' + ic("bt", 22) + "Connect</button>";
    else if (hs === "lockout")
      acts =
        (S.st.ring
          ? '<button class="btn bad" data-act="mute">' +
            ic("spkoff", 22, 2.2) +
            "Silence buzzer</button>"
          : "") +
        '<div class="small" style="margin-top:' +
        (S.st.ring ? "-8px" : "0") +
        '">' +
        (S.st.ring
          ? "Also stops by itself when the lockout ends"
          : "The keypad opens again when the timer ends") +
        "</div>";
    else {
      var op = S.st.door === "L";
      acts =
        '<div class="acts"><button class="btn' +
        (op ? "" : " ghost") +
        '" data-act="open"' +
        (dim ? " disabled" : "") +
        ">" +
        ic("unlock", 22, 2.2) +
        'Open</button><button class="btn' +
        (op ? " ghost" : "") +
        '" data-act="close"' +
        (dim ? " disabled" : "") +
        ">" +
        ic("lock", 22, 2.2) +
        "Close</button></div>";
    }
    var warn =
      S.silent && S.conn === "on"
        ? '<div class="note bad">' +
          ic("info") +
          "<span>The door is not answering. Check that the HC-05 RXD wire goes to Arduino D1 and that the new Door_Lock.ino is uploaded.</span></div>"
        : "";
    return h + dotsHTML() + padHTML(dim) + warn + acts;
  }
  function activityHTML() {
    var f = S.filter,
      list = L.filterEvents(S.events, f);
    var chips = [
      ["all", "All"],
      ["open", "Opened"],
      ["close", "Closed"],
      ["wrong", "Wrong"],
    ]
      .map(function (c) {
        return (
          '<button class="fc' +
          (f === c[0] ? " on" : "") +
          '" data-act="filter" data-v="' +
          c[0] +
          '">' +
          c[1] +
          "</button>"
        );
      })
      .join("");
    var body = "";
    if (!list.length)
      body =
        '<div class="mid grow"><div class="big">' +
        ic("list", 52) +
        "</div><h2>No events yet</h2><p>" +
        (S.conn === "on"
          ? "Open or close the door and it shows up here."
          : "Connect to the door to load its record.") +
        "</p></div>";
    else {
      L.groupEvents(list, today(), S.cfg).forEach(function (g) {
        body += '<div class="grp">' + esc(g.label) + "</div>";
        g.items.forEach(function (it) {
          body +=
            '<div class="ev"><div class="ico' +
            (it.d.bad ? " bad" : "") +
            '">' +
            ic(it.d.bad ? "alert" : it.d.kind === "open" ? "unlock" : "lock") +
            '</div><div class="rt"><b>' +
            esc(it.d.title) +
            "</b><span>" +
            esc(it.d.sub) +
            '</span></div><div class="tm">' +
            it.time +
            "</div></div>";
        });
      });
      body += '<div class="grow"></div>';
    }
    return (
      '<div class="chips">' +
      chips +
      "</div>" +
      body +
      '<div class="small">The door keeps its own record of the last 20 events, even while the phone is away.</div>'
    );
  }
  function swHTML(on, act, key, label) {
    return (
      '<button class="sw" role="switch" aria-checked="' +
      (on ? "true" : "false") +
      '" aria-label="' +
      esc(label) +
      '" data-act="' +
      act +
      '"' +
      (S.busy[key] || S.conn !== "on" ? " disabled" : "") +
      "></button>"
    );
  }
  function accessHTML() {
    if (S.conn !== "on")
      return (
        '<div class="mid grow"><div class="big">' +
        ic("key", 52) +
        '</div><h2>Connect first</h2><p>Night lock, allowed hours and guest codes live inside the door. Connect to change them.</p></div><button class="btn" data-act="goconnect">Connect</button>'
      );
    var c = S.cfg || {
      night: 0,
      nh: 23,
      nm: 0,
      hrs: 0,
      fh: 8,
      fm: 0,
      th: 18,
      tm: 0,
      days: 127,
      clock: 1,
    };
    var rules =
      '<div class="card"><div class="row"><button class="row" style="border:0;padding:0;min-height:0;flex:1" data-act="sh-night"><span class="ico">' +
      ic("moon") +
      '</span><span class="rt"><b>Night auto lock</b><span>Lock every day at ' +
      L.pad2(c.nh) +
      ":" +
      L.pad2(c.nm) +
      "</span></span></button>" +
      swHTML(c.night, "tg-night", "night", "Night auto lock") +
      '</div><div class="row"><button class="row" style="border:0;padding:0;min-height:0;flex:1" data-act="sh-hours"><span class="ico">' +
      ic("clock") +
      '</span><span class="rt"><b>Allowed hours</b><span>' +
      esc(L.hoursText(c)) +
      "</span></span></button>" +
      swHTML(c.hrs, "tg-hours", "hours", "Allowed hours") +
      "</div></div>";
    var g = "";
    if (S.guests === null) g = '<div class="skel"></div><div class="skel"></div>';
    else if (!S.guests.length)
      g = '<div class="small" style="padding:6px 0">No guest codes yet</div>';
    else
      S.guests.forEach(function (x) {
        g +=
          '<div class="guest"><div class="ico">' +
          ic("user") +
          '</div><div class="rt"><b>' +
          esc(L.guestShow(x.name)) +
          "</b><span>" +
          esc(L.guestSub(x, today())) +
          '</span></div><div class="gc"><b>' +
          esc(x.code) +
          "</b><span" +
          (x.valid ? "" : ' class="x"') +
          ">" +
          (x.mode === 1 ? "One time" : "Until it expires") +
          '</span></div><button class="ib" data-act="gdel" data-v="' +
          x.idx +
          '" aria-label="Remove ' +
          esc(L.guestShow(x.name)) +
          '">' +
          ic("trash", 20) +
          "</button></div>";
      });
    var clock = c.clock
      ? "Rules and guest codes need the door clock. The phone sets it on every connect. Add a small DS3231 clock module so it also survives a power cut."
      : "The door clock is not set yet, so guest codes and rules are paused. Reconnect to set it.";
    return (
      '<div class="h2">Rules</div>' +
      rules +
      '<div class="h2" style="margin-top:4px">Guest codes</div>' +
      g +
      '<button class="add" data-act="sh-guest">' +
      ic("plus", 20, 2.6) +
      'Add guest code</button><div class="grow"></div><div class="note' +
      (c.clock ? "" : " bad") +
      '">' +
      ic("info") +
      "<span>" +
      clock +
      "</span></div>"
    );
  }
  function settingsHTML() {
    var on = S.conn === "on",
      c = S.cfg;
    var dev =
      '<div class="card"><div class="row"><span class="ico">' +
      ic("bt") +
      '</span><div class="rt"><b>' +
      esc(S.devName || "No device") +
      "</b><span>" +
      (on
        ? S.silent
          ? "Connected, no answer"
          : "Connected, door answers"
        : S.conn === "off"
          ? "Not connected"
          : "Connecting...") +
      '</span></div><button class="btn line" style="height:38px;width:auto;padding:0 16px;border-radius:19px;font-size:14px" data-act="' +
      (on ? "disc" : "goconnect") +
      '">' +
      (on ? "Disconnect" : "Connect") +
      "</button></div></div>";
    var door = "";
    if (on && c) {
      door =
        '<div class="sec">DOOR</div><div class="card">' +
        '<button class="row" data-act="sh-pw"><span class="ico">' +
        ic("keypad") +
        '</span><span class="rt"><b>Change password</b><span>Code stored in the door</span></span><span class="val">' +
        ic("right", 16, 2.4, "#587779") +
        "</span></button>" +
        '<button class="row" data-act="sh-al"><span class="ico">' +
        ic("lock") +
        '</span><span class="rt"><b>Auto lock</b><span>Close again after the door opens</span></span><span class="val">' +
        c.al +
        " s" +
        ic("right", 16, 2.4, "#587779") +
        "</span></button>" +
        '<div class="row"><span class="ico">' +
        ic("alert") +
        '</span><div class="rt"><b>Lockout</b><span>After 3 wrong codes, 30 seconds</span></div>' +
        swHTML(c.lo, "tg-lo", "lo", "Lockout") +
        "</div>" +
        '<div class="row"><span class="ico">' +
        ic("spk") +
        '</span><div class="rt"><b>Buzzer</b><span>Beeps and wrong code alarm</span></div>' +
        swHTML(c.buz, "tg-buz", "buz", "Buzzer") +
        "</div>" +
        '<div class="row"><span class="ico">' +
        ic("mic") +
        '</span><div class="rt"><b>Voice control</b><span>Say open or close with the code</span></div><button class="sw" role="switch" aria-checked="' +
        (S.voiceOn ? "true" : "false") +
        '" aria-label="Voice control" data-act="tg-voice"></button></div></div>';
    } else if (!on) {
      door =
        '<div class="note">' +
        ic("info") +
        "<span>Connect to the door to change its settings.</span></div>";
    }
    return (
      '<div class="sec">DEVICE</div>' +
      dev +
      door +
      '<div class="small">Door Lock 1.0' +
      (S.fw ? ", door firmware " + S.fw : "") +
      "</div>"
    );
  }
  function connectHTML() {
    var h =
      '<div class="h2" style="color:#587779;font-weight:700;font-size:15px">Paired Bluetooth devices</div>';
    if (!native) {
      return (
        h.replace("Paired Bluetooth devices", "Browser connection") +
        '<div class="note">' +
        ic("info") +
        "<span>" +
        (S.serialOk
          ? "Pair the HC-05 in your computer's Bluetooth settings first (PIN 1234 or 0000). Then choose its COM port here."
          : "This browser cannot use Web Serial. Use Chrome or Edge on a computer, or install the Android app.") +
        '</span></div><div class="grow"></div><button class="btn" data-act="serial"' +
        (S.serialOk && !S.connecting ? "" : " disabled") +
        ">" +
        (S.connecting ? "Connecting..." : "Choose COM port") +
        "</button>"
      );
    }
    var list = S.devices;
    var rows = "";
    if (list === null) rows = '<div class="skel"></div>';
    else if (!list.length)
      rows =
        '<div class="note bad">' +
        ic("info") +
        "<span>No paired devices yet. Open Bluetooth settings, pair the HC-05 (PIN 1234 or 0000), then come back.</span></div>";
    else
      list.forEach(function (d) {
        rows +=
          '<button class="dev' +
          (S.sel === d.address ? " sel" : "") +
          '" data-act="pick" data-v="' +
          esc(d.address) +
          '"><span class="ico">' +
          ic("bt") +
          '</span><span class="rt"><b>' +
          esc(d.name) +
          "</b><span>" +
          esc(d.address) +
          '</span></span><span class="tag">Paired</span></button>';
      });
    var sel = (list || []).filter(function (d) {
      return d.address === S.sel;
    })[0];
    return (
      h +
      '<div style="display:flex;flex-direction:column;gap:10px">' +
      rows +
      '</div><div class="note">' +
      ic("info") +
      '<span>Pair the door module once in your phone\'s Bluetooth settings first. The PIN is 1234 or 0000. Then pick it here. The app remembers it and reconnects by itself.</span></div><div class="grow"></div><button class="btn" data-act="doconnect"' +
      (sel && !S.connecting ? "" : " disabled") +
      ">" +
      (S.connecting ? "Connecting..." : "Connect" + (sel ? " to " + esc(sel.name) : "")) +
      '</button><button class="lnk" data-act="btsettings">Open Bluetooth settings</button>'
    );
  }
  function btoffHTML() {
    return (
      '<div class="grow"></div><div class="mid"><div class="big">' +
      ic("bt", 52) +
      '</div><h2>Bluetooth is off</h2><p>Turn Bluetooth on so the app can talk to the door module.</p></div><div class="grow"></div><button class="btn" data-act="btenable">Turn on Bluetooth</button><button class="lnk" data-act="btsettings">Open Bluetooth settings</button>'
    );
  }
  function permHTML() {
    return (
      '<div class="grow"></div><div class="mid"><div class="big">' +
      ic("shield", 52) +
      "</div><h2>Allow nearby devices</h2><p>The app needs this one permission to find and talk to your door module.</p></div>" +
      '<div class="card" style="padding:16px;display:flex;flex-direction:column;gap:14px"><div style="display:flex;gap:14px;align-items:center"><span class="ico">' +
      ic("bt") +
      '</span><div class="rt"><b>Finds your HC-05</b><span>Only paired Bluetooth devices</span></div></div><div style="display:flex;gap:14px;align-items:center"><span class="ico">' +
      ic("lock") +
      '</span><div class="rt"><b>No location is used</b><span>Your position is never read</span></div></div></div><div class="grow"></div><button class="btn" data-act="allow">Allow</button>'
    );
  }

  var TITLES = {
    home: "Door Lock",
    activity: "Activity",
    access: "Access",
    settings: "Settings",
    connect: "Connect",
    btoff: "Door Lock",
    perm: "Door Lock",
  };
  function chipFor() {
    if (S.screen === "perm") return "";
    if (S.conn === "connecting") return chipHTML("Connecting", "off");
    if (S.conn === "lost") return chipHTML("Reconnecting", "off");
    if (S.conn === "off") return chipHTML("Not connected", "off");
    if (S.silent) return chipHTML("No reply", "bad");
    var hs = heroState();
    if (hs === "lockout") return chipHTML("Keypad locked", "bad");
    if (hs === "ring") return chipHTML("Wrong code", "bad");
    if (S.st.door === "O") return chipHTML("Door open", "amb");
    if (S.screen === "access" && S.guests)
      return chipHTML(S.guests.length + (S.guests.length === 1 ? " guest code" : " guest codes"));
    return chipHTML("Connected");
  }
  function render() {
    var m = $("#main"),
      s = S.screen;
    var html = {
      home: homeHTML,
      activity: activityHTML,
      access: accessHTML,
      settings: settingsHTML,
      connect: connectHTML,
      btoff: btoffHTML,
      perm: permHTML,
    }[s]();
    var keep = m.scrollTop;
    m.innerHTML = html;
    m.scrollTop = keep;
    $("#ttl").textContent = TITLES[s];
    $("#chip").innerHTML = chipFor();
    var tabOf = {
      home: "home",
      btoff: "home",
      perm: "home",
      activity: "activity",
      access: "access",
      settings: "settings",
      connect: "settings",
    }[s];
    var tabs = document.querySelectorAll(".tab");
    var icons = { home: "lock", activity: "list", access: "key", settings: "sliders" };
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i],
        id = t.getAttribute("data-tab");
      t.classList.toggle("on", id === tabOf);
      t.querySelector(".pill").innerHTML = ic(icons[id], 22, 2);
    }
    $("#tabs").style.display = s === "perm" ? "none" : "";
  }
  function updateHome() {
    if (S.screen === "home") render();
  }
  function updateDots() {
    var d = $("#dots");
    if (d) d.outerHTML = dotsHTML();
  }
  function tick() {
    if (S.screen !== "home") return;
    var hs = heroState();
    if (hs === "open" || hs === "lockout") {
      var h = $("#hero");
      if (h) h.outerHTML = heroHTML();
    }
  }
  setInterval(tick, 1000);

  /* ---------- sheets ---------- */
  function sheetOpt(label, on, act, v) {
    return (
      '<button class="opt' +
      (on ? " on" : "") +
      '" data-act="' +
      act +
      '" data-v="' +
      v +
      '">' +
      label +
      "<i></i></button>"
    );
  }
  function adotsHTML(n, bad) {
    var h = "";
    for (var i = 0; i < 4; i++) h += "<i" + (i < n ? ' class="f"' : "") + "></i>";
    return (
      '<div class="dots' + (bad ? " bad" : "") + '" id="adots" style="height:34px">' + h + "</div>"
    );
  }
  function apadHTML(act, del) {
    var k = "",
      i;
    for (i = 1; i <= 9; i++)
      k += '<button class="key" data-act="' + act + '" data-v="' + i + '">' + i + "</button>";
    return (
      '<div class="apad"><span></span><button class="key" data-act="' +
      act +
      '" data-v="0">0</button><button class="key fn" data-act="' +
      del +
      '" aria-label="Delete">' +
      ic("back", 22) +
      "</button>" +
      "</div>"
    );
  }
  function fullPad(act, del) {
    var k = "",
      i;
    for (i = 1; i <= 9; i++)
      k += '<button class="key" data-act="' + act + '" data-v="' + i + '">' + i + "</button>";
    k +=
      '<span></span><button class="key" data-act="' +
      act +
      '" data-v="0">0</button><button class="key fn" data-act="' +
      del +
      '" aria-label="Delete">' +
      ic("back", 22) +
      "</button>";
    return '<div class="apad">' + k + "</div>";
  }
  function pad2(n) {
    return L.pad2(n);
  }
  function sheetHTML() {
    var d = S.sheetData || {},
      n = S.sheet,
      c = S.cfg || {};
    var grab = '<div class="grab"></div>';
    if (n === "auth") {
      return (
        grab +
        '<h2>Enter your code</h2><div class="sub">Needed to change the door settings.</div>' +
        adotsHTML((d.entry || "").length, d.bad) +
        '<div class="small" id="amsg" style="min-height:18px;color:#D9546B">' +
        esc(d.msg || "") +
        "</div>" +
        fullPad("ad", "adel") +
        '<button class="lnk" data-act="cancelauth">Cancel</button>'
      );
    }
    if (n === "voice") {
      var r = d.r,
        body = "";
      if (d.state === "listen")
        body =
          '<div class="mic live"><b>' +
          ic("mic", 36, 2.2) +
          '</b></div><div style="text-align:center"><div style="font-size:20px;font-weight:800">Listening...</div><div class="small" style="margin-top:4px">Say "open 1 2 3 4" or "close 1 2 3 4"</div></div>';
      else if (d.state === "heard") {
        var ok = r && r.cmd && r.code;
        body =
          '<div class="mic"><b>' +
          ic("mic", 36, 2.2) +
          '</b></div><div class="heard"><div><small>I heard</small><b>' +
          esc(r.heard || "nothing") +
          '</b></div><span class="tg">' +
          (ok
            ? (r.cmd === "open" ? "Open" : "Close") + ", 4 digits"
            : r.cmd
              ? "Need 4 digits"
              : "No command") +
          "</span></div>" +
          (ok
            ? '<button class="btn" data-act="vsend">' +
              ic(r.cmd === "open" ? "unlock" : "lock", 22, 2.2) +
              "Send " +
              (r.cmd === "open" ? "Open" : "Close") +
              '</button><button class="lnk" data-act="vretry">Say it again</button>'
            : '<button class="btn" data-act="vretry">Try again</button>');
      } else
        body =
          '<div class="mic"><b>' +
          ic("mic", 36, 2.2) +
          '</b></div><div class="note bad">' +
          ic("info") +
          "<span>" +
          esc(d.msg || "I did not catch that.") +
          '</span></div><button class="btn" data-act="vretry">Try again</button>';
      return (
        grab +
        '<div style="display:flex;justify-content:space-between;align-items:center"><h2>Voice command</h2><span class="small">English</span></div>' +
        body +
        '<button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    if (n === "guest") {
      return (
        grab +
        "<h2>Add guest code</h2>" +
        '<div class="fld"><label for="g-name">Name</label><input id="g-name" maxlength="8" value="' +
        esc(d.name) +
        '" autocomplete="off"></div>' +
        '<div class="fld"><label for="g-code">4 digit code</label><div style="display:flex;gap:10px"><input id="g-code" class="code" inputmode="numeric" maxlength="4" value="' +
        esc(d.code) +
        '" autocomplete="off"><button class="btn ghost" style="width:96px;height:54px;font-size:15px" data-act="gnew">New</button></div></div>' +
        '<div class="fld"><label>Works</label><div class="seg"><button data-act="gmode" data-v="1" class="' +
        (d.mode === 1 ? "on" : "") +
        '">One time</button><button data-act="gmode" data-v="2" class="' +
        (d.mode === 2 ? "on" : "") +
        '">Until it expires</button></div></div>' +
        '<div class="fld"><label for="g-until">Valid until</label><input id="g-until" type="datetime-local" value="' +
        esc(d.until) +
        '"><div class="hint" id="ghint">' +
        esc(d.hint || "") +
        "</div></div>" +
        '<button class="btn" data-act="gsave">Save guest code</button><button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    if (n === "pw") {
      var f = function (id, lab) {
        return (
          '<div class="fld"><label for="' +
          id +
          '">' +
          lab +
          '</label><input id="' +
          id +
          '" class="code" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div>'
        );
      };
      return (
        grab +
        "<h2>Change password</h2>" +
        f("p-old", "Current code") +
        f("p-new", "New code") +
        f("p-rep", "Repeat new code") +
        '<div class="small" id="phint" style="color:#587779;text-align:left">The new code is saved inside the door, so it still works after a power cut. Use 4 digits.</div><button class="btn" data-act="pwsave">Save new code</button><button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    if (n === "al") {
      var o = [5, 10, 15, 30, 60]
        .map(function (v) {
          return sheetOpt(v === 60 ? "1 minute" : v + " seconds", d.v === v, "alpick", v);
        })
        .join("");
      return (
        grab +
        '<h2>Auto lock</h2><div class="sub">Lock again after the door opens</div>' +
        o +
        '<button class="btn" data-act="alsave">Save</button>'
      );
    }
    if (n === "hours") {
      var names = ["M", "T", "W", "T", "F", "S", "S"],
        dh = "";
      for (var i = 0; i < 7; i++)
        dh +=
          '<button data-act="hday" data-v="' +
          i +
          '" class="' +
          (d.days & (1 << i) ? "on" : "") +
          '" aria-label="' +
          ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i] +
          '">' +
          names[i] +
          "</button>";
      return (
        grab +
        '<h2>Allowed hours</h2><div class="sub">Guest codes work only inside this time. Your own code always works.</div>' +
        '<div class="two"><div class="fld"><label for="h-from">From</label><input id="h-from" type="time" value="' +
        d.from +
        '"></div><div class="fld"><label for="h-to">To</label><input id="h-to" type="time" value="' +
        d.to +
        '"></div></div>' +
        '<div class="fld"><label>Days</label><div class="days">' +
        dh +
        '</div></div><div class="small" id="hhint" style="color:#D9546B;min-height:18px"></div><button class="btn" data-act="hsave">Save hours</button><button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    if (n === "night") {
      return (
        grab +
        '<h2>Night auto lock</h2><div class="sub">The door locks itself at this time every day.</div>' +
        '<div class="fld"><label for="n-at">Lock at</label><input id="n-at" type="time" value="' +
        d.at +
        '"></div><button class="btn" data-act="nsave">Save</button><button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    if (n === "confirm") {
      return (
        grab +
        "<h2>" +
        esc(d.title) +
        '</h2><div class="sub">' +
        esc(d.text) +
        '</div><button class="btn bad" data-act="cdo">' +
        esc(d.go) +
        '</button><button class="lnk" data-act="closesheet">Cancel</button>'
      );
    }
    return "";
  }
  function renderSheet() {
    $("#sheet").innerHTML = sheetHTML();
  }
  function openSheet(name, data) {
    S.sheet = name;
    S.sheetData = data || {};
    if (name === "guest") {
      var t = new Date(),
        u = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 18, 0);
      if (u.getTime() - t.getTime() < 3600000) u = new Date(u.getTime() + 86400000);
      var ex = (S.guests || []).map(function (g) {
        return g.code;
      });
      S.sheetData = { name: "Guest", code: L.randomCode(ex), mode: 1, until: toLocalInput(u) };
    }
    if (name === "al") S.sheetData = { v: S.cfg ? S.cfg.al : 15 };
    if (name === "hours")
      S.sheetData = {
        from: pad2(S.cfg.fh) + ":" + pad2(S.cfg.fm),
        to: pad2(S.cfg.th) + ":" + pad2(S.cfg.tm),
        days: S.cfg.days,
      };
    if (name === "night") S.sheetData = { at: pad2(S.cfg.nh) + ":" + pad2(S.cfg.nm) };
    if (name === "auth") S.sheetData = { entry: "", then: (data && data.then) || "home" };
    renderSheet();
    $("#scrim").classList.add("on");
    $("#sheet").classList.add("on");
    var first = $("#sheet input:not([type=hidden])");
    if (first && name !== "guest") {
      /* no autofocus: keeps the keyboard closed until tapped */
    }
  }
  function closeSheet() {
    if (S.sheet === "voice" && native && native.stopListen) {
      try {
        native.stopListen();
      } catch (e) {}
    }
    S.sheet = null;
    S.sheetData = null;
    $("#scrim").classList.remove("on");
    $("#sheet").classList.remove("on");
  }
  function toLocalInput(d) {
    return (
      d.getFullYear() +
      "-" +
      pad2(d.getMonth() + 1) +
      "-" +
      pad2(d.getDate()) +
      "T" +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes())
    );
  }
  function setHint(id, t) {
    var e = $("#" + id);
    if (e) e.textContent = t || "";
  }

  /* ---------- navigation ---------- */
  function go(s) {
    if (S.sheet) closeSheet();
    S.screen = s;
    if (s === "connect") loadDevices();
    render();
    if ((s === "access" || s === "settings") && S.conn === "on") {
      if (!authValid()) openSheet("auth", { then: s });
      else if (s === "access") loadGuests();
    }
  }
  function loadDevices() {
    if (!native) return;
    if (native.hasBtPermission && !native.hasBtPermission()) {
      S.screen = "perm";
      return;
    }
    S.devices = T.list();
    if (S.devices === null) {
      S.screen = "perm";
      return;
    }
    if (
      !S.sel ||
      !S.devices.some(function (d) {
        return d.address === S.sel;
      })
    ) {
      var last = null;
      try {
        last = JSON.parse(store("dl_last") || "null");
      } catch (e) {}
      var m =
        last &&
        S.devices.filter(function (d) {
          return d.address === last.address;
        })[0];
      if (!m)
        m =
          S.devices.filter(function (d) {
            return /^HC|BT|DOOR/i.test(d.name);
          })[0] || (S.devices.length === 1 ? S.devices[0] : null);
      S.sel = m ? m.address : "";
    }
  }

  /* ---------- voice ---------- */
  window.__native = window.__native || {};
  function startVoice() {
    if (!S.voiceOn) {
      toast("Voice control is off in Settings");
      return;
    }
    if (S.conn !== "on") {
      toast("Connect to the door first", true);
      return;
    }
    openSheet("voice", { state: "listen" });
    listen();
  }
  function listen() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (native) {
      try {
        native.listen();
      } catch (e) {
        window.__native.onSpeechError("unavailable");
      }
      return;
    }
    if (!SR) {
      window.__native.onSpeechError("unavailable");
      return;
    }
    var r = new SR();
    r.lang = CFG.SPEECH_LANG;
    r.maxAlternatives = 3;
    r.onresult = function (e) {
      var a = [],
        i;
      for (i = 0; i < e.results[0].length; i++) a.push(e.results[0][i].transcript);
      window.__native.onSpeech(a.join(" | "));
    };
    r.onerror = function (e) {
      window.__native.onSpeechError(e.error || "error");
    };
    r.start();
  }
  window.__native.onSpeech = function (text) {
    if (S.sheet !== "voice") return;
    S.sheetData = { state: "heard", r: L.parseVoice(text) };
    renderSheet();
  };
  window.__native.onSpeechError = function (code) {
    if (S.sheet !== "voice") return;
    var msg = "I did not catch that. Try again.";
    if (code === "9" || code === "not-allowed")
      msg = "Allow the microphone permission, then try again.";
    else if (code === "unavailable" || code === "service-not-allowed")
      msg = "Voice is not available on this phone.";
    else if (code === "network" || code === "2" || code === "1")
      msg = "Voice needs an internet connection.";
    S.sheetData = { state: "err", msg: msg };
    renderSheet();
  };
  function yes(v) {
    return v === true || v === 1 || v === "1" || v === "true";
  }
  window.__native.onPerm = function (granted) {
    if (yes(granted)) {
      S.perm = true;
      boot();
    } else toast("Permission denied. Allow it in the phone settings.", true);
  };
  window.__native.onBt = function (on) {
    on = yes(on);
    S.btOn = on;
    if (on && S.screen === "btoff") boot();
    if (!on && S.conn === "off" && S.screen !== "btoff" && S.screen !== "perm") {
      S.screen = "btoff";
      render();
    }
  };
  window.__native.onBack = function () {
    if (S.sheet) {
      if (S.sheet === "auth") cancelAuth();
      else closeSheet();
      return true;
    }
    if (S.screen !== "home") {
      go("home");
      return true;
    }
    return false;
  };

  /* ---------- actions ---------- */
  function cancelAuth() {
    var then = S.sheetData && S.sheetData.then;
    closeSheet();
    if (then === "access" || then === "settings") go("home");
  }
  function authDigit(v) {
    var d = S.sheetData;
    if (d.entry.length >= 4 || d.busy) return;
    d.entry += v;
    d.msg = "";
    d.bad = false;
    var a = $("#adots");
    if (a) a.outerHTML = adotsHTML(d.entry.length, false);
    setHint("amsg", "");
    if (d.entry.length === 4) {
      d.busy = true;
      var code = d.entry;
      request(L.cmd.auth(code))
        .then(function (m) {
          if (S.sheet !== "auth") return;
          if (m.t === "ok") {
            S.auth = { code: code, at: now() };
            var then = d.then;
            closeSheet();
            render();
            if (then === "access") loadGuests();
          } else {
            d.busy = false;
            d.entry = "";
            d.bad = true;
            var a2 = $("#adots");
            if (a2) {
              a2.outerHTML = adotsHTML(0, true);
              var e = $("#adots");
              e.classList.add("shake");
            }
            setHint("amsg", L.errText(m));
            if (navigator.vibrate) navigator.vibrate(120);
          }
        })
        .catch(function () {
          d.busy = false;
          d.entry = "";
          var a3 = $("#adots");
          if (a3) a3.outerHTML = adotsHTML(0, false);
          setHint("amsg", "No answer from the door");
        });
    }
  }
  function saveGuest() {
    var d = S.sheetData;
    var name = $("#g-name").value.trim(),
      code = $("#g-code").value.trim(),
      until = $("#g-until").value;
    if (!name) {
      setHint("ghint", "Give the guest a short name");
      return;
    }
    if (!L.isCode(code)) {
      setHint("ghint", "The code needs exactly 4 digits");
      return;
    }
    var u = new Date(until);
    if (!until || isNaN(u.getTime()) || u.getTime() <= now()) {
      setHint("ghint", "Pick a time in the future");
      return;
    }
    var g = {
      code: code,
      mode: d.mode,
      y: u.getFullYear(),
      mo: u.getMonth() + 1,
      d: u.getDate(),
      h: u.getHours(),
      mi: u.getMinutes(),
      name: name,
    };
    manage(function (c) {
      return L.cmd.gadd(c, g);
    })
      .then(function () {
        closeSheet();
        toast("Guest code added");
        loadGuests();
      })
      .catch(function (e) {
        if (e && e.t === "err") setHint("ghint", L.errText(e));
        else manageFail(e);
      });
  }
  function savePw() {
    var o = $("#p-old").value,
      n = $("#p-new").value,
      r = $("#p-rep").value;
    if (!L.isCode(o)) return setHint("phint", "Enter your current 4 digit code");
    if (!L.isCode(n)) return setHint("phint", "The new code needs exactly 4 digits");
    if (n !== r) return setHint("phint", "The two new codes do not match");
    if (n === o) return setHint("phint", "The new code is the same as the old one");
    request(L.cmd.pw(o, n))
      .then(function (m) {
        if (m.t === "ok") {
          S.auth = { code: n, at: now() };
          closeSheet();
          toast("Password changed");
        } else {
          var t = L.errText(m);
          if (m.what === "AUTH") t = "The current code is wrong";
          setHint("phint", t);
        }
      })
      .catch(function () {
        setHint("phint", "No answer from the door");
      });
  }
  function saveHours() {
    var f = L.parseTimeInput($("#h-from").value),
      t = L.parseTimeInput($("#h-to").value),
      d = S.sheetData;
    if (!f || !t) return setHint("hhint", "Pick both times");
    if (f.h === t.h && f.mi === t.mi) return setHint("hhint", "From and To cannot be the same");
    if (!d.days) return setHint("hhint", "Pick at least one day");
    manage(function (c) {
      return L.cmd.hours(c, true, f.h, f.mi, t.h, t.mi, d.days);
    })
      .then(function () {
        closeSheet();
        toast("Allowed hours saved");
      })
      .catch(function (e) {
        if (e && e.t === "err") setHint("hhint", L.errText(e));
        else manageFail(e);
      });
  }
  function saveNight() {
    var t = L.parseTimeInput($("#n-at").value);
    if (!t) return;
    manage(function (c) {
      return L.cmd.night(c, true, t.h, t.mi);
    })
      .then(function () {
        closeSheet();
        toast("Night lock saved");
      })
      .catch(manageFail);
  }
  function act(a, v) {
    var cfg = S.cfg;
    switch (a) {
      case "d":
        if (S.entry.length < 4) {
          S.entry += v;
          updateDots();
        }
        break;
      case "del":
        S.entry = S.entry.slice(0, -1);
        updateDots();
        break;
      case "open":
      case "close":
        sendDoor(a);
        break;
      case "mute":
        silence();
        break;
      case "voice":
        startVoice();
        break;
      case "goconnect":
        go("connect");
        break;
      case "filter":
        S.filter = v;
        render();
        break;
      case "pick":
        S.sel = v;
        render();
        break;
      case "doconnect":
        var dv = (S.devices || []).filter(function (d) {
          return d.address === S.sel;
        })[0];
        if (dv) connectTo(dv);
        break;
      case "serial":
        connectTo({ address: "", name: "HC-05" });
        break;
      case "btsettings":
        if (native && native.openBtSettings) native.openBtSettings();
        break;
      case "btenable":
        if (native && native.enableBt) native.enableBt();
        break;
      case "allow":
        if (native && native.requestBtPermission) native.requestBtPermission();
        break;
      case "disc":
        disconnect();
        break;
      case "tg-lo":
        change("lo", function (c) {
          return L.cmd.lo(c, !cfg.lo);
        });
        break;
      case "tg-buz":
        change("buz", function (c) {
          return L.cmd.buz(c, !cfg.buz);
        });
        break;
      case "tg-night":
        change("night", function (c) {
          return L.cmd.night(c, !cfg.night, cfg.nh, cfg.nm);
        });
        break;
      case "tg-hours":
        change("hours", function (c) {
          return L.cmd.hours(c, !cfg.hrs, cfg.fh, cfg.fm, cfg.th, cfg.tm, cfg.days);
        });
        break;
      case "tg-voice":
        S.voiceOn = !S.voiceOn;
        store("dl_voice", S.voiceOn ? "1" : "0");
        render();
        break;
      case "sh-night":
      case "sh-hours":
      case "sh-al":
      case "sh-guest":
      case "sh-pw":
        if (!authValid()) {
          openSheet("auth", { then: S.screen });
          break;
        }
        openSheet(a.slice(3));
        break;
      case "gdel":
        var g = (S.guests || []).filter(function (x) {
          return String(x.idx) === String(v);
        })[0];
        if (g)
          openSheet("confirm", {
            title: "Delete guest code?",
            text: L.guestShow(g.name) + " (" + g.code + ") will stop working.",
            go: "Delete",
            idx: g.idx,
          });
        break;
      case "cdo":
        var idx = S.sheetData.idx;
        manage(function (c) {
          return L.cmd.gdel(c, idx);
        })
          .then(function () {
            closeSheet();
            toast("Guest code deleted");
            loadGuests();
          })
          .catch(function (e) {
            closeSheet();
            manageFail(e);
          });
        break;
      /* sheets */
      case "ad":
        authDigit(v);
        break;
      case "adel":
        var ad = S.sheetData;
        if (ad.entry && !ad.busy) {
          ad.entry = ad.entry.slice(0, -1);
          var el = $("#adots");
          if (el) el.outerHTML = adotsHTML(ad.entry.length, false);
        }
        break;
      case "cancelauth":
        cancelAuth();
        break;
      case "closesheet":
        closeSheet();
        break;
      case "vretry":
        S.sheetData = { state: "listen" };
        renderSheet();
        listen();
        break;
      case "vsend":
        var r = S.sheetData.r;
        closeSheet();
        sendDoor(r.cmd, r.code, true);
        break;
      case "gnew":
        $("#g-code").value = L.randomCode(
          (S.guests || []).map(function (x) {
            return x.code;
          }),
        );
        break;
      case "gmode":
        S.sheetData.mode = +v;
        var bs = document.querySelectorAll('[data-act="gmode"]');
        for (var i = 0; i < bs.length; i++)
          bs[i].classList.toggle("on", bs[i].getAttribute("data-v") === v);
        break;
      case "gsave":
        saveGuest();
        break;
      case "pwsave":
        savePw();
        break;
      case "alpick":
        S.sheetData.v = +v;
        renderSheet();
        break;
      case "alsave":
        var av = S.sheetData.v;
        manage(function (c) {
          return L.cmd.al(c, av);
        })
          .then(function () {
            closeSheet();
            toast("Auto lock saved");
          })
          .catch(function (e) {
            closeSheet();
            manageFail(e);
          });
        break;
      case "hday":
        S.sheetData.days ^= 1 << +v;
        var hb = document.querySelectorAll('[data-act="hday"]');
        for (var j = 0; j < hb.length; j++)
          hb[j].classList.toggle("on", !!(S.sheetData.days & (1 << j)));
        break;
      case "hsave":
        saveHours();
        break;
      case "nsave":
        saveNight();
        break;
    }
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-act]") : null;
    if (t && !t.disabled) {
      act(t.getAttribute("data-act"), t.getAttribute("data-v"));
      return;
    }
    var tab = e.target.closest ? e.target.closest(".tab") : null;
    if (tab) go(tab.getAttribute("data-tab"));
    else if (e.target.id === "scrim") {
      if (S.sheet === "auth") cancelAuth();
      else closeSheet();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (S.sheet || S.screen !== "home") return;
    if (/^[0-9]$/.test(e.key)) act("d", e.key);
    else if (e.key === "Backspace") act("del");
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) lastRx = 0;
  });

  /* ---------- boot ---------- */
  function boot() {
    S.screen = "home";
    if (native) {
      if (native.hasBtPermission && !native.hasBtPermission()) {
        S.screen = "perm";
        render();
        return;
      }
      if (native.isBtOn && !native.isBtOn()) {
        S.screen = "btoff";
        render();
        return;
      }
    }
    var last = null;
    try {
      last = JSON.parse(store("dl_last") || "null");
    } catch (e) {}
    if (T && native && last && last.address) {
      S.devAddr = last.address;
      S.devName = last.name;
      render();
      connectTo(last, { auto: true });
      return;
    }
    S.screen = "connect";
    loadDevices();
    render();
  }
  window.__doorlock = { state: S, boot: boot };
  boot();
})();
