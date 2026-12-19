// 规则引擎自测：perft、记谱、终局判定
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XQ = require('../js/engine.js');

let fails = 0;
function ck(cond, name, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!cond) fails++;
}

function perft(pos, depth) {
  if (depth === 0) return 1;
  const moves = XQ.legalMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    const p = XQ.makeMove(pos, m);
    n += perft(pos, depth - 1);
    XQ.unmakeMove(pos, m, p);
  }
  return n;
}

// 1. 初始局面 perft：44 / 1920 / 79666 / 3290240（经典参考值 3290240）
const pos = XQ.initialPos();
let t = Date.now();
const p1 = perft(pos, 1), p2 = perft(pos, 2), p3 = perft(pos, 3), p4 = perft(pos, 4);
ck(p1 === 44, 'perft(1) = 44', p1);
ck(p2 === 1920, 'perft(2) = 1920', p2);
ck(p3 === 79666, 'perft(3) = 79666', p3);
ck(p4 === 3290240, 'perft(4) = 3290240', p4 + '  (' + (Date.now() - t) + 'ms)');

// 2. 记谱：初始局面
ck(pos.board[XQ.idx(1, 9)] === 'N', '初始红马在 i9');
ck(pos.board[XQ.idx(4, 0)] === 'k', '初始黑将在 e0');
const moves0 = XQ.legalMoves(pos);
const findMove = (moves, fx, fy, tx, ty) => moves.find(m => m.fx === fx && m.fy === fy && m.tx === tx && m.ty === ty);
ck(XQ.moveToChinese(pos, findMove(moves0, 7, 7, 4, 7), moves0) === '炮二平五', '炮二平五', XQ.moveToChinese(pos, findMove(moves0, 7, 7, 4, 7)));
ck(XQ.moveToChinese(pos, findMove(moves0, 7, 9, 6, 7), moves0) === '马二进三', '马二进三');
ck(XQ.moveToChinese(pos, findMove(moves0, 8, 9, 8, 8), moves0) === '车一进一', '车一进一');
ck(XQ.moveToChinese(pos, findMove(moves0, 4, 6, 4, 5), moves0) === '兵五进一', '兵五进一');
ck(XQ.moveToChinese(pos, findMove(moves0, 6, 9, 4, 7), moves0) === '相三进五', '相三进五');
ck(XQ.moveToChinese(pos, findMove(moves0, 5, 9, 4, 8), moves0) === '仕四进五', '仕四进五');
ck(XQ.moveToChinese(pos, findMove(moves0, 3, 9, 4, 8), moves0) === '仕六进五', '仕六进五');

// 3. 黑方记谱
const pos2 = XQ.clonePos(pos); pos2.turn = 'b';
const mb = XQ.legalMoves(pos2);
ck(XQ.moveToChinese(pos2, findMove(mb, 1, 0, 2, 2), mb) === '马2进3', '马2进3', XQ.moveToChinese(pos2, findMove(mb, 1, 0, 2, 2)));
ck(XQ.moveToChinese(pos2, findMove(mb, 7, 2, 4, 2), mb) === '炮8平5', '炮8平5');
ck(XQ.moveToChinese(pos2, findMove(mb, 0, 0, 0, 1), mb) === '车1进1', '车1进1(黑)', XQ.moveToChinese(pos2, findMove(mb, 0, 0, 0, 1), mb));
ck(XQ.moveToChinese(pos2, findMove(mb, 2, 0, 4, 2), mb) === '象3进5', '象3进5(黑)', XQ.moveToChinese(pos2, findMove(mb, 2, 0, 4, 2), mb));
ck(XQ.moveToChinese(pos2, findMove(mb, 0, 3, 0, 4), mb) === '卒1进1', '卒1进1(黑)', XQ.moveToChinese(pos2, findMove(mb, 0, 3, 0, 4), mb));
ck(XQ.moveToChinese(pos2, findMove(mb, 8, 3, 8, 4), mb) === '卒9进1', '卒9进1(黑)');

