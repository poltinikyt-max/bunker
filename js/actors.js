'use strict';
/* =====================================================================
   СКАЛА-0: жители, задачи, мародёры, турели, вылазки
   ===================================================================== */

function makeCitizen() {
  const name = NAMES[(G.nextCit - 1 + ri(0, NAMES.length - 1)) % NAMES.length];
  return {
    id: G.nextCit++, name,
    skill: { str: ri(1, 3), tech: ri(1, 3), gun: ri(0, 2) },
    px: 0, py: 0, c: 0, r: CFG.ER,
    task: 'idle', tgt: null, path: [], moving: false, climb: false,
    animT: 0, face: 1, prog: 0, cd: 0, sndT: 0,
    hp: 100, stam: 100, weapon: false, bed: null,
    exp: null, room: null
  };
}

/* --- где стоять, работая по клетке (смежная проходимая) --- */
function standCellFor(c, r, fromC, fromR) {
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let best = null, bestLen = 1e9;
  for (const [dc, dr] of nb) {
    const nc = c + dc, nr = r + dr;
    if (!walkable(nc, nr, false)) continue;
    const p = findPath(fromC, fromR, nc, nr, false);
    if (p && p.length < bestLen) { bestLen = p.length; best = { cell: { c: nc, r: nr }, path: p }; }
  }
  return best;
}
function pathTo(cit, tc, tr, allowLeak) {
  const p = findPath(cit.c, cit.r, tc, tr, allowLeak);
  return p;
}

/* ================== назначение задач ================== */
function assignTask(cit, task, tgt, opts) {
  opts = opts || {};
  if (cit.hp <= 0) return false;
  // освободить прежнюю работу
  if (cit.job) { cit.job.worker = null; removeJob(cit.job); cit.job = null; }
  if (cit.bedRef && task !== 'rest') { /* койка освобождается при уходе из отдыха */ }

  let tc = null, tr = null, path = null;

  if (task === 'dig' || task === 'door' || task === 'seal' || task === 'mine') {
    if (!tgt) return false;
    const st = standCellFor(tgt.c, tgt.r, cit.c, cit.r);
    if (!st) { toast('Нет доступа к цели', 'bad'); return false; }
    tc = st.cell.c; tr = st.cell.r; path = st.path;
  } else if (task === 'build') {
    let room = tgt && tgt.room;
    if (!room) {
      let bd = 1e18;
      for (const r2 of G.rooms.values()) {
        if (!r2.built || r2.upg) {
          const dd = dist2(cit.px, cit.py, cellCX(r2.c), cellFY(r2.r));
          if (dd < bd) { bd = dd; room = r2; }
        }
      }
      if (!room) { toast('Нет активных строек — возведите комнату через «Стройка»', 'warn'); return false; }
    }
    tc = room.c; tr = room.r;
    path = pathTo(cit, tc, tr, false);
    if (!path && !(cit.c === tc && cit.r === tr)) { toast('Нет пути к стройке', 'bad'); return false; }
    if (!path) path = [];
  } else if (task === 'work') {
    const room = findRoom('work');
    if (!room) { toast('Нужна оружейная мастерская', 'bad'); return false; }
    tc = room.c; tr = room.r;
    path = pathTo(cit, tc, tr, false);
    if (!path && !(cit.c === tc && cit.r === tr)) { toast('Нет пути', 'bad'); return false; }
    if (!path) path = [];
    room.worker = cit.id; cit.room = room.id;
  } else if (task === 'medic') {
    const room = findRoom('med');
    if (!room) { toast('Нужен медпункт', 'bad'); return false; }
    tc = room.c; tr = room.r;
    path = pathTo(cit, tc, tr, false);
    if (!path && !(cit.c === tc && cit.r === tr)) { toast('Нет пути', 'bad'); return false; }
    if (!path) path = [];
    room.worker = cit.id; cit.room = room.id;
  } else if (task === 'guard') {
    const post = findRoom('turret');
    if (post) { tc = post.c; tr = post.r; } else { tc = 0; tr = CFG.ER; }
    path = pathTo(cit, tc, tr, false);
    if (!path && !(cit.c === tc && cit.r === tr)) { toast('Нет пути к посту', 'bad'); return false; }
    if (!path) path = [];
  } else if (task === 'rest') {
    const bed = findFreeBed(cit.id);
    if (bed) {
      cit.bed = bed.key; cit.bedSlot = bed.slot;
      tc = bed.c; tr = bed.r;
      path = pathTo(cit, tc, tr, false);
      if (!path && !(cit.c === tc && cit.r === tr)) path = [];
    } else {
      const room = findRoom('living');
      if (room) { tc = room.c; tr = room.r; path = pathTo(cit, tc, tr, false) || []; }
      else { tc = cit.c; tr = cit.r; path = []; toast('Постройте жилой отсек', 'warn'); }
    }
  } else if (task === 'repair') {
    tc = 0; tr = CFG.ER;
    path = pathTo(cit, tc, tr, false);
    if (!path && !(cit.c === tc && cit.r === tr)) { toast('Нет пути к шлюзу', 'bad'); return false; }
    if (!path) path = [];
  } else if (task === 'expedition') {
    return startExpedition(cit);
  } else if (task === 'idle') {
    cit.task = 'idle'; cit.tgt = null; cit.path = []; cit.moving = false;
    if (cit.room) { const rm = G.rooms.get(cit.room); if (rm && rm.worker === cit.id) rm.worker = null; }
    cit.room = null;
    return true;
  }

  cit.task = task; cit.tgt = tgt ? { c: tgt.c, r: tgt.r } : null;
  cit.path = path || []; cit.moving = cit.path.length > 0; cit.prog = 0;
  if (task !== 'work' && task !== 'medic' && cit.room) {
    const rm = G.rooms.get(cit.room);
    if (rm && rm.worker === cit.id) rm.worker = null;
    cit.room = null;
  }
  if (opts.job) { cit.job = opts.job; opts.job.worker = cit.id; }
  if (G.tut < 1 && task !== 'rest') G.tut = Math.max(G.tut, 1);
  return true;
}
function findRoom(type) {
  for (const room of G.rooms.values())
    if (room.type === type && room.built) return room;
  return null;
}

