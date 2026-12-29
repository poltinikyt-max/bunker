'use strict';
/* =====================================================================
   СКАЛА-0: интерфейс — панели, ввод (мышь/тач/клавиатура), тосты
   ===================================================================== */

const ICONS = {
  bolt: '<svg viewBox="0 0 16 16"><path fill="#ffd253" d="M9 1 3 9h4l-1 6 7-8H8z"/></svg>',
  o2: '<svg viewBox="0 0 16 16"><circle cx="6" cy="6" r="4" fill="#6fd3e8"/><circle cx="12" cy="11" r="2.4" fill="#4aa8c0"/></svg>',
  food: '<svg viewBox="0 0 16 16"><rect x="3" y="4" width="10" height="10" rx="1.5" fill="#c98a4a"/><rect x="3" y="6.5" width="10" height="1.6" fill="#8a5a2a"/></svg>',
  metal: '<svg viewBox="0 0 16 16"><path fill="#9fb0c4" d="M4 10h8l2 4H2zM5 5h6l1.8 3.4H3.2z"/></svg>',
  parts: '<svg viewBox="0 0 16 16"><path fill="#c9a25a" d="M8 1l1.2 2.2 2.4-.6.6 2.4L14.2 6 12.6 8l1.6 2-2 1-.6 2.4-2.4-.6L8 15l-1.2-2.2-2.4.6-.6-2.4-2-1L3.4 8 1.8 6l2-1 .6-2.4 2.4.6z"/><circle cx="8" cy="8" r="2.2" fill="#5a4a2a"/></svg>',
  meds: '<svg viewBox="0 0 16 16"><rect x="6.8" y="2" width="2.4" height="12" fill="#e05a4e"/><rect x="2" y="6.8" width="12" height="2.4" fill="#e05a4e"/></svg>',
  pop: '<svg viewBox="0 0 16 16"><circle cx="8" cy="4.5" r="3" fill="#c9d4de"/><path fill="#c9d4de" d="M2.5 14a5.5 4.5 0 0 1 11 0z"/></svg>',
  gun: '<svg viewBox="0 0 16 16"><path fill="#8a97a4" d="M1 6h11l3-1v3l-3 1h-3l-1 4H6l1-4H1z"/></svg>'
};

