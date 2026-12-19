// 动画与场景一致性检查：走子后棋子位置是否与棋盘一致、打谱动画是否被中断后残留
import { launch, fileUrl, ROOT } from './cdp.mjs';
import path from 'node:path';

const page = await launch({ width: 1600, height: 1000 });
const st = async () => JSON.parse(await page.eval(`JSON.stringify(window.__game.api.state())`));
const check = async (label) => {
  const r = await page.eval(`(()=>{
    const S=window.__game.S, sc=window.__game.scene;
    let bad=[];
    // 从棋盘构造期望：每个棋子应在对应格子
    for (const id in sc.pieces){ const o=sc.pieces[id]; const i=o.userData.y*9+o.userData.x; const p=S.board[i];
      if (p!==o.userData.piece) bad.push({id, at:[o.userData.x,o.userData.y], obj:o.userData.piece, board:p||'-'}); }
    // 棋盘上每个棋子是否都有场景对象
    let missing=[];
    for (let y=0;y<10;y++)for(let x=0;x<9;x++){const p=S.board[y*9+x]; if(!p) continue; const f=Object.values(sc.pieces).filter(o=>o.userData.x===x&&o.userData.y===y&&o.userData.piece===p); if(f.length!==1) missing.push({at:[x,y],p,n:f.length});}
    return JSON.stringify({bad,missing,animating:sc.animating,pieces:Object.keys(sc.pieces).length});
  })()`);
  console.log(label, r);
};
try {
  await page.goto(fileUrl(path.join(ROOT, 'index.html')));
  await page.wait(1800);
  await page.eval(`window.__game.api.startPvP()`); await page.wait(800);
  // 走 8 步
  const moves = ['炮二平五', '马8进7', '马二进三', '炮8平5', '车一平二', '车9平8', '车二进六', '卒7进1'];
  for (const m of moves) {
    const ok = await page.eval(`window.__game.api.moveByCn('${m}')`);
    console.log('move', m, ok);
    await page.wait(700);
    if (!ok) break;
  }
  await check('after 8 moves');
  let s = await st(); console.log('history', s.history.join(' '));
  // 刚走后立即检查（动画中）
  await page.eval(`window.__game.api.moveByCn('兵七进一')`);
  await page.wait(80);
  await check('mid-animation');
  await page.wait(900);
  await check('settled');
  // 悔棋两步
  await page.eval(`window.__game.api.undo()`); await page.wait(600);
  await check('after undo');
  s = await st(); console.log('after undo history', s.history.join(' '), s.turn);
  // 快速连走（间隔 30ms 触发动画排队）
  await page.eval(`window.__game.api.moveByCn('卒3进1'); window.__game.api.moveByCn('马八进七'); window.__game.api.moveByCn('马2进3');`);
  await page.wait(2000);
  await check('after rapid');
  s = await st(); console.log('rapid history', s.history.join(' '), s.turn);

  // 打谱：连点下一步 5 次
  await page.eval(`window.__game.api.startRecordByIndex(1,0)`); await page.wait(1200);
  for (let i = 0; i < 6; i++) { await page.eval(`window.__game.api.recGo(window.__game.S.recIdx+1)`); await page.wait(260); }
  await page.wait(800);
  await check('record fast next');
  s = await st(); console.log('record idx', s.recIdx, s.history.slice(-2).join(' '));
  // 播放中拖动滑块打断
  await page.eval(`window.__game.api.recTogglePlay()`); await page.wait(700);
  await page.eval(`window.__game.api.recGo(2)`); await page.wait(500);
  await check('play interrupted by seek');
  s = await st(); console.log('after seek', s.recIdx, s.recPlaying);
  console.log('errors', JSON.stringify(page.logs.filter(l => l.type === 'exception' || l.type === 'error').slice(0, 6)));
} finally { await page.close(); }
