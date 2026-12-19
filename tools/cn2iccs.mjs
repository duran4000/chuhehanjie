// 中文着法 → ICCS 串（同时校验每步合法性）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const XQ = require('../js/engine.js');

export function cnToIccs(cnMoves, fen) {
  const pos = fen ? XQ.parseFen(fen) : XQ.initialPos();
  const keys = [XQ.stateKey(pos)];
  let out = '';
  const log = [];
  for (let i = 0; i < cnMoves.length; i++) {
    const want = cnMoves[i];
    const ms = XQ.legalMoves(pos);
    let hit = null;
    for (const m of ms) if (XQ.moveToChinese(pos, m, ms) === want) { hit = m; break; }
    if (!hit) {
      throw new Error('第' + (i + 1) + '步「' + want + '」找不到 @ ' + XQ.toFen(pos) + ' 可选: ' + ms.map(m => XQ.moveToChinese(pos, m, ms)).join(' '));
    }
    out += XQ.moveToIccs(hit);
    XQ.makeMove(pos, hit);
    keys.push(XQ.stateKey(pos));
    log.push(want);
  }
  return { iccs: out, pos, keys, log };
}

if (process.argv[2]) {
  const arr = process.argv[2].split(/[\s,，]+/).filter(Boolean);
  try {
    const r = cnToIccs(arr);
    console.log(r.iccs);
  } catch (e) { console.log('ERR ' + e.message); process.exit(1); }
}
