'use strict';
/* =====================================================================
   СКАЛА-0: ядро — константы, утилиты, сетка, поиск пути
   ===================================================================== */

const CFG = {
  COLS: 34, ROWS: 12, CW: 112, CH: 98,
  FACE_X: 300, TOP_Y: 150,
  ER: 7,                      // ряд входного шлюза
  HRS_PER_SEC: 0.14,          // игровых часов за реальную секунду (1x)
  START: { metal: 60, food: 18, parts: 3, meds: 3, arsenal: 1, o2: 30 },
  GEN:    [0, 8, 14, 22],
  GEN_O2: [0, 1, 2, 3],
  FILTER: [0, 4, 7, 11],
  O2MAX:  [0, 50, 90, 140],
  BEDS:   [0, 2, 4, 6],
  HEAL:   [0, 6, 10, 16],
  WORKP:  [0, 0.020, 0.035, 0.05],   // деталей в секунду
  TUR:    [0, 9, 15, 24],
  DEMAND: { gen: 1.0, filter: 3.0, work: 2.0, med: 2.0, turret: 3.0, living: 1.0 },
  COST: { gen: 45, filter: 50, living: 55, work: 65, med: 60, turret: 70 },
  DIG_HP: 140, DOOR_HP: 160, BUILD_T: 100,
  SPEED_WALK: 88,
  DOOR_REPAIR_M: 0.12,        // металла за 1 HP шлюза
  WEAPON_COST: { m: 14, p: 2 },
  RAID_DOOR_HP: 260,
  POP_MAX: 12,
  SAVE_KEY: 'skala0-save-v1'
};

const ROOMS = {
  gen:    { name: 'Генераторная',          desc: 'Энергия, немного кислорода',        cost: 45, warm: true,  col: '#c96a2a' },
  filter: { name: 'Фильтровальная',        desc: 'Очищает воздух — кислород',         cost: 50, warm: false, col: '#2a8fa8' },
  living: { name: 'Жилой отсек',           desc: 'Койки: отдых и новое население',    cost: 55, warm: true,  col: '#a88a4a' },
  work:   { name: 'Оружейная мастерская',  desc: 'Детали из металла, сборка оружия',  cost: 65, warm: true,  col: '#8a6a3a' },
  med:    { name: 'Медпункт',              desc: 'Лечение раненых жителей',           cost: 60, warm: false, col: '#3a9a6a' },
  turret: { name: 'Оборонительный пост',   desc: 'Автоматическая турель',             cost: 70, warm: false, col: '#5a6a7a' }
};

const TASK_LABEL = {
  idle: 'Свободен', dig: 'Раскопки', door: 'Вскрыть дверь', build: 'Стройка',
  seal: 'Заделка утечки', mine: 'Добыча руды', work: 'Мастерская', guard: 'Охрана',
  medic: 'Медпункт', rest: 'Отдых', expedition: 'Вылазка', arrive: 'Прибытие'
};

const NAMES = ['Анна','Игорь','Марина','Сергей','Ольга','Дмитрий','Лена','Павел','Катя',
  'Борис','Вера','Никита','Зоя','Гриша','Тамара','Осип','Надя','Фёдор','Клава','Степан'];

/* ---------------- утилиты ---------------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(c, r, s) { return ((c * 73856093) ^ (r * 19349663) ^ (s | 0)) >>> 0; }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
function ri(a, b) { return a + ((Math.random() * (b - a + 1)) | 0); }
function rf(a, b) { return a + Math.random() * (b - a); }

/* ---------------- глобальное состояние ---------------- */
let G = null;
function initG() {
  G = {
    seed: 0, rng: null,
    grid: [], rooms: new Map(), nextRoom: 1, nextCit: 1,
    citizens: [], raiders: [], shots: [], fx: [],
    R: { metal: 0, food: 0, parts: 0, meds: 0, arsenal: 0, o2: 30, o2max: 40 },
    time: { day: 1, hour: 6, min: 0 }, speed: 1, paused: false,
    bliz: { on: false, int: 0, tLeft: 0, nextIn: 1.0 + Math.random() * 1.2, raidAt: -1, raidDone: false },
    raid: { on: false, breached: false, doorHp: CFG.RAID_DOOR_HP, killed: 0, stealT: 0, stealing: false },
    alarm: 0, deficit: false, o2warn: false, starve: false,
    dist: null, jobs: [], nextJob: 1,
    toasts: [], tut: 0, gameOver: false,
    stats: { dug: 0, resolved: 0, pocketsTotal: 0, raidsRepelled: 0, lost: 0 },
    cam: { x: 0, y: 0, z: 0.9 }, sel: null, mode: { kind: null, cit: null, task: null },
    hover: null, sdt: 0, t: 0,
    pop: 0, arrival: null, snd: true, quality: 'auto',
    powerProd: 0, powerUse: 0, lampCells: []
  };
}

/* ---------------- координаты ---------------- */
function cellX(c) { return CFG.FACE_X + c * CFG.CW; }
function cellY(r) { return CFG.TOP_Y + r * CFG.CH; }
function cellCX(c) { return cellX(c) + CFG.CW / 2; }
function cellFY(r) { return cellY(r) + CFG.CH * 0.75; }   // «линия пола» для ног
function cellCY(r) { return cellY(r) + CFG.CH / 2; }
function cellAt(c, r) {
  if (!G || r < 0 || r >= CFG.ROWS || c < 0 || c >= CFG.COLS) return null;
  return G.grid[r][c];
}
function cellOfPos(x, y) {
  return {
    c: Math.floor((x - CFG.FACE_X) / CFG.CW),
    r: Math.floor((y - CFG.TOP_Y) / CFG.CH)
  };
}