/* --- автораздача работ из очереди --- */
function autoAssign() {
  for (const job of G.jobs) {
    if (job.worker) continue;
    let best = null, bd = 1e18;
    for (const cit of G.citizens) {
      if (cit.hp <= 0 || cit.exp) continue;
      if (cit.task !== 'idle') continue;
      if (job.kind === 'build' && job.room && job.room.upg) { /* строитель нужен */ }
      const d = dist2(cit.px, cit.py, cellCX(job.target.c), cellFY(job.target.r));
      if (d < bd) { bd = d; best = cit; }
    }
    if (best) {
      const t = job.kind === 'build' ? 'build' : job.kind;
      const tgt = job.kind === 'build'
        ? { c: job.target.c, r: job.target.r, room: job.room }
        : { c: job.target.c, r: job.target.r };
      const ok = assignTask(best, t, tgt, { job });
      if (!ok) { removeJob(job); }
    }
  }
}

/* ================== движение ================== */
function moveAlong(cit, sdt) {
  if (!cit.path.length) { cit.moving = false; return true; }
  const node = cit.path[0];
  const tx = cellCX(node.c), ty = cellFY(node.r);
  const dx = tx - cit.px, dy = ty - cit.py;
  const d = Math.hypot(dx, dy);
  const sp = CFG.SPEED_WALK * (1 + 0.05 * cit.skill.str) * (cit.climb ? 0.62 : 1) * stamMul(cit) * sdt;
  if (d <= sp || d < 0.5) {
    cit.px = tx; cit.py = ty; cit.c = node.c; cit.r = node.r;
    cit.path.shift();
    const nxt = cit.path[0];
    cit.climb = !!(nxt && nxt.r !== node.r);
    if (!cit.path.length) { cit.moving = false; return true; }
  } else {
    cit.px += dx / d * sp; cit.py += dy / d * sp;
    if (Math.abs(dx) > 1.5) cit.face = dx > 0 ? 1 : -1;
    cit.moving = true; cit.animT += sdt * 9;
  }
  return false;
}

