(function (root) {
  var WORDS = {
    zero: "0", oh: "0", one: "1", won: "1", two: "2", to: "2", too: "2",
    three: "3", four: "4", for: "4", five: "5", six: "6", seven: "7",
    eight: "8", nine: "9"
  };

  function normalizePass(text) {
    var t = String(text || "").toLowerCase().replace(/[a-z]+/g, function (w) {
      return Object.prototype.hasOwnProperty.call(WORDS, w) ? WORDS[w] : w;
    });
    return t.replace(/[^0-9]/g, "");
  }

  function parseCommand(text) {
    var t = String(text || "").toLowerCase();
    if (t.indexOf("open") >= 0 || t.indexOf("unlock") >= 0) return "open";
    if (t.indexOf("close") >= 0 || t.indexOf("lock") >= 0) return "close";
    return null;
  }

  var api = { normalizePass: normalizePass, parseCommand: parseCommand };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DoorLogic = api;
})(typeof window !== "undefined" ? window : this);
