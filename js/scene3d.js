/*
 * 楚河汉界 · Three.js 三维场景
 * - 棋盘：胡桃木框 + 榉木盘面，程序化木纹、凹刻纹路与书法字（Canvas 纹理）
 * - 台面：圆形汉白玉石桌（程序化大理石纹 + 车削圆边/鼓形石墩，抛光 PBR 材质）
 * - 棋子：车削（Lathe）造型 + 同色系玉石/黄杨木质感，阴刻填色字样
 * - 光影：暖色室内三点光 + 柔和阴影 + 程序化环境反射 + ACES 色调映射
 * - 交互：射线拾取、走子动画（抛物线跳跃 + 吃子淡出）、提示标记、镜头预设
 */
(function (root) {
  'use strict';
  var THREE = root.THREE;

  var CELL = 1.0;            // 相邻交叉点间距
  var PAD = 1.12;            // 棋盘边缘留白（单位：格）
  var BW = 8 * CELL + PAD * 2; // 棋盘宽
  var BH = 9 * CELL + PAD * 2; // 棋盘高
  var BOARD_T = 0.42;        // 棋盘厚度
  var PIECE_R = 0.44;        // 棋子半径
  var PIECE_H = 0.32;        // 棋子高（加厚，避免视觉扁平）
  var TOP_Y = 0;             // 棋盘顶面高度

  function posOf(x, y) { return { x: (x - 4) * CELL, z: (y - 4.5) * CELL }; }

  /* ================= 伪随机 & 噪声 ================= */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // 可平铺到周期 P 的 2D 值噪声 + fbm
  function valueNoise(seed) {
    var rnd = mulberry32(seed);
    var SIZE = 64;
    var grid = new Float32Array(SIZE * SIZE);
    for (var i = 0; i < grid.length; i++) grid[i] = rnd();
    return function (x, y) {
      // x,y 以格为单位，X 方向周期 64，Y 方向周期 64
      var xi = Math.floor(x), yi = Math.floor(y);
      var xf = x - xi, yf = y - yi;
      var x0 = ((xi % SIZE) + SIZE) % SIZE, x1 = (x0 + 1) % SIZE;
      var y0 = ((yi % SIZE) + SIZE) % SIZE, y1 = (y0 + 1) % SIZE;
      var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      var a = grid[y0 * SIZE + x0], b = grid[y0 * SIZE + x1], c = grid[y1 * SIZE + x0], d = grid[y1 * SIZE + x1];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }

  // 木材纹理：沿 u 方向流动的纤维（用周期噪声扭曲）
  function woodField(n1, n2, u, v, opts) {
    opts = opts || {};
    var ringScale = opts.ringScale || 1;
    var warp = opts.warp || 1;
    var freq = opts.freq || 1;
    // 年轮：对 gy 做周期映射，保证平铺
    var wy = v * freq * Math.PI * 2;
    var wx = u * Math.PI * 2;
    var n = n1(Math.cos(wx) * 3 + Math.sin(wy) * 2 + 31, Math.sin(wx) * 3 + Math.cos(wy) * 2 + 17);
    var n2v = n2(u * 64 * 0.35 + n * 2.2 * warp, v * 64 * 0.8 + n * 1.4 * warp);
    var ring = Math.sin((v * 64 * freq * ringScale + n * 6.5 * warp + n2v * 2.0) * 0.42);
    var grain = n2(u * 64 * 0.25 + 9.3, v * 64 * 3.4 + n * 0.6);
    return { ring: ring * 0.5 + 0.5, grain: grain, mix: n2v };
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function toTexture(canvas, opts) {
    opts = opts || {};
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = opts.wrapS || THREE.RepeatWrapping;
    tex.wrapT = opts.wrapT || THREE.RepeatWrapping;
    tex.anisotropy = opts.anisotropy || 8;
    if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /* ================= 材质贴图 ================= */
  // 通用木纹贴图（可平铺）
  function woodTexture(seed, base, dark, light, size, freqX, freqY) {
    size = size || 512;
    var c = makeCanvas(size, size), ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var n1 = valueNoise(seed), n2 = valueNoise(seed + 7);
    var b0 = new THREE.Color(base), d0 = new THREE.Color(dark), l0 = new THREE.Color(light);
    var rnd = mulberry32(seed + 3);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var u = x / size, v = y / size;
        var f = woodField(n1, n2, u, v, { ringScale: 1, warp: 1.1, freq: freqY || 2.2 });
        // 拉长纤维：沿 x 方向延伸（u 方向）
        var ring = f.ring, gr = f.grain;
        var t = Math.pow(ring, 1.6) * 0.72 + gr * 0.28;
        var col = new THREE.Color();
        if (t < 0.5) col.copy(d0).lerp(b0, t * 2); else col.copy(b0).lerp(l0, (t - 0.5) * 2);
        var jitter = (rnd() - 0.5) * 0.035;
        var i = (y * size + x) * 4;
        img.data[i] = Math.max(0, Math.min(255, (col.r + jitter) * 255));
        img.data[i + 1] = Math.max(0, Math.min(255, (col.g + jitter) * 255));
        img.data[i + 2] = Math.max(0, Math.min(255, (col.b + jitter) * 255));
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // 细长木纹（框条用）：沿长度方向的直纹
  function woodStripTexture(seed, base, dark, light, size) {
    size = size || 512;
    var c = makeCanvas(size, size), ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var rnd = mulberry32(seed + 11);
    var b0 = new THREE.Color(base), d0 = new THREE.Color(dark), l0 = new THREE.Color(light);
    var phase = [];
    for (var k = 0; k < 18; k++) phase.push(rnd() * 100);
    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        // 沿 x 拉长的纤维：多频正弦叠加 + 轻微弯曲
        var bend = Math.sin(u * Math.PI * 2) * 0.012 + Math.sin(u * Math.PI * 6 + 1.3) * 0.004;
        var vv = v + bend;
        var val = 0;
        for (var q = 0; q < phase.length; q++) {
          var fq = 3 + q * 2.6;
          val += Math.sin((vv * fq + phase[q]) * Math.PI * 2) / (q * 0.5 + 1);
        }
        val = val / 6.2;
        var t = 0.5 + val * 0.42 + (rnd() - 0.5) * 0.05;
        var col = new THREE.Color();
        if (t < 0.5) col.copy(d0).lerp(b0, Math.max(0, t * 2)); else col.copy(b0).lerp(l0, Math.min(1, (t - 0.5) * 2));
        var i = (y * size + x) * 4;
        img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // 汉白玉大理石贴图（台面用）：乳白底 + 流动的灰色石筋 + 云状色差
  // 返回 { color, bump } 两张同尺寸 Canvas，平面正投影映射到圆桌顶面
  function marbleTextures(seed, size) {
    var W = size, H = size;
    var colC = makeCanvas(W, H), cctx = colC.getContext('2d');
    var bmpC = makeCanvas(W, H), bctx = bmpC.getContext('2d');
    var img = cctx.createImageData(W, H);
    var bimg = bctx.createImageData(W, H);
    var n1 = valueNoise(seed), n2 = valueNoise(seed + 17), n3 = valueNoise(seed + 53), n4 = valueNoise(seed + 91);
    // 颜色以 0..255 数组直接插值，避免逐像素创建 THREE.Color
    // 提亮灯光后基色相应压深一点，避免高光下石面过曝、丢掉石筋层次
    var base = [188, 184, 176], warm = [206, 203, 196], deep = [164, 160, 150], veinC = [78, 74, 68], fine = [136, 132, 123];
    // 暗部/亮部对比（石筋与云团强度）单独可调
    var CONTRAST = 1.55;
    var rnd = mulberry32(seed + 5);

    function fbm(n, x, y, oct) {
      var s = 0, a = 0.5, f = 1, norm = 0;
      for (var o = 0; o < oct; o++) { s += a * n(x * f, y * f); norm += a; a *= 0.5; f *= 2.0; }
      return s / norm;
    }
    function sstep(e0, e1, x) { var t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
    function mix(a, b, t) { return a + (b - a) * t; }
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var u = x / W, v = y / H;
        // 低频云团 + 高频絮状纹理，模拟玉石内部的深浅变化
        var cloud = fbm(n1, u * 3.0 + 3.1, v * 3.0 + 1.7, 3);
        var cloud2 = fbm(n2, u * 7.0 + 9.2, v * 7.0 + 4.4, 2);
        // 扭曲场：让石筋像被水流推开一样分叉、聚散
        var warp = fbm(n3, u * 2.2 + 11.0, v * 2.2 + 5.0, 2) - 0.5;
        var warp2 = fbm(n4, u * 5.5 + 2.0, v * 5.5 + 7.0, 2) - 0.5;
        // 主脉络：两条斜向交错的石筋，用正弦的绝对值做脊线
        var t1 = u * 1.9 + v * 1.1 + (cloud - 0.5) * 2.0 + warp * 1.5 + warp2 * 0.5;
        var t2 = u * -0.7 + v * 2.3 + (cloud2 - 0.5) * 1.6 - warp * 1.1;
        var r1 = 1 - Math.abs(Math.sin(t1 * Math.PI));
        var r2 = 1 - Math.abs(Math.sin(t2 * Math.PI));
        // 只在云团较深处才显现石筋，避免整片均匀条纹
        var m1 = sstep(0.40, 0.60, cloud + 0.08);
        var m2 = sstep(0.46, 0.66, cloud2) * 0.55;
        var p1 = r1 * r1; var p1b = p1 * p1; // r^4
        var vein = p1b * p1b * p1 * p1 * 0.6 * m1 + Math.pow(r2, 12) * Math.pow(r2, 12) * m2; // r^22 / r^24 近似
        // 主筋两侧的淡晕（墨色在玉石里缓慢散开）
        var halo = p1b * r1 * m1 * 0.32 + Math.pow(r2, 7) * m2 * 0.2;
        // 细碎裂纹
        var hair = Math.pow(1 - Math.abs(Math.sin((u * 5.7 + v * 3.1 + warp * 2.4 + cloud * 1.8) * Math.PI)), 24) * sstep(0.5, 0.68, cloud2) * 0.3;

        var c0 = mix(base[0], warm[0], sstep(0.35, 0.75, cloud2)), c1 = mix(base[1], warm[1], sstep(0.35, 0.75, cloud2)), c2 = mix(base[2], warm[2], sstep(0.35, 0.75, cloud2));
        var dk = Math.min(1, sstep(0.45, 0.2, cloud) * 0.75 * CONTRAST);
        c0 = mix(c0, deep[0], dk); c1 = mix(c1, deep[1], dk); c2 = mix(c2, deep[2], dk);
        var fl = Math.min(1, halo * 0.9 * CONTRAST);
        c0 = mix(c0, fine[0], fl); c1 = mix(c1, fine[1], fl); c2 = mix(c2, fine[2], fl);
        var vv = vein * 1.15 + hair * 0.75; if (vv > 1) vv = 1;
        var vk = Math.min(1, vv * 0.78 * CONTRAST);
        c0 = mix(c0, veinC[0], vk); c1 = mix(c1, veinC[1], vk); c2 = mix(c2, veinC[2], vk);

        // 细颗粒（玉石结晶感）
        var g = (rnd() - 0.5) * 5;
        var i = (y * W + x) * 4;
        img.data[i] = c0 + g; img.data[i + 1] = c1 + g; img.data[i + 2] = c2 + g; img.data[i + 3] = 255;
        // 凹凸：石筋处略凹，云团处略有起伏（抛光面整体很平）
        var hv = Math.round(140 + (cloud2 - 0.5) * 26 - vv * 36 + (cloud - 0.5) * 14);
        bimg.data[i] = hv; bimg.data[i + 1] = hv; bimg.data[i + 2] = hv; bimg.data[i + 3] = 255;
      }
    }
    cctx.putImageData(img, 0, 0);
    bctx.putImageData(bimg, 0, 0);
    return { color: colC, bump: bmpC };
  }

  // 圆角矩形轮廓（中心在原点）：hw/hd = 半宽/半深，r = 圆角半径；asHole=true 返回 Path 用作孔洞
  function roundedRect(hw, hd, r, asHole) {
    r = Math.max(0.001, Math.min(r, hw - 0.001, hd - 0.001));
    var s = asHole ? new THREE.Path() : new THREE.Shape();
    s.moveTo(-hw + r, -hd);
    s.lineTo(hw - r, -hd);
    s.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
    s.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
    s.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
    s.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
    s.closePath();
    return s;
  }

  // 挤出几何侧壁 UV：沿世界 x（或竖边沿 y）展开，v 随挤出高度；木纹方向与长边一致
  function sideWallUV(v, a, b, c, d) {
    var horizontal = Math.abs(v[a * 3 + 1] - v[b * 3 + 1]) < Math.abs(v[a * 3] - v[b * 3]);
    var k = horizontal ? 0 : 1;
    return [a, b, c, d].map(function (i) { return new THREE.Vector2(v[i * 3 + k], 1 - v[i * 3 + 2]); });
  }

  // 贴地柔和阴影（圆角矩形轮廓 + 平滑衰减），用于棋盘在石桌上的接触暗晕
  // 参数均为世界单位：side 画布覆盖的正方形边长（换算成像素）；halfW/halfD 半宽半深；radius 圆角；soft 外扩衰减距离
  function softBoxShadowCanvas(size, side, halfW, halfD, radius, soft, alpha) {
    var c = makeCanvas(size, size), ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var k = size / side;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var wx = (x + 0.5 - size / 2) / k, wy = (y + 0.5 - size / 2) / k;
        var dx = Math.abs(wx) - (halfW - radius);
        var dy = Math.abs(wy) - (halfD - radius);
        var d = Math.sqrt(Math.max(dx, 0) * Math.max(dx, 0) + Math.max(dy, 0) * Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
        var a = 0;
        if (d <= 0) a = 1; else { var t = Math.max(0, 1 - d / soft); a = t * t * (3 - 2 * t); }
        a = Math.pow(a, 1.3);
        var i = (y * size + x) * 4;
        img.data[i] = 26; img.data[i + 1] = 19; img.data[i + 2] = 12; img.data[i + 3] = Math.round(255 * alpha * a);
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // 盘面贴图：把墨线、楚河汉界、九宫斜线、炮位星标和木纹烘成一张大图
  // 映射：盘面尺寸 BW x BH（单位格），像素 W x H
  function boardFaceTextures(fieldPx) {
    var W = 2048, H = 2048 * (BH / BW) | 0;
    var ppu = W / BW; // 每单位像素
    var baseC = makeCanvas(W, H), ctx = baseC.getContext('2d');
    var bumpC = makeCanvas(W, H), bctx = bumpC.getContext('2d');

    // --- 木纹（枫木/榉木色） ---
    var n1 = valueNoise(101), n2 = valueNoise(207);
    var b0 = new THREE.Color(0xd8b57c), d0 = new THREE.Color(0xb98f52), l0 = new THREE.Color(0xecd6a8);
    var img = ctx.createImageData(W, H);
    var rnd = mulberry32(55);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var u = x / W, v = y / H;
        // 主纹沿 x 方向（横贯棋盘）
        var f = woodField(n1, n2, u * 1.0, v * 1.0, { ringScale: 1, warp: 1.2, freq: 3.0 });
        // 增加长条纤维感：沿 u 方向拉伸
        var fib = n2(u * 64 * 0.5, v * 64 * 5.0 + f.ring * 2) * 0.35;
        var t = Math.pow(f.ring, 1.5) * 0.66 + f.grain * 0.2 + fib * 0.3;
        var col = new THREE.Color();
        if (t < 0.5) col.copy(d0).lerp(b0, Math.max(0, Math.min(1, t * 2))); else col.copy(b0).lerp(l0, Math.max(0, Math.min(1, (t - 0.5) * 2)));
        // 细微斑驳
        var m = (n2(u * 20, v * 20) - 0.5) * 0.06 + (rnd() - 0.5) * 0.025;
        col.r = Math.max(0, Math.min(1, col.r + m)); col.g = Math.max(0, Math.min(1, col.g + m)); col.b = Math.max(0, Math.min(1, col.b + m));
        var i = (y * W + x) * 4;
        img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
        // 凹凸：木纹起伏
        var hv = Math.round(128 + (f.ring - 0.5) * 46 + (f.grain - 0.5) * 30);
        img.data[i + 3] = 255;
        bctx.fillStyle = 'rgb(' + hv + ',' + hv + ',' + hv + ')';
        // 逐像素 fillRect 太慢，改为写 ImageData
      }
    }
    ctx.putImageData(img, 0, 0);
    // bump：用较小分辨率生成
    var bw = 512, bh = 512 * (BH / BW) | 0;
    var bimg = bctx.createImageData(bw, bh);
    for (var by = 0; by < bh; by++) for (var bx = 0; bx < bw; bx++) {
      var bu = bx / bw, bv = by / bh;
      var bf = woodField(n1, n2, bu, bv, { ringScale: 1, warp: 1.2, freq: 3.0 });
      var hv2 = Math.round(128 + (bf.ring - 0.5) * 70 + (bf.grain - 0.5) * 40);
      var bi = (by * bw + bx) * 4;
      bimg.data[bi] = hv2; bimg.data[bi + 1] = hv2; bimg.data[bi + 2] = hv2; bimg.data[bi + 3] = 255;
    }
    var bumpSmall = makeCanvas(bw, bh);
    bumpSmall.getContext('2d').putImageData(bimg, 0, 0);

    // 贴图 v 轴向下、世界 +z 也向下（红方在 +z），故 gy 越大像素 y 越大；棋盘中心 (4, 4.5) 对应贴图中心
    function cx(gx) { return W / 2 + (gx - 4) * CELL * ppu; }
    function cy(gy) { return H / 2 + (gy - 4.5) * CELL * ppu; }

    // --- 线（用阴影制造凹刻效果） ---
    function strokeLine(x1, y1, x2, y2, w) {
      ctx.lineCap = 'round';
      // 亮边（右下高光）
      ctx.strokeStyle = 'rgba(255,240,205,0.55)';
      ctx.lineWidth = w + 1.6;
      ctx.beginPath(); ctx.moveTo(x1 + 1.3, y1 + 1.3); ctx.lineTo(x2 + 1.3, y2 + 1.3); ctx.stroke();
      // 主墨线
      ctx.strokeStyle = 'rgba(52,32,14,0.92)';
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    function lineAt(x1, y1, x2, y2, w) { strokeLine(cx(x1), cy(y1), cx(x2), cy(y2), w || 4.2); }

    // 凹槽 bump：画到 bump 画布（较小尺寸，用缩放坐标系）
    var bctx2 = bumpSmall.getContext('2d');
    bctx2.save();
    bctx2.scale(bw / W, bh / H);
    function bLine(x1, y1, x2, y2, w) {
      // 外圈亮（凸起感靠边缘）用模糊不好做，直接深色主线
      bctx2.strokeStyle = 'rgb(40,40,40)';
      bctx2.lineWidth = w * 1.3; bctx2.lineCap = 'round';
      bctx2.beginPath(); bctx2.moveTo(x1, y1); bctx2.lineTo(x2, y2); bctx2.stroke();
    }
    function bl(x1, y1, x2, y2, w) { bLine(cx(x1), cy(y1), cx(x2), cy(y2), w || 4.2); }

    var lw = 4.6;
    // 外框（双线）
    var x0 = 0, x1 = 8, y0 = 0, y1 = 9;
    function rect(xa, ya, xb, yb, w) {
      lineAt(xa, ya, xb, ya, w); lineAt(xb, ya, xb, yb, w); lineAt(xb, yb, xa, yb, w); lineAt(xa, yb, xa, ya, w);
      bl(xa, ya, xb, ya, w); bl(xb, ya, xb, yb, w); bl(xb, yb, xa, yb, w); bl(xa, yb, xa, ya, w);
    }
    rect(x0, y0, x1, y1, lw);
    // 内框细线
    var inset = 0.13;
    rect(x0 - inset, y0 - inset, x1 + inset, y1 + inset, lw * 0.62);

    // 纵线（1..7 路）：上下两段，中间楚河汉界断开
    for (var gx = 1; gx <= 7; gx++) {
      lineAt(gx, 0, gx, 4, lw); bl(gx, 0, gx, 4, lw);
      lineAt(gx, 5, gx, 9, lw); bl(gx, 5, gx, 9, lw);
    }
    // 横线（1..8）
    for (var gy = 1; gy <= 8; gy++) {
      lineAt(0, gy, 8, gy, lw); bl(0, gy, 8, gy, lw);
    }
    // 九宫斜线
    lineAt(3, 0, 5, 2, lw); lineAt(5, 0, 3, 2, lw);
    bl(3, 0, 5, 2, lw); bl(5, 0, 3, 2, lw);
    lineAt(3, 7, 5, 9, lw); lineAt(5, 7, 3, 9, lw);
    bl(3, 7, 5, 9, lw); bl(5, 7, 3, 9, lw);

    // 炮位 / 兵位 星标（小折角）
    var marks = [[1, 2], [7, 2], [1, 7], [7, 7],
      [0, 3], [2, 3], [4, 3], [6, 3], [8, 3],
      [0, 6], [2, 6], [4, 6], [6, 6], [8, 6]];
    var arm = 0.22, gap = 0.09;
    function markAt(mx, my) {
      var dirs = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (var d = 0; d < 4; d++) {
        var sx = mx + dirs[d][0] * gap, sy = my + dirs[d][1] * gap;
        if (sx < -0.01 || sx > 8.01) continue;
        var ex = sx + dirs[d][0] * arm, ey = sy + dirs[d][1] * arm;
        lineAt(sx, sy, sx, ey, 4.0); lineAt(sx, sy, ex, sy, 4.0);
        bl(sx, sy, sx, ey, 4.0); bl(sx, sy, ex, sy, 4.0);
      }
    }
    for (var mi = 0; mi < marks.length; mi++) markAt(marks[mi][0], marks[mi][1]);

    // --- 楚河汉界 ---
    var riverY = cy(4.5);
    function drawRiverText(text, x, size, rot, font, fill, emboss) {
      ctx.save();
      ctx.translate(x, riverY + 2);
      ctx.rotate(rot);
      ctx.font = '900 ' + size + 'px ' + font;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (emboss) {
        ctx.fillStyle = 'rgba(255,236,200,0.55)';
        ctx.fillText(text, 4, 5);
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    var kai = '"STKaiti","KaiTi","Kaiti SC","楷体",serif';
    var lh = (cx(8) - cx(0));
    // 四字横排、左右各居半盘：左「楚 河」正立（红方读）、右「漢 界」转 180°（黑方读），
    // 两侧朝向相反 —— 传统棋盘上两边各面向自己一方的写法
    drawRiverText('楚 河', cx(2), ppu * 0.86, 0, kai, 'rgba(46,26,10,0.9)', true);
    drawRiverText('漢 界', cx(6), ppu * 0.86, Math.PI, kai, 'rgba(46,26,10,0.9)', true);

    // 装饰：河两端的细云纹线
    ctx.save();
    ctx.strokeStyle = 'rgba(60,36,16,0.55)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (var side = 0; side < 2; side++) {
      var rx = side === 0 ? cx(0) + ppu * 0.45 : cx(8) - ppu * 0.45;
      for (var k = 0; k < 3; k++) {
        var yy = riverY - ppu * 0.18 + k * ppu * 0.18;
        ctx.beginPath();
        ctx.moveTo(rx, yy);
        ctx.bezierCurveTo(rx + (side === 0 ? 1 : -1) * ppu * 0.12, yy - ppu * 0.08, rx + (side === 0 ? 1 : -1) * ppu * 0.2, yy + ppu * 0.06, rx + (side === 0 ? 1 : -1) * ppu * 0.32, yy - ppu * 0.02);
        ctx.stroke();
      }
    }
    ctx.restore();

    bctx2.restore();
    return { color: baseC, bump: bumpSmall };
  }

  /* ================= 棋子贴图 ================= */
  // 顶面字样：米色/乌木底 + 阴刻圆圈 + 楷体字
  function pieceTopTexture(piece) {
    var S = 256;
    var c = makeCanvas(S, S), ctx = c.getContext('2d');
    var fc = makeCanvas(S, S), fctx = fc.getContext('2d');
    var red = piece >= 'A' && piece <= 'Z';
    var ch = root.XQ.CN_NAME[piece];

    // 红方：红木/仿象牙白底+朱红字；黑方：乌木深底+金/浅色字
    // 采用「红木浅色 = 黄杨木 + 朱红字」「黑方 = 紫檀 + 金字」的常见高级棋具配色
    var bg1, bg2, fg, ringCol;
    if (red) {
      bg1 = '#f3e2bf'; bg2 = '#dcbf8c'; fg = '#a32014'; ringCol = '#96200f';
    } else {
      bg1 = '#3a2a20'; bg2 = '#241811'; fg = '#e6c170'; ringCol = '#d8b05e';
    }
    var grd = ctx.createLinearGradient(0, 0, S, S);
    grd.addColorStop(0, bg1); grd.addColorStop(1, bg2);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, S, S);

    // 细木纹
    var rnd = mulberry32(red ? 31 : 47);
    for (var i = 0; i < 46; i++) {
      var yy = rnd() * S;
      ctx.strokeStyle = red ? 'rgba(120,80,40,' + (0.04 + rnd() * 0.06) + ')' : 'rgba(0,0,0,' + (0.08 + rnd() * 0.1) + ')';
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(S * 0.3, yy + rnd() * 6 - 3, S * 0.6, yy + rnd() * 6 - 3, S, yy + rnd() * 4 - 2);
      ctx.stroke();
    }
    // 圆形刻圈
    ctx.strokeStyle = ringCol; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.435, 0, Math.PI * 2); ctx.stroke();
    // 内细圈
    ctx.lineWidth = 2.2; ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.395, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;

    // 字样（带轻微浮雕：先暗影再亮字）
    var fontPx = ch === '帅' || ch === '将' ? 150 : 150;
    ctx.font = '900 ' + fontPx + 'px "STKaiti","KaiTi","Kaiti SC","DFKai-SB","楷体",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = red ? 'rgba(255,246,225,0.55)' : 'rgba(255,225,160,0.22)';
    ctx.fillText(ch, S / 2 + 2.5, S / 2 + 5);
    ctx.fillStyle = fg;
    ctx.fillText(ch, S / 2, S / 2 + 1);

    // 因为 Lathe 生成的顶面 UV 是极坐标，需要重映射：顶面纹理使用「平面投影」由着色器前在几何上处理
    // 这里额外输出一张用于顶盖的圆形平面投影（与极坐标无关，直接用平面 UV）
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  }

  // 侧壁贴图：竖向细纹 + 上下金线（用于车削侧壁）
  function pieceSideTexture(piece) {
    var W = 512, H = 64;
    var c = makeCanvas(W, H), ctx = c.getContext('2d');
    var red = piece >= 'A' && piece <= 'Z';
    var g = ctx.createLinearGradient(0, 0, 0, H);
    if (red) {
      g.addColorStop(0, '#7a4a20'); g.addColorStop(0.18, '#b07a3e'); g.addColorStop(0.5, '#c99553');
      g.addColorStop(0.82, '#a87038'); g.addColorStop(1, '#6b3f1b');
    } else {
      g.addColorStop(0, '#120b08'); g.addColorStop(0.18, '#3b281c'); g.addColorStop(0.5, '#553a29');
      g.addColorStop(0.82, '#33221a'); g.addColorStop(1, '#0e0906');
    }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var rnd = mulberry32(red ? 5 : 9);
    for (var i = 0; i < 120; i++) {
      var x = rnd() * W;
      ctx.fillStyle = red ? 'rgba(80,45,15,' + rnd() * 0.14 + ')' : 'rgba(0,0,0,' + rnd() * 0.22 + ')';
      ctx.fillRect(x, 0, 0.6 + rnd() * 1.6, H);
    }
    // 上沿装饰线
    ctx.fillStyle = red ? 'rgba(255,230,180,0.30)' : 'rgba(230,190,110,0.25)';
    ctx.fillRect(0, 6, W, 2.2);
    ctx.fillRect(0, H - 12, W, 1.6);
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  }

  // 棋子顶盖贴片：带透明圆角（平面 UV，直接映射贴图）
  function discTexture(piece) {
    // 使用与 pieceTopTexture 相同绘制，但生成带透明边界的圆片
    var S = 256;
    var c = makeCanvas(S, S), ctx = c.getContext('2d');
    var red = piece >= 'A' && piece <= 'Z';
    var ch = root.XQ.CN_NAME[piece];
    var bg1, bg2, fg, ringCol;
    if (red) { bg1 = '#f6e7c8'; bg2 = '#e0c390'; fg = '#a32014'; ringCol = '#96200f'; }
    else { bg1 = '#3d2c21'; bg2 = '#261a12'; fg = '#e8c476'; ringCol = '#d8b05e'; }
    var grd = ctx.createRadialGradient(S * 0.42, S * 0.38, S * 0.05, S / 2, S / 2, S * 0.52);
    grd.addColorStop(0, bg1); grd.addColorStop(1, bg2);
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.485, 0, Math.PI * 2); ctx.fill();
    // 木纹
    var rnd = mulberry32(red ? 31 : 47);
    ctx.save(); ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.482, 0, Math.PI * 2); ctx.clip();
    for (var i = 0; i < 50; i++) {
      var yy = rnd() * S;
      ctx.strokeStyle = red ? 'rgba(130,90,45,' + (0.05 + rnd() * 0.07) + ')' : 'rgba(0,0,0,' + (0.1 + rnd() * 0.12) + ')';
      ctx.lineWidth = 0.7 + rnd() * 1.6;
      ctx.beginPath(); ctx.moveTo(0, yy);
      ctx.bezierCurveTo(S * 0.3, yy + rnd() * 7 - 3, S * 0.6, yy + rnd() * 7 - 3, S, yy + rnd() * 5 - 2);
      ctx.stroke();
    }
    ctx.restore();
    // 外沿暗环
    ctx.strokeStyle = red ? 'rgba(110,70,30,0.55)' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.475, 0, Math.PI * 2); ctx.stroke();
    // 刻圈
    ctx.strokeStyle = ringCol; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.415, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2.4; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.372, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    // 字
    ctx.font = '900 148px "STKaiti","KaiTi","Kaiti SC","DFKai-SB","楷体",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = red ? 'rgba(255,248,230,0.6)' : 'rgba(255,228,170,0.25)';
    ctx.fillText(ch, S / 2 + 2.5, S / 2 + 5);
    ctx.fillStyle = fg;
    ctx.fillText(ch, S / 2, S / 2 + 1);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  }

  /* ================= 车削棋子几何 ================= */
  // 返回 { body: LatheGeometry, cap: BufferGeometry(顶面圆片) }
  var _pieceGeoCache = {};
  function pieceGeometries(radius, height) {
    var key = radius + ':' + height;
    if (_pieceGeoCache[key]) return _pieceGeoCache[key];
    // 轮廓点 (r, y) 自底向上：底略收、腰微鼓、顶面平、边缘圆润
    var R = radius, H = height;
    var pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(R * 0.86, 0),
      new THREE.Vector2(R * 0.935, 0.012 * H / 0.24),
      new THREE.Vector2(R * 0.975, 0.05 * H / 0.24),
      new THREE.Vector2(R, 0.10 * H / 0.24),
      new THREE.Vector2(R, 0.78 * H),
      new THREE.Vector2(R * 0.985, 0.88 * H),
      new THREE.Vector2(R * 0.95, 0.955 * H),
      new THREE.Vector2(R * 0.90, 0.995 * H),
      new THREE.Vector2(R * 0.855, H)
    ];
    var body = new THREE.LatheGeometry(pts, 72);
    body.computeVertexNormals();
    // 顶盖：极坐标细分的圆片（平面 UV 用于圆贴图）
    var cap = new THREE.CircleGeometry(R * 0.86, 64);
    cap.rotateX(-Math.PI / 2);
    cap.translate(0, H + 0.0008, 0);
    _pieceGeoCache[key] = { body: body, cap: cap };
    return _pieceGeoCache[key];
  }

  /* ================= 场景类 ================= */
  function Scene3D(canvas) {
    this.canvas = canvas;
    this.callbacks = {};
    this.pieces = {};           // id -> mesh group
    this.pieceMeta = {};        // id -> {piece, x, y}
    this.selected = null;       // {x,y}
    this.hintMoves = [];        // [{x,y,cap}]
    this.animating = false;
    this.animQueue = [];
    this.animToken = 0;
    this.clock = new THREE.Clock();
    this.time = 0;
    this.camMode = 'red';
    this.autoRotate = false;
    this._initRenderer();
    this._initScene();
    this._initLights();
    this._initBoard();
    this._initMarkers();
    this._initInput();
    this._loop();
  }

  Scene3D.prototype.on = function (ev, fn) { this.callbacks[ev] = fn; return this; };
  Scene3D.prototype.emit = function (ev, a, b) { if (this.callbacks[ev]) this.callbacks[ev](a, b); };

  Scene3D.prototype._initRenderer = function () {
    var r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.14;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  };

  Scene3D.prototype._initScene = function () {
    var scene = new THREE.Scene();
    this.scene = scene;

    // 背景：深墨绿到暖黑的柔光晕（玉白桌面居中，衬以幽暗背景更显石质温润）
    var bg = makeCanvas(64, 256), g = bg.getContext('2d');
    var lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0, '#0c1210');
    lg.addColorStop(0.45, '#1c2119');
    lg.addColorStop(1, '#090a08');
    g.fillStyle = lg; g.fillRect(0, 0, 64, 256);
    // 顶部中间略亮（像有柔光自上方落下）
    var rg = g.createRadialGradient(32, 70, 2, 32, 90, 130);
    rg.addColorStop(0, 'rgba(120,132,104,0.30)');
    rg.addColorStop(1, 'rgba(120,132,104,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 256);
    var bgTex = new THREE.CanvasTexture(bg);
    bgTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = bgTex;

    scene.fog = new THREE.FogExp2(0x10140f, 0.014);

    // 相机
    var cam = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    this.camera = cam;
    this.camTarget = new THREE.Vector3(0, 0, 0.2);
    this.camState = { theta: 0, phi: 0.86, dist: 16.6, target: new THREE.Vector3(0, 0, -0.55) };
    this.camGoal = { theta: 0, phi: 0.86, dist: 16.6, target: new THREE.Vector3(0, 0, -0.55) };

    // 程序化环境贴图：冷白天光穹顶 + 暖色柔光箱 + 一侧天蓝反光
    // （让抛光木面与汉白玉同时映出冷天光与暖灯光，接近日光下清漆木器的通透质感）
    try {
      var pmrem = new THREE.PMREMGenerator(this.renderer);
      var envScene = new THREE.Scene();
      // 穹顶：上半冷白（天光），下半暖灰褐（地面反弹光）
      var domeC = makeCanvas(64, 128), dg = domeC.getContext('2d');
      var dgr = dg.createLinearGradient(0, 0, 0, 128);
      dgr.addColorStop(0, '#dfeaf5');
      dgr.addColorStop(0.45, '#aebccb');
      dgr.addColorStop(0.62, '#6d6152');
      dgr.addColorStop(1, '#3a2e24');
      dg.fillStyle = dgr; dg.fillRect(0, 0, 64, 128);
      var domeTex = new THREE.CanvasTexture(domeC);
      domeTex.colorSpace = THREE.SRGBColorSpace;
      var domeGeo = new THREE.SphereGeometry(30, 32, 24);
      var domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide, toneMapped: false });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));
      // 柔光箱：主暖白大灯（左前上方）、天蓝补光（右后侧，像窗户透进的天光）、低位暖色反光
      var panels = [
        [0xfff6e6, 12, 0.4, 9, -3, 11, 3],
        [0x9cc6ff, 5, 8, 5.5, 9, 3, -7],
        [0xffd9a6, 4, 6, 5, -9, 2, -4],
        [0xffecd0, 7, 3, 1.6, 0, -10, 0]
      ];
      for (var i = 0; i < panels.length; i++) {
        var p = panels[i];
        var pm = new THREE.Mesh(new THREE.PlaneGeometry(p[2], p[3]), new THREE.MeshBasicMaterial({ color: p[0], toneMapped: false }));
        pm.position.set(p[4], p[5], p[6]);
        pm.lookAt(0, 0, 0);
        envScene.add(pm);
      }
      var envRT = pmrem.fromScene(envScene, 0.035);
      scene.environment = envRT.texture;
      this._pmrem = pmrem;
    } catch (e) { /* 环境贴图失败不影响主流程 */ }
  };

  Scene3D.prototype._initLights = function () {
    var scene = this.scene;
    // 半球环境光：天光偏冷白、地面反弹偏暖棕，让桌面上下两面自然衔接
    var hemi = new THREE.HemisphereLight(0xeaf1fb, 0x3a2a1c, 0.62);
    scene.add(hemi);

    // 主光：暖白日光（模拟左前上方窗光），投射柔和阴影
    var key = new THREE.DirectionalLight(0xfff1dc, 2.75);
    key.position.set(-6.5, 12, -4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1; key.shadow.camera.far = 48;
    // 阴影相机覆盖整张圆桌（半径 9.4）及其石墩，否则超出范围处会被误判为阴影
    key.shadow.camera.left = -13.5; key.shadow.camera.right = 13.5;
    key.shadow.camera.top = 13.5; key.shadow.camera.bottom = -13.5;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    scene.add(key);
    this.keyLight = key;

    // 辅光：天蓝补光（像右侧窗外的天光），压低阴影死黑并带来冷暖对比
    var fill = new THREE.DirectionalLight(0xa9c8ff, 0.78);
    fill.position.set(8, 6.5, 4.5);
    scene.add(fill);

    // 轮廓光：从红方后方低位打暖光，勾勒棋子侧缘与木框倒角
    var rim = new THREE.DirectionalLight(0xffc98a, 0.55);
    rim.position.set(2.5, 4, 10);
    scene.add(rim);

    // 棋盘上空一盏小点光：给棋子顶面一层柔和光泽，并让石桌中央略亮于四周
    var pt = new THREE.PointLight(0xfff0d8, 15, 20, 1.9);
    pt.position.set(0, 5.6, 1.2);
    scene.add(pt);

    // 顶部补光：从正上方打柔光，减少棋子侧面的死黑、增强顶面玉石的半透质感
    var top = new THREE.DirectionalLight(0xf2f7ff, 0.42);
    top.position.set(0.5, 14, 1.5);
    scene.add(top);
  };

  Scene3D.prototype._initBoard = function () {
    var scene = this.scene;
    var group = new THREE.Group();
    this.boardGroup = group;
    scene.add(group);

    // --- 盘面贴图（尺寸 BW x BH）---
    var faceTex = boardFaceTextures();
    var colorTex = toTexture(faceTex.color, { srgb: true, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
    var bumpTex = toTexture(faceTex.bump, { srgb: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
    bumpTex.colorSpace = THREE.NoColorSpace;

    // 盘面：哑光漫反射榉木——高粗糙度 + 几乎无清漆层，避免灯光下出现镜面反光
    var faceMat = new THREE.MeshStandardMaterial({
      map: colorTex, bumpMap: bumpTex, bumpScale: 0.7,
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.28
    });
    // 盘面：圆角矩形挤出（四角圆弧 + 上下沿圆边倒角），顶部单独铺盘面贴图
    var boardW = BW, boardD = BH;
    var bBT = 0.05, bBS = 0.05;              // 盘面上下沿倒角（高度 / 外扩）
    var bDepth = BOARD_T - bBT * 2;
    var bShape = roundedRect(boardW / 2, boardD / 2, 0.2, false);
    // 顶面 UV 按世界坐标线性铺满整张盘面贴图（格线与交点位置和旧版完全一致）
    var boardUV = {
      generateTopUV: function (g, verts, a, b, c) {
        function pt(i) { return new THREE.Vector2(verts[i * 3] / boardW + 0.5, verts[i * 3 + 1] / boardD + 0.5); }
        return [pt(a), pt(b), pt(c)];
      },
      generateSideWallUV: function (g, verts, a, b, c, d) { return sideWallUV(verts, a, b, c, d); }
    };
    // 侧面：深色胡桃木
    var sideC = woodStripTexture(77, 0x5a3520, 0x2e1a0f, 0x7c4d2c, 512);
    var sideTex = toTexture(sideC, { srgb: true });
    sideTex.repeat.set(0.156, 2.38);        // UV 已是世界单位：换算成与旧版相称的纹理密度
    var sideMat = new THREE.MeshPhysicalMaterial({ map: sideTex, roughness: 0.38, metalness: 0.0, envMapIntensity: 0.72, clearcoat: 0.3, clearcoatRoughness: 0.26 });
    var boardGeo = new THREE.ExtrudeGeometry(bShape, {
      depth: bDepth, bevelEnabled: true, bevelThickness: bBT, bevelSize: bBS,
      bevelSegments: 8, curveSegments: 14, UVGenerator: boardUV
    });
    boardGeo.rotateX(-Math.PI / 2);
    boardGeo.translate(0, TOP_Y - (bDepth + bBT), 0);   // 顶面落在 TOP_Y，底面落在 TOP_Y - BOARD_T
    var boardMesh = new THREE.Mesh(boardGeo, [faceMat, sideMat]);
    boardMesh.castShadow = true;
    boardMesh.receiveShadow = true;
    group.add(boardMesh);
    this.boardTop = boardMesh;

    // --- 外框：整圈圆角胡桃木框（一体挤出，四角圆弧收边，无拼接尖角） ---
    var frameW = 0.42;                      // 框条宽
    var fBottom = -0.40, fTop = 0.10;       // 框条底面、顶面高度
    var fBT = 0.055, fBS = 0.05;            // 框条上下沿倒角
    var fDepth = (fTop - fBottom) - fBT * 2;
    var totalW = boardW + frameW * 2 + 0.06, totalD = boardD + frameW * 2 + 0.06;
    var outW = totalW / 2 - fBS, outD = totalD / 2 - fBS;   // 顶面外轮廓半宽（倒角中段会再外扩 fBS）
    var inW = boardW / 2 + bBS - 0.012 + fBS, inD = boardD / 2 + bBS - 0.012 + fBS; // 顶面孔洞半宽
    var fShape = roundedRect(outW, outD, 0.32, false);
    fShape.holes.push(roundedRect(inW, inD, 0.16, true));
    var woodC = woodStripTexture(33, 0x6b3f24, 0x3a2113, 0x925a33, 512);
    var woodT = toTexture(woodC, { srgb: true });
    woodT.repeat.set(0.197, 2.38);
    var frameMat = new THREE.MeshPhysicalMaterial({ map: woodT, roughness: 0.32, metalness: 0.02, envMapIntensity: 0.86, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    // 框的 UV：顶面让木纹沿各自框条的长边走；侧壁/倒角沿周向展开
    var frameUV = {
      generateTopUV: function (g, verts, a, b, c) {
        function pt(i) {
          var x = verts[i * 3], y = verts[i * 3 + 1];
          // 距左右外沿更近 → 左右框条（木纹沿 shape.y / 世界 z）；否则上下框条（沿世界 x）
          return (outW - Math.abs(x) < outD - Math.abs(y)) ? new THREE.Vector2(y, x) : new THREE.Vector2(x, y);
        }
        return [pt(a), pt(b), pt(c)];
      },
      generateSideWallUV: function (g, verts, a, b, c, d) { return sideWallUV(verts, a, b, c, d); }
    };
    var frameGeo = new THREE.ExtrudeGeometry(fShape, {
      depth: fDepth, bevelEnabled: true, bevelThickness: fBT, bevelSize: fBS,
      bevelSegments: 8, curveSegments: 14, UVGenerator: frameUV
    });
    frameGeo.rotateX(-Math.PI / 2);
    frameGeo.translate(0, fBottom + fBT, 0);
    var frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    group.add(frameMesh);
    this.frameTopY = fTop;

    // 框面内沿的金属嵌线：细金环（跟随圆角转弯）
    var trimMat = new THREE.MeshStandardMaterial({ color: 0xe3bd74, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.5 });
    function addTrimRing(offIn, offOut, depth, bev) {
      var shape = roundedRect(inW + offOut, inD + offOut, 0.16 + offOut, false);
      shape.holes.push(roundedRect(inW + offIn, inD + offIn, 0.16 + offIn, true));
      var geo = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 14 });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, fTop - 0.004, 0);
      var m = new THREE.Mesh(geo, trimMat);
      m.castShadow = false; m.receiveShadow = true;
      group.add(m);
      return m;
    }
    addTrimRing(0.035, 0.075, 0.012, 0.005);

    // --- 圆桌：汉白玉石桌 ---
    // 与深色胡桃木框条形成明暗对比：温润白玉顶面 + 抛光倒圆边 + 鼓形石墩底座
    var TABLE_R = 9.4;              // 石桌半径（略大于棋盘外接圆 8.24，俯视和默认视角都能看见整圈圆沿）
    var stoneTopY = TOP_Y - BOARD_T; // 棋盘底面正好落在石桌面上
    var tableGroup = new THREE.Group();
    tableGroup.position.y = stoneTopY;
    scene.add(tableGroup);

    // 顶面：平面正投影贴图（大理石纹不随极坐标拉伸）
    var marbleTop = marbleTextures(1201, 1024);
    var mTopTex = toTexture(marbleTop.color, { srgb: true, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, anisotropy: 16 });
    var mTopBump = toTexture(marbleTop.bump, { srgb: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, anisotropy: 8 });
    var mTopMat = new THREE.MeshPhysicalMaterial({
      map: mTopTex, bumpMap: mTopBump, bumpScale: 0.22,
      color: 0xffffff, roughness: 0.34, metalness: 0.0, envMapIntensity: 0.42,
      clearcoat: 0.32, clearcoatRoughness: 0.2
    });

    var rimTube = 0.2;               // 倒圆边半径
    var topR = TABLE_R - rimTube;    // 顶面平面半径（与圆边相切）
    var topDisc = new THREE.Mesh(new THREE.CircleGeometry(topR, 128), mTopMat);
    topDisc.rotation.x = -Math.PI / 2;
    topDisc.receiveShadow = true;
    tableGroup.add(topDisc);
    this.tableTop = topDisc;

    // 侧壁与底座的侧光贴图（另一块石料切开的感觉，颜色略沉）
    var marbleSide = marbleTextures(1307, 512);
    var mSideTex = toTexture(marbleSide.color, { srgb: true, anisotropy: 8 });
    mSideTex.repeat.set(4, 1);
    var mSideMat = new THREE.MeshPhysicalMaterial({
      map: mSideTex, color: 0xece7dc, roughness: 0.3, metalness: 0.0, envMapIntensity: 0.55,
      clearcoat: 0.4, clearcoatRoughness: 0.2
    });

    // 台面厚度与鼓形石墩：用 LatheGeometry 一次车削出 圆边 → 侧壁 → 收腰 → 底座
    var prof = [];
    var i, ang, t;
    // 1) 上沿倒圆边（四分之一圆到赤道再到下沿）
    for (i = 0; i <= 10; i++) {
      ang = i / 10 * Math.PI;
      prof.push(new THREE.Vector2(topR + Math.sin(ang) * rimTube, Math.cos(ang) * rimTube));
    }
    // 2) 台沿直壁（略带一点鼓度）
    var slabH = 1.32;
    for (i = 1; i <= 12; i++) {
      t = i / 12;
      prof.push(new THREE.Vector2(topR + Math.sin(t * Math.PI) * 0.05, -rimTube - t * slabH));
    }
    // 3) 台面底沿倒圆边（小圆角）
    var uR = 0.14, yBase = -rimTube - slabH;
    for (i = 1; i <= 8; i++) {
      ang = i / 8 * Math.PI / 2;
      prof.push(new THREE.Vector2(topR - uR + Math.cos(ang) * uR, yBase - Math.sin(ang) * uR));
    }
    // 4) 底部内收 + 鼓形石墩（束腰）
    var underR = topR - uR;
    prof.push(new THREE.Vector2(underR * 0.82, yBase - uR - 0.22));
    prof.push(new THREE.Vector2(underR * 0.6, yBase - uR - 0.42));
    var pedTopY = yBase - uR - 0.42, pedH = 2.4, pedR = underR * 0.56;
    for (i = 0; i <= 16; i++) {
      t = i / 16;
      var bulge = Math.sin(t * Math.PI) * 0.34 + Math.sin(t * Math.PI * 2) * 0.05;
      prof.push(new THREE.Vector2(pedR + bulge, pedTopY - t * pedH));
    }
    // 5) 底座勾脚
    prof.push(new THREE.Vector2(pedR + 0.18, pedTopY - pedH - 0.14));
    prof.push(new THREE.Vector2(pedR + 0.2, pedTopY - pedH - 0.42));
    prof.push(new THREE.Vector2(0.01, pedTopY - pedH - 0.42));
    // 车削法线方向取决于剖面走向：反转为「由底到顶」，法线才朝外/朝上
    prof.reverse();

    var latheGeo = new THREE.LatheGeometry(prof, 128);
    var body = new THREE.Mesh(latheGeo, mSideMat);
    body.castShadow = false; body.receiveShadow = true;
    tableGroup.add(body);

    // 台面外圈一道细阴刻线（装饰线，略深于石色）
    var grooveMat = new THREE.MeshStandardMaterial({ color: 0x9c9485, roughness: 0.42, metalness: 0.0, envMapIntensity: 0.4, transparent: true, opacity: 0.75 });
    var groove = new THREE.Mesh(new THREE.RingGeometry(topR - 0.92, topR - 0.885, 128), grooveMat);
    groove.rotation.x = -Math.PI / 2;
    groove.position.y = 0.004;
    tableGroup.add(groove);
    var groove2 = new THREE.Mesh(new THREE.RingGeometry(topR - 0.62, topR - 0.605, 128), grooveMat.clone());
    groove2.material.opacity = 0.4;
    groove2.rotation.x = -Math.PI / 2;
    groove2.position.y = 0.004;
    tableGroup.add(groove2);

    this.table = tableGroup;

    // 棋盘在石桌上的接触阴影（贴合矩形的柔和暗晕）
    // 接触暗晕做窄做淡：只压住紧贴棋盘的 0.6 格，别把露出的白石一圈也染黑
    var sSide = 16.4;
    var sc = softBoxShadowCanvas(256, sSide, totalW / 2, totalD / 2, 0.5, 0.62, 0.42);
    var sTex = new THREE.CanvasTexture(sc);
    sTex.colorSpace = THREE.SRGBColorSpace;
    var shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(sSide, sSide),
      new THREE.MeshBasicMaterial({ map: sTex, transparent: true, depthWrite: false, toneMapped: false }));
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = stoneTopY + 0.006;
    shadowPlane.renderOrder = 2;
    scene.add(shadowPlane);
    this.tableShadow = shadowPlane;
  };

  Scene3D.prototype._initMarkers = function () {
    var g = new THREE.Group();
    this.markerGroup = g;
    this.scene.add(g);
  };

  /* ---------- 棋子外观 ---------- */
  Scene3D.prototype._makePieceObject = function (piece) {
    var red = piece >= 'A' && piece <= 'Z';
    var geo = pieceGeometries(PIECE_R, PIECE_H);
    var grp = new THREE.Group();

    // 侧壁材质：红方暖棕/象牙黄杨木（红字），黑方深紫檀（金字）
    var sideTex = pieceSideTexture(piece);
    sideTex.repeat.set(2, 1);
    var bodyMat;
    if (red) {
      bodyMat = new THREE.MeshPhysicalMaterial({
        map: sideTex, color: 0xffffff,
        roughness: 0.3, metalness: 0.0, envMapIntensity: 1.0,
        clearcoat: 0.45, clearcoatRoughness: 0.2
      });
    } else {
      bodyMat = new THREE.MeshPhysicalMaterial({
        map: sideTex, color: 0xffffff,
        roughness: 0.26, metalness: 0.05, envMapIntensity: 1.1,
        clearcoat: 0.5, clearcoatRoughness: 0.16
      });
    }
    var bodyMesh = new THREE.Mesh(geo.body, bodyMat);
    bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
    grp.add(bodyMesh);

    // 顶盖
    var capTex = discTexture(piece);
    var capMat;
    if (red) {
      capMat = new THREE.MeshPhysicalMaterial({ map: capTex, roughness: 0.38, metalness: 0.0, envMapIntensity: 0.8, clearcoat: 0.42, clearcoatRoughness: 0.22 });
    } else {
      capMat = new THREE.MeshPhysicalMaterial({ map: capTex, roughness: 0.3, metalness: 0.08, envMapIntensity: 1.1, clearcoat: 0.55, clearcoatRoughness: 0.16 });
    }
    var capMesh = new THREE.Mesh(geo.cap, capMat);
    capMesh.receiveShadow = true;
    grp.add(capMesh);

    // 底部封口
    var botMat = new THREE.MeshStandardMaterial({ color: red ? 0x5e3a1a : 0x120b07, roughness: 0.8 });
    var bot = new THREE.Mesh(new THREE.CircleGeometry(PIECE_R * 0.86, 32), botMat);
    bot.rotation.x = Math.PI / 2;
    bot.position.y = 0.001;
    grp.add(bot);

    grp.userData.piece = piece;
    grp.userData.bodyMat = bodyMat;
    grp.userData.capMat = capMat;
    return grp;
  };

  /* ---------- 棋子集合管理 ---------- */
  // 根据棋盘数组同步所有棋子（无动画版，用于重置/跳转）
  Scene3D.prototype.syncPieces = function (board, instant) {
    var scene = this.scene;
    if (instant) {
      // 瞬时同步会打断进行中的动画与排队任务
      this.animToken = (this.animToken || 0) + 1;
      this.animating = false;
      var q = this.animQueue; this.animQueue = [];
      for (var qi = 0; qi < q.length; qi++) { if (q[qi] && q[qi].cancel) q[qi].cancel(); }
    }
    var existing = this.pieces;
    var used = {};
    var idx = 0;
    for (var y = 0; y < 10; y++) for (var x = 0; x < 9; x++) {
      var p = board[y * 9 + x];
      if (!p) continue;
      idx++;
      var id = 'p' + idx;
      var key = id;
      if (!existing[key] || existing[key].userData.piece !== p) {
        if (existing[key]) scene.remove(existing[key]);
        var obj = this._makePieceObject(p);
        obj.userData.id = key;
        obj.userData.x = x; obj.userData.y = y;
        var pos = posOf(x, y);
        // 字样朝向当前视点（此后由渲染循环持续保持正立，不再做随机歪斜）
        obj.rotation.y = (this.camState && this.camState.theta) || 0;
        obj.position.set(pos.x, TOP_Y, pos.z);
        obj.scale.setScalar(1);
        scene.add(obj);
        existing[key] = obj;
      } else {
        var o = existing[key];
        var ps = posOf(x, y);
        if (instant) { o.position.set(ps.x, TOP_Y, ps.z); o.visible = true; o.scale.setScalar(1); }
        o.userData.x = x; o.userData.y = y;
      }
      used[key] = true;
    }
    // 移除多余
    for (var k in existing) {
      if (!used[k]) { scene.remove(existing[k]); delete existing[k]; }
    }
    this.pieceMeta = {};
    for (var kk in existing) this.pieceMeta[kk] = { piece: existing[kk].userData.piece, x: existing[kk].userData.x, y: existing[kk].userData.y };
  };

  Scene3D.prototype._findPieceAt = function (x, y, excludeId) {
    for (var id in this.pieces) {
      if (id === excludeId) continue;
      var o = this.pieces[id];
      if (o.visible && o.userData.x === x && o.userData.y === y) return o;
    }
    return null;
  };

  Scene3D.prototype._findPieceObj = function (piece, x, y) {
    for (var id in this.pieces) {
      var o = this.pieces[id];
      if (o.userData.piece === piece && o.userData.x === x && o.userData.y === y) return o;
    }
    return null;
  };

  /* ---------- 走子（带动画） ---------- */
  // move: {fx,fy,tx,ty,piece,cap}；opts: {duration, instant, onDone, captured: 被吃棋子编码}
  Scene3D.prototype.animateMove = function (move, opts) {
    opts = opts || {};
    var self = this;
    var fx = move.fx, fy = move.fy, tx = move.tx, ty = move.ty;
    var piece = move.piece;
    var dur = opts.duration || 0.46;
    var from = posOf(fx, fy), to = posOf(tx, ty);

    // 找到要移动的棋子对象
    var obj = null;
    if (opts.pieceId && this.pieces[opts.pieceId]) obj = this.pieces[opts.pieceId];
    if (!obj) obj = this._findPieceObj(piece, fx, fy);
    if (!obj) { this.syncPieces(opts.boardAfter, true); if (opts.onDone) opts.onDone(); return; }

    // 被吃的棋子（若目标点有）
    var capObj = null;
    var capPos = posOf(tx, ty);
    for (var id in this.pieces) {
      var o = this.pieces[id];
      if (o !== obj && o.visible && o.userData.x === tx && o.userData.y === ty) { capObj = o; break; }
    }

    if (opts.instant) {
      if (capObj) { this.scene.remove(capObj); delete this.pieces[capObj.userData.id]; }
      obj.position.set(to.x, TOP_Y, to.z);
      obj.userData.x = tx; obj.userData.y = ty;
      this._cleanupAfterMove(fx, fy, obj);
      if (opts.onDone) opts.onDone();
      return;
    }

    // 确保从起点位置开始（可能是“前/后”同兵种切换了对象，同步即可）
    obj.position.set(from.x, TOP_Y, from.z);
    var jumpH = (piece.toUpperCase() === 'N') ? 0.42 : (piece.toUpperCase() === 'B' || piece.toUpperCase() === 'A') ? 0.26 : 0.16;
    var capStartY = capObj ? capObj.position.y : 0;
    var capStartScale = 1;
    var t0 = performance.now();
    this.animating = true;
    this.animToken = (this.animToken || 0) + 1;
    var token = this.animToken;
    var capRemoved = false;

    function step() {
      var now = performance.now();
      var t = Math.min(1, (now - t0) / (dur * 1000));
      var e = t * t * (3 - 2 * t);          // smoothstep 水平
      var arc = Math.sin(Math.PI * t);      // 抛物线抬升
      obj.position.x = from.x + (to.x - from.x) * e;
      obj.position.z = from.z + (to.z - from.z) * e;
      obj.position.y = TOP_Y + jumpH * arc + (t > 0.65 ? 0.18 * (1 - Math.pow((t - 0.65) / 0.35, 2)) * 0.0 : 0);
      // 轻微倾斜翻滚感
      obj.rotation.x = Math.sin(Math.PI * t) * 0.0;
      obj.rotation.z = -Math.sin(Math.PI * t) * 0.06;
      if (capObj) {
        // 被吃子：被碰后缩小淡出
        if (t > 0.55) {
          var ct = (t - 0.55) / 0.45;
          var s = Math.max(0.001, 1 - ct * ct);
          capObj.scale.setScalar(s);
          capObj.position.y = TOP_Y - 0.1 * ct;
        }
      }
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        if (self.animToken !== token) {
          // 已被瞬时同步打断：不触碰场景，只通知调用方（cancelled）
          if (opts.onDone) opts.onDone('cancelled');
          return;
        }
        obj.position.set(to.x, TOP_Y, to.z);
        obj.rotation.z = 0;
        obj.userData.x = tx; obj.userData.y = ty;
        if (capObj) { self.scene.remove(capObj); delete self.pieces[capObj.userData.id]; }
        self.animating = false;
        self._cleanupAfterMove(fx, fy, obj, tx, ty);
        if (opts.onDone) opts.onDone();
        self._flushQueue();
      }
    }
    requestAnimationFrame(step);
  };

  Scene3D.prototype._cleanupAfterMove = function (fx, fy, movedObj, tx, ty) {
    // 同一格只保留一个（防止对象错位重复）
    if (tx !== undefined) {
      for (var id in this.pieces) {
        var o = this.pieces[id];
        if (o !== movedObj && o.userData.x === tx && o.userData.y === ty) {
          this.scene.remove(o); delete this.pieces[id];
        }
      }
    }
  };

  Scene3D.prototype._flushQueue = function () {
    if (this.animating || !this.animQueue.length) return;
    var job = this.animQueue.shift();
    if (typeof job === 'function') job(); else job.run();
  };

  // 队列化的走子：返回 Promise
  Scene3D.prototype.queueMove = function (move, opts) {
    var self = this;
    return new Promise(function (resolve) {
      var done = function (status) { if (opts && opts.onDone) opts.onDone(status); resolve(status); };
      var run = function () {
        self.animateMove(move, Object.assign({}, opts, { onDone: done }));
      };
      if (self.animating) self.animQueue.push({ run: run, cancel: function () { done('cancelled'); } });
      else run();
    });
  };

  // 悔棋/回退：把一枚棋子从 (tx,ty) 移回 (fx,fy)，若被吃则恢复（同步重建最简单）
  Scene3D.prototype.rollback = function (boardBefore) {
    // 清掉所有并重建（简单可靠），并保留微小位置
    for (var id in this.pieces) { this.scene.remove(this.pieces[id]); delete this.pieces[id]; }
    this.syncPieces(boardBefore, true);
  };

  /* ---------- 选择与提示标记 ---------- */
  Scene3D.prototype.clearMarkers = function () {
    while (this.markerGroup.children.length) {
      var c = this.markerGroup.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
  };

  Scene3D.prototype.setSelection = function (sel, moves) {
    this.selected = sel || null;
    this.hintMoves = moves || [];
    this.clearMarkers();
    var g = this.markerGroup;
    // 选中光环
    if (sel) {
      var p = posOf(sel.x, sel.y);
      var ring = new THREE.Mesh(new THREE.RingGeometry(PIECE_R * 1.02, PIECE_R * 1.16, 48),
        new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, TOP_Y + 0.012, p.z);
      g.add(ring);
      this._selRing = ring;
    } else this._selRing = null;
    // 可走点
    for (var i = 0; i < this.hintMoves.length; i++) {
      var m = this.hintMoves[i];
      var q = posOf(m.x, m.y);
      if (m.cap) {
        var r = new THREE.Mesh(new THREE.RingGeometry(PIECE_R * 1.0, PIECE_R * 1.14, 40),
          new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
        r.rotation.x = -Math.PI / 2;
        r.position.set(q.x, TOP_Y + 0.014, q.z);
        g.add(r);
      } else {
        var d = new THREE.Mesh(new THREE.CircleGeometry(0.115, 24),
          new THREE.MeshBasicMaterial({ color: 0x35d07f, transparent: true, opacity: 0.88, depthWrite: false }));
        d.rotation.x = -Math.PI / 2;
        d.position.set(q.x, TOP_Y + 0.014, q.z);
        g.add(d);
      }
    }
  };

  // 高亮上一步（起点、终点小方框）
  Scene3D.prototype.setLastMove = function (last) {
    if (this._lastGroup) { this.scene.remove(this._lastGroup); this._lastGroup.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    if (!last) { this._lastGroup = null; return; }
    var g = new THREE.Group();
    var mat = new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: 0.85, depthWrite: false });
    var pts = [[last.fx, last.fy], [last.tx, last.ty]];
    for (var i = 0; i < 2; i++) {
      var p = posOf(pts[i][0], pts[i][1]);
      var b = new THREE.Mesh(new THREE.RingGeometry(PIECE_R * 1.08, PIECE_R * 1.16, 4, 1, Math.PI / 4), mat);
      b.rotation.x = -Math.PI / 2;
      b.position.set(p.x, TOP_Y + 0.01, p.z);
      g.add(b);
    }
    this.scene.add(g);
    this._lastGroup = g;
  };

  // 教练提示箭头（目标点高亮圈）
  Scene3D.prototype.setHint = function (hint) {
    if (this._hintGroup) { this.scene.remove(this._hintGroup); this._hintGroup.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    if (!hint) { this._hintGroup = null; return; }
    var g = new THREE.Group();
    var mat = new THREE.MeshBasicMaterial({ color: 0x4fd6ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
    var p = posOf(hint.fx, hint.fy), q = posOf(hint.tx, hint.ty);
    var r1 = new THREE.Mesh(new THREE.RingGeometry(PIECE_R * 1.0, PIECE_R * 1.16, 48), mat);
    r1.rotation.x = -Math.PI / 2; r1.position.set(p.x, TOP_Y + 0.018, p.z); g.add(r1);
    var r2 = new THREE.Mesh(new THREE.RingGeometry(PIECE_R * 0.2, PIECE_R * 0.5, 48), mat);
    r2.rotation.x = -Math.PI / 2; r2.position.set(q.x, TOP_Y + 0.018, q.z); g.add(r2);
    // 连线
    var dx = q.x - p.x, dz = q.z - p.z, len = Math.sqrt(dx * dx + dz * dz);
    var bar = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.09), mat);
    bar.rotation.x = -Math.PI / 2;
    bar.rotation.z = -Math.atan2(dz, dx);
    bar.position.set((p.x + q.x) / 2, TOP_Y + 0.016, (p.z + q.z) / 2);
    g.add(bar);
    this.scene.add(g);
    this._hintGroup = g;
  };

  /* ---------- 输入：点击拾取 + 拖拽旋转 ---------- */
  Scene3D.prototype._initInput = function () {
    var self = this;
    var el = this.canvas;
    var dragging = false, moved = false, startX = 0, startY = 0, lastX = 0, lastY = 0, btn = 0;
    var pinchDist = 0;

    function pointerPos(e) {
      var r = el.getBoundingClientRect();
      var cx = e.touches ? e.touches[0].clientX : e.clientX;
      var cy = e.touches ? e.touches[0].clientY : e.clientY;
      return { x: (cx - r.left) / r.width * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1, px: cx - r.left, py: cy - r.top };
    }

    function pick(pp) {
      self.pointer.set(pp.x, pp.y);
      self.raycaster.setFromCamera(self.pointer, self.camera);
      var hits = self.raycaster.intersectObjects(self.piecesList(), false);
      // 选最近（y 最高优先由几何决定）
      if (hits.length) {
        var o = hits[0].object;
        while (o && !o.userData.id) o = o.parent;
        if (o) return { type: 'piece', id: o.userData.id, piece: o.userData.piece, x: o.userData.x, y: o.userData.y, point: hits[0].point };
      }
      // 盘面
      var hitB = self.raycaster.intersectObject(self.boardTop, false);
      if (hitB.length) {
        var pt = hitB[0].point;
        var gx = Math.round(pt.x / CELL + 4), gy = Math.round(pt.z / CELL + 4.5);
        if (gx >= 0 && gx <= 8 && gy >= 0 && gy <= 9) {
          // 限定在棋盘线范围内点击容差
          var c = posOf(gx, gy);
          var d = Math.hypot(pt.x - c.x, pt.z - c.z);
          if (d < CELL * 0.56) return { type: 'board', x: gx, y: gy, point: pt };
        }
      }
      return null;
    }

    this.piecesList = function () {
      var arr = [];
      for (var id in self.pieces) arr.push(self.pieces[id].children[0], self.pieces[id].children[1]);
      return arr;
    };

    el.addEventListener('pointerdown', function (e) {
      if (e.button === 2) return;
      dragging = true; moved = false; btn = e.button;
      startX = lastX = e.clientX; startY = lastY = e.clientY;
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      // 悬停指针
      if (!dragging) {
        var pp = pointerPos(e);
        var hit = pick(pp);
        el.style.cursor = (hit && hit.type === 'piece') ? 'pointer' : 'default';
        return;
      }
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 5) moved = true;
      if (moved) {
        // 旋转：theta 绕 Y 轴，phi 限制在天顶与水平之间
        self.camGoal.theta -= dx * 0.0055;
        self.camGoal.phi = Math.max(0.22, Math.min(1.42, self.camGoal.phi - dy * 0.0042));
        self.camState.theta = self.camGoal.theta;
        self.camState.phi = self.camGoal.phi;
      }
    });
    function up(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        var pp = pointerPos(e.changedTouches ? { clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY, touches: e.changedTouches } : e);
        var hit = pick(pp);
        if (hit) self.emit('pick', hit);
      }
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', function () { dragging = false; });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.camGoal.dist = Math.max(8.5, Math.min(24, self.camGoal.dist + e.deltaY * 0.012));
    }, { passive: false });
    // 双指缩放
    el.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2) {
        var d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        if (pinchDist) self.camGoal.dist = Math.max(8.5, Math.min(24, self.camGoal.dist * (pinchDist / d)));
        pinchDist = d;
      }
    }, { passive: true });
    el.addEventListener('touchend', function () { pinchDist = 0; });
  };

  /* ---------- 相机预设 ---------- */
  // 世界坐标 → 客户端像素坐标（调试/自动化点击用）
  Scene3D.prototype.screenOfCell = function (x, y) {
    var p = posOf(x, y);
    var v = new THREE.Vector3(p.x, TOP_Y + PIECE_H * 0.9, p.z);
    v.project(this.camera);
    var r = this.canvas.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  };
  Scene3D.prototype._viewTheta = function (side) {
    // 红方视角 theta = 0（相机在 +z 一侧，向下俯视，棋盘 9..0 行从近到远）
    // 黑方视角 theta = PI（相机绕到 -z 一侧）
    // 取与当前角度最近的等价角，避免大圈旋转
    var cur = this.camGoal.theta;
    var base = side === 'black' ? Math.PI : 0;
    var k = Math.round((cur - base) / (Math.PI * 2));
    return base + k * Math.PI * 2;
  };

  Scene3D.prototype.setView = function (mode, instant) {
    var prevHoriz = (this.camMode === 'black') ? 'black' : 'red';
    this.camMode = mode;
    var g = this.camGoal;
    if (mode === 'red' || mode === 'black') {
      g.theta = this._viewTheta(mode);
      g.phi = 0.86; g.dist = 16.6;
      // 目标点略向棋盘远端偏移，给底部工具条留出空间
      g.target.set(0, 0, mode === 'black' ? 0.55 : -0.55);
    } else if (mode === 'top') {
      g.theta = this._viewTheta(prevHoriz);
      g.phi = 0.14; g.dist = 17.4;
      // 俯视时屏幕上方会被 UI 占据，目标点略向棋盘远端偏移，使棋盘落在空白区中央
      g.target.set(0, 0, 0.5);
    } else if (mode === 'close') {
      g.theta = this._viewTheta(prevHoriz);
      g.phi = 0.88; g.dist = 16.0;
      g.target.set(0, 0, 1.55);
    }
    if (instant) { this.camState.theta = g.theta; this.camState.phi = g.phi; this.camState.dist = g.dist; this.camState.target.copy(g.target); }
  };

  Scene3D.prototype.resetView = function () { this.setView('red'); };

  /* ---------- 尺寸自适应 ---------- */
  Scene3D.prototype.resize = function () {
    var el = this.canvas.parentElement || this.canvas;
    var w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 窄屏时拉远相机以完整展示棋盘
    var baseDist = 16.6;
    if (w / h < 1.35) baseDist = 16.6 * Math.min(1.75, 1.35 / (w / h) * 0.92 + 0.12);
    this.baseDist = baseDist;
    this.camera.updateProjectionMatrix();
  };

  /* ---------- 渲染循环 ---------- */
  Scene3D.prototype._loop = function () {
    var self = this;
    var frame = 0;
    function tick() {
      requestAnimationFrame(tick);
      var dt = Math.min(0.05, self.clock.getDelta());
      self.time += dt;
      var cs = self.camState, cg = self.camGoal;
      var k = 1 - Math.pow(0.001, dt); // 平滑
      k = Math.min(1, k * 1.6);
      cs.theta += (cg.theta - cs.theta) * Math.min(1, k * 1.3);
      cs.phi += (cg.phi - cs.phi) * k;
      cs.dist += (cg.dist - cs.dist) * k;
      cs.target.lerp(cg.target, k);
      // 距基准距离的缩放（窄屏拉远）
      var dist = cs.dist * ((self.baseDist || 16.6) / 16.6);
      var cam = self.camera;
      var sp = Math.sin(cs.phi), cp = Math.cos(cs.phi);
      cam.position.set(cs.target.x + dist * sp * Math.sin(cs.theta), cs.target.y + dist * cp, cs.target.z + dist * sp * Math.cos(cs.theta));
      cam.lookAt(cs.target);

      // 棋子字样跟随当前视点：绕 Y 轴与相机同步转正，永远正对观者（任意视角/拖拽后都不倒、不歪）
      // 相机 theta 本身已按帧平滑，棋子直接对齐它，字样相对屏幕保持不动
      var faceY = cs.theta;
      for (var pid in self.pieces) {
        self.pieces[pid].rotation.y = faceY;
      }

      // 选中环 / 提示点呼吸动画
      self.time2 = self.time;
      if (self._selRing) {
        var s = 1 + Math.sin(self.time * 4.2) * 0.045;
        self._selRing.scale.set(s, s, s);
        self._selRing.material.opacity = 0.75 + Math.sin(self.time * 4.2) * 0.2;
      }
      if (self.markerGroup) {
        for (var i = 0; i < self.markerGroup.children.length; i++) {
          var c = self.markerGroup.children[i];
          if (c.geometry && c.geometry.type === 'CircleGeometry') {
            // 呼吸
          }
        }
      }
      // 悬停/选中棋子微微抬起
      if (self.selected) {
        var selObj = self._findPieceAt(self.selected.x, self.selected.y);
        for (var id in self.pieces) {
          var o = self.pieces[id];
          if (!self.animating) {
            var targetY = TOP_Y + (o === selObj ? 0.14 : 0);
            o.position.y += (targetY - o.position.y) * Math.min(1, dt * 12);
          }
        }
      } else if (!self.animating) {
        for (var id2 in self.pieces) {
          var o2 = self.pieces[id2];
          if (o2.position.y > TOP_Y + 0.001) o2.position.y += (TOP_Y - o2.position.y) * Math.min(1, dt * 12);
          if (o2.position.y < TOP_Y) o2.position.y = TOP_Y;
        }
      }
      self.renderer.render(self.scene, self.camera);
    }
    tick();
  };

  root.Scene3D = Scene3D;
})(typeof window !== 'undefined' ? window : globalThis);
