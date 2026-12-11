/* Poistka štartu (klasický skript, beží pred app.js). Ak sa appka do 12 s nespustí,
 * napr. lebo service worker drží v cache pokazený súbor, zmaže cache a service worker
 * a raz stránku obnoví. Bez nej by pomohlo iba ručné mazanie údajov stránky. */
(function () {
  var KEY = 'remapp_boot_guard';
  setTimeout(function () {
    if (window.__remappBooted) {
      try { sessionStorage.removeItem(KEY); } catch (_) {}
      return;
    }
    try {
      if (sessionStorage.getItem(KEY)) return; // už sme to skúšali, nezacykliť sa
      sessionStorage.setItem(KEY, '1');
    } catch (_) { return; }
    var jobs = [];
    if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
    if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
    Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
  }, 12000);
})();
