// 交互截图脚本：菜单 → 双人 → 选择/走子 → 人机教练 → 打谱
import { launch, fileUrl, ROOT } from './cdp.mjs';
import path from 'node:path';

const page = await launch({ width: 1600, height: 1000 });
const P = (...a) => path.join(ROOT, 'shots', ...a);
try {
  await page.goto(fileUrl(path.join(ROOT, 'index.html')));
  await page.wait(2000);
  await page.shot(P('01-menu.png'));
  console.log('menu shot');

  // 双人对弈
  await page.eval(`document.querySelector('#mPvP').click()`);
  await page.wait(1800);
  await page.shot(P('02-pvp-start.png'));
  console.log('pvp start', await page.eval(`JSON.stringify(window.__game.api.state())`));

  // 选中红炮（h2 → x=7,y=7）
  await page.eval(`window.__game.api.selectAt(7,7)`);
  await page.wait(500);
  await page.shot(P('03-pvp-select.png'));

  // 走 炮二平五 → 点 e2 (4,7)
  await page.eval(`window.__game.api.clickCell(4,7)`);
  await page.wait(900);
  await page.shot(P('04-pvp-moved.png'));
  console.log('after move', await page.eval(`JSON.stringify(window.__game.api.state())`));

  // 黑方走 马8进7 (7,0)->(6,2)
  await page.eval(`window.__game.api.moveByCn('马8进7')`);
  await page.wait(900);
  console.log('after black', await page.eval(`JSON.stringify(window.__game.api.state())`));

  // 视角：黑方
  await page.eval(`window.__game.api.setView('black')`);
  await page.wait(1200);
  await page.shot(P('05-view-black.png'));

  // 视角：俯视
  await page.eval(`window.__game.api.setView('top')`);
  await page.wait(1200);
  await page.shot(P('06-view-top.png'));

  // 打谱
  await page.eval(`window.__game.api.openMenu(); window.__game.api.startRecordByIndex(0, 0)`);
  await page.wait(1500);
  await page.shot(P('07-record-start.png'));
  console.log('record', await page.eval(`JSON.stringify(window.__game.api.state())`));
  await page.eval(`window.__game.api.recGo(25)`);
  await page.wait(2500);
  await page.shot(P('08-record-end.png'));
  console.log('record end', await page.eval(`JSON.stringify(window.__game.api.state())`));
  await page.eval(`window.__game.api.recGo(13)`);
  await page.wait(1500);
  await page.shot(P('09-record-mid.png'));
  console.log('record mid', await page.eval(`JSON.stringify(window.__game.api.state())`));

  console.log('logs:', JSON.stringify(page.logs.filter(l => l.type !== 'warning' && l.type !== 'log').slice(0, 10)));
} finally {
  await page.close();
}
