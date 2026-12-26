// ============================================================
// SUITS & COMMON
// ============================================================
// Os naipes têm cores universais (preto / vermelho) — definidas no CSS do tema.
const SUITS = [
  { icon: '♠', name: 'Espadas', class: 'suit-black' },
  { icon: '♥', name: 'Copas',   class: 'suit-red' },
  { icon: '♦', name: 'Ouros',   class: 'suit-red' },
  { icon: '♣', name: 'Paus',    class: 'suit-black' },
];
const suitByIcon = icon => SUITS.find(s => s.icon === icon);

const el = id => document.getElementById(id);
const plural = (n, s, p) => n === 1 ? s : p;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
// Lê um token do tema ativo (definido no :root do theme-*.css)
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const TIME_SHUFFLE = 60;
const TIME_BID_PER_PLAYER = 15;
const TIME_TRICK_PER_PLAYER = 10;

const DEFAULT_CONFIG = { winPoints: 50, trickPoints: 10, penaltyPoints: -10, bonusPoints: 100 };

const HISTORY_KEY = 'jogoRusso_history';
const LEGACY_KEY = 'jogoRusso_save_v3';
const THEME_KEY = 'jogoRusso_theme';

let game = null;

// ============================================================
// PERSISTENCE — HISTORY
// ============================================================
function loadHistory() {
  try {
    const s = localStorage.getItem(HISTORY_KEY);
    return s ? JSON.parse(s) : [];
  } catch (e) { console.warn('loadHistory:', e); return []; }
}
function saveHistory(h) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); }
  catch (e) { console.warn('saveHistory:', e); }
}
function sortHistoryDesc(h) {
  return [...h].sort((a, b) => (b.lastModified || b.startTime || 0) - (a.lastModified || a.startTime || 0));
}
function migrateLegacy() {
  const oldSave = localStorage.getItem(LEGACY_KEY);
  if (!oldSave) return;
  try {
    const g = JSON.parse(oldSave);
    if (!g.id) g.id = g.startTime || Date.now();
    if (!g.status) g.status = (g.currentRound >= g.rounds.length) ? 'finished' : 'in_progress';
    if (typeof g.local === 'undefined') g.local = '';
    if (!g.lastModified) g.lastModified = g.endTime || g.startTime || Date.now();
    const h = loadHistory();
    if (!h.find(x => x.id === g.id)) { h.push(g); saveHistory(h); }
    localStorage.removeItem(LEGACY_KEY);
  } catch (e) { console.warn('migrateLegacy:', e); localStorage.removeItem(LEGACY_KEY); }
}
function saveGame() {
  if (!game) return;
  game.lastModified = Date.now();
  const h = loadHistory();
  const idx = h.findIndex(x => x.id === game.id);
  if (idx >= 0) h[idx] = game; else h.push(game);
  saveHistory(h);
}
function getLastInProgressGame() {
  const h = sortHistoryDesc(loadHistory());
  if (!h.length) return null;
  return h[0].status === 'in_progress' ? h[0] : null;
}

// ============================================================
// PERSISTENCE — THEME
// ============================================================
function getSavedTheme() {
  try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch (e) { return 'dark'; }
}
function saveTheme(theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
}

// ============================================================
// VERSION (lida do CACHE_NAME em sw.js)
// ============================================================
async function loadVersion() {
  try {
    const res = await fetch('sw.js');
    const text = await res.text();
    const m = text.match(/CACHE_NAME\s*=\s*['"]jogo-russo-v([^'"]+)['"]/);
    if (m) return m[1];
  } catch (e) {}
  return null;
}