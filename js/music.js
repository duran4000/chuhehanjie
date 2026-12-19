/*
 * 楚河汉界 · 背景声音（BGM）
 * 纯 Web Audio 程序化合成，不依赖任何外部音频文件，内置两种可切换的曲目：
 *   1) 古筝（zheng）：古筝 / 古琴式拨弦（谐波叠加 + 软起音，圆润不炸） + 箫 + 合声铺底，
 *       D 宫五声音阶（D E F# A B），慢板 56 BPM，24 小节循环约 103 秒。
 *   2) 敲磬（qing）：清亮空灵的铜磬声——高次非谐分音给足"金属光"（敲下瞬间亮、随后快速收掉），
 *      成对失谐分音产生缓慢拍频"晃"声；软槌缓入起音（不刺耳），基音余韵 10 秒级 + 10 秒长混响延绵不绝；
 *      另铺 D2/A2/D3 低音长音做底色，每 4~5 拍一击，绵密不断；音域 D4~D5（偶尔落回 D3），约 69 秒一循环。
 * 所有输出再经过一级总线低通（古筝 4.6kHz / 敲磬 7.5kHz），温润不刺耳；默认音量 10%。
 */
(function (root) {
  'use strict';

  var BPM = 56, BEAT = 60 / BPM;
  var LOOP_BEATS = 96;                 // 古筝：24 小节 × 4 拍
  var QING_BEATS = 64;                 // 敲磬：64 拍 ≈ 68.6 秒
  var BASE_MIDI = 62;                  // D4 记为 0 度
  var PENTA = [0, 2, 4, 7, 9];
  function degToMidi(deg) {
    var o = Math.floor(deg / 5), r = deg - o * 5;
    return BASE_MIDI + 12 * o + PENTA[r];
  }
  function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  /* ================= 曲谱（拍为单位，deg 为相对 D4 的五声音阶级数） ================= */
  // 主旋律：[拍, 度数, 时值, 力度]   A(1-8 小节) B(9-16) A'(17-24)
  var MEL = [
    // A
    [0, 0, 2, 0.95], [2, 2, 1, 0.8], [3, 3, 1, 0.85],
    [4, 2, 2, 0.9], [6, 1, 1, 0.78], [7, 0, 1, 0.8],
    [8, -1, 1, 0.8], [9, 0, 1, 0.85], [10, 2, 1, 0.9], [11, 4, 1, 0.92],
    [12, 3, 3, 0.95], [14.5, 2, 0.5, 0.5],
    [16, 5, 2, 0.98], [18, 4, 1, 0.84], [19, 3, 1, 0.86],
    [20, 2, 2, 0.9], [22, 3, 1, 0.85], [23, 2, 1, 0.82],
    [24, 1, 1, 0.82], [25, 2, 1, 0.88], [26, 0, 2, 0.9],
    [28, -1, 2, 0.84], [30.5, 2, 0.5, 0.52],
    // B
    [32, 5, 1, 0.95], [33, 4, 0.5, 0.78], [33.5, 5, 0.5, 0.8], [34, 6, 1, 0.95], [35, 5, 1, 0.88],
    [36, 4, 1.5, 0.94], [37.5, 3, 0.5, 0.78], [38, 2, 1, 0.86], [39, 3, 1, 0.88],
    [40, 4, 1, 0.9], [41, 3, 1, 0.84], [42, 2, 1, 0.86], [43, 1, 1, 0.82],
    [44, 2, 2, 0.92], [46, 0, 1, 0.84], [47, 1, 1, 0.85],
    [48, 5, 1, 0.94], [49, 6, 1, 0.95], [50, 7, 1.5, 1.0], [51.5, 6, 0.5, 0.84],
    [52, 5, 2, 0.94], [54, 4, 1, 0.86], [55, 5, 1, 0.88],
    [56, 3, 1, 0.88], [57, 4, 1, 0.9], [58, 3, 0.5, 0.8], [58.5, 2, 0.5, 0.78], [59, 1, 1, 0.82],
    [60, 0, 3, 0.95], [62.5, 2, 0.5, 0.48],
    // A'
    [64, 0, 1, 0.9], [65, 1, 1, 0.84], [66, 2, 1, 0.88], [67, 3, 1, 0.9],
    [68, 5, 2, 0.96], [70, 3, 1, 0.84], [71, 2, 1, 0.82],
    [72, 1, 1, 0.82], [73, 2, 1, 0.86], [74, 1, 1, 0.82], [75, -1, 1, 0.8],
    [76, 0, 2, 0.92], [78, -1, 1, 0.8], [79, -2, 1, 0.78],
    [80, 0, 1, 0.86], [81, 3, 1, 0.9], [82, 2, 1, 0.86], [83, 1, 1, 0.82],
    [84, 0, 1.5, 0.9], [85.5, -1, 0.5, 0.76], [86, 0, 2, 0.9],
    [88, 2, 1, 0.86], [89, 3, 1, 0.88], [90, 2, 1, 0.84], [91, 1, 1, 0.8],
    [92, 0, 3.2, 0.92], [95, 0, 1, 0.5]
  ];
  // 箫声长音：[拍, 度数, 时值, 力度]
  var FLUTE = [
    [30.1, 6, 1.5, 0.42],
    [46.4, 6, 1.4, 0.36],
    [61.6, 7, 2.0, 0.42],
    [77.0, 4, 2.2, 0.36],
    [94.6, 5, 1.4, 0.4]
  ];
  // 合声铺底：[拍, 时值, [midi...], 力度]
  var PADS = [
    [0, 18.5, [38, 45, 50], 0.5],
    [16, 18.5, [38, 50, 57], 0.5],
    [32, 18.5, [47, 54, 57], 0.52],
    [48, 18.5, [45, 52, 57], 0.5],
    [64, 18.5, [38, 54, 57], 0.5],
    [80, 21, [38, 45, 50], 0.5]
  ];

  // 敲磬：[拍, MIDI 音高, 力度]  音域上移到 D4 为主：D4(62) 主磬，A4(69) 应答，E4(64)/F#4(66)/D5(74) 轻点，
  // 偶尔落回 D3(50) 垫底；多取五度、八度这些"空"的音程。每 4~5 拍一击（约 4.3~5.4 秒），余音互相叠着走
  var QING = [
    [0, 62, 0.86], [5, 69, 0.6], [10, 62, 0.74], [15, 64, 0.7], [20, 69, 0.64],
    [25, 50, 0.72], [30, 66, 0.6], [35, 69, 0.62], [40, 74, 0.56], [45, 62, 0.76],
    [49, 69, 0.56], [54, 64, 0.6], [59, 62, 0.64], [62, 69, 0.52]
  ];
  // 低音底铺：[拍, 时值, [midi...], 力度]  持续的低音长音给磬声垫一层"绵密"的底：
  // D2(38) 基座 + A1(33) 极低衬底 + A2(45) 五度 + D3(50) 八度，四声部叠成厚密的和声毯，
  // 每段 21 拍、相邻两段交叠 5 拍（约 5.4 秒）慢起慢收，循环处也连成一片不断
  var QING_DRONE = [
    [0, 21, [33, 38, 45, 50], 0.95],
    [16, 21, [38, 45, 50, 57], 0.9],
    [32, 21, [33, 38, 45, 50], 0.95],
    [48, 21, [38, 45, 50, 57], 0.9]
  ];

  var EV = (function () {
    var ev = [];
    MEL.forEach(function (m) { ev.push({ t: m[0], type: 'pluck', deg: m[1], dur: m[2], vel: m[3] || 0.85 }); });
    FLUTE.forEach(function (f) { ev.push({ t: f[0], type: 'flute', deg: f[1], dur: f[2], vel: f[3] || 0.4 }); });
    PADS.forEach(function (p) { ev.push({ t: p[0], type: 'pad', midis: p[2], dur: p[1], vel: p[3] || 0.5 }); });
    ev.sort(function (a, b) { return a.t - b.t; });
    return ev;
  })();
  var EVQ = (function () {
    var ev = QING.map(function (q) { return { t: q[0], type: 'qing', midi: q[1], vel: q[2] }; });
    QING_DRONE.forEach(function (d) { ev.push({ t: d[0], type: 'drone', midis: d[2], dur: d[1], vel: d[3] || 0.9 }); });
    ev.sort(function (a, b) { return a.t - b.t; });
    return ev;
  })();

  var STYLES = {
    zheng: { label: '古筝', events: EV, beats: LOOP_BEATS },
    qing: { label: '敲磬', events: EVQ, beats: QING_BEATS }
  };
  var STYLE_ORDER = ['zheng', 'qing'];

  /* ================= 基础合成 ================= */
  function makeNoise(ctx, seconds) {
    var len = Math.floor(ctx.sampleRate * seconds);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0), s = 20261219;
    for (var i = 0; i < len; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      d[i] = s / 2147483648 - 1;
    }
    return buf;
  }

  // 混响脉冲：指数衰减的低通噪声，左右声道去相关；bright 越大高频保留越多（0.42 偏暖，0.8 偏亮）
  function makeIR(ctx, seconds, decay, bright) {
    var sr = ctx.sampleRate, len = Math.floor(sr * seconds);
    var buf = ctx.createBuffer(2, len, sr);
    var k = bright == null ? 0.42 : bright;
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), s = 9871 + ch * 7919, lp = 0;
      for (var i = 0; i < len; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        var n = s / 2147483648 - 1;
        var t = i / len;
        var env = Math.pow(1 - t, decay) * Math.min(1, t * 60);
        lp += k * (n - lp);
        d[i] = lp * env;
      }
    }
    return buf;
  }

  // 古筝/古琴式拨弦：用「谐波叠加 + 软起音」逐样本合成（结果缓存成 AudioBuffer，运行时直接播放）
  //   - 旧版 Karplus-Strong 是噪声激励 + 极短的冲击起音（0.1ms 内到峰值），听起来又尖又炸
  //   - 现在每个泛音单独塑形：起音时间随泛音升高而变长、衰减随泛音升高而变快 → 声音是"圆"的而不是"尖"的
  //   - 高次泛音（>2.2kHz）快速滚降，只保留一点点"指甲擦弦"的味道，主能量全在 1.5kHz 以下
  //   - 主音软起音 10~12ms，起音最前端再压 3ms 余弦窗，绝不炸耳
  function pluckBuffer(ctx, freq, dur, bright) {
    var sr = ctx.sampleRate;
    var len = Math.max(1, Math.floor(sr * dur));
    var buf = ctx.createBuffer(1, len, sr);
    var out = buf.getChannelData(0);
    var tau0 = Math.min(3.4, 1.45 * Math.pow(180 / freq, 0.42));
    var s = (Math.floor(freq * 97) * 2654435761) >>> 0 || 12345;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; }
    var headA = 0.010 + 0.004 * bright;    // 主音软起音（秒）：10~12ms 缓入，圆润不炸
    var qf = 0.0045;                        // 高次泛音的品质因子：越高越"软"，起得慢、衰得快
    var H = 14;
    var phz = [];
    for (var h = 0; h < H; h++) phz.push(1 + (rnd() - 0.5) * 0.1);
    var pk = 0;
    for (var h = 1; h <= H; h++) {
      var fh = freq * h;
      if (fh > 5200) break;
      // 谐波幅度：1/h^p 衰减（p 由 bright 微调），且 >2.2kHz 后快速滚降
      var p = 1.46 - 0.4 * bright;
      var amp = 1 / Math.pow(h, p);
      // 2 次泛音略强一点，带出"木"的暖
      if (h === 2) amp *= 1.12;
      if (fh > 2600) amp *= Math.exp(-(fh - 2600) / 1500);
      if (amp < 0.0025) break;
      // 每个泛音自己的衰减常数：高次泛音衰得快（弦振：高频泛音能量集中在起音瞬间）
      var tau = tau0 / Math.pow(h, 0.92);
      var att = Math.sqrt(headA * headA + qf * qf * (h - 1) * (h - 1) * 0.35);  // 泛音越高，起音越"软"
      var w = 2 * Math.PI * fh / sr;
      var cw = Math.cos(w), sw = Math.sin(w);
      var ph = phz[h - 1];
      var sn = Math.sin(ph), cs = Math.cos(ph);
      var dec = Math.exp(-1 / (tau * sr));
      var attK = Math.exp(-1 / (att * sr));
      var decV = 1, attV = 1, a = amp;
      for (var n = 0; n < len; n++) {
        var v = a * sn * (1 - attV) * decV;
        out[n] += v;
        var ns = sn * cw + cs * sw; cs = cs * cw - sn * sw; sn = ns;
        decV *= dec; attV *= attK;
      }
    }
    var n2;
    for (n2 = 0; n2 < len; n2++) { var av = out[n2] < 0 ? -out[n2] : out[n2]; if (av > pk) pk = av; }
    if (pk > 1e-9) for (n2 = 0; n2 < len; n2++) out[n2] /= pk;
    // 起音的最前端再压平滑（3ms 余弦窗），彻底消除瞬态毛刺
    var soft = Math.min(len, Math.floor(sr * 0.012));
    for (n2 = 0; n2 < soft; n2++) out[n2] *= 0.5 - 0.5 * Math.cos(Math.PI * n2 / soft);
    // 尾部淡出
    var fade = Math.min(len, Math.floor(sr * 0.18));
    for (n2 = 0; n2 < fade; n2++) out[len - 1 - n2] *= n2 / fade;
    return buf;
  }

  /* ================= 铜磬建模 ================= */
  // 衰减常数：低音磬余韵更长；比上一版再拉长约 40%（D4 约 5.2s，-30dB 约 15 秒），
  // 15 秒后仍有余音，配合击拍叠着走 → 延绵不绝、收得更缓
  function bowlTau(freq) { return 6.3 * Math.pow(146.83 / freq, 0.3); }
  function bowlDur(freq) { return Math.min(36, bowlTau(freq) * 5.2 + 0.5); }

  // 磬体音色参数：非谐分音列（磬体振动模态，不是整数倍 → 金属的"空灵感"而非普通和声）
  // 高次分音给足亮度，但衰减更快：敲下瞬间清亮有光泽，随后只剩悠长的基音与低次泛音
  var BOWL_RATIOS = [1, 2.0, 2.76, 4.07, 5.43, 6.8, 8.9];
  var BOWL_AMPS = [1, 0.44, 0.34, 0.24, 0.16, 0.10, 0.06];
  var BOWL_BEATS = [0.45, 0.8, 0.62, 1.05, 0.78, 1.35, 1.8];
  var BOWL_TAUS = [1, 0.66, 0.56, 0.48, 0.4, 0.34, 0.28];
  var BOWL_ATTACK = 0.016;            // 起音时间（软槌缓入，清亮但不刺）
  var BOWL_SR = 24000;                // 磬声合成采样率：泛音到 6.8kHz 以下，24k 足够（播放时自动重采样）
  var BOWL_THUD = 0.028;              // 槌头触感的闷响比例（只要一点点，别发闷）

  // 逐样本离线合成一记磬声（结果缓存成 AudioBuffer，运行时直接播放）：
  //   - 8 个非谐分音；每个分音用一对相差 0.45~2.2Hz 的正弦叠加 → 缓慢的强弱起伏（铜磬的"晃"）与高频闪烁
  //   - 起音 16ms 缓入（软槌），不出现尖锐的敲击瞬态；只叠一丁点低频闷响模拟槌触磬体
  //   - 高次分音只合成到衰减到 -60dB 为止（省时间），基音保持完整余韵
  // 逐样本离线合成一记磬声（分片生成器：step() 每次最多算 budget 个样本，
  // 大缓冲可以分批算完不卡界面；离线渲染用下面的 bowlBuffer 一次算完）
  //   - 8 个非谐分音；每个分音用一对相差 0.45~2.2Hz 的正弦叠加 → 缓慢的强弱起伏（铜磬的"晃"）与高频闪烁
  //   - 起音 16ms 缓入（软槌），不出现尖锐的敲击瞬态；只叠一丁点低频闷响模拟槌触磬体
  //   - 单次回退（每次 step 调用尽量均匀分配预算）
  function bowlGen(ctx, freq, dur, seed) {
    var sr = BOWL_SR;
    var len = Math.max(1, Math.floor(sr * dur));
    var buf = ctx.createBuffer(1, len, sr);
    var out = buf.getChannelData(0);
    var tau0 = bowlTau(freq);
    var s = ((seed || 1) * 2654435761) >>> 0 || 12345;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; }
    var attackK = Math.exp(-1 / (BOWL_ATTACK * sr));
    var pk = 0;
    var p = -1, n = 0, nLen = 0;
    var cw1 = 0, sw1 = 0, cw2 = 0, sw2 = 0, s1 = 0, c1 = 0, s2 = 0, c2 = 0, a = 0, a2 = 0, dec = 1, decV = 1, attV = 1;
    // 进入下一个分音：返回 false 表示已没有更多分音
    function nextPartial() {
      p++;
      if (p >= BOWL_RATIOS.length) return false;
      var f1 = freq * BOWL_RATIOS[p];
      if (f1 > 6800) { p = BOWL_RATIOS.length; return false; }
      var pTau = tau0 * BOWL_TAUS[p];
      nLen = Math.min(len, Math.max(64, Math.round(pTau * 7 * sr)));
      var w1 = 2 * Math.PI * f1 / sr, w2 = 2 * Math.PI * (f1 + BOWL_BEATS[p]) / sr;
      cw1 = Math.cos(w1); sw1 = Math.sin(w1); cw2 = Math.cos(w2); sw2 = Math.sin(w2);
      var ph = rnd() * Math.PI * 2;
      s1 = Math.sin(ph); c1 = Math.cos(ph); s2 = Math.sin(ph + 0.6); c2 = Math.cos(ph + 0.6);
      a = BOWL_AMPS[p] * 0.8; a2 = BOWL_AMPS[p] * 0.2; dec = Math.exp(-1 / (pTau * sr));
      decV = 1; attV = 1; n = 0;
      return true;
    }
    // step(budget)：继续算最多 budget 个样本；全部算完返回 false（随后调用 finish() 取结果）
    function step(budget) {
      var left = budget | 0;
      while (left > 0) {
        if (p < 0 || p >= BOWL_RATIOS.length) { if (!nextPartial()) return false; }
        if (n >= nLen) { if (!nextPartial()) return false; continue; }
        var take = Math.min(left, nLen - n);
        for (var k = 0; k < take; k++, n++) {
          var v = (a * s1 + a2 * s2) * (1 - attV) * decV;
          out[n] += v;
          if (v > pk) pk = v; else if (-v > pk) pk = -v;
          var ns1 = s1 * cw1 + c1 * sw1; c1 = c1 * cw1 - s1 * sw1; s1 = ns1;
          var ns2 = s2 * cw2 + c2 * sw2; c2 = c2 * cw2 - s2 * sw2; s2 = ns2;
          decV *= dec; attV *= attackK;
        }
        left -= take;
      }
      return !(p >= BOWL_RATIOS.length && n >= nLen);
    }
    function finish() {
      var n2;
      if (pk > 1e-9) for (n2 = 0; n2 < len; n2++) out[n2] /= pk;
      // 槌头轻触的闷响：极低频噪声短促衰减，只做主音前的一点点"触感"
      var thud = new Float32Array(len), lp = 0, thudV = 1, attT = 1, tpk = 0;
      var thudK = Math.exp(-1 / (0.03 * sr)), attTK = Math.exp(-1 / (0.004 * sr)), lpK = 0.045;
      for (n2 = 0; n2 < len; n2++) {
        attT *= attTK; lp += lpK * (rnd() - lp);
        var tv = lp * (1 - attT) * thudV;
        thud[n2] = tv;
        if (tv > tpk) tpk = tv; else if (-tv > tpk) tpk = -tv;
        thudV *= thudK;
      }
      var tscale = BOWL_THUD / (tpk || 1);
      for (n2 = 0; n2 < len; n2++) out[n2] += thud[n2] * tscale;
      // 归一到 0.9，尾部淡出（2.2s 余弦级，自然收尾不断崖）
      var mx = 0;
      for (n2 = 0; n2 < len; n2++) { var av = out[n2] < 0 ? -out[n2] : out[n2]; if (av > mx) mx = av; }
      var k2 = 0.9 / (mx || 1);
      for (n2 = 0; n2 < len; n2++) out[n2] *= k2;
      var fade = Math.min(len, Math.floor(sr * 4.0));
      for (var q = 0; q < fade; q++) { var tt = q / fade; out[len - 1 - q] *= tt * tt * (3 - 2 * tt); }
      return buf;
    }
    return { buf: buf, step: step, finish: finish };
  }

  // 一次算完（离线渲染 / 同步调用用）
  function bowlBuffer(ctx, freq, dur, seed) {
    var g = bowlGen(ctx, freq, dur, seed);
    while (g.step(1 << 30)) { /* 一次算完 */ }
    return g.finish();
  }

  /* ================= 声部 ================= */
  // 活动声部记录：切换曲目 / 停止时把仍带余音的声部统一淡出，避免旧余音"复活"
  function addVoice(G, gainNode) {
    G.voices.push(gainNode);
    if (G.voices.length > 96) G.voices.splice(0, G.voices.length - 96);
  }
  function silenceVoices(G, fade) {
    var now = G.ctx.currentTime;
    for (var i = 0; i < G.voices.length; i++) {
      var g = G.voices[i];
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
        g.gain.linearRampToValueAtTime(0.0001, now + (fade || 0.3));
      } catch (e) { /* ignore */ }
    }
    G.voices = [];
  }

  function voicePluck(G, t, freq, vel, bright) {
    var ctx = G.ctx;
    var key = Math.round(freq * 10) + '_' + Math.round(bright * 24);
    var buf = G.plucks[key];
    if (!buf) {
      var dur = Math.min(4.4, 1.2 + 900 / freq);
      buf = pluckBuffer(ctx, freq, dur, bright);
      G.plucks[key] = buf;
    }
    var src = ctx.createBufferSource(); src.buffer = buf;
    var g = ctx.createGain(); g.gain.value = vel;
    // 圆润：一阶低通放在 2.6kHz 以内（随音高略抬），把高频边缘磨圆
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(3600, freq * 5.2 + 900); lp.Q.value = 0.25;
    src.connect(lp); lp.connect(g);
    var send = ctx.createGain(); send.gain.value = 0.5;
    g.connect(G.dry); g.connect(send); send.connect(G.conv);
    addVoice(G, g);
    src.start(t);
  }

  function voicePad(G, t, midis, dur, vel) {
    var ctx = G.ctx;
    var out = ctx.createGain();
    var att = Math.min(3.4, dur * 0.42), rel = Math.min(3.6, dur * 0.46);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(vel, t + att);
    out.gain.setValueAtTime(vel, t + Math.max(att + 0.05, dur - rel));
    out.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 460; lp.Q.value = 0.35;
    lp.connect(out);
    var send = ctx.createGain(); send.gain.value = 0.7;
    out.connect(G.dry); out.connect(send); send.connect(G.conv);
    addVoice(G, out);
    for (var i = 0; i < midis.length; i++) {
      var f = midiToFreq(midis[i]);
      for (var k = -1; k <= 1; k += 2) {
        var o = ctx.createOscillator(); o.type = 'triangle';
        o.frequency.value = f; o.detune.value = k * 5;
        var og = ctx.createGain(); og.gain.value = 0.3;
        o.connect(og); og.connect(lp);
        o.start(t); o.stop(t + dur + 0.1);
      }
    }
  }

  function voiceFlute(G, t, freq, dur, vel) {
    var ctx = G.ctx;
    var out = ctx.createGain();
    var att = Math.min(0.5, dur * 0.32);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(vel, t + att);
    out.gain.setValueAtTime(vel, t + Math.max(att + 0.05, dur * 0.62));
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6);
    var osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = freq;
    var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq;
    var g2 = ctx.createGain(); g2.gain.value = 0.14; o2.connect(g2); g2.connect(out);
    // 颤音：延迟出现、幅度渐入
    var lfo = ctx.createOscillator(); lfo.frequency.value = 4.7;
    var lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(freq * 0.0055, t + Math.min(1.3, dur * 0.8));
    lfo.connect(lg); lg.connect(osc.frequency); lg.connect(o2.frequency);
    // 气噪
    var ns = ctx.createBufferSource(); ns.buffer = G.noise; ns.loop = true;
    var nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = Math.min(4800, freq * 2.1); nf.Q.value = 1.1;
    var ng = ctx.createGain(); ng.gain.value = 0.3;
    ns.connect(nf); nf.connect(ng); ng.connect(out);
    osc.connect(out);
    var send = ctx.createGain(); send.gain.value = 1.0;
    out.connect(G.dry); out.connect(send); send.connect(G.conv);
    addVoice(G, out);
    var end = t + dur + 0.7;
    osc.start(t); o2.start(t); lfo.start(t); ns.start(t);
    osc.stop(end); o2.stop(end); lfo.stop(end); ns.stop(end);
  }

  // 低音底铺：厚密的和声长音毯
  //   - 每个音用「三角波 + 少量 2/3 次泛音」，再叠两个 ±7 音分的微失谐副本 → 慢拍呼吸、比纯正弦厚实
  //   - 低通 380Hz（让 2 次、3 次泛音透出来，低音才"有肉"而不是干瘦）
  //   - 起音 6.5 秒、收尾 9 秒（余弦级），段与段交叠时不打架、循环处不断
  function voiceDrone(G, t, midis, dur, vel) {
    var ctx = G.ctx;
    var out = ctx.createGain();
    var att = Math.min(6.5, dur * 0.3), rel = Math.min(9.5, dur * 0.4);
    var keep = Math.max(att + 0.1, dur - rel);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(vel, t + att);
    out.gain.setValueAtTime(vel, t + keep);
    out.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 0.5;
    lp.connect(out);
    var send = ctx.createGain(); send.gain.value = 0.5;
    out.connect(G.dry); out.connect(send); send.connect(G.convLong);
    addVoice(G, out);
    for (var i = 0; i < midis.length; i++) {
      var f = midiToFreq(midis[i]);
      // 低音声部权重：根音最重，五度次之，八度/高八度轻一点
      var wgt = i === 0 ? 1 : (i === 1 ? 0.78 : (i === 2 ? 0.6 : 0.42));
      for (var k = -1; k <= 1; k += 2) {
        var o = ctx.createOscillator(); o.type = 'triangle';
        o.frequency.value = f; o.detune.value = k * 7;
        var og = ctx.createGain(); og.gain.value = wgt * 0.36;
        o.connect(og); og.connect(lp);
        o.start(t); o.stop(t + dur + 0.1);
      }
      // 2 次泛音 + 3 次泛音：给低音加"肉"（仍在 400Hz 内，不抢磬声）
      var o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
      var og2 = ctx.createGain(); og2.gain.value = wgt * 0.14;
      o2.connect(og2); og2.connect(lp);
      o2.start(t); o2.stop(t + dur + 0.1);
      var o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = f * 3;
      var og3 = ctx.createGain(); og3.gain.value = wgt * 0.045;
      o3.connect(og3); og3.connect(lp);
      o3.start(t); o3.stop(t + dur + 0.1);
    }
  }

  // 磬：缓存好的磬声缓冲 → 柔和低通（放到 5.2kHz，保住高频光泽）→ 声部增益 → 干声 + 亮长混响
  function voiceQing(G, t, midi, vel) {
    var ctx = G.ctx;
    var key = 'q' + midi;
    var buf = G.bowls[key];
    if (!buf) {
      var f = midiToFreq(midi);
      buf = bowlBuffer(ctx, f, bowlDur(f), midi * 13 + 7);
      G.bowls[key] = buf;
    }
    var src = ctx.createBufferSource(); src.buffer = buf;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.4;
    var g = ctx.createGain(); g.gain.value = vel * QING_LVL;
    src.connect(lp); lp.connect(g);
    // 干声压一点、混响送多一点 → 声音像"浮在空中"，不贴耳
    var dryG = ctx.createGain(); dryG.gain.value = 0.5;
    g.connect(dryG); dryG.connect(G.dry);
    var send = ctx.createGain(); send.gain.value = 1.32;
    g.connect(send); send.connect(G.convLong);
    addVoice(G, g);
    src.start(t);
  }

  function startAmbience(G) {
    if (G.amb) return;
    var ctx = G.ctx;
    var src = ctx.createBufferSource(); src.buffer = G.noise; src.loop = true;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.45;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    var g = ctx.createGain(); g.gain.value = 0.013;
    var lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
    var lg = ctx.createGain(); lg.gain.value = 0.005;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(bp); bp.connect(lp); lp.connect(g); g.connect(G.dry);
    var send = ctx.createGain(); send.gain.value = 0.25; g.connect(send); send.connect(G.conv);
    src.start(); lfo.start();
    G.amb = { src: src, lfo: lfo };
  }

  function createEngine(ctx) {
    var G = { ctx: ctx, plucks: {}, bowls: {}, voices: [] };
    G.master = ctx.createGain(); G.master.gain.value = 0;
    // 总线柔和低通：把最尖的毛刺频段压掉，整体温润不刺耳（敲磬时放宽，让磬声透亮）
    G.soft = ctx.createBiquadFilter(); G.soft.type = 'lowpass'; G.soft.frequency.value = SOFT_FREQ.zheng; G.soft.Q.value = 0.45;
    // 温和软限幅：多音叠加时只在峰值逼近 0.85 时轻压，绝不削波、不炸耳
    G.tame = ctx.createDynamicsCompressor();
    G.tame.threshold.value = -9; G.tame.knee.value = 12; G.tame.ratio.value = 2.2;
    G.tame.attack.value = 0.004; G.tame.release.value = 0.18;
    // 压缩器自带 +若干 dB 的补偿增益（音量掉很多、峰值却不减），这里在后级按 rms 归一
    G.out = ctx.createGain(); G.out.gain.value = 1.0;
    G.master.connect(G.soft); G.soft.connect(G.tame); G.tame.connect(G.out); G.out.connect(ctx.destination);
    G.dry = ctx.createGain(); G.dry.gain.value = 1; G.dry.connect(G.master);
    G.conv = ctx.createConvolver(); G.conv.buffer = makeIR(ctx, 3.0, 2.6);
    G.wet = ctx.createGain(); G.wet.gain.value = 0.9;
    G.conv.connect(G.wet); G.wet.connect(G.master);
    // 磬声专用长混响（14s、偏亮、衰减更缓）：余韵悠远、高频也留得住，托出"空灵"且延绵不绝
    G.convLong = ctx.createConvolver(); G.convLong.buffer = makeIR(ctx, 14.0, 1.15, 0.76);
    G.wetLong = ctx.createGain(); G.wetLong.gain.value = 1.2;
    G.convLong.connect(G.wetLong); G.wetLong.connect(G.master);
    G.noise = makeNoise(ctx, 3.0);
    // 一建好引擎就在后台把「敲磬」所有音高的磬声缓冲分片合成好，切过去时零等待
    G.q = [];
    for (var qi = 0; qi < QING.length; qi++) { var qm = QING[qi][1]; if (G.q.indexOf(qm) < 0) G.q.push(qm); }
    pumpBowls(G);
    return G;
  }

  var PLUCK_LVL = 0.27, PAD_LVL = 0.15, FLUTE_LVL = 0.11, QING_LVL = 0.52, DRONE_LVL = 0.19;
  // 总输出校准（相对 0.10 默认音量时的目标电平 ~0.011 rms），改声部后可微调这一处
  var QING_TRIM = 0.74, ZHENG_TRIM = 1.0;
  var SOFT_FREQ = { zheng: 3400, qing: 7500 };   // 总线低通频率：古筝温润（压到 3.4k）、敲磬透亮
  function applySoft(G, style) {
    if (!G) return;
    if (G.soft) G.soft.frequency.value = SOFT_FREQ[style] || SOFT_FREQ.zheng;
    if (G.out) G.out.gain.value = style === 'qing' ? QING_TRIM : ZHENG_TRIM;
  }

  function fire(G, e, baseT, idx) {
    var t0 = baseT + e.t * BEAT;
    if (e.type === 'pluck') {
      // 轻微人性化：时值前后几毫秒、力度与触弦亮度按固定序列微变（每次循环一致）
      var j = (((idx * 37) % 101) / 100 - 0.5) * 0.05 * BEAT;
      var vj = 0.88 + ((idx * 53) % 23) / 23 * 0.22;
      var bright = 0.32 + ((idx * 29) % 17) / 17 * 0.16;
      voicePluck(G, t0 + j, midiToFreq(degToMidi(e.deg)), e.vel * vj * PLUCK_LVL, bright);
    } else if (e.type === 'flute') {
      voiceFlute(G, t0, midiToFreq(degToMidi(e.deg)), e.dur * BEAT, e.vel * FLUTE_LVL);
    } else if (e.type === 'pad') {
      voicePad(G, t0, e.midis, e.dur * BEAT, e.vel * PAD_LVL);
    } else if (e.type === 'qing') {
      var jq = (((idx * 37) % 101) / 100 - 0.5) * 0.04 * BEAT;
      voiceQing(G, t0 + jq, e.midi, e.vel);
    } else if (e.type === 'drone') {
      voiceDrone(G, t0 + 0.02, e.midis, e.dur * BEAT, e.vel * DRONE_LVL);
    }
  }

  /* ================= 实时播放 ================= */
  var DEFAULT_VOL = 0.10;              // 默认音量 10%
  var live = {
    ctx: null, G: null, playing: false, enabled: true, ptr: 0, loopStart: 0, timer: null,
    started: false, vol: DEFAULT_VOL, style: 'zheng', _resume: false
  };

  function ensureCtx() {
    if (!live.ctx) {
      try { live.ctx = new (root.AudioContext || root.webkitAudioContext)(); } catch (e) { live.ctx = null; }
    }
    if (live.ctx && live.ctx.state === 'suspended' && live.ctx.resume) { try { live.ctx.resume(); } catch (e) {} }
    return live.ctx;
  }

  function tick() {
    if (!live.playing || !live.G || !live.ctx) return;
    // 浏览器要求先有用户手势才能出声：AudioContext 还挂起时先不排程，等恢复后再起拍
    if (live.ctx.state !== 'running') return;
    if (!live.started) {
      // 敲磬：第一击的缓冲还在后台合成时先等等（不卡主线程），就绪后再起拍
      if (live.style === 'qing' && !live.G.bowls['q' + QING[0][1]]) return;
      beginLoop();
    }
    var st = STYLES[live.style], ev = st.events;
    var now = live.ctx.currentTime, horizon = now + 0.32, guard = 0;
    while (guard++ < 400) {
      var e = ev[live.ptr];
      var when = live.loopStart + e.t * BEAT;
      if (when > horizon) break;
      if (when >= now - 0.08) fire(live.G, e, live.loopStart, live.ptr);
      live.ptr++;
      if (live.ptr >= ev.length) { live.ptr = 0; live.loopStart += st.beats * BEAT; }
    }
  }

  function beginLoop() {
    var ctx = live.ctx, now = ctx.currentTime;
    live.loopStart = now + 0.18;
    live.ptr = 0;
    live.started = true;
    var g = live.G.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);
    g.linearRampToValueAtTime(Math.max(0.0001, live.vol), now + 1.6);
  }

  function start() {
    if (!live.enabled) return false;
    var ctx = ensureCtx(); if (!ctx) return false;
    if (live.playing) return true;
    if (!live.G) { live.G = createEngine(ctx); startAmbience(live.G); }
    applySoft(live.G, live.style);
    if (live.style === 'qing') prewarmBowls(live.G, true);
    live.playing = true;
    live.started = false;
    live.timer = setInterval(tick, 60);
    tick();
    return true;
  }

  // 提前把本曲用到的磬声缓冲合成好：第一枚用极小步长在首拍前逐步算（不卡界面），
  // 其余用定时器分片补；某个音还没算完就被敲到时，临场用临时缓冲（同样的生成器）即可
  function prewarmBowls(G, lazy) {
    if (!G.q) G.q = [];
    var todo = [];
    for (var i = 0; i < QING.length; i++) {
      var midi = QING[i][1];
      if (!G.bowls['q' + midi] && todo.indexOf(midi) < 0) todo.push(midi);
    }
    for (var k = 0; k < todo.length; k++) if (G.q.indexOf(todo[k]) < 0) G.q.push(todo[k]);
    pumpBowls(G);
  }
  var bowlPumpTimer = null;
  function pumpBowls(G) {
    if (!G.q || !G.q.length) return;
    if (bowlPumpTimer) return;
    bowlPumpTimer = setTimeout(function () {
      bowlPumpTimer = null;
      if (!G.q || !G.q.length) return;
      var midi = G.q[0];
      var gen = G.qg;
      if (!gen || G.qm !== midi) {
        var m = +midi, f = midiToFreq(m);
        gen = bowlGen(G.ctx, f, bowlDur(f), m * 13 + 7);
        G.qg = gen; G.qm = midi;
      }
      // 每次只算 150k 样本（约 5ms 音频），后台分片合成，不卡界面
      var done = !gen.step(150000);
      if (done) {
        G.bowls['q' + midi] = gen.finish();
        G.q.shift(); G.qg = null; G.qm = 0;
      }
      pumpBowls(G);
    }, 0);
  }

  function stop() {
    if (!live.playing) return;
    live.playing = false;
    live.started = false;
    if (live.timer) { clearInterval(live.timer); live.timer = null; }
    var ctx = live.ctx;
    if (ctx && live.G) {
      silenceVoices(live.G, 0.5);
      var now = ctx.currentTime, g = live.G.master.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(0.0001, now + 0.9);
    }
  }

  // 切换曲目（zheng / qing）：旧的余音淡出，立即按新曲目重新起拍
  function setStyle(name) {
    if (!STYLES[name]) return false;
    if (live.style === name) return true;
    live.style = name;
    if (live.G) applySoft(live.G, name);
    if (live.playing && live.G) {
      silenceVoices(live.G, 0.3);
      if (name === 'qing') prewarmBowls(live.G, true);
      live.ptr = 0;
      live.started = false;
    }
    return true;
  }

  function toggle() {
    if (live.playing) { stop(); return false; }
    live.enabled = true;
    start();
    return live.playing;
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (live.playing) { live._resume = true; stop(); }
      } else if (live._resume) {
        live._resume = false;
        if (live.enabled) start();
      }
    });
  }

  /* ================= 离线渲染（自测/调参用） ================= */
  function renderOffline(seconds, sampleRate, style, vol) {
    var sr = sampleRate || 44100;
    style = style || live.style;
    vol = vol == null ? live.vol : vol;
    var st = STYLES[style];
    var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    var oc = new OAC(2, Math.ceil(sr * seconds), sr);
    var G = createEngine(oc); startAmbience(G);
    applySoft(G, style);
    if (style === 'qing') prewarmBowls(G);
    G.master.gain.setValueAtTime(0.0001, 0);
    G.master.gain.linearRampToValueAtTime(vol, 1.6);
    var base = 0.18, ptr = 0, guard = 0;
    while (guard++ < 20000) {
      var e = st.events[ptr], when = base + e.t * BEAT;
      if (when >= seconds) break;
      fire(G, e, base, ptr);
      ptr++;
      if (ptr >= st.events.length) { ptr = 0; base += st.beats * BEAT; if (base >= seconds) break; }
    }
    return oc.startRendering().then(function (buf) {
      var L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length;
      var peak = 0, sum = 0, secs = [], per = Math.floor(sr);
      var sPeak = 0, sSum = 0, sN = 0;
      for (var i = 0; i < n; i++) {
        var v = Math.max(Math.abs(L[i]), Math.abs(R[i]));
        if (v > peak) peak = v;
        var m = (L[i] + R[i]) * 0.5;
        sum += m * m;
        sPeak = Math.max(sPeak, v); sSum += m * m; sN++;
        if ((i + 1) % per === 0) { secs.push({ peak: +sPeak.toFixed(3), rms: +Math.sqrt(sSum / sN).toFixed(4) }); sPeak = 0; sSum = 0; sN = 0; }
      }
      return { seconds: seconds, style: style, vol: vol, peak: +peak.toFixed(4), rms: +Math.sqrt(sum / n).toFixed(4), perSec: secs };
    });
  }

  // 单音渲染（自测用）：验证拨弦基频与衰减
  function renderOne(deg, seconds) {
    var sr = 44100;
    var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    var oc = new OAC(1, Math.ceil(sr * seconds), sr);
    var f = midiToFreq(degToMidi(deg));
    var src = oc.createBufferSource(); src.buffer = pluckBuffer(oc, f, 2.4, 0.7);
    src.connect(oc.destination); src.start(0);
    return oc.startRendering().then(function (buf) { return buf.getChannelData(0); });
  }

  // 单记磬声渲染（自测用）：验证基频、起音与衰减
  function renderBowl(midi, seconds) {
    var sr = 44100;
    var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    var oc = new OAC(1, Math.ceil(sr * seconds), sr);
    var f = midiToFreq(midi);
    var src = oc.createBufferSource(); src.buffer = bowlBuffer(oc, f, seconds, midi * 13 + 7);
    src.connect(oc.destination); src.start(0);
    return oc.startRendering().then(function (buf) { return buf.getChannelData(0); });
  }

  root.XQBgm = {
    start: start, stop: stop, toggle: toggle,
    isPlaying: function () { return live.playing; },
    isEnabled: function () { return live.enabled; },
    setEnabled: function (v) { live.enabled = !!v; if (!v) stop(); },
    ensure: ensureCtx,
    setStyle: setStyle,
    getStyle: function () { return live.style; },
    getStyles: function () { return STYLE_ORDER.map(function (k) { return { key: k, label: STYLES[k].label }; }); },
    setVolume: function (v) { live.vol = Math.max(0, Math.min(1, v)); if (live.playing && live.ctx) live.G.master.gain.setTargetAtTime(Math.max(0.0001, live.vol), live.ctx.currentTime, 0.2); },
    getVolume: function () { return live.vol; },
    DEFAULT_VOL: DEFAULT_VOL,
    renderOffline: renderOffline, renderOne: renderOne, renderBowl: renderBowl,
    _events: { zheng: EV, qing: EVQ }
  };
})(window);
