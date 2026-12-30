/* نواة بناكل مُضمّنة (window.Banakil) — المصدر brain/banakil.js */
/* banakil.js — نواة عقل البناكل للتطبيق (مرحلة 1).
 * منقولة من محرّك المستخدم المؤكَّد (jawaker_client/banakil) بالترميز الصحيح:
 *   0..51 الرزمة الأولى | 52,53 الجوكران | 54..105 الرزمة الثانية (على v-54)
 *   rank = base%13 (0=2…12=A) | suit = base//13 (0♠ 1♥ 2♦ 3♣)
 * الحركات تُرسل بـ id الورقة لا قيمتها. تنزيلات الطاولة: stack_ontable_<seat*100+n>.
 * تكشف النوع (فردي/شراكة) وتبني رؤية، وتقرّر حركة. السياسة الكاملة في مرحلة 2.
 * تُعلن window.Banakil؛ تُدمَج في ws_hook.js لاحقاً (مبدّل 400 ↔ بناكل).
 */
(function (window) {
  "use strict";
  var RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  var SUITS = ["\u2660", "\u2665", "\u2666", "\u2663"];   // ♠♥♦♣
  var TWO = 0, THREE = 1, ACE = 12, MAX_RUN = 12;
  var GO_OUT_BONUS = 20;

  // ───────── الأوراق ─────────
  function isJoker(v) { return v === 52 || v === 53; }
  function baseOf(v) { return (v < 0) ? -1 : (isJoker(v) ? -1 : (v < 52 ? v : v - 54)); }
  function rank(v) { var b = baseOf(v); return b < 0 ? -1 : b % 13; }
  function suit(v) { var b = baseOf(v); return b < 0 ? -1 : (b / 13) | 0; }
  function isTwo(v) { return rank(v) === TWO; }
  function isWild(v) { return isJoker(v) || isTwo(v); }
  function runPos(v) { return rank(v) - 1; }               // 3=0 … A=11 (الآص عالٍ، الـ2 ليست طبيعية)
  function points(v) {
    if (isJoker(v)) return 4;
    var r = rank(v);
    if (r === TWO) return 2; if (r === ACE) return 1;
    return r <= 4 ? 0.5 : 1;                                // 3..6 = ½ ، 7..K = 1
  }
  function name(v) {
    if (v == null || v < 0) return "??";
    return isJoker(v) ? "JK" : RANKS[rank(v)] + SUITS[suit(v)];
  }
  function names(cs) { return cs.length ? cs.map(name).join(" ") : "\u2014"; }
  function handPoints(cs) { var s = 0; for (var i = 0; i < cs.length; i++) if (cs[i] >= 0) s += points(cs[i]); return s; }
  function meldPoints(cs) { var s = 0; for (var i = 0; i < cs.length; i++) s += points(cs[i]); return s; }

  // ───────── صحة التنزيلات ─────────
  function isRun(cards) {
    if (cards.length < 3 || cards.length > MAX_RUN) return false;
    var nat = [], jk = 0, tw = 0, i;
    for (i = 0; i < cards.length; i++) {
      if (isJoker(cards[i])) jk++;
      else if (isTwo(cards[i])) tw++;
      else nat.push(cards[i]);
    }
    if (jk > 1 || tw > 1 || !nat.length || nat.length + jk + tw < 3) return false;
    var s0 = suit(nat[0]);
    for (i = 1; i < nat.length; i++) if (suit(nat[i]) !== s0) return false;
    var pos = nat.map(runPos).sort(function (a, b) { return a - b; });
    for (i = 1; i < pos.length; i++) if (pos[i] === pos[i - 1]) return false;
    var span = pos[pos.length - 1] - pos[0] + 1, gaps = span - pos.length, wilds = jk + tw;
    if (gaps > wilds) return false;
    return span + (wilds - gaps) <= MAX_RUN;
  }
  function isSet(cards) {
    if (cards.length < 3 || cards.length > 4) return false;
    var nat = [], i;
    for (i = 0; i < cards.length; i++) { if (isTwo(cards[i])) return false; if (!isJoker(cards[i])) nat.push(cards[i]); }
    if (cards.length - nat.length > 1 || nat.length < 2) return false;
    var r = rank(nat[0]);
    if (r !== THREE && r !== ACE) return false;
    var suits = {};
    for (i = 0; i < nat.length; i++) { if (rank(nat[i]) !== r) return false; suits[suit(nat[i])] = 1; }
    return Object.keys(suits).length === nat.length;
  }
  function isMeld(cs) { return isRun(cs) || isSet(cs); }
  function canAdd(meld, card) { return isMeld(meld.concat([card])); }

  // استرداد الجوكر: هل تضع card مكان جوكر في هذه التنزيلة؟ يعيد التنزيلة الجديدة أو null.
  function positions(seq) {
    var nat = [];
    for (var k = 0; k < seq.length; k++) if (!isWild(seq[k])) nat.push([k, runPos(seq[k])]);
    if (!nat.length) return null;
    var step = (nat.length >= 2 && nat[nat.length - 1][1] < nat[0][1]) ? -1 : 1;
    var k0 = nat[0][0], p0 = nat[0][1], pos = [];
    for (var j = 0; j < seq.length; j++) pos.push(p0 + (j - k0) * step);
    for (j = 0; j < seq.length; j++) if (!isWild(seq[j]) && runPos(seq[j]) !== pos[j]) return null;
    return pos;
  }
  function jokerSwap(meld, card) {
    var hasJ = meld.some(isJoker);
    if (!hasJ || isJoker(card)) return null;
    var jIdx = -1; for (var k = 0; k < meld.length; k++) if (isJoker(meld[k])) { jIdx = k; break; }
    var neo = meld.slice(); neo[jIdx] = card;
    if (isSet(meld)) { if (isTwo(card)) return null; return isSet(neo) ? neo : null; }
    var pos = positions(meld); if (!pos) return null;
    if (isTwo(card)) {
      var atEnd = jIdx === 0 || jIdx === meld.length - 1;
      return (atEnd && isRun(neo) && positions(neo)) ? neo : null;
    }
    var firstNat = null; for (k = 0; k < meld.length; k++) if (!isWild(meld[k])) { firstNat = meld[k]; break; }
    if (suit(card) === suit(firstNat) && runPos(card) === pos[jIdx]) return isRun(neo) ? neo : null;
    return null;
  }
  // منع حشر الجوكر: إضافة card لا تجعل جوكراً محشوراً بين ورقتين
  function addKeepsJokerFree(meld, card) {
    var neo = meld.concat([card]);
    if (!isRun(neo)) return false;
    if (!neo.some(isJoker)) return true;
    // رتّب ثم تأكّد أن الجوكر في طرف
    var ord = orderRun(neo), ji = ord.findIndex(isJoker);
    return ji === 0 || ji === ord.length - 1 || !ord.some(isJoker);
  }
  function orderRun(cards) {
    var nat = cards.filter(function (c) { return !isWild(c); }).sort(function (a, b) { return runPos(a) - runPos(b); });
    var wilds = cards.filter(isJoker).concat(cards.filter(isTwo));
    function lastPos(seq) { for (var k = seq.length - 1; k >= 0; k--) if (!isWild(seq[k])) return runPos(seq[k]) + (seq.length - 1 - k); return -1; }
    var out = [nat[0]];
    for (var i = 1; i < nat.length; i++) {
      var gap = runPos(nat[i]) - lastPos(out) - 1;
      for (var g = 0; g < gap; g++) out.push(wilds.pop());
      out.push(nat[i]);
    }
    while (wilds.length) { if (lastPos(out) < MAX_RUN - 1) out.push(wilds.pop()); else out.unshift(wilds.pop()); }
    return out;
  }

  // ───────── أفضل تقسيم لليد (نقل hand.py) ─────────
  // مرشّح: أوراق طبيعية (فهارس) + عدد الجوكرات/الـ2 المطلوبة.
  function candidates(hand) {
    var jokers = [], twos = [], i, v;
    for (i = 0; i < hand.length; i++) { v = hand[i]; if (isJoker(v)) jokers.push(i); else if (isTwo(v)) twos.push(i); }
    var nj = jokers.length, nt = twos.length, out = {};
    function add(nat, j, t) { out[nat.join(",") + "|" + j + "|" + t] = { nat: nat, jokers: j, twos: t }; }
    function okRun(nat, j, t) {
      var s = nat.map(function (x) { return hand[x]; })
        .concat(jokers.slice(0, j).map(function (x) { return hand[x]; }))
        .concat(twos.slice(0, t).map(function (x) { return hand[x]; }));
      return isRun(s);
    }
    // سلاسل
    for (var su = 0; su < 4; su++) {
      var byPos = {};
      for (i = 0; i < hand.length; i++) { v = hand[i]; if (!isWild(v) && suit(v) === su) (byPos[runPos(v)] || (byPos[runPos(v)] = [])).push(i); }
      if (Object.keys(byPos).length < 2) continue;
      for (var a = 0; a < 12; a++) for (var b = a + 2; b < 12; b++) {
        var present = []; for (var p = a; p <= b; p++) if (byPos[p]) present.push(p);
        if (present.length < 2) continue;
        var missing = (b - a + 1) - present.length, fills;
        if (missing === 0) fills = [[0, 0]];
        else if (missing === 1) fills = [[1, 0], [0, 1]].filter(function (f) { return f[0] <= nj && f[1] <= nt; });
        else if (missing === 2) fills = (nj && nt) ? [[1, 1]] : [];
        else continue;
        for (var copy = 0; copy < 2; copy++) {
          if (copy === 1 && present.every(function (q) { return byPos[q].length === 1; })) continue;
          var nat = present.map(function (q) { return byPos[q][Math.min(copy, byPos[q].length - 1)]; }).sort(function (x, y) { return x - y; });
          for (var fi = 0; fi < fills.length; fi++) if (okRun(nat, fills[fi][0], fills[fi][1])) add(nat, fills[fi][0], fills[fi][1]);
        }
      }
    }
    // ورقة واحدة + جوكر + 2
    if (nj && nt) { var seen = {}; for (i = 0; i < hand.length; i++) { v = hand[i]; if (isWild(v) || seen[baseOf(v)]) continue; seen[baseOf(v)] = 1; if (okRun([i], 1, 1)) add([i], 1, 1); } }
    // مجموعات (ثلاثات/آصات)
    [THREE, ACE].forEach(function (r) {
      var bySuit = {};
      for (i = 0; i < hand.length; i++) { v = hand[i]; if (!isWild(v) && rank(v) === r) (bySuit[suit(v)] || (bySuit[suit(v)] = [])).push(i); }
      var suits = Object.keys(bySuit).map(Number);
      function combos(arr, k) { var res = []; (function go(st, cur) { if (cur.length === k) { res.push(cur.slice()); return; } for (var x = st; x < arr.length; x++) { cur.push(arr[x]); go(x + 1, cur); cur.pop(); } })(0, []); return res; }
      [2, 3, 4].forEach(function (k) {
        combos(suits, k).forEach(function (combo) {
          for (var copy = 0; copy < 2; copy++) {
            var nat = combo.map(function (x) { return bySuit[x][Math.min(copy, bySuit[x].length - 1)]; }).sort(function (p, q) { return p - q; });
            var jset = nj ? [0, 1] : [0];
            jset.forEach(function (j) { var s = nat.map(function (x) { return hand[x]; }).concat(jokers.slice(0, j).map(function (x) { return hand[x]; })); if (isSet(s)) add(nat, j, 0); });
          }
        });
      });
    });
    return Object.keys(out).map(function (k) { return out[k]; });
  }

  function bestPartition(hand, cands) {
    cands = cands || candidates(hand);
    var jokers = [], twos = [], i;
    for (i = 0; i < hand.length; i++) { if (isJoker(hand[i])) jokers.push(i); else if (isTwo(hand[i])) twos.push(i); }
    var memo = {};
    function search(usedMask, jLeft, tLeft, idx) {
      // أعِد {pts, chosen:[cand...]} الأمثل من المرشّحات بدءاً من idx
      var key = usedMask + "|" + jLeft + "|" + tLeft + "|" + idx;
      if (memo[key]) return memo[key];
      var best = { pts: 0, chosen: [] };
      for (var c = idx; c < cands.length; c++) {
        var cd = cands[c];
        if (cd.jokers > jLeft || cd.twos > tLeft) continue;
        var ok = true, m = 0;
        for (var n = 0; n < cd.nat.length; n++) { if (usedMask & (1 << cd.nat[n])) { ok = false; break; } m |= (1 << cd.nat[n]); }
        if (!ok) continue;
        var sub = search(usedMask | m, jLeft - cd.jokers, tLeft - cd.twos, c + 1);
        var pts = sub.pts + meldPtsOf(cd);
        if (pts > best.pts) best = { pts: pts, chosen: [cd].concat(sub.chosen) };
      }
      memo[key] = best; return best;
    }
    function meldPtsOf(cd) {
      var s = 0, n; for (n = 0; n < cd.nat.length; n++) s += points(hand[cd.nat[n]]);
      s += cd.jokers * 4 + cd.twos * 2; return s;
    }
    if (hand.length > 30) return greedy(hand, cands);       // أمان للأيدي الكبيرة جداً
    var res = search(0, jokers.length, twos.length, 0);
    return assign(hand, res.chosen);
  }
  function greedy(hand, cands) {
    cands = cands.slice().sort(function (a, b) { return (b.nat.length + b.jokers + b.twos) - (a.nat.length + a.jokers + a.twos); });
    var used = {}, jk = [], tw = [], i;
    for (i = 0; i < hand.length; i++) { if (isJoker(hand[i])) jk.push(i); else if (isTwo(hand[i])) tw.push(i); }
    var chosen = [];
    cands.forEach(function (cd) {
      if (cd.jokers > jk.length || cd.twos > tw.length) return;
      if (cd.nat.some(function (x) { return used[x]; })) return;
      cd.nat.forEach(function (x) { used[x] = 1; }); for (i = 0; i < cd.jokers; i++) jk.pop(); for (i = 0; i < cd.twos; i++) tw.pop();
      chosen.push(cd);
    });
    return assign(hand, chosen);
  }
  function assign(hand, chosen) {
    var jk = [], tw = [], i;
    for (i = 0; i < hand.length; i++) { if (isJoker(hand[i])) jk.push(i); else if (isTwo(hand[i])) tw.push(i); }
    var melds = [], usedIdx = {};
    chosen.forEach(function (cd) {
      var m = cd.nat.slice();
      for (i = 0; i < cd.jokers; i++) m.push(jk.pop());
      for (i = 0; i < cd.twos; i++) m.push(tw.pop());
      m.forEach(function (x) { usedIdx[x] = 1; });
      melds.push(m);
    });
    var dead = []; for (i = 0; i < hand.length; i++) if (!usedIdx[i]) dead.push(i);
    var pts = 0; melds.forEach(function (m) { m.forEach(function (x) { pts += points(hand[x]); }); });
    return { melds: melds, points: pts, deadwood: dead, values: function () { return melds.map(function (m) { return m.map(function (x) { return hand[x]; }); }); } };
  }

  // ───────── كشف النوع والمقاعد ─────────
  function detectMode(S) {
    var n = (S && (S.num_players || (S.only_players && S.only_players.length) ||
      (S.competition_replay_options && S.competition_replay_options.num_seats))) || null;
    return n === 4 ? "team" : "solo";
  }
  function partnerOf(seat) { return (seat + 2) % 4; }
  function teamOf(seat) { return seat % 2; }

  // ───────── قارئ الطاولة من hs.stacks ─────────
  function stackVals(S, nm) { var s = (S.hs && S.hs.stacks && S.hs.stacks[nm]) || {}; return (s.contains || []).map(function (c) { return c.val; }); }
  function stackIds(S, nm) { var s = (S.hs && S.hs.stacks && S.hs.stacks[nm]) || {}; return (s.contains || []).map(function (c) { return [c.val, c.id]; }); }
  function meldsBySeat(S) {
    var out = {}, st = (S.hs && S.hs.stacks) || {};
    Object.keys(st).forEach(function (k) {
      if (k.indexOf("stack_ontable_") !== 0) return;
      var n = parseInt(k.slice("stack_ontable_".length), 10);
      var owner = n >= 100 ? (n / 100 | 0) : 0;            // 0..99 ← مقعد0، 100.. ← مقعد1/2/3
      (out[owner] || (out[owner] = [])).push((st[k].contains || []).map(function (c) { return c.val; }));
    });
    return out;
  }
  function counts(S) {
    var out = {}; for (var s = 0; s < 4; s++) { var st = (S.hs && S.hs.stacks && S.hs.stacks["stack_p_" + s]); if (st) out[s] = (st.contains || []).length; }
    return out;
  }
  // id ↔ val في يدي (الحركات تُرسل بالـ id)
  function idOf(S, me, targetVal) {
    var h = stackIds(S, "stack_p_" + me);
    for (var i = 0; i < h.length; i++) if (h[i][0] === targetVal) return h[i][1];
    return null;
  }

  // ───────── بواعث الحركات (البروتوكول المؤكَّد) ─────────
  function sendTakeDeck() { return { stack: "stack_deck", action: "take_card" }; }
  function sendTakeFire(id) { return { card: id, action: "take_from_tf" }; }
  function sendGoDown(groupsOfIds) { return { groups: groupsOfIds, action: "go_down" }; }
  function sendAddToOntable(id, me, ontableName, cardIndex) { return { card: id, from_name: "stack_p_" + me, to_name: ontableName, card_index: cardIndex, action: "add_to_ontable" }; }
  function sendDiscard(id, me) { return { card: id, from_name: "stack_p_" + me, to_name: "stack_table_fire", action: "move" }; }

  window.Banakil = {
    // أوراق
    isJoker: isJoker, baseOf: baseOf, rank: rank, suit: suit, isTwo: isTwo, isWild: isWild,
    runPos: runPos, points: points, name: name, names: names, handPoints: handPoints, meldPoints: meldPoints,
    // قواعد
    isRun: isRun, isSet: isSet, isMeld: isMeld, canAdd: canAdd, jokerSwap: jokerSwap,
    addKeepsJokerFree: addKeepsJokerFree, orderRun: orderRun,
    // تقسيم
    candidates: candidates, bestPartition: bestPartition,
    // طاولة
    detectMode: detectMode, partnerOf: partnerOf, teamOf: teamOf,
    stackVals: stackVals, stackIds: stackIds, meldsBySeat: meldsBySeat, counts: counts, idOf: idOf,
    // بروتوكول
    sendTakeDeck: sendTakeDeck, sendTakeFire: sendTakeFire, sendGoDown: sendGoDown,
    sendAddToOntable: sendAddToOntable, sendDiscard: sendDiscard,
    GO_OUT_BONUS: GO_OUT_BONUS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = window.Banakil;
})(typeof window !== "undefined" ? window : (this.window = this));


/* خطّاف جواكر + بوت 400 + بناكل (v0.27)
   - التقاط كل الإطارات (IN/OUT) كما قبل.
   - عقل لعب قوي منقول حرفياً من play_engine (يكسب 100% من الأكلات القابلة للكسب).
   - مزايدة آلية من bid_engine (جدول احتمالات من 7392 يد حقيقية) → يلعب وحده تماماً.
   - v0.8: «الحَكَم» يحاكي الأوراق المخفية قبل كل ورقة ويصحّح قرار المحرّك، ويسجّل قيمة كل خيار.
   - الحكم = الكبة ♣ (tarneeb=0)، الشريك = المقعد المقابل (me+2). */
(function () {
  var J = window.__jw = window.__jw || {
    n: 0, on: false, S: {}, me: null, acted: "", bidActed: "",
    gid: null, sock: null, played: [], voids: [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]
  };
  function resetDeal() {
    J.cPrev = null; J.h0 = null; J.played = []; J.acted = ""; J.bidActed = "";
    J.voids = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
    J.trk = newTrk();
  }
  /* متتبّع اللعب: من لعب ماذا، والأكلة الجارية، وعدد الأكلات — مستقلّ عن ترتيب رسائل السيرفر */
  function newTrk() { return { shown: [[],[],[],[]], cur: [], tw: [0,0,0,0], seen: {} }; }
  function note(seat, card) {
    var k = J.trk || (J.trk = newTrk());
    if (typeof card !== "number" || card < 0 || k.seen[card] || !(seat >= 0 && seat < 4)) return;
    k.seen[card] = 1; k.shown[seat].push(card); k.cur.push([seat, card]);
    if (J.played.indexOf(card) < 0) J.played.push(card);
    var ld = suit(k.cur[0][1]);
    if (suit(card) !== ld) J.voids[seat][ld] = 1;
    if (k.cur.length === 4) { k.tw[trickWinner(k.cur)[0]]++; k.cur = []; }
    saveTrk();
  }
  /* ===== العودة التلقائية للمقعد =====
     بعد انقطاع طويل يضع السيرفر لاعباً آلياً مكاننا وتتحوّل الصفحة إلى مشاهدة.
     نرسل نفس طلب العودة الذي يرسله زر الصفحة — فقط والبوت مشغّل، وبحدّ أقصى 5 محاولات متباعدة. */
  function rejoin(why) {
    if (!J.on || J.me == null || J.gid == null || J.S.final_result) return;
    if (J.rjGid !== J.gid) { J.rjGid = J.gid; J.rjN = 0; J.rjT = 0; }
    if (J.rjWait || J.rjN >= 5 || Date.now() - J.rjT < 4000) return;
    J.rjWait = 1; var gid = J.gid, me = J.me;
    setTimeout(function () {
      J.rjWait = 0;
      if (!J.on || J.gid !== gid || !J.sock || J.S.final_result) return;
      J.rjN++; J.rjT = Date.now(); J.n++;
      try { J.sock.send(JSON.stringify(["engine", "join_game", [gid, null, me, null, {}], "m" + J.n])); } catch (e) { return; }
      if (window.AndroidBridge) AndroidBridge.onFrame("BOT", "REJOIN " + why + " #" + J.rjN + " seat=" + me);
    }, 900);
  }
  // نحفظ ما لُعب حتى لا ننساه إن أُعيد تحميل الصفحة وسط اللفة
  function saveTrk() {
    try { window.sessionStorage.setItem("__jwtrk", JSON.stringify({ gid: J.gid, trk: J.trk, voids: J.voids, played: J.played, h0: J.h0 })); } catch (e) {}
  }
  function loadTrk() {
    try {
      if (J.trk && J.played.length) return;
      var o = JSON.parse(window.sessionStorage.getItem("__jwtrk") || "null"), hand = myHand(), ne = (J.S.hs || {}).num_eaten || [], i;
      if (!o || !o.trk || o.gid !== J.gid || !hand.length || J.S.state !== "in_hand") return;
      for (i = 0; i < hand.length; i++) if (o.trk.seen[hand[i]]) return;                      // لفة أخرى
      for (i = 0; i < 4; i++) if ((ne[i] || 0) < o.trk.tw[i]) return;
      if (o.trk.shown[J.me].length > 13 - hand.length) return;
      J.trk = o.trk; J.voids = o.voids; J.played = o.played; J.h0 = o.h0 || null;
    } catch (e) {}
  }
  // آخر أكلة كما أكّدها السيرفر: [القائد، [أربع أوراق بترتيب اللعب]] — تشمل ورقتنا، ولا تُحسب ورقة مرفوضة
  function noteRound(v) {
    if (!v || typeof v[0] !== "number" || !v[1] || v[1].length !== 4) return;
    for (var i = 0; i < 4; i++) note((v[0] + i) % 4, v[1][i]);
  }
  // بعد كل رسالة: أي ورقة على الطاولة لم تصلنا كحركة تُستنتج من ترتيب المقاعد
  function syncTable() {
    try {
      var tb = J.S.hs.stacks["stack_table"].contains || [], k = J.trk || (J.trk = newTrk()), n = tb.length;
      if (!n || !inPlay(J.S.hs)) return;
      var ld = k.cur.length ? k.cur[0][0] : (n < 4 ? ((J.S.hs.player_turn - n) % 4 + 4) % 4 : -1);
      if (ld < 0) return;
      for (var i = 0; i < n; i++) note((ld + i) % 4, tb[i]);
    } catch (e) {}
  }

  /* ===================== أدوات الورق ===================== */
  var TRUMP = 0;
  function suit(v) { return Math.floor(v / 13); }
  function rank(v) { return v % 13; }
  function beats(card, cur, lead) {
    var cs = suit(card), cus = suit(cur);
    if (cs === cus) return rank(card) > rank(cur);
    if (cs === TRUMP) return true;
    return false;
  }
  function trickWinner(plays) {
    var ws = plays[0][0], wc = plays[0][1];
    for (var i = 1; i < plays.length; i++) if (beats(plays[i][1], wc, suit(plays[0][1]))) { ws = plays[i][0]; wc = plays[i][1]; }
    return [ws, wc];
  }
  function isBoss(card, hand, played) {
    var s = suit(card), seen = {}, i;
    for (i = 0; i < hand.length; i++) seen[hand[i]] = 1;
    for (i = 0; i < played.length; i++) seen[played[i]] = 1;
    for (var r = rank(card) + 1; r < 13; r++) if (!seen[s * 13 + r]) return false;
    return true;
  }
  function bySuitAsc(hand, s) {
    return hand.filter(function (c) { return suit(c) === s; }).sort(function (a, b) { return rank(a) - rank(b); });
  }

  /* ===================== اختيار الورقة القوي (منقول حرفياً) ===================== */
  function strongChoose(hand, trick, hero, played) {
    var partner = (hero + 2) % 4;
    var trumps = bySuitAsc(hand, TRUMP);
    if (!trick.length) {
      // القيادة: أقوى boss غير حكم، ثم boss حكم، وإلا أدنى من أطول نوع غير حكم (توفير الحكم)
      var bosses = hand.filter(function (c) { return isBoss(c, hand, played); });
      var ntb = bosses.filter(function (c) { return suit(c) !== TRUMP; });
      if (ntb.length) return ntb.sort(function (a, b) { return rank(b) - rank(a); })[0];
      if (bosses.length) return bosses.sort(function (a, b) { return rank(b) - rank(a); })[0];
      var side = [];
      for (var s = 0; s < 4; s++) if (s !== TRUMP && bySuitAsc(hand, s).length) side.push(s);
      if (side.length) {
        var longest = side.sort(function (a, b) { return bySuitAsc(hand, b).length - bySuitAsc(hand, a).length; })[0];
        return bySuitAsc(hand, longest)[0];
      }
      return trumps[0];
    }
    // الاتّباع
    var lead = suit(trick[0][1]);
    var w = trickWinner(trick), winSeat = w[0], winCard = w[1];
    var partnerWinning = (winSeat === partner);
    var followable = bySuitAsc(hand, lead);
    if (followable.length) {
      if (partnerWinning) return followable[0];               // الشريك كاسب ⇒ لا تهدر
      var winning = followable.filter(function (c) { return beats(c, winCard, lead); });
      if (winning.length) return winning[0];                  // أرخص ورقة كاسبة
      return followable[0];                                   // لا تقدر ⇒ اهرب بالأدنى
    }
    // فاقد النوع
    var lowestDiscard = hand.slice().sort(function (a, b) {
      var at = suit(a) === TRUMP ? 1 : 0, bt = suit(b) === TRUMP ? 1 : 0;
      if (at !== bt) return at - bt; return rank(a) - rank(b);
    })[0];
    if (partnerWinning) return lowestDiscard;
    var winT = trumps.filter(function (t) { return beats(t, winCard, lead); });
    if (winT.length) return winT[0];                          // أرخص حكم كاسب
    return lowestDiscard;
  }

  /* ===== المحرّك الاحترافي = القوي + تجاوزات شراكة آمنة (belief) ===== */
  function currentWinner(trick) { return trickWinner(trick); }
  function partnerSafe(wc, lead, hand, played) {
    var wcs = suit(wc), seen = {}, i;
    for (i = 0; i < hand.length; i++) seen[hand[i]] = 1;
    for (i = 0; i < played.length; i++) seen[played[i]] = 1;
    seen[wc] = 1;
    for (var r = rank(wc) + 1; r < 13; r++) if (!seen[wcs * 13 + r]) return false; // أعلى منه في نفس اللون خارج يدي
    return true;
  }
  function lowestDiscardOf(hand) {
    return hand.slice().sort(function (a, b) {
      var at = suit(a) === TRUMP ? 1 : 0, bt = suit(b) === TRUMP ? 1 : 0;
      if (at !== bt) return at - bt; return rank(a) - rank(b);
    })[0];
  }
  function proChoose(hand, trick, hero, played, bids, leader) {
    var base = strongChoose(hand, trick, hero, played);
    bids = bids || [2, 2, 2, 2];
    var partner = (hero + 2) % 4, opp0 = (hero + 1) % 4, opp1 = (hero + 3) % 4;
    var myBid = bids[hero], pBid = bids[partner];
    var V = J.voids;
    var outTr = []; for (var r = 0; r < 13; r++) { var tc = TRUMP * 13 + r; if (hand.indexOf(tc) < 0 && played.indexOf(tc) < 0) outTr.push(tc); }
    var oppHasTrump = outTr.length > 0 && !(V[opp0][TRUMP] && V[opp1][TRUMP]);
    var trumps = bySuitAsc(hand, TRUMP);

    if (!trick.length) {
      var hasNtBoss = hand.some(function (c) { return suit(c) !== TRUMP && isBoss(c, hand, played); });
      // (و) دعم الشريك الكبير (من إشاراتك): شريكي هو المزايد الكبير الوحيد (5+، الأكبر، أكبر منّي) وأنجزتُ طلبي
      //     ⇒ لا تكنز (الزائد بلا قيمة ويخنق الشريك)؛ ادعمه: اسحب بأدنى طرنيب وإلا العب أدنى ورقة جانبية
      var maxBid0 = Math.max(bids[0], bids[1], bids[2], bids[3]);
      var twL = (J.S.hs && J.S.hs.num_eaten) || [0, 0, 0, 0];
      if (pBid >= 5 && pBid === maxBid0 && pBid > myBid && (twL[hero] || 0) >= myBid) {
        if (trumps.length && oppHasTrump) return trumps[0];
        var sidesS = [];
        for (var ss = 1; ss < 4; ss++) if (bySuitAsc(hand, ss).length) sidesS.push(ss);
        if (sidesS.length) {
          var loCard = null;
          for (var k = 0; k < sidesS.length; k++) { var lc = bySuitAsc(hand, sidesS[k])[0]; if (loCard === null || rank(lc) < rank(loCard)) loCard = lc; }
          if (loCard !== null) return loCard;
        }
      }
      // (أ) دعم شريك طلب 5+: طرنيب boss، وإلا (بلا ورقة مضمونة) أدنى طرنيب لدعم السحب
      if (pBid >= 5 && pBid >= myBid && oppHasTrump && trumps.length) {
        var trb = trumps.filter(function (t) { return isBoss(t, hand, played); });
        if (trb.length) return trb[trb.length - 1];
        return trumps[0];   // اسحب طرنيباً لدعم الشريك 5+ حتى مع ملاك جانبي (قاعدتك؛ آمنة بالمحاكاة)
      }
      // (هـ) المزايد الأكبر يسحب طرنيب الخصوم حتى نفادِه (طرنيب مضمون، وإلا أعلى)
      var maxBid = Math.max(bids[0], bids[1], bids[2], bids[3]);
      if (myBid === maxBid && myBid >= 5 && trumps.length >= 2 && oppHasTrump) {
        var trb2 = trumps.filter(function (t) { return isBoss(t, hand, played); });
        return trb2.length ? trb2[trb2.length - 1] : trumps[0];  // بلا مضمون: أدنى طرنيب
      }
      if (!hasNtBoss) {
        // (ب) أعِد لون الشريك المقطوع ليطرنب
        for (var s = 1; s < 4; s++) {
          if (V[partner][s] && !(V[opp0][s] && V[opp1][s])) {
            var mine = bySuitAsc(hand, s);
            if (mine.length) return mine[0];
          }
        }
        // (د) بلا ورقة مضمونة: قُد أدنى من أقصر نوع جانبي (لتفريغه والتطرنيب لاحقاً)
        var sides = [];
        for (var s2 = 1; s2 < 4; s2++) if (bySuitAsc(hand, s2).length) sides.push(s2);
        if (sides.length) {
          var shortest = sides.sort(function (a, b) { return bySuitAsc(hand, a).length - bySuitAsc(hand, b).length; })[0];
          return bySuitAsc(hand, shortest)[0];
        }
      }
      return base;
    }
    // الاتّباع
    var lead = suit(trick[0][1]);
    var w = currentWinner(trick), winSeat = w[0], winCard = w[1];
    // «اليد الثانية منخفضة»: أنا ثاني لاعب (القائد خصم) ⇒ لا ترفع إلا بورقة مضمونة
    if (trick.length === 1) {
      var f2 = bySuitAsc(hand, lead);
      if (f2.length) {
        var w2 = f2.filter(function (c) { return beats(c, winCard, lead); });
        var bossW = w2.filter(function (c) { return isBoss(c, hand, played); });
        if (bossW.length) return bossW[0];
        return f2[0];
      }
    }
    var after = []; for (var j = trick.length + 1; j < 4; j++) after.push((leader + j) % 4);
    var afterOpps = after.filter(function (s) { return s === opp0 || s === opp1; });
    var letPartner = (after.indexOf(partner) >= 0 && V[partner][lead] && outTr.length > 0 &&
                      (winSeat === opp0 || winSeat === opp1));
    if (letPartner) {
      var foll = bySuitAsc(hand, lead);
      if (foll.length) {
        if (foll.some(function (c) { return beats(c, winCard, lead); })) return foll[0];
      } else {
        return lowestDiscardOf(hand);
      }
    }
    // الشريك كاسب الآن: غطِّ إن كان خصمٌ بعدي يقدر يتفوّق، أو خذها بنفسك إن كنت المزايد الأكبر وتحتاجها
    if (winSeat === partner) {
      var unsafe = afterOpps.length > 0 && !partnerSafe(winCard, lead, hand, played);
      var tw = (J.S.hs && J.S.hs.num_eaten) || [0, 0, 0, 0];
      var needMine = (bids[hero] > bids[partner] && (tw[hero] || 0) < bids[hero] && (tw[partner] || 0) >= bids[partner]);
      if (unsafe || needMine) {
        var foll2 = bySuitAsc(hand, lead);
        if (foll2.length) {
          var winners2 = foll2.filter(function (c) { return beats(c, winCard, lead); });
          if (winners2.length) {
            if (needMine) return winners2[0];                 // أحتاج الأكلة لطلبي
            var bossW2 = winners2.filter(function (c) { return isBoss(c, hand, played); });
            if (bossW2.length) return bossW2[0];              // غطِّ الشريك بكاسبة مضمونة فقط
            return foll2[0];                                  // لا مضمونة ⇒ لا تهدر، العب تحت الشريك
          }
          return foll2[0];
        }
        if (unsafe) {   // القطع للحماية فقط، لا لسرقة الشريك عبثاً
          var wt2 = bySuitAsc(hand, TRUMP).filter(function (t) { return beats(t, winCard, lead); });
          if (wt2.length) return wt2[0];
        }
        return lowestDiscardOf(hand);
      }
      // المزايد الكبير يخطف أكلته مبكراً (من إشاراتك): طلبي أكبر وأحتاج، والشريك يسعه خسارة هذه ويظلّ يُنجز طلبه
      var remain2 = 13 - ((tw[0] || 0) + (tw[1] || 0) + (tw[2] || 0) + (tw[3] || 0));
      if (bids[hero] > bids[partner] && (tw[hero] || 0) < bids[hero] && (tw[partner] || 0) < bids[partner] &&
          (bids[partner] - (tw[partner] || 0)) <= remain2 - 1) {
        var foll3b = bySuitAsc(hand, lead);
        if (foll3b.length) {
          var bossW3 = foll3b.filter(function (c) { return beats(c, winCard, lead) && isBoss(c, hand, played); });
          if (bossW3.length) return bossW3[0];   // اخطف بكاسبة مضمونة فقط
        }
      }
    }
    // «اليد الثالثة عالية» (مكتشَفة آليّاً): أنا ثالث لاعب + خصمٌ يكسب + أستطيع الكسب لكن الأرخص غير مضمون ⇒ ارفع بأعلى كاسبة
    if (trick.length === 2 && (winSeat === opp0 || winSeat === opp1)) {
      var foll3 = bySuitAsc(hand, lead);
      var winners3 = foll3.filter(function (c) { return beats(c, winCard, lead); });
      if (winners3.length && !isBoss(winners3[0], hand, played)) {
        return winners3[winners3.length - 1];
      }
    }
    // حرق الملاك (unblock): شريك مزايد كبير مخنوق + أنا فاقد نوع الفتح ⇒ ارمِ أعلى ملاك جانبي لإراحته
    var twU = (J.S.hs && J.S.hs.num_eaten) || [0, 0, 0, 0];
    var playedN = (twU[0] || 0) + (twU[1] || 0) + (twU[2] || 0) + (twU[3] || 0);
    var remainN = 13 - playedN, pNeeds = bids[partner] - (twU[partner] || 0);
    // حرق الملاك: فقط حين سنرمي أصلاً + الشريك 5+ ومخنوق فعلاً (متقدّمون + متأخّر عن طلبه) — لا من البداية
    if (bids[partner] >= 5 && bids[partner] > bids[hero] && playedN >= 5 &&
        pNeeds > 0 && pNeeds >= remainN - 1 &&
        bySuitAsc(hand, lead).length === 0 && suit(base) !== TRUMP) {
      var sideBoss = hand.filter(function (c) { return suit(c) !== TRUMP && isBoss(c, hand, played); });
      if (sideBoss.length) return sideBoss.sort(function (a, b) { return rank(b) - rank(a); })[0];
    }
    return base;
  }

  /* ===================== الحَكَم: محاكاة الأوراق المخفية (v0.8) =====================
     لكل ورقة قانونية: نوزّع الأوراق المخفية مئات المرات بما يوافق المعلومات العلنية فقط
     (الأنواع المقطوعة + ما لُعب + طلب كل لاعب)، نكمل اللفة، ونحسب متوسط نقاط الفريقين.
     نخالف قرار المحرّك الاحترافي فقط إذا كان الفرق أكبر من خطأ القياس. */
  var Judge = (function () {
    var VAL = [0,0,2,3,4,10,12,14,16,27,40,40,40,40], FULL = 8191;
    function lo(m) { return 31 - Math.clz32(m & -m); }
    function hi(m) { return 31 - Math.clz32(m); }
    function pc(m) { m -= (m >> 1) & 0x5555; m = (m & 0x3333) + ((m >> 2) & 0x3333); m = (m + (m >> 4)) & 0x0f0f; return (m + (m >> 8)) & 31; }
    function above(r) { return FULL & ~((2 << r) - 1); }
    // الحالة: H[16] أيدٍ (مقعد*4+نوع)، P[4] ملعوب، V[4] أنواع مقطوعة، W[4] أكلات، T أكلة جارية
    function mk() { return { H: new Int32Array(16), P: new Int32Array(4), V: new Int32Array(4), W: new Int32Array(4),
      B: [2,2,2,2], S: [0,0,0,0], TS: [0,0,0,0], TC: [0,0,0,0], n: 0, done: 0, leader: 0, ws: 0, wc: 0 }; }
    function copy(a, b) {
      a.H.set(b.H); a.P.set(b.P); a.V.set(b.V); a.W.set(b.W); a.B = b.B; a.S = b.S;
      for (var i = 0; i < b.n; i++) { a.TS[i] = b.TS[i]; a.TC[i] = b.TC[i]; }
      a.n = b.n; a.done = b.done; a.leader = b.leader; a.ws = b.ws; a.wc = b.wc;
    }
    function bossMask(own, pl) { var miss = FULL & ~(own | pl); return miss ? own & ~((2 << hi(miss)) - 1) : own; }
    function sideBest(H, o, P, onlyBoss) { // أعلى رتبة جانبية (من الأوراق المضمونة أو كلها)
      var b = -1, br = -1;
      for (var s = 1; s < 4; s++) { var m = onlyBoss ? bossMask(H[o + s], P[s]) : H[o + s]; if (m) { var r = hi(m); if (r > br) { br = r; b = s * 13 + r; } } }
      return b;
    }
    function sideLow(H, o) { var b = -1, br = 99; for (var s = 1; s < 4; s++) if (H[o + s]) { var r = lo(H[o + s]); if (r < br) { br = r; b = s * 13 + r; } } return b; }
    function discard(H, o) { var c = sideLow(H, o); return c >= 0 ? c : lo(H[o]); }
    function strong(g, me) {
      var H = g.H, o = me * 4, P = g.P, s, m;
      if (!g.n) {
        var c = sideBest(H, o, P, true); if (c >= 0) return c;
        m = bossMask(H[o], P[0]); if (m) return hi(m);
        var bl = 0, bs = -1; for (s = 1; s < 4; s++) { var l = pc(H[o + s]); if (l > bl) { bl = l; bs = s; } }
        return bs > 0 ? bs * 13 + lo(H[o + bs]) : lo(H[o]);
      }
      var ld = (g.TC[0] / 13) | 0, wsu = (g.wc / 13) | 0, wr = g.wc % 13, f = H[o + ld], pw = g.ws === ((me + 2) & 3);
      if (f) {
        if (pw) return ld * 13 + lo(f);
        m = wsu === ld ? f & above(wr) : 0;
        return ld * 13 + lo(m || f);
      }
      if (pw) return discard(H, o);
      m = wsu === 0 ? H[o] & above(wr) : H[o];
      return m ? lo(m) : discard(H, o);
    }
    function pro(g, me) {
      var H = g.H, o = me * 4, P = g.P, B = g.B, V = g.V, W = g.W, s, m, t;
      var p = (me + 2) & 3, o0 = (me + 1) & 3, o1 = (me + 3) & 3, my = B[me], pb = B[p], tr = H[o];
      var outT = FULL & ~(tr | P[0]), oht = outT && !((V[o0] & 1) && (V[o1] & 1)), mx = Math.max(B[0], B[1], B[2], B[3]);
      if (!g.n) {
        if (pb >= 5 && pb === mx && pb > my && W[me] >= my) { if (tr && oht) return lo(tr); t = sideLow(H, o); if (t >= 0) return t; }
        if ((pb >= 5 && pb >= my && oht && tr) || (my === mx && my >= 5 && pc(tr) >= 2 && oht)) { m = bossMask(tr, P[0]); return m ? hi(m) : lo(tr); }
        if (sideBest(H, o, P, true) < 0) {
          for (s = 1; s < 4; s++) if ((V[p] >> s & 1) && !((V[o0] >> s & 1) && (V[o1] >> s & 1)) && H[o + s]) return s * 13 + lo(H[o + s]);
          var bl = 99, bs = -1; for (s = 1; s < 4; s++) { var l = pc(H[o + s]); if (l && l < bl) { bl = l; bs = s; } }
          if (bs > 0) return bs * 13 + lo(H[o + bs]);
        }
        return strong(g, me);
      }
      var ws = g.ws, wc = g.wc, ld = (g.TC[0] / 13) | 0, wsu = (wc / 13) | 0, wr = wc % 13, f = H[o + ld];
      var win = f && wsu === ld ? f & above(wr) : 0, opp = ws === o0 || ws === o1;   // كاسباتي من نوع الفتح
      if (g.n === 1 && f) { m = win & bossMask(f, P[ld]); return ld * 13 + lo(m || f); }
      var pa = 0, oa = 0; for (var j = g.n + 1; j < 4; j++) { s = (g.leader + j) & 3; if (s === p) pa = 1; else if (s !== me) oa = 1; }
      if (pa && (V[p] >> ld & 1) && outT && opp) { if (f) { if (win) return ld * 13 + lo(f); } else return discard(H, o); }
      if (ws === p) {
        var unsafe = oa && (above(wr) & ~(H[o + wsu] | P[wsu])) !== 0;
        var need = my > pb && W[me] < my && W[p] >= pb;
        if (unsafe || need) {
          if (f) { if (win && need) return ld * 13 + lo(win); m = win & bossMask(f, P[ld]); return ld * 13 + lo(m || f); }
          if (unsafe) { m = wsu === 0 ? tr & above(wr) : tr; if (m) return lo(m); }
          return discard(H, o);
        }
        if (my > pb && W[me] < my && W[p] < pb && pb - W[p] <= 12 - g.done && f) { m = win & bossMask(f, P[ld]); if (m) return ld * 13 + lo(m); }
      }
      if (g.n === 2 && opp && win && !(bossMask(f, P[ld]) >> lo(win) & 1)) return ld * 13 + hi(win);
      var base = strong(g, me), nd = pb - W[p];
      if (pb >= 5 && pb > my && g.done >= 5 && nd > 0 && nd >= 12 - g.done && !f && base >= 13) { t = sideBest(H, o, P, true); if (t >= 0) return t; }
      return base;
    }
    function put(g, me, c) {
      var s = (c / 13) | 0; g.H[me * 4 + s] &= ~(1 << (c % 13));
      if (!g.n || (s === ((g.wc / 13) | 0) ? c > g.wc : s === 0)) { g.ws = me; g.wc = c; }
      g.TS[g.n] = me; g.TC[g.n++] = c;
      if (g.n === 4) {
        var ld = (g.TC[0] / 13) | 0;
        for (var i = 0; i < 4; i++) { var k = g.TC[i], ks = (k / 13) | 0; g.P[ks] |= 1 << (k % 13); if (ks !== ld) g.V[g.TS[i]] |= 1 << ld; }
        g.W[g.ws]++; g.done++; g.n = 0; g.leader = g.ws;
      }
    }
    // نقاط اللاعب: مضاعفة 5 و6 تُلغى في الجبر (رصيده قبل اللفة فوق 30)
    function pts(g, s) { var b = g.B[s], v = b < 14 ? VAL[b] : 40; if (g.S[s] > 30 && (b === 5 || b === 6)) v = b; return g.W[s] >= b ? v : -v; }
    var KEEP = 0.3;  // حين نرمي ورقة خاسرة: لا نرمي عالية إن كانت الأصغر مساوية تقريباً
    var DRAW = 0.6;  // هامش قاعدة «أخرج الطرنيب أولاً» بالنقاط
    var GAME = 30;   // وزن حسم اللعبة: منع خصم من بلوغ 41، أو بلوغنا نحن
    function wins(g, a, b) { var x = g.S[a] + pts(g, a), y = g.S[b] + pts(g, b); return (x >= 41 || y >= 41) && x > 0 && y > 0 ? 1 : 0; }
    function util(g, me) {
      var p = (me + 2) & 3, o = (me + 1) & 3, q = (me + 3) & 3;
      var a = wins(g, me, p), b = wins(g, o, q), r = a - b;
      if (a && b) { // بلغ الفريقان 41 معاً: يفوز صاحب أعلى رصيد فردي (مثال: 42 يغلب 41)
        var x = Math.max(g.S[me] + pts(g, me), g.S[p] + pts(g, p)), y = Math.max(g.S[o] + pts(g, o), g.S[q] + pts(g, q));
        r = x > y ? 1 : x < y ? -1 : 0;
      }
      return pts(g, me) + pts(g, p) - pts(g, o) - pts(g, q) + GAME * r;
    }
    function legalCards(g, me) {
      var r = [], ld = g.n ? (g.TC[0] / 13) | 0 : -1, only = ld >= 0 && g.H[me * 4 + ld];
      for (var s = 0; s < 4; s++) if (!only || s === ld) for (var m = g.H[me * 4 + s]; m; m &= m - 1) r.push(s * 13 + lo(m));
      return r;
    }
    /* آخر لاعب يعرف النتيجة: من كل نوع نُبقي أرخص كاسبة وأصغر خاسرة فقط (لا قطع بالبنت إن كفت الثلاثة) */
    function noWaste(g, cards) {
      if (g.n !== 3) return cards;
      var o = [], win = {}, lose = {};
      cards.forEach(function (c) {
        var s = (c / 13) | 0, w = s === ((g.wc / 13) | 0) ? c > g.wc : s === 0, t = w ? win : lose;
        if (t[s] == null) { t[s] = 1; o.push(c); }
      });
      return o;
    }
    function likeli(table, H, sh, o, bid) { // احتمال هذا الطلب بهذه اليد الأصلية (متعلَّم من التسجيلات)
      var h = 0; for (var s = 0; s < 4; s++) { var m = H[o + s] | sh[o + s]; h += (m >> 9 & 1) + 2 * (m >> 10 & 1) + 3 * (m >> 11 & 1) + 4 * (m >> 12 & 1); }
      return table[Math.min(8, pc(H[o] | sh[o]))][Math.min(7, (h / 3) | 0)][bid] || 0.001;
    }
    var need = [0,0,0,0], nd = [0,0,0,0];
    function deal(g, me, U, order, V, out, rnd) {
      for (var a = 0; a < 400; a++) {
        for (var i = 0; i < 16; i++) out[i] = 0;
        for (i = 0; i < 4; i++) nd[i] = need[i];
        var ok = true;
        for (var q = 0; q < 4 && ok; q++) {
          var s = order[q];
          for (var m = U[s]; m; m &= m - 1) {
            var tot = 0, k, p; for (k = 1; k < 4; k++) { p = (me + k) & 3; if (!(V[p] >> s & 1)) tot += nd[p]; }
            if (!tot) { ok = false; break; }
            var x = (rnd() * tot) | 0;
            for (k = 1; k < 4; k++) { p = (me + k) & 3; if (V[p] >> s & 1) continue; if (x < nd[p]) { out[p * 4 + s] |= m & -m; nd[p]--; break; } x -= nd[p]; }
          }
        }
        if (ok) return true;
      }
      return false;
    }
    /* g: الحالة (يدي فقط معروفة)، shown: ما كشفه كل مقعد [16]، table: جدول الطلبات أو null */
    function choose(g, me, shown, table, opt) {
      opt = opt || {}; var rnd = opt.rnd || Math.random, maxW = opt.worlds || 160, ms = opt.ms || 0, thr = opt.thr == null ? 1 : opt.thr;
      var base = pro(g, me), cards = noWaste(g, legalCards(g, me)), n = cards.length, i, s, k, bi = cards.indexOf(base);
      if (bi < 0) { if (legalCards(g, me).indexOf(base) >= 0) { cards.push(base); bi = n++; } else { bi = 0; base = cards[0]; } }
      var res = { card: base, base: base, cards: cards, worlds: 0, value: null };
      if (n < 2) return res;
      var V = [g.V[0], g.V[1], g.V[2], g.V[3]], U = [0,0,0,0], ld = g.n ? (g.TC[0] / 13) | 0 : 0, order = [0,1,2,3], tot = 0, un = 0;
      for (s = 0; s < 4; s++) U[s] = FULL & ~(g.P[s] | g.H[me * 4 + s]);
      for (i = 0; i < 4; i++) need[i] = i === me ? 0 : 13 - g.done;
      for (i = 0; i < g.n; i++) { s = (g.TC[i] / 13) | 0; U[s] &= ~(1 << (g.TC[i] % 13)); need[g.TS[i]]--; if (s !== ld) V[g.TS[i]] |= 1 << ld; }
      for (i = 0; i < 4; i++) { tot += need[i]; un += pc(U[i]); }
      if (tot !== un) { res.err = "count " + tot + "/" + un; return res; }
      var open = order.map(function (q) { var c = 0; for (var k = 1; k < 4; k++) if (!(V[(me + k) & 3] >> q & 1)) c++; return c; });
      order.sort(function (a, b) { return open[a] - open[b]; });
      // ورقة نكسب بها يقيناً عند القيادة: نقيّمها مع أفضل ورقة نقودها بعدها، لا مع متابعة افتراضية
      var noTr = (FULL & ~(g.P[0] | g.H[me * 4])) === 0, sure = [], two = [], x2 = mk(), hist = [];
      if (!g.n && g.done < 12) for (i = 0; i < n; i++) {
        s = (cards[i] / 13) | 0;
        if ((bossMask(g.H[me * 4 + s], g.P[s]) >> (cards[i] % 13) & 1) && (s === 0 || noTr || (V[(me + 1) & 3] & V[(me + 2) & 3] & V[(me + 3) & 3] & 1))) { sure[i] = 1; two[i] = {}; }
      }
      var sum = new Float64Array(n), d1 = new Float64Array(n), d2 = new Float64Array(n), val = new Float64Array(n);
      var tmp = new Int32Array(16), best = new Int32Array(16), x = mk(), K = table ? 6 : 1, t0 = Date.now(), w = 0;
      for (; w < maxW; w++) {
        if (ms && w >= 16 && (w & 1) === 0 && Date.now() - t0 > ms) break;
        var L = 0;
        for (k = 0; k < K; k++) {
          if (!deal(g, me, U, order, V, tmp, rnd)) { res.err = "deal"; return res; }
          var l = 1; if (table) for (i = 1; i < 4; i++) { s = (me + i) & 3; l *= likeli(table, tmp, shown, s * 4, g.B[s]); }
          L += l; if (rnd() * L <= l) best.set(tmp);
        }
        for (s = 0; s < 4; s++) best[me * 4 + s] = g.H[me * 4 + s];
        for (i = 0; i < n; i++) {
          copy(x, g); x.H.set(best); put(x, me, cards[i]);
          if (sure[i]) {
            while (x.n) { t = (x.leader + x.n) & 3; put(x, t, pro(x, t)); }
            for (var h2 = legalCards(x, me), z = 0; z < h2.length; z++) {
              copy(x2, x); x2.H.set(x.H); put(x2, me, h2[z]);
              while (x2.done < 13) { t = (x2.leader + x2.n) & 3; put(x2, t, pro(x2, t)); }
              (two[i][h2[z]] = two[i][h2[z]] || []).push(util(x2, me));
            }
            val[i] = 0; continue;
          }
          while (x.done < 13) { var t = (x.leader + x.n) & 3; put(x, t, pro(x, t)); }
          val[i] = util(x, me);
        }
        hist.push(Array.prototype.slice.call(val));
      }
      for (i = 0; i < n; i++) if (sure[i]) {
        var bm = -1e9, bl2 = null;
        for (k in two[i]) { for (var a2 = 0, q2 = 0; q2 < w; q2++) a2 += two[i][k][q2]; if (a2 > bm) { bm = a2; bl2 = two[i][k]; } }
        for (k = 0; k < w; k++) hist[k][i] = bl2[k];
      }
      for (k = 0; k < w; k++) for (i = 0; i < n; i++) { var d = hist[k][i] - hist[k][bi]; sum[i] += hist[k][i]; d1[i] += d; d2[i] += d * d; }
      var b = bi; for (i = 0; i < n; i++) if (sum[i] > sum[b]) b = i;
      var mean = d1[b] / w, se = Math.sqrt(Math.max(0, d2[b] / w - mean * mean) / (w - 1));
      // قاعدتك: لا طرنيب عند أحد وبيدي ورقة مضمونة ⇒ العبها، إلا إن كان البديل أفضل بوضوح (1.5 نقطة)
      var need2 = noTr && sure[bi] && base >= 13 ? 1.5 : 0;
      if (b !== bi && mean > thr * se && mean > need2) res.card = cards[b];
      // من ملاحظتك (رمى ختيار البستون): الورقة المرمية لا تكسب ⇒ ارمِ الأصغر رتبة بين الخيارات المتقاربة
      if (g.n && res.card >= 13) {
        var los = function (c) { return c >= 13 && !(((c / 13) | 0) === ((g.wc / 13) | 0) && c > g.wc); }, c0 = cards.indexOf(res.card), k0 = c0;
        if (los(res.card)) for (i = 0; i < n; i++) if (los(cards[i]) && (sum[c0] - sum[i]) / w <= KEEP && cards[i] % 13 < cards[k0] % 13) k0 = i;
        if (k0 !== c0) { res.card = cards[k0]; res.rule = "keep-high"; }
      }
      // قاعدتك: صاحب الطلب الأكبر (5+) يُخرج طرنيب الخصوم أولاً، ثم يلعب أوراقه الجانبية (إلا إن كانت الجانبية أفضل بوضوح)
      var B0 = g.B, a1 = (me + 1) & 3, a3 = (me + 3) & 3;
      if (!g.n && res.card >= 13 && !noTr && !(V[a1] & V[a3] & 1) && B0[me] >= 5 && B0[me] >= Math.max(B0[0], B0[1], B0[2], B0[3])) {
        var ti = -1, ci = cards.indexOf(res.card);
        for (i = 0; i < n; i++) if (cards[i] < 13 && (ti < 0 || sum[i] > sum[ti])) ti = i;
        if (ti >= 0 && (sum[ci] - sum[ti]) / w <= DRAW) { res.card = cards[ti]; res.rule = "draw"; }
      }
      res.worlds = w; res.gain = mean; res.ms = Date.now() - t0;
      res.value = Array.prototype.map.call(sum, function (v) { return Math.round(100 * v / w) / 100; });
      return res;
    }
    /* المزايدة بالمحاكاة: لكل طلب ممكن نكمل اللفة مئات المرات ونحسب نقاط الفريقين.
       إن كان مجموع الطلبات تحت العتبة تخرب اللفة (قيمتها صفر) — لذلك يرفع طلبه حين تستحق يده أن تُلعب. */
    function forced(s) { return s < 30 ? 2 : s < 40 ? 3 : s < 50 ? 4 : s < 60 ? 5 : 6; }
    function chooseBid(H, me, bids, first, scores, table, opt) {
      opt = opt || {}; var rnd = opt.rnd || Math.random, i, s, b, k, w;
      var g = mk(); for (s = 0; s < 4; s++) g.H[me * 4 + s] = H[s];
      g.S = scores; g.leader = first;
      var mins = scores.map(forced), mn = Math.max(opt.min || 2, mins[me]), top = Math.min(10, mn + 6);
      var thr = 9 + Math.max(mins[0], mins[1], mins[2], mins[3]), pos = (me - first + 4) & 3;
      var U = [0,0,0,0], V = [0,0,0,0], order = [0,1,2,3], none = new Int32Array(16), tmp = new Int32Array(16), best = new Int32Array(16), x = mk();
      for (s = 0; s < 4; s++) U[s] = FULL & ~H[s];
      for (i = 0; i < 4; i++) need[i] = i === me ? 0 : 13;
      var sum = [], t0 = Date.now(), maxW = opt.worlds || 400; for (b = mn; b <= top; b++) sum[b] = 0;
      for (w = 0; w < maxW; w++) {
        if (opt.ms && w >= 40 && (w & 3) === 0 && Date.now() - t0 > opt.ms) break;
        var L = 0;
        for (k = 0; k < 6; k++) {
          if (!deal(g, me, U, order, V, tmp, rnd)) return null;
          var l = 1; for (i = 0; i < pos; i++) { s = (first + i) & 3; l *= likeli(table, tmp, none, s * 4, bids[s]); }
          L += l; if (rnd() * L <= l) best.set(tmp);
        }
        for (s = 0; s < 4; s++) best[me * 4 + s] = H[s];
        var B = [0,0,0,0];
        for (i = 0; i < 4; i++) {
          s = (first + i) & 3; if (s === me) continue;
          if (i < pos) { B[s] = bids[s]; continue; }
          var z = 0; for (b = 2; b < 14; b++) z += likeli(table, best, none, s * 4, b);
          for (z *= rnd(), b = 2; b < 13; b++) { z -= likeli(table, best, none, s * 4, b); if (z <= 0) break; }
          B[s] = Math.max(b, mins[s]);
        }
        for (b = mn; b <= top; b++) {
          if (B[0] + B[1] + B[2] + B[3] + b < thr) continue;          // تخرب
          copy(x, g); x.H.set(best); x.B = B.slice(); x.B[me] = b;
          while (x.done < 13) { var t = (x.leader + x.n) & 3; put(x, t, pro(x, t)); }
          sum[b] += util(x, me);
        }
      }
      var bb = mn; for (b = mn; b <= top; b++) if (sum[b] > sum[bb]) bb = b;
      // قاعدتك: شريكك لم يطلب بعد وهو مجبور على 3+ ⇒ اطلب 3 كي لا تخرب اللفة عليه (إلا إن كانت 3 خسارة كبيرة)
      var rule = "", pm = (me + 2) & 3;
      var pPos = (pm - first + 4) & 3, pBefore = pPos < pos;
      // قاعدتك الأصلية: البوت يطلب قبل شريكه المجبور ⇒ يرفع 2 إلى 3 كي لا تخرب (فقط إن لم يكن الشريك قد طلب بعد)
      if (bb === 2 && !pBefore && mins[pm] >= 3 && (sum[2] - sum[3]) / w <= 2.5) { bb = 3; rule = "forced-partner"; }
      // قاعدتك (carry4): الشريك مجبور وطلب 4 قبل البوت ورصيد البوت 15+ ⇒ لا تخرّبها، اطلب أقلّ ما يكفي كي تمشي (وإن كانت يدك أقوى فالقيمة ترفعك)
      if (pBefore && bids[pm] === 4 && mins[pm] >= 3 && scores[me] >= 15) {
        var placed = 0, remF = 0;
        for (s = 0; s < 4; s++) {
          if (s === me) continue;
          if (((s - first + 4) & 3) < pos) placed += bids[s]; else remF += mins[s];
        }
        var needBid = thr - placed - remF; if (needBid < mn) needBid = mn; if (needBid > top) needBid = top;
        if (bb < needBid) { bb = needBid; rule = "carry4"; }
      }
      // قاعدتك (spoil37): الشريك رصيده 37 بالضبط وطلب 3 قبل البوت ⇒ اسعَ للخراب (اطلب الأدنى) إلا إن كانت يدك تستحق 5+
      if (pBefore && bids[pm] === 3 && scores[pm] === 37 && !opt.worth5) { bb = mn; rule = "spoil37"; }
      return { bid: bb, rule: rule, worlds: w, ms: Date.now() - t0, value: sum.slice(mn).map(function (v) { return Math.round(100 * v / w) / 100; }), min: mn };
    }
    return { mk: mk, put: put, pro: pro, choose: choose, chooseBid: chooseBid, pts: pts, pc: pc };
  })();
  /* احتمال كل طلب حسب (طول الكبة، النقاط÷3) — يولّده الأمر: python run.py learn train */
  /*LEARNED-TABLE-START*/
  var BID_TABLE = [[[0.0,0.0,0.855,0.0842,0.0275,0.0273,0.0032,0.0019,0.0003,0.0003,0.0001,0.0,0.0,0.0001],[0.0,0.0,0.8691,0.1061,0.0138,0.009,0.001,0.0006,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.8686,0.1138,0.0104,0.0061,0.0006,0.0004,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.8409,0.1319,0.0151,0.0112,0.0005,0.0003,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.8263,0.1267,0.0168,0.0288,0.0008,0.0005,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.717,0.1599,0.0492,0.0709,0.0016,0.001,0.0002,0.0002,0.0,0.0,0.0,0.0],[0.0,0.0,0.5307,0.1695,0.0463,0.2444,0.0049,0.003,0.0005,0.0005,0.0001,0.0001,0.0,0.0001],[0.0001,0.0001,0.4134,0.1366,0.0426,0.3818,0.0137,0.0083,0.0013,0.0014,0.0002,0.0002,0.0001,0.0002]],[[0.0,0.0,0.8457,0.1053,0.0355,0.0106,0.0019,0.0006,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.8558,0.1163,0.0213,0.0049,0.0014,0.0002,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.8677,0.1107,0.017,0.004,0.0003,0.0001,0.0,0.0,0.0,0.0,0.0,0.0002],[0.0,0.0,0.8488,0.1138,0.027,0.0095,0.0002,0.0001,0.0,0.0,0.0,0.0,0.0,0.0006],[0.0,0.0,0.7845,0.1645,0.0319,0.0184,0.0002,0.0001,0.0,0.0,0.0,0.0,0.0,0.0002],[0.0,0.0,0.6802,0.1973,0.0613,0.0603,0.0005,0.0003,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.4346,0.1909,0.0839,0.2866,0.0027,0.0009,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.2154,0.102,0.0917,0.5669,0.0202,0.0026,0.0004,0.0004,0.0001,0.0001,0.0,0.0001]],[[0.0,0.0,0.851,0.1069,0.0301,0.0085,0.0025,0.0003,0.0001,0.0001,0.0,0.0,0.0,0.0005],[0.0,0.0,0.8595,0.105,0.0261,0.0065,0.0023,0.0001,0.0,0.0,0.0,0.0,0.0,0.0005],[0.0,0.0,0.8574,0.1154,0.021,0.0053,0.0004,0.0001,0.0,0.0,0.0,0.0,0.0,0.0004],[0.0,0.0,0.8059,0.1512,0.0327,0.0087,0.0001,0.0003,0.0,0.0,0.0,0.0,0.0,0.0012],[0.0,0.0,0.6923,0.2281,0.0545,0.0245,0.0001,0.0002,0.0,0.0,0.0,0.0,0.0,0.0004],[0.0,0.0,0.5406,0.2302,0.101,0.1272,0.0008,0.0001,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.2893,0.1434,0.124,0.4296,0.0117,0.0018,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.1317,0.0594,0.1314,0.5982,0.0613,0.0177,0.0001,0.0002,0.0,0.0,0.0,0.0]],[[0.0,0.0,0.8348,0.1252,0.0305,0.0067,0.0008,0.0003,0.0,0.0,0.0,0.0,0.0,0.0017],[0.0,0.0,0.8188,0.1381,0.0359,0.0047,0.0006,0.0001,0.0,0.0,0.0,0.0,0.0,0.0018],[0.0,0.0,0.8077,0.1498,0.0317,0.0099,0.0002,0.0003,0.0,0.0,0.0,0.0,0.0,0.0003],[0.0,0.0,0.7094,0.212,0.0505,0.0263,0.0004,0.001,0.0,0.0,0.0,0.0,0.0,0.0003],[0.0,0.0,0.5218,0.2745,0.0969,0.1049,0.0012,0.0006,0.0,0.0,0.0,0.0,0.0,0.0001],[0.0,0.0,0.2714,0.2292,0.1351,0.356,0.0058,0.0025,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.0942,0.1037,0.0847,0.671,0.0359,0.0101,0.0,0.0004,0.0,0.0,0.0,0.0],[0.0,0.0,0.0439,0.0425,0.0616,0.6601,0.1313,0.0568,0.0001,0.0037,0.0,0.0,0.0,0.0]],[[0.0,0.0,0.8159,0.1259,0.0401,0.016,0.0006,0.0009,0.0001,0.0001,0.0,0.0,0.0,0.0005],[0.0,0.0,0.7658,0.1634,0.0543,0.0149,0.0003,0.0007,0.0,0.0,0.0,0.0,0.0,0.0006],[0.0,0.0,0.6538,0.2229,0.0716,0.0501,0.0011,0.0004,0.0,0.0,0.0,0.0,0.0,0.0001],[0.0,0.0,0.4424,0.2856,0.1121,0.155,0.0037,0.0012,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.2238,0.2353,0.1435,0.3835,0.01,0.0034,0.0003,0.0002,0.0,0.0,0.0,0.0],[0.0,0.0,0.079,0.1205,0.1139,0.6338,0.033,0.0166,0.0018,0.0012,0.0,0.0001,0.0,0.0],[0.0,0.0,0.0268,0.0525,0.0605,0.725,0.0835,0.0458,0.0018,0.0026,0.0,0.0015,0.0,0.0],[0.0,0.0,0.0307,0.0264,0.0259,0.5609,0.2026,0.1209,0.009,0.0224,0.0,0.0011,0.0,0.0]],[[0.0,0.0,0.7347,0.1774,0.0584,0.0244,0.0009,0.004,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.5579,0.2422,0.1075,0.0861,0.0018,0.0044,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.333,0.2545,0.1477,0.2556,0.0073,0.0018,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.1606,0.1919,0.1433,0.4787,0.0192,0.0062,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.0585,0.099,0.113,0.6583,0.0481,0.0203,0.0016,0.0012,0.0,0.0,0.0,0.0],[0.0,0.0,0.0184,0.0347,0.0799,0.6562,0.1263,0.0632,0.011,0.0095,0.0,0.0008,0.0,0.0],[0.0,0.0,0.0167,0.0155,0.0484,0.5292,0.1928,0.1493,0.0147,0.0234,0.0006,0.0094,0.0,0.0],[0.0,0.0,0.046,0.0176,0.0167,0.3009,0.1939,0.2973,0.0595,0.0537,0.0072,0.0072,0.0,0.0]],[[0.0,0.0,0.4751,0.2081,0.1703,0.1402,0.0023,0.0034,0.0002,0.0002,0.0,0.0,0.0,0.0],[0.0,0.0,0.2647,0.2468,0.1595,0.3166,0.0095,0.0028,0.0001,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.1057,0.1666,0.1352,0.5536,0.036,0.0029,0.0,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.0412,0.0779,0.1098,0.6586,0.0896,0.0221,0.0007,0.0,0.0,0.0,0.0,0.0],[0.0,0.0,0.0192,0.0366,0.0624,0.6048,0.1813,0.0875,0.0055,0.0028,0.0,0.0,0.0,0.0],[0.0,0.0,0.0143,0.0125,0.0484,0.4422,0.2425,0.1914,0.0177,0.03,0.0004,0.0004,0.0,0.0],[0.0,0.0,0.0321,0.0098,0.0313,0.2616,0.1955,0.273,0.0324,0.1492,0.0101,0.005,0.0,0.0],[0.0,0.0,0.1119,0.0343,0.0188,0.1389,0.0992,0.2639,0.0529,0.2013,0.0743,0.0043,0.0,0.0001]],[[0.0,0.0,0.2323,0.2087,0.1179,0.4235,0.0063,0.0039,0.0063,0.0007,0.0001,0.0001,0.0,0.0001],[0.0,0.0,0.1004,0.1305,0.0937,0.6118,0.0543,0.0012,0.0077,0.0002,0.0,0.0,0.0,0.0],[0.0,0.0,0.0357,0.0547,0.0522,0.6785,0.152,0.025,0.0018,0.0001,0.0,0.0,0.0,0.0],[0.0,0.0,0.022,0.0188,0.0416,0.5652,0.2258,0.1119,0.0139,0.0008,0.0,0.0,0.0,0.0],[0.0,0.0,0.0298,0.0209,0.027,0.3859,0.2545,0.2132,0.0624,0.0061,0.0,0.0,0.0,0.0],[0.0,0.0,0.0475,0.0192,0.0523,0.2186,0.2107,0.3412,0.0625,0.0408,0.0072,0.0,0.0,0.0],[0.0,0.0,0.1076,0.033,0.039,0.112,0.094,0.2565,0.0381,0.2481,0.0714,0.0001,0.0,0.0001],[0.0001,0.0001,0.3106,0.0953,0.0406,0.1233,0.0247,0.0778,0.0129,0.2169,0.0973,0.0002,0.0001,0.0002]],[[0.0001,0.0001,0.3059,0.1416,0.04,0.4407,0.0129,0.0078,0.049,0.0013,0.0002,0.0002,0.0001,0.0002],[0.0,0.0,0.1791,0.0617,0.0234,0.5134,0.1038,0.0046,0.1127,0.0008,0.0001,0.0001,0.0,0.0001],[0.0,0.0,0.0913,0.028,0.0119,0.5182,0.2554,0.0657,0.0289,0.0004,0.0001,0.0,0.0,0.0001],[0.0,0.0,0.0761,0.0233,0.0099,0.319,0.2339,0.245,0.0802,0.0122,0.0001,0.0,0.0,0.0001],[0.0,0.0,0.1087,0.0333,0.0183,0.16,0.1343,0.2684,0.2083,0.0684,0.0001,0.0001,0.0,0.0001],[0.0001,0.0001,0.2322,0.0712,0.0666,0.1096,0.0446,0.2759,0.1359,0.0547,0.0089,0.0001,0.0001,0.0002],[0.0001,0.0001,0.3836,0.1176,0.0645,0.1378,0.0161,0.0818,0.0159,0.1216,0.0602,0.0002,0.0001,0.0003],[0.0001,0.0001,0.503,0.1543,0.0657,0.1808,0.0211,0.0129,0.002,0.0399,0.0193,0.0003,0.0001,0.0004]]];
  /*LEARNED-TABLE-END*/

  // رصيد كل لاعب قبل هذه اللفة
  function scoresBefore() {
    var o = [0, 0, 0, 0], tr = J.S.track_scores || [];
    for (var i = 0; i < tr.length; i++) for (var s = 0; s < 4; s++) o[s] += (tr[i] && tr[i][0] && tr[i][0][s]) || 0;
    return o;
  }
  /* يبني الحالة للحَكَم ويعيد قراره، أو null إن كانت المعلومات ناقصة (فنرجع للمحرّك الاحترافي) */
  function judgeChoose(hand, trick, me, bids) {
    var k = J.trk, i, s, c; if (!k) return { err: "no tracker" };
    for (i = 0; i < 4; i++) if (!(bids[i] >= 2)) return { err: "bids" };
    var done = 13 - hand.length, sum = k.tw[0] + k.tw[1] + k.tw[2] + k.tw[3];
    if (sum !== done || k.cur.length !== trick.length) return { err: "sync " + sum + "/" + done + " " + k.cur.length + "/" + trick.length };
    var g = Judge.mk(), sh = new Int32Array(16);
    for (i = 0; i < trick.length; i++) if (k.cur[i][0] !== trick[i][0] || k.cur[i][1] !== trick[i][1]) return { err: "trick" };
    for (i = 0; i < hand.length; i++) { if (k.seen[hand[i]]) return { err: "hand" }; g.H[me * 4 + suit(hand[i])] |= 1 << rank(hand[i]); }
    for (s = 0; s < 4; s++) {
      for (i = 0; i < k.shown[s].length; i++) { c = k.shown[s][i]; sh[s * 4 + suit(c)] |= 1 << rank(c); g.P[suit(c)] |= 1 << rank(c); }
      for (i = 0; i < 4; i++) if (J.voids[s][i]) g.V[s] |= 1 << i;
      g.W[s] = k.tw[s];
    }
    g.B = bids.slice(); g.S = scoresBefore(); g.done = done; g.leader = ((me - trick.length) % 4 + 4) % 4;
    for (i = 0; i < trick.length; i++) { c = trick[i][1]; g.P[suit(c)] &= ~(1 << rank(c)); }
    if (trick.length) {
      var w = trickWinner(trick); g.ws = w[0]; g.wc = w[1]; g.n = trick.length;
      for (i = 0; i < trick.length; i++) { g.TS[i] = trick[i][0]; g.TC[i] = trick[i][1]; }
    }
    return Judge.choose(g, me, sh, BID_TABLE, { worlds: 400, ms: 300 });
  }

  /* ===================== المزايدة (منقولة من bid_engine) ===================== */
  var CELL = {
    "0,6":[.42,0,0,0,0,0,0],"0,9":[.61,.11,.02,0,0,0,0],"0,12":[.85,.46,.04,0,0,0,0],
    "1,3":[.17,.05,0,0,0,0,0],"1,6":[.42,.07,.02,0,0,0,0],"1,9":[.71,.27,.04,.01,.01,0,0],
    "1,12":[.83,.50,.18,.02,0,0,0],"1,15":[.98,.75,.35,.15,.04,0,0],
    "2,0":[.06,0,0,0,0,0,0],"2,3":[.26,.06,0,0,0,0,0],"2,6":[.54,.16,.02,.01,0,0,0],
    "2,9":[.80,.38,.11,.01,0,0,0],"2,12":[.88,.65,.27,.06,0,0,0],"2,15":[.96,.81,.51,.12,0,0,0],
    "2,18":[1,.95,.81,.54,.22,.06,0],
    "3,0":[.28,.06,.03,0,0,0,0],"3,3":[.44,.12,.02,0,0,0,0],"3,6":[.70,.27,.06,.01,0,0,0],
    "3,9":[.88,.56,.19,.04,0,0,0],"3,12":[.96,.85,.47,.16,.03,.01,0],"3,15":[.99,.96,.81,.43,.12,.02,.01],
    "3,18":[1,1,.94,.76,.37,.14,.04],
    "4,0":[.44,.16,.06,0,0,0,0],"4,3":[.71,.29,.10,.03,0,0,0],"4,6":[.91,.62,.27,.07,.01,0,0],
    "4,9":[.96,.83,.48,.16,.04,.02,0],"4,12":[1,.95,.81,.48,.18,.05,.01],"4,15":[1,1,.96,.75,.42,.11,.04],
    "4,18":[1,1,1,.99,.79,.38,.15],
    "5,0":[.92,.67,.17,.04,.04,0,0],"5,3":[.98,.78,.29,.08,.01,0,0],"5,6":[.99,.92,.61,.25,.07,.01,0],
    "5,9":[1,.99,.87,.57,.21,.05,.01],"5,12":[1,1,.96,.85,.48,.16,.06],"5,15":[1,1,.99,.94,.77,.42,.11],
    "5,18":[1,1,1,.98,.93,.71,.47],
    "6,3":[1,1,.87,.50,.05,0,0],"6,6":[1,1,.94,.81,.28,.07,0],"6,9":[1,1,.99,.87,.57,.17,.05],
    "6,12":[1,1,1,.99,.87,.48,.18],"6,15":[1,1,1,.98,.93,.78,.41],
    "7,6":[1,1,1,.96,.69,.19,0],"7,9":[1,1,1,1,.93,.70,.17]
  };
  var MARGINAL = {
    0:[.58,.19,.04,0,0,0,0],1:[.59,.27,.09,.03,0,0,0],2:[.68,.38,.16,.04,.01,0,0],
    3:[.79,.52,.28,.12,.04,.01,0],4:[.92,.76,.54,.31,.15,.05,.01],5:[1,.95,.79,.58,.33,.14,.05],
    6:[1,1,.97,.87,.59,.32,.12],7:[1,1,1,.98,.85,.53,.25],8:[1,1,1,1,1,.93,.60],9:[1,1,1,1,1,1,.80]
  };
  var BUCKETS = [0,3,6,9,12,15,18];
  function probsRow(tl, hcp) {
    tl = Math.max(0, Math.min(9, tl));
    var bucket = 0, i;
    for (i = 0; i < BUCKETS.length; i++) if (hcp >= BUCKETS[i]) bucket = BUCKETS[i];
    var order = [bucket];
    for (i = BUCKETS.length - 1; i >= 0; i--) if (BUCKETS[i] < bucket) order.push(BUCKETS[i]);
    for (i = 0; i < order.length; i++) { var k = tl + "," + order[i]; if (CELL[k]) return CELL[k]; }
    return MARGINAL[tl] || MARGINAL[0];
  }
  function makeProb(tl, hcp, bid) {
    if (bid <= 1) return 1;
    var row = probsRow(tl, hcp), idx = bid - 2;
    return idx < row.length ? row[idx] : 0;
  }
  function recommendBid(tl, hcp, forcedMin) {
    var safe = 2;
    for (var b = 2; b < 14; b++) if (makeProb(tl, hcp, b) >= 0.80) safe = b;  // محافظ
    return Math.max(forcedMin || 2, safe);
  }
  function hcpOf(hand) { var m = {9:1,10:2,11:3,12:4}, s = 0; for (var i = 0; i < hand.length; i++) s += (m[rank(hand[i])] || 0); return s; }

  /* ===================== القرار ===================== */
  function inPlay(hs) {
    if (J.S.state === "in_hand") return true;
    var st = ((hs.stacks && hs.stacks.stack_table && hs.stacks.stack_table.contains)) || [];
    if (st.length >= 1) return true;
    var ne = hs.num_eaten || [], s = 0;
    for (var i = 0; i < ne.length; i++) s += (ne[i] || 0);
    return s >= 1;
  }
  function myHand() {
    var st = (J.S.hs && J.S.hs.stacks && J.S.hs.stacks["stack_p_" + J.me]) || {};
    return (st.contains || []).filter(function (v) { return typeof v === "number" && v >= 0; });
  }

  function decide() {
    if (!J.on) return;
    var hs = J.S.hs || {};
    var me = J.me;
    if (me == null || hs.player_turn !== me) return;
    if (isBanakilGame()) {
      try { banakilDecide(); } catch (e) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "bk " + e); }
      return;
    }
    var hand = myHand();
    if (!hand.length) return;

    // ---- مزايدة (واعية بالشراكة) ----
    if (J.S.state === "hand_more" && !inPlay(hs)) {
      var bids = (hs.bids || [0, 0, 0, 0]).slice();
      var pBid = bids[(me + 2) % 4] || 0;           // طلب الشريك إن ظهر
      var tl = bySuitAsc(hand, TRUMP).length, hcp = hcpOf(hand);
      var minb = (J.S.min_bid || 2);
      // قاعدة الشراكة: شريكك طلب 5+ ⇒ ادعمه بطلب 3 على الأقل (400 لعبة تشاركية)
      var forced = minb;   // لا نفرض 3 لمجرّد أن الشريك طلب 5؛ القوة تقرّر
      if (bids[me] >= minb) return;                 // طلبنا مسبقاً
      var key = J.gid + ":bid:" + bids.join(",") + ":" + hand.join(",");
      if (J.bidActed === key) return;               // لا تكرّر نفس الطلب في نفس الحالة
      J.bidActed = key;
      var target = recommendBid(tl, hcp, forced), bj = null;
      try {
        var hm = [0, 0, 0, 0]; for (var hi = 0; hi < hand.length; hi++) hm[suit(hand[hi])] |= 1 << rank(hand[hi]);
        var first = typeof J.S.dealer === "number" ? (J.S.dealer + 1) % 4 : -1, okB = hand.length === 13 && first >= 0;
        for (var q = 0; q < 4; q++) { var before = ((q - first + 4) % 4) < ((me - first + 4) % 4); if (before !== (bids[q] > 0) && q !== me) okB = false; }
        if (okB) bj = Judge.chooseBid(hm, me, bids, first, scoresBefore(), BID_TABLE, { worlds: 600, ms: 500, min: minb, worth5: recommendBid(tl, hcp, 2) >= 5 });
        if (bj) target = bj.bid;   // الحَكَم يقرّر وحده (يتجنّب الخراب ويطبّق قواعدك)؛ لا نفرض 3 بعد طلب الشريك 5
      } catch (eb) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "bid " + eb); }
      if (window.AndroidBridge) AndroidBridge.onFrame("BOTDBG",
        "bid me=" + me + " trump=" + tl + " hcp=" + hcp + " pBid=" + pBid + " -> " + target + (bj ? " min=" + bj.min + " values=" + bj.value.join("/") + " " + bj.ms + "ms" + (bj.rule ? " rule=" + bj.rule : "") : " (table)"));
      setTimeout(function () {
        var h2 = J.S.hs || {};
        if (!J.on || J.S.state !== "hand_more" || h2.player_turn !== me || J.bidActed !== key) return;
        if ((h2.bids || []).join(",") !== bids.join(",") || myHand().join(",") !== hand.join(",")) return;   // تغيّر الموقف
        var ok = window.__jwSend({ bid: String(target), action: "bid" });
        if (window.AndroidBridge) AndroidBridge.onFrame("BOT", (ok ? "bid " : "FAILbid ") + target + " @seat" + me);
      }, 800);
      return;
    }

    // ---- لعب ----
    if (!inPlay(hs)) return;
    var stacks = hs.stacks || {};
    var table = (((stacks["stack_table"] || {}).contains) || []).filter(function (v) { return typeof v === "number"; });
    if (table.length >= 4) return;
    var akey = J.gid + "|" + me + "|" + table.join(",") + "|" + hand.length;
    if (J.acted === akey) return;
    J.acted = akey;

    // أعد بناء الأكلة مع المقاعد: القائد = (me - عدد أوراق الطاولة)
    var leader = ((me - table.length) % 4 + 4) % 4;
    var trick = [];
    for (var i = 0; i < table.length; i++) trick.push([(leader + i) % 4, table[i]]);

    var card = proChoose(hand, trick, me, J.played, hs.bids || [2, 2, 2, 2], leader);
    var jd = null;
    try { jd = judgeChoose(hand, trick, me, hs.bids || []); } catch (ej) { jd = { err: "" + ej }; }
    if (jd && jd.card != null) {
      var follow = trick.length ? bySuitAsc(hand, suit(trick[0][1])) : [];
      if ((follow.length ? follow : hand).indexOf(jd.card) >= 0) card = jd.card;   // أمان: ورقة قانونية فقط
    }
    // قاعدتك: الشريك طلب 5+ ⇒ حين نفتح طرنيباً نفتح أعلى ورقة منه (لا نخنق الشريك بورقة صغيرة)
    var bd = hs.bids || [2, 2, 2, 2], pb5 = bd[(me + 2) % 4], myT = bySuitAsc(hand, TRUMP);
    if (!trick.length && suit(card) === TRUMP && pb5 >= 5 && pb5 >= bd[me] && myT.length > 1 && card !== myT[myT.length - 1]) {
      var left = 13 - myT.length - J.played.filter(function (v) { return suit(v) === TRUMP; }).length;
      if (left > 0) { card = myT[myT.length - 1]; if (jd) jd.rule = "top-trump"; }
    }
    // أثر قرار كامل قابل لإعادة التمثيل دقيقًا عند مراجعة الإشارة
    if (window.AndroidBridge) AndroidBridge.onFrame("BOTDBG", JSON.stringify({
      me: me, leader: leader, bids: hs.bids || [2, 2, 2, 2],
      hand: hand.slice(), trick: trick, played: J.played.slice(),
      voids: J.voids, num_eaten: hs.num_eaten || [0, 0, 0, 0], card: card,
      shown: J.trk && J.trk.shown, scores: scoresBefore(), judge: jd
    }));
    setTimeout(function () {
      var h2 = J.S.hs || {};
      if (!J.on || !inPlay(h2) || h2.player_turn !== me) return;
      // وصلت رسائل متأخرة دفعة واحدة وتغيّر الموقف؟ لا ترسل ورقة قديمة
      var tb2 = (((h2.stacks || {})["stack_table"] || {}).contains) || [];
      if (J.acted !== akey || tb2.join(",") !== table.join(",") || myHand().indexOf(card) < 0) return;
      var ok = window.__jwSend({ card: card, from_name: "stack_p_" + me, to_name: "stack_table", action: "move" });
      if (window.AndroidBridge) AndroidBridge.onFrame("BOT", (ok ? "play " : "FAILsend ") + card + " @seat" + me);
    }, 700);
  }

  /* ===================== حالة اللعبة من الوارد ===================== */
  function setIn(o, p, v) {
    for (var i = 0; i < p.length - 1; i++) { var k = p[i]; if (typeof o[k] !== "object" || o[k] == null) o[k] = {}; o = o[k]; }
    o[p[p.length - 1]] = v;
  }
  function applyCmds(cmds) {
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i]; if (!(c && c.length)) continue;
      var op = c[0];
      if (op === "change") {
        var p = c[1]; if (!Array.isArray(p)) p = [p];
        setIn(J.S, p, c[2]);
        if (p.length === 2 && p[1] === "last_round") noteRound(c[2]);
        if (p.length === 2 && p[0] === "players_info" && c[2] && c[2].login && Number(p[1]) === J.me) J.acct = String(c[2].login);
        if (p.length === 2 && p[0] === "players_info" && Number(p[1]) === J.me && c[2]) {
          if (c[2].left_player) rejoin("replaced"); else J.rjN = 0;          // استبدلونا / عدنا
        }
        if (p.length === 1 && p[0] === "state" && (c[2] === "hand_more" || c[2] === "new_game" || c[2] === "partnering")) {
          resetDeal();   // توزيعة جديدة
        }
      } else if (op === "move") {
        var src = c[1], dst = c[2], val = c[3];
        // استدلال القطع: لاعب لعب خارج نوع الفتح ⇒ مقطوع في نوع الفتح
        if (dst === "stack_table" && typeof src === "string" && src.indexOf("stack_p_") === 0) {
          try {
            var tb = (J.S.hs.stacks["stack_table"] || {}).contains || [];
            if (tb.length >= 1) {
              var ld = suit(tb[0]);
              if (suit(val) !== ld) { var ss = parseInt(src.split("_").pop(), 10); if (J.voids[ss]) J.voids[ss][ld] = 1; }
            }
          } catch (ev) {}
        }
        try { var sc = J.S.hs.stacks[src].contains; var ix = sc.indexOf(val); if (ix >= 0) sc.splice(ix, 1); } catch (e) {}
        try {
          if (!J.S.hs.stacks[dst]) J.S.hs.stacks[dst] = { contains: [] };
          if (!J.S.hs.stacks[dst].contains) J.S.hs.stacks[dst].contains = [];
          if (J.S.hs.stacks[dst].contains.indexOf(val) < 0) J.S.hs.stacks[dst].contains.push(val);
        } catch (e2) {}
        if (dst === "stack_table" && typeof src === "string" && src.indexOf("stack_p_") === 0) note(parseInt(src.split("_").pop(), 10), val);
        if (dst === "stack_table" && J.played.indexOf(val) < 0) J.played.push(val);
      } else if (op === "flush") {
        try { var t = J.S.hs.stacks["stack_table"]; if (t) t.contains = []; } catch (e3) {}
      } else if (op === "reShuffle") {
        resetDeal();
      }
    }
  }
  function detectMe() {
    try {
      var st = J.S.hs.stacks;
      for (var k in st) {
        if (k.indexOf("stack_p_") !== 0) continue;
        var cc = (st[k] && st[k].contains) || [];
        for (var j = 0; j < cc.length; j++) { var vv = (cc[j] && typeof cc[j] === "object") ? cc[j].val : cc[j]; if (vv >= 0) { J.me = parseInt(k.split("_").pop(), 10); return; } }
      }
    } catch (e) {}
  }

  /* ===================== اللعب اليدوي: عدّ الأوراق =====================
     لكل لون: ما خرج، ما بيدك، وما بقي عند غيرك. «الملاكة» = أعلى ورقة لم تخرج بعد من لونها.
     fresh = أوراق بيدك صارت ملاكة الآن (بعد خروج كل ما فوقها). يُرسل فقط حين يتغيّر شيء. */
  function nameOf(s) { var p = (J.S.players_info || {})[s]; return String((p && p.login) || "لاعب " + (s + 1)); }
  function count() {
    if (!window.AndroidBridge || J.me == null) return;
    var hs = J.S.hs || {}, play = J.S.state === "in_hand", o = { live: play || J.S.state === "hand_more", ok: true, suits: [], fresh: [] };
    if (o.live) {
      // ورقة لعبناها من تطبيق آخر قد تبقى في يدنا هنا حتى تصل رسالة لاحقة: نصدّق ما نزل على الطاولة
      var pl = J.played.slice(), raw = myHand(), hand = raw.filter(function (c) { return pl.indexOf(c) < 0; });
      if (raw.length === 13 && !pl.length) J.h0 = raw.slice();
      // بعد انقطاع: ورقة كانت في يدنا ولم تعد فيها ⇒ لُعبت، حتى إن فاتتنا أكلتها
      // (إن كانت يدنا مخفية، كحالة المشاهدة، فلا نستنتج شيئاً)
      var box = (((hs.stacks || {})["stack_p_" + J.me] || {}).contains || []).length === raw.length;
      if (play && J.h0 && box && (raw.length || (hs.num_eaten || []).reduce(function (x, y) { return x + y; }, 0) >= 12)) J.h0.forEach(function (c) { if (raw.indexOf(c) < 0 && pl.indexOf(c) < 0) pl.push(c); });
      var ne = hs.num_eaten || [0, 0, 0, 0], own = [];
      var tb = (((hs.stacks || {})["stack_table"] || {}).contains || []).length;
      if (play && tb < 4) {                                    // كم ورقة لا نعرفها (دخلنا وسط اللفة، أو فاتت أكلات أثناء انقطاع)
        o.missing = 4 * (ne[0] + ne[1] + ne[2] + ne[3]) + tb - pl.length;
        o.ok = o.missing === 0;
      }
      for (var s = 0; s < 4; s++) {
        var mine = [], oth = [], out = 0, top = [];
        for (var r = 12; r >= 0; r--) {
          var c = s * 13 + r;
          if (pl.indexOf(c) >= 0) { out++; continue; }
          if (hand.indexOf(c) >= 0) { mine.push(r); if (!oth.length) { top.push(r); own.push(c); } } else oth.push(r);
        }
        // من انتهى من هذا اللون (لم يتبع النوع) ومن قد يملك منه؛ إن بقي واحد فقط فكل الباقي عنده
        var no = [], may = [];
        for (var k = 1; k < 4; k++) { var q = (J.me + k) % 4; (J.voids[q][s] || (o.ok && !oth.length) ? no : may).push(nameOf(q)); }
        o.suits.push({ out: out, mine: mine, others: oth, top: top, no: no, may: may });
      }
      if (J.cPrev && o.ok && play && pl.length) o.fresh = own.filter(function (c) { return J.cPrev.indexOf(c) < 0; });
      if (o.ok) J.cPrev = own;
    }
    var t = JSON.stringify(o); if (t === J.cLast) return;
    J.cLast = t; AndroidBridge.onFrame("COUNT", t);
  }

  /* ===================== الإرسال والتبديل ===================== */
  window.__jwSend = function (d) {
    try {
      if (!J.sock) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "send: no socket"); return false; }
      if (J.gid == null) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "send: no gid"); return false; }
      J.n++;
      J.sock.send(JSON.stringify(["engine", "update_game_state", [J.gid, d], "m" + J.n]));
      return true;
    } catch (e) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "send " + e); return false; }
  };
  window.__jwSetBot = function (on) {
    J.on = !!on;
    if (window.AndroidBridge) AndroidBridge.onFrame("BOT", (on ? "ON" : "OFF") + " seat=" + J.me + " sock=" + (!!J.sock) + " state=" + J.S.state);
    try { decide(); } catch (e) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "decide " + e); }
  };
  // اللعب اليدوي: لا نلعب شيئاً، لكن نراقب الاتصال ونعيده كما نفعل للبوت
  window.__jwSetManual = function (on) {
    J.man = !!on;
    if (window.AndroidBridge) AndroidBridge.onFrame("NET", "MANUAL " + (on ? "ON" : "OFF"));
  };
  // اسم الحساب الحالي (لتسمية ملف الجلسة عند المشاركة)
  window.__jwJudge = Judge; window.__jwBT = BID_TABLE;
  window.__jwAcct = function () {
    try {
      if (J.me != null) { var p = (J.S.players_info || {})[J.me]; if (p && p.login) J.acct = String(p.login); }
    } catch (e) {}
    return J.acct || "";
  };
  // ندفع اسم الحساب و localStorage إلى التطبيق (عند التغيّر فقط) كي تُشارك الجلسة المحفوظة من أي مكان
  function pushAcct() {
    try {
      var a = window.__jwAcct(), o = {};
      try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (e) {}
      var s = JSON.stringify({ acct: a, ls: o });
      if (s !== J.acctSent) { J.acctSent = s; if (window.AndroidBridge) AndroidBridge.onFrame("ACCT", s); }
    } catch (e) {}
  }
  window.__jwOnIn = function (data) {
    var m; try { m = JSON.parse(data); } catch (e) { return; }
    if (Array.isArray(m) && m[0] === "updateEngine" && m[2] && m[2].hs) {   // السيرفر أعاد إرسال الحالة كاملة
      J.gid = m[1]; J.S = m[2]; detectMe(); loadTrk(); noteRound(J.S.hs.last_round); syncTable(); J.acted = ""; try { count(); } catch (ec) {} try { pushAcct(); } catch (ea) {}
      try { decide(); } catch (e3) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "decide " + e3); }
      return;
    }
    if (!(Array.isArray(m) && m.length >= 3 && m[0] === "runEngineCommands")) return;
    J.gid = m[1];
    var pl = m[2];
    if (pl && pl.cmds) { applyCmds(pl.cmds); detectMe(); syncTable(); try { count(); } catch (ec) {} try { decide(); } catch (e2) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "decide " + e2); } }
  };

  if (window.__jwHook) return;   // الـ socket مربوط مسبقاً
  window.__jwHook = 1;
  try {
    var Pp = WebSocket.prototype, origSend = Pp.send;
    Pp.send = function (d) {
      try {
        if (typeof d === "string") {
          var mm = d.match(/"m(\d+)"\s*\]\s*$/);
          if (mm) { var nn = parseInt(mm[1], 10); if (nn > J.n) J.n = nn; }
          if (window.AndroidBridge) AndroidBridge.onFrame("OUT", d);
          if (!J.pingAt && this !== J.dead && d.indexOf('"self","ping"') >= 0) { J.pingAt = Date.now(); J.sock2 = this; }
          if (d.indexOf('"action":"watch"') >= 0 && J.sock === this) rejoin("watching");
        }
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
    var N = window.WebSocket;
    function Wrap(u, p) {
      var w = p ? new N(u, p) : new N(u);
      J.newSock = Date.now();
      try {
        w.addEventListener("message", function (e) {
          try {
            if (typeof e.data === "string") {
              if (w === J.dead) return;            // الاتصال القديم المتجمّد
              J.lastIn = Date.now();
              if (e.data.indexOf("runEngineCommands") >= 0 || e.data.indexOf("updateEngine") >= 0) J.sock = w;
              if (window.AndroidBridge) AndroidBridge.onFrame("IN", e.data);
              if (J.pingAt && w === J.sock2) {                    // وصل أي شيء ⇒ الاتصال حيّ
                if (Date.now() - J.pingAt > 5000 && window.AndroidBridge) AndroidBridge.onFrame("NET", "socket back after " + (Date.now() - J.pingAt) + "ms");
                J.pingAt = 0;
              }
              if (window.__jwOnIn) window.__jwOnIn(e.data);
            }
          } catch (_) {}
        });
      } catch (_) {}
      return w;
    }
    Wrap.prototype = N.prototype;
    Wrap.CONNECTING = N.CONNECTING; Wrap.OPEN = N.OPEN; Wrap.CLOSING = N.CLOSING; Wrap.CLOSED = N.CLOSED;
    window.WebSocket = Wrap;
    /* تجمّد اتصال اللعبة: السجلات أثبتت أن الإنترنت يعمل بينما الـsocket وحده صامت حتى 48 ثانية.
       إن صمت 5 ثوانٍ ونجح طلب جديد ⇒ نُعلم الصفحة أن الاتصال انقطع لتفتح غيره، وإن لم تفعل خلال 5 ثوانٍ نعيد تحميلها. */
    var SILENT = 5000, QUIET = 3000;     // مهلة الردّ، ومدة الهدوء التي نرسل بعدها نبضة (الردّ الطبيعي أقل من نصف ثانية)
    function live() { return J.on || J.man; }
    function link(ok) { if (J.linkBad === !ok) return; J.linkBad = !ok; if (window.AndroidBridge) AndroidBridge.onFrame("LINK", ok ? "ok" : "lost"); }
    function pulse(now) {                // نبضة خفيفة مثل نبضة الصفحة نفسها، فقط أثناء اللفة وحين لا يصل شيء
      var s = J.sock, st = J.S.state;
      if (!live() || !s || J.pingAt || J.gid == null || (st !== "in_hand" && st !== "hand_more")) return;
      if (now - Math.max(J.lastIn || 0, J.pulseAt || 0) < QUIET) return;
      J.pulseAt = now; J.n++;
      try { s.send(JSON.stringify(["self", "ping", [0, now, location.pathname || "/"], "m" + J.n])); } catch (e) {}
    }
    function net(t) { if (window.AndroidBridge) AndroidBridge.onFrame("NET", t); }
    function reconnect(late) {
      var old = J.sock2, t = Date.now();
      if (!old || !live() || J.gid == null || J.S.final_result) return;
      if (t - (J.rcT || 0) > 180000) J.rcN = 0;
      if (t - (J.rcT || 0) < 20000 || (J.rcN || 0) >= 4) return;      // لا نكرّر بلا توقّف
      J.rcT = t; J.rcN = (J.rcN || 0) + 1; J.pingAt = 0; saveTrk();
      net("RECONNECT #" + J.rcN + " after " + late + "ms silence");
      J.dead = old; if (J.sock === old) J.sock = null;
      try { old.close(); } catch (e) {}
      try { old.dispatchEvent(new window.CloseEvent("close", { code: 1006, wasClean: false })); } catch (e2) {}
      window.setTimeout(function () {
        if (window.top !== window.self || !live()) return;
        if ((J.newSock || 0) > t) {                                   // الصفحة فتحت اتصالاً جديداً: نمهله قليلاً
          window.setTimeout(function () { if (J.lastIn > J.newSock) net("RECONNECT ok"); else reload(); }, 4000);
        } else reload();
      }, 4000);
      function reload() { net("RECONNECT reload page"); saveTrk(); window.location.reload(); }
    }
    if (window.setInterval && window.fetch) window.setInterval(function () {
      var t = Date.now(), gap = t - (J.beat || t); J.beat = t;
      if (gap > 4000 && live()) net("page slept " + gap + "ms");                // الصفحة نفسها توقّفت (لا الاتصال)
      if (J.linkBad !== false && !J.pingAt && J.lastIn > (J.lostAt || 0)) link(true);
      if (!live()) return;
      pulse(t);
      if (!J.pingAt || J.probing || t - J.pingAt < SILENT || gap > 4000) return;
      if (!J.linkBad) { J.lostAt = t; link(false); }
      var late = t - J.pingAt; J.probing = t;
      var end = function (r) {
        if (J.probing !== t) return; J.probing = 0;
        net("socket silent " + late + "ms, fresh request " + r + " in " + (Date.now() - t) + "ms");
        if (r === "OK" && J.pingAt) reconnect(Date.now() - J.pingAt);
      };
      window.setTimeout(function () { end("TIMEOUT"); }, 5000);
      try { window.fetch(location.origin + "/favicon.ico?t=" + t, { cache: "no-store" }).then(function () { end("OK"); }, function () { end("FAILED"); }); } catch (e) { J.probing = 0; }
    }, 1000);
    if (window.AndroidBridge) AndroidBridge.onFrame("INFO", "ws hook+engine installed @ " + location.href);
    try { pushAcct(); } catch (ep) {}
  } catch (e) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "" + e); }
  /* ===================== بناكل: كشف + قرار (مبدئياً وضع توصية) ===================== */
  function isBanakilGame() {
    var ch = (J.S && (J.S.current_hand || J.S.module || "")) + "";
    if (ch.indexOf("Banakil") >= 0) return true;
    var cro = (J.S && J.S.competition_replay_options) || {};
    return cro.game_module === "Banakil";
  }
  function banakilDecide() {
    var B = window.Banakil; if (!B) { if (window.AndroidBridge) AndroidBridge.onFrame("ERR", "bk core missing"); return; }
    var S = J.S, hs = S.hs || {}, me = J.me;
    if (me == null || hs.player_turn !== me || S.state !== "in_hand") return;
    var myIds = B.stackIds(S, "stack_p_" + me);
    var handVals = myIds.map(function (x) { return x[0]; }).filter(function (v) { return v >= 0; });
    if (!handVals.length) return;
    var key = S.id + "|bk|" + me + "|" + handVals.slice().sort(function (a, b) { return a - b; }).join(",");
    if (J.bkKey === key) return; J.bkKey = key;                 // لا نكرّر نفس الموقف

    var mode = B.detectMode(S);
    var part = B.bestPartition(handVals);
    function idsFor(vals) { var used = {}, out = []; vals.forEach(function (v) { for (var i = 0; i < myIds.length; i++) if (!used[i] && myIds[i][0] === v) { used[i] = 1; out.push(myIds[i][1]); break; } }); return out; }
    var meldVals = part.values(), groups = meldVals.map(idsFor);
    var dead = part.deadwood.map(function (i) { return handVals[i]; });
    var disc = dead.filter(function (v) { return !B.isWild(v); }).sort(function (a, b) { return B.points(b) - B.points(a); })[0];
    var discId = null; if (disc != null) for (var i = 0; i < myIds.length; i++) if (myIds[i][0] === disc) { discId = myIds[i][1]; break; }

    var plan = {
      mode: mode, seat: me,
      hand: handVals.map(B.name),
      go_down: meldVals.map(B.names),
      go_down_ids: groups,
      discard: disc != null ? B.name(disc) : null, discard_id: discId
    };
    if (window.AndroidBridge) AndroidBridge.onFrame("BOTBK", JSON.stringify(plan));

    // وضع الإرسال (يُفعَّل لاحقاً بعد معاينة السجلّات): J.bkSend = true
    if (J.bkSend) {
      // تسلسل الدور: سحب ← نزول ← رمي (مرحلة لاحقة بعد تأكيد منطق الأطوار على اللوج الحقيقي)
    }
  }

})();
