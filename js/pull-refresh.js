// Potiahnutie nadol na obnovenie (ako na webových stránkach). Funguje na každej obrazovke,
// ktorá má posúvateľný obsah `.scroll`, keď je odscrollovaný úplne hore. Iba dotyk – myš nie.
import { icon } from './ui.js';

const TRIGGER_PX = 70; // koľko treba potiahnuť (po útlme)
const MAX_PX = 110;

export function initPullToRefresh(root, onRefresh) {
  const ind = document.createElement('div');
  ind.className = 'ptr';
  ind.setAttribute('aria-hidden', 'true');
  ind.innerHTML = `<span class="ptr-bubble">${icon('refresh')}</span>`;
  document.body.appendChild(ind);

  let start = null; // { x, y, scroller }
  let dist = 0;
  let pulling = false;
  let busy = false;

  const set = (d, armed) => {
    ind.style.setProperty('--ptr', `${d}px`);
    ind.style.setProperty('--ptr-rot', `${Math.round(d * 3)}deg`);
    ind.classList.toggle('is-armed', !!armed);
    ind.classList.toggle('is-visible', d > 4 || busy);
  };

  const reset = () => {
    ind.classList.add('is-returning');
    set(0, false);
    setTimeout(() => ind.classList.remove('is-returning'), 220);
  };

  root.addEventListener('touchstart', e => {
    if (busy || e.touches.length !== 1) return;
    const scroller = e.target.closest('.scroll');
    // nie v otvorenom okne, nie pri písaní a nie keď stránka nie je úplne hore
    if (!scroller || scroller.scrollTop > 0 || document.querySelector('.sheet')) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, scroller };
    dist = 0;
    pulling = false;
  }, { passive: true });

  root.addEventListener('touchmove', e => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!pulling) {
      // vodorovný pohyb = potiahnutie položky, nie obnovenie
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { start = null; return; }
      if (dy < 6 || start.scroller.scrollTop > 0) { if (dy < -6) start = null; return; }
      pulling = true;
    }
    if (e.cancelable) e.preventDefault(); // zabráni natiahnutiu celej stránky
    dist = Math.min(MAX_PX, Math.max(0, dy) * 0.5);
    set(dist, dist >= TRIGGER_PX);
  }, { passive: false });

  const end = async () => {
    if (!start) return;
    start = null;
    if (!pulling) return;
    pulling = false;
    if (dist < TRIGGER_PX) return reset();
    busy = true;
    ind.classList.add('is-busy', 'is-returning');
    set(56, false);
    if (navigator.vibrate) navigator.vibrate(10);
    let result;
    try {
      result = await onRefresh();
    } finally {
      busy = false;
      ind.classList.remove('is-busy');
    }
    if (result === 'ok') {
      // úspech: krátko fajka namiesto toastu
      const bubble = ind.querySelector('.ptr-bubble');
      bubble.innerHTML = icon('check');
      ind.classList.add('is-done');
      await new Promise(r => setTimeout(r, 650));
      ind.classList.remove('is-done');
      reset();
      setTimeout(() => { bubble.innerHTML = icon('refresh'); }, 230);
    } else {
      reset();
    }
  };
  root.addEventListener('touchend', end);
  root.addEventListener('touchcancel', () => { start = null; pulling = false; reset(); });
}
