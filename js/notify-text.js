/* Texty push notifikácií. Klasický skript bez importov a exportov: service worker ho načíta cez
 * importScripts, aplikácia cez `import './js/notify-text.js'`. Obaja potom používajú self.RemNotify. */
(function (g) {
  function plural(n, one, few, many) {
    if (n === 1) return one;
    if (n >= 2 && n <= 4) return few;
    return many;
  }

  function parseNames(v) {
    if (Array.isArray(v)) return v;
    try {
      const a = JSON.parse(v || '[]');
      return Array.isArray(a) ? a : [];
    } catch (_) {
      return [];
    }
  }

  /** „Mlieko, Chlieb, Vajcia +2 ďalšie“ */
  function namesText(names, count) {
    const shown = names.slice(0, 3);
    const rest = Math.max(0, count - shown.length);
    return shown.join(', ') + (rest ? ' +' + rest + ' ' + plural(rest, 'ďalšia', 'ďalšie', 'ďalších') : '');
  }

  /** Zlúči novú notifikáciu s tou, ktorá už v telefóne visí pre ten istý zoznam a autora. */
  function merge(prev, next) {
    if (!prev || prev.type !== 'add' || next.type !== 'add' || prev.actor !== next.actor || prev.listId !== next.listId) return next;
    const names = parseNames(prev.names);
    parseNames(next.names).forEach(n => { if (names.indexOf(n) < 0) names.push(n); });
    return Object.assign({}, next, {
      count: String((Number(prev.count) || 0) + (Number(next.count) || 0)),
      names: JSON.stringify(names.slice(0, 8))
    });
  }

  /** { title, body } pre dáta zo servera (všetky hodnoty sú reťazce). */
  function build(d) {
    d = d || {};
    const count = Number(d.count) || 0;
    const who = d.actor || 'Partner';
    const g = d.gender; // 'm' | 'f' | ''
    const title = d.listName || 'RemApp';
    const names = parseNames(d.names);
    switch (d.type) {
      case 'add': {
        const list = namesText(names, count);
        if (g === 'm' || g === 'f') {
          const verb = g === 'f' ? 'pridala' : 'pridal';
          return { title, body: count === 1 ? who + ' ' + verb + ': ' + list : who + ' ' + verb + ' ' + count + ' ' + plural(count, 'položku', 'položky', 'položiek') + ': ' + list };
        }
        return { title, body: who + ': ' + (count === 1 ? 'nová položka' : count + ' ' + plural(count, 'nová položka', 'nové položky', 'nových položiek')) + ' – ' + list };
      }
      case 'done': {
        const n = count ? ' (' + count + ' ' + plural(count, 'položka', 'položky', 'položiek') + ')' : '';
        if (d.listKind === 'other') {
          if (g === 'm' || g === 'f') return { title, body: who + ' ' + (g === 'f' ? 'odškrtla' : 'odškrtol') + ' všetko ✓' + n };
          return { title, body: 'Všetko je hotové ✓' + n + ' – ' + who };
        }
        if (g === 'm' || g === 'f') return { title, body: who + ' ' + (g === 'f' ? 'dokončila' : 'dokončil') + ' nákup ✓' + n };
        return { title, body: 'Nákup je dokončený ✓' + n + ' – ' + who };
      }
      case 'share':
        return { title, body: who + ' s tebou zdieľa tento zoznam.' };
      case 'test':
        return { title: 'RemApp', body: 'Upozornenia fungujú. Takto ti dáme vedieť, keď partner niečo pridá.' };
      default:
        return { title, body: 'V zozname sú zmeny.' };
    }
  }

  g.RemNotify = { build: build, merge: merge, parseNames: parseNames };
})(self);
