'use strict';
/* =====================================================================
   СКАЛА-0: генерация мира, тайники, сохранение/загрузка данных сетки
   ===================================================================== */

function mkCell(t, c, r) {
  return { t, v: hash2(c, r, G.seed), hp: 0, disc: false, room: null, pk: null, door: null };
}

/* ---- вырезка пещерной сети внутри скалы ---- */
function carveNetwork(rng) {
  const ER = CFG.ER;
  for (let c = 0; c <= 1; c++) G.grid[ER][c] = mkCell('airlock', c, ER);
  G.grid[ER][2] = mkCell('floor', 2, ER);
  G.grid[ER][3] = mkCell('floor', 3, ER);

  const target = Math.floor(0.35 * (CFG.COLS - 3) * (CFG.ROWS - 2));
  const frontier = [[3, ER]];
  const dirs = [[1, 0], [1, 0], [0, 1], [0, -1], [1, 0], [0, 1], [0, -1]];
  let made = 0, guard = 0;
  while (made < target && guard++ < 12000) {
    const [c, r] = frontier[(rng() * frontier.length) | 0];
    const d = dirs[(rng() * dirs.length) | 0];
    const nc = c + d[0], nr = r + d[1];
    if (nc < 1 || nc > CFG.COLS - 2 || nr < 1 || nr > CFG.ROWS - 2) continue;
    if (G.grid[nr][nc].t !== 'rock') continue;
    // немного «скальных останцов» внутри сети для рельефа
    if (made > 40 && rng() < 0.06) continue;
    G.grid[nr][nc] = mkCell('debris', nc, nr);
    G.grid[nr][nc].hp = CFG.DIG_HP;
    made++;
    frontier.push([nc, nr]);
  }
}

/* ---- тайники за гермодверями ---- */
function placePockets(rng) {
  const cand = [];
  for (let r = 1; r < CFG.ROWS - 1; r++) {
    for (let c = 3; c < CFG.COLS - 1; c++) {
      if (G.grid[r][c].t !== 'rock') continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let ok = false;
      for (const [dc, dr] of nb) {
        const n = c + dc >= 0 && r + dr >= 0 && c + dc < CFG.COLS && r + dr < CFG.ROWS ? G.grid[r + dr][c + dc] : null;
        if (n && (n.t === 'debris' || n.t === 'floor' || n.t === 'airlock')) { ok = true; break; }
      }
      if (ok) cand.push({ c, r });
    }
  }
  // перемешивание
  for (let i = cand.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const t = cand[i]; cand[i] = cand[j]; cand[j] = t;
  }
  const sites = [];
  for (const s of cand) {
    let ok = true;
    for (const o of sites)
      if (Math.max(Math.abs(o.c - s.c), Math.abs(o.r - s.r)) < 3) { ok = false; break; }
    if (ok) sites.push(s);
    if (sites.length >= 10) break;
  }
  const pool = ['stash', 'stash', 'stash', 'lab', 'lab', 'ore', 'ore', 'ore', 'gas', 'gas'];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
  }
  sites.forEach((s, i) => {
    let kind = pool[i] || 'stash';
    if (kind === 'gas' && s.r < 5) {   // газовые карманы — глубже
      const sw = sites.findIndex((o, j) => j > i && o.r >= 6);
      if (sw >= 0) { const tk = pool[sw]; pool[sw] = kind; kind = tk; }
    }
    const cell = G.grid[s.r][s.c];
    cell.t = 'pocket';
    cell.pk = {
      kind, opened: false, leak: false, sealed: true, resolved: false,
      amount: kind === 'ore' ? 150 + ri(30, 110) : 0, looted: false
    };
    cell.door = { prog: 0, state: 'sealed' };
    cell.v = hash2(s.c, s.r, G.seed ^ 0x9e37);
  });
  G.stats.pocketsTotal = sites.length;
}

/* ---- стартовая генерация ---- */
function genWorld(seed) {
  G.seed = seed;
  G.rng = mulberry32(seed);
  G.grid = [];
  for (let r = 0; r < CFG.ROWS; r++) {
    const row = [];
    for (let c = 0; c < CFG.COLS; c++) row.push(mkCell('rock', c, r));
    G.grid.push(row);
  }
  carveNetwork(G.rng);
  placePockets(G.rng);

  addRoom('gen', 2, CFG.ER, true, 1);

  // стартовые жители
  for (let i = 0; i < 3; i++) {
    const cit = makeCitizen();
    cit.c = 1 + (i % 3) * 1;
    cit.r = CFG.ER;
    cit.px = cellCX(cit.c) - 20 + i * 18;
    cit.py = cellFY(cit.r);
    G.citizens.push(cit);
  }

  Object.assign(G.R, CFG.START);
  discoverAt(0, CFG.ER);
  discoverAt(1, CFG.ER);
  discoverAt(2, CFG.ER);
  discoverAt(3, CFG.ER);
  computeDist();
  G.cam.x = cellCX(2);
  G.cam.y = cellCY(CFG.ER);
  G.cam.z = 0.85;
}