/* ---------------- проходимость ---------------- */
function isOpen(cell) {
  if (!cell) return false;
  if (cell.t === 'floor' || cell.t === 'airlock') return true;
  if (cell.t === 'pocket' && cell.pk && cell.pk.opened) return true;
  return false;
}
function walkable(c, r, allowLeak) {
  const cell = cellAt(c, r);
  if (!cell) return false;
  if (cell.t === 'pocket' && cell.pk) {
    if (!cell.pk.opened) return false;
    if (cell.pk.leak && !allowLeak) return false;
    return true;
  }
  return cell.t === 'floor' || cell.t === 'airlock';
}

/* ---------------- обнаружение (туман) ---------------- */
function discoverAt(c, r) {
  const cell = cellAt(c, r);
  if (cell) cell.disc = true;
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dc, dr] of nb) {
    const n = cellAt(c + dc, r + dr);
    if (n) n.disc = true;
  }
}

/* ---------------- карта расстояний от шлюза ---------------- */
function computeDist() {
  const D = [];
  for (let r = 0; r < CFG.ROWS; r++) D.push(new Array(CFG.COLS).fill(-1));
  const q = [[0, CFG.ER]];
  D[CFG.ER][0] = 0;
  while (q.length) {
    const [c, r] = q.shift();
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dc, dr] of nb) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= CFG.COLS || nr >= CFG.ROWS) continue;
      if (D[nr][nc] !== -1) continue;
      if (!walkable(nc, nr, true)) continue;
      D[nr][nc] = D[r][c] + 1;
      q.push([nc, nr]);
    }
  }
  G.dist = D;
  G.lampCells = [];
  for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
    const d = D[r][c];
    if (d > 0 && d <= 9) {
      const cell = G.grid[r][c];
      if (cell.t === 'floor' && (hash2(c, r, 77) % 3 === 0)) G.lampCells.push({ c, r });
    }
  }
}

/* ---------------- поиск пути (BFS) ---------------- */
function findPath(c0, r0, c1, r1, allowLeakDest) {
  if (c0 === c1 && r0 === r1) return [];
  const prev = new Map();
  const key = (c, r) => r * CFG.COLS + c;
  const q = [[c0, r0]];
  prev.set(key(c0, r0), -1);
  let found = false;
  while (q.length) {
    const [c, r] = q.shift();
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dc, dr] of nb) {
      const nc = c + dc, nr = r + dr;
      const k = key(nc, nr);
      if (prev.has(k)) continue;
      const ok = walkable(nc, nr, false) || (allowLeakDest && nc === c1 && nr === r1 && cellAt(nc, nr));
      if (!ok) continue;
      prev.set(k, key(c, r));
      if (nc === c1 && nr === r1) { found = true; q.length = 0; break; }
      q.push([nc, nr]);
    }
  }
  if (!found) return null;
  const path = [];
  let k = key(c1, r1);
  while (k !== -1 && k !== undefined) {
    const c = k % CFG.COLS, r = (k / CFG.COLS) | 0;
    path.push({ c, r });
    k = prev.get(k);
  }
  path.reverse();
  path.shift(); // убрать стартовую клетку
  return path;
}

/* ---------------- комнаты ---------------- */
function addRoom(type, c, r, built, level) {
  const room = {
    id: G.nextRoom++, type, c, r, level: level || 1,
    built: !!built, prog: built ? CFG.BUILD_T : 0,
    upg: false, worker: null, aim: -0.3, cd: 0
  };
  G.rooms.set(room.id, room);
  const cell = cellAt(c, r);
  if (cell) cell.room = room.id;
  return room;
}
function roomAt(c, r) {
  const cell = cellAt(c, r);
  if (!cell || !cell.room) return null;
  return G.rooms.get(cell.room) || null;
}
function upgradeCost(room) {
  if (room.level >= 3) return null;
  const base = ROOMS[room.type].cost;
  return room.level === 1
    ? { m: Math.round(base * 1.6), p: 0 }
    : { m: Math.round(base * 2.4), p: 5 };
}

/* ---------------- жилые койки ---------------- */
function bedCount() {
  let n = 0;
  for (const room of G.rooms.values())
    if (room.type === 'living' && room.built) n += CFG.BEDS[room.level];
  return n;
}
function popCap() { return 3 + bedCount(); }
function findFreeBed(excludeId) {
  const used = new Map();
  for (const cit of G.citizens) {
    if (cit.bed && cit.id !== excludeId) used.set(cit.bed, (used.get(cit.bed) || 0) + 1);
  }
  for (const room of G.rooms.values()) {
    if (room.type !== 'living' || !room.built) continue;
    for (let i = 0; i < CFG.BEDS[room.level]; i++) {
      const key = room.id + ':' + i;
      if (!used.get(key)) return { key, c: room.c, r: room.r, slot: i };
    }
  }
  return null;
}

/* ---------------- уведомления ---------------- */
function toast(msg, type) {
  G.toasts.push({ msg: msg, type: type || 'info', t: 0 });
  if (G.toasts.length > 7) G.toasts.shift();
  if (typeof UI !== 'undefined' && UI.toastDirty) UI.toastDirty();
}

/* ---------------- задачи: состояние жителя ---------------- */
function stamMul(c) { return c.stam < 25 ? 0.5 : 1; }

function makeJob(kind, target, extra) {
  const job = Object.assign({ id: G.nextJob++, kind, target, worker: null }, extra || {});
  G.jobs.push(job);
  return job;
}
function removeJob(job) {
  const i = G.jobs.indexOf(job);
  if (i >= 0) G.jobs.splice(i, 1);
}
function jobFor(kind, c, r) {
  return G.jobs.find(j => j.kind === kind && j.target && j.target.c === c && j.target.r === r) || null;
}
