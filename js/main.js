'use strict';
/* =====================================================================
   СКАЛА-0: точка входа — загрузка, цикл, автосохранение
   ===================================================================== */

const Main = (() => {
  let cv = null, last = 0, saveT = 0;

  function save(silent) {
    try {
      // активный налёт не переносится через сохранение
      if (G.raid.on) {
        G.raiders.length = 0;
        G.raid.on = false;
        G.raid.breached = false;
        G.alarm = 0;
        SND.alarm(false);
      }
      const data = serializeGame();
      localStorage.setItem(CFG.SAVE_KEY, JSON.stringify(data));
      if (!silent) toast('Прогресс сохранён', 'info');
      return true;
    } catch (e) {
      if (!silent) toast('Сохранение недоступно (режим приватности?)', 'warn');
      return false;
    }
  }

  function load() {
    let data = null;
    try {
      const raw = localStorage.getItem(CFG.SAVE_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }
    if (data && data.v === 1 && data.grid) {
      try {
        deserializeGame(data);
        toast('Загружено сохранение · День ' + G.time.day, 'info');
        return true;
      } catch (e) {
        // повреждённое сохранение — новая игра
      }
    }
    initG();
    genWorld((Math.random() * 0x7fffffff) | 0);
    return false;
  }

  function frame(now) {
    const dtR = Math.min(0.06, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (!G.paused && !G.gameOver) sysTick(dtR);
    RND.tickDoorAnim(dtR);
    RND.frame(dtR);
    UI.tick(dtR);
    // автосохранение раз в ~12 c
    saveT += dtR;
    if (saveT > 12) { saveT = 0; save(true); }
    requestAnimationFrame(frame);
  }

  function boot() {
    cv = document.getElementById('cv');
    load();
    RND.init(cv);
    UI.init(cv);
    UI.refreshPanel();
    window.addEventListener('resize', () => { RND.resize(); if (UI.clampCam) UI.clampCam(); });
    window.addEventListener('pagehide', () => save(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });
    window.addEventListener('beforeunload', () => save(true));
    last = performance.now();
    requestAnimationFrame(frame);
  }

  return { boot, save };
})();

document.addEventListener('DOMContentLoaded', () => Main.boot());