/* ================== работа: завершения ================== */
function finishDig(cit) {
  const t = cellAt(cit.tgt.c, cit.tgt.r);
  if (!t || t.t !== 'debris') { cleanup(cit); return; }
  t.t = 'floor'; t.hp = 0;
  G.stats.dug++;
  const m = ri(4, 9);
  G.R.metal += m;
  if (Math.random() < 0.18) { G.R.parts += 1; toast('В завале найдены запчасти (+1 деталь)', 'good'); }
  discoverAt(cit.tgt.c, cit.tgt.r);
  computeDist();
  if (typeof RND !== 'undefined' && RND.markDirty) {
    RND.markDirty(cit.tgt.c, cit.tgt.r, true);
  }
  toast('Завал расчищен (+' + m + ' металла)', 'good');
  cleanup(cit);
  checkTut(2);
}
function finishDoor(cit) {
  const t = cellAt(cit.tgt.c, cit.tgt.r);
  if (!t || !t.door || !t.pk) { cleanup(cit); return; }
  t.door.state = 'open'; t.pk.opened = true;
  discoverAt(cit.tgt.c, cit.tgt.r);
  computeDist();
  if (typeof RND !== 'undefined' && RND.markDirty) RND.markDirty(cit.tgt.c, cit.tgt.r, true);
  SND.doorEnd();
  const pk = t.pk;
  if (pk.kind === 'stash' && !pk.looted) {
    pk.looted = true; pk.resolved = true; G.stats.resolved++;
    const f = ri(8, 16), m = ri(10, 22), p = ri(0, 2), md = ri(0, 2);
    G.R.food += f; G.R.metal += m; G.R.parts += p; G.R.meds += md;
    toast('Тайник! Еда +' + f + ', металл +' + m + (p ? ', детали +' + p : '') + (md ? ', медикаменты +' + md : ''), 'good');
  } else if (pk.kind === 'lab' && !pk.looted) {
    pk.looted = true; pk.resolved = true; G.stats.resolved++;
    const p = ri(2, 4), md = ri(1, 3);
    G.R.parts += p; G.R.meds += md;
    toast('Старая лаборатория: детали +' + p + ', медикаменты +' + md, 'good');
  } else if (pk.kind === 'ore') {
    toast('Рудная жила! Назначьте добычу — в жиле ~' + Math.round(pk.amount) + ' металла', 'warn');
  } else if (pk.kind === 'gas') {
    pk.leak = true; pk.sealed = false;
    toast('ОПАСНО: газовый карман вскрыт! Заглушите утечку', 'bad');
  }
  if (pk.resolved) checkTut(4);
  cleanup(cit);
}
function finishSeal(cit) {
  const t = cellAt(cit.tgt.c, cit.tgt.r);
  if (t && t.pk) {
    t.pk.leak = false; t.pk.sealed = true; t.pk.resolved = true;
    G.stats.resolved++;
    toast('Утечка заглушена', 'good');
    checkTut(4);
  }
  cleanup(cit);
}
function finishBuild(cit) {
  const job = cit.job;
  const room = job && job.room;
  if (!room) { cleanup(cit); return; }
  if (room.upg) {
    room.upg = false; room.level++;
    toast(ROOMS[room.type].name + ' улучшена до ур. ' + room.level, 'good');
  } else {
    room.built = true; room.prog = CFG.BUILD_T;
    SND.buildDone();
    toast(ROOMS[room.type].name + ' построена', 'good');
    checkTut(3);
  }
  cleanup(cit);
}
function cleanup(cit) {
  if (cit.job) { removeJob(cit.job); cit.job = null; }
  if (cit.room) {
    const rm = G.rooms.get(cit.room);
    if (rm && rm.worker === cit.id) rm.worker = null;
    cit.room = null;
  }
  cit.task = 'idle'; cit.tgt = null; cit.path = []; cit.moving = false; cit.prog = 0;
}

