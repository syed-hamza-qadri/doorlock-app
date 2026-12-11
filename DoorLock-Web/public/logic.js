(function (root) {
  "use strict";
  var WORDS = {
    zero: "0",
    oh: "0",
    one: "1",
    won: "1",
    two: "2",
    to: "2",
    too: "2",
    three: "3",
    four: "4",
    for: "4",
    five: "5",
    six: "6",
    seven: "7",
    eight: "8",
    nine: "9",
  };
  var DAYN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var MONN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }
  function isCode(s) {
    return /^[0-9]{4}$/.test(String(s));
  }

  function normalizePass(text) {
    var t = String(text || "")
      .toLowerCase()
      .replace(/[a-z]+/g, function (w) {
        return Object.prototype.hasOwnProperty.call(WORDS, w) ? WORDS[w] : w;
      });
    return t.replace(/[^0-9]/g, "");
  }

  function parseCommand(text) {
    var t = String(text || "").toLowerCase();
    if (/\b(open|unlock)\b/.test(t)) return "open";
    if (/\b(close|lock)\b/.test(t)) return "close";
    return null;
  }

  /* "open 1 2 3 4 | open one two three four" -> best reading */
  function parseVoice(text) {
    var alts = String(text || "").split("|");
    var best = null,
      i,
      a,
      cmd,
      code,
      r;
    for (i = 0; i < alts.length; i++) {
      a = alts[i].trim();
      if (!a) continue;
      cmd = parseCommand(a);
      code = normalizePass(a);
      r = { heard: a, cmd: cmd, code: code.length === 4 ? code : "", digits: code.length };
      if (cmd && r.code) return r;
      if (!best || (cmd && !best.cmd)) best = r;
    }
    return best || { heard: "", cmd: null, code: "", digits: 0 };
  }

  function LineBuffer() {
    var buf = "";
    return {
      feed: function (chunk) {
        buf += String(chunk || "");
        var out = [],
          i;
        while ((i = buf.search(/[\r\n]/)) >= 0) {
          var l = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (l) out.push(l);
        }
        if (buf.length > 200) buf = "";
        return out;
      },
      reset: function () {
        buf = "";
      },
    };
  }

  function nums(parts, from, count) {
    var out = [],
      i,
      v;
    for (i = 0; i < count; i++) {
      v = parseInt(parts[from + i], 10);
      if (isNaN(v)) return null;
      out.push(v);
    }
    return out;
  }

  function parseLine(line) {
    var p = String(line || "")
      .trim()
      .split(/\s+/);
    var k = p[0],
      n;
    if (k === "READY") return { t: "ready" };
    if (k === "PONG") return { t: "pong" };
    if (k === "VER") return { t: "ver", v: parseInt(p[1], 10) || 0 };
    if (k === "CFG") {
      n = nums(p, 1, 13);
      if (!n) return { t: "unknown", line: line };
      return {
        t: "cfg",
        al: n[0],
        buz: n[1],
        lo: n[2],
        night: n[3],
        nh: n[4],
        nm: n[5],
        hrs: n[6],
        fh: n[7],
        fm: n[8],
        th: n[9],
        tm: n[10],
        days: n[11],
        clock: n[12],
      };
    }
    if (k === "ST") {
      n = nums(p, 2, 3);
      if (!n || (p[1] !== "L" && p[1] !== "O")) return { t: "unknown", line: line };
      return { t: "st", door: p[1], ring: n[0], lock: n[1], wrong: n[2] };
    }
    if (k === "EV") {
      n = nums(p, 1, 1);
      var m = nums(p, 4, 2);
      if (!n || !m || !p[2] || !p[3]) return { t: "unknown", line: line };
      return { t: "ev", seq: n[0], type: p[2], src: p[3], guest: m[0], ts: m[1] };
    }
    if (k === "LOG") return { t: "log", n: parseInt(p[1], 10) || 0 };
    if (k === "GL") return { t: "gl", n: parseInt(p[1], 10) || 0 };
    if (k === "G") {
      n = nums(p, 1, 1);
      var d = nums(p, 4, 5);
      var c = nums(p, 3, 1);
      if (!n || !d || !c || p.length < 11) return { t: "unknown", line: line };
      return {
        t: "g",
        idx: n[0],
        code: p[2],
        mode: c[0],
        y: d[0],
        mo: d[1],
        d: d[2],
        h: d[3],
        mi: d[4],
        name: p[9],
        valid: parseInt(p[10], 10) === 1,
      };
    }
    if (k === "OK") return { t: "ok", what: p[1] || "", arg: p[2] };
    if (k === "ERR")
      return {
        t: "err",
        what: p[1] || "",
        arg: p[2] === undefined ? undefined : parseInt(p[2], 10),
      };
    return { t: "unknown", line: line };
  }

  var cmd = {
    open: function (code, voice) {
      return "open " + code + (voice ? " v" : "");
    },
    close: function (code, voice) {
      return "close " + code + (voice ? " v" : "");
    },
    time: function (d) {
      return (
        "time " +
        d.getFullYear() +
        " " +
        (d.getMonth() + 1) +
        " " +
        d.getDate() +
        " " +
        d.getHours() +
        " " +
        d.getMinutes() +
        " " +
        d.getSeconds()
      );
    },
    auth: function (c) {
      return "auth " + c;
    },
    pw: function (o, n) {
      return "pw " + o + " " + n;
    },
    al: function (c, s) {
      return "al " + c + " " + s;
    },
    buz: function (c, on) {
      return "buz " + c + " " + (on ? 1 : 0);
    },
    lo: function (c, on) {
      return "lo " + c + " " + (on ? 1 : 0);
    },
    night: function (c, on, h, m) {
      return "night " + c + " " + (on ? 1 : 0) + " " + h + " " + m;
    },
    hours: function (c, on, fh, fm, th, tm, mask) {
      return (
        "hours " + c + " " + (on ? 1 : 0) + " " + fh + " " + fm + " " + th + " " + tm + " " + mask
      );
    },
    gadd: function (c, g) {
      return (
        "gadd " +
        c +
        " " +
        g.code +
        " " +
        g.mode +
        " " +
        g.y +
        " " +
        g.mo +
        " " +
        g.d +
        " " +
        g.h +
        " " +
        g.mi +
        " " +
        guestWire(g.name)
      );
    },
    gdel: function (c, i) {
      return "gdel " + c + " " + i;
    },
    glist: function (c) {
      return "glist " + c;
    },
    get: function () {
      return "get";
    },
    log: function () {
      return "log";
    },
    mute: function () {
      return "mute";
    },
    ping: function () {
      return "ping";
    },
  };

  function guestWire(name) {
    var s = String(name || "Guest")
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^A-Za-z0-9_]/g, "");
    if (!s) s = "Guest";
    return s.slice(0, 8);
  }
  function guestShow(wire) {
    return (
      String(wire || "Guest")
        .replace(/_/g, " ")
        .trim() || "Guest"
    );
  }

  /* Device time is "wall clock seconds since 2000-01-01" (as sent by the phone). */
  function epochToParts(ts) {
    var d = new Date(Date.UTC(2000, 0, 1) + ts * 1000);
    return {
      y: d.getUTCFullYear(),
      mo: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes(),
      s: d.getUTCSeconds(),
    };
  }
  function partsToEpoch(p) {
    return Math.round(
      (Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s || 0) - Date.UTC(2000, 0, 1)) / 1000,
    );
  }
  function dayKey(p) {
    return p.y * 10000 + p.mo * 100 + p.d;
  }

  var SRC = { K: "keypad", P: "phone", V: "voice", S: "the door timer" };
  function describeEvent(ev, cfg) {
    var by = SRC[ev.src] || "phone";
    var who = ev.guest ? "Guest code, " + by : "By " + by;
    switch (ev.type) {
      case "O":
        return {
          kind: "open",
          title: ev.guest ? "Guest code used" : "Opened",
          sub: ev.guest ? "Opened by " + by : "By " + by,
          bad: false,
        };
      case "C":
        return { kind: "close", title: "Closed", sub: "By " + by, bad: false };
      case "A":
        return {
          kind: "close",
          title: "Auto locked",
          sub: cfg && cfg.al ? "After " + cfg.al + " s" : "By the door timer",
          bad: false,
        };
      case "N":
        return {
          kind: "close",
          title: "Night lock",
          sub:
            cfg && cfg.night
              ? "Locked at " + pad2(cfg.nh) + ":" + pad2(cfg.nm)
              : "By the night rule",
          bad: false,
        };
      case "W":
        return {
          kind: "wrong",
          title: "Wrong code",
          sub: who === "By phone" ? "By phone" : who,
          bad: true,
        };
      case "L":
        return {
          kind: "wrong",
          title: "Keypad locked",
          sub: "3 wrong codes, locked for 30 s",
          bad: true,
        };
    }
    return { kind: "close", title: "Event", sub: "", bad: false };
  }

  function dayLabel(p, today) {
    var a = dayKey(p),
      t = dayKey(today);
    var yd = new Date(today.y, today.mo - 1, today.d - 1);
    if (a === t) return "TODAY";
    if (a === yd.getFullYear() * 10000 + (yd.getMonth() + 1) * 100 + yd.getDate())
      return "YESTERDAY";
    return (p.d + " " + MONN[p.mo - 1] + (p.y !== today.y ? " " + p.y : "")).toUpperCase();
  }

  function filterEvents(list, f) {
    return list.filter(function (e) {
      if (f === "open") return e.type === "O";
      if (f === "close") return e.type === "C" || e.type === "A" || e.type === "N";
      if (f === "wrong") return e.type === "W" || e.type === "L";
      return true;
    });
  }

  /* list: newest first. returns [{label, items:[{ev, time, d}]}] */
  function groupEvents(list, today, cfg) {
    var groups = [],
      cur = null;
    list.forEach(function (e) {
      var label, time;
      if (!e.ts) {
        label = "TIME UNKNOWN";
        time = "--:--";
      } else {
        var p = epochToParts(e.ts);
        label = dayLabel(p, today);
        time = pad2(p.h) + ":" + pad2(p.mi);
      }
      if (!cur || cur.label !== label) {
        cur = { label: label, items: [] };
        groups.push(cur);
      }
      cur.items.push({ ev: e, time: time, d: describeEvent(e, cfg) });
    });
    return groups;
  }

  function mergeEvents(cache, incoming) {
    var map = {},
      out = [];
    cache.concat(incoming).forEach(function (e) {
      map[e.seq] = e;
    });
    Object.keys(map).forEach(function (k) {
      out.push(map[k]);
    });
    out.sort(function (a, b) {
      return b.seq - a.seq;
    });
    return out.slice(0, 100);
  }

  function daysText(mask) {
    if (mask === 127) return "Every day";
    if (mask === 31) return "Mon to Fri";
    var o = [],
      i;
    for (i = 0; i < 7; i++) if (mask & (1 << i)) o.push(DAYN[i]);
    return o.join(", ");
  }
  function hoursText(c) {
    return (
      "Guest codes work " +
      pad2(c.fh) +
      ":" +
      pad2(c.fm) +
      " to " +
      pad2(c.th) +
      ":" +
      pad2(c.tm) +
      (c.days === 127 ? "" : ", " + daysText(c.days))
    );
  }
  function guestSub(g, today) {
    var when = pad2(g.h) + ":" + pad2(g.mi);
    var key = g.y * 10000 + g.mo * 100 + g.d;
    var base;
    if (key === dayKey(today)) base = "today " + when;
    else base = g.d + " " + MONN[g.mo - 1] + (g.y !== today.y ? " " + g.y : "") + " " + when;
    return (g.valid ? "Valid until " : "Expired ") + base;
  }
  function parseTimeInput(v) {
    var m = /^(\d{1,2}):(\d{2})/.exec(v || "");
    if (!m) return null;
    var h = +m[1],
      mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return { h: h, mi: mi };
  }
  function randomCode(exclude) {
    var c,
      tries = 0;
    do {
      c = String(Math.floor(Math.random() * 10000));
      while (c.length < 4) c = "0" + c;
      tries++;
    } while (exclude && exclude.indexOf(c) >= 0 && tries < 50);
    return c;
  }
  function errText(e) {
    var w = e.what,
      n = e.arg;
    if (w === "CODE" || w === "AUTH") {
      if (n === 1) return "Wrong code. 1 try left";
      if (n === 2) return "Wrong code. 2 tries left";
      return "Wrong code";
    }
    if (w === "GUEST") return "This guest code is not valid right now";
    if (w === "LOCKOUT") return "Keypad locked for " + (n || 30) + " s";
    if (w === "DUP") return "That code is already used";
    if (w === "FULL") return "Guest list is full (5)";
    if (w === "FMT") return "The door did not accept that value";
    if (w === "TIME") return "The door did not accept the time";
    return "The door said no (" + w + ")";
  }

  var api = {
    pad2: pad2,
    isCode: isCode,
    normalizePass: normalizePass,
    parseCommand: parseCommand,
    parseVoice: parseVoice,
    LineBuffer: LineBuffer,
    parseLine: parseLine,
    cmd: cmd,
    guestWire: guestWire,
    guestShow: guestShow,
    epochToParts: epochToParts,
    partsToEpoch: partsToEpoch,
    dayKey: dayKey,
    describeEvent: describeEvent,
    dayLabel: dayLabel,
    filterEvents: filterEvents,
    groupEvents: groupEvents,
    mergeEvents: mergeEvents,
    daysText: daysText,
    hoursText: hoursText,
    guestSub: guestSub,
    parseTimeInput: parseTimeInput,
    randomCode: randomCode,
    errText: errText,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DoorLogic = api;
})(typeof window !== "undefined" ? window : this);
