/*
 * Halyard Freight quote desk: email reader.
 *
 * Reads a pasted quote-request email with plain rules (no AI model, no network)
 * and pulls out pickup, delivery, weight and pickup date.
 * Anything the email does not state comes back as null, which the desk shows as "Missing".
 *
 * Works in the browser (window.HalyardParser) and in Node (require) for tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HalyardParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Places ----------
  var STATE_CODES = ('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM ' +
    'NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AB BC MB NB NL NS ON PE QC SK').split(' ');
  var STATE_NAMES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware',
    'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
    'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
    'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma',
    'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont',
    'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'Ontario', 'Quebec', 'Alberta',
    'British Columbia', 'Manitoba', 'Saskatchewan', 'Nova Scotia', 'New Brunswick'];

  var SP = '[ \\t]';
  var WORD = "[A-Z][A-Za-z.'\\-]*";
  var CITY = WORD + '(?:' + SP + '+' + WORD + '){0,4}';
  var STATE = '(?:' + STATE_NAMES.map(function (n) { return n.replace(/ /g, SP + '+'); }).join('|') + '|' +
    STATE_CODES.join('|') + ')';
  var LOC = CITY + ',?' + SP + '+' + STATE + '(?:' + SP + '+\\d{5}(?:-\\d{4})?)?\\b';
  var ZIP = '\\b\\d{5}(?:-\\d{4})?\\b(?!' + SP + '*(?:lbs?|#|pounds?|kgs?|k\\b))';
  var PLACE = '(?:' + LOC + '|' + ZIP + ')';
  var BARE = WORD + '(?:' + SP + '+' + WORD + '){0,2}';

  // Case-insensitive keyword without making the whole regex case-insensitive
  // (places rely on capital letters).
  function ci(words) {
    return words.replace(/\\.|[a-z]/g, function (c) { return c.length === 2 ? c : '[' + c + c.toUpperCase() + ']'; });
  }

  var CONNECT = '(?:' + SP + '+' + ci('(?:to|into)') + SP + '+|' + SP + '*(?:->|=>|>|→|–|—|-)' + SP + '*)';
  var RE_ROUTE_FROM = new RegExp('\\b' + ci('from') + SP + '+(' + PLACE + ')' + SP + '*,?' + CONNECT + '(' + PLACE + ')');
  var RE_ROUTE = new RegExp('(' + PLACE + ')' + SP + '*,?' + CONNECT + '(' + PLACE + ')');
  // Delivery named first: "to 75201 from 43215", "to Dallas, TX from Austin, TX".
  var RE_ROUTE_TO_FROM = new RegExp('\\b' + ci('to') + SP + '+(' + PLACE + ')' + SP + '*,?' + SP + '+' + ci('from') +
    SP + '+(' + PLACE + ')');
  var RE_ROUTE_BARE = new RegExp('\\b' + ci('from') + SP + '+(' + BARE + ')' + SP + '+' + ci('to') + SP + '+(' + BARE + ')');

  var PU_PHRASE = ci('(?:pick(?:s|ing|ed)?' + SP + '*-?' + SP + '*up|loading|loads|load|ships|ship|shipping|origin|originates|leaving|departs)') +
    SP + '+(?:' + ci('is') + SP + '+)?' + ci('(?:in|at|from|out' + SP + '+of)') + SP + '+';
  var DEL_PHRASE = ci('(?:deliver(?:s|ing|y|ed)?|drop(?:s|ping|ped)?(?:' + SP + '*-?' + SP + '*off)?|going|goes|headed|heading|unload(?:s|ing)?|consignee|delivers)') +
    SP + '+(?:' + ci('is') + SP + '+)?' + ci('(?:to|in|at|into)') + SP + '+';
  var RE_PU_PLACE = new RegExp(PU_PHRASE + '(' + PLACE + ')');
  var RE_DEL_PLACE = new RegExp(DEL_PHRASE + '(' + PLACE + ')');
  var RE_PU_BARE = new RegExp(PU_PHRASE + '(' + BARE + ')');
  var RE_DEL_BARE = new RegExp(DEL_PHRASE + '(' + BARE + ')');
  var RE_OUT_OF = new RegExp('\\b' + ci('out' + SP + '+of') + SP + '+(' + PLACE + ')');
  // A keyword followed straight by the place, with no "in"/"to": "Pickup Omaha, NE", "PU Fort Smith, AR",
  // "del Little Rock, AR", "Origin Denver, CO", "Destination Salt Lake City, UT".
  var RE_PU_DIRECT = new RegExp('\\b' + ci('(?:pick' + SP + '*-?' + SP + '*up|p\\/u|pu|origin|orig|shipper)') +
    ':?' + SP + '+(' + PLACE + ')');
  var RE_DEL_DIRECT = new RegExp('\\b' + ci('(?:deliver(?:y)?|del|dest(?:ination)?|consignee|receiver|drop(?:' + SP +
    '*-?' + SP + '*off)?)') + ':?' + SP + '+(' + PLACE + ')');
  // "ready 12/8-12/9 in Wichita, KS": the place comes a few words after "ready".
  var RE_READY_IN = new RegExp('\\b' + ci('(?:ready|available|avail)') + '\\b[^.\\n]{0,30}?\\b' + ci('(?:in|at)') +
    SP + '+(' + PLACE + ')');
  // All lowercase, only in the strict shape "from <city> <state code> to <city> <state code>".
  var LC_WORD = "[a-z][a-z.'\\-]*";
  var LC_PLACE = '(?:' + LC_WORD + SP + '+){0,2}' + LC_WORD + ',?' + SP + '+(?:' + STATE_CODES.join('|') + ')';
  var RE_ROUTE_LC = new RegExp('\\bfrom' + SP + '+(' + LC_PLACE + ')\\b,?' + SP + '+to' + SP + '+(' + LC_PLACE + ')\\b', 'i');

  var STOP_WORDS = ('hi hello hey dear team quote quotes request requesting rate rates need needed needs truck trucks ' +
    'load loads lane route shipment freight van reefer flatbed dry ftl ltl for please re fw fwd subject pickup pick ' +
    'up pu delivery deliver in at from to the a an and of our my we i spot rfq price pricing lanes origin destination ' +
    'thanks thank you regards urgent asap hot').split(' ');
  var TRAIL_WORDS = ('monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat ' +
    'today tomorrow next this jan january feb february mar march apr april may jun june jul july aug august sep sept ' +
    'september oct october nov november dec december asap am pm thanks').split(' ');

  // ". " followed by a capital ends a sentence, except after St. / Ft. / Mt. / Pt. / Ste. ("St. Louis").
  var RE_SENTENCE_BREAK = /(?<!\b(?:St|Ft|Mt|Pt|Ste))\.[ \t]+(?=[A-Z])/;

  function cleanPlace(s) {
    if (!s) return null;
    var segs = s.split(RE_SENTENCE_BREAK);
    s = segs[segs.length - 1]; // "Wednesday. Dallas, TX" is the place "Dallas, TX"
    var words = s.trim().split(/[ \t]+/);
    while (words.length > 1 && STOP_WORDS.indexOf(words[0].toLowerCase().replace(/[^a-z]/g, '')) !== -1) words.shift();
    while (words.length > 1 && TRAIL_WORDS.indexOf(words[words.length - 1].toLowerCase().replace(/[^a-z]/g, '')) !== -1) words.pop();
    var out = words.join(' ').replace(/^[\s,;:\-]+|[\s,;:\-.]+$/g, '');
    if (!out || STOP_WORDS.indexOf(out.toLowerCase()) !== -1) return null;
    return out;
  }

  // ---------- Dates ----------
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  var MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  var NOT_A_DATE_AFTER = /^\s*(?:pallets?|plts?|skids?|pcs|pieces|ft\b|feet|'|"|%|k\b|lbs?|mi\b|miles|units|cases|boxes|of\b|truckload|tl\b)/i;

  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function validYMD(y, m, d) {
    var dt = new Date(y, m, d);
    return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d ? dt : null;
  }
  // A date with no year: pick the year that lands closest to today, leaning toward the future.
  function guessYear(m, d, ref) {
    var best = null, bestScore = Infinity;
    for (var y = ref.getFullYear() - 1; y <= ref.getFullYear() + 1; y++) {
      var dt = validYMD(y, m, d);
      if (!dt) continue;
      var diff = (dt - ref) / 86400000;
      var score = diff < 0 ? -diff * 3 : diff;
      if (score < bestScore) { bestScore = score; best = dt; }
    }
    return best;
  }
  function fullYear(y) { y = parseInt(y, 10); return y < 100 ? 2000 + y : y; }

  function findDates(str, ref) {
    var found = [];
    var m, re;
    function push(index, text, date, kind, label) {
      found.push({ index: index, end: index + text.length, text: text, date: date, kind: kind, label: label });
    }
    // A pickup window such as "12/8-12/9" or "12/8 to 12/10": kept as one date range (at most two weeks long).
    re = /(?<![\d\/])(\d{1,2})\/(\d{1,2})\s*(?:-|–|to|thru|through)\s*(\d{1,2})\/(\d{1,2})(?![\d\/])/gi;
    while ((m = re.exec(str))) {
      var rs = guessYear(+m[1] - 1, +m[2], ref);
      var re2 = rs && validYMD(rs.getFullYear(), +m[3] - 1, +m[4]);
      if (rs && re2 && re2 < rs) re2 = validYMD(rs.getFullYear() + 1, +m[3] - 1, +m[4]);
      var span = rs && re2 ? (re2 - rs) / 86400000 : -1;
      if (span > 0 && span <= 14) { push(m.index, m[0], rs, 'exact'); found[found.length - 1].endDate = re2; }
    }
    re = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g;
    while ((m = re.exec(str))) {
      var d1 = validYMD(+m[1], +m[2] - 1, +m[3]);
      if (d1) push(m.index, m[0], d1, 'exact');
    }
    re = /(?<![\d$\/.:,-])(\d{1,2})([\/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d\/]|\.\d|-\d|:\d)/g;
    while ((m = re.exec(str))) {
      if (m[2] !== '/' && !m[4]) continue; // 2.5 or 12-5 alone are too ambiguous
      if (NOT_A_DATE_AFTER.test(str.slice(m.index + m[0].length))) continue;
      var mo = +m[1] - 1, da = +m[3];
      var d2 = m[4] ? validYMD(fullYear(m[4]), mo, da) : guessYear(mo, da, ref);
      if (d2) push(m.index, m[0], d2, 'exact');
    }
    re = new RegExp('\\b' + MONTH_RE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d{2}))?', 'gi');
    while ((m = re.exec(str))) {
      var mi = MONTHS[m[1].slice(0, 3).toLowerCase()];
      var d3 = m[3] ? validYMD(+m[3], mi, +m[2]) : guessYear(mi, +m[2], ref);
      if (d3) push(m.index, m[0], d3, 'exact');
    }
    re = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH_RE + '\\b\\.?(?:,?\\s*(20\\d{2}))?', 'gi');
    while ((m = re.exec(str))) {
      var mi2 = MONTHS[m[2].slice(0, 3).toLowerCase()];
      var d4 = m[3] ? validYMD(+m[3], mi2, +m[1]) : guessYear(mi2, +m[1], ref);
      if (d4) push(m.index, m[0], d4, 'exact');
    }
    var weekdayRes = [
      /\b(?:(next|this|coming)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
      /\b(?:(next|this|Next|This)\s+)?(Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|MON|TUE|TUES|WED|THU|THUR|THURS|FRI|SAT)\b\.?/g
    ];
    weekdayRes.forEach(function (wre) {
      while ((m = wre.exec(str))) {
        var target = WEEKDAYS[m[2].slice(0, 3).toLowerCase()];
        var delta = (target - ref.getDay() + 7) % 7;
        if (m[1] && /next/i.test(m[1]) && delta === 0) delta = 7;
        push(m.index, m[0], addDays(ref, delta), 'relative');
      }
    });
    re = /\b(today|tonight|tomorrow|tmrw|tmw|asap|a\.s\.a\.p|next week|this week|end of (?:the )?week|eow)\b/gi;
    while ((m = re.exec(str))) {
      var w = m[1].toLowerCase();
      if (w === 'today' || w === 'tonight') push(m.index, m[0], ref, 'relative');
      else if (w === 'tomorrow' || w === 'tmrw' || w === 'tmw') push(m.index, m[0], addDays(ref, 1), 'relative');
      else if (w.replace(/\./g, '') === 'asap') push(m.index, m[0], null, 'vague', 'ASAP');
      else if (w === 'next week') push(m.index, m[0], null, 'vague', 'Next week (no exact day given)');
      else if (w === 'this week') push(m.index, m[0], null, 'vague', 'This week (no exact day given)');
      else push(m.index, m[0], null, 'vague', 'End of week (no exact day given)');
    }
    // Prefer exact dates; drop anything overlapping or sitting right next to an exact date ("Friday 12/5").
    var rank = { exact: 0, relative: 1, vague: 2 };
    found.sort(function (a, b) { return rank[a.kind] - rank[b.kind] || (b.end - b.index) - (a.end - a.index); });
    var kept = [];
    found.forEach(function (f) {
      var clash = kept.some(function (k) {
        if (f.index < k.end && k.index < f.end) return true;
        if (k.kind === 'exact' && f.kind !== 'exact') {
          var gap = f.end <= k.index ? str.slice(f.end, k.index) : str.slice(k.end, f.index);
          return /^[\s,(]*$/.test(gap) && gap.length <= 3;
        }
        return false;
      });
      if (!clash) kept.push(f);
    });
    kept.sort(function (a, b) { return a.index - b.index; });
    return kept;
  }

  function formatDate(d) {
    return DAY_NAMES[d.getDay()] + ', ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }
  function describeDate(f) {
    if (f.kind === 'vague') return f.label;
    if (f.endDate) return formatDate(f.date) + ' to ' + formatDate(f.endDate);
    if (f.kind === 'relative') return formatDate(f.date) + ' (email said “' + f.text.trim() + '”)';
    return formatDate(f.date);
  }

  // ---------- Weight ----------
  var NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  var UNIT = '(lbs?\\.?|pounds?|#|kgs?|kilos?|kilograms?|tons?)';
  var RE_WEIGHT_RANGE = new RegExp(NUM + '\\s*(k)?\\s*(?:-|–|to)\\s*' + NUM + '\\s*(k)?\\s*' + UNIT + '(?![A-Za-z])', 'gi');
  var RE_WEIGHT = new RegExp(NUM + '\\s*(k)?\\s*' + UNIT + '(?![A-Za-z])', 'gi');
  var RE_THOUSAND_RANGE = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:-|–|to|and)\\s*(\\d+(?:\\.\\d+)?)\\s*thousand\\s*' + UNIT + '(?![A-Za-z])', 'gi');
  var RE_THOUSAND = new RegExp('(\\d+(?:\\.\\d+)?)\\s*thousand\\s*' + UNIT + '(?![A-Za-z])', 'gi');
  var RE_WEIGHS = new RegExp('\\bweigh(?:s|ing|t)?\\s+(?:is\\s+)?(?:about|around|approx\\.?|approximately|roughly|~)?\\s*' + NUM + '\\s*(k)?\\b(?!\\s*(?:pallets?|skids?|pcs|pieces))', 'gi');
  var RE_PER_UNIT = /^\s*(?:each|ea\b\.?|apiece|per\s+(?:pallet|plt|skid|piece|pc|unit|crate|tote|drum)|\/\s*(?:pallet|plt|skid|pc|unit))/i;
  var RE_COUNT = /(\d+)\s*(pallets?|plts?|skids?|pieces|pcs|units|crates|totes|drums)\b/i;

  function toNumber(s, k) {
    var n = parseFloat(String(s).replace(/,/g, ''));
    return k ? n * 1000 : n;
  }
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  function unitKind(u) {
    u = (u || '').toLowerCase();
    if (/^k(g|ilo)/.test(u)) return 'kg';
    if (/^ton/.test(u)) return 'ton';
    return 'lb';
  }
  function describeWeight(lo, hi, unit) {
    var kind = unitKind(unit);
    var range = function (a, b, suffix) { return (b != null ? fmt(a) + '–' + fmt(b) : fmt(a)) + ' ' + suffix; };
    if (kind === 'kg') return range(lo, hi, 'kg') + ' (' + range(lo * 2.20462, hi != null ? hi * 2.20462 : null, 'lb') + ')';
    if (kind === 'ton') return (hi != null ? lo + '–' + hi : lo) + ' tons (' + range(lo * 2000, hi != null ? hi * 2000 : null, 'lb') + ')';
    return range(lo, hi, 'lb');
  }

  function weightCandidates(line, labeled) {
    var out = [], m;
    var taken = [];
    function overlaps(i, j) { return taken.some(function (t) { return i < t[1] && t[0] < j; }); }
    // Weights in words: "between 20 and 24 thousand lbs", "20 to 24 thousand lbs", "38 thousand pounds".
    RE_THOUSAND_RANGE.lastIndex = 0;
    while ((m = RE_THOUSAND_RANGE.exec(line))) {
      var tlo = toNumber(m[1]) * 1000, thi = toNumber(m[2]) * 1000;
      if (thi <= tlo) continue;
      taken.push([m.index, m.index + m[0].length]);
      out.push({ index: m.index, text: describeWeight(tlo, thi, m[3]), lb: thi });
    }
    RE_THOUSAND.lastIndex = 0;
    while ((m = RE_THOUSAND.exec(line))) {
      if (overlaps(m.index, m.index + m[0].length)) continue;
      var tn = toNumber(m[1]) * 1000;
      taken.push([m.index, m.index + m[0].length]);
      out.push({ index: m.index, text: describeWeight(tn, null, m[2]), lb: tn });
    }
    RE_WEIGHT_RANGE.lastIndex = 0;
    while ((m = RE_WEIGHT_RANGE.exec(line))) {
      var hiK = !!m[4], loK = !!m[2] || (hiK && toNumber(m[1]) < 1000);
      var lo = toNumber(m[1], loK), hi = toNumber(m[3], hiK);
      if (hi <= lo) continue;
      taken.push([m.index, m.index + m[0].length]);
      out.push({ index: m.index, text: describeWeight(lo, hi, m[5]), lb: hi });
    }
    RE_WEIGHT.lastIndex = 0;
    while ((m = RE_WEIGHT.exec(line))) {
      if (overlaps(m.index, m.index + m[0].length)) continue;
      var n = toNumber(m[1], !!m[2]);
      if (!n) continue;
      var after = line.slice(m.index + m[0].length);
      var text = describeWeight(n, null, m[3]);
      if (RE_PER_UNIT.test(after)) {
        var c = line.match(RE_COUNT);
        if (c && +c[1] > 1) {
          var total = n * +c[1];
          text = describeWeight(total, null, m[3]) + ' (' + c[1] + ' ' + c[2] + ' × ' + describeWeight(n, null, m[3]) + ')';
        } else {
          text = text + ' each (total not stated)';
        }
      }
      out.push({ index: m.index, text: text, lb: n });
    }
    RE_WEIGHS.lastIndex = 0;
    while ((m = RE_WEIGHS.exec(line))) {
      var n2 = toNumber(m[1], !!m[2]);
      if (n2 >= 100 && !overlaps(m.index, m.index + m[0].length)) out.push({ index: m.index, text: describeWeight(n2, null, 'lb'), lb: n2 });
    }
    if (labeled && !out.length) {
      var u = line.match(new RegExp(NUM + '\\s*(k)?\\b'));
      if (u) {
        var n3 = toNumber(u[1], !!u[2]);
        if (n3 >= 50) out.push({ index: u.index, text: describeWeight(n3, null, 'lb'), lb: n3 });
      }
    }
    return out;
  }

  // ---------- Lines and labels ----------
  var HEADER_KEYS = /^[ \t]*(from|to|cc|bcc|sent|date|subject|reply-to|importance|attachments)[ \t]*:/i;
  var STRONG_HEADER = /^[ \t]*(sent|date|subject|cc|bcc|reply-to)[ \t]*:/i;
  var RE_LABEL = /^[ \t]*(?:[-*•]+[ \t]*)?([A-Za-z][A-Za-z \t\/&.()#-]{0,32}?)[ \t]*[:=][ \t]*(.*)$/;

  var LBL_PICKUP = /^(?:pick ?up|pu|p\/u|origin|orig|shipper|ship(?:ping)? from|from|load(?:ing)?(?: at| in| from)?|pickup at|pick up at)(?: (?:location|address|city|facility|info|zip|point|site|at|from|city\/state|city & state))?$/;
  var LBL_DELIVERY = /^(?:deliver(?:y|ing)?|del|drop(?: ?off)?|destination|dest|consignee|receiver|ship to|to|unload(?:ing)?(?: at)?|deliver to|delivery to|going to)(?: (?:location|address|city|facility|info|zip|point|site|at|to|city\/state|city & state))?$/;
  var LBL_PU_DATE = /^(?:(?:pick ?up|pu|p\/u|ship|shipping|load(?:ing)?|ready|available|avail)(?: (?:date|dates|day|time|window|appt|appointment|on|by))|ready|available|avail|ship date|ready date|date|dates|when)$/;
  var LBL_WEIGHT = /^(?:weight|wt|gross|gross weight|gross wt|total weight|total wt|est weight|estimated weight|approx weight|weight \(lbs?\)|weight lbs?|lbs?|weight\/lbs?|scale weight)$/;

  var MISSING_WORDS = /^(?:tbd|tba|tbc|n\/?a|none|unknown|\?+|-+|same|not sure|pending|to be determined|na)\.?$/i;

  function normLabel(l) { return l.toLowerCase().replace(/[.\-_]/g, ' ').replace(/\s+/g, ' ').trim(); }

  function splitLines(text) {
    var raw = String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[   ]/g, ' ')
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .split('\n');
    // Find email header blocks (From/To/Sent/Subject...) so their names and dates are not read as freight details.
    var isHeader = raw.map(function () { return false; });
    for (var i = 0; i < raw.length; i++) {
      if (!HEADER_KEYS.test(raw[i])) continue;
      var j = i;
      while (j < raw.length && HEADER_KEYS.test(raw[j])) j++;
      var block = raw.slice(i, j);
      var strong = block.filter(function (l) { return STRONG_HEADER.test(l); }).length;
      var hasAt = block.some(function (l) { return /^[ \t]*(from|to)[ \t]*:.*@/i.test(l); });
      if ((block.length >= 2 && strong >= 1) || hasAt) for (var k = i; k < j; k++) isHeader[k] = true;
      i = j - 1;
    }
    var lines = [];
    raw.forEach(function (l, idx) {
      if (/^[ \t]*>/.test(l)) return; // quoted reply text
      if (isHeader[idx]) {
        var s = l.match(/^[ \t]*subject[ \t]*:[ \t]*(.*)$/i);
        if (s) lines.push({ text: s[1].replace(/^((re|fw|fwd)\s*:\s*)+/i, ''), subject: true });
        return;
      }
      lines.push({ text: l });
    });
    lines.forEach(function (ln) {
      var m = ln.text.match(RE_LABEL);
      if (m && !ln.subject) { ln.label = normLabel(m[1]); ln.value = m[2].trim(); }
    });
    return lines;
  }

  function cutAtNoise(value, ref) {
    var cut = value.length;
    findDates(value, ref).forEach(function (d) { if (d.index > 0 && d.index < cut) cut = d.index; });
    RE_WEIGHT.lastIndex = 0;
    var w = RE_WEIGHT.exec(value);
    if (w && w.index > 0 && w.index < cut) cut = w.index;
    var kw = value.search(/\s(?:ready|appt|appointment|between|window|hours|open|fcfs|weight|wt|@\s*\d)\b/i);
    if (kw > 0 && kw < cut) cut = kw;
    var out = value.slice(0, cut).replace(/[\s,;:\-–—(]+$/g, '').replace(/\s+(?:on|at|by|for|ready|and)$/i, '').trim();
    return out;
  }

  function labeledPlace(lines, labelRe, ref) {
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (!ln.label || !labelRe.test(ln.label)) continue;
      var value = ln.value;
      if (!value) {
        // Address on the following lines, e.g. "Pickup:\nAcme Foods\n12 Main St\nDallas, TX"
        var parts = [];
        for (var j = i + 1; j < lines.length && parts.length < 4; j++) {
          var t = lines[j].text.trim();
          if (!t || lines[j].label) break;
          parts.push(t);
        }
        value = parts.join(', ');
      }
      if (!value || /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(value)) continue; // an email address, not a place
      var cleaned = cutAtNoise(value, ref);
      if (!cleaned || MISSING_WORDS.test(cleaned)) {
        if (MISSING_WORDS.test(value.trim())) return { value: null, explicit: true };
        continue;
      }
      return { value: cleaned };
    }
    return null;
  }

  function firstMatch(lines, re, group, sameSentence) {
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].text.match(re);
      // With sameSentence, the keyword and the place must be in one sentence:
      // "deliver Wednesday. Dallas, TX" does not say Dallas is the delivery.
      if (m && sameSentence && RE_SENTENCE_BREAK.test(m[group || 1])) continue;
      if (m) {
        var v = cleanPlace(m[group || 1]);
        if (v) return v;
      }
    }
    return null;
  }

  function findRoute(lines) {
    for (var t = 0; t < lines.length; t++) {
      var tf = lines[t].text.match(RE_ROUTE_TO_FROM);
      if (tf) {
        var del = cleanPlace(tf[1]), pu = cleanPlace(tf[2]);
        if (pu && del && pu !== del) return { pickup: pu, delivery: del };
      }
    }
    var res = [RE_ROUTE_FROM, RE_ROUTE, RE_ROUTE_BARE, RE_ROUTE_LC];
    for (var r = 0; r < res.length; r++) {
      for (var i = 0; i < lines.length; i++) {
        var m = lines[i].text.match(res[r]);
        if (m) {
          var a = cleanPlace(m[1]), b = cleanPlace(m[2]);
          if (a && b && a !== b) return { pickup: a, delivery: b };
        }
      }
    }
    return null;
  }

  function findPlaces(lines, ref) {
    var pu = labeledPlace(lines, LBL_PICKUP, ref);
    var del = labeledPlace(lines, LBL_DELIVERY, ref);
    var route = null;
    var pickup = pu ? pu.value : null;
    var delivery = del ? del.value : null;
    if (!pu) {
      pickup = firstMatch(lines, RE_PU_PLACE) || firstMatch(lines, RE_PU_DIRECT, 1, true) || firstMatch(lines, RE_OUT_OF) ||
        firstMatch(lines, RE_READY_IN, 1, true);
      if (!pickup) { route = route || findRoute(lines); if (route) pickup = route.pickup; }
      if (!pickup) pickup = firstMatch(lines, RE_PU_BARE);
    }
    if (!del) {
      delivery = firstMatch(lines, RE_DEL_PLACE) || firstMatch(lines, RE_DEL_DIRECT, 1, true);
      if (!delivery) { route = route || findRoute(lines); if (route) delivery = route.delivery; }
      if (!delivery) delivery = firstMatch(lines, RE_DEL_BARE);
    }
    return { pickup: pickup, delivery: delivery };
  }

  var RE_PU_KW = /\b(?:pick(?:s|ing|ed)?[ \t]*-?[ \t]*up|p\/u|pu|ready|ships?|shipping|load(?:s|ing)?|available|avail)\b/gi;
  var RE_WEAK_KW = /\b(?:truck|trucks|move|moves|moving|shipment|freight|need(?:ed|s)?[ \t]+(?:a[ \t]+)?(?:truck|driver|carrier))\b/gi;
  var RE_DEL_KW = /\b(?:deliver(?:y|s|ed|ing)?|del|drop(?:s|ping|ped)?(?:[ \t]*-?[ \t]*off)?|dest(?:ination)?|consignee|receiver|unload(?:s|ing)?|arriv(?:e|al|es|ing)|due|eta|deadline|must[ \t]+be[ \t]+there|needs?[ \t]+to[ \t]+be[ \t]+there|delivered)\b/gi;
  var RE_REPLY_BY = /\b(?:quote|rate|price|pricing|respond|reply|answer|get back|let me know|back to me|need (?:a |your )?(?:rate|quote|number)s?)\b/i;

  function positions(re, s) {
    var out = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(s))) out.push({ start: m.index, end: m.index + m[0].length });
    return out;
  }

  function findPickupDate(lines, ref) {
    var best = null;
    lines.forEach(function (ln, li) {
      var s = ln.text;
      var dates = findDates(s, ref);
      if (!dates.length) return;
      var labeledDate = ln.label && LBL_PU_DATE.test(ln.label);
      var labeledPickup = ln.label && LBL_PICKUP.test(ln.label);
      var labeledDel = ln.label && (LBL_DELIVERY.test(ln.label) || /^(?:deliver(?:y)?|del|drop|due|eta)\b/.test(ln.label));
      var pu = positions(RE_PU_KW, s).map(function (p) { p.weight = 0; return p; })
        .concat(positions(RE_WEAK_KW, s).map(function (p) { p.weight = 15; return p; }));
      var dl = positions(RE_DEL_KW, s);
      if (labeledDel && !labeledDate) return;
      if (!pu.length && !labeledDate && !labeledPickup) return;
      dates.forEach(function (d) {
        var before = s.slice(Math.max(0, d.index - 14), d.index);
        if (/\b(?:by|before|until|no later than|eod)\s*$/i.test(before) && RE_REPLY_BY.test(s)) return;
        function dist(k) {
          var gap = k.end <= d.index ? s.slice(k.end, d.index) : (k.start >= d.end ? s.slice(d.end, k.start) : '');
          var base = k.end <= d.index ? gap.length : gap.length * 1.5;
          // A keyword after the date, past a comma, starts the next part: "PU Omaha, NE 12/3, deliver Lincoln, NE".
          if (k.start >= d.end && /,/.test(gap)) base += 20;
          // Keyword in another sentence counts for less ("St. Louis" is not a sentence end).
          return /(?<!\b(?:St|Ft|Mt|Pt|Ste))[.;!?](?:\s|$)/.test(gap) ? base + 30 : base;
        }
        var puDist = Infinity;
        pu.forEach(function (k) { puDist = Math.min(puDist, dist(k) + k.weight); });
        var delDist = Infinity;
        dl.forEach(function (k) { delDist = Math.min(delDist, dist(k)); });
        if (labeledDate || labeledPickup) puDist = Math.min(puDist, labeledDate ? -10 : 0);
        if (delDist < puDist) return;
        var score = puDist + li * 0.01 + (d.kind === 'vague' ? 5 : 0);
        if (!best || score < best.score) best = { score: score, d: d };
      });
    });
    return best ? best.d : null;
  }

  function findWeight(lines) {
    var best = null;
    lines.forEach(function (ln, li) {
      var labeled = ln.label && LBL_WEIGHT.test(ln.label);
      var src = labeled ? ln.value : ln.text;
      weightCandidates(src, labeled).forEach(function (c) {
        var ctx = src.slice(Math.max(0, c.index - 20), c.index).toLowerCase();
        var score = (labeled ? 0 : 10) + (/total|gross|weigh|approx|about|~/.test(ctx) ? 0 : 3) + li * 0.01;
        if (/\bmax|maximum|capacity|limit|legal\b/.test(ctx)) score += 8;
        if (/each \(total not stated\)$/.test(c.text)) score += 4;
        if (!best || score < best.score) best = { score: score, text: c.text };
      });
    });
    return best ? best.text : null;
  }

  function hasExplicitMissing(lines, labelRe) {
    return lines.some(function (ln) { return ln.label && labelRe.test(ln.label) && MISSING_WORDS.test(ln.value || ''); });
  }

  /**
   * Read a pasted email. Returns { pickup, delivery, weight, pickupDate }:
   * each is a string, or null when the email doesn't say.
   */
  function parseQuoteEmail(text, refDate) {
    var ref = startOfDay(refDate instanceof Date ? refDate : new Date());
    var lines = splitLines(text);
    var places = findPlaces(lines, ref);
    var d = findPickupDate(lines, ref);
    var pickupDate = d ? describeDate(d) : null;
    if (hasExplicitMissing(lines, LBL_PU_DATE) && d && d.kind === 'vague') pickupDate = null;
    // A pickup date that has already passed can't be right for a new quote: show it as Missing
    // rather than guess another year. A pickup window counts as passed only once its last day has.
    if (d && d.date && (d.endDate || d.date) < ref) pickupDate = null;
    return {
      pickup: places.pickup || null,
      delivery: places.delivery || null,
      weight: findWeight(lines),
      pickupDate: pickupDate
    };
  }

  /**
   * A short note asking the shipper for exactly the facts a queue item is missing.
   * Takes { pickup, delivery, weight, pickupDate } (null or empty = missing).
   * Returns the note as text, or null when nothing is missing. It is only text: nothing is sent.
   */
  var FOLLOW_UP_NAMES = { pickup: 'the pickup location', delivery: 'the delivery location', weight: 'the weight',
    pickupDate: 'the pickup date' };
  function followUpNote(item) {
    item = item || {};
    var has = function (f) { return typeof item[f] === 'string' && item[f].trim() !== ''; };
    var missing = ['pickup', 'delivery', 'weight', 'pickupDate'].filter(function (f) { return !has(f); })
      .map(function (f) { return FOLLOW_UP_NAMES[f]; });
    if (!missing.length) return null;
    var list = missing.length === 1 ? missing[0]
      : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1];
    var route = has('pickup') && has('delivery') ? ' from ' + item.pickup.trim() + ' to ' + item.delivery.trim()
      : has('pickup') ? ' from ' + item.pickup.trim()
      : has('delivery') ? ' to ' + item.delivery.trim() : '';
    return 'Hi,\n\nThanks for your quote request' + route + '. To quote this load we still need ' + list +
      '. Could you send ' + (missing.length === 1 ? 'that' : 'those') + ' over?\n\nThanks,\nHalyard Freight';
  }

  // ---------- Requests typed in after a phone call ----------
  var TRAILER_TYPES = ['Dry van', 'Reefer', 'Flatbed', 'Step deck', 'Other'];
  var MAX_DAYS_AHEAD = 365;

  /**
   * Tidy a ZIP code a broker typed: "43215", "43215-1234", "432151234" (made 43215-1234),
   * "43215 1234" and stray spaces are fine. Returns { zip } or { error: 'empty' | 'format' | 'zeros' }.
   */
  function normalizeZip(raw) {
    var s = typeof raw === 'string' ? raw.trim() : '';
    if (!s) return { error: 'empty' };
    s = s.replace(/\s+/g, ' ');
    var m = s.match(/^(\d{5})(?:[ -]?(\d{4}))?$/);
    if (!m) return { error: 'format' };
    if (m[1] === '00000') return { error: 'zeros' };
    return { zip: m[2] ? m[1] + '-' + m[2] : m[1] };
  }

  /**
   * Read the pickup date from the form: "YYYY-MM-DD" (the calendar box) or "M/D/YYYY"
   * (older phones show a plain text box). Returns a Date, null when blank, or false when unreadable.
   */
  function readFormDate(raw) {
    var s = typeof raw === 'string' ? raw.trim() : '';
    if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return validYMD(+m[1], +m[2] - 1, +m[3]) || false;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return validYMD(+m[3], +m[1] - 1, +m[2]) || false;
    return false;
  }

  /**
   * Check a request a broker typed in after a shipper phoned.
   * values: { pickupZip, deliveryZip, pickupDate, trailer } as typed (strings; anything else counts as blank).
   * Returns { ok, errors, fields }:
   *   errors: a plain-English message per field that needs fixing (pickupZip, deliveryZip, pickupDate, trailer);
   *   fields: when ok, the queue fields (pickup, delivery, weight, pickupDate) plus trailer. Weight is always
   *           null (the form doesn't ask for it), so the desk shows it as Missing. Otherwise null.
   * Nothing is sent anywhere.
   */
  function checkPhoneRequest(values, refDate) {
    values = values && typeof values === 'object' ? values : {};
    var ref = startOfDay(refDate instanceof Date && !isNaN(refDate) ? refDate : new Date());
    var errors = {};

    var pu = normalizeZip(values.pickupZip);
    var del = normalizeZip(values.deliveryZip);
    var zipMsg = function (which, example, err) {
      if (err === 'empty') return 'Enter the ' + which + ' ZIP code.';
      if (err === 'zeros') return '00000 is not a real ZIP code. Check the ' + which + ' ZIP code with the shipper.';
      return which.charAt(0).toUpperCase() + which.slice(1) + ' ZIP code must be 5 digits, like ' + example + '.';
    };
    if (pu.error) errors.pickupZip = zipMsg('pickup', '43215', pu.error);
    if (del.error) errors.deliveryZip = zipMsg('delivery', '75201', del.error);
    if (pu.zip && del.zip && pu.zip.slice(0, 5) === del.zip.slice(0, 5)) {
      errors.deliveryZip = 'The delivery ZIP code is the same as the pickup ZIP code. Check it with the shipper.';
    }

    var pickupDate = null;
    var d = readFormDate(values.pickupDate);
    if (d === false) errors.pickupDate = 'Enter the pickup date as month/day/year, or leave it blank.';
    else if (d && d < ref) errors.pickupDate = 'That pickup date has already passed. Choose today or later, or leave it blank.';
    else if (d && (d - ref) / 86400000 > MAX_DAYS_AHEAD) {
      errors.pickupDate = 'That pickup date is more than a year away. Check the year with the shipper.';
    } else if (d) pickupDate = formatDate(d);

    var trailerRaw = typeof values.trailer === 'string' ? values.trailer.trim() : '';
    var trailer = null;
    if (trailerRaw) {
      for (var i = 0; i < TRAILER_TYPES.length; i++) {
        if (TRAILER_TYPES[i].toLowerCase() === trailerRaw.toLowerCase()) trailer = TRAILER_TYPES[i];
      }
      if (!trailer) errors.trailer = 'Choose a trailer type from the list, or Not sure yet.';
    }

    var ok = !Object.keys(errors).length;
    return {
      ok: ok,
      errors: errors,
      fields: ok ? { pickup: pu.zip, delivery: del.zip, weight: null, pickupDate: pickupDate, trailer: trailer } : null
    };
  }

  // ---------- Queue items ----------
  var QUEUE_FIELDS = ['pickup', 'delivery', 'weight', 'pickupDate'];

  /**
   * Make one saved queue item safe to show. Anything that isn't a proper item comes back as null
   * (the desk skips it); unknown keys are dropped; empty fields become null (shown as Missing).
   * Requests typed in after a phone call keep source "phone" and their trailer type.
   */
  function cleanQueueItem(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x) || typeof x.id !== 'string' || !x.id) return null;
    var item = {
      id: x.id,
      addedAt: typeof x.addedAt === 'string' ? x.addedAt : '',
      email: typeof x.email === 'string' ? x.email : ''
    };
    QUEUE_FIELDS.forEach(function (f) { item[f] = typeof x[f] === 'string' && x[f].trim() ? x[f] : null; });
    if (x.source === 'phone') item.source = 'phone';
    if (typeof x.trailer === 'string' && x.trailer.trim()) item.trailer = x.trailer.trim();
    return item;
  }

  /**
   * A phone request that is already in the queue: same pickup, delivery, pickup date and trailer,
   * added within the last `minutes` (default 10). Catches a double tap on a phone.
   * Returns the matching item, or null.
   */
  function findRecentDuplicate(queue, fields, now, minutes) {
    if (!Array.isArray(queue) || !fields) return null;
    var limit = (minutes || 10) * 60000;
    var t = (now instanceof Date ? now : new Date()).getTime();
    for (var i = 0; i < queue.length; i++) {
      var q = queue[i];
      if (!q || q.source !== 'phone') continue;
      var added = Date.parse(q.addedAt);
      if (isNaN(added) || t - added > limit || t - added < 0) continue;
      if (q.pickup === fields.pickup && q.delivery === fields.delivery &&
          (q.pickupDate || null) === (fields.pickupDate || null) && (q.trailer || null) === (fields.trailer || null)) {
        return q;
      }
    }
    return null;
  }

  return {
    parseQuoteEmail: parseQuoteEmail,
    followUpNote: followUpNote,
    checkPhoneRequest: checkPhoneRequest,
    cleanQueueItem: cleanQueueItem,
    findRecentDuplicate: findRecentDuplicate,
    TRAILER_TYPES: TRAILER_TYPES,
    _findDates: findDates
  };
});