/* ================== вылазка ================== */
function startExpedition(cit) {
  if (G.R.arsenal < 1) { toast('Нужно оружие из арсенала (мастерская)', 'bad'); return false; }
  const st = standCellFor ? null : null;
  const doorCell = { c: 0, r: CFG.ER };
  const path = pathTo(cit, doorCell.c, doorCell.r, false);
  if (!path && !(cit.c === doorCell.c && cit.r === doorCell.r)) { toast('Нет пути к шлюзу', 'bad'); return false; }
  G.R.arsenal--;
  cit.weapon = true;
  cit.task = 'expedition';
  cit.exp = { stage: 'go', tLeft: 0, prog: 0, weapon: true, loot: null };
  cit.path = path || [];
  cit.moving = cit.path.length > 0;
  toast(cit.name + ' отправляется в вылазку в горы', 'warn');
  return true;
}
function expLoot(cit) {
  const bliz = G.bliz.int;
  const loot = {
    parts: ri(1, 3) + (Math.random() < bliz ? 1 : 0),
    food: ri(3, 9), metal: ri(8, 26), meds: ri(0, 2)
  };
  const risk = 0.18 + bliz * 0.17 + G.time.day * 0.004;
  return { loot, hurt: Math.random() < risk };
}
function updateExpedition(cit, sdt) {
  const e = cit.exp;
  if (!e) { cleanup(cit); return; }
  const groundY = cellFY(CFG.ER);
  if (e.stage === 'go') {
    if (moveAlong(cit, sdt)) { e.stage = 'out'; e.prog = 0; }
  } else if (e.stage === 'out') {
    e.prog += sdt / 9;
    cit.px = lerp(cellCX(0) - 26, -480, e.prog);
    cit.py = groundY + Math.pow(e.prog, 1.7) * 58;
    cit.animT += sdt * 9;
    if (e.prog >= 1) {
      e.stage = 'away';
      e.tLeft = rf(6, 10); // игровых часов
      const res = expLoot(cit);
      e.loot = res.loot; e.hurt = res.hurt;
    }
  } else if (e.stage === 'away') {
    e.tLeft -= sdt * CFG.HRS_PER_SEC;
    if (e.tLeft <= 0) {
      if (e.hurt) {
        const dmg = ri(25, 40);
        cit.hp -= dmg;
        if (cit.hp <= 0) {
          toast('Связь с ' + cit.name + ' потеряна… Разведчик не вернулся', 'bad');
          G.stats.lost++;
          cit.exp = null;
          killCitizen(cit, true);
          return;
        }
        toast(cit.name + ' вернулся раненым' + (G.bliz.on ? ' — метель жестока' : ''), 'bad');
      } else {
        toast(cit.name + ' идёт обратно с добычей', 'good');
      }
      e.stage = 'back'; e.prog = 1;
    }
  } else if (e.stage === 'back') {
    e.prog -= sdt / 9;
    cit.px = lerp(cellCX(0) - 26, -480, Math.max(0, e.prog));
    cit.py = groundY + Math.pow(Math.max(0, e.prog), 1.7) * 58;
    cit.animT += sdt * (cit.hp < 60 ? 5 : 9);
    if (e.prog <= 0) {
      e.stage = 'in';
      cit.c = 0; cit.r = CFG.ER;
      cit.px = cellCX(0); cit.py = groundY;
      SND.doorStart();
    }
  } else if (e.stage === 'in') {
    const L = e.loot || { parts: 0, food: 0, metal: 0, meds: 0 };
    G.R.parts += L.parts; G.R.food += L.food; G.R.metal += L.metal; G.R.meds += L.meds;
    if (Math.random() < 0.15) { G.R.arsenal++; toast('Найдено оружие! (+1 в арсенал)', 'good'); }
    toast('Вылазка: детали +' + L.parts + ', еда +' + L.food + ', металл +' + L.metal + (L.meds ? ', медикаменты +' + L.meds : ''), 'good');
    G.R.arsenal++; // оружие вернулось на склад
    cit.weapon = false;
    cit.exp = null;
    cleanup(cit);
    checkTut(4);
  }
}
function killCitizen(cit, outside) {
  const i = G.citizens.indexOf(cit);
  if (i >= 0) G.citizens.splice(i, 1);
  if (cit.job) { removeJob(cit.job); cit.job = null; }
  if (cit.room) { const rm = G.rooms.get(cit.room); if (rm && rm.worker === cit.id) rm.worker = null; }
  if (outside && cit.exp && cit.exp.weapon) { /* оружие потеряно в горах */ }
  else if (cit.weapon) G.R.arsenal++;
  if (G.sel && G.sel.kind === 'cit' && G.sel.id === cit.id) { G.sel = null; if (typeof UI !== 'undefined') UI.selDirty(); }
  G.pop = G.citizens.length;
}

