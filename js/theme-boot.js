// Nastaví farbu (skin) a režim ešte pred vykreslením stránky, aby appka „nebliká“.
// Hodnoty sú kópia nastavení z účtu (Prefs ui.skin / ui.mode), ktorú ukladá js/theme.js.
(function () {
  var t = {};
  try { t = JSON.parse(localStorage.getItem('remapp_theme') || '{}') || {}; } catch (e) { /* súkromné okno */ }
  var mode = t.mode === 'light' || t.mode === 'dark' ? t.mode
    : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  var root = document.documentElement;
  root.dataset.mode = mode;
  root.dataset.skin = t.skin || 'azure';
})();
