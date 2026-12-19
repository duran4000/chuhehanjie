// 冒烟测试：加载页面 → 截图 → 收集日志
import { launch, fileUrl, ROOT } from './cdp.mjs';
import path from 'node:path';

const page = await launch({ width: 1600, height: 1000 });
try {
  await page.goto(fileUrl(path.join(ROOT, 'index.html')));
  await page.wait(2500);
  const info = await page.eval(`(() => {
    const c = document.getElementById('gl');
    return { w: c.width, h: c.height, hasGame: !!window.__game, three: window.THREE && window.THREE.REVISION };
  })()`);
  console.log('info', info);
  await page.shot(path.join(ROOT, 'shots', '01-menu.png'));
  console.log('logs:', JSON.stringify(page.logs.slice(0, 20)));
} finally {
  await page.close();
}