// 4. 弃马十三着全谱校验
const record = [
  ['炮二平五', '炮8平5'], ['马二进三', '马8进7'], ['车一进一', '车9平8'], ['车一平六', '车8进6'],
  ['车六进七', '马2进1'], ['车九进一', '炮2进7'], ['炮八进五', '马7退8'], ['炮五进四', '士6进5'],
  ['车九平六', '将5平6'], ['前车进一', '士5退4'], ['车六平四', '炮5平6'], ['车四进六', '将6平5'],
  ['炮八平五', null]
];
let pc = XQ.initialPos();
let ok = true, firstBad = '';
for (let i = 0; i < record.length && ok; i++) {
  for (let side = 0; side < 2; side++) {
    const want = record[i][side];
    if (!want) continue;
    const ms = XQ.legalMoves(pc);
    let hit = null;
    for (const m of ms) {
      if (XQ.moveToChinese(pc, m, ms) === want) { hit = m; break; }
    }
    if (!hit) { ok = false; firstBad = '第' + (i + 1) + '回合 ' + (side === 0 ? '红' : '黑') + ' ' + want; break; }
    pc = XQ.clonePos(pc); XQ.makeMove(pc, hit);
  }
}
ck(ok, '弃马十三着全谱记谱可走通', ok ? '' : firstBad);
const fin = XQ.evaluateState(pc, null, 60);
ck(fin.over && fin.reason === 'checkmate' && fin.winner === 'r', '弃马十三着终局=红胜将死', fin.text);

// 5. 将军检测
let pChk = XQ.initialPos();
// 红炮二平五后黑将未被将；再走炮五进四吃中卒 → 将军
function playCn(p, cn) {
  const ms = XQ.legalMoves(p);
  for (const m of ms) if (XQ.moveToChinese(p, m, ms) === cn) { XQ.makeMove(p, m); return m; }
  throw new Error('找不到着法 ' + cn + ' @ ' + XQ.toFen(p));
}
playCn(pChk, '炮二平五'); playCn(pChk, '马8进7'); playCn(pChk, '炮五进四');
ck(!XQ.inCheck(pChk, 'b'), '炮五进四吃中卒：中间无炮架，不将军');
// 炮架测试：红炮 e5，e4 有黑卒，黑将 e0 → 将军
const ckPos = XQ.parseFen('4k4/9/4p4/9/4C4/9/9/9/9/3K5 b - - 0 1');
ck(XQ.inCheck(ckPos, 'b'), '炮隔卒打将：将军');
const ckPos2 = XQ.parseFen('4k4/9/9/9/4C4/9/9/9/9/3K5 b - - 0 1');
ck(!XQ.inCheck(ckPos2, 'b'), '炮无炮架：不将军');
// 马将
const nPos = XQ.parseFen('4k4/9/3N5/9/9/9/9/9/9/3K5 b - - 0 1');
ck(XQ.inCheck(nPos, 'b'), '马后炮位：卧槽马将军');
// 将帅照面
const kPos = XQ.parseFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
ck(XQ.inCheck(kPos, 'r') && XQ.inCheck(kPos, 'b'), '将帅照面：双方都被将');

// 6. 困毙：黑将 (4,0) 三面受控且未受将
const stale = XQ.parseFen('4k4/R2P1P3/9/9/9/9/9/9/9/3K5 b - - 0 1');
const st = XQ.evaluateState(stale, null, 60);
ck(st.over && st.reason === 'stalemate' && st.winner === 'r', '困毙判定=红胜', st.text + ' / ' + JSON.stringify(st));
// 6b. 将帅照面 → 红车不能离开中线让两将见面
const face = XQ.parseFen('4k4/9/9/9/9/9/9/9/9/3KR4 w - - 0 1');
const mv = XQ.legalMoves(face).filter(m => m.fx === 3 && m.fy === 9 && m.tx === 2 && m.ty === 9);
ck(mv.length === 0, '将帅照面禁着：帅不能平六让路');
const mv2 = XQ.legalMoves(face).filter(m => m.fx === 4 && m.fy === 9);
ck(mv2.length > 0, '车挡住将帅时可正常走车', mv2.length);

// 7. FEN 往返
ck(XQ.toFen(XQ.initialPos()) === XQ.INIT_FEN, 'FEN 往返一致', XQ.toFen(XQ.initialPos()));

console.log(fails ? '\n有 ' + fails + ' 项失败' : '\n全部通过');
process.exit(fails ? 1 : 0);