/* ================== обновление жителя ================== */
function updateCitizen(cit, sdt) {
  if (cit.hp <= 0) { killCitizen(cit); return; }
  if (cit.exp) { updateExpedition(cit, sdt); return; }

  // критическая усталость — принудительный отдых
  if (G.autoRest && cit.stam < 8 && ['dig', 'door', 'build', 'mine', 'seal', 'work'].includes(cit.task)) {
    if (typeof UI !== 'undefined' && !UI._stamWarned) { UI._stamWarned = true; }
    assignTask(cit, 'rest');
    return;
  }

  // движение к цели
  if (cit.path.length) { moveAlong(cit, sdt); return; }
  cit.moving = false;

  const s = stamMul(cit);
  const cell = cellAt(cit.c, cit.r);

  switch (cit.task) {
    case 'idle': {
      // лёгкое блуждание у базы
      cit.cd -= sdt;
      if (cit.cd <= 0 && cell && isOpen(cell) && Math.random() < 0.25) {
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const d = nb[(Math.random() * nb.length) | 0];
        const nc = cit.c + d[0], nr = cit.r + d[1];
        if (walkable(nc, nr, false) && G.dist[nr] && G.dist[nr][nc] >= 0 && G.dist[nr][nc] <= 6) {
          const p = pathTo(cit, nc, nr, false);
          if (p) { cit.path = p; cit.moving = true; }
        }
        cit.cd = rf(2, 6);
      }
      break;
    }
    case 'dig': {
      if (!cit.tgt) { cleanup(cit); break; }
      const t = cellAt(cit.tgt.c, cit.tgt.r);
      if (!t || t.t !== 'debris') { finishDig(cit); break; }
      t.hp -= (8.5 + 1.6 * cit.skill.str) * s * sdt;
      cit.animT += sdt * 12;
      cit.sndT -= sdt;
      if (cit.sndT <= 0) { SND.dig(cit.px, cit.py); cit.sndT = 0.42; spawnFX('dust', digPoint(cit), 2); spawnFX('spark', digPoint(cit), 1); }
      if (t.hp <= 0) finishDig(cit);
      break;
    }
    case 'door': {
      if (!cit.tgt) { cleanup(cit); break; }
      const t = cellAt(cit.tgt.c, cit.tgt.r);
      if (!t || !t.door || t.door.state !== 'sealed') { finishDoor(cit); break; }
      t.door.prog += (7.5 + 1.4 * cit.skill.tech) * s * sdt;
      cit.animT += sdt * 10;
      cit.sndT -= sdt;
      if (cit.sndT <= 0) { SND.grind(); cit.sndT = 1.1; spawnFX('spark', digPoint(cit), 2); }
      if (t.door.prog >= CFG.DOOR_HP) finishDoor(cit);
      break;
    }
    case 'build': {
      const room = cit.job && cit.job.room;
      if (!room || (room.built && !room.upg)) { finishBuild(cit); break; }
      room.prog += (9 + 1.5 * cit.skill.tech) * s * sdt;
      cit.animT += sdt * 11;
      cit.sndT -= sdt;
      if (cit.sndT <= 0) { SND.weld(); cit.sndT = 0.55; spawnFX('spark', buildPoint(room), 2); }
      if (room.prog >= CFG.BUILD_T) finishBuild(cit);
      break;
    }
    case 'seal': {
      const t = cit.tgt && cellAt(cit.tgt.c, cit.tgt.r);
      if (!t || !t.pk || !t.pk.leak) { finishSeal(cit); break; }
      t.pk.sealProg = (t.pk.sealProg || 0) + (7 + 1.3 * cit.skill.tech) * s * sdt;
      if (t.pk.sealProg >= 100) finishSeal(cit);
      break;
    }
    case 'mine': {
      const t = cit.tgt && cellAt(cit.tgt.c, cit.tgt.r);
      if (!t || !t.pk || t.pk.kind !== 'ore' || t.pk.amount <= 0) {
        if (t && t.pk) { t.pk.resolved = true; G.stats.resolved++; toast('Жила выработана', 'info'); checkTut(4); }
        cleanup(cit); break;
      }
      const rate = 1.05 * (1 + 0.18 * cit.skill.str) * s * sdt;
      const got = Math.min(rate, t.pk.amount);
      t.pk.amount -= got; G.R.metal += got;
      cit.animT += sdt * 9;
      cit.sndT -= sdt;
      if (cit.sndT <= 0) { SND.pick(); cit.sndT = 0.7; spawnFX('chip', digPoint(cit), 2); }
      break;
    }
    case 'work': {
      const room = cit.room ? G.rooms.get(cit.room) : null;
      if (!room || !room.built) { cleanup(cit); break; }
      const rate = CFG.WORKP[room.level];
      const need = rate * 2.5 * sdt;
      if (G.R.metal >= need) {
        G.R.metal -= need; G.R.parts += rate * sdt;
        cit.animT += sdt * 10;
        cit.sndT -= sdt;
        if (cit.sndT <= 0) { SND.weld(); cit.sndT = 0.6; spawnFX('spark', buildPoint(room), 1); }
      }
      break;
    }
    case 'guard': {
      cit.cd -= sdt;
      break;
    }
    case 'repair': {
      if (G.raid.doorHp >= CFG.RAID_DOOR_HP) { cleanup(cit); break; }
      const cost = 16 * CFG.DOOR_REPAIR_M * s * sdt;
      if (G.R.metal < cost) { toast('Нет металла для ремонта шлюза', 'warn'); cleanup(cit); break; }
      G.R.metal -= cost;
      G.raid.doorHp = Math.min(CFG.RAID_DOOR_HP, G.raid.doorHp + 16 * s * sdt);
      cit.animT += sdt * 11;
      cit.sndT -= sdt;
      if (cit.sndT <= 0) { SND.weld(); cit.sndT = 0.6; spawnFX('spark', { x: cit.px + 10, y: cit.py - 16 }, 2); }
      if (G.raid.doorHp >= CFG.RAID_DOOR_HP) {
        toast('Гермошлюз полностью восстановлен', 'good');
        cleanup(cit);
      }
      break;
    }
    case 'medic': {
      const room = cit.room ? G.rooms.get(cit.room) : null;
      if (!room || !room.built) { cleanup(cit); break; }
      let pat = null, low = 101;
      for (const o of G.citizens) if (o.hp < 100 && o.hp < low && o !== cit) { low = o.hp; pat = o; }
      if (pat) {
        const useMed = G.R.meds >= 1 && Math.random() < 0.02;
        if (useMed) G.R.meds--;
        const rate = (0.55 + 0.1 * room.level) * (useMed ? 1.8 : 1);
        pat.hp = Math.min(100, pat.hp + rate * sdt);
        cit.animT += sdt * 4;
      }
      break;
    }
    case 'rest': {
      const onBed = cit.bed && cit.bedRef !== null;
      const rate = onBed ? 2.6 : 1.15;
      cit.stam = Math.min(100, cit.stam + rate * sdt);
      cit.hp = Math.min(100, cit.hp + 0.06 * sdt);
      if (cit.stam >= 99) {
        cit.bed = null;
        cleanup(cit);
      }
      break;
    }
  }
}
function digPoint(cit) {
  if (!cit.tgt) return { x: cit.px, y: cit.py - 14 };
  const t = cit.tgt;
  const cx = cellCX(t.c), cy = cellFY(t.r);
  const dirx = Math.sign(cx - cit.px) || 0, diry = Math.sign(cellCY(t.r) - (cit.py - CFG.CH * 0.3)) || 0;
  return { x: cit.px + dirx * 16, y: cit.py - 14 + diry * 8 };
}
function buildPoint(room) {
  return { x: cellCX(room.c) + rf(-14, 14), y: cellFY(room.r) - rf(10, 30) };
}

