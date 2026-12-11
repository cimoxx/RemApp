// Nastavenie nasadenia – doplň podľa README (krok 3 a 4).
export const API_URL = 'https://script.google.com/macros/s/AKfycbxCm-4xcz81o2Fcx1skmu_hLTYtL1lQGvYUo3qhufB-w02seUIIhGspLzZC-Dz_lZw38A/exec';
export const GOOGLE_CLIENT_ID = '966607533783-gfhonsihtd4bf6ov0ucs8t0qm62a1an9.apps.googleusercontent.com' ;

// Push notifikácie (README, krok 7). Kým je FIREBASE_CONFIG null, appka funguje bez upozornení.
// Firebase → Project settings → General → Your apps → Web app → SDK setup and configuration (Config).
// Tieto hodnoty nie sú tajné, pokojne môžu byť na GitHube.
export const FIREBASE_CONFIG = const firebaseConfig = {
  apiKey: "AIzaSyD2dbwFjFj_5gg0OVgRwhLfE3fSovEngjg",
  authDomain: "remapp-517413.firebaseapp.com",
  projectId: "remapp-517413",
  storageBucket: "remapp-517413.firebasestorage.app",
  messagingSenderId: "966607533783",
  appId: "1:966607533783:web:4d3864c05654df437e2292",
  measurementId: "G-8CWRGVP8YB"
};
;
// Príklad:
// export const FIREBASE_CONFIG = {
//   apiKey: 'AIza…',
//   authDomain: 'remapp-12345.firebaseapp.com',
//   projectId: 'remapp-12345',
//   messagingSenderId: '966607533783',
//   appId: '1:966607533783:web:abc123'
// };
// Firebase → Project settings → Cloud Messaging → Web Push certificates → Key pair.
export const FIREBASE_VAPID_KEY = 'BFkhjW_x51DtJSPzpHDY6OOjxUj8gbSOQRx45DcTZdZ9rcL1K9wWBRoM8opPHIyTNWyhQo-HoLX3MioynsaM6mQ';

export const POLL_MS = 10_000;
export const PUSH_DEBOUNCE_MS = 500;
export const UNDO_MS = 5_000;
export const REQUEST_TIMEOUT_MS = 25_000;

export const isConfigured = () => !API_URL.startsWith('PASTE') && !GOOGLE_CLIENT_ID.startsWith('PASTE');
