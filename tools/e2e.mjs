// 端到端实测：真实鼠标点击拾取、人机对战（AI 应手 / 教练 / 提示 / 悔棋）、打谱播放与跳转、演练、终局弹层
import { launch, fileUrl, ROOT } from './cdp.mjs';
import path from 'node:path';

const page = await launch({ width: 1600, height: 1000 });
const P = (...a) => path.join(ROOT, 'shots', ...a);
const st = async () => JSON.parse(await page.eval(`JSON.stringify(window.__game.api.state())`));
const cellPt = async (x, y) => JSON.parse(await page.eval(`JSON.stringify(window.__game.scene.screenOfCell(${x},${y}))`));
async function clickCell(x, y, wait = 350) {
  const p = await cellPt(x, y);
  await page.click(p.x, p.y);
  await page.wait(wait);
}
const log = (...a) => console.log(...a);

try {
  await page.goto(fileUrl(path.join(ROOT, 'index.html')));
  await page.wait(1800);

  // ---------- 1. 真实点击开局：菜单 → 人机对战 ----------
  const rect = async (sel) => JSON.parse(await page.eval(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height})})()`));
  let r = await rect('#mPvE');
  await page.click(r.x, r.y); await page.wait(500);
  await page.shot(P('10-menu-pve.png'));
  r = await rect('#mStartPvE');
  await page.click(r.x, r.y); await page.wait(1200);
  let s = await st();
  log('1 pve start:', s.mode, s.turn, 'coach', s.coachLog);

  // ---------- 2. 真实点击走子：炮二平五 (7,7)->(4,7) ----------
  await page.shot(P('11-pve-start.png'));
  await clickCell(7, 7, 450);
  await page.shot(P('12-pve-select.png'));
  await clickCell(4, 7, 300);
  // 等 AI 应手
  for (let i = 0; i < 40; i++) { s = await st(); if (s.turn === 'r' && !s.aiThinking && s.history.length >= 2) break; await page.wait(250); }
  await page.wait(600);
  s = await st();
  log('2 after human+ai:', s.turn, s.history.join(' '), 'coach', s.coachLog, 'eval', s.evalText, s.evalWidth);
  await page.shot(P('13-pve-ai-replied.png'));

  // ---------- 3. 提示最佳着 ----------
  r = await rect('#btnHint');
  await page.click(r.x, r.y);
  for (let i = 0; i < 30; i++) { const n = (await st()).coachLog; if (n >= 2) break; await page.wait(250); }
  await page.wait(400);
  s = await st();
  log('3 hint:', s.coachLog, 'hintBox?', await page.eval(`!!document.querySelector('.hint-box')`), 'hintCn:', await page.eval(`document.querySelector('.hint-box .cmt-move')?.textContent||''`));
  await page.shot(P('14-pve-hint.png'));

  // ---------- 4. 悔棋（人机退两步） ----------
  r = await rect('#btnUndo');
  await page.click(r.x, r.y); await page.wait(900);
  s = await st();
  log('4 after undo:', s.turn, s.history.length, JSON.stringify(s.history));
  // 再走一步看看 AI 是否还能正常走（防止动画队列/状态残留）
  await clickCell(7, 7, 300); await clickCell(4, 7, 300);
  for (let i = 0; i < 40; i++) { s = await st(); if (s.turn === 'r' && !s.aiThinking && s.history.length >= 2) break; await page.wait(250); }
  await page.wait(400);
  s = await st();
  log('4b replay after undo:', s.turn, s.history.join(' '), 'coach', s.coachLog);

  // ---------- 5. 菜单 → 打谱，自动播放 ----------
  r = await rect('#btnMenu');
  await page.click(r.x, r.y); await page.wait(700);
  r = await rect('#mRecord');
  await page.click(r.x, r.y); await page.wait(500);
  await page.shot(P('15-menu-record.png'));
  r = await rect('#recPick .rec-item');
  await page.click(r.x, r.y); await page.wait(1200);
  s = await st();
  log('5 record start:', s.mode, s.recIdx);
  await page.shot(P('16-record-start.png'));
  r = await rect('#recPlay');
  await page.click(r.x, r.y); await page.wait(600);
  log('5b playing:', (await st()).recPlaying, (await st()).recIdx);
  await page.wait(3000);
  s = await st();
  log('5c after 3.6s:', s.recIdx, 'playing', s.recPlaying);
  await page.shot(P('17-record-playing.png'));
  r = await rect('#recPlay');
  await page.click(r.x, r.y); await page.wait(500);
  s = await st();
  const pausedAt = s.recIdx;
  log('5d paused at:', pausedAt, 'playing', s.recPlaying);

  // ---------- 6. 单步 & 跳转 ----------
  r = await rect('#recNext');
  await page.click(r.x, r.y); await page.wait(800);
  s = await st();
  log('6 next:', s.recIdx, 'histLen', s.history.length);
  r = await rect('#recPrev');
  await page.click(r.x, r.y); await page.wait(500);
  s = await st();
  log('6b prev:', s.recIdx);
  // 点着法列表跳转（第 10 回合红方）
  await page.eval(`document.querySelector('#movesList .mv-cell[data-ply="19"]').click()`);
  await page.wait(1000);
  s = await st();
  log('6c jump ply19:', s.recIdx, s.history[s.history.length - 1]);
  await page.shot(P('18-record-jump.png'));

  // ---------- 7. 自动播放到结束（高速） ----------
  await page.eval(`window.__game.api.setRecSpeed(3)`);
  await page.eval(`window.__game.api.recGo(0)`); await page.wait(600);
  await page.eval(`window.__game.api.recTogglePlay()`);
  for (let i = 0; i < 60; i++) { s = await st(); if (!s.recPlaying && s.recIdx === 25) break; await page.wait(300); }
  s = await st();
  log('7 played to end:', s.recIdx, 'playing', s.recPlaying, 'last', s.history[s.history.length - 1]);
  await page.shot(P('19-record-end.png'));

  // ---------- 8. 从第 12 步局面开始人机演练 ----------
  await page.eval(`window.__game.api.recGo(12)`); await page.wait(900);
  r = await rect('#recDrillAI');
  await page.click(r.x, r.y); await page.wait(1200);
  s = await st();
  log('8 drill:', s.mode, s.turn, 'coach', s.coachLog, 'history', s.history.length);
  await page.shot(P('20-drill-ai.png'));

  // ---------- 9. 回主菜单，选执黑+高难度，看 AI 先行 ----------
  await page.eval(`window.__game.api.openMenu()`); await page.wait(700);
  r = await rect('#mPvE'); await page.click(r.x, r.y); await page.wait(400);
  await page.eval(`document.querySelector('#sideSeg button[data-side="b"]').click(); document.querySelector('#levelSeg button[data-level="hard"]').click();`);
  r = await rect('#mStartPvE'); await page.click(r.x, r.y); await page.wait(800);
  for (let i = 0; i < 50; i++) { s = await st(); if (s.turn === 'b' && !s.aiThinking && s.history.length >= 1) break; await page.wait(250); }
  s = await st();
  log('9 pve as black:', s.turn, s.history.join(' '), 'coach', s.coachLog);
  await page.shot(P('21-pve-black.png'));

  log('errors:', JSON.stringify(page.logs.filter(l => l.type === 'exception' || l.type === 'error').slice(0, 8)));
} finally {
  await page.close();
}