/* ================== мародёры ================== */
function spawnRaid() {
  const n = clamp(2 + Math.floor(G.time.day / 3) + ri(0, 1), 2, 7);
  const gy = cellFY(CFG.ER);
  for (let i = 0; i < n; i++) {
    G.raiders.push({
      x: -540 - i * 36 + rf(-14, 14), y: gy + 4 + i * 2,
      hp: 42 + G.time.day * 2.5, maxhp: 42 + G.time.day * 2.5,
      state: 'approach', t: 0, face: 1, animT: 0,
      target: null, cd: rf(0.4, 1.2), drop: Math.random() < 0.4
    });
  }
  G.raid.on = true;
  G.raid.breached = false;
  G.raid.doorHp = Math.max(0, G.raid.doorHp);
  G.raid.killed = 0;
  G.raid.stealing = false;
  G.alarm = 1;
  SND.alarm(true);
  banner('НАЛЕТ МАРОДЁРОВ!', 'red');
  toast('Мародёры идут к шлюзу! Турель и охрана — к обороне', 'bad');
}
function endRaid(win) {
  G.raid.on = false;
  G.raid.breached = false;
  G.alarm = 0;
  SND.alarm(false);
  G.raiders.length = 0;
  if (win) {
    G.stats.raidsRepelled++;
    banner('АТАКА ОТБИТА', 'cyan');
    toast('Мародёры разбиты. Собрано трофеев: металл +' + (G.raid.killed * 3), 'good');
    G.R.metal += G.raid.killed * 3;
    if (G.raid.doorHp < CFG.RAID_DOOR_HP * 0.999) {
      makeJob('repair', { c: 0, r: CFG.ER }, { airlock: true });
      toast('Шлюз повреждён — назначьте ремонт (клик по шлюзу)', 'warn');
    }
  }
}
function updateRaiders(sdt) {
  const gy = cellFY(CFG.ER);
  const doorX = CFG.FACE_X - 8;
  let alive = 0;
  for (const rd of G.raiders) {
    if (rd.hp <= 0) continue;
    alive++;
    rd.cd -= sdt;
    if (rd.state === 'approach') {
      if (rd.x > doorX - 4) { rd.state = 'door'; }
      else { rd.x += 46 * sdt; rd.face = 1; rd.animT += sdt * 8; }
    } else if (rd.state === 'door') {
      // штурм двери
      G.raid.doorHp -= 6.5 * sdt;
      rd.animT += sdt * 10;
      rd.sndT = (rd.sndT || 0) - sdt;
      if (rd.sndT <= 0) { SND.hitDoor(); rd.sndT = 0.8; spawnFX('spark', { x: CFG.FACE_X - 6, y: gy - 22 }, 2); }
      if (G.raid.doorHp <= 0) {
        G.raid.breached = true;
        SND.breach();
        banner('ШЛЮЗ ВЗЛОМАН!', 'red');
        toast('Мародёры внутри бункера!', 'bad');
        for (const rd2 of G.raiders) if (rd2.state === 'door') rd2.state = 'inside';
        // паника среди мирных
        for (const cit of G.citizens) {
          if (cit.exp || cit.task === 'guard') continue;
          if (cit.c <= 3 && cit.task !== 'rest') assignTask(cit, 'rest');
        }
      }
    } else if (rd.state === 'inside') {
      // искать цель: охранник/вооружённый
      let tgt = null, bd = 1e18;
      for (const cit of G.citizens) {
        if (cit.exp || cit.hp <= 0) continue;
        const d = dist2(cit.px, cit.py, rd.x, rd.y);
        if (d < bd) { bd = d; tgt = cit; }
      }
      if (tgt && bd < 360 * 360) {
        rd.state = 'fight'; rd.target = tgt;
      } else if (!G.raid.stealing) {
        // идти к генераторной и грабить
        const g = findRoom('gen');
        const gx = g ? cellCX(g.c) : cellCX(2);
        if (Math.abs(rd.x - gx) > 12) { rd.x += Math.sign(gx - rd.x) * 44 * sdt; rd.animT += sdt * 8; }
        else {
          G.raid.stealT = (G.raid.stealT || 0) + sdt;
          if (G.raid.stealT > 8) {
            G.raid.stealing = true;
            const sm = Math.round(G.R.metal * 0.3), sf = Math.round(G.R.food * 0.3);
            G.R.metal -= sm; G.R.food -= sf;
            toast('Мародёры украли припасы: металл −' + sm + ', еда −' + sf, 'bad');
            for (const r2 of G.raiders) if (r2.state !== 'fight') r2.state = 'flee';
          }
        }
      } else {
        rd.state = 'flee';
      }
    } else if (rd.state === 'fight') {
      const tgt = rd.target;
      if (!tgt || tgt.hp <= 0 || tgt.exp) { rd.state = G.raid.stealing ? 'flee' : 'inside'; rd.target = null; continue; }
      const d = dist2(tgt.px, tgt.py, rd.x, rd.y);
      if (d > 40 * 40) {
        const dx = tgt.px - rd.x, dy = tgt.py - rd.y, dd = Math.hypot(dx, dy) || 1;
        rd.x += dx / dd * 50 * sdt; rd.y += dy / dd * 50 * sdt;
        rd.animT += sdt * 8;
      } else {
        tgt.hp -= 9 * sdt;
        rd.animT += sdt * 10;
        if (rd.cd <= 0) { SND.shot(0.4); rd.cd = 0.7; spawnFX('muzzle', { x: rd.x, y: rd.y - 20 }, 1); }
        if (tgt.hp <= 0) {
          toast(tgt.name + ' погиб в бою…', 'bad');
          G.stats.lost++;
          killCitizen(tgt);
          rd.target = null;
          rd.state = G.raid.stealing ? 'flee' : 'inside';
        }
      }
    } else if (rd.state === 'flee') {
      rd.x -= 60 * sdt; rd.animT += sdt * 9;
      if (rd.x < -620) { rd.hp = -1; alive--; }
    }
    rd.y = clamp(rd.y, cellFY(CFG.ER) - 6, cellFY(CFG.ER) + 10);
  }
  // убрать мёртвых
  for (let i = G.raiders.length - 1; i >= 0; i--) {
    const rd = G.raiders[i];
    if (rd.hp <= 0) {
      spawnFX('blood', { x: rd.x, y: rd.y - 12 }, 5);
      if (rd.drop) { G.R.arsenal++; }
      G.raid.killed++;
      G.R.metal += 2;
      G.raiders.splice(i, 1);
    }
  }
  if (G.raid.on && alive === 0) endRaid(true);
}

