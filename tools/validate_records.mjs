// 校验内置棋谱：逐步走子、导出中文记谱、检查终局
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XQ = require('../js/engine.js');

const iccsToMove = (pos, s) => {
  const fx = s.charCodeAt(0) - 97, fy = 9 - (+s[1]);
  const tx = s.charCodeAt(2) - 97, ty = 9 - (+s[3]);
  const ms = XQ.legalMoves(pos);
  return ms.find(m => m.fx === fx && m.fy === fy && m.tx === tx && m.ty === ty);
};

export function runRecord(iccs, fen, label) {
  let pos = fen ? XQ.parseFen(fen) : XQ.initialPos();
  const keys = [XQ.stateKey(pos)];
  const cn = [];
  const parts = [];
  for (let i = 0; i < iccs.length; i += 4) parts.push(iccs.slice(i, i + 4));
  let bad = null, badAt = -1;
  for (let i = 0; i < parts.length; i++) {
    const m = iccsToMove(pos, parts[i]);
    if (!m) { bad = 'ply ' + (i + 1) + ' ' + parts[i] + ' 非法 @ ' + XQ.toFen(pos); badAt = i; break; }
    cn.push(XQ.moveToChinese(pos, m));
    XQ.makeMove(pos, m);
    keys.push(XQ.stateKey(pos));
  }
  const st = bad ? null : XQ.evaluateState(pos, keys, 120);
  const quiet = process.argv.indexOf('json') > 0;
  if (!quiet) console.log('== ' + label + ' | plies=' + parts.length + (bad ? '  ✗ ' + bad : '  ✓ 终局: ' + st.text + ' / over=' + st.over));
  if (!bad && !quiet) {
    let line = '';
    for (let i = 0; i < cn.length; i += 2) line += (i / 2 + 1) + '.' + cn[i] + ' ' + (cn[i + 1] || '') + ' ';
    console.log(line.trim());
  }
  return { cn, st, pos, bad, badAt, keys, parts };
}

const RECORDS = [
  ['弃马十三着', 'h2e2h7e7h0g2h9g7i0i1i9h9i1d1h9h3d1d8b9a7a0a1b7b0b2b7g7h9e2e6f9e8a1d1e9f9d8d9e8d9d1f1e7f7f1f7f9e9b7e7'],
  ['周顺发 先胜 胡荣华（1962 上海）', 'h2e2h9g7h0g2i9h9i0h0g6g5h0h6b9c7e3e4d9e8b0c2c6c5b2b6a6a5e4e5a9a6b6b1b7b6h6h4e6e5b1e1h7h5a0b0b6g6h4d4g6g3g0i2h5h2e1e5g9e7c2e3h9h3b0b7h2e2e5e2g3i3d4d8i3e3e2e7e8d7b7c7a6a9e7e4'],
  ['许银川 先胜 吕钦（第25届五羊杯 2005）', 'h2e2h9g7h0g2i9h9i0h0g6g5h0h6b9c7c3c4h7i7h6g6i7i8e3e4d9e8e4e5i8g8g6f6g5g4g2e3h9h1b0c2g4g3e3d5c9e7d5c7a9c9c7e6g7h5f6g6h5f4g6g8f4d3f0e1d3c1e0f0c1a0g8g3a0b2e2b2h1h4c2e3c9d9e3g4b7b4c0e2d9d6f0e0e8f7g4f6h4h6g3b3b4b2f6g4h6h8b3b2h8d8g4h6f9e8a3a4d8d9b2b3d6d3b3b6d9d6b6b9d6d9b9b5d9d6i3i4d3e3e5d5d6e6b5b9e8d9h6f7e9f9b9d9f9f8f7h8e7c5d9g9f8e8h8f7c5a7d5d6e6f6g9g8e8e7f7e9'],
  ['赵国荣 先负 吕钦（1999 少林汽车杯）', 'h2e2h9g7h0g2i9h9i0h0b9c7b0a2g6g5b2c2a9b9a0b0h7h3b0b6b7a7b6c6b9b7c6c4c9e7g3g4c7b5c4b4g5g4b4g4b5a3g4g7a3c2g7g4b7d7f0e1h9h6e2d2e6e5g0e2d7d6g4b4a7c7b4b5d6d4b5e5c2a1d2b2d9e8b2b9d4d1e2c4a1c2e5b5h3c3a2c3c7c3c0a2h6d6e0f0d6f6f0e0f6d6e0f0c2d0c4e2d1e1g2e1d0e2'],
  ['吕钦 先和 许银川（99 怪坡杯特级大师赛）', 'h2e2h9g7h0g2i9h9i0h0b9c7c3c4g6g5h0h6h7i7h6g6i7i8e3e4d9e8e4e5i8g8g6f6g5g4g3g4c9e7e5f5h9h3f5g5c6c5c4c5h3c3b2c2b7b6f6f4c3c5c2c7c5c7a0a2e7g5a2b2b6d6g2e3g5e7e2g2c7c3g2g7c3e3b2e2e3e5e2e5e6e5c0e2d6d7g7d7e8d7f4f8g8g7'],
];
export { RECORDS };
if (process.argv[1] && process.argv[1].endsWith('validate_records.mjs')) {
  if (process.argv.indexOf('json') > 0) {
    const out = [];
    for (const [n, s] of RECORDS) {
      const r = runRecord(s, null, n);
      const rows = [];
      for (let i = 0; i < r.parts.length; i += 2) rows.push([i / 2 + 1, r.cn[i], r.cn[i + 1] || '', r.parts[i], r.parts[i + 1] || '']);
      out.push({ title: n, rows });
    }
    console.log('JSONOUT=' + JSON.stringify(out));
  } else {
    for (const [n, s] of RECORDS) runRecord(s, null, n);
  }
}
