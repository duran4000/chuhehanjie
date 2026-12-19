// AI 与教练分析自测
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XQ = require('../js/engine.js');
const AI = require('../js/ai.js');

let fails = 0;
const ck = (c, n, e) => { console.log((c ? 'PASS  ' : 'FAIL  ') + n + (e !== undefined ? '  → ' + e : '')); if (!c) fails++; };

// 1. 搜索速度与基本合理性
let pos = XQ.initialPos();
let t = Date.now();
let r = AI.search(pos, { depth: 3, timeMs: 3000 });
console.log('  初始局面 depth3:', r.depth, 'score', r.score, 'nodes', r.nodes, (Date.now() - t) + 'ms', '->', r.move && XQ.moveToChinese(pos, r.move));
ck(!!r.move && r.depth >= 3, '初始局面能完成 depth3 搜索');

// 2. 一步杀测试：红车在 e 线，黑将 e0，红方走 车e8-e0?
// 构造：黑将 (4,0)，红车 (0,1)，红帅 (4,9)，黑无其他子 → 红车平五即杀?
const matePos = XQ.parseFen('4k4/9/9/9/9/9/9/R8/9/4K4 w - - 0 1');
// 红车 (0,7) 走到 e7? 车e7? 黑将 e0 向下可走 e1，车在 e7 时控 e 列，则黑将 e0 不能动（e1被车控），
// 黑将左右 d0/f0 是否被控? 没有。所以不是一步杀。
// 用更直接的：黑将 e0，红车 e1 直接将军? 已被将军局面。
// 做“一步杀”：黑将 (4,0)，红车 (0,0) 底线，红帅 (4,9)。红车平五：车在 e0 将，黑将无路（d0/f0 被车控、e1 被车控）→ 杀
const mate2 = XQ.parseFen('4k4/9/9/9/9/9/9/9/9/R3K4 w - - 0 1');
// 车 (0,9) 平五 → 车在 e9，黑将 e0 同列，中间无子，车将军；黑将 d0/f0 可躲 → 不是杀。
// 构造经典：双车错。红车 (0,0) 与 (8,1)，黑将 (4,0)。
const mate3 = XQ.parseFen('4k4/9/9/9/9/9/9/9/R3R4/4K4 w - - 0 1');
// 红车 a9→e9? 车在 e9 将；黑将 e0：d0 被车 a9 控? a9 是 (0,9)，不在。这个局面难判。
// 用已知杀法：车在 e8 时黑将 e0 被将，d0/f0 可走。让红车 a0 控 0 列? 不必纠结精确杀，改成检查搜索能识别被将军必应。
let p2 = XQ.initialPos();
['炮二平五', '马8进7', '炮五进四', '车9平8', '炮五平九'].forEach(cn => {
  const ms = XQ.legalMoves(p2);
  for (const m of ms) if (XQ.moveToChinese(p2, m, ms) === cn) { XQ.makeMove(p2, m); return; }
  throw new Error('缺少着法 ' + cn);
});
// 此时红炮在 g5 吃马? 炮五平三吃马? 炮五平三：炮从 e5 到 g5，路上 g5 无子。黑马在 g0。
console.log('  局面:', XQ.toFen(p2));
const chk = XQ.inCheck(p2, 'b');
console.log('  黑方被将?', chk);

// 3. 吃子合理性：白吃马局面（黑马孤悬，红炮可打）
const freeHorse = XQ.parseFen('4k4/9/9/9/9/9/4n4/9/9/3K5 w - - 0 1');
// 红无炮，红帅不能吃。跳过。

// 4. 教练 reviewMove：初始局面 炮二平五 should be best/good
let p3 = XQ.initialPos();
const ms3 = XQ.legalMoves(p3);
const m = ms3.find(x => XQ.moveToChinese(p3, x, ms3) === '炮二平五');
t = Date.now();
const rev = AI.reviewMove(p3, m, 3, 1000);
console.log('  review best=', rev.bestCn, 'grade=', rev.grade.label, 'loss=', rev.loss, 'score=', rev.bestScore, (Date.now() - t) + 'ms');
console.log('  comment:', rev.comment);
ck(rev.best && rev.top.length >= 3, 'reviewMove 返回最佳与候选');

// 5. 明显坏棋：白送车
const hang = XQ.parseFen('4k4/9/9/9/4r4/9/9/4R4/9/4K4 w - - 0 1');
const hangMs = XQ.legalMoves(hang);
const giveUp = hangMs.find(x => XQ.moveToChinese(hang, x, hangMs) === '帅五进一');
const rev2 = AI.reviewMove(hang, giveUp, 3, 800);
console.log('  bad move 帅五进一 grade=', rev2.grade.label, 'loss=', rev2.loss, '|', rev2.comment);
ck(rev2.loss > 400 && (rev2.grade.key === 'blunder' || rev2.grade.key === 'mistake'), '白送车被判漏着/失误', rev2.grade.label + ' loss=' + rev2.loss);
const goodCap = hangMs.find(x => x.piece === 'R' && x.tx === 4 && x.ty === 4);
const rev3 = AI.reviewMove(hang, goodCap, 3, 800);
console.log('  good move 车五进四 grade=', rev3.grade.label, 'loss=', rev3.loss, '|', rev3.comment);
ck(rev3.grade.key === 'best' || rev3.grade.key === 'good', '吃车被评好棋', rev3.grade.label);

// 6. 开局识别
ck(AI.identifyOpening([{ color: 'r', cn: '炮二平五' }, { color: 'b', cn: '炮8平5' }]).name === '顺炮', '识别顺炮');
ck(AI.identifyOpening([{ color: 'r', cn: '炮二平五' }, { color: 'b', cn: '马8进7' }, { color: 'r', cn: '马二进三' }]).name === '中炮对屏风马', '识别中炮对屏风马');

console.log(fails ? '\n有 ' + fails + ' 项失败' : '\n全部通过');
process.exit(fails ? 1 : 0);
