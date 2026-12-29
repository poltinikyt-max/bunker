'use strict';
/* Headless-проверка «Скалы-0»: логика игры и рендер под стабами DOM/Canvas.
   Запуск: node test/headless.js */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let anyFail = false;

function runBundle(name, sources, scenario) {
  const src = sources.join('\n;\n') + '\n;\n' + scenario;
  const sandbox = { console };
  vm.createContext(sandbox);
  try {
    vm.runInContext(src, sandbox, { filename: name });
    const fails = sandbox.__fails || 0;
    console.log('BUNDLE ' + (fails ? 'FAIL' : 'OK  ') + ': ' + name + (fails ? ' (' + fails + ' ошибок)' : ''));
    if (fails) anyFail = true;
  } catch (e) {
    anyFail = true;
    console.error('BUNDLE CRASH: ' + name);
    console.error(e.stack);
  }
}

/* ---------- общие стабы ---------- */
const commonStubs = `
;(function(){
  if (typeof performance === 'undefined') globalThis.performance = { now: function(){ return Date.now(); } };
  globalThis.__fails = 0;
  globalThis.__rafQ = [];
  globalThis.requestAnimationFrame = function(cb){ globalThis.__rafQ.push(cb); };
  globalThis.__docL = {};
  globalThis.banner = globalThis.banner || function(){};
})();
`;

/* =====================================================================
   ФАЗА 1: чистая логика (core, world, audio, actors, systems) + сценарий
   ===================================================================== */