/* ---------------- сериализация ---------------- */
function packCell(cell) {
  const o = { t: cell.t, v: cell.v, disc: cell.disc ? 1 : 0 };
  if (cell.t === 'debris') o.hp = cell.hp;
  if (cell.room) o.room = cell.room;
  if (cell.pk) {
    o.pk = { k: cell.pk.kind, o: cell.pk.opened ? 1 : 0, l: cell.pk.leak ? 1 : 0,
      s: cell.pk.sealed ? 1 : 0, r: cell.pk.resolved ? 1 : 0,
      a: cell.pk.amount, lo: cell.pk.looted ? 1 : 0 };
  }
  if (cell.door) o.door = { p: cell.door.prog, s: cell.door.state };
  return o;
}
function unpackCell(o, c, r) {
  const cell = mkCell(o.t, c, r);
  cell.v = o.v || hash2(c, r, G.seed);
  cell.disc = !!o.disc;
  if (o.hp !== undefined) cell.hp = o.hp;
  if (o.pk) cell.pk = { kind: o.pk.k, opened: !!o.pk.o, leak: !!o.pk.l, sealed: !!o.pk.s,
    resolved: !!o.pk.r, amount: o.pk.a || 0, looted: !!o.pk.lo };
  if (o.door) cell.door = { prog: o.door.p, state: o.door.s };
  return cell;
}
function packCitizen(cit) {
  return {
    id: cit.id, name: cit.name, sk: cit.skill,
    px: Math.round(cit.px), py: Math.round(cit.py), c: cit.c, r: cit.r,
    task: cit.task, tgt: cit.tgt, hp: Math.round(cit.hp), stam: Math.round(cit.stam),
    weapon: cit.weapon ? 1 : 0, bed: cit.bed || null, face: cit.face,
    exp: cit.exp ? { st: cit.exp.stage, t: cit.exp.tLeft, p: cit.exp.prog, wp: cit.exp.weapon ? 1 : 0 } : null
  };
}
function unpackCitizen(o) {
  const cit = {
    id: o.id, name: o.name, skill: o.sk || { str: 1, tech: 1, gun: 1 },
    px: o.px, py: o.py, c: o.c, r: o.r,
    task: o.task || 'idle', tgt: o.tgt || null, hp: o.hp, stam: o.stam,
    weapon: !!o.weapon, bed: o.bed || null, face: o.face || 1,
    path: [], moving: false, climb: false, animT: 0, prog: 0, cd: 0, sndT: 0,
    exp: o.exp ? { stage: o.exp.st, tLeft: o.exp.t, prog: o.exp.p, weapon: !!o.exp.wp, loot: null } : null,
    room: null
  };
  if (cit.exp && cit.exp.stage === 'away') {
    // вернём вылазку безопасно: считать её завершённой по возвращении
    cit.exp.tLeft = Math.max(1, cit.exp.tLeft);
  }
  return cit;
}

function serializeGame() {
  const rooms = [];
  for (const room of G.rooms.values())
    rooms.push({ id: room.id, type: room.type, c: room.c, r: room.r, level: room.level,
      built: room.built ? 1 : 0, prog: room.prog, upg: room.upg ? 1 : 0 });
  return {
    v: 1, seed: G.seed,
    time: { day: G.time.day, hour: G.time.hour, min: G.time.min },
    speed: G.speed, snd: G.snd, quality: G.quality,
    R: G.R, tut: G.tut, stats: G.stats,
    bliz: { on: false, nextIn: G.bliz.nextIn, int: 0 },
    grid: G.grid.map(row => row.map(packCell)),
    rooms, nextRoom: G.nextRoom, nextCit: G.nextCit, nextJob: G.nextJob,
    citizens: G.citizens.map(packCitizen)
  };
}

function deserializeGame(data) {
  initG();
  G.seed = data.seed;
  G.rng = mulberry32(G.seed);
  G.grid = data.grid.map((row, r) => row.map((o, c) => unpackCell(o, c, r)));
  for (const ro of data.rooms) {
    const room = {
      id: ro.id, type: ro.type, c: ro.c, r: ro.r, level: ro.level || 1,
      built: !!ro.built, prog: ro.prog, upg: !!ro.upg, worker: null, aim: -0.3, cd: 0
    };
    G.rooms.set(room.id, room);
    const cell = cellAt(room.c, room.r);
    if (cell) cell.room = room.id;
  }
  G.nextRoom = data.nextRoom; G.nextCit = data.nextCit; G.nextJob = data.nextJob || 1;
  G.citizens = data.citizens.map(unpackCitizen);
  Object.assign(G.R, data.R);
  Object.assign(G.time, data.time);
  G.speed = data.speed || 1;
  G.snd = data.snd !== false;
  G.quality = data.quality || 'auto';
  G.tut = data.tut || 0;
  Object.assign(G.stats, data.stats || {});
  if (data.bliz) { G.bliz.nextIn = data.bliz.nextIn || 1; }
  // найти максимальный id жителей
  for (const cit of G.citizens) G.nextCit = Math.max(G.nextCit, cit.id + 1);
  computeDist();
  return true;
}
