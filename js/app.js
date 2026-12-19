/*
 * 楚河汉界 · 应用逻辑
 * 模式：menu / pvp（双人）/ pve（人机，教练模式可选）/ record（名局打谱 + 自动重放 + 单步）
 */
(function () {
  'use strict';
  var XQ = window.XQ, AI = window.XQAI, RECORDS = window.XQ_RECORDS || [];
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  /* ================= 音效（Web Audio 合成，无外部文件） ================= */
  var Sfx = (function () {
    var ctx = null, enabled = true;
    function ensure() {
      if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; } }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    // 木质敲击声：短噪声 + 低频阻尼正弦
    function knock(type) {
      if (!enabled) return;
      var c = ensure(); if (!c) return;
      var t = c.currentTime;
      var dur = type === 'cap' ? 0.26 : type === 'move' ? 0.16 : 0.1;
      var buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) {
        var x = i / d.length;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, type === 'cap' ? 5 : 7);
      }
      var src = c.createBufferSource(); src.buffer = buf;
      var bp = c.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = type === 'cap' ? 780 : type === 'pick' ? 1350 : 1100; bp.Q.value = 1.1;
      var g = c.createGain(); g.gain.value = type === 'cap' ? 0.5 : 0.32;
      src.connect(bp); bp.connect(g); g.connect(c.destination); src.start(t);
      // 木腔共鸣
      var o = c.createOscillator(); o.type = 'sine';
      var f0 = type === 'cap' ? 190 : type === 'pick' ? 520 : 330;
      o.frequency.setValueAtTime(f0 * 1.25, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.72, t + dur);
      var og = c.createGain(); og.gain.setValueAtTime(type === 'cap' ? 0.5 : 0.3, t); og.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(og); og.connect(c.destination); o.start(t); o.stop(t + dur);
      if (type === 'cap') { // 叠一声更沉的
        var o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(140, t); o2.frequency.exponentialRampToValueAtTime(70, t + 0.3);
        var g2 = c.createGain(); g2.gain.setValueAtTime(0.45, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o2.connect(g2); g2.connect(c.destination); o2.start(t); o2.stop(t + 0.3);
      }
    }
    function chime(kind) {
      if (!enabled) return;
      var c = ensure(); if (!c) return;
      var t = c.currentTime;
      var notes = kind === 'win' ? [523, 659, 784, 1047] : kind === 'lose' ? [392, 330, 262] : [440, 554];
      notes.forEach(function (f, i) {
        var o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        var g = c.createGain();
        g.gain.setValueAtTime(0.0001, t + i * 0.13);
        g.gain.exponentialRampToValueAtTime(0.22, t + i * 0.13 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.13 + 0.7);
        o.connect(g); g.connect(c.destination); o.start(t + i * 0.13); o.stop(t + i * 0.13 + 0.75);
      });
    }
    return { knock: knock, chime: chime, setEnabled: function (v) { enabled = v; }, isEnabled: function () { return enabled; }, ensure: ensure };
  })();

  /* ================= 全局状态 ================= */
  var S = {
    mode: 'menu',
    board: XQ.createBoard(), turn: XQ.RED,
    halfmove: 0, fullmove: 1,
    history: [],           // [{move, piece, cn, color, cap, fenAfter, key, evalInfo}]
    keys: [],              // 每个局面（含初始）的 stateKey
    selected: null,        // {x,y}
    legalForSel: [],
    over: false, overInfo: null,
    // pve
    humanSide: XQ.RED, aiLevel: 'normal', aiThinking: false, coachOn: true, aiToken: 0,
    // record
    record: null, recIdx: 0, recPlaying: false, recSpeed: 1, recTimer: null, recPositions: [], recAtStart: true, recBusy: false, recTarget: null,
    // misc
    lastEval: null, hintShown: null, pendingAi: null,
    musicOn: true,
    musicStyle: 'zheng',
    clock: 0
  };

  var BGM = window.XQBgm || null;

  var scene = null;

  /* ================= 初始化 ================= */
  function init() {
    var canvas = $('#gl');
    scene = new window.Scene3D(canvas);
    scene.on('pick', onPick);
    scene.resize();
    window.addEventListener('resize', function () { scene.resize(); });
    bindUI();
    renderRecordPicker();
    updateMenuVisibility();
    // 主菜单背景先摆出初始棋盘
    scene.syncPieces(XQ.initialPos().board, true);
    scene.setView('red', true);
    syncMusicUI();
    syncMusicVol();
    scene.emit('ready');
    window.__game = { S: S, scene: scene, api: api };
  }

  /* ================= UI 绑定 ================= */
  function bindUI() {
    $('#mPvP').onclick = function () { selectMenu('pvp'); };
    $('#mPvE').onclick = function () { selectMenu('pve'); };
    $('#mRecord').onclick = function () { selectMenu('record'); };
    $('#mStartPvE').onclick = function () { startPvE(); };
    $('#btnMenu').onclick = function () { openMenu(); };
    $('#btnUndo').onclick = function () { undo(); };
    $('#btnView').onclick = function () { cycleView(); };
    $('#btnCoach').onclick = function () { toggleCoach(); };
    $('#btnSound').onclick = function () { toggleSound(); };
    $('#btnMusic').onclick = function () { toggleMusic(); };
    $('#musicVol').oninput = function () {
      var v = +this.value / 100;
      if (BGM) BGM.setVolume(v);
      $('#musicVolVal').textContent = this.value + '%';
      this.style.setProperty('--p', this.value + '%');
    };
    $('#btnTrack').onclick = function () { cycleTrack(); };
    // 配乐下拉菜单：曲目
    $$('#musicMenu button[data-style]').forEach(function (b) {
      b.onclick = function () { setTrack(b.dataset.style); closeMusicMenu(); };
    });
    $('#btnMusicOpts').onclick = function (e) { e.stopPropagation(); toggleMusicMenu(); };
    document.addEventListener('pointerdown', function (e) {
      if (!e.target.closest || !e.target.closest('.music-ctl')) closeMusicMenu();
    });
    // 浏览器要求用户手势后才能出声：首次点击/按键时启动配乐
    var kickBgm = function () { startBgm(); };
    document.addEventListener('pointerdown', kickBgm, true);
    document.addEventListener('keydown', kickBgm, true);
    $('#btnMoves').onclick = function () { togglePanel('left'); };
    $('#btnHint').onclick = function () { requestHint(); };
    $('#recPrev').onclick = function () { recGo(S.recIdx - 1); };
    $('#recNext').onclick = function () { recGo(S.recIdx + 1); };
    $('#recPlay').onclick = function () { recTogglePlay(); };
    $('#recSlider').oninput = function () { recGo(+this.value); };
    $$('#speedSeg button').forEach(function (b) { b.onclick = function () { setRecSpeed(+b.dataset.speed); }; });
    $('#recDrillAI').onclick = function () { drillFromRecord('pve'); };
    $('#recDrillPvP').onclick = function () { drillFromRecord('pvp'); };
    $('#resReview').onclick = function () { $('#resultModal').hidden = true; };
    $('#resAgain').onclick = function () { $('#resultModal').hidden = true; restartSameMode(); };
    $('#resMenu').onclick = function () { $('#resultModal').hidden = true; openMenu(); };
    // 菜单内分段按钮
    bindSeg('#sideSeg', function (b) { S.humanSide = b.dataset.side; });
    bindSeg('#levelSeg', function (b) { S.aiLevel = b.dataset.level; });
    bindSeg('#coachSeg', function (b) { S.coachOn = b.dataset.coach === 'on'; });

    window.addEventListener('keydown', function (e) {
      if (e.target && /input|textarea/i.test(e.target.tagName)) return;
      if (e.key === 'u' || e.key === 'U') undo();
      else if (e.key === 'm' || e.key === 'M') toggleMusic();
      else if (e.key === 't' || e.key === 'T') cycleTrack();
      else if (e.key === 'v' || e.key === 'V') cycleView();
      else if (e.key === 'h' || e.key === 'H') requestHint();
      else if (e.key === 'Escape') { if (S.selected) clearSelection(); }
      else if (S.mode === 'record') {
        if (e.key === 'ArrowLeft') { e.preventDefault(); recGo(S.recIdx - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); recGo(S.recIdx + 1); }
        else if (e.key === ' ') { e.preventDefault(); recTogglePlay(); }
      }
    });
  }

  function bindSeg(sel, cb) {
    $$(sel + ' button').forEach(function (b) {
      b.onclick = function () {
        $$(sel + ' button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); cb(b);
      };
    });
  }

  function togglePanel(which) {
    var el = which === 'left' ? $('#leftPanel') : $('#rightPanel');
    el.classList.toggle('open');
  }

  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 1800);
  }

  /* ================= 主菜单 ================= */
  var menuChoice = null;
  function selectMenu(which) {
    menuChoice = which;
    $$('.menu-card').forEach(function (c) { c.classList.remove('sel'); });
    $('#mPvP').classList.toggle('sel', which === 'pvp');
    $('#mPvE').classList.toggle('sel', which === 'pve');
    $('#mRecord').classList.toggle('sel', which === 'record');
    if (which === 'pvp') { startPvP(); return; }
    updateMenuVisibility();
  }
  function updateMenuVisibility() {
    $('#pveSetup').hidden = menuChoice !== 'pve';
    $('#recordSetup').hidden = menuChoice !== 'record';
  }
  function openMenu() {
    S.mode = 'menu';
    stopRecPlay();
    S.aiToken++;
    S.aiThinking = false; S.pendingAi = null;
    $('#resultModal').hidden = true;
    $('#menuOverlay').classList.remove('out');
    $('#menuOverlay').hidden = false;
    menuChoice = null;
    $$('.menu-card').forEach(function (c) { c.classList.remove('sel'); });
    updateMenuVisibility();
    // 背景摆初始棋盘
    resetBoard();
    scene.setLastMove(null); scene.setHint(null);
    updateTop();
    updateBottombar();
  }
  function closeMenu() { $('#menuOverlay').classList.add('out'); setTimeout(function () { $('#menuOverlay').hidden = true; }, 320); }

  /* ================= 局面基础操作 ================= */
  function resetBoard() {
    var p = XQ.initialPos();
    S.board = p.board; S.turn = p.turn; S.halfmove = 0; S.fullmove = 1;
    S.history = []; S.keys = [XQ.stateKey(p)];
    S.selected = null; S.legalForSel = []; S.over = false; S.overInfo = null;
    S.lastEval = null; S.hintShown = null;
    scene.syncPieces(S.board, true);
    scene.setSelection(null, []); scene.setLastMove(null); scene.setHint(null);
    S.coachLog = [];
  }
  // S 本身就是局面对象（含 board/turn/halfmove/fullmove），引擎原地修改它
  function curPos() { return S; }

  function applyMove(move, opts) {
    opts = opts || {};
    var color = XQ.colorOf(move.piece);
    var halfBefore = S.halfmove, fullBefore = S.fullmove;
    var cn = XQ.moveToChinese(curPos(), move, S.legalForSel);
    XQ.makeMove(curPos(), move);
    var key = XQ.stateKey(curPos());
    S.keys.push(key);
    S.history.push({ move: move, piece: move.piece, cn: cn, color: color, cap: move.cap || '', key: key, halfBefore: halfBefore, fullBefore: fullBefore, evalInfo: null, comment: null, hint: !!opts.hint });
    S.selected = null; S.legalForSel = [];
    scene.setSelection(null, []);
    scene.setLastMove({ fx: move.fx, fy: move.fy, tx: move.tx, ty: move.ty });
    scene.setHint(null);
    S.hintShown = null;
    Sfx.knock(move.cap ? 'cap' : 'move');
    // 三维场景：播放走子动画（队列化，与前一步不冲突）
    if (opts.instant) scene.syncPieces(S.board, true);
    else scene.queueMove(move, { duration: opts.duration || 0.38 });
    var st = XQ.evaluateState(curPos(), S.keys, 60);
    S.over = st.over; S.overInfo = st;
    return st;
  }

  /* ================= 走子流程（对弈） ================= */
  function isHumanTurn() {
    if (S.over || S.aiThinking) return false;
    if (S.mode === 'pvp') return true;
    if (S.mode === 'pve') return S.turn === S.humanSide;
    return true;
  }

  function onPick(hit) {
    Sfx.ensure();
    if (S.mode === 'menu' || S.mode === 'record') return;
    if (!isHumanTurn()) return;
    if (hit.type === 'piece') {
      var piece = hit.piece, color = XQ.colorOf(piece);
      // 点击己方棋子 → 选中/切换
      if (color === S.turn) {
        if (S.selected && S.selected.x === hit.x && S.selected.y === hit.y) { clearSelection(); return; }
        selectPiece(hit.x, hit.y);
        Sfx.knock('pick');
        return;
      }
      // 点击对方棋子 → 是否是可吃的目标
      if (S.selected) {
        var target = S.legalForSel.find(function (m) { return m.tx === hit.x && m.ty === hit.y; });
        if (target) { humanMove(target); return; }
        toast('这里走不到'); 
      }
      return;
    }
    if (hit.type === 'board') {
      if (S.selected) {
        var mv = S.legalForSel.find(function (m) { return m.tx === hit.x && m.ty === hit.y; });
        if (mv) { humanMove(mv); return; }
        // 点空位：若该点有己方棋子已被 piece 分支处理；否则取消选择
        clearSelection();
      }
    }
  }

  function selectPiece(x, y) {
    var pos = curPos();
    var moves = XQ.legalMoves(pos).filter(function (m) { return m.fx === x && m.fy === y; });
    if (!moves.length) {
      var p = pos.board[XQ.idx(x, y)];
      if (S.over) toast(S.overInfo.text);
      else if (p && XQ.colorOf(p) === S.turn) toast('这枚棋子暂时走不动');
      return;
    }
    S.selected = { x: x, y: y };
    S.legalForSel = moves;
    scene.setSelection(S.selected, moves.map(function (m) { return { x: m.tx, y: m.ty, cap: m.cap }; }));
  }
  function clearSelection() { S.selected = null; S.legalForSel = []; scene.setSelection(null, []); }

  function humanMove(move) {
    var prePos = XQ.clonePos(curPos());
    var preKeys = S.keys.slice();
    var wasTurn = S.turn;
    var st = applyMove(move);
    updateAll();
    if (st.over) { finishGame(st); return; }
    // 教练点评（玩家每一步）
    if (S.mode === 'pve' && S.coachOn) {
      scheduleReview(prePos, move, preKeys);
    }
    // 轮到 AI
    if (S.mode === 'pve' && S.turn !== S.humanSide) {
      scheduleAI();
    }
  }

  function scheduleAI() {
    if (S.over) return;
    var token = ++S.aiToken;
    S.aiThinking = true;
    updateStatus();
    setTimeout(function () {
      if (token !== S.aiToken) return; // 已被悔棋/重开取消
      if (S.mode !== 'pve' || S.over || S.turn === S.humanSide) { S.aiThinking = false; updateStatus(); return; }
      var pos = XQ.clonePos(curPos());
      var res = AI.getBestMove(pos, S.aiLevel, undefined, S.keys);
      if (token !== S.aiToken) return;
      S.aiThinking = false;
      if (!res.move) { return; }
      var mv = res.move;
      applyMove(mv);
      if (S.coachOn) {
        // 教练展示 AI 的思路
        pushCoach({
          kind: 'ai', color: XQ.colorOf(mv.piece), cn: XQ.moveToChinese(pos, mv), reply: res,
          comment: ''
        });
      }
      // 形势条使用引擎评估
      var redScore = (pos.turn === XQ.RED ? res.score : -res.score);
      var redAfter = S.turn === XQ.RED ? redScore : -redScore;
      setEval(redScore, '引擎评估（' + (AI.LEVELS[S.aiLevel] || {}).name + '）');
      updateAll();
      if (S.over) finishGame(S.overInfo);
    }, 420 + Math.random() * 260);
  }

  /* ================= 教练 ================= */
  function scheduleReview(prePos, move, preKeys) {
    // 异步做深度评审，不阻塞交互
    setTimeout(function () {
      if (S.mode !== 'pve' && S.mode !== 'pvp') return;
      var rev;
      try { rev = AI.reviewMove(prePos, move, 3, 900, preKeys); } catch (e) { return; }
      // 写入历史记录
      var entry = S.history[S.history.length - 1];
      if (entry && entry.move === move) { entry.evalInfo = rev; entry.comment = rev.comment; entry.grade = rev.grade; }
      pushCoach({ kind: 'review', rev: rev, cn: rev.cn, color: rev.color });
      setEval(rev.evalScore, '教练评估');
      updateMovesList();
      var o = AI.identifyOpening(S.history.map(function (h) { return { color: h.color, cn: h.cn }; }));
      if (o) $('#openingTag').textContent = o.name;
    }, 60);
  }

  function pushCoach(item) {
    if (!S.coachLog) S.coachLog = [];
    S.coachLog.push(item);
    if (S.coachLog.length > 30) S.coachLog.shift();
    renderCoach();
  }

  function renderCoach() {
    var body = $('#coachBody');
    if (!S.coachLog || !S.coachLog.length) {
      body.innerHTML = '<div class="coach-empty">走一步棋，教练会告诉你这步走得怎么样、更好的选择是什么。<br>需要帮助时点下方「提示最佳着」。</div>';
      return;
    }
    var html = '';
    // 最新在上
    for (var i = S.coachLog.length - 1; i >= 0; i--) {
      var it = S.coachLog[i];
      if (it.kind === 'review') {
        var r = it.rev;
        html += '<div class="cmt">' +
          '<div class="cmt-top"><span class="cmt-move">' + r.cn + '</span>' +
          '<span class="cmt-grade ' + r.grade.cls + '">' + r.lead + '</span>' +
          '<span class="cmt-side">' + (r.color === XQ.RED ? '红方' : '黑方') + '</span></div>' +
          '<div class="cmt-text">' + esc(r.comment) + '</div>' +
          '<div class="cmt-best">最佳着：<b>' + r.bestCn + '</b>' +
          (r.top && r.top.length ? r.top.slice(0, 3).map(function (t) { return '<span class="cmt-chip">' + t.cn + '</span>'; }).join('') : '') +
          '</div></div>';
      } else if (it.kind === 'ai') {
        html += '<div class="cmt">' +
          '<div class="cmt-top"><span class="cmt-move">' + it.cn + '</span>' +
          '<span class="cmt-grade g-ok">电脑应手</span><span class="cmt-side">' + (it.color === XQ.RED ? '红方' : '黑方') + '</span></div>' +
          '<div class="cmt-text">电脑选择这步应对，思考深度 ' + (it.reply ? it.reply.depth : '-') + ' 层。</div></div>';
      } else if (it.kind === 'hint') {
        html += '<div class="cmt hint-box">' +
          '<div class="cmt-top"><span class="cmt-move">💡 ' + it.cn + '</span><span class="cmt-grade g-ok">提示</span></div>' +
          '<div class="cmt-text">' + esc(it.text) + '</div></div>';
      }
    }
    body.innerHTML = html;
    body.scrollTop = 0;
  }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }

  function setEval(redScore, src) {
    // 红方视角分数；映射到 0..100 宽度（红占左）
    var s = redScore;
    var pct;
    if (s > 9000) pct = 96; else if (s < -9000) pct = 4;
    else {
      // tanh 压缩：±300 → ±60%，±600 → 78%
      var x = Math.max(-1, Math.min(1, s / 900));
      pct = 50 + Math.tanh(x * 1.6) * 46;
    }
    $('#evalFill').style.width = pct + '%';
    var d = AI.describeEval(s);
    $('#evalText').textContent = d.text;
    $('#coachEngine').textContent = src || '';
  }

  function requestHint() {
    if (S.mode !== 'pve' || S.over || S.aiThinking) return;
    if (S.turn !== S.humanSide) { toast('等电脑走完'); return; }
    var btn = $('#btnHint'); btn.disabled = true; btn.textContent = '思考中…';
    setTimeout(function () {
      var pos = XQ.clonePos(curPos());
      var res = AI.analyzePosition(pos, 4, 900, S.keys);
      btn.disabled = false; btn.textContent = '💡 提示最佳着';
      if (!res.best) return;
      scene.setHint(res.best);
      S.hintShown = res.best;
      // 自动选中建议的棋子并显示可走点
      S.selected = { x: res.best.fx, y: res.best.fy };
      S.legalForSel = XQ.legalMoves(pos).filter(function (m) { return m.fx === res.best.fx && m.fy === res.best.fy; });
      scene.setSelection(S.selected, S.legalForSel.map(function (m) { return { x: m.tx, y: m.ty, cap: m.cap }; }));
      scene.setHint(res.best);
      var why = '';
      var sim = XQ.clonePos(pos); XQ.makeMove(sim, res.best);
      if (XQ.inCheck(sim, sim.turn)) why = '走完可以将军，抢得先手';
      else if (res.best.cap) why = '可以白白吃掉对方的' + XQ.CN_NAME[res.best.cap];
      else why = '把棋子调到更积极的位置';
      pushCoach({ kind: 'hint', cn: res.bestCn, text: '建议走 ' + res.bestCn + '：' + why + '。另外可考虑：' + res.top.slice(1, 3).map(function (t) { return t.cn; }).join('、') + '。' });
    }, 30);
  }

  /* ================= 终局 ================= */
  function finishGame(st) {
    S.over = true; S.overInfo = st;
    Sfx.knock('cap');
    setTimeout(function () { Sfx.chime(st.winner === XQ.RED ? 'win' : st.winner === XQ.BLACK ? 'lose' : 'draw'); }, 200);
    var isDraw = !st.winner;
    var seal = $('#resultSeal'), title = $('#resultTitle');
    seal.className = 'result-seal' + (isDraw ? ' draw' : st.winner === XQ.BLACK ? ' black' : '');
    seal.textContent = isDraw ? '和' : (st.winner === XQ.RED ? '红' : '黑');
    var prefix = '';
    if (S.mode === 'pve') prefix = st.winner === S.humanSide ? '你赢了！' : isDraw ? '和棋' : '电脑获胜';
    title.textContent = prefix || (isDraw ? '和棋' : (st.winner === XQ.RED ? '红方胜' : '黑方胜'));
    var extra = '';
    if (S.mode === 'pve' && S.history.length && S.coachLog) {
      var rv = S.coachLog.filter(function (x) { return x.kind === 'review'; });
      if (rv.length) {
        var best = rv.filter(function (x) { return x.rev.grade.key === 'best' || x.rev.grade.key === 'good'; }).length;
        var bad = rv.filter(function (x) { return x.rev.grade.key === 'mistake' || x.rev.grade.key === 'blunder'; }).length;
        extra = ' 本局你共走 ' + rv.length + ' 步：好棋 ' + best + ' 步，失误 ' + bad + ' 步。';
      }
    }
    $('#resultText').textContent = st.text + ' · 共 ' + Math.ceil(S.history.length / 2) + ' 回合。' + extra;
    $('#resultModal').hidden = false;
    updateAll();
  }

  /* ================= 悔棋 ================= */
  function undo() {
    if (S.mode === 'menu' || S.mode === 'record') return;
    if (!S.history.length) { toast('没有可悔的棋'); return; }
    // 电脑尚未落子（延迟窗口内）也可悔：直接作废这次应手
    S.aiToken++;
    S.aiThinking = false;
    S.pendingAi = null;
    var steps = 1;
    if (S.mode === 'pve') {
      // 退到人类回合：如果当前轮到人类（说明最后一步是 AI），退两步；若当前是 AI 回合（人类刚走），退一步
      steps = (S.turn === S.humanSide) ? 2 : 1;
      steps = Math.min(steps, S.history.length);
    }
    for (var i = 0; i < steps; i++) {
      var h = S.history.pop(); S.keys.pop();
      XQ.unmakeMove(curPos(), h.move, h.piece);
      if (h.halfBefore != null) S.halfmove = h.halfBefore;
      if (h.fullBefore != null) S.fullmove = h.fullBefore;
    }
    S.over = false; S.overInfo = null; S.selected = null; S.legalForSel = [];
    $('#resultModal').hidden = true;
    // 移除教练记录中对应的条目
    if (S.coachLog) {
      S.coachLog = S.coachLog.filter(function (it) {
        if (it.kind === 'review') return it.rev && S.history.some(function (h) { return h.move === it.rev.move; });
        if (it.kind === 'ai') return S.history.some(function (h) { return h.cn === it.cn; });
        return true;
      });
    }
    scene.rollback(S.board);
    var last = S.history[S.history.length - 1];
    scene.setLastMove(last ? { fx: last.move.fx, fy: last.move.fy, tx: last.move.tx, ty: last.move.ty } : null);
    scene.setHint(null);
    renderCoach();
    var o = AI.identifyOpening(S.history.map(function (h) { return { color: h.color, cn: h.cn }; }));
    $('#openingTag').textContent = o ? o.name : '';
    updateAll();
    toast('已悔棋');
  }

  function restartSameMode() {
    if (S.mode === 'pve') startPvE(true); else if (S.mode === 'pvp') startPvP(); else if (S.mode === 'record' && S.record) startRecord(S.record, 0, false);
  }

  /* ================= 模式启动 ================= */
  function startPvP() {
    closeMenu();
    S.mode = 'pvp';
    resetBoard();
    S.coachOn = false;
    $('#coachCard').hidden = true; $('#recCard').hidden = true; $('#recMoveCard').hidden = true;
    $('#movesCard').style.display = 'flex';
    $('#openingTag').textContent = '';
    Sfx.ensure();
    startBgm();
    updateAll();
    scene.setView('red');
    toast('双人对弈：红方先行');
  }

  function startPvE(skipClose) {
    if (!skipClose) closeMenu();
    S.mode = 'pve';
    S.aiToken++;
    resetBoard();
    S.coachLog = [];
    S.aiThinking = false;
    $('#coachCard').hidden = !S.coachOn;
    $('#recCard').hidden = true; $('#recMoveCard').hidden = true;
    $('#movesCard').style.display = 'flex';
    $('#openingTag').textContent = '';
    $('#btnCoach').classList.toggle('on', S.coachOn);
    Sfx.ensure();
    startBgm();
    if (S.coachOn) { setEval(0, '引擎就绪'); renderCoach(); }
    updateAll();
    scene.setView(S.humanSide === XQ.BLACK ? 'black' : 'red');
    toast(S.humanSide === XQ.RED ? '你执红先行' : '你执黑后行，电脑先行');
    if (S.humanSide === XQ.BLACK) { // AI 执红先走
      setTimeout(function () { if (S.mode === 'pve') scheduleAI(); }, 500);
    }
  }

  function toggleCoach() {
    if (S.mode !== 'pve') { toast('教练模式在人机对战中可用'); return; }
    S.coachOn = !S.coachOn;
    $('#btnCoach').classList.toggle('on', S.coachOn);
    $('#coachCard').hidden = !S.coachOn;
    if (S.coachOn) { renderCoach(); if (S.lastEval != null) setEval(S.lastEval, '教练评估'); else setEval(0, '引擎就绪'); }
    toast(S.coachOn ? '教练模式已开启' : '教练模式已关闭');
    updateBottombar();
  }

  /* ================= 打谱 ================= */
  function buildRecordPositions(rec) {
    // 预计算每个 ply 的局面 & 着法对象
    var pos = XQ.initialPos();
    var arr = [{ pos: XQ.clonePos(pos), move: null }];
    for (var i = 0; i < rec.moves.length; i++) {
      var mv = rec.moves[i];
      var fx = mv.iccs.charCodeAt(0) - 97, fy = 9 - (+mv.iccs[1]);
      var tx = mv.iccs.charCodeAt(2) - 97, ty = 9 - (+mv.iccs[3]);
      var all = XQ.legalMoves(pos);
      var m = null;
      for (var k = 0; k < all.length; k++) if (all[k].fx === fx && all[k].fy === fy && all[k].tx === tx && all[k].ty === ty) { m = all[k]; break; }
      if (!m) { console.warn('棋谱着法无法匹配', mv); break; }
      arr[arr.length - 1].legal = all;
      XQ.makeMove(pos, m);
      arr.push({ pos: XQ.clonePos(pos), move: m, legal: null });
    }
    return arr;
  }

  function renderRecordPicker() {
    var host = $('#recPick');
    host.innerHTML = '';
    RECORDS.forEach(function (rec, i) {
      var cls = rec.result === '红胜' ? 'r' : rec.result === '黑胜' ? 'b' : 'd';
      var b = document.createElement('button');
      b.className = 'rec-item'; b.dataset.idx = i;
      b.innerHTML = '<span class="ri-res ' + cls + '">' + (rec.result === '红胜' ? '胜' : rec.result === '黑胜' ? '胜' : '和') + '</span>' +
        '<span class="ri-main"><div class="ri-t">' + rec.title + '</div><div class="ri-s">' + rec.subtitle + '</div></span>' +
        '<span class="ri-lv">' + rec.level + '</span>' +
        '<span class="sbtn primary">进入打谱</span>';
      b.onclick = function () {
        startRecord(rec, 0, false);
      };
      host.appendChild(b);
    });
  }

  function startRecord(rec, startPly, fromGame) {
    stopRecPlay();
    closeMenu();
    S.mode = 'record';
    startBgm();
    S.record = rec;
    S.recPositions = buildRecordPositions(rec);
    S.recIdx = 0; S.recAtStart = true; S.recBusy = false; S.recTarget = null;
    S.over = false; S.overInfo = null;
    S.aiThinking = false;
    S.selected = null; S.legalForSel = [];
    S.history = []; S.keys = [XQ.stateKey(S.recPositions[0].pos)];
    $('#coachCard').hidden = true;
    $('#recCard').hidden = false;
    $('#recMoveCard').hidden = false;
    $('#movesCard').style.display = 'flex';
    $('#btnCoach').classList.remove('on');
    // 简介
    $('#recTitle').textContent = rec.title;
    $('#recMeta').textContent = rec.event + ' · ' + rec.date + ' · ' + rec.red + ' vs ' + rec.black;
    $('#recIntro').textContent = rec.intro;
    $('#recResult').textContent = rec.result;
    $('#recPoints').innerHTML = rec.points.map(function (p) { return '<div>' + p + '</div>'; }).join('');
    // 讲解条目
    var rp = [];
    var nextN = 1;
    for (var i = 0; i < rec.moves.length; i++) {
      var entry = rec.comments[String(rec.moves[i].n)];
      if (entry && rec.moves[i].color === 'r' && nextN <= rec.moves[i].n) {
        // 写到该回合红方（若红方是引发此讲解的一步）；但有些讲解针对黑方着法：放在该回合末尾
        rp.push({ ply: i + 1, text: entry, n: rec.moves[i].n, color: rec.moves[i].color, cn: rec.moves[i].cn });
        nextN = rec.moves[i].n + 1;
      } else if (entry && rec.moves[i].color === 'b' && nextN <= rec.moves[i].n) {
        rp.push({ ply: i + 1, text: entry, n: rec.moves[i].n, color: rec.moves[i].color, cn: rec.moves[i].cn });
        nextN = rec.moves[i].n + 1;
      }
    }
    S.recComments = rp;
    // 初始局面
    S.board = S.recPositions[0].pos.board.slice();
    S.turn = S.recPositions[0].pos.turn;
    S.halfmove = S.recPositions[0].pos.halfmove; S.fullmove = S.recPositions[0].pos.fullmove;
    scene.syncPieces(S.board, true);
    scene.setSelection(null, []); scene.setLastMove(null); scene.setHint(null);
    scene.setView('red');
    $('#recSlider').max = rec.moves.length;
    // 挂到历史便于着法列表展示
    rebuildRecordHistory(0);
    updateAll();
  }

  function rebuildRecordHistory(idx) {
    var rec = S.record, rp = S.recPositions;
    S.history = []; S.keys = [XQ.stateKey(rp[0].pos)];
    for (var i = 1; i <= idx; i++) {
      var m = rp[i].move;
      var cn = rec.moves[i - 1] ? rec.moves[i - 1].cn : '';
      // 用 pre-position 计算 cn（精确）
      var preAll = rp[i - 1].legal || XQ.legalMoves(rp[i - 1].pos);
      cn = XQ.moveToChinese(rp[i - 1].pos, m, preAll);
      S.history.push({ move: m, piece: m.piece, cn: cn, color: XQ.colorOf(m.piece), cap: m.cap || '', key: XQ.stateKey(rp[i].pos) });
      S.keys.push(XQ.stateKey(rp[i].pos));
    }
  }

  // 瞬时同步到第 idx 个半回合（不动画）
  function recSyncTo(idx) {
    var rp = S.recPositions;
    S.board = rp[idx].pos.board.slice();
    S.turn = rp[idx].pos.turn;
    S.halfmove = rp[idx].pos.halfmove; S.fullmove = rp[idx].pos.fullmove;
    S.recIdx = idx;
    rebuildRecordHistory(idx);
    S.over = false; S.overInfo = null;
    S.selected = null; S.legalForSel = [];
    scene.syncPieces(S.board, true);
    var last = rp[idx].move;
    scene.setLastMove(last ? { fx: last.fx, fy: last.fy, tx: last.tx, ty: last.ty } : null);
    scene.setSelection(null, []); scene.setHint(null);
  }

  // 前进一步（带动画）；完成后按播放/跳转意图决定是否继续
  function recStepForward() {
    if (!S.record || S.recBusy) return;
    var rec = S.record, rp = S.recPositions, total = rec.moves.length;
    if (S.recIdx >= total) { stopRecPlay(false); updateAll(); return; }
    var next = S.recIdx + 1;
    var m = rp[next].move;
    // 确认场景中该棋子确实在起点，否则先把前态同步回来
    var ok = false;
    for (var id in scene.pieces) {
      var o = scene.pieces[id];
      if (o.userData.x === m.fx && o.userData.y === m.fy && o.userData.piece === m.piece) { ok = true; break; }
    }
    if (!ok) scene.syncPieces(rp[next - 1].pos.board, true);
    S.recBusy = true;
    S.board = rp[next].pos.board.slice();
    S.turn = rp[next].pos.turn;
    S.halfmove = rp[next].pos.halfmove; S.fullmove = rp[next].pos.fullmove;
    S.recIdx = next;
    rebuildRecordHistory(next);
    S.over = false; S.overInfo = null;
    S.selected = null; S.legalForSel = [];
    scene.setSelection(null, []); scene.setHint(null);
    scene.setLastMove({ fx: m.fx, fy: m.fy, tx: m.tx, ty: m.ty });
    Sfx.knock(m.cap ? 'cap' : 'move');
    var dur = Math.max(0.18, 0.46 / S.recSpeed);
    scene.queueMove(m, { duration: dur }).then(function (status) {
      if (status === 'cancelled') return; // 被瞬时同步接管，状态由同步方决定
      S.recBusy = false;
      if (!S.record) return;
      updateAll();
      var total2 = S.record.moves.length;
      if (S.recTarget != null) {
        var t = Math.max(0, Math.min(total2, S.recTarget));
        S.recTarget = null;
        if (t !== S.recIdx) { recSyncTo(t); updateAll(); }
        if (S.recPlaying) startPlayLoop();
        return;
      }
      if (!S.recPlaying) return;
      if (S.recIdx >= total2) { stopRecPlay(false); updateRecordUI(); toast('棋谱播放完毕'); return; }
      scheduleNextPlay();
    });
  }

  function scheduleNextPlay() {
    if (S.recTimer) { clearTimeout(S.recTimer); S.recTimer = null; }
    S.recTimer = setTimeout(function () {
      S.recTimer = null;
      if (S.recPlaying && S.record) {
        if (S.recIdx >= S.record.moves.length) { stopRecPlay(false); updateRecordUI(); return; }
        recStepForward();
      }
    }, Math.max(160, 900 / S.recSpeed));
  }
  function startPlayLoop() {
    if (!S.recPlaying || !S.record) return;
    if (S.recBusy) { scheduleNextPlay(); return; }
    if (S.recIdx >= S.record.moves.length) { stopRecPlay(false); updateRecordUI(); return; }
    recStepForward();
  }

  function recGo(idx) {
    if (!S.record) return;
    var rec = S.record, total = rec.moves.length;
    idx = Math.max(0, Math.min(total, idx));
    if (S.recPlaying) stopRecPlay(false);
    if (S.recBusy) { S.recTarget = idx; return; }
    if (idx === S.recIdx) { S.recTarget = null; updateRecordUI(); return; }
    if (idx === S.recIdx + 1) { S.recTarget = null; recStepForward(); return; }
    if (idx > S.recIdx) {
      // 大跨度前进：先瞬时落到目标前一步，再动画走出最后一步（有落子反馈）
      S.recTarget = null;
      recSyncTo(idx - 1);
      updateAll();
      recStepForward();
      return;
    }
    // 后退：瞬时同步
    S.recTarget = null;
    recSyncTo(idx);
    updateAll();
  }

  function recTogglePlay() {
    if (!S.record) return;
    var total = S.record.moves.length;
    if (S.recPlaying) { stopRecPlay(); updateBottombar(); return; }
    if (!S.recBusy && S.recIdx >= total) recSyncTo(0);
    S.recPlaying = true;
    S.recTarget = null;
    updateRecordUI();
    updateBottombar();
    startPlayLoop();
  }
  function stopRecPlay(update) {
    S.recPlaying = false;
    S.recTarget = null;
    if (S.recTimer) { clearTimeout(S.recTimer); S.recTimer = null; }
    if (update !== false) updateRecordUI();
  }
  function setRecSpeed(v) {
    S.recSpeed = v;
    $$('#speedSeg button').forEach(function (b) { b.classList.toggle('on', +b.dataset.speed === v); });
  }

  function drillFromRecord(mode) {
    if (!S.record) return;
    stopRecPlay();
    var savedIdx = S.recIdx;
    var pos = S.recPositions[savedIdx].pos;
    S.record = null; S.recBusy = false; S.recTarget = null;
    S.mode = mode;
    S.board = pos.board.slice(); S.turn = pos.turn; S.halfmove = pos.halfmove; S.fullmove = pos.fullmove;
    S.history = []; S.keys = [XQ.stateKey(pos)];
    S.selected = null; S.legalForSel = []; S.over = false; S.overInfo = null;
    S.coachLog = [];
    scene.syncPieces(S.board, true);
    scene.setSelection(null, []); scene.setLastMove(null); scene.setHint(null);
    $('#recCard').hidden = true; $('#recMoveCard').hidden = true;
    $('#movesCard').style.display = 'flex';
    if (mode === 'pve') {
      S.humanSide = pos.turn; // 演练者执当前行棋方
      S.coachOn = true;
      $('#coachCard').hidden = false;
      $('#btnCoach').classList.add('on');
      setEval(0, '引擎就绪'); renderCoach();
      scene.setView(S.humanSide === XQ.BLACK ? 'black' : 'red');
      toast('从第 ' + Math.floor(savedIdx / 2) + ' 回合局面开始人机演练，你执' + (S.humanSide === XQ.RED ? '红' : '黑'));
    } else {
      S.coachOn = false;
      $('#coachCard').hidden = true;
      $('#btnCoach').classList.remove('on');
      scene.setView(pos.turn === XQ.BLACK ? 'black' : 'red');
      toast('从当前局面开始双人演练');
    }
    $('#openingTag').textContent = '';
    updateAll();
  }

  /* ================= 渲染 UI ================= */
  function updateTop() {
    var tag = $('#modeTag');
    if (S.mode === 'menu') tag.textContent = '主菜单';
    else if (S.mode === 'pvp') tag.textContent = '双人对弈';
    else if (S.mode === 'pve') tag.textContent = '人机对战 · ' + (AI.LEVELS[S.aiLevel] || {}).name + (S.coachOn ? ' · 教练开' : '');
    else if (S.mode === 'record') tag.textContent = '名局打谱 · ' + (S.record ? S.record.title : '');
    $('#btnUndo').disabled = !(S.mode === 'pvp' || S.mode === 'pve');
    $('#btnCoach').style.display = (S.mode === 'pve') ? '' : 'none';
    syncMusicUI();
  }

  function updateAll() {
    updateTop();
    if (S.mode === 'record') updateRecordUI();
    else updatePlayUI();
    updateMovesList();
    updateBottombar();
  }

  // 底部快捷栏：左提示 / 中常用操作 / 右快捷键
  function updateBottombar() {
    var L = $('#bbLeft'), C = $('#bbCenter'), R = $('#bbRight');
    if (S.mode === 'record') {
      L.innerHTML = '<div class="bb-hint">打谱模式 · 点击着法或拖动滑块跳转，空格键自动播放</div>';
      C.innerHTML = '<button class="sbtn" data-act="recPrev">◀ 上一步</button>' +
        '<button class="sbtn" data-act="recToggle">' + (S.recPlaying ? '⏸ 暂停' : '▶ 播放') + '</button>' +
        '<button class="sbtn" data-act="recNext">下一步 ▶</button>';
      R.innerHTML = '<div class="bb-hint">← / → 单步 · 空格 播放</div>';
    } else if (S.mode === 'pvp' || S.mode === 'pve') {
      var tip = S.mode === 'pve' ? '人机对战 · 点击己方棋子选中，再点目标落子' : '双人对弈 · 红方先行，轮流落子';
      L.innerHTML = '<div class="bb-hint">' + tip + '</div>';
      C.innerHTML = '<button class="sbtn" data-act="view">切换视角</button>' +
        '<button class="sbtn" data-act="undo">悔棋</button>' +
        (S.mode === 'pve' ? '<button class="sbtn" data-act="coach">' + (S.coachOn ? '关闭教练' : '开启教练') + '</button>' : '') +
        '<button class="sbtn" data-act="menu">主菜单</button>';
      R.innerHTML = '<div class="bb-hint">U 悔棋 · V 视角' + (S.mode === 'pve' ? ' · H 提示' : '') + '</div>';
    } else {
      L.innerHTML = ''; C.innerHTML = ''; R.innerHTML = '';
    }
    C.querySelectorAll('button[data-act]').forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.act;
        if (a === 'recPrev') recGo(S.recIdx - 1);
        else if (a === 'recNext') recGo(S.recIdx + 1);
        else if (a === 'recToggle') recTogglePlay();
        else if (a === 'view') cycleView();
        else if (a === 'undo') undo();
        else if (a === 'coach') toggleCoach();
        else if (a === 'menu') openMenu();
        updateBottombar();
      };
    });
  }

  function updateRecordUI() {
    var rec = S.record; if (!rec) return;
    var total = rec.moves.length, idx = S.recIdx;
    $('#recSlider').value = idx;
    $('#recProg').textContent = idx + ' / ' + total + ' 半回合';
    $('#recPlay').textContent = S.recPlaying ? '⏸ 暂停' : (idx >= total ? '↺ 重新播放' : '▶ 自动播放');
    // 当前着法讲解
    var cur = idx > 0 ? rec.moves[idx - 1] : null;
    $('#recStepNo').textContent = idx === 0 ? '初始局面' : ('第 ' + cur.n + ' 回合 · ' + (cur.color === 'r' ? '红' : '黑') + '走');
    $('#recMoveCn').innerHTML = idx === 0 ? '初始局面 <small>红方先行</small>' : (cur.cn + ' <small>' + (cur.color === 'r' ? '红方' : '黑方') + '</small>');
    // 找当前或最近的讲解
    var text = '';
    if (idx === 0) text = '点击「自动播放」连续演示，或用「下一步」逐步播放。拖动下方滑块可跳到任意局面，再点「从此局面演练」亲自上手。';
    else {
      // 从 cur 往回找最近的讲解，但仅在恰好是该回合时显示
      var hit = null;
      for (var i = S.recComments.length - 1; i >= 0; i--) { if (S.recComments[i].ply <= idx) { hit = S.recComments[i]; break; } }
      if (hit && hit.ply === idx) text = hit.text;
      else {
        // 否则显示该回合对应的讲解（若讲解挂在此回合的另一步）
        var sameTurn = S.recComments.find(function (c) { return c.n === cur.n; });
        text = sameTurn ? sameTurn.text : '';
      }
    }
    $('#recComment').textContent = text;
    // 玩家卡：显示对弈双方
    var red = rec.red, blk = rec.black;
    $('#nameRed').textContent = red; $('#nameBlack').textContent = blk;
    $('#subRed').textContent = '先手'; $('#subBlack').textContent = '后手';
    var turnNow = S.turn;
    $('#rowRed').classList.toggle('active', !S.over && turnNow === XQ.RED);
    $('#rowBlack').classList.toggle('active', !S.over && turnNow === XQ.BLACK);
    $('#moveCounter').textContent = '第 ' + Math.floor(idx / 2) + ' / ' + Math.ceil(total / 2) + ' 回合';
    var status = idx === 0 ? '初始局面 · 红先' : ('第 ' + cur.n + ' 回合 · ' + (cur.color === 'r' ? '红方' : '黑方') + ' ' + cur.cn);
    if (idx === total) status = rec.result + ' · ' + (rec.finalText || '全谱完');
    // 是否被将军
    var isChk = false;
    if (idx > 0 && !S.over) { try { isChk = XQ.inCheck(curPos(), S.turn); } catch (e) { } }
    if (isChk) status = '将军！' + status;
    var sl = $('#statusLine'); sl.textContent = status; sl.classList.toggle('check', isChk);
    $('#openingTag').textContent = '';
    // 显隐按钮
    $('#recPrev').disabled = idx <= 0;
    $('#recNext').disabled = idx >= total;
  }

  function updatePlayUI() {
    if (S.mode === 'menu') return;
    var isPve = S.mode === 'pve';
    var redName = '红方', blkName = '黑方';
    if (isPve) {
      redName = S.humanSide === XQ.RED ? '你（红方）' : '电脑（红方）';
      blkName = S.humanSide === XQ.BLACK ? '你（黑方）' : '电脑（黑方）';
    }
    $('#nameRed').textContent = redName; $('#nameBlack').textContent = blkName;
    $('#subRed').textContent = isPve ? (S.humanSide === XQ.RED ? '执红 · 先手' : '电脑 · 难度 ' + (AI.LEVELS[S.aiLevel] || {}).name) : '先手';
    $('#subBlack').textContent = isPve ? (S.humanSide === XQ.BLACK ? '执黑 · 后手' : '电脑 · 难度 ' + (AI.LEVELS[S.aiLevel] || {}).name) : '后手';
    var active = !S.over;
    $('#rowRed').classList.toggle('active', active && S.turn === XQ.RED);
    $('#rowBlack').classList.toggle('active', active && S.turn === XQ.BLACK);
    $('#moveCounter').textContent = '第 ' + Math.floor(S.history.length / 2) + ' 回合';
    updateStatus();
  }

  function updateStatus() {
    if (S.mode === 'record' || S.mode === 'menu') return;
    var sl = $('#statusLine');
    var txt, chk = false;
    if (S.over) { txt = S.overInfo.text; chk = S.overInfo.check; }
    else if (S.aiThinking) { txt = '电脑思考中…'; }
    else if (S.mode === 'pve' && S.turn !== S.humanSide) { txt = '电脑回合'; }
    else {
      var who = S.turn === XQ.RED ? '红方' : '黑方';
      if (S.mode === 'pve') who = '你（' + who + '）';
      chk = XQ.inCheck(curPos(), S.turn);
      txt = chk ? who + '被将军！请应将' : '轮到' + who + '走棋';
    }
    sl.textContent = txt; sl.classList.toggle('check', chk);
  }

  function updateMovesList() {
    var host = $('#movesList');
    var rows = '';
    var isRec = S.mode === 'record';
    if (isRec && S.record) {
      var rec = S.record;
      var idx = S.recIdx;
      for (var n = 1; n <= Math.ceil(rec.moves.length / 2); n++) {
        var r = rec.moves[(n - 1) * 2], b = rec.moves[(n - 1) * 2 + 1];
        var rCur = r && r.ply === idx, bCur = b && b.ply === idx;
        rows += '<div class="mv-row" data-n="' + n + '"><span class="mv-n">' + n + '.</span>' +
          '<span class="mv-cell r real' + (rCur ? ' cur' : '') + '" data-ply="' + (r ? r.ply : '') + '">' + (r ? r.cn : '') + '</span>' +
          '<span class="mv-cell b real' + (bCur ? ' cur' : '') + '" data-ply="' + (b ? b.ply : '') + '">' + (b ? b.cn : '') + '</span></div>';
      }
    } else {
      var h = S.history;
      for (var i = 0; i < h.length; i += 2) {
        var rr = h[i], bb = h[i + 1];
        var g1 = rr.grade ? '<span class="g ' + rr.grade.cls + '">' + rr.grade.icon + '</span>' : '';
        var g2 = bb && bb.grade ? '<span class="g ' + bb.grade.cls + '">' + bb.grade.icon + '</span>' : '';
        rows += '<div class="mv-row"><span class="mv-n">' + (i / 2 + 1) + '.</span>' +
          '<span class="mv-cell r">' + rr.cn + g1 + '</span>' +
          '<span class="mv-cell b">' + (bb ? bb.cn + g2 : '') + '</span></div>';
      }
      if (!h.length) rows = '<div class="coach-empty" style="padding:14px 8px">' + (S.mode === 'menu' ? '' : '尚无着法，红方先行。') + '</div>';
    }
    host.innerHTML = rows;
    host.scrollTop = host.scrollHeight;
    if (isRec) {
      // 点击着法跳转
      host.querySelectorAll('.mv-cell.real').forEach(function (el) {
        el.onclick = function () { var p = +el.dataset.ply; if (p) recGo(p); };
      });
      var cur = host.querySelector('.mv-cell.cur');
      if (cur) cur.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ================= 视角 ================= */
  var VIEW_CYCLE = ['red', 'black', 'top', 'close'];
  function cycleView() {
    if (S.mode === 'record') { toast('打谱视角以红方为基准，可拖拽自由旋转'); return; }
    var cur = scene.camMode;
    var i = VIEW_CYCLE.indexOf(cur);
    var next = VIEW_CYCLE[(i + 1) % VIEW_CYCLE.length];
    scene.setView(next);
    toast({ red: '红方视角', black: '黑方视角', top: '俯视视角', close: '近景视角' }[next]);
  }

  /* ================= 背景配乐 ================= */
  function startBgm() {
    if (!BGM) return;
    if (!S.musicOn) { syncMusicUI(); return; }
    BGM.ensure();
    if (BGM.getStyle && BGM.getStyle() !== S.musicStyle) BGM.setStyle(S.musicStyle);
    if (!BGM.isPlaying()) BGM.start();
    syncMusicUI();
  }
  function syncMusicUI() {
    if (!BGM) return;
    $('#btnMusic').classList.toggle('on', !!S.musicOn);
    $('#btnMusic').classList.toggle('playing', BGM.isPlaying());
    var lab = '古筝';
    if (BGM.getStyles) { var q = BGM.getStyles().filter(function (t) { return t.key === S.musicStyle; })[0]; if (q) lab = q.label; }
    $('#btnTrack').textContent = lab;
    $$('#musicMenu button[data-style]').forEach(function (b) { b.classList.toggle('on', b.dataset.style === S.musicStyle); });
  }
  function syncMusicVol() {
    if (!BGM) return;
    var pct = Math.round((BGM.getVolume ? BGM.getVolume() : 0.1) * 100);
    $('#musicVol').value = pct;
    $('#musicVolVal').textContent = pct + '%';
    $('#musicVol').style.setProperty('--p', pct + '%');
  }
  function toggleMusic() {
    if (!BGM) { toast('当前环境不支持背景配乐'); return; }
    S.musicOn = !S.musicOn;
    BGM.setEnabled(S.musicOn);
    if (S.musicOn) {
      BGM.ensure();
      BGM.setVolume(+$('#musicVol').value / 100);
      BGM.start();
      toast('配乐已开启 · ' + trackLabel());
    } else {
      toast('配乐已关闭');
    }
    syncMusicUI();
  }
  function trackLabel() {
    var out = '古筝';
    if (BGM && BGM.getStyles) { var q = BGM.getStyles().filter(function (t) { return t.key === S.musicStyle; })[0]; if (q) out = q.label; }
    return out;
  }
  function setTrack(style) {
    if (!BGM || !BGM.setStyle) return;
    S.musicStyle = style;
    BGM.setStyle(style);
    if (S.musicOn && !BGM.isPlaying()) { BGM.ensure(); BGM.start(); }
    syncMusicUI();
    toast('配乐：' + trackLabel());
  }
  function cycleTrack() {
    if (!BGM || !BGM.getStyles) return;
    var list = BGM.getStyles(), i = 0;
    for (var k = 0; k < list.length; k++) if (list[k].key === S.musicStyle) i = k;
    setTrack(list[(i + 1) % list.length].key);
  }
  function toggleMusicMenu() {
    var m = $('#musicMenu');
    m.hidden = !m.hidden;
    $('#btnMusicOpts').classList.toggle('open', !m.hidden);
    if (!m.hidden) syncMusicUI();
  }
  function closeMusicMenu() {
    var m = $('#musicMenu');
    if (m.hidden) return;
    m.hidden = true;
    $('#btnMusicOpts').classList.remove('open');
  }

  function toggleSound() {
    var on = !Sfx.isEnabled();
    Sfx.setEnabled(on);
    $('#btnSound').classList.toggle('on', on);
    if (on) { Sfx.ensure(); toast('音效已开启'); }
  }

  /* ================= 导出 API（调试/自动化） ================= */
  var api = {
    mode: function () { return S.mode; },
    startPvP: startPvP, startPvE: startPvE, openMenu: openMenu,
    startRecordByIndex: function (i, ply) { startRecord(RECORDS[i], ply || 0, false); },
    recGo: recGo, recTogglePlay: recTogglePlay, setRecSpeed: setRecSpeed,
    selectAt: function (x, y) { if (S.mode === 'record' || S.mode === 'menu') return; selectPiece(x, y); },
    clickCell: function (x, y) {
      // 模拟点击（不依赖射线）
      if (S.mode === 'menu' || S.mode === 'record') return 'ignored';
      if (!isHumanTurn()) return 'not-turn';
      var p = S.board[XQ.idx(x, y)];
      if (p && XQ.colorOf(p) === S.turn) { onPick({ type: 'piece', piece: p, x: x, y: y }); return 'select'; }
      onPick({ type: 'board', x: x, y: y }); return 'board';
    },
    moveByCn: function (cn) {
      var pos = curPos(), ms = XQ.legalMoves(pos);
      for (var i = 0; i < ms.length; i++) if (XQ.moveToChinese(pos, ms[i], ms) === cn) { humanMove(ms[i]); return true; }
      return false;
    },
    hint: requestHint, undo: undo, toggleCoach: toggleCoach, setView: function (v) { scene.setView(v); },
    toggleMusic: toggleMusic,
    setTrack: setTrack, cycleTrack: cycleTrack,
    music: function () {
      return {
        on: !!S.musicOn, playing: !!(BGM && BGM.isPlaying()), style: S.musicStyle,
        styleLabel: trackLabel(), vol: BGM && BGM.getVolume ? BGM.getVolume() : null
      };
    },
    state: function () {
      return {
        mode: S.mode, turn: S.turn, over: S.over, overInfo: S.overInfo, fen: XQ.toFen(curPos()),
        history: S.history.map(function (h) { return h.cn + (h.grade ? '[' + h.grade.label + ']' : ''); }),
        recIdx: S.recIdx, recPlaying: S.recPlaying, aiThinking: S.aiThinking,
        coachLog: (S.coachLog || []).length, evalText: $('#evalText').textContent,
        evalWidth: $('#evalFill').style.width
      };
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