const phase1Scenario = `
;(function(){
  const out = [];
  function T(name, fn) {
    try { fn(); out.push('OK   ' + name); }
    catch (e) { out.push('FAIL ' + name + ' :: ' + e.message); globalThis.__fails++; }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert'); }
  function tick(seconds) {
    const n = Math.round(seconds * 30);
    for (let i = 0; i < n; i++) sysTick(1 / 30);
  }
  function frontierDig() {
    for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
      const cell = G.grid[r][c];
      if (cell.t !== 'debris') continue;
      const nb = [[1,0],[-1,0],[0,1],[0,-1]];
      for (const [dc,dr] of nb) {
        const n = cellAt(c+dc, r+dr);
        if (n && isOpen(n)) return { c, r };
      }
    }
    return null;
  }
  function findPocket() {
    for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
      const cell = G.grid[r][c];
      if (cell.t === 'pocket' && cell.door && cell.door.state === 'sealed') return { c, r };
    }
    return null;
  }

  T('генерация мира', () => {
    initG();
    genWorld(987654321);
    assert(G.grid.length === CFG.ROWS && G.grid[0].length === CFG.COLS, 'размер сетки');
    assert(G.citizens.length === 3, '3 жителя');
    assert(G.rooms.size === 1, 'стартовая генераторная');
    assert(G.stats.pocketsTotal >= 5, 'гермодвери размещены: ' + G.stats.pocketsTotal);
    assert(G.dist[CFG.ER][0] === 0, 'карта расстояний');
  });

  T('расход еды жителями (свежий мир)', () => {
    initG(); genWorld(123456789);
    const f0 = G.R.food;
    tick(30);
    assert(G.R.food < f0, 'еда расходуется: ' + f0 + ' -> ' + G.R.food);
    initG(); genWorld(987654321);
  });

  T('поиск пути по коридору', () => {
    const p = findPath(0, CFG.ER, 2, CFG.ER, false);
    assert(p && p.length === 2, 'путь длиной 2, получено ' + (p && p.length));
  });

  T('расчистка завала жителем', () => {
    const t = frontierDig();
    assert(t, 'есть доступный завал');
    const cit = G.citizens[0];
    const job = makeJob('dig', t);
    assert(assignTask(cit, 'dig', { c: t.c, r: t.r }, { job }), 'задача назначена');
    const m0 = G.R.metal;
    tick(40);
    assert(G.stats.dug >= 1, 'завал раскопан');
    assert(G.R.metal > m0, 'металл из завала');
    assert(cellAt(t.c, t.r).t === 'floor', 'клетка стала полом');
  });

  T('автораздача работ из очереди', () => {
    const t = frontierDig();
    assert(t, 'есть ещё завал');
    const job = makeJob('dig', t);
    tick(2.5);
    assert(job.worker !== null, 'работа взята свободным жителем');
    tick(40);
    assert(G.stats.dug >= 2, 'второй завал расчищен');
  });

  T('строительство жилого отсека', () => {
    const cell = cellAt(3, CFG.ER);
    assert(cell && cell.t === 'floor', 'клетка под стройку');
    const room = addRoom('living', 3, CFG.ER, false);
    makeJob('build', { c: 3, r: CFG.ER }, { room });
    tick(25);
    assert(room.built, 'комната построена');
    assert(bedCount() === CFG.BEDS[1], 'койки добавлены');
  });

  T('вскрытие гермодвери и содержимое', () => {
    const p = findPocket();
    assert(p, 'есть запечатанная дверь');
    const pocket = cellAt(p.c, p.r);
    // игрок расчищает фронт завалов, пока к гермодвери не появится доступ
    const nbs = [[1,0],[-1,0],[0,1],[0,-1]];
    const hasAccess = () => nbs.some(([dc,dr]) => { const n = cellAt(p.c+dc, p.r+dr); return n && isOpen(n); });
    for (let k = 0; k < 40 && !hasAccess(); k++) {
      const f = frontierDig();
      assert(f, 'фронт завалов ещё есть');
      if (!G.jobs.some(j => j.target.c === f.c && j.target.r === f.r)) makeJob('dig', f);
      G.R.food = Math.max(G.R.food, 30); // отряд не голодает во время длинной расчистки
      tick(20);
    }
    assert(hasAccess(), 'к гермодвери есть доступ');
    const food0 = G.R.food, metal0 = G.R.metal, parts0 = G.R.parts;
    makeJob('door', { c: p.c, r: p.r });
    tick(70);
    assert(pocket.pk.opened === true, 'дверь вскрыта');
    if (pocket.pk.kind === 'stash') assert(G.R.food > food0 || G.R.metal > metal0 || G.R.parts > parts0, 'тайник даёт припасы');
    if (pocket.pk.kind === 'gas') assert(pocket.pk.leak === true, 'газовая утечка началась');
    if (pocket.pk.kind === 'ore') assert(pocket.pk.amount > 0, 'руда в жиле');
  });

  T('добыча руды / заделка газа', () => {
    let done = false;
    for (let r = 0; r < CFG.ROWS && !done; r++) for (let c = 0; c < CFG.COLS && !done; c++) {
      const cell = G.grid[r][c];
      if (cell.t !== 'pocket' || !cell.pk || !cell.pk.opened) continue;
      if (cell.pk.kind === 'ore' && cell.pk.amount > 0) {
        const m0 = G.R.metal;
        makeJob('mine', { c, r });
        tick(45);
        assert(G.R.metal > m0, 'металл добыт из жилы');
        done = true;
      } else if (cell.pk.kind === 'gas' && cell.pk.leak) {
        const o0 = G.R.o2;
        tick(8);
        assert(G.R.o2 < o0, 'падение кислорода от утечки');
        makeJob('seal', { c, r });
        tick(40);
        assert(cell.pk.leak === false, 'утечка заглушена');
        done = true;
      }
    }
    if (!done) out.push('NOTE пропущено: рядом не оказалось руды/газа');
  });

  T('налёт мародёров отбивается турелью', () => {
    assert(!G.deficit, 'энергии хватает для турели');
    spawnRaid();
    assert(G.raid.on && G.raiders.length >= 2, 'рейд начался');
    tick(150);
    assert(G.raiders.length === 0, 'мародёры уничтожены');
    assert(G.raid.on === false, 'рейд завершён');
    assert(G.stats.raidsRepelled >= 1, 'атака отбита');
  });

  T('вылазка разведчика', () => {
    G.R.arsenal = 3;
    const cit = G.citizens.find(c => c.task === 'idle') || G.citizens[0];
    assert(assignTask(cit, 'expedition'), 'вылазка назначена');
    assert(cit.exp && G.R.arsenal === 2, 'оружие взято');
    const lost0 = G.stats.lost;
    // ждём завершения: переход, выход, ожидание в горах и возврат (лимит 150 игровых с)
    for (let i = 0; i < 30 * 150 && cit.exp; i++) {
      if (cit.exp.stage === 'away') cit.exp.tLeft = Math.min(cit.exp.tLeft, 0.01);
      sysTick(1 / 30);
    }
    // исход: вернулся (с добычей или раненым) либо погиб (учтено в статистике)
    const lost = G.stats.lost > lost0;
    assert(cit.exp === null, 'вылазка завершена');
    if (!lost) assert(G.R.arsenal >= 3, 'оружие вернулось на склад');
  });

  T('сохранение и загрузка', () => {
    const dugBefore = G.stats.dug;
    const ser = serializeGame();
    const str = JSON.stringify(ser);
    assert(str.length > 500, 'сериализация непустая');
    const data = JSON.parse(str);
    assert(deserializeGame(data), 'десериализация');
    assert(G.grid.length === CFG.ROWS, 'сетка восстановлена');
    assert(G.citizens.length === ser.citizens.length, 'жители восстановлены');
    assert(G.rooms.size === ser.rooms.length, 'комнаты восстановлены');
    assert(G.stats.dug === dugBefore, 'статистика сохранена');
    tick(2);
  });

  T('конец игры при гибели всех', () => {
    while (G.citizens.length) killCitizen(G.citizens[0]);
    sysTick(1);
    assert(G.gameOver === true, 'gameOver установлен');
  });

  console.log(out.join('\\n'));
})();
`;

/* =====================================================================
   ФАЗА 2: полный стек (рендер+UI+main) под стабами DOM
   ===================================================================== */