/* стрельба охраны (внутри, по прорвавшимся) */
function guardFire(sdt) {
  if (!G.raid.on) return;
  for (const cit of G.citizens) {
    if (cit.task !== 'guard' || cit.exp || cit.hp <= 0) continue;
    if (!G.raid.breached && !G.raid.stealing) {
      // по внешним не стреляем через закрытую дверь
      if (!G.raiders.some(r => r.x > CFG.FACE_X - 20)) continue;
    }
    let tgt = null, bd = 420 * 420;
    for (const rd of G.raiders) {
      const d = dist2(rd.x, rd.y, cit.px, cit.py);
      if (d < bd) { bd = d; tgt = rd; }
    }
    if (!tgt) continue;
    cit.cd -= sdt;
    if (cit.cd <= 0) {
      cit.cd = 0.85;
      const dmg = 6 + 3 * cit.skill.gun;
      tgt.hp -= dmg;
      SND.shot(0.8);
      spawnFX('muzzle', { x: cit.px, y: cit.py - 22 }, 1);
      G.shots.push({ x1: cit.px, y1: cit.py - 22, x2: tgt.x, y2: tgt.y - 14, life: 0.09, max: 0.09 });
      spawnFX('spark', { x: tgt.x, y: tgt.y - 14 }, 1);
    }
  }
}

