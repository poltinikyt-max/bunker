'use strict';
/* =====================================================================
   СКАЛА-0: системный тик — время, ресурсы, события
   ===================================================================== */

function roomOutput(room) {
  const L = room.level;
  switch (room.type) {
    case 'gen':    return { power: CFG.GEN[L], o2: CFG.GEN_O2[L] };
    case 'filter': return { o2: CFG.FILTER[L] };
    case 'living': return { beds: CFG.BEDS[L] };
    case 'work':   return { parts: CFG.WORKP[L] };
    case 'med':    return { heal: CFG.HEAL[L] };
    case 'turret': return { dps: CFG.TUR[L] };
  }
  return {};
}
function roomDemand(room) {
  const base = CFG.DEMAND[room.type] || 0;
  return base * (0.7 + 0.3 * room.level);
}

function tickResources(sdt) {
  const dtH = sdt * CFG.HRS_PER_SEC;
  const pop = G.citizens.length;
  G.pop = pop;

  // энергия
  let prod = 0, use = 0.6 + 0.15 * G.lampCells.length;
  for (const room of G.rooms.values()) {
    if (!room.built) continue;
    const o = roomOutput(room);
    prod += o.power || 0;
    use += roomDemand(room);
  }
  if (G.raid.on) use += 1;
  G.powerProd = prod; G.powerUse = use;
  const wasDeficit = G.deficit;
  G.deficit = use > prod + 0.01;
  if (G.deficit !== wasDeficit) {
    if (G.deficit) { toast('НЕДОСТАТОК ЭНЕРГИИ — аварийное освещение', 'bad'); banner('АВАРИЯ: НЕТ ЭНЕРГИИ', 'red'); }
    else banner('', null);
  }

  // кислород
  let o2prod = 0, o2max = 40;
  for (const room of G.rooms.values()) {
    if (!room.built) continue;
    const o = roomOutput(room);
    o2prod += (o.o2 || 0) * (G.deficit && room.type === 'filter' ? 0.5 : 1);
    if (room.type === 'filter') o2max = Math.max(o2max, CFG.O2MAX[room.level]);
  }
  o2prod += Math.max(0, 1.2 - pop * 0.05); // остаточная естественная вентиляция у входа
  const o2use = pop * 0.5;
  let gasDrain = 0;
  for (const cellRow of G.grid) for (const cell of cellRow)
    if (cell.pk && cell.pk.leak) gasDrain += 5;
  G.o2warn = false;
  if (!G.gameOver) {
    G.R.o2 = clamp(G.R.o2 + (o2prod - o2use - gasDrain) * dtH, 0, o2max);
  }
  G.R.o2max = o2max;
  if (G.R.o2 <= 0.01) {
    G.o2warn = true;
    for (const cit of G.citizens) cit.hp -= 8 * dtH * 6; // ≈ -8 hp/игровой час*6
  } else if (G.R.o2 < o2max * 0.2) {
    G.o2warn = true;
  }

  // еда
  const eat = pop * 0.083 * dtH;
  if (G.R.food >= eat) { G.R.food -= eat; G.starve = false; }
  else { G.R.food = 0; G.starve = true; for (const cit of G.citizens) cit.hp -= 3 * dtH * 6; }

  // выносливость вне работы
  for (const cit of G.citizens) {
    if (!['dig', 'door', 'build', 'mine', 'seal', 'work', 'expedition'].includes(cit.task))
      if (cit.task !== 'rest') cit.stam = Math.min(100, cit.stam + 0.5 * sdt);
    if (cit.task === 'expedition') cit.stam = Math.max(0, cit.stam - 0.25 * sdt);
    if (cit.hp < 100 && cit.task !== 'rest') cit.hp = Math.min(100, cit.hp + 0.04 * sdt);
  }

  // газ: урон рядом с утечкой
  for (const row of G.grid) for (const cell of row) {
    if (cell.pk && cell.pk.leak) {
      const gx = cellCX(cell.c), gy = cellCY(cell.r);
      if (Math.random() < sdt * 8) spawnFX('gas', { x: gx + rf(-30, 30), y: gy + rf(-20, 20) }, 1);
      for (const cit of G.citizens) {
        if (cit.exp) continue;
        if (dist2(cit.px, cit.py, gx, gy) < 240 * 240) cit.hp -= 5 * dtH * 6;
      }
    }
  }

  // смерти от условий
  for (let i = G.citizens.length - 1; i >= 0; i--) {
    const cit = G.citizens[i];
    if (cit.hp <= 0) {
      toast(cit.name + ' погиб' + (G.starve ? ' от голода' : (G.o2warn ? ' — нехватка кислорода' : '')), 'bad');
      G.stats.lost++;
      killCitizen(cit);
    }
  }
  if (pop === 0 && !G.gameOver) {
    G.gameOver = true;
    if (typeof UI !== 'undefined' && UI.showGameOver) UI.showGameOver();
  }
}