const phase2Stubs = `
;(function(){
  function anyProxy() {
    const f = function(){};
    return new Proxy(f, {
      get(t, p) {
        if (p === Symbol.toPrimitive) return (hint) => hint === 'string' ? '' : 0;
        if (p === 'length') return 0;
        if (p === Symbol.iterator) return function*(){};
        if (p === 'then') return undefined;
        const v = t[p];
        if (v !== undefined) return v;
        return anyProxy();
      },
      set(t, p, v) { t[p] = v; return true; },
      apply() { return anyProxy(); },
      construct() { return anyProxy(); },
      has() { return true; }
    });
  }
  function fakeCanvas() {
    const c = { width: 1280, height: 800, style: {} };
    c.getContext = function(){ return anyProxy(); };
    c.addEventListener = function(){};
    c.getBoundingClientRect = function(){ return { left: 0, top: 0, width: 1280, height: 800 }; };
    c.setPointerCapture = function(){};
    return c;
  }
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    addEventListener: function(){},
    AudioContext: undefined, webkitAudioContext: undefined,
    location: { search: '', reload: function(){} }
  };
  globalThis.localStorage = {
    _s: {},
    getItem(k){ return this._s[k] || null; },
    setItem(k,v){ this._s[k] = String(v); },
    removeItem(k){ delete this._s[k]; }
  };
  globalThis.document = {
    addEventListener: function(t,f){ (globalThis.__docL[t] = globalThis.__docL[t]||[]).push(f); },
    getElementById: function(id){ return id === 'cv' ? fakeCanvas() : anyProxy(); },
    createElement: function(tag){ return tag === 'canvas' ? fakeCanvas() : anyProxy(); },
    hidden: false
  };
  globalThis.confirm = function(){ return false; };
  globalThis.setTimeout = function(){ return 0; };
  globalThis.clearTimeout = function(){};
  globalThis.setInterval = function(){ return 0; };
})();
`;

const phase2Scenario = `
;(function(){
  const out = [];
  function T(name, fn) {
    try { fn(); out.push('OK   ' + name); }
    catch (e) { out.push('FAIL ' + name + ' :: ' + e.message); globalThis.__fails++; }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert'); }
  function pump(frames) {
    let now = globalThis.__t || 1000;
    for (let i = 0; i < frames; i++) {
      now += 33;
      const q = globalThis.__rafQ; globalThis.__rafQ = [];
      for (const cb of q) cb(now);
    }
    globalThis.__t = now;
  }

  T('boot запускается', () => {
    const ls = globalThis.__docL['DOMContentLoaded'] || [];
    assert(ls.length > 0, 'слушатель DOMContentLoaded есть');
    ls.forEach(f => f());
  });

  T('240 кадров без ошибок', () => { pump(240); });

  T('метель: 60 кадров', () => { G.bliz.on = true; G.bliz.int = 1; pump(60); });

  T('авария (нет энергии): 60 кадров', () => { G.deficit = true; pump(60); });

  T('рейд с мародёрами: 90 кадров', () => {
    G.deficit = false; G.bliz.int = 0.6;
    if (!G.raid.on) spawnRaid();
    pump(90);
  });

  T('утечка газа и частицы: 60 кадров', () => {
    for (let r = 0; r < CFG.ROWS; r++) for (let c = 0; c < CFG.COLS; c++) {
      const cell = G.grid[r][c];
      if (cell.t === 'pocket' && cell.pk && cell.pk.opened) { cell.pk.leak = true; }
    }
    spawnFX('spark', { x: 400, y: 800 }, 10);
    spawnFX('gas', { x: 500, y: 900 }, 10);
    pump(60);
  });

  T('режимы UI и выделение: 60 кадров', () => {
    G.mode = { kind: 'build', room: 'filter', hoverC: 4, hoverR: CFG.ER };
    G.sel = G.citizens.length ? { kind: 'cit', id: G.citizens[0].id } : null;
    G.cam.z = 1.4; pump(20);
    G.cam.z = 0.4; pump(20);
    G.mode = { kind: null };
  });

  T('зум и камера через UI', () => {
    UI.act('zoomout');
    UI.act('zoomin');
    UI.act('home');
    UI.act('speed:2');
    UI.act('pause');
    UI.act('pause');
    UI.act('build:toggle');
    UI.act('menu');
  });

  console.log(out.join('\\n'));
})();
`;

/* ---------- запуск ---------- */
runBundle('phase1-logic.bundle.js', [commonStubs,
  read('js/core.js'), read('js/world.js'), read('js/audio.js'),
  read('js/actors.js'), read('js/systems.js')], phase1Scenario);

runBundle('phase2-full.bundle.js', [commonStubs, phase2Stubs,
  read('js/core.js'), read('js/world.js'), read('js/audio.js'),
  read('js/actors.js'), read('js/systems.js'), read('js/render.js'),
  read('js/ui.js'), read('js/main.js')], phase2Scenario);

console.log(anyFail ? '\n=== ЕСТЬ ОШИБКИ ===' : '\n=== ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ===');
process.exit(anyFail ? 1 : 0);