/* турели: внешняя у шлюза + посты */
function turretFire(sdt) {
  const sources = [];
  if (!G.deficit) {
    sources.push({ x: CFG.FACE_X - 34, y: cellY(CFG.ER) - 46, dps: 7, outside: true });
    for (const room of G.rooms.values()) {
      if (room.type === 'turret' && room.built) {
        sources.push({ x: cellCX(room.c), y: cellY(room.r) + 34, dps: CFG.TUR[room.level] / 2.2, room });
      }
    }
  }
  for (const src of sources) {
    // кулдаун хранится постоянно: источники пересоздаются каждый кадр
    const holder = src.room || G;
    const cdKey = src.room ? 'cd' : 'outTurretCd';
    holder[cdKey] = (holder[cdKey] || 0) - sdt;
    // наведение
    let tgt = null, bd = 560 * 560;
    for (const rd of G.raiders) {
      if (rd.hp <= 0) continue;
      if (src.outside && rd.x > CFG.FACE_X + CFG.CW * 1.3) continue;
      if (!src.outside && rd.x < CFG.FACE_X - 30 && !G.raid.breached) continue;
      const d = dist2(rd.x, rd.y, src.x, src.y);
      if (d < bd) { bd = d; tgt = rd; }
    }
    const aimA = tgt ? Math.atan2(tgt.y - 14 - src.y, tgt.x - src.x) : (src.room ? src.room.aim : -0.3);
    if (src.room) src.room.aim = lerp(src.room.aim, aimA, Math.min(1, sdt * 5));
    else G.turretAim = lerp(G.turretAim === undefined ? -0.3 : G.turretAim, aimA, Math.min(1, sdt * 5));
    if (tgt && holder[cdKey] <= 0) {
      holder[cdKey] = 0.5 + Math.random() * 0.2;
      const dmg = 4 + Math.random() * 4;
      tgt.hp -= dmg;
      SND.shot(1);
      spawnFX('muzzle', { x: src.x, y: src.y }, 1);
      G.shots.push({ x1: src.x, y1: src.y, x2: tgt.x, y2: tgt.y - 14, life: 0.08, max: 0.08 });
      spawnFX('spark', { x: tgt.x, y: tgt.y - 14 }, 2);
    }
  }
}

/* ================== частицы ================== */
function spawnFX(type, p, n) {
  if (!p) return;
  for (let i = 0; i < (n || 1); i++) {
    if (G.fx.length > 340) G.fx.shift();
    const f = { type, x: p.x, y: p.y, vx: 0, vy: 0, life: 0.6, max: 0.6, size: 2, g: 0 };
    switch (type) {
      case 'spark': f.vx = rf(-70, 70); f.vy = rf(-90, -10); f.g = 260; f.life = f.max = rf(0.25, 0.5); f.size = rf(1, 2.2); break;
      case 'chip': f.vx = rf(-60, 60); f.vy = rf(-70, 10); f.g = 300; f.life = f.max = rf(0.4, 0.8); f.size = rf(1.5, 3); break;
      case 'dust': f.vx = rf(-16, 16); f.vy = rf(-26, -4); f.life = f.max = rf(0.7, 1.4); f.size = rf(3, 7); break;
      case 'smoke': f.vx = rf(-6, 6); f.vy = rf(-22, -10); f.life = f.max = rf(1.2, 2.2); f.size = rf(4, 9); break;
      case 'steam': f.vx = rf(-10, 10); f.vy = rf(-30, -12); f.life = f.max = rf(0.5, 1); f.size = rf(3, 6); break;
      case 'muzzle': f.life = f.max = 0.07; f.size = rf(5, 8); break;
      case 'blood': f.vx = rf(-40, 40); f.vy = rf(-60, 0); f.g = 240; f.life = f.max = rf(0.3, 0.6); f.size = rf(1.5, 3); break;
      case 'gas': f.vx = rf(-8, 8); f.vy = rf(-14, -4); f.life = f.max = rf(1.5, 2.8); f.size = rf(6, 14); break;
    }
    G.fx.push(f);
  }
}
function updateFX(sdt) {
  for (let i = G.fx.length - 1; i >= 0; i--) {
    const f = G.fx[i];
    f.life -= sdt;
    if (f.life <= 0) { G.fx.splice(i, 1); continue; }
    f.vy += f.g * sdt;
    f.x += f.vx * sdt; f.y += f.vy * sdt;
  }
  for (let i = G.shots.length - 1; i >= 0; i--) {
    G.shots[i].life -= sdt;
    if (G.shots[i].life <= 0) G.shots.splice(i, 1);
  }
}

/* --- подсказки --- */
function checkTut(step) {
  if (G.tut < step) G.tut = step;
}