function tickBlizzard(sdt) {
  const B = G.bliz;
  const dtD = sdt * CFG.HRS_PER_SEC / 24; // в сутках
  if (B.on) {
    B.tLeft -= dtD * 24;
    B.int = clamp(B.int + sdt * 0.12, 0, 1);
    if (B.tLeft <= 0) {
      B.on = false;
      B.nextIn = rf(1.2, 2.6);
      B.int = Math.max(0, B.int);
      if (!G.raid.on) banner('', null);
      toast('Метель утихает', 'info');
    }
    // налёт во время метели
    if (B.raidAt >= 0 && !B.raidDone && !G.raid.on) {
      const prog = 1 - B.tLeft / B.dur;
      if (prog >= B.raidAt) {
        B.raidDone = true;
        spawnRaid();
      }
    }
  } else {
    B.int = clamp(B.int - sdt * 0.1, 0, 1);
    B.nextIn -= dtD;
    if (B.nextIn <= 0) {
      B.on = true;
      B.dur = rf(6, 14);
      B.tLeft = B.dur;
      B.raidDone = false;
      B.raidAt = Math.random() < 0.62 ? rf(0.15, 0.8) : -1;
      banner('МЕТЕЛЬ', 'amber');
      toast('Стена метели накрыла склон. Возможен налёт мародёров', 'warn');
      SND.windGust();
    }
  }
}

function tickArrival(sdt) {
  const A = G.arrival;
  if (A) {
    A.t -= sdt * CFG.HRS_PER_SEC;
    if (A.t <= 0) {
      if (G.citizens.length < popCap() && G.citizens.length < CFG.POP_MAX) {
        const cit = makeCitizen();
        cit.c = 0; cit.r = CFG.ER;
        cit.px = CFG.FACE_X - 30; cit.py = cellFY(CFG.ER);
        G.citizens.push(cit);
        G.pop = G.citizens.length;
        toast('К шлюзу вышел выживший: ' + cit.name + ' присоединяется к базе', 'good');
        SND.doorStart();
      }
      G.arrival = null;
    }
  } else {
    // раз в сутки, в 8:00 — шанс новичка
    if (G.time.hour >= 8 && G.time.min < 30 && !G._arrToday) {
      G._arrToday = true;
      if (G.citizens.length < popCap() && G.citizens.length < CFG.POP_MAX && Math.random() < 0.4) {
        G.arrival = { t: rf(1, 4) };
      }
    }
    if (G.time.hour === 0 && G.time.min < 5) G._arrToday = false;
  }
}

function tickDay(sdt) {
  const dtH = sdt * CFG.HRS_PER_SEC;
  G.time.min += dtH * 60;
  while (G.time.min >= 60) {
    G.time.min -= 60;
    G.time.hour++;
    if (G.time.hour >= 24) {
      G.time.hour = 0;
      G.time.day++;
      toast('День ' + G.time.day, 'info');
    }
  }
}

function tickGasSealHint() { /* подсказки через tutorial */ }

function tickTutorial() {
  const T = G.tut;
  if (T === 0 && G.citizens.some(c => ['dig', 'door', 'build', 'guard'].includes(c.task))) checkTut(1);
}

/* --- главный тик симуляции --- */
function sysTick(dtReal) {
  const sdt = dtReal * G.speed;
  G.sdt = sdt;
  G.t += sdt;

  if (G.gameOver) return;

  tickDay(sdt);
  tickBlizzard(sdt);

  // жители
  for (let i = G.citizens.length - 1; i >= 0; i--) updateCitizen(G.citizens[i], sdt);

  // мародёры и турели
  if (G.raid.on) {
    updateRaiders(sdt);
    guardFire(sdt);
  }
  turretFire(sdt);

  updateFX(sdt);
  tickResources(sdt);
  tickArrival(sdt);
  tickTutorial();

  // автораздача работ — раз в секунду реального времени
  G._jobT = (G._jobT || 0) + dtReal;
  if (G._jobT > 1) { G._jobT = 0; autoAssign(); }

  // звук окружения
  SND.ambient(G.deficit ? 0.3 : 1, G.bliz.int);

  // мигание тревоги
  if (G.raid.on) G.alarm = 1; else G.alarm = Math.max(0, G.alarm - sdt * 0.5);
}
