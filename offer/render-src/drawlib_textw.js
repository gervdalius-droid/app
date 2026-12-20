/* text widths as Arial / Helvetica draws them (per 1 of the font size), so a list's columns fit their longest entry: capitals and
   W / M are wider than the 0.56 the drawings guessed for every letter (KARKASAI 18mm, ANTRESOLE_2_SEC ran into the next column) */
var TW_AW = (function () { var m = {}, g = [[0.222, "ijl'|įĮ"], [0.278, " .,:;!/\\[]Iftí"], [0.333, "()-r\"`„“”‚‘’*{}"], [0.5, "cksvxyzJčšž?^"],
  [0.584, "+<>=×~±"], [0.611, "FTZŽ"], [0.667, "ABEKPSVXYŠĄĘĖ&"], [0.722, "CDHNRUwČŲŪ"], [0.778, "GOQ"], [0.833, "mM%@"], [0.944, "W"]];
  g.forEach(function (q) { q[1].split('').forEach(function (ch) { m[ch] = q[0]; }); }); return m; })();
function tw(s, size) { s = String(s == null ? '' : s); var w = 0; for (var i = 0; i < s.length; i++) { var ch = s[i], a = TW_AW[ch];
  w += a != null ? a : ch >= 'A' && ch <= 'Z' || ch.toUpperCase() === ch && ch.toLowerCase() !== ch ? 0.7 : 0.556; } return w * size; }   // text width (Arial)
function tch(s) { return tw(s, 1) / 0.56; }   // its width in the old "characters" (0.56 of the size each)
function clipW(s, w, fs) { s = String(s == null ? '' : s); if (tw(s, fs) <= w) return s; while (s.length > 1 && tw(s + '…', fs) > w) s = s.slice(0, -1); return s + '…'; }