const UI = (() => {
  let cv = null, topbar, banner, buildbar, buildPanel, panel, camBtns, toastsEl, tutEl, menuEl, overEl;
  let chipEls = {};
  let bannerTimer = null;
  const pointers = new Map();
  let pinchBase = null, downInfo = null, moved = false;
  let uiAcc = 0;

  /* ---------- утилиты DOM ---------- */
  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function btn(label, act, cls) {
    const b = el('button', cls || '', label);
    b.dataset.act = act;
    return b;
  }

  /* ---------- верхняя панель ---------- */
  function buildTopbar() {
    topbar.innerHTML = '';
    const logo = el('div', '', '<div class="t1">СКАЛА-0</div><div class="t2">БУНКЕР В ГОРЕ</div>');
    logo.id = 'logo';
    topbar.appendChild(logo);
    const mk = (id, icon, val) => {
      const c = el('div', 'chip', icon + '<b>' + val + '</b>');
      c.id = 'chip-' + id;
      topbar.appendChild(c);
      chipEls[id] = c;
      return c;
    };
    mk('day', '', 'День 1');
    mk('bolt', ICONS.bolt, '0/0');
    mk('o2', ICONS.o2, '30');
    mk('food', ICONS.food, '0');
    mk('metal', ICONS.metal, '0');
    mk('parts', ICONS.parts, '0');
    mk('meds', ICONS.meds, '0');
    mk('gun', ICONS.gun, '0');
    mk('pop', ICONS.pop, '0/3');
    const right = el('div'); right.id = 'tb-right';
    right.appendChild(btn('⏸', 'pause', 'spd'));
    right.appendChild(btn('1×', 'speed:1', 'spd on'));
    right.appendChild(btn('2×', 'speed:2', 'spd'));
    right.appendChild(btn('3×', 'speed:3', 'spd'));
    right.appendChild(btn('♪', 'sound', 'spd'));
    right.appendChild(btn('☰', 'menu', 'spd'));
    topbar.appendChild(right);
  }

  function updateTopbar() {
    const t = G.time;
    const dayStr = 'День ' + t.day + ' · ' + String(t.hour).padStart(2, '0') + ':' + String(Math.floor(t.min / 10) * 10).padStart(2, '0');
    setChip('day', dayStr, G.bliz.on ? 'warn' : '');
    setChip('bolt', Math.round(G.powerProd) + '/' + G.powerUse.toFixed(1), G.deficit ? 'warn' : '');
    setChip('o2', Math.round(G.R.o2) + '', G.o2warn ? 'warn' : '');
    setChip('food', Math.round(G.R.food) + '', G.starve ? 'warn' : '');
    setChip('metal', Math.round(G.R.metal) + '');
    setChip('parts', Math.floor(G.R.parts) + '');
    setChip('meds', Math.round(G.R.meds) + '');
    setChip('gun', G.R.arsenal + '');
    setChip('pop', G.citizens.length + '/' + popCap() + '');
    const sp = topbar.querySelectorAll('.spd');
    if (sp.length >= 6) {
      sp[0].classList.toggle('on', G.paused);
      sp[1].classList.toggle('on', !G.paused && G.speed === 1);
      sp[2].classList.toggle('on', !G.paused && G.speed === 2);
      sp[3].classList.toggle('on', !G.paused && G.speed === 3);
      sp[4].classList.toggle('on', !G.snd);
    }
  }
  function setChip(id, val, cls) {
    const c = chipEls[id];
    if (!c) return;
    const b = c.querySelector('b');
    if (b && b.textContent !== val) b.textContent = val;
    c.className = 'chip' + (cls ? ' ' + cls : '');
  }

  /* ---------- баннер ---------- */
  function showBanner(text, cls) {
    if (!text) { banner.className = ''; banner.classList.add('hidden'); return; }
    banner.textContent = text;
    banner.className = 'show' + (cls ? ' ' + cls : '');
    if (bannerTimer) clearTimeout(bannerTimer);
    if (cls !== 'red') bannerTimer = setTimeout(() => { banner.className = ''; }, 5200);
  }

  /* ---------- тосты ---------- */
  function syncToasts(dtR) {
    for (let i = G.toasts.length - 1; i >= 0; i--) {
      const t = G.toasts[i];
      t.t += dtR;
      if (!t.dom) {
        t.dom = el('div', 'toast ' + (t.type !== 'info' ? t.type : ''), t.msg);
        toastsEl.appendChild(t.dom);
        requestAnimationFrame(() => { if (t.dom) t.dom.classList.add('show'); });
      }
      if (t.t > 4.6) {
        t.dom.classList.remove('show');
        if (t.t > 5) { t.dom.remove(); G.toasts.splice(i, 1); }
      }
    }
    while (toastsEl.children.length > 6) toastsEl.firstChild.remove();
  }

  /* ---------- панель стройки ---------- */
  function buildBuildbar() {
    buildbar.innerHTML = '';
    buildPanel = el('div', 'hidden');
    buildPanel.id = 'buildPanel';
    const h = el('h3', '', 'СТРОЙКА · выбор отсека');
    buildPanel.appendChild(h);
    for (const key in ROOMS) {
      const r = ROOMS[key];
      const d = el('div', 'broom');
      d.innerHTML = '<div class="ic" style="background:' + r.col + '33;border-color:' + r.col + '66"></div>' +
        '<div><div class="nm">' + r.name + '</div><div class="ds">' + r.desc + '</div></div>' +
        '<div class="cost">' + r.cost + '⚙</div>';
      d.dataset.act = 'build:' + key;
      buildPanel.appendChild(d);
    }
    const note = el('div', 'hintbox', 'Кликните по свободной клетке базы, чтобы поставить отсек. Улучшение — клик по построенной комнате.');
    buildPanel.appendChild(note);
    const close = btn('Закрыть', 'build:close');
    buildPanel.appendChild(close);
    buildbar.appendChild(buildPanel);
    buildPanel.classList.add('hidden');
    const bb = btn('⚒ СТРОЙКА', 'build:toggle', 'primary');
    bb.id = 'buildBtn';
    buildbar.appendChild(bb);
  }

  /* ---------- панель выбора ---------- */
  function refreshPanel() {
    panel.innerHTML = '';
    panel.classList.add('hidden');
    const S = G.sel;
    if (!S) return;
    panel.classList.remove('hidden');
    const x = btn('×', 'close', 'x');
    panel.appendChild(x);

    if (S.kind === 'cit') {
      const cit = G.citizens.find(c => c.id === S.id);
      if (!cit) { G.sel = null; return; }
      panel.appendChild(el('h2', '', ICONS.pop + ' ' + cit.name +
        (cit.exp ? ' · <span style="color:var(--amber)">ВЫЛАЗКА</span>' : '')));
      panel.appendChild(el('div', 'sub', 'Задача: ' + TASK_LABEL[cit.task] +
        (cit.weapon ? ' · вооружён' : '') + (cit.exp && cit.exp.weapon ? ' · при себе оружие' : '')));
      panel.appendChild(el('div', 'sub', 'Сила ' + cit.skill.str + ' · Техника ' + cit.skill.tech + ' · Стрельба ' + cit.skill.gun));
      const hpBar = el('div', 'bar', '<i class="hp" style="width:' + clamp(cit.hp, 0, 100) + '%"></i>');
      panel.appendChild(el('div', 'prow', '<span>Здоровье</span><b>' + Math.max(0, Math.round(cit.hp)) + '</b>'));
      panel.appendChild(hpBar);
      panel.appendChild(el('div', 'prow', '<span>Бодрость</span><b>' + Math.round(cit.stam) + '</b>'));
      panel.appendChild(el('div', 'bar', '<i class="st" style="width:' + clamp(cit.stam, 0, 100) + '%"></i>'));

      if (cit.exp) {
        const stNames = { go: 'Идёт к шлюзу', out: 'Уходит в горы', away: 'В горах…', back: 'Возвращается', in: 'В шлюзе' };
        panel.appendChild(el('div', 'prow', '<span>Этап</span><b>' + (stNames[cit.exp.stage] || '…') + '</b>'));
        if (cit.exp.stage === 'away')
          panel.appendChild(el('div', 'prow', '<span>Вернётся через</span><b>~' + Math.max(1, Math.round(cit.exp.tLeft)) + ' ч</b>'));
      } else {
        const tg = el('div', 'taskgrid');
        tg.appendChild(btn('⛏ Раскопки', 'task:pick-dig'));
        tg.appendChild(btn('⚯ Вскрыть дверь', 'task:pick-door'));
        tg.appendChild(btn('⚒ Строить', 'task:build'));
        tg.appendChild(btn('🔧 Мастерская', 'task:work'));
        tg.appendChild(btn('🛡 Охрана', 'task:guard'));
        tg.appendChild(btn('✚ Медпункт', 'task:medic'));
        tg.appendChild(btn('⛰ Добыча руды', 'task:pick-mine'));
        tg.appendChild(btn('☢ Заделать газ', 'task:pick-seal'));
        tg.appendChild(btn('🛏 Отдых', 'task:rest'));
        tg.appendChild(btn('⛰ Вылазка', 'task:expedition', 'primary'));
        panel.appendChild(tg);
        panel.appendChild(el('div', 'hintbox',
          'Вылазка требует оружие из арсенала (' + G.R.arsenal + ' шт). Тasks с выбором цели: после клика укажите объект на карте.'));
      }
    } else if (S.kind === 'cell') {
      const cell = cellAt(S.c, S.r);
      if (!cell) { G.sel = null; return; }
      const room = roomAt(S.c, S.r);
      if (room) { roomPanel(room); return; }
      if (cell.t === 'airlock') { airlockPanel(); return; }
      if (cell.t === 'debris') {
        panel.appendChild(el('h2', '', '⛰ Завал'));
        panel.appendChild(el('div', 'sub', 'Обрушенный коридор. За завалом — темнота и, возможно, что-то ценное.'));
        panel.appendChild(btn('⛏ Расчистить', 'job:dig:' + S.c + ':' + S.r, 'primary'));
        if (jobFor('dig', S.c, S.r)) panel.appendChild(el('div', 'hintbox', 'В очереди на расчистку.'));
        return;
      }
      if (cell.t === 'pocket' && cell.door && cell.door.state === 'sealed') {
        panel.appendChild(el('h2', '', '⚯ Запечатанная гермодверь'));
        panel.appendChild(el('div', 'sub', 'Дрались бы резаком… За дверью — герметичный отсек: тайник, лаборатория, жила или газовый карман.'));
        panel.appendChild(btn('⚯ Вскрыть дверь', 'job:door:' + S.c + ':' + S.r, 'primary'));
        return;
      }
      if (cell.t === 'pocket' && cell.pk && cell.pk.opened) {
        const pk = cell.pk;
        if (pk.kind === 'ore') {
          panel.appendChild(el('h2', '', '⛰ Рудная жила'));
          panel.appendChild(el('div', 'prow', '<span>Осталось металла</span><b>~' + Math.round(pk.amount) + '</b>'));
          if (pk.amount > 0) panel.appendChild(btn('⛏ Назначить добычу', 'job:mine:' + S.c + ':' + S.r, 'primary'));
          else panel.appendChild(el('div', 'hintbox', 'Жила выработана.'));
        } else if (pk.kind === 'gas') {
          if (pk.leak) {
            panel.appendChild(el('h2', '', '☢ УТЕЧКА ГАЗА', ));
            panel.appendChild(el('div', 'sub', 'Токсичный карман травит воздух: кислород падает, жители рядом получают отравление.'));
            panel.appendChild(el('div', 'bar', '<i class="pr" style="width:' + (pk.sealProg || 0) + '%"></i>'));
            panel.appendChild(btn('☢ Заделать утечку', 'job:seal:' + S.c + ':' + S.r, 'danger'));
          } else {
            panel.appendChild(el('h2', '', '☢ Газовый карман'));
            panel.appendChild(el('div', 'sub', 'Утечка заглушена. Отсек безопасен и пригоден для застройки.'));
          }
        } else if (pk.kind === 'stash') {
          panel.appendChild(el('h2', '', '📦 Тайник'));
          panel.appendChild(el('div', 'sub', pk.looted ? 'Припасы вывезены на склад.' : 'Ящики с припасами довоенных лет.'));
        } else if (pk.kind === 'lab') {
          panel.appendChild(el('h2', '', '⚗ Лаборатория'));
          panel.appendChild(el('div', 'sub', pk.looted ? 'Ценное вывезено. Стеклянный остов былых открытий.' : 'Старая лаборатория — на столах ещё осталось кое-что полезное.'));
        }
        if (pk.resolved && buildValidAt(S.c, S.r))
          panel.appendChild(el('div', 'hintbox', 'Освободившуюся клетку можно застроить через «Стройка».'));
        return;
      }
      if (buildValidAt(S.c, S.r)) {
        panel.appendChild(el('h2', '', 'Свободная клетка'));
        panel.appendChild(el('div', 'sub', 'Можно построить отсек через панель «Стройка».'));
        return;
      }
      panel.appendChild(el('h2', '', 'Скала'));
      panel.appendChild(el('div', 'sub', 'Нераскопанная порода. Прокладывайте путь завалами.'));
    }
  }
  function roomPanel(room) {
    const R = ROOMS[room.type];
    panel.appendChild(el('h2', '', '<span style="color:' + R.col + '">▣</span> ' + R.name + ' · ур. ' + room.level));
    if (!room.built || room.upg) {
      const label = room.upg ? 'Улучшение до ур. ' + (room.level + 1) : 'Строительство';
      panel.appendChild(el('div', 'prow', '<span>' + label + '</span><b>' + Math.round(room.prog / CFG.BUILD_T * 100) + '%</b>'));
      panel.appendChild(el('div', 'bar', '<i class="pr" style="width:' + clamp(room.prog / CFG.BUILD_T * 100, 0, 100) + '%"></i>'));
      const worker = room.worker ? G.citizens.find(c => c.id === room.worker) : null;
      panel.appendChild(el('div', 'sub', worker ? 'Работает: ' + worker.name : 'Ожидает строителя'));
      return;
    }
    const st = roomOutput(room);
    if (st.power) panel.appendChild(el('div', 'prow', '<span>Энергия</span><b>+' + st.power + '</b>'));
    if (st.o2) panel.appendChild(el('div', 'prow', '<span>Кислород</span><b>+' + st.o2 + '/ч</b>'));
    if (st.beds) panel.appendChild(el('div', 'prow', '<span>Койки</span><b>' + st.beds + '</b>'));
    if (st.dps) panel.appendChild(el('div', 'prow', '<span>Огневая мощь</span><b>' + st.dps + '</b>'));
    if (room.type === 'work') {
      panel.appendChild(el('div', 'prow', '<span>Арсенал</span><b>' + G.R.arsenal + ' ед.</b>'));
      const can = G.R.metal >= CFG.WEAPON_COST.m && G.R.parts >= CFG.WEAPON_COST.p;
      const b = btn('Собрать оружие (' + CFG.WEAPON_COST.m + '⚙+' + CFG.WEAPON_COST.p + '✦)', 'weapon', can ? 'primary' : '');
      b.disabled = !can;
      panel.appendChild(b);
    }
    panel.appendChild(el('div', 'prow', '<span>Потребление энергии</span><b>' + roomDemand(room).toFixed(1) + '</b>'));
    const uc = upgradeCost(room);
    if (uc) {
      const can = G.R.metal >= uc.m && G.R.parts >= uc.p;
      const b = btn('Улучшить до ур. ' + (room.level + 1) + ' (' + uc.m + '⚙' + (uc.p ? '+' + uc.p + '✦' : '') + ')', 'upgrade', can ? 'primary' : '');
      b.disabled = !can || room.upg;
      panel.appendChild(b);
    } else {
      panel.appendChild(el('div', 'hintbox', 'Максимальный уровень.'));
    }
  }
  function airlockPanel() {
    panel.appendChild(el('h2', '', '🚪 Главный гермошлюз'));
    const hp = G.raid.doorHp / CFG.RAID_DOOR_HP * 100;
    panel.appendChild(el('div', 'prow', '<span>Целостность</span><b>' + Math.round(G.raid.doorHp) + '</b>'));
    panel.appendChild(el('div', 'bar', '<i class="' + (hp > 50 ? 'st' : 'hp') + '" style="width:' + clamp(hp, 0, 100) + '%"></i>'));
    if (G.raid.on) {
      panel.appendChild(el('div', 'sub', G.raid.breached ? 'Дверь взломана — бой внутри!' : 'Мародёры штурмуют дверь!'));
    } else if (G.raid.doorHp < CFG.RAID_DOOR_HP) {
      const b = btn('🔧 Починить шлюз', 'repair', 'primary');
      panel.appendChild(b);
      panel.appendChild(el('div', 'hintbox', 'Металл расходуется по мере ремонта.'));
    } else {
      panel.appendChild(el('div', 'sub', 'Дверь цела. Вылазки отправляются отсюда.'));
    }
  }

  /* ---------- меню ---------- */
  function refreshMenu() {
    menuEl.innerHTML = '';
    menuEl.appendChild(el('h3', '', 'МЕНЮ'));
    menuEl.appendChild(btn(G.snd ? '♪ Звук: вкл' : '♪ Звук: выкл', 'sound'));
    menuEl.appendChild(btn(G.quality === 'auto' ? 'Качество: авто' : 'Качество: высокое', 'quality'));
    menuEl.appendChild(btn('Сброс прогресса', 'newgame', 'danger'));
    menuEl.appendChild(el('div', 'hintbox',
      'ПКМ/Esc — отмена · Колесо/щипок — зум · Перетаскивание — камера · Пробел — пауза · 1/2/3 — скорость'));
  }

  /* ---------- обучение ---------- */
  const TUT_TEXTS = [
    '<b>Скала-0</b> — заброшенный комплекс в толще горы. Вы — смотритель трёх выживших.<br>Кликните по жителю и назначьте задачу, или кликните по объекту на карте.',
    'Кликните по <b>тёмному завалу</b> рядом с коридором и нажмите «Расчистить» — путь вглубь скалы прокладывается отбойными молотками.',
    'Пора строить: откройте <b>СТРОЙКА</b> и возведите фильтровальную (воздух) и жилой отсек (койки). Не забывайте про энергию генератора.',
    'За гермодверями скрываются тайники, лаборатории, рудные жилы… и газовые карманы. В метель приходят <b>мародёры</b> — постройте оборонительный пост и назначьте охрану.',
    'Основы освоены, смотритель. Раскопайте весь комплекс, добывайте руду, собирайте оружие и отправляйте <b>вылазки</b> в метель за редкими деталями.'
  ];
  function refreshTut() {
    if (G.tut >= 5 || G.gameOver) { tutEl.classList.add('hidden'); return; }
    tutEl.classList.remove('hidden');
    if (tutEl.dataset.step !== String(G.tut)) {
      tutEl.dataset.step = String(G.tut);
      tutEl.innerHTML = TUT_TEXTS[G.tut] || '';
      const x = btn('×', 'tutoff', 'x');
      tutEl.appendChild(x);
    }
  }

  /* ---------- конец игры ---------- */
  function showGameOver() {
    overEl.innerHTML = '';
    const card = el('div', 'card');
    card.innerHTML = '<h1>БАЗА ПАЛА</h1><p>Последний житель «Скалы-0» погиб. Вентиляция склепа смолкла.<br><br>' +
      'Раскопано завалов: ' + G.stats.dug + '<br>Отсеков открыто: ' + G.stats.resolved + ' / ' + G.stats.pocketsTotal +
      '<br>Налётов отбито: ' + G.stats.raidsRepelled + '<br>Дней прожито: ' + G.time.day + '</p>';
    card.appendChild(btn('Начать заново', 'newgame', 'primary'));
    overEl.appendChild(card);
    overEl.classList.remove('hidden');
  }

  /* ---------- валидация целей ---------- */
  function buildValidAt(c, r) {
    const cell = cellAt(c, r);
    if (!cell) return false;
    if (cell.t !== 'floor' && !(cell.t === 'pocket' && cell.pk && cell.pk.opened && cell.pk.resolved)) return false;
    if (cell.room) return false;
    return true;
  }
  function validTarget(task, c, r) {
    const cell = cellAt(c, r);
    if (!cell || !cell.disc) return false;
    switch (task) {
      case 'dig': return cell.t === 'debris';
      case 'door': return cell.t === 'pocket' && cell.door && cell.door.state === 'sealed';
      case 'mine': return cell.t === 'pocket' && cell.pk && cell.pk.kind === 'ore' && cell.pk.opened && cell.pk.amount > 0;
      case 'seal': return cell.t === 'pocket' && cell.pk && cell.pk.leak;
    }
    return false;
  }

  /* ---------- клики по миру ---------- */
  function worldClick(wx, wy) {
    SND.resume();
    const M = G.mode;
    const cellPos = cellOfPos(wx, wy);
    const c = cellPos.c, r = cellPos.r;

    // размещение постройки
    if (M.kind === 'build' && M.room) {
      if (buildValidAt(c, r)) {
        const cost = ROOMS[M.room].cost;
        if (G.R.metal < cost) { toast('Не хватает металла: нужно ' + cost, 'bad'); return; }
        G.R.metal -= cost;
        const room = addRoom(M.room, c, r, false);
        makeJob('build', { c, r }, { room });
        autoAssign();
        SND.buildDone();
        toast(ROOMS[M.room].name + ' — строительство начато (−' + cost + ' металла)', 'good');
        G.mode = { kind: null };
        buildPanel.classList.add('hidden');
        showBanner('', null);
      } else {
        toast('Здесь строить нельзя: нужна свободная раскопанная клетка', 'warn');
      }
      refreshPanel();
      return;
    }
    // назначение задачи с выбором цели
    if (M.kind === 'assign' && M.cit) {
      const cit = G.citizens.find(x => x.id === M.cit);
      if (cit && validTarget(M.task, c, r)) {
        const job = makeJob(M.task, { c, r });
        if (assignTask(cit, M.task, { c, r }, { job })) {
          SND.click();
          toast(cit.name + ': ' + TASK_LABEL[M.task], 'info');
        }
      } else {
        toast('Цель не подходит для задачи «' + TASK_LABEL[M.task] + '»', 'warn');
      }
      G.mode = { kind: null };
      showBanner('', null);
      refreshPanel();
      return;
    }

    // жители
    for (const cit of G.citizens) {
      if (cit.exp && cit.exp.stage === 'away') continue;
      if (dist2(wx, wy, cit.px, cit.py - 14) < 20 * 20) {
        G.sel = { kind: 'cit', id: cit.id };
        SND.click();
        refreshPanel();
        return;
      }
    }
    // клетки
    const cell = cellAt(c, r);
    if (cell && cell.disc) {
      G.sel = { kind: 'cell', c, r };
      SND.click();
      refreshPanel();
      return;
    }
    G.sel = null;
    refreshPanel();
  }

  /* ---------- камера ---------- */
  function clampCam() {
    const cs = RND.camSize;
    const z = G.cam.z;
    const hw = cs.W / 2 / z, hh = cs.H / 2 / z;
    const L = -700, R = CFG.FACE_X + CFG.COLS * CFG.CW + 100, T = -60, B = CFG.TOP_Y + CFG.ROWS * CFG.CH + 140;
    G.cam.x = (R - L) < hw * 2 ? (L + R) / 2 : clamp(G.cam.x, L + hw, R - hw);
    G.cam.y = (B - T) < hh * 2 ? (T + B) / 2 : clamp(G.cam.y, T + hh, B - hh);
  }
  function zoomAt(sx, sy, factor) {
    const w0 = RND.screenToWorld(sx, sy);
    G.cam.z = clamp(G.cam.z * factor, 0.35, 1.8);
    const w1 = RND.screenToWorld(sx, sy);
    G.cam.x += w0.x - w1.x;
    G.cam.y += w0.y - w1.y;
    clampCam();
  }

  /* ---------- обработчики ввода ---------- */
  function bindInput() {
    cv.addEventListener('pointerdown', e => {
      SND.resume();
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      moved = false;
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinchBase = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), z: G.cam.z };
      } else {
        downInfo = { x: e.clientX, y: e.clientY };
      }
    });
    cv.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (p) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        if (Math.abs(e.clientX - p.sx) + Math.abs(e.clientY - p.sy) > 9) moved = true;
        if (pointers.size === 2 && pinchBase) {
          p.x = e.clientX; p.y = e.clientY;
          const pts = [...pointers.values()];
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (d > 10) {
            const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
            const w0 = RND.screenToWorld(mx, my);
            G.cam.z = clamp(pinchBase.z * d / pinchBase.d, 0.35, 1.8);
            const w1 = RND.screenToWorld(mx, my);
            G.cam.x += w0.x - w1.x; G.cam.y += w0.y - w1.y;
            clampCam();
          }
        } else if (moved && downInfo) {
          G.cam.x -= dx / G.cam.z;
          G.cam.y -= dy / G.cam.z;
          clampCam();
          p.x = e.clientX; p.y = e.clientY;
        }
      }
      // призрак постройки (мышь)
      if (e.pointerType === 'mouse' && G.mode.kind === 'build') {
        const w = RND.screenToWorld(e.clientX, e.clientY);
        const cp = cellOfPos(w.x, w.y);
        G.mode.hoverC = cp.c; G.mode.hoverR = cp.r;
      }
    });
    const up = e => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchBase = null;
      if (p && !moved && downInfo) {
        const w = RND.screenToWorld(e.clientX, e.clientY);
        worldClick(w.x, w.y);
      }
      if (pointers.size === 0) { downInfo = null; moved = false; }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, Math.pow(1.0016, -e.deltaY));
    }, { passive: false });
    cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      cancelMode();
    });

    // клавиатура
    window.addEventListener('keydown', e => {
      const k = e.key;
      if (k === 'Escape') { cancelMode(); G.sel = null; refreshPanel(); menuEl.classList.add('hidden'); }
      if (k === ' ') { e.preventDefault(); act('pause'); }
      if (k === '1') act('speed:1');
      if (k === '2') act('speed:2');
      if (k === '3') act('speed:3');
      if (k === '+' || k === '=') zoomAt(innerWidth / 2, innerHeight / 2, 1.25);
      if (k === '-' || k === '_') zoomAt(innerWidth / 2, innerHeight / 2, 0.8);
      const pan = 40 / G.cam.z;
      if (k === 'ArrowLeft' || k === 'a') { G.cam.x -= pan; clampCam(); }
      if (k === 'ArrowRight' || k === 'd') { G.cam.x += pan; clampCam(); }
      if (k === 'ArrowUp' || k === 'w') { G.cam.y -= pan; clampCam(); }
      if (k === 'ArrowDown' || k === 's') { G.cam.y += pan; clampCam(); }
    });
  }
  function cancelMode() {
    if (G.mode.kind) {
      G.mode = { kind: null };
      showBanner('', null);
      buildPanel.classList.add('hidden');
      toast('Режим отменён', 'info');
    }
  }

  /* ---------- действия кнопок ---------- */
  function act(str) {
    SND.resume();
    const [a, b, c, d] = str.split(':');
    switch (a) {
      case 'pause':
        G.paused = !G.paused;
        break;
      case 'speed':
        G.speed = +b; G.paused = false;
        break;
      case 'sound':
        G.snd = !G.snd;
        SND.resume();
        refreshMenu();
        break;
      case 'quality':
        G.quality = G.quality === 'auto' ? 'high' : 'auto';
        RND.resize();
        refreshMenu();
        break;
      case 'menu':
        menuEl.classList.toggle('hidden');
        refreshMenu();
        break;
      case 'build':
        if (b === 'toggle') {
          buildPanel.classList.toggle('hidden');
          G.mode = { kind: null };
        } else if (b === 'close') {
          buildPanel.classList.add('hidden');
          G.mode = { kind: null };
        } else {
          const cost = ROOMS[b].cost;
          if (G.R.metal < cost) { toast('Не хватает металла: нужно ' + cost, 'bad'); break; }
          buildPanel.classList.add('hidden');
          G.mode = { kind: 'build', room: b, hoverC: null, hoverR: null };
          showBanner('Выберите клетку для «' + ROOMS[b].name + '»', 'amber');
        }
        break;
      case 'task': {
        const cit = G.sel && G.sel.kind === 'cit' ? G.citizens.find(x => x.id === G.sel.id) : null;
        if (!cit) break;
        SND.click();
        if (b === 'pick-dig' || b === 'pick-door' || b === 'pick-mine' || b === 'pick-seal') {
          const task = b.replace('pick-', '');
          G.mode = { kind: 'assign', cit: cit.id, task };
          showBanner(cit.name + ': выберите цель на карте', 'cyan');
        } else if (b === 'build') {
          // взять ближайшую недостроенную комнату (через очередь работ)
          let job = null, bd = 1e18;
          for (const j of G.jobs) {
            if (j.kind !== 'build' || j.worker) continue;
            const dd = dist2(cit.px, cit.py, cellCX(j.target.c), cellFY(j.target.r));
            if (dd < bd) { bd = dd; job = j; }
          }
          if (!job) { toast('Нет активных строек — возведите комнату через «Стройка»', 'warn'); break; }
          if (assignTask(cit, 'build', { c: job.target.c, r: job.target.r, room: job.room }, { job }))
            toast(cit.name + ' отправлен на стройку', 'info');
          refreshPanel();
        } else {
          const ok = assignTask(cit, b);
          if (ok) toast(cit.name + ': ' + TASK_LABEL[b], 'info');
          refreshPanel();
        }
        break;
      }
      case 'job': {
        const kind = b, jc = +c, jr = +d;
        const job = makeJob(kind, { c: jc, r: jr });
        const n = autoAssignOne(job);
        SND.click();
        if (n) toast('Задача назначена', 'info');
        else toast('Свободных жителей нет — задача в очереди', 'warn');
        refreshPanel();
        break;
      }
      case 'upgrade': {
        const room = G.sel && G.sel.kind === 'cell' ? roomAt(G.sel.c, G.sel.r) : null;
        if (!room) break;
        const uc = upgradeCost(room);
        if (!uc || room.upg) break;
        if (G.R.metal < uc.m || G.R.parts < uc.p) { toast('Не хватает ресурсов', 'bad'); break; }
        G.R.metal -= uc.m; G.R.parts -= uc.p;
        room.upg = true; room.prog = 0;
        const job = makeJob('build', { c: room.c, r: room.r }, { room });
        autoAssignOne(job);
        toast('Улучшение начато', 'good');
        refreshPanel();
        break;
      }
      case 'weapon': {
        if (G.R.metal < CFG.WEAPON_COST.m || G.R.parts < CFG.WEAPON_COST.p) break;
        G.R.metal -= CFG.WEAPON_COST.m; G.R.parts -= CFG.WEAPON_COST.p;
        G.R.arsenal++;
        SND.buildDone();
        toast('Оружие собрано и добавлено в арсенал', 'good');
        refreshPanel();
        break;
      }
      case 'repair': {
        const job = makeJob('repair', { c: 0, r: CFG.ER }, { airlock: true });
        autoAssignOne(job);
        toast('Ремонт шлюза назначен', 'info');
        refreshPanel();
        break;
      }
      case 'close':
        G.sel = null;
        refreshPanel();
        break;
      case 'tutoff':
        G.tut = 5;
        refreshTut();
        break;
      case 'newgame':
        if (confirm('Начать новую игру? Текущий прогресс будет удалён.')) {
          try { localStorage.removeItem(CFG.SAVE_KEY); } catch (e) { }
          location.reload();
        }
        break;
    }
    updateTopbar();
  }
  function autoAssignOne(job) {
    let best = null, bd = 1e18;
    for (const cit of G.citizens) {
      if (cit.hp <= 0 || cit.exp || cit.task !== 'idle') continue;
      const dd = dist2(cit.px, cit.py, cellCX(job.target.c), cellFY(job.target.r));
      if (dd < bd) { bd = dd; best = cit; }
    }
    if (!best) return false;
    const t = job.kind === 'build' ? 'build' : job.kind;
    const tgt = job.kind === 'build' ? { c: job.target.c, r: job.target.r, room: job.room } : { c: job.target.c, r: job.target.r };
    const ok = assignTask(best, t, tgt, { job });
    if (!ok) removeJob(job);
    return ok;
  }

  /* ---------- кнопки камеры ---------- */
  function buildCamBtns() {
    camBtns.innerHTML = '';
    camBtns.appendChild(btn('+', 'zoomin'));
    camBtns.appendChild(btn('−', 'zoomout'));
    const home = btn('⌂', 'home');
    camBtns.appendChild(home);
    camBtns.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      SND.resume();
      if (b.dataset.act === 'zoomin') zoomAt(innerWidth / 2, innerHeight / 2, 1.3);
      if (b.dataset.act === 'zoomout') zoomAt(innerWidth / 2, innerHeight / 2, 0.77);
      if (b.dataset.act === 'home') {
        G.cam.x = cellCX(1); G.cam.y = cellCY(CFG.ER); G.cam.z = 0.9;
        clampCam();
      }
    });
  }

  /* ---------- инициализация ---------- */
  function init(canvas) {
    cv = canvas;
    topbar = document.getElementById('topbar');
    banner = document.getElementById('banner');
    buildbar = document.getElementById('buildbar');
    panel = document.getElementById('panel');
    camBtns = document.getElementById('camBtns');
    toastsEl = document.getElementById('toasts');
    tutEl = document.getElementById('tut');
    menuEl = document.getElementById('menuPanel');
    overEl = document.getElementById('over');
    buildTopbar();
    buildBuildbar();
    buildCamBtns();
    bindInput();
    refreshPanel();
    refreshTut();
  }

  function tick(dtR) {
    uiAcc += dtR;
    syncToasts(dtR);
    refreshTut();
    if (uiAcc > 0.25) {
      uiAcc = 0;
      updateTopbar();
      // живые прогресс-бары в панели
      if (G.sel && G.sel.kind === 'cell') {
        const cell = cellAt(G.sel.c, G.sel.r);
        const room = roomAt(G.sel.c, G.sel.r);
        if (room && (!room.built || room.upg)) refreshPanel();
        else if (cell && cell.t === 'pocket' && cell.pk && cell.pk.leak) refreshPanel();
        else if (cell && cell.t === 'airlock' && G.raid.on) refreshPanel();
      }
    }
  }

  return {
    init, tick, act, showBanner, showGameOver,
    toastDirty() { }, selDirty() { refreshPanel(); },
    refreshPanel, clampCam
  };
})();

/* глобальная обёртка баннера событий (используется системами игры) */
function banner(text, cls) { UI.showBanner(text, cls); }
