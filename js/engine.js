/*
 * 楚河汉界 · 中国象棋规则引擎
 * 坐标系：x = 0..8（左→右，红方视角九列→一列），y = 0..9（上=黑方底线 y0，下=红方底线 y9）
 * 棋子编码：红方大写 K A B N R C P，黑方小写 k a b n r c p
 */
(function (root) {
  'use strict';

  var RED = 'r', BLACK = 'b';

  var INIT_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

  /* ---------- 中文记谱用表 ---------- */
  var RED_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  var CN_NAME = {
    K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵',
    k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒'
  };
  var PIECE_VALUE = { K: 0, A: 2, B: 2, N: 4, R: 9, C: 4.5, P: 1 };

  function isRed(p) { return p >= 'A' && p <= 'Z'; }
  function isBlack(p) { return p >= 'a' && p <= 'z'; }
  function colorOf(p) { return p === '' ? null : (isRed(p) ? RED : BLACK); }
  function typeOf(p) { return p.toUpperCase(); }
  function opp(c) { return c === RED ? BLACK : RED; }

  /* ---------- 局面 ---------- */
  function createBoard() {
    var b = new Array(90);
    for (var i = 0; i < 90; i++) b[i] = '';
    return b;
  }

  function idx(x, y) { return y * 9 + x; }
  function inBoard(x, y) { return x >= 0 && x <= 8 && y >= 0 && y <= 9; }

  function parseFen(fen) {
    var parts = fen.trim().split(/\s+/);
    var board = createBoard();
    var rows = parts[0].split('/');
    for (var y = 0; y < 10 && y < rows.length; y++) {
      var x = 0;
      for (var i = 0; i < rows[y].length; i++) {
        var ch = rows[y][i];
        if (ch >= '1' && ch <= '9') { x += +ch; }
        else { board[idx(x, y)] = ch; x++; }
      }
    }
    return {
      board: board,
      turn: parts[1] === 'b' ? BLACK : RED,
      halfmove: parts[4] ? +parts[4] : 0,
      fullmove: parts[5] ? +parts[5] : 1
    };
  }

  function toFen(pos) {
    var out = [];
    for (var y = 0; y < 10; y++) {
      var row = '', empty = 0;
      for (var x = 0; x < 9; x++) {
        var p = pos.board[idx(x, y)];
        if (p === '') empty++;
        else { if (empty) { row += empty; empty = 0; } row += p; }
      }
      if (empty) row += empty;
      out.push(row);
    }
    return out.join('/') + ' ' + (pos.turn === RED ? 'w' : 'b') + ' - - ' + pos.halfmove + ' ' + pos.fullmove;
  }

  function clonePos(pos) {
    return { board: pos.board.slice(), turn: pos.turn, halfmove: pos.halfmove, fullmove: pos.fullmove };
  }

  function initialPos() { return parseFen(INIT_FEN); }

  /* ---------- 走法生成 ---------- */
  // 伪合法走法：move = {fx, fy, tx, ty, piece, cap}
  function findKing(board, color) {
    var k = color === RED ? 'K' : 'k';
    for (var i = 0; i < 90; i++) if (board[i] === k) return i;
    return -1;
  }

  function genMoves(pos, color, capturesOnly) {
    var board = pos.board;
    var moves = [];
    var red = color === RED;

    function push(fx, fy, tx, ty, piece) {
      var cap = board[idx(tx, ty)];
      if (cap && colorOf(cap) === color) return false;
      if (capturesOnly && !cap) return false;
      moves.push({ fx: fx, fy: fy, tx: tx, ty: ty, piece: piece, cap: cap });
      return !cap;
    }

    // 车 / 炮 / 兵 / 将 的直线（共用一个扫描）
    function slide(fx, fy, dirs, piece, isCannon) {
      for (var d = 0; d < dirs.length; d++) {
        var dx = dirs[d][0], dy = dirs[d][1];
        var x = fx + dx, y = fy + dy, jumped = false;
        while (inBoard(x, y)) {
          var q = board[idx(x, y)];
          if (!jumped) {
            if (q === '') {
              if (!capturesOnly) moves.push({ fx: fx, fy: fy, tx: x, ty: y, piece: piece, cap: '' });
            } else {
              if (!isCannon) {
                if (colorOf(q) !== color) moves.push({ fx: fx, fy: fy, tx: x, ty: y, piece: piece, cap: q });
                break;
              } else {
                jumped = true; // 炮翻山
              }
            }
          } else {
            if (q !== '') {
              if (colorOf(q) !== color) moves.push({ fx: fx, fy: fy, tx: x, ty: y, piece: piece, cap: q });
              break;
            }
          }
          x += dx; y += dy;
        }
      }
    }

    for (var y = 0; y < 10; y++) {
      for (var x = 0; x < 9; x++) {
        var p = board[idx(x, y)];
        if (p === '' || colorOf(p) !== color) continue;
        var t = typeOf(p);

        if (t === 'R') {
          slide(x, y, [[1, 0], [-1, 0], [0, 1], [0, -1]], p, false);
        } else if (t === 'C') {
          slide(x, y, [[1, 0], [-1, 0], [0, 1], [0, -1]], p, true);
        } else if (t === 'N') {
          var legs = [
            [0, -1, -1, -2], [0, -1, 1, -2], [0, 1, -1, 2], [0, 1, 1, 2],
            [-1, 0, -2, -1], [-1, 0, -2, 1], [1, 0, 2, -1], [1, 0, 2, 1]
          ];
          for (var i = 0; i < 8; i++) {
            var lx = x + legs[i][0], ly = y + legs[i][1];
            var tx = x + legs[i][2], ty = y + legs[i][3];
            if (!inBoard(tx, ty)) continue;
            if (board[idx(lx, ly)] !== '') continue; // 蹩马腿
            push(x, y, tx, ty, p);
          }
        } else if (t === 'B') {
          var bd = [[-2, -2], [2, -2], [-2, 2], [2, 2]];
          for (var j = 0; j < 4; j++) {
            var bx = x + bd[j][0], by = y + bd[j][1];
            if (!inBoard(bx, by)) continue;
            // 象不过河
            if (red && by < 5) continue;
            if (!red && by > 4) continue;
            if (board[idx(x + bd[j][0] / 2, y + bd[j][1] / 2)] !== '') continue; // 塞象眼
            push(x, y, bx, by, p);
          }
        } else if (t === 'A') {
          var ad = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
          for (var k = 0; k < 4; k++) {
            var ax = x + ad[k][0], ay = y + ad[k][1];
            if (ax < 3 || ax > 5) continue;
            if (red && (ay < 7 || ay > 9)) continue;
            if (!red && (ay < 0 || ay > 2)) continue;
            push(x, y, ax, ay, p);
          }
        } else if (t === 'K') {
          var kd = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (var m = 0; m < 4; m++) {
            var kx = x + kd[m][0], ky = y + kd[m][1];
            if (kx < 3 || kx > 5) continue;
            if (red && (ky < 7 || ky > 9)) continue;
            if (!red && (ky < 0 || ky > 2)) continue;
            push(x, y, kx, ky, p);
          }
          // 飞将：同列无遮挡可直接吃对方将（用于判断照面）
        } else if (t === 'P') {
          var fwd = red ? -1 : 1;
          var ny = y + fwd;
          if (inBoard(x, ny)) push(x, y, x, ny, p);
          var crossed = red ? y <= 4 : y >= 5;
          if (crossed) {
            if (inBoard(x - 1, y)) push(x, y, x - 1, y, p);
            if (inBoard(x + 1, y)) push(x, y, x + 1, y, p);
          }
        }
      }
    }
    return moves;
  }

  function makeMove(pos, m) {
    var b = pos.board;
    var p = b[idx(m.fx, m.fy)];
    b[idx(m.fx, m.fy)] = '';
    b[idx(m.tx, m.ty)] = p;
    pos.turn = opp(pos.turn);
    if (m.cap || typeOf(p) === 'P') pos.halfmove = 0; else pos.halfmove++;
    if (pos.turn === RED) pos.fullmove++;
    return p;
  }

  function unmakeMove(pos, m, movedPiece) {
    var b = pos.board;
    pos.turn = opp(pos.turn);
    b[idx(m.fx, m.fy)] = movedPiece;
    b[idx(m.tx, m.ty)] = m.cap || '';
    if (pos.turn === BLACK) pos.fullmove--;
  }

  /* ---------- 将军判断 ---------- */
  function isSquareAttacked(board, x, y, byColor) {
    // 车/炮/将/兵/马 对 (x,y) 的攻击
    var i, dx, dy, nx, ny, q;
    // 直线：车（第一子）、炮（第二子）、对将（同列第一子为将时视为攻击）
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (i = 0; i < 4; i++) {
      dx = dirs[i][0]; dy = dirs[i][1];
      nx = x + dx; ny = y + dy;
      var count = 0;
      var first = '';
      while (inBoard(nx, ny)) {
        q = board[idx(nx, ny)];
        if (q !== '') {
          if (count === 0) {
            first = q;
            if (colorOf(q) === byColor) {
              var t = typeOf(q);
              if (t === 'R') return true;
              if (t === 'K' && (dx === 0)) return true; // 飞将 / 将对脸
            }
            count = 1;
          } else {
            if (colorOf(q) === byColor && typeOf(q) === 'C') return true;
            break;
          }
        }
        nx += dx; ny += dy;
      }
    }
    // 马
    var nOff = [[-2, -1, -1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [2, 1, 1, 0],
      [-1, -2, 0, -1], [1, -2, 0, -1], [-1, 2, 0, 1], [1, 2, 0, 1]];
    for (i = 0; i < 8; i++) {
      nx = x + nOff[i][0]; ny = y + nOff[i][1];
      if (!inBoard(nx, ny)) continue;
      q = board[idx(nx, ny)];
      if (q !== '' && colorOf(q) === byColor && typeOf(q) === 'N') {
        // 马腿位置：马朝目标方向的第一步
        var lx = nx + nOff[i][2] * (Math.abs(nOff[i][0]) === 2 ? -1 : 0) * 0 + (Math.abs(nOff[i][0]) === 2 ? (nOff[i][0] > 0 ? -1 : 1) : 0);
        var ly = ny + (Math.abs(nOff[i][1]) === 2 ? (nOff[i][1] > 0 ? -1 : 1) : 0);
        if (board[idx(lx, ly)] === '') return true;
      }
    }
    // 兵/卒
    if (byColor === RED) {
      if (inBoard(x, y + 1) && board[idx(x, y + 1)] === 'P') return true;
      if (x - 1 >= 0 && board[idx(x - 1, y)] === 'P' && y <= 4) return true;
      if (x + 1 <= 8 && board[idx(x + 1, y)] === 'P' && y <= 4) return true;
    } else {
      if (inBoard(x, y - 1) && board[idx(x, y - 1)] === 'p') return true;
      if (x - 1 >= 0 && board[idx(x - 1, y)] === 'p' && y >= 5) return true;
      if (x + 1 <= 8 && board[idx(x + 1, y)] === 'p' && y >= 5) return true;
    }
    return false;
  }

  function inCheck(pos, color) {
    var ki = findKing(pos.board, color);
    if (ki < 0) return true;
    var kx = ki % 9, ky = (ki / 9) | 0;
    return isSquareAttacked(pos.board, kx, ky, opp(color));
  }

  // 判断走一步棋之后，己方将是否安全（含飞将对脸）
  function isLegal(pos, m) {
    // 将帅照面：走完后若双方将在同一列且中间无子，视为非法
    var p = makeMove(pos, m);
    var color = opp(pos.turn);
    var bad = inCheck(pos, color);
    // 若被吃的是将（不可能从合法走法出现），也算非法
    unmakeMove(pos, m, p);
    return !bad;
  }

  function legalMoves(pos, color) {
    color = color || pos.turn;
    var pseudo = genMoves(pos, color, false);
    var out = [];
    for (var i = 0; i < pseudo.length; i++) {
      if (isLegal(pos, pseudo[i])) out.push(pseudo[i]);
    }
    return out;
  }

  /* ---------- 中文记谱 ---------- */
  function fileOf(color, x) { return color === RED ? 9 - x : x + 1; }
  function fileChar(color, n) { return color === RED ? RED_NUM[n] : String(n); }

  function moveToChinese(pos, m, allMoves) {
    var color = colorOf(m.piece);
    var t = typeOf(m.piece);
    var name = CN_NAME[m.piece];
    var board = pos.board;
    var fx = m.fx, fy = m.fy, tx = m.tx, ty = m.ty;

    // 同一纵线上同色同兵种有多枚时：兵/卒用前中后，其余（车马炮士相）用前/后
    var sameFile = [];
    for (var y = 0; y < 10; y++) {
      if (board[idx(fx, y)] === m.piece) sameFile.push(y);
    }
    var label;
    if (sameFile.length >= 2 && t !== 'K') {
      sameFile.sort(function (a, b) { return color === RED ? a - b : b - a; }); // 前 → 后
      var order = sameFile.indexOf(fy);
      if (t === 'P' && sameFile.length > 2) {
        label = order === 0 ? '前兵' : order === sameFile.length - 1 ? '后兵' : '中兵';
      } else {
        label = (order === 0 ? '前' : '后') + name;
      }
    } else {
      label = name + fileChar(color, fileOf(color, fx));
    }

    var action, dest;
    if (tx === fx) {
      var red = color === RED;
      var steps = red ? fy - ty : ty - fy;
      action = steps > 0 ? '进' : '退';
      dest = Math.abs(steps);
      if (t === 'R' || t === 'C' || t === 'P' || t === 'K') {
        dest = fileChar(color, dest);
      } else {
        dest = fileChar(color, fileOf(color, tx)); // 马象仕：落点纵线
      }
    } else if (ty === fy) {
      action = '平';
      dest = fileChar(color, fileOf(color, tx));
    } else {
      var forward = color === RED ? ty < fy : ty > fy;
      action = forward ? '进' : '退';
      dest = fileChar(color, fileOf(color, tx));
    }
    return label + action + dest;
  }

  function moveToIccs(m) {
    return String.fromCharCode(97 + m.fx) + (9 - m.fy) + String.fromCharCode(97 + m.tx) + (9 - m.ty);
  }

  /* ---------- 重复局面（Zobrist） ---------- */
  var ZOB = null;
  function initZobrist() {
    if (ZOB) return;
    ZOB = [];
    var seed = 0x12345678;
    function rnd() {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return seed | 0;
    }
    var lo = [], hi = [];
    for (var i = 0; i < 16; i++) {
      lo.push([]); hi.push([]);
      for (var j = 0; j < 90; j++) { lo[i].push(rnd()); hi[i].push(rnd()); }
    }
    ZOB = { lo: lo, hi: hi, turnLo: rnd(), turnHi: rnd() };
  }

  function pieceCode(p) {
    var t = p.toUpperCase();
    var base = { K: 0, A: 1, B: 2, N: 3, R: 4, C: 5, P: 6 }[t];
    return isRed(p) ? base : base + 7;
  }

  function zobrist(pos) {
    initZobrist();
    var lo = 0, hi = 0;
    for (var i = 0; i < 90; i++) {
      var p = pos.board[i];
      if (p) { var c = pieceCode(p); lo ^= ZOB.lo[c][i]; hi ^= ZOB.hi[c][i]; }
    }
    if (pos.turn === BLACK) { lo ^= ZOB.turnLo; hi ^= ZOB.turnHi; }
    return lo + ':' + hi;
  }

  /* ---------- 对局状态判定 ---------- */
  // 返回 { check, legalCount, over, winner, reason, text }
  // historyKeys: 已出现的局面 key 列表（含当前，key=zobrist+「是否将军」），用于重复局面判和
  // 规则：同一局面（含行棋方与将军状态）出现三次 → 判和
  // 败方标记：pos.turn 为行棋方；无子可动者负
  function stateKey(pos) {
    var chk = inCheck(pos, pos.turn) ? 'c' : '-';
    return zobrist(pos) + chk;
  }

  function evaluateState(pos, historyKeys, halfmoveLimit) {
    var moves = legalMoves(pos);
    var check = inCheck(pos, pos.turn);
    var res = { check: check, legalCount: moves.length, over: false, winner: null, reason: '', text: '' };
    if (moves.length === 0) {
      res.over = true;
      res.winner = opp(pos.turn);
      res.reason = check ? 'checkmate' : 'stalemate';
      var loser = pos.turn === RED ? '红方' : '黑方';
      var winner = pos.turn === RED ? '黑方' : '红方';
      res.text = check ? (winner + '将死' + loser + '，' + winner + '胜') : (loser + '无子可动，被困毙，' + winner + '胜');
      return res;
    }
    if (historyKeys) {
      var k = stateKey(pos), cnt = 0;
      for (var i = 0; i < historyKeys.length; i++) if (historyKeys[i] === k) cnt++;
      if (cnt >= 3) {
        res.over = true; res.winner = null; res.reason = 'repetition';
        res.text = '同一局面三次出现，判和';
        return res;
      }
    }
    if (halfmoveLimit && pos.halfmove >= halfmoveLimit * 2) {
      res.over = true; res.winner = null; res.reason = 'fifty';
      res.text = halfmoveLimit + ' 回合无吃子，判和';
      return res;
    }
    return res;
  }

  /* ---------- 简易子力统计（供形势条使用） ---------- */
  function materialScore(pos) {
    // 红方视角分值（不含将）
    var s = 0;
    for (var i = 0; i < 90; i++) {
      var p = pos.board[i];
      if (p === '') continue;
      var v = PIECE_VALUE[typeOf(p)];
      s += isRed(p) ? v : -v;
    }
    return s;
  }

  /* ---------- 导出 ---------- */
  var API = {
    RED: RED, BLACK: BLACK, INIT_FEN: INIT_FEN, CN_NAME: CN_NAME, PIECE_VALUE: PIECE_VALUE,
    isRed: isRed, isBlack: isBlack, colorOf: colorOf, typeOf: typeOf, opp: opp,
    idx: idx, inBoard: inBoard, parseFen: parseFen, toFen: toFen, clonePos: clonePos, createBoard: createBoard,
    initialPos: initialPos, findKing: findKing, genMoves: genMoves, makeMove: makeMove, unmakeMove: unmakeMove,
    isSquareAttacked: isSquareAttacked, inCheck: inCheck, isLegal: isLegal, legalMoves: legalMoves,
    moveToChinese: moveToChinese, moveToIccs: moveToIccs, zobrist: zobrist, stateKey: stateKey,
    evaluateState: evaluateState, materialScore: materialScore, fileChar: fileChar, fileOf: fileOf, RED_NUM: RED_NUM
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.XQ = API;
})(typeof window !== 'undefined' ? window : globalThis);
