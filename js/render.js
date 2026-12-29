'use strict';
/* =====================================================================
   СКАЛА-0: рендер — скала, интерьеры, освещение, погода, эффекты
   ===================================================================== */

const RND = (() => {
  let cv = null, ctx = null, dpr = 1, W = 1280, H = 800;
  let TC = null, TCX = null;               // запечённый террейн
  let LC = null, LCX = null;               // слой темноты/света
  const LS = 0.5;                          // масштаб слоя света
  let T_X0 = 0, T_Y0 = 0, T_W = 0, T_H = 0;
  const dirty = new Set();
  let fps = 60, fpsT = 0, fpsN = 0, lowT = 0, bloomOn = true;
  let doorOpen = 0, snow1 = [], snow2 = [], ridges = null, pines = [];
  let msgShown = false;

  /* ================= запекание террейна ================= */
  function buildSilhouettePoints(rng) {
    // левая кромка (лицо скалы)
    const face = [];
    for (let y = CFG.TOP_Y - 60; y <= CFG.TOP_Y + CFG.ROWS * CFG.CH + 60; y += 56) {
      face.push({ x: CFG.FACE_X - Math.abs(rng() * 10 - 2), y: y + rng() * 20 - 10 });
    }
    face[0].x = CFG.FACE_X - 2;
    // верхняя кромка
    const top = [];
    for (let x = CFG.FACE_X; x <= T_X0 + T_W - 30; x += 90) {
      top.push({ x: x + rng() * 30 - 15, y: CFG.TOP_Y - 66 - x * 0.012 + rng() * 26 - 13 });
    }
    return { face, top };
  }

  function prerenderAll() {
    T_X0 = CFG.FACE_X - 70;
    T_Y0 = CFG.TOP_Y - 85;
    T_W = CFG.COLS * CFG.CW + 140;
    T_H = CFG.ROWS * CFG.CH + 170;
    TC = document.createElement('canvas');
    TC.width = Math.ceil(T_W); TC.height = Math.ceil(T_H);
    TCX = TC.getContext('2d');
    const rng = mulberry32((G.seed ^ 0x51ab) >>> 0);

    // ---- силуэт горы ----
    const { face, top } = buildSilhouettePoints(rng);
    TCX.save();
    TCX.beginPath();
    TCX.moveTo(face[0].x - T_X0, face[0].y - T_Y0);
    for (const p of face) TCX.lineTo(p.x - T_X0, p.y - T_Y0);
    TCX.lineTo(face[face.length - 1].x - T_X0, T_Y0 + T_H);
    TCX.lineTo(T_X0 + T_W - 20 - T_X0, T_Y0 + T_H);
    // правая кромка вверх
    for (let y = T_Y0 + T_H; y >= top[top.length - 1].y; y -= 70)
      TCX.lineTo(T_X0 + T_W - 26 + rng() * 22 - 11 - T_X0, y - T_Y0);
    for (let i = top.length - 1; i >= 0; i--) TCX.lineTo(top[i].x - T_X0, top[i].y - T_Y0);
    TCX.closePath();
    const gr = TCX.createLinearGradient(0, 0, 0, T_H);
    gr.addColorStop(0, '#2c3038');
    gr.addColorStop(0.5, '#23262d');
    gr.addColorStop(1, '#16181d');
    TCX.fillStyle = gr;
    TCX.fill();
    TCX.clip();

    // текстура: крап, слои, трещины
    for (let i = 0; i < 2400; i++) {
      const x = rng() * T_W, y = rng() * T_H, s = 1 + rng() * 2.6;
      TCX.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)';
      TCX.fillRect(x, y, s, s);
    }
    for (let b = 0; b < 6; b++) {
      const y = (b + 1) * T_H / 7;
      TCX.fillStyle = 'rgba(0,0,0,0.05)';
      TCX.beginPath();
      TCX.moveTo(0, y);
      for (let x = 0; x <= T_W; x += 130) TCX.lineTo(x, y + Math.sin(x * 0.01 + b * 2) * 14);
      TCX.lineTo(T_W, y + 22); TCX.lineTo(0, y + 22);
      TCX.fill();
    }
    TCX.strokeStyle = 'rgba(0,0,0,0.16)';
    for (let k = 0; k < 9; k++) {
      TCX.beginPath();
      let x = rng() * T_W, y = rng() * T_H;
      TCX.moveTo(x, y);
      for (let s = 0; s < 6; s++) { x += rng() * 120 - 60; y += rng() * 90; TCX.lineTo(x, y); }
      TCX.stroke();
    }
    TCX.restore();

    // ---- снежная шапка ----
    TCX.save();
    TCX.beginPath();
    TCX.moveTo(face[0].x - T_X0, face[0].y - T_Y0 + 8);
    for (const p of top) {
      TCX.lineTo(p.x - T_X0, p.y - T_Y0 + 6);
    }
    // рваный нижний край шапки
    for (let i = top.length - 1; i >= 0; i--) {
      const p = top[i];
      TCX.lineTo(p.x - T_X0, p.y - T_Y0 + 20 + rng() * 30);
    }
    TCX.closePath();
    TCX.fillStyle = 'rgba(226,234,244,0.92)';
    TCX.fill();
    TCX.restore();
    // снег на выступах лица скалы
    TCX.fillStyle = 'rgba(226,234,244,0.85)';
    for (const p of face) TCX.fillRect(p.x - T_X0 - 8, p.y - T_Y0 - 2, 9, 4);

    // ---- клетки ----
    for (let r = 0; r < CFG.ROWS; r++)
      for (let c = 0; c < CFG.COLS; c++) drawCellBake(G.grid[r][c], c, r);
  }

  function drawRockArea(x, y, w, h, v) {
    const rng = mulberry32(v ^ 0x77);
    TCX.fillStyle = '#23262d';
    TCX.fillRect(x - T_X0, y - T_Y0, w, h);
    for (let i = 0; i < 26; i++) {
      TCX.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.09)';
      TCX.fillRect(x - T_X0 + rng() * w, y - T_Y0 + rng() * h, 1 + rng() * 2.4, 1 + rng() * 2.4);
    }
  }

  function drawCellBake(cell, c, r) {
    const x = cellX(c) - T_X0, y = cellY(r) - T_Y0;
    const open = isOpen(cell);
    if (cell.t === 'pocket' && cell.pk && !cell.pk.opened) {
      drawRockArea(cellX(c), cellY(r), CFG.CW, CFG.CH, cell.v); // запечатано = скала
      return;
    }
    if (!open) {
      if (cell.t === 'debris') drawDebrisBake(cell, c, r, x, y);
      else drawRockArea(cellX(c), cellY(r), CFG.CW, CFG.CH, cell.v);
      return;
    }
    // открытая выработка: бетонная оболочка
    drawShellBake(cell, c, r, x, y);
    if (cell.t === 'pocket') drawPocketBake(cell, c, r, x, y);
    if (cell.t === 'airlock') drawAirlockInnerBake(x, y);
  }

  function drawDebrisBake(cell, c, r, x, y) {
    const rng = mulberry32(cell.v ^ 0x33);
    TCX.fillStyle = '#14161a';
    TCX.fillRect(x, y, CFG.CW, CFG.CH);
    // обвал породы по краям
    TCX.fillStyle = '#1c1f25';
    TCX.beginPath();
    TCX.moveTo(x, y);
    for (let i = 0; i <= 4; i++) TCX.lineTo(x + i * CFG.CW / 4, y + 10 + rng() * 18);
    TCX.lineTo(x + CFG.CW, y); TCX.closePath(); TCX.fill();
    // валуны
    for (let i = 0; i < 9; i++) {
      const bx = x + 8 + rng() * (CFG.CW - 16), by = y + 26 + rng() * (CFG.CH - 40);
      const br = 7 + rng() * 14;
      TCX.fillStyle = ['#343a43', '#2b313a', '#3d444e'][(rng() * 3) | 0];
      TCX.beginPath(); TCX.ellipse(bx, by, br, br * 0.72, rng() * 3, 0, 7); TCX.fill();
      TCX.fillStyle = 'rgba(255,255,255,0.05)';
      TCX.beginPath(); TCX.ellipse(bx - br * 0.3, by - br * 0.3, br * 0.4, br * 0.25, 0, 0, 7); TCX.fill();
    }
    // балки и арматура
    TCX.save();
    TCX.translate(x + 20 + rng() * 70, y + 40 + rng() * 40);
    TCX.rotate(rng() * 1.2 - 0.6);
    TCX.fillStyle = 'rgba(90,74,52,0.8)';
    TCX.fillRect(-22, -3, 44, 6);
    TCX.strokeStyle = 'rgba(140,140,150,0.5)';
    TCX.beginPath(); TCX.moveTo(-26, 6); TCX.lineTo(24, 12); TCX.stroke();
    TCX.restore();
    // пыльная насыпь снизу
    TCX.fillStyle = 'rgba(30,33,38,0.9)';
    TCX.beginPath();
    TCX.moveTo(x, y + CFG.CH);
    for (let i = 0; i <= 5; i++) TCX.lineTo(x + i * CFG.CW / 5, y + CFG.CH - 8 - rng() * 16);
    TCX.lineTo(x + CFG.CW, y + CFG.CH);
    TCX.fill();
  }

  function drawShellBake(cell, c, r, x, y) {
    const v = cell.v;
    const isMetal = cell.t === 'airlock';
    // задняя стена
    TCX.fillStyle = isMetal ? '#252c34' : '#242a30';
    TCX.fillRect(x, y, CFG.CW, CFG.CH);
    // панели
    TCX.fillStyle = 'rgba(255,255,255,0.028)';
    for (let i = 0; i < 2; i++) TCX.fillRect(x, y + 20 + i * 30, CFG.CW, 1);
    TCX.fillStyle = 'rgba(0,0,0,0.16)';
    TCX.fillRect(x, y + 50 + (v % 3) * 6, 20 + (v % 26), 3);
    // потолок
    TCX.fillStyle = '#191f25';
    TCX.fillRect(x, y, CFG.CW, 13);
    TCX.fillStyle = '#12161b';
    TCX.fillRect(x, y + 13, CFG.CW, 2);
    if (!isMetal && (v % 2 === 0)) {
      // труба под потолком
      TCX.fillStyle = '#39414c';
      TCX.fillRect(x + 6, y + 17, CFG.CW - 12, 5);
      TCX.fillStyle = '#2a3039';
      TCX.fillRect(x + 22 + (v % 30), y + 16, 7, 7);
    }
    // пол
    TCX.fillStyle = '#2b3037';
    TCX.fillRect(x, y + 70, CFG.CW, CFG.CH - 70);
    TCX.fillStyle = '#3a414a';
    TCX.fillRect(x, y + 70, CFG.CW, 4);
    TCX.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i <= 4; i++) TCX.fillRect(x + i * CFG.CW / 4, y + 74, 1, CFG.CH - 74);
    // боковые стены / проёмы
    const L = cellAt(c - 1, r), R = cellAt(c + 1, r);
    if (!L || !isOpen(L)) {
      TCX.fillStyle = '#1c222a';
      TCX.fillRect(x, y, 9, CFG.CH);
      TCX.fillStyle = 'rgba(0,0,0,0.35)';
      TCX.fillRect(x + 9, y, 5, CFG.CH);
    } else {
      TCX.fillStyle = 'rgba(0,0,0,0.3)';
      TCX.fillRect(x, y, 4, CFG.CH);
    }
    if (!R || !isOpen(R)) {
      TCX.fillStyle = '#1c222a';
      TCX.fillRect(x + CFG.CW - 9, y, 9, CFG.CH);
      TCX.fillStyle = 'rgba(0,0,0,0.35)';
      TCX.fillRect(x + CFG.CW - 14, y, 5, CFG.CH);
    } else {
      TCX.fillStyle = 'rgba(0,0,0,0.3)';
      TCX.fillRect(x + CFG.CW - 4, y, 4, CFG.CH);
    }
  }

  function drawAirlockInnerBake(x, y) {
    // рёбра гермокоридора
    TCX.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 8; i++) TCX.fillRect(x + 10 + i * 13, y + 15, 3, CFG.CH - 28);
    // предупреждающие полосы на полу
    TCX.save();
    TCX.beginPath(); TCX.rect(x, y + 74, CFG.CW, CFG.CH - 74); TCX.clip();
    for (let i = -1; i < 10; i++) {
      TCX.fillStyle = i % 2 ? '#8a7a28' : '#23262d';
      TCX.beginPath();
      TCX.moveTo(x + i * 16, y + CFG.CH); TCX.lineTo(x + i * 16 + 16, y + CFG.CH);
      TCX.lineTo(x + i * 16 + 30, y + 74); TCX.lineTo(x + i * 16 + 14, y + 74);
      TCX.fill();
    }
    TCX.restore();
  }

  function drawPocketBake(cell, c, r, x, y) {
    const pk = cell.pk, v = cell.v;
    const rng = mulberry32(v ^ 0x91);
    if (pk.kind === 'stash') {
      // стеллажи с ящиками
      TCX.fillStyle = '#3a3020';
      TCX.fillRect(x + 8, y + 22, 40, 40);
      TCX.fillRect(x + CFG.CW - 48, y + 22, 40, 40);
      TCX.fillStyle = 'rgba(0,0,0,0.3)';
      TCX.fillRect(x + 8, y + 34, 40, 2); TCX.fillRect(x + 8, y + 48, 40, 2);
      TCX.fillRect(x + CFG.CW - 48, y + 34, 40, 2); TCX.fillRect(x + CFG.CW - 48, y + 48, 40, 2);
      for (let i = 0; i < 4; i++) {
        const bx = x + 12 + rng() * 30, by = y + 26 + (i % 3) * 13;
        TCX.fillStyle = pk.looted ? '#3d3text42' : '#5a4a2c';
        TCX.fillStyle = pk.looted ? '#3d3842' : '#5a4a2c';
        TCX.fillRect(bx, by, 12, 9);
        TCX.fillStyle = 'rgba(0,0,0,0.25)';
        TCX.fillRect(bx, by + 4, 12, 1);
      }
    } else if (pk.kind === 'lab') {
      TCX.fillStyle = '#2c3438';
      TCX.fillRect(x + 6, y + 34, CFG.CW - 12, 16); // стол
      TCX.fillStyle = '#1f262a';
      TCX.fillRect(x + 6, y + 50, CFG.CW - 12, 4);
      TCX.fillStyle = '#39434a';
      TCX.fillRect(x + 12, y + 14, 26, 20); // шкаф
      TCX.fillStyle = '#2b3339';
      TCX.fillRect(x + 14, y + 16, 22, 7); TCX.fillRect(x + 14, y + 25, 22, 7);
      // колбы
      for (let i = 0; i < 3; i++) {
        TCX.fillStyle = '#4a5a58';
        TCX.fillRect(x + 40 + i * 18, y + 26, 8, 8);
      }
      // битое стекло на полу
      TCX.strokeStyle = 'rgba(150,180,190,0.5)';
      for (let i = 0; i < 6; i++) {
        const gx = x + 14 + rng() * (CFG.CW - 28), gy = y + 78 + rng() * 8;
        TCX.beginPath(); TCX.moveTo(gx, gy); TCX.lineTo(gx + 5, gy + 2); TCX.stroke();
      }
    } else if (pk.kind === 'ore') {
      // рудная жила в стенах
      for (let i = 0; i < 6; i++) {
        const mx = x + rng() * CFG.CW, my = y + 16 + rng() * 50;
        TCX.fillStyle = '#1d2226';
        TCX.beginPath(); TCX.ellipse(mx, my, 12 + rng() * 10, 7 + rng() * 6, rng() * 3, 0, 7); TCX.fill();
        TCX.fillStyle = '#3f6a4a';
        TCX.beginPath(); TCX.ellipse(mx, my, 4 + rng() * 4, 3 + rng() * 2, 0, 0, 7); TCX.fill();
      }
    } else if (pk.kind === 'gas') {
      // трубы с жёлтой маркировкой
      TCX.fillStyle = '#3a414c';
      TCX.fillRect(x + 10, y + 20, CFG.CW - 20, 7);
      TCX.fillRect(x + 30, y + 20, 7, 34);
      TCX.save();
      TCX.beginPath(); TCX.rect(x + 10, y + 20, CFG.CW - 20, 7); TCX.clip();
      for (let i = 0; i < 8; i++) {
        TCX.fillStyle = i % 2 ? '#8a7a28' : '#2b3037';
        TCX.fillRect(x + 10 + i * 12, y + 20, 6, 7);
      }
      TCX.restore();
      TCX.fillStyle = '#5a5330';
      TCX.font = 'bold 9px sans-serif';
      TCX.fillText('ГАЗ', x + CFG.CW / 2 - 10, y + 62);
    }
  }

  /* ---- грязные клетки: перерисовка ---- */
  function markDirty(c, r, withNb) {
    dirty.add(c + ',' + r);
    if (withNb) {
      dirty.add((c + 1) + ',' + r); dirty.add((c - 1) + ',' + r);
      dirty.add(c + ',' + (r + 1)); dirty.add(c + ',' + (r - 1));
    }
  }
  function flushDirty() {
    if (!dirty.size || !TCX) return;
    for (const key of dirty) {
      const [c, r] = key.split(',').map(Number);
      if (c < 0 || r < 0 || c >= CFG.COLS || r >= CFG.ROWS) continue;
      drawCellBake(G.grid[r][c], c, r);
    }
    dirty.clear();
  }

  /* ================= камера / видимость ================= */
  function camTransform(c2) {
    c2.translate(W / 2, H / 2);
    c2.scale(G.cam.z, G.cam.z);
    c2.translate(-G.cam.x, -G.cam.y);
  }
  function visRect() {
    const hw = W / 2 / G.cam.z, hh = H / 2 / G.cam.z;
    return { x0: G.cam.x - hw, y0: G.cam.y - hh, x1: G.cam.x + hw, y1: G.cam.y + hh };
  }

  /* ================= небо и внешний мир ================= */
  function drawSky() {
    const day = (G.time.hour + G.time.min / 60);
    const dawn = clamp(1 - Math.abs(day - 7) / 3, 0, 1) * 0.5 + clamp(1 - Math.abs(day - 18) / 3, 0, 1) * 0.4;
    const bliz = G.bliz.int;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const mix = (a, b, t) => a + (b - a) * t;
    const r0 = mix(16, 44, dawn * 0.6), g0 = mix(22, 42, dawn * 0.4), b0 = mix(34, 48, dawn * 0.3);
    g.addColorStop(0, `rgb(${r0 | 0},${g0 | 0},${b0 | 0})`);
    g.addColorStop(1, `rgb(${mix(56, 74, dawn) * (1 - bliz * 0.3) | 0},${mix(64, 74, dawn) | 0},${mix(80, 84, dawn) | 0})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (bliz > 0.02) { ctx.fillStyle = `rgba(190,200,215,${bliz * 0.13})`; ctx.fillRect(0, 0, W, H); }

    // дальние хребты
    if (!ridges) {
      const rng = mulberry32(1234);
      ridges = [0, 1].map(li => {
        const pts = [];
        for (let x = -200; x <= 3400; x += 60)
          pts.push({ x, y: 360 - li * 120 + Math.sin(x * 0.004 + li * 7) * 90 + rng() * 60 });
        return pts;
      });
    }
    for (let li = 0; li < 2; li++) {
      ctx.fillStyle = ['rgba(28,36,48,0.5)', 'rgba(20,27,38,0.72)'][li];
      ctx.beginPath();
      const par = 0.16 + li * 0.14;
      const off = (G.cam.x * par) % 3400;
      ctx.moveTo(0, H);
      for (let sx = -80; sx <= W + 80; sx += 8) {
        const wx = sx + G.cam.x * par;
        const idx = ((wx / 60) | 0) + 50;
        const p = ridges[li][((idx % ridges[li].length) + ridges[li].length) % ridges[li].length];
        ctx.lineTo(sx, p.y - G.cam.y * 0.1 + 220);
      }
      ctx.lineTo(W, H);
      ctx.fill();
    }
  }

  function drawOutside() {
    const gy = cellFY(CFG.ER);
    // снежный склон слева от скалы
    ctx.beginPath();
    ctx.moveTo(CFG.FACE_X - 2, gy + 6);
    ctx.lineTo(-900, gy + 90);
    ctx.lineTo(-900, 2400);
    ctx.lineTo(CFG.FACE_X - 2, 2400);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, gy - 20, 0, gy + 300);
    sg.addColorStop(0, '#dde5ee');
    sg.addColorStop(0.4, '#c3cedd');
    sg.addColorStop(1, '#9fb0c4');
    ctx.fillStyle = sg;
    ctx.fill();
    // бугры наметённого снега
    ctx.fillStyle = 'rgba(240,246,252,0.5)';
    for (let i = 0; i < 8; i++) {
      const bx = -760 + i * 100, by = gy + 24 + i * 8;
      ctx.beginPath(); ctx.ellipse(bx, by, 60, 7, 0, 0, 7); ctx.fill();
    }
    // тени от скалы
    ctx.fillStyle = 'rgba(40,52,70,0.25)';
    ctx.beginPath();
    ctx.moveTo(CFG.FACE_X - 2, gy);
    ctx.lineTo(CFG.FACE_X - 170, gy + 34);
    ctx.lineTo(CFG.FACE_X - 2, gy + 60);
    ctx.fill();
    // ели
    if (!pines.length) {
      const rng = mulberry32(555);
      for (let i = 0; i < 7; i++) pines.push({ x: -700 + rng() * 620, s: 0.7 + rng() * 0.8 });
    }
    for (const p of pines) {
      const px = p.x, py = gy + (p.x + 900) / 900 * 80, s = p.s;
      ctx.fillStyle = '#15211c';
      for (let l = 0; l < 3; l++) {
        const w = (26 - l * 7) * s, h = 20 * s, yy = py - l * 22 * s;
        ctx.beginPath(); ctx.moveTo(px - w / 2, yy); ctx.lineTo(px + w / 2, yy); ctx.lineTo(px, yy - h); ctx.fill();
      }
      ctx.fillStyle = 'rgba(230,238,246,0.8)';
      ctx.beginPath(); ctx.moveTo(px - 5 * s, py - 66 * s); ctx.lineTo(px + 5 * s, py - 66 * s); ctx.lineTo(px, py - 76 * s); ctx.fill();
    }
  }

  /* ================= клетки: динамика ================= */
  function drawLadders(vr) {
    ctx.strokeStyle = 'rgba(120,130,142,0.8)';
    ctx.lineWidth = 2;
    const c0 = Math.max(0, Math.floor((vr.x0 - CFG.FACE_X) / CFG.CW)), c1 = Math.min(CFG.COLS - 1, Math.ceil((vr.x1 - CFG.FACE_X) / CFG.CW));
    const r0 = Math.max(0, Math.floor((vr.y0 - CFG.TOP_Y) / CFG.CH)), r1 = Math.min(CFG.ROWS - 1, Math.ceil((vr.y1 - CFG.TOP_Y) / CFG.CH));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const cell = cellAt(c, r);
      if (!cell || !isOpen(cell)) continue;
      const up = isOpen(cellAt(c, r - 1)) || (cellAt(c, r - 1) && cellAt(c, r - 1).t === 'debris');
      const dn = isOpen(cellAt(c, r + 1)) || (cellAt(c, r + 1) && cellAt(c, r + 1).t === 'debris');
      if (!up && !dn) continue;
      const x = cellCX(c), y0 = cellY(r) + 15, y1 = cellY(r) + CFG.CH - 6;
      ctx.beginPath();
      ctx.moveTo(x - 8, y0); ctx.lineTo(x - 8, y1);
      ctx.moveTo(x + 8, y0); ctx.lineTo(x + 8, y1);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let yy = y0 + 4; yy < y1; yy += 13) { ctx.moveTo(x - 8, yy); ctx.lineTo(x + 8, yy); }
      ctx.stroke();
      ctx.lineWidth = 2;
    }
  }

  function drawDoor(dcell, c, r) {
    const pk = dcell.pk;
    // найти смежную открытую/раскапываемую клетку
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let acc = null;
    for (const [dc, dr] of nb) {
      const n = cellAt(c + dc, r + dr);
      if (n && (isOpen(n) || n.t === 'debris') && n.disc) { acc = { c: c + dc, r: r + dr }; break; }
    }
    if (!acc) return;
    const ex = (cellX(c) + CFG.CW / 2 + cellX(acc.c) + CFG.CW / 2) / 2;
    const ey = (cellY(r) + CFG.CH / 2 + cellY(acc.r) + CFG.CH / 2) / 2;
    const horiz = acc.r === r;
    ctx.save();
    ctx.translate(ex, ey);
    if (!horiz) ctx.rotate(Math.PI / 2);
    // рама-портал
    ctx.fillStyle = '#31383f';
    ctx.fillRect(-9, -42, 18, 84);
    ctx.strokeStyle = '#12161b';
    ctx.strokeRect(-9, -42, 18, 84);
    // полосы опасности
    ctx.save();
    ctx.beginPath(); ctx.rect(-9, -42, 18, 84); ctx.clip();
    for (let i = -3; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#7a6c26' : '#22262c';
      ctx.fillRect(-10 + i * 8, -42, 5, 84);
    }
    ctx.restore();
    // круглая гермодверь
    const prog = dcell.door.state === 'sealed' ? 0 : clamp(dcell.door.prog / CFG.DOOR_HP, 0, 1.15);
    const slide = prog * 60;
    ctx.save();
    ctx.beginPath(); ctx.rect(-11, -44, 22, 88); ctx.clip();
    ctx.translate(slide, 0);
    ctx.fillStyle = '#3c4450';
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.fill();
    ctx.strokeStyle = '#191e24'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = '#565f6b';
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + 0.2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); ctx.lineTo(Math.cos(a) * 27, Math.sin(a) * 27); ctx.stroke();
    }
    ctx.fillStyle = '#4a5563';
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, 7); ctx.fill();
    ctx.fillStyle = '#20242a';
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, 7); ctx.fill();
    // жёлтые дуги
    ctx.strokeStyle = '#8a7a28'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 24, 0.3, 1.3); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 24, Math.PI + 0.3, Math.PI + 1.3); ctx.stroke();
    ctx.restore();
    // сигнальная лампа
    const blink = (Math.sin(G.t * 4) > 0);
    ctx.fillStyle = dcell.door.state === 'open' ? '#3fbf5f' : (blink ? '#ff5140' : '#662a24');
    ctx.beginPath(); ctx.arc(0, -38, 3.2, 0, 7); ctx.fill();
    ctx.restore();
  }

  /* ================= оборудование комнат ================= */
  function drawRoom(room) {
    const x = cellX(room.c), y = cellY(room.r);
    const fx = x + CFG.CW / 2, fy = y + CFG.CH * 0.75;
    const on = !G.deficit && room.built;
    const t = G.t;
    ctx.save();
    if (!room.built) {
      // стройка: каркас
      ctx.strokeStyle = '#6a5a3a'; ctx.lineWidth = 2;
      ctx.strokeRect(x + 10, y + 18, CFG.CW - 20, 52);
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 44); ctx.lineTo(x + CFG.CW - 10, y + 44);
      ctx.moveTo(x + CFG.CW / 2, y + 18); ctx.lineTo(x + CFG.CW / 2, y + 70);
      ctx.stroke();
      ctx.fillStyle = '#4a4432';
      ctx.fillRect(x + 14, y + 66, (CFG.CW - 28) * clamp(room.prog / CFG.BUILD_T, 0, 1), 5);
      ctx.restore();
      return;
    }
    switch (room.type) {
      case 'gen': {
        // дизель-генератор
        ctx.fillStyle = '#3a332c';
        ctx.fillRect(x + 10, y + 66, CFG.CW - 20, 8);
        ctx.fillStyle = '#4a4438';
        ctx.fillRect(x + 18, y + 34, 64, 32);
        ctx.fillStyle = '#37332a';
        for (let i = 0; i < 3; i++) ctx.fillRect(x + 24 + i * 18, y + 30, 12, 6);
        // выхлоп
        ctx.fillStyle = '#2e2a24';
        ctx.fillRect(x + 70, y + 12, 9, 24);
        if (on && Math.random() < G.sdt * 3) spawnFX('smoke', { x: x + 74, y: y + 12 }, 1);
        // маховик
        const spin = on ? t * 5 : 0;
        ctx.fillStyle = '#57503f';
        ctx.beginPath(); ctx.arc(x + 34, y + 52, 11, 0, 7); ctx.fill();
        ctx.strokeStyle = '#211d17'; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const a = spin + i * 2.09;
          ctx.beginPath(); ctx.moveTo(x + 34, y + 52);
          ctx.lineTo(x + 34 + Math.cos(a) * 10, y + 52 + Math.sin(a) * 10); ctx.stroke();
        }
        // манометр
        ctx.fillStyle = '#20242a';
        ctx.beginPath(); ctx.arc(x + 62, y + 46, 6.5, 0, 7); ctx.fill();
        ctx.strokeStyle = '#9fb3c8'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x + 62, y + 46);
        const na = on ? -2.2 + Math.sin(t * 2) * 0.3 : 2.4;
        ctx.lineTo(x + 62 + Math.cos(na) * 5, y + 46 + Math.sin(na) * 5); ctx.stroke();
        // индикаторы
        for (let i = 0; i < 3; i++) {
          const lit = on && (Math.sin(t * (3 + i) + i * 2) > -0.4);
          ctx.fillStyle = G.deficit ? (lit ? '#ff5140' : '#3a1512') : (lit ? '#7fd97f' : '#143a16');
          ctx.beginPath(); ctx.arc(x + 26 + i * 14, y + 70, 2.4, 0, 7); ctx.fill();
        }
        // кабели
        ctx.strokeStyle = '#1a1d22'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x + 80, y + 40); ctx.quadraticCurveTo(x + 96, y + 30, x + 98, y + 14); ctx.stroke();
        break;
      }
      case 'filter': {
        ctx.fillStyle = '#2e3d46';
        ctx.fillRect(x + 16, y + 26, 68, 44);
        ctx.fillStyle = '#243038';
        ctx.fillRect(x + 16, y + 26, 68, 6);
        // вентилятор
        const spin = on ? t * 7 : t * 0.4;
        ctx.fillStyle = '#1a2229';
        ctx.beginPath(); ctx.arc(x + 40, y + 50, 15, 0, 7); ctx.fill();
        ctx.strokeStyle = '#5a6f80'; ctx.lineWidth = 2.5;
        for (let i = 0; i < 4; i++) {
          const a = spin + i * 1.57;
          ctx.beginPath();
          ctx.moveTo(x + 40, y + 50);
          ctx.quadraticCurveTo(x + 40 + Math.cos(a) * 8, y + 50 + Math.sin(a) * 8, x + 40 + Math.cos(a + 0.7) * 13, y + 50 + Math.sin(a + 0.7) * 13);
          ctx.stroke();
        }
        ctx.strokeStyle = '#39434c'; ctx.lineWidth = 1;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x + 27 + i * 9, y + 36); ctx.lineTo(x + 27 + i * 9, y + 64); ctx.stroke(); }
        // баллоны с уровнем O2
        const lev = G.R.o2 / Math.max(1, G.R.o2max);
        for (let i = 0; i < 2; i++) {
          const bx = x + 62 + i * 13;
          ctx.fillStyle = '#1d2730';
          ctx.fillRect(bx, y + 30, 10, 36);
          ctx.fillStyle = '#3fb5c9';
          ctx.fillRect(bx + 1, y + 30 + 34 * (1 - lev), 8, 34 * lev);
        }
        if (on && Math.random() < G.sdt * 2) spawnFX('steam', { x: x + 30, y: y + 30 }, 1);
        break;
      }
      case 'living': {
        const beds = room.level + 1;
        for (let i = 0; i < Math.min(beds, 3); i++) {
          const bx = x + 12 + i * 32;
          ctx.fillStyle = '#4a3d2c';
          ctx.fillRect(bx, y + 52, 26, 6);
          ctx.fillRect(bx, y + 58, 3, 14); ctx.fillRect(bx + 23, y + 58, 3, 14);
          ctx.fillStyle = ['#6a5a3a', '#4a5a6a', '#5a4a5a'][i % 3];
          ctx.fillRect(bx + 2, y + 48, 22, 5);
          ctx.fillStyle = '#8a8070';
          ctx.fillRect(bx + 2, y + 48, 7, 5);
        }
        // обогреватель
        ctx.fillStyle = '#3a2f26';
        ctx.fillRect(x + CFG.CW - 22, y + 56, 14, 18);
        if (on) {
          ctx.fillStyle = `rgba(255,150,60,${0.3 + Math.sin(t * 3) * 0.12})`;
          ctx.fillRect(x + CFG.CW - 20, y + 60, 10, 12);
        }
        // постер
        ctx.fillStyle = '#4a4438';
        ctx.fillRect(x + 14, y + 20, 16, 12);
        ctx.fillStyle = '#6a5a4a';
        ctx.fillRect(x + 16, y + 22, 12, 8);
        break;
      }
      case 'work': {
        // верстак
        ctx.fillStyle = '#4a3d28';
        ctx.fillRect(x + 12, y + 52, 56, 7);
        ctx.fillStyle = '#332b1e';
        ctx.fillRect(x + 16, y + 59, 6, 15); ctx.fillRect(x + 56, y + 59, 6, 15);
        // тиски
        ctx.fillStyle = '#5a6470';
        ctx.fillRect(x + 20, y + 46, 10, 7);
        // инструменты на стене
        ctx.strokeStyle = '#6a7684'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x + 18, y + 22); ctx.lineTo(x + 30, y + 30); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + 34, y + 22); ctx.lineTo(x + 34, y + 32); ctx.stroke();
        // ящики с деталями
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = '#3d3829';
          ctx.fillRect(x + 74 + i * 11, y + 60 - i * 0, 10, 10);
        }
        // оружейная стойка: арсенал
        ctx.fillStyle = '#2b323a';
        ctx.fillRect(x + 70, y + 18, 32, 22);
        for (let i = 0; i < Math.min(G.R.arsenal, 4); i++) {
          ctx.strokeStyle = '#77828e'; ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(x + 74 + i * 7, y + 36); ctx.lineTo(x + 78 + i * 7, y + 22); ctx.stroke();
        }
        break;
      }
      case 'med': {
        // койка
        ctx.fillStyle = '#dfe4e8';
        ctx.fillRect(x + 14, y + 52, 40, 6);
        ctx.fillStyle = '#8a929a';
        ctx.fillRect(x + 14, y + 58, 3, 14); ctx.fillRect(x + 51, y + 58, 3, 14);
        ctx.fillStyle = '#eef2f5';
        ctx.fillRect(x + 14, y + 49, 10, 4);
        // стойка капельницы
        ctx.strokeStyle = '#6a7684'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x + 64, y + 70); ctx.lineTo(x + 64, y + 28); ctx.stroke();
        ctx.fillStyle = '#3fbf5f';
        ctx.fillRect(x + 61, y + 30, 6, 10);
        // монитор
        ctx.fillStyle = '#101820';
        ctx.fillRect(x + 74, y + 24, 26, 18);
        ctx.strokeStyle = '#4fd97f'; ctx.lineWidth = 1.3;
        ctx.beginPath();
        const bl = (t * 2) % 1;
        ctx.moveTo(x + 76, y + 33);
        ctx.lineTo(x + 76 + 8 * bl, y + 33);
        if (bl > 0.3 && bl < 0.4) ctx.lineTo(x + 76 + 9, y + 27);
        ctx.lineTo(x + 98, y + 33);
        ctx.stroke();
        // шкафчик с крестом
        ctx.fillStyle = '#dfe4e8';
        ctx.fillRect(x + 12, y + 20, 14, 14);
        ctx.fillStyle = '#d0453a';
        ctx.fillRect(x + 17, y + 23, 4, 8); ctx.fillRect(x + 15, y + 25, 8, 4);
        break;
      }
      case 'turret': {
        // опора турели
        ctx.fillStyle = '#2b323a';
        ctx.fillRect(x + 40, y + 60, 22, 10);
        ctx.fillStyle = '#39434e';
        ctx.fillRect(x + 46, y + 44, 10, 18);
        const aim = room.aim;
        ctx.save();
        ctx.translate(x + 51, y + 44);
        ctx.rotate(aim);
        ctx.fillStyle = '#4a5563';
        ctx.fillRect(-6, -5, 14, 10);
        ctx.fillStyle = '#2e353d';
        ctx.fillRect(6, -2.5, 18, 5);
        ctx.restore();
        // ящик с патронами
        ctx.fillStyle = '#3d3a2c';
        ctx.fillRect(x + 14, y + 62, 16, 10);
        ctx.fillStyle = '#8a7a28';
        ctx.fillRect(x + 16, y + 64, 12, 2);
        break;
      }
    }
    ctx.restore();
  }

  function drawLampFixture(x, y, warm) {
    ctx.fillStyle = '#3a424c';
    ctx.fillRect(x - 7, y, 14, 5);
    const lit = !G.deficit;
    ctx.fillStyle = lit ? (warm ? '#ffd9a0' : '#bfe4ff') : '#404852';
    ctx.fillRect(x - 5, y + 4, 10, 3);
  }

  /* ================= шлюз ================= */
  function drawAirlock() {
    const ER = CFG.ER;
    const x0 = CFG.FACE_X - 66, y0 = cellY(ER) - 14, w = 70, h = CFG.CH + 16;
    // плита на лице скалы
    ctx.fillStyle = '#3a424b';
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = '#20262d'; ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, w, h);
    // болты
    ctx.fillStyle = '#20262d';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.arc(x0 + 8, y0 + 10 + i * (h - 20) / 3, 2.4, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x0 + w - 8, y0 + 10 + i * (h - 20) / 3, 2.4, 0, 7); ctx.fill();
    }
    // трафарет
    ctx.save();
    ctx.translate(x0 + 12, y0 + 8);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(200,210,220,0.75)';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('СКАЛА-0', 0, 0);
    ctx.restore();
    // круглая дверь: створки разъезжаются
    const cx0 = x0 + w / 2, cy0 = y0 + h / 2;
    const open = doorOpen;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx0, cy0, 42, 0, 7); ctx.clip();
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * open * 40, 0);
      ctx.fillStyle = '#46505c';
      ctx.beginPath();
      ctx.moveTo(cx0, cy0 - 42);
      ctx.arc(cx0, cy0, 42, -Math.PI / 2, Math.PI / 2, side < 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#20262d'; ctx.lineWidth = 2.5;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(cx0, cy0, 42 * i / 3.6, -Math.PI / 2, Math.PI / 2, side < 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
    // кольцо
    ctx.strokeStyle = '#2a3138'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx0, cy0, 44, 0, 7); ctx.stroke();
    ctx.fillStyle = '#565f6a';
    ctx.beginPath(); ctx.arc(cx0, cy0, 7, 0, 7); ctx.fill();
    // лампа статуса
    const st = G.raid.on ? (Math.sin(G.t * 6) > 0 ? '#ff5140' : '#511a15')
      : (G.raid.doorHp < CFG.RAID_DOOR_HP ? '#ffb454' : '#3fbf5f');
    ctx.fillStyle = st;
    ctx.beginPath(); ctx.arc(cx0, y0 - 5, 4, 0, 7); ctx.fill();
    ctx.strokeStyle = '#20262d';
    ctx.strokeRect(cx0 - 6, y0 - 10, 12, 10);
    // полосы у основания + снег
    ctx.fillStyle = '#8a7a28';
    ctx.fillRect(x0, y0 + h - 6, w, 6);
    ctx.fillStyle = 'rgba(226,234,244,0.9)';
    ctx.fillRect(x0 - 4, y0 - 8, w + 8, 7);
    // внешняя турель
    const aim = G.turretAim === undefined ? -0.3 : G.turretAim;
    ctx.fillStyle = '#2b323a';
    ctx.fillRect(x0 + 22, y0 - 26, 26, 14);
    ctx.save();
    ctx.translate(x0 + 35, y0 - 28);
    ctx.rotate(aim);
    ctx.fillStyle = '#4a5563';
    ctx.fillRect(-7, -6, 16, 12);
    ctx.fillStyle = '#2e353d';
    ctx.fillRect(7, -3, 20, 6);
    ctx.restore();
  }

  /* ================= жители и мародёры ================= */
  function drawCitizen(cit) {
    const x = cit.px, y = cit.py;
    const z = G.cam.z;
    const rest = cit.task === 'rest' && !cit.moving;
    const climb = cit.climb && cit.moving;
    const walk = cit.moving ? Math.sin(cit.animT * 2.2) : 0;
    const roleCol = cit.task === 'guard' ? '#3d4854' : cit.task === 'medic' ? '#c9d1d7' : '#a87828';
    const helmCol = cit.task === 'guard' ? '#2e3742' : cit.task === 'medic' ? '#e8ecef' : '#d8a531';
    ctx.save();
    ctx.translate(x, y);
    if (z > 0.35) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(0, 1, 9, 2.6, 0, 0, 7); ctx.fill();
    }
    if (rest) {
      // лежит
      ctx.fillStyle = roleCol;
      ctx.fillRect(-9, -7, 20, 6);
      ctx.beginPath(); ctx.arc(12, -6, 4.5, 0, 7); ctx.fill();
      ctx.fillStyle = helmCol;
      ctx.fillRect(9, -11, 7, 4);
      ctx.restore();
      return;
    }
    const bob = cit.moving ? Math.abs(walk) * 1.6 : Math.sin(G.t * 1.6 + cit.id) * 0.5;
    // ноги
    if (climb) {
      ctx.strokeStyle = '#2c333c'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-2, -12); ctx.lineTo(-5, -2 + Math.sin(cit.animT * 3) * 3);
      ctx.moveTo(2, -12); ctx.lineTo(5, -2 - Math.sin(cit.animT * 3) * 3);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#2c333c'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-1, -12); ctx.lineTo(-3 - walk * 4, 0);
      ctx.moveTo(1, -12); ctx.lineTo(3 + walk * 4, 0);
      ctx.stroke();
    }
    // корпус
    ctx.fillStyle = roleCol;
    ctx.fillRect(-5, -22 - bob, 10, 12);
    if (cit.task === 'guard') { ctx.fillStyle = '#a03a30'; ctx.fillRect(-5, -18 - bob, 10, 2.4); }
    if (cit.task === 'medic') { ctx.fillStyle = '#d0453a'; ctx.fillRect(-1.6, -19 - bob, 3.2, 3.2); ctx.fillRect(-2.6, -18 - bob, 5.2, 1.4); }
    // голова + шлем
    ctx.fillStyle = '#c9a181';
    ctx.beginPath(); ctx.arc(0, -26 - bob, 4.4, 0, 7); ctx.fill();
    ctx.fillStyle = helmCol;
    ctx.beginPath(); ctx.arc(0, -27 - bob, 4.8, Math.PI, 0); ctx.fill();
    ctx.fillRect(-4.8, -27 - bob, 9.6, 2);
    // фонарь
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath(); ctx.arc(cit.face * 3.6, -26.4 - bob, 1.7, 0, 7); ctx.fill();
    // инструмент / оружие
    const vib = cit.task === 'dig' && !cit.moving ? Math.sin(G.t * 40) * 1.3 : 0;
    if (cit.task === 'dig' || cit.task === 'door') {
      ctx.fillStyle = '#4a5563';
      ctx.fillRect(cit.face * 8 + vib, -22 - bob, cit.face * 10, 4);
      ctx.fillStyle = '#2e353d';
      ctx.fillRect(cit.face * 16 + vib, -23 - bob, cit.face * 6, 6);
    } else if (cit.task === 'mine') {
      const sw = Math.sin(cit.animT * 2.4) * 0.6;
      ctx.save();
      ctx.translate(cit.face * 7, -20 - bob);
      ctx.rotate(cit.face * (0.6 + sw));
      ctx.strokeStyle = '#77828e'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(10, -6); ctx.stroke();
      ctx.fillStyle = '#5a6470';
      ctx.beginPath(); ctx.arc(10, -6, 3.4, -1.2, 1.2); ctx.fill();
      ctx.restore();
    } else if (cit.task === 'guard' || cit.weapon) {
      ctx.strokeStyle = '#3a414c'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cit.face * 2, -18 - bob);
      ctx.lineTo(cit.face * 14, -21 - bob);
      ctx.stroke();
    } else if (cit.task === 'build' || cit.task === 'work') {
      ctx.strokeStyle = '#77828e'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cit.face * 4, -18 - bob); ctx.lineTo(cit.face * 11, -24 - bob);
      ctx.stroke();
    } else if (cit.task === 'medic') {
      ctx.fillStyle = '#dfe4e8';
      ctx.fillRect(cit.face * 6 - 3, -20 - bob, 7, 5);
    }
    // индикатор HP
    if (cit.hp < 99.5) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(-9, -36 - bob, 18, 3);
      ctx.fillStyle = cit.hp > 50 ? '#7fd97f' : cit.hp > 25 ? '#ffb454' : '#ff5140';
      ctx.fillRect(-8.5, -35.5 - bob, 17 * clamp(cit.hp / 100, 0, 1), 2);
    }
    // имя
    if (z > 0.85) {
      ctx.fillStyle = 'rgba(200,214,226,0.85)';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cit.name, 0, -40 - bob);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  function drawRaider(rd) {
    const x = rd.x, y = rd.y;
    const walk = rd.state === 'approach' || rd.state === 'flee' || rd.state === 'inside' ? Math.sin(rd.animT * 2) : 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(0, 1, 9, 2.6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#1d2126'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-1, -12); ctx.lineTo(-3 - walk * 4, 0);
    ctx.moveTo(1, -12); ctx.lineTo(3 + walk * 4, 0);
    ctx.stroke();
    ctx.fillStyle = '#2a2f36';
    ctx.fillRect(-6, -23, 12, 13);
    ctx.fillStyle = '#1f242a';
    ctx.beginPath(); ctx.arc(0, -27, 4.6, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff4030';
    ctx.beginPath(); ctx.arc(2.4, -27, 1.6, 0, 7); ctx.fill();
    ctx.strokeStyle = '#3a414c'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(2, -19); ctx.lineTo(15, -22); ctx.stroke();
    if (rd.hp < rd.maxhp) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(-9, -36, 18, 3);
      ctx.fillStyle = '#ff5140';
      ctx.fillRect(-8.5, -35.5, 17 * clamp(rd.hp / rd.maxhp, 0, 1), 2);
    }
    ctx.restore();
  }

  /* ================= эффекты ================= */
  function drawFX() {
    for (const f of G.fx) {
      const a = clamp(f.life / f.max, 0, 1);
      switch (f.type) {
        case 'spark':
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = `rgba(255,${160 + a * 60 | 0},60,${a})`;
          ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
          ctx.globalCompositeOperation = 'source-over';
          break;
        case 'chip':
          ctx.fillStyle = `rgba(120,126,136,${a})`;
          ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
          break;
        case 'dust':
          ctx.fillStyle = `rgba(110,104,92,${a * 0.35})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1.6 - a * 0.6), 0, 7); ctx.fill();
          break;
        case 'smoke':
          ctx.fillStyle = `rgba(70,72,76,${a * 0.3})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1.8 - a * 0.8), 0, 7); ctx.fill();
          break;
        case 'steam':
          ctx.fillStyle = `rgba(159,179,200,${a * 0.3})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1.5 - a * 0.5), 0, 7); ctx.fill();
          break;
        case 'muzzle':
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = `rgba(255,240,180,${a})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.size * a, 0, 7); ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
          break;
        case 'blood':
          ctx.fillStyle = `rgba(122,29,29,${a})`;
          ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
          break;
        case 'gas':
          ctx.fillStyle = `rgba(89,194,106,${a * 0.22})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1.7 - a * 0.7), 0, 7); ctx.fill();
          break;
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const s of G.shots) {
      const a = s.life / s.max;
      ctx.strokeStyle = `rgba(255,230,150,${a * 0.9})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ================= снег ================= */
  function initSnow() {
    snow1 = []; snow2 = [];
    for (let i = 0; i < 130; i++) snow1.push({ x: rf(-900, CFG.FACE_X + 500), y: rf(-100, 1400), v: rf(14, 30), d: rf(-10, 26) });
    for (let i = 0; i < 90; i++) snow2.push({ x: rf(-900, CFG.FACE_X + 500), y: rf(-100, 1400), v: rf(38, 70), d: rf(-16, 44), s: rf(1.4, 2.6) });
  }
  function updateSnow(sdt) {
    const wind = 40 + G.bliz.int * 300;
    const n1 = G.bliz.int > 0.5 ? 130 : 90, n2 = G.bliz.int > 0.5 ? 90 : 60;
    for (let i = 0; i < n1; i++) {
      const f = snow1[i];
      f.y += f.v * sdt; f.x += (f.d + wind * 0.4) * sdt;
      if (f.y > 1500) { f.y = -60; f.x = rf(-900, CFG.FACE_X + 500); }
      if (f.x > CFG.FACE_X + 560) f.x = -880;
    }
    for (let i = 0; i < n2; i++) {
      const f = snow2[i];
      f.y += f.v * sdt; f.x += (f.d + wind) * sdt;
      if (f.y > 1500) { f.y = -60; f.x = rf(-900, CFG.FACE_X + 500); }
      if (f.x > CFG.FACE_X + 560) f.x = -880;
    }
  }
  function drawSnow(layer, n, col) {
    ctx.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const f = layer[i];
      ctx.fillRect(f.x, f.y, f.s || 1.2, f.s || 1.2);
    }
  }

  /* ================= освещение ================= */
  function buildLights() {
    const lights = [];
    const deficit = G.deficit;
    if (!deficit) {
      // шлюз
      lights.push({ x: CFG.FACE_X - 20, y: cellCY(CFG.ER), r: 185, col: '190,215,255', a: 0.85 });
      for (const room of G.rooms.values()) {
        if (!room.built) continue;
        const warm = ROOMS[room.type].warm;
        lights.push({
          x: cellCX(room.c), y: cellY(room.r) + 20,
          r: 128 + room.level * 24,
          col: warm ? '255,190,110' : '170,214,255', a: 0.85
        });
      }
      for (const lc of G.lampCells) {
        if (lc.c < 0) continue;
        lights.push({ x: cellCX(lc.c), y: cellY(lc.r) + 19, r: 80, col: '170,205,240', a: 0.5 });
      }
    } else {
      // аварийные красные маячки
      const blink = Math.sin(G.t * 5) > 0;
      if (blink) {
        for (const room of G.rooms.values()) {
          if (!room.built) continue;
          lights.push({ x: cellCX(room.c), y: cellY(room.r) + 18, r: 110, col: '255,60,40', a: 0.8 });
        }
        lights.push({ x: CFG.FACE_X - 20, y: cellCY(CFG.ER), r: 150, col: '255,60,40', a: 0.9 });
      }
    }
    // свечения особых отсеков
    for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
      const cell = G.grid[r][c];
      if (cell.t === 'pocket' && cell.pk && cell.pk.opened) {
        const px = cellCX(c), py = cellCY(r);
        if (cell.pk.kind === 'ore' && cell.pk.amount > 0)
          lights.push({ x: px, y: py, r: 95, col: '110,235,160', a: 0.5 });
        if (cell.pk.kind === 'lab' && !cell.pk.looted)
          lights.push({ x: px, y: py - 12, r: 70, col: '120,255,150', a: 0.45 });
        if (cell.pk.kind === 'gas' && cell.pk.leak)
          lights.push({ x: px, y: py, r: 110, col: '110,235,120', a: 0.4 });
      }
    }
    // жители: фонарь + луч
    for (const cit of G.citizens) {
      if (cit.exp && (cit.exp.stage === 'away')) continue;
      const dark = isDarkAt(cit.px, cit.py - 20);
      lights.push({ x: cit.px, y: cit.py - 24, r: 46, col: '255,236,190', a: 0.6 });
      if (dark || deficit || cit.exp) {
        let dx = cit.face, dy = 0;
        if (cit.climb && cit.moving) { dx = 0; dy = cit.path[0] && cit.path[0].r < cit.r ? -1 : 1; }
        lights.push({
          cone: true, x: cit.px + dx * 4, y: cit.py - 24,
          dx, dy, len: 185, spread: 0.46, col: '255,235,180', a: 0.9
        });
      }
    }
    // тревога: пульс шлюза
    if (G.raid.on) {
      const p = 0.5 + 0.5 * Math.sin(G.t * 6);
      lights.push({ x: CFG.FACE_X - 20, y: cellCY(CFG.ER), r: 130 + p * 60, col: '255,60,40', a: 0.5 + p * 0.4 });
    }
    return lights;
  }
  function isDarkAt(x, y) {
    // есть ли поблизости активный стационарный свет
    if (G.deficit) return true;
    for (const room of G.rooms.values()) {
      if (!room.built) continue;
      const r = 128 + room.level * 24;
      if (dist2(x, y, cellCX(room.c), cellY(room.r) + 20) < r * r * 0.5) return false;
    }
    for (const lc of G.lampCells)
      if (dist2(x, y, cellCX(lc.c), cellY(lc.r) + 19) < 80 * 80 * 0.5) return false;
    if (dist2(x, y, CFG.FACE_X - 20, cellCY(CFG.ER)) < 185 * 185 * 0.5) return false;
    return true;
  }

  function composeLighting(vr) {
    const lights = buildLights();
    const scale = LS * dpr;
    LCX.setTransform(1, 0, 0, 1, 0, 0);
    LCX.clearRect(0, 0, LC.width, LC.height);
    LCX.setTransform(scale, 0, 0, scale, 0, 0);
    LCX.translate(W / 2, H / 2);
    LCX.scale(G.cam.z, G.cam.z);
    LCX.translate(-G.cam.x, -G.cam.y);

    // темнота
    const dark = G.deficit ? 'rgba(28,6,7,0.94)' : 'rgba(5,8,14,0.93)';
    LCX.fillStyle = dark;
    LCX.fillRect(vr.x0 - 50, vr.y0 - 50, vr.x1 - vr.x0 + 100, vr.y1 - vr.y0 + 100);

    // внешнему миру — сумеречная видимость
    LCX.save();
    LCX.globalCompositeOperation = 'destination-out';
    const og = LCX.createLinearGradient(CFG.FACE_X + 60, 0, -700, 0);
    const outA = 0.55 * (1 - G.bliz.int * 0.5);
    og.addColorStop(0, `rgba(255,255,255,${outA})`);
    og.addColorStop(1, `rgba(255,255,255,${outA * 0.5})`);
    LCX.fillStyle = og;
    LCX.fillRect(-1400, vr.y0 - 100, 1400 + CFG.FACE_X + 60, vr.y1 - vr.y0 + 200);
    LCX.restore();

    // вырезание светом
    LCX.save();
    LCX.globalCompositeOperation = 'destination-out';
    for (const L of lights) {
      if (L.cone) {
        LCX.save();
        LCX.beginPath();
        const ang = Math.atan2(L.dy, L.dx);
        const s = L.spread;
        LCX.moveTo(L.x, L.y);
        LCX.arc(L.x, L.y, L.len, ang - s, ang + s);
        LCX.closePath();
        LCX.clip();
        const g = LCX.createRadialGradient(L.x, L.y, 6, L.x, L.y, L.len);
        g.addColorStop(0, `rgba(255,255,255,${L.a})`);
        g.addColorStop(0.75, `rgba(255,255,255,${L.a * 0.45})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        LCX.fillStyle = g;
        LCX.fillRect(L.x - L.len, L.y - L.len, L.len * 2, L.len * 2);
        LCX.restore();
      } else {
        const g = LCX.createRadialGradient(L.x, L.y, 2, L.x, L.y, L.r);
        g.addColorStop(0, `rgba(255,255,255,${L.a})`);
        g.addColorStop(0.55, `rgba(255,255,255,${L.a * 0.55})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        LCX.fillStyle = g;
        LCX.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
      }
    }
    LCX.restore();

    // наложить темноту на сцену
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(LC, 0, 0, W, H);

    // непройденные клетки — глухая тьма
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camTransform(ctx);
    ctx.fillStyle = 'rgba(3,5,9,0.93)';
    const c0 = Math.max(0, Math.floor((vr.x0 - CFG.FACE_X) / CFG.CW));
    const c1 = Math.min(CFG.COLS - 1, Math.ceil((vr.x1 - CFG.FACE_X) / CFG.CW));
    const r0 = Math.max(0, Math.floor((vr.y0 - CFG.TOP_Y) / CFG.CH));
    const r1 = Math.min(CFG.ROWS - 1, Math.ceil((vr.y1 - CFG.TOP_Y) / CFG.CH));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const cell = G.grid[r][c];
      if (cell && !cell.disc) ctx.fillRect(cellX(c) - 1, cellY(r) - 1, CFG.CW + 2, CFG.CH + 2);
    }

    // тёплое свечение (bloom)
    if (bloomOn) {
      ctx.globalCompositeOperation = 'lighter';
      for (const L of lights) {
        if (L.cone) {
          const ang = Math.atan2(L.dy, L.dx);
          const g = ctx.createRadialGradient(L.x, L.y, 4, L.x, L.y, L.len);
          g.addColorStop(0, `rgba(${L.col},0.14)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(L.x, L.y);
          ctx.arc(L.x, L.y, L.len, ang - L.spread, ang + L.spread);
          ctx.closePath();
          ctx.fill();
        } else {
          const g = ctx.createRadialGradient(L.x, L.y, 2, L.x, L.y, L.r * 0.8);
          g.addColorStop(0, `rgba(${L.col},0.13)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
        }
      }
      // глаза мародёров светятся в темноте
      for (const rd of G.raiders) {
        ctx.fillStyle = 'rgba(255,64,48,0.9)';
        ctx.beginPath(); ctx.arc(rd.x + 2.4, rd.y - 27, 1.8, 0, 7); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /* ================= оверлеи режимов ================= */
  function pulseA() { return 0.55 + 0.45 * Math.sin(G.t * 5); }
  function drawOverlays(vr) {
    const M = G.mode;
    if (M.kind === 'build' && M.room) {
      const ok = buildValidAt(M.hoverC, M.hoverR);
      for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
        if (c < c0v || c > c1v || r < r0v || r > r1v) continue;
        if (buildValidAt(c, r)) {
          ctx.strokeStyle = `rgba(255,180,84,${0.35 + pulseA() * 0.3})`;
          ctx.lineWidth = 2;
          ctx.strokeRect(cellX(c) + 3, cellY(r) + 3, CFG.CW - 6, CFG.CH - 6);
        }
      }
      if (M.hoverC !== undefined && M.hoverC !== null && buildValidAt(M.hoverC, M.hoverR)) {
        const x = cellX(M.hoverC), y = cellY(M.hoverR);
        ctx.fillStyle = ok !== false ? 'rgba(127,217,127,0.14)' : 'rgba(255,81,64,0.14)';
        ctx.fillRect(x, y, CFG.CW, CFG.CH);
        ctx.fillStyle = '#ffb454';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ROOMS[M.room].name, x + CFG.CW / 2, y + CFG.CH / 2);
        ctx.textAlign = 'left';
      }
    }
    if (M.kind === 'assign' && M.cit) {
      for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
        if (c < c0v || c > c1v || r < r0v || r > r1v) continue;
        if (assignTargetValid(M.cit, M.task, c, r)) {
          ctx.strokeStyle = `rgba(111,211,232,${0.35 + pulseA() * 0.35})`;
          ctx.lineWidth = 2;
          ctx.strokeRect(cellX(c) + 3, cellY(r) + 3, CFG.CW - 6, CFG.CH - 6);
        }
      }
    }
    // выделение
    if (G.sel) {
      ctx.lineWidth = 2;
      if (G.sel.kind === 'cit') {
        const cit = G.citizens.find(c => c.id === G.sel.id);
        if (cit) {
          ctx.strokeStyle = `rgba(255,220,120,${0.5 + pulseA() * 0.4})`;
          ctx.beginPath(); ctx.ellipse(cit.px, cit.py + 1, 13, 5, 0, 0, 7); ctx.stroke();
        }
      } else if (G.sel.c !== undefined) {
        ctx.strokeStyle = `rgba(111,211,232,${0.4 + pulseA() * 0.3})`;
        ctx.strokeRect(cellX(G.sel.c) + 2, cellY(G.sel.r) + 2, CFG.CW - 4, CFG.CH - 4);
      }
    }
  }
  let c0v = 0, c1v = 0, r0v = 0, r1v = 0;

  function buildValidAt(c, r) {
    if (c === undefined || c === null) return false;
    const cell = cellAt(c, r);
    if (!cell) return false;
    if (cell.t !== 'floor' && !(cell.t === 'pocket' && cell.pk && cell.pk.opened && cell.pk.resolved)) return false;
    if (cell.room) return false;
    return true;
  }
  function assignTargetValid(cit, task, c, r) {
    const cell = cellAt(c, r);
    if (!cell || !cell.disc) return false;
    switch (task) {
      case 'dig': return cell.t === 'debris';
      case 'door': return cell.t === 'pocket' && cell.door && cell.door.state === 'sealed';
      case 'mine': return cell.t === 'pocket' && cell.pk && cell.pk.kind === 'ore' && cell.pk.opened && cell.pk.amount > 0;
      case 'seal': return cell.t === 'pocket' && cell.pk && cell.pk.leak;
      case 'rest': return isOpen(cell);
    }
    return false;
  }

  /* ================= пост-эффекты ================= */
  function drawPost() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // виньетка
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,6,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // тревога / авария
    if (G.alarm > 0) {
      const p = 0.5 + 0.5 * Math.sin(G.t * 6);
      ctx.fillStyle = `rgba(255,40,30,${0.1 * G.alarm * (0.5 + p * 0.5)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(255,60,40,${0.35 * G.alarm * (0.5 + p * 0.5)})`;
      ctx.lineWidth = 14;
      ctx.strokeRect(2, 2, W - 4, H - 4);
    }
    if (G.o2warn) {
      const p = 0.5 + 0.5 * Math.sin(G.t * 2.2);
      ctx.fillStyle = `rgba(40,80,160,${0.08 + p * 0.06})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawFps() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '10px monospace';
    ctx.fillStyle = fps >= 50 ? 'rgba(127,217,127,0.7)' : fps >= 35 ? 'rgba(255,180,84,0.8)' : 'rgba(255,81,64,0.9)';
    ctx.fillText(fps.toFixed(0) + ' FPS' + (bloomOn ? '' : ' · эко'), 10, H - 10);
  }

  /* ================= главный кадр ================= */
  function frame(dtR) {
    if (!ctx) return;
    flushDirty();

    // FPS
    fpsN++; fpsT += dtR;
    if (fpsT >= 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
    if (G.quality === 'auto') {
      if (fps < 42) { lowT += dtR; if (lowT > 3 && bloomOn) { bloomOn = false; dpr = 1; resize(); } }
      else lowT = Math.max(0, lowT - dtR);
    }

    const sdt = G.paused || G.gameOver ? 0 : G.sdt;
    if (sdt > 0) updateSnow(sdt);

    const vr = visRect();
    c0v = Math.max(0, Math.floor((vr.x0 - CFG.FACE_X) / CFG.CW) - 1);
    c1v = Math.min(CFG.COLS - 1, Math.ceil((vr.x1 - CFG.FACE_X) / CFG.CW) + 1);
    r0v = Math.max(0, Math.floor((vr.y0 - CFG.TOP_Y) / CFG.CH) - 1);
    r1v = Math.min(CFG.ROWS - 1, Math.ceil((vr.y1 - CFG.TOP_Y) / CFG.CH) + 1);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSky();

    // мировая система координат
    camTransform(ctx);

    drawOutside();
    drawSnow(snow1, G.bliz.int > 0.5 ? 130 : 90, 'rgba(210,220,232,0.45)');

    // скала (запечённая)
    const sx = clamp(vr.x0 - T_X0, 0, T_W), sy = clamp(vr.y0 - T_Y0, 0, T_H);
    const sw = clamp(vr.x1 - T_X0, 0, T_W) - sx, sh = clamp(vr.y1 - T_Y0, 0, T_H) - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(TC, sx, sy, sw, sh, sx + T_X0, sy + T_Y0, sw, sh);

    // гермодвери
    for (let r = r0v; r <= r1v; r++) for (let c = c0v; c <= c1v; c++) {
      const cell = G.grid[r][c];
      if (cell && cell.t === 'pocket' && cell.door) drawDoor(cell, c, r);
    }

    // комнаты и коридорные светильники
    for (const room of G.rooms.values()) {
      if (room.c < c0v - 1 || room.c > c1v + 1 || room.r < r0v - 1 || room.r > r1v + 1) continue;
      drawRoom(room);
    }
    for (const lc of G.lampCells) {
      if (lc.c < c0v || lc.c > c1v || lc.r < r0v || lc.r > r1v) continue;
      drawLampFixture(cellCX(lc.c), cellY(lc.r) + 14, false);
    }

    drawLadders({ x0: vr.x0, y0: vr.y0, x1: vr.x1, y1: vr.y1 });
    drawAirlock();

    // жители
    for (const cit of G.citizens) drawCitizen(cit);
    for (const rd of G.raiders) drawRaider(rd);
    drawFX();

    // свет и тьма
    composeLighting(vr);

    // передний снег + оверлеи в мировых координатах
    camTransform(ctx);
    drawSnow(snow2, G.bliz.int > 0.5 ? 90 : 60, 'rgba(235,241,248,0.85)');
    drawOverlays(vr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPost();
    drawFps();
  }

  /* =================resize ================= */
  function resize() {
    W = window.innerWidth || 1280;
    H = window.innerHeight || 800;
    dpr = Math.min(window.devicePixelRatio || 1, G.quality === 'auto' ? (bloomOn ? 1.75 : 1) : 2);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    if (LC) { LC.width = Math.max(2, Math.round(W * LS)); LC.height = Math.max(2, Math.round(H * LS)); }
  }

  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    LC = document.createElement('canvas');
    LCX = LC.getContext('2d');
    resize();
    prerenderAll();
    initSnow();
    // стартовое положение камеры
    if (!G.cam.x) { G.cam.x = cellCX(2); G.cam.y = cellCY(CFG.ER); }
  }

  /* анимация гермодвери шлюза */
  function tickDoorAnim(dtR) {
    let target = 0;
    for (const cit of G.citizens) {
      if (cit.exp && (cit.exp.stage === 'out' || cit.exp.stage === 'back')) target = 1;
    }
    if (G.raid.breached) target = 1;
    const prev = doorOpen;
    doorOpen = clamp(doorOpen + Math.sign(target - doorOpen) * dtR * 0.5, 0, 1);
    if ((prev < 0.02 && doorOpen >= 0.02) || (prev > 0.98 && doorOpen <= 0.98)) { /* звук через системы */ }
    return doorOpen;
  }

  return {
    init, frame, resize, markDirty, flushDirty, tickDoorAnim,
    get doorOpen() { return doorOpen; },
    setCamDefaults() { G.cam.x = cellCX(2); G.cam.y = cellCY(CFG.ER); },
    screenToWorld(sx, sy) {
      return {
        x: (sx - W / 2) / G.cam.z + G.cam.x,
        y: (sy - H / 2) / G.cam.z + G.cam.y
      };
    },
    get camSize() { return { W, H, dpr }; }
  };
})();
