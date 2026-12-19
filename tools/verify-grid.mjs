// 格线校验：从渲染结果（WebGL canvas）回读像素，确认 9 条竖线 / 10 条横线正好落在棋子交点上。
// 用法：node tools/verify-grid.mjs   （无头 Chrome + SwiftShader；黑方视角下个别交点会被棋子遮挡，读数仅供参考）
import { launch, fileUrl, ROOT } from './cdp.mjs';
import path from 'node:path';

const page = await launch({ width: 1600, height: 1000 });
try {
  await page.goto(fileUrl(path.join(ROOT, 'index.html')));
  await page.wait(1500);
  await page.eval(`document.querySelector('#mPvP').click()`);
  await page.wait(1600);

  const run = async (view) => {
    await page.eval(`window.__game.api.setView('${view}')`);
    await page.wait(1500);
    return JSON.parse(await page.eval(`(function(){
      var sc = window.__game.scene, cam = sc.camera, T = window.THREE;
      var gl = document.getElementById('gl');
      var c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
      var ctx = c.getContext('2d'); ctx.drawImage(gl, 0, 0);
      var sx = gl.width / gl.clientWidth, sy = gl.height / gl.clientHeight;
      function pr(x, y, z){ var v = new T.Vector3(x, y, z).project(cam); return { x: (v.x*0.5+0.5)*gl.width, y: (1-(v.y*0.5+0.5))*gl.height }; }
      function lum(p){ var d = ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data; return 0.299*d[0]+0.587*d[1]+0.114*d[2]; }
      // 沿一条扫描线（世界坐标）取样，找暗线中心
      function scan(a, b, n, expect) {
        var dark = [];
        for (var i = 0; i <= n; i++) {
          var t = i / n;
          var p = pr(a.x + (b.x-a.x)*t, 0, a.z + (b.z-a.z)*t);
          dark.push(lum(p));
        }
        // 在每个期望点附近 ±0.18 格内找最暗位置，换算成"偏移格数"
        var out = [];
        expect.forEach(function (e) {
          var best = 1e9, bi = -1;
          for (var i = 0; i <= n; i++) {
            var t = i / n;
            var d = Math.abs(t - e); if (d > 0.02) continue; // ±2% of the scan length
            if (dark[i] < best) { best = dark[i]; bi = i; }
          }
          out.push({ expect: e, found: bi < 0 ? null : +(bi / n).toFixed(4), lum: Math.round(best) });
        });
        return out;
      }
      var res = {};
      // 横向扫描：y = 3.5（避开棋子所在行），从 x=-0.6 到 8.6，期望在 gx=0..8 处有竖线
      var ax = -0.6, bx = 8.6, N = 920;
      var expX = []; for (var g = 0; g <= 8; g++) expX.push((g - ax) / (bx - ax));
      res.verticalLines = scan({ x: (ax-4), z: (3.5-4.5) }, { x: (bx-4), z: (3.5-4.5) }, N, expX);
      // 纵向扫描：x = 4.5（避开棋子所在列），从 y=-0.6 到 9.6，期望在 gy=0..9 处有横线
      var ay = -0.6, by = 9.6, M = 1020;
      var expY = []; for (var h = 0; h <= 9; h++) expY.push((h - ay) / (by - ay));
      res.horizontalLines = scan({ x: (4.5-4), z: (ay-4.5) }, { x: (4.5-4), z: (by-4.5) }, M, expY);
      return JSON.stringify(res);
    })()`));
  };

  for (const v of ['red', 'top', 'black']) {
    const r = await run(v);
    console.log('== view', v);
    console.log(' 竖线(期望→实测, 亮度):', r.verticalLines.map(o => `${o.expect.toFixed(3)}→${o.found}(${o.lum})`).join(' '));
    console.log(' 横线:', r.horizontalLines.map(o => `${o.expect.toFixed(3)}→${o.found}(${o.lum})`).join(' '));
  }
  console.log('errs', JSON.stringify(page.logs.filter(l => l.type !== 'warning' && l.type !== 'log')));
} finally { await page.close(); }
