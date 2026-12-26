// ============================================================
// SUITS & CONSTANTS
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
const TIME_TRICK = 11;

const DEFAULT_CONFIG = {
  winPoints: 50, trickPoints: 10, penaltyPoints: -10, bonusPoints: 100,
};

const HISTORY_KEY = 'jogoRusso_history';
const LEGACY_KEY = 'jogoRusso_save_v3';

let game = null;

// ============================================================
// STORAGE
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
// GAME LOGIC
// ============================================================
function generateCardSequence(n, mode) {
  const seq = [];
  for (let i = 0; i < n; i++) seq.push(1);
  for (let i = 2; i <= 7; i++) seq.push(i);
  for (let i = 0; i < n; i++) seq.push(8);
  if (mode === 'full') {
    for (let i = 7; i >= 2; i--) seq.push(i);
    for (let i = 0; i < n; i++) seq.push(1);
  }
  return seq;
}
function createGame(playerNames, mode, config, local) {
  const n = playerNames.length;
  const seq = generateCardSequence(n, mode);
  return {
    id: Date.now(),
    status: 'in_progress',
    local: local || '',
    mode,
    config: { ...config },
    startTime: Date.now(),
    lastModified: Date.now(),
    endTime: null,
    players: playerNames.map(name => ({ name, totalScore: 0, winStreak: 0 })),
    rounds: seq.map((cards, i) => ({
      cards,
      startingPlayer: i % n,
      trump: null,
      bids: new Array(n).fill(null),
      tricks: new Array(n).fill(null),
      scores: new Array(n).fill(null),
      bonusCandidates: [],
      bonusAwarded: [],
    })),
    currentRound: 0,
    phase: 'ready',
  };
}
function getRoundOrder(round) {
  const n = game.players.length;
  const order = [];
  for (let i = 0; i < n; i++) order.push((round.startingPlayer + i) % n);
  return order;
}
function formatDuration(startTime, endTime) {
  if (!startTime || !endTime) return null;
  const ms = endTime - startTime;
  const min = Math.round(ms / 60000);
  return `${min} min`;
}
function recalculateState() {
  const cfg = game.config || DEFAULT_CONFIG;
  game.players.forEach(p => { p.totalScore = 0; p.winStreak = 0; });
  game.rounds.forEach(r => {
    r.bonusCandidates = []; r.bonusAwarded = [];
    r.scores = new Array(game.players.length).fill(null);
  });
  for (let i = 0; i < game.rounds.length; i++) {
    const round = game.rounds[i];
    game.players.forEach((p, idx) => { if (p.winStreak >= 2) round.bonusCandidates.push(idx); });
    if (!round.tricks.every(t => t !== null)) break;
    game.players.forEach((p, idx) => {
      const bid = round.bids[idx], tricks = round.tricks[idx], won = bid === tricks;
      let score;
      if (won) {
        score = cfg.winPoints + cfg.trickPoints * bid;
        p.winStreak++;
        if (p.winStreak >= 3 && cfg.bonusPoints !== 0) {
          score += cfg.bonusPoints; round.bonusAwarded.push(idx); p.winStreak = 0;
        } else if (p.winStreak >= 3) { p.winStreak = 0; }
      } else {
        score = cfg.penaltyPoints * Math.abs(bid - tricks); p.winStreak = 0;
      }
      round.scores[idx] = score; p.totalScore += score;
    });
  }
}
function findTrumpForPlayer(g, playerIdx) {
  for (let r = 0; r < g.rounds.length; r++) {
    const round = g.rounds[r];
    if (round.cards === 8 && round.startingPlayer === playerIdx && round.trump) return round.trump;
  }
  return null;
}

// ============================================================
// MODAL
// ============================================================
function showModal({ title, body, buttons, wide = false }) {
  return new Promise(resolve => {
    const modal = el('modal');
    const box = modal.querySelector('.modal-box');
    box.classList.toggle('wide', wide);
    modal.querySelector('.modal-header').textContent = title;
    modal.querySelector('.modal-body').innerHTML = body;
    const footer = modal.querySelector('.modal-footer');
    footer.innerHTML = '';
    buttons.forEach(btn => {
      const b = document.createElement('button');
      b.textContent = btn.label;
      b.className = 'btn ' + (btn.className || 'btn-primary');
      if (btn.fullRow) b.classList.add('btn-full-row');
      if (btn.disabled) b.disabled = true;
      b.onclick = () => {
        if (btn.validate && !btn.validate()) return;
        const val = btn.getValue ? btn.getValue() : btn.value;
        modal.classList.remove('active');
        resolve(val);
      };
      footer.appendChild(b);
    });
    modal.classList.add('active');
    bindNumberPickers();
  });
}
function numberPickerHTML(id, min, max, value, disabled = false) {
  return `<div class="number-picker">
    <button type="button" class="picker-btn picker-minus" data-target="${id}" ${disabled ? 'disabled' : ''}>−</button>
    <div id="${id}" class="picker-value" data-min="${min}" data-max="${max}" data-value="${value}">${value}</div>
    <button type="button" class="picker-btn picker-plus" data-target="${id}" ${disabled ? 'disabled' : ''}>+</button>
  </div>`;
}
function bindNumberPickers() {
  document.querySelectorAll('.picker-btn').forEach(btn => {
    if (btn.disabled) return;
    btn.onclick = () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      let val = parseInt(target.dataset.value, 10);
      const min = parseInt(target.dataset.min, 10), max = parseInt(target.dataset.max, 10);
      if (btn.classList.contains('picker-minus')) { if (val > min) val--; }
      else { if (val < max) val++; }
      target.dataset.value = val; target.textContent = val;
    };
  });
}

// ============================================================
// ASK BID / TRICKS / TRUMP
// ============================================================
async function askBid(round, orderIndex, restricted, canUndo) {
  const order = getRoundOrder(round);
  const playerIdx = order[orderIndex];
  const player = game.players[playerIdx];
  const maxCards = round.cards;
  const body = `
    <p class="player-name">${escapeHtml(player.name)}</p>
    <p>Quantas mãos <strong>${escapeHtml(player.name)}</strong> acha que vai ganhar?</p>
    ${numberPickerHTML('bidValue', 0, maxCards, 0)}
    <p class="range-hint">Entre 0 e ${maxCards} ${plural(maxCards, 'mão', 'mãos')}</p>
    ${restricted !== null ? `<p class="warning">⚠️ <strong>${escapeHtml(player.name)}</strong> não pode pedir ${restricted} (faria todos acertarem)</p>` : ''}
  `;
  return showModal({
    title: '💭 Palpite',
    body,
    buttons: [
      { label: 'Confirmar', className: 'btn-primary', fullRow: true,
        validate: () => {
          const val = parseInt(el('bidValue').dataset.value, 10);
          if (isNaN(val) || val < 0 || val > maxCards) { alert(`Digite um valor entre 0 e ${maxCards}`); return false; }
          if (restricted !== null && val === restricted) { alert(`${player.name} não pode pedir ${restricted}`); return false; }
          return true;
        },
        getValue: () => parseInt(el('bidValue').dataset.value, 10) },
      { label: 'Cancelar', className: 'btn-secondary', value: null },
      { label: '↶ Desfazer', className: 'btn-secondary', value: 'UNDO', disabled: !canUndo },
    ],
  });
}
async function askTricks(playerName, maxCards, bid, remaining, canUndo) {
  const effectiveMax = Math.min(maxCards, remaining);
  const defaultVal = Math.min(bid, effectiveMax);
  const body = `
    <p class="player-name">${escapeHtml(playerName)}</p>
    <p><strong>${escapeHtml(playerName)}</strong> pediu <strong>${bid} ${plural(bid, 'mão', 'mãos')}</strong>.</p>
    <p>Quantas mãos <strong>${escapeHtml(playerName)}</strong> realmente ganhou?</p>
    ${numberPickerHTML('tricksValue', 0, effectiveMax, defaultVal)}
    <p class="range-hint">Entre 0 e ${effectiveMax} ${plural(effectiveMax, 'mão', 'mãos')}</p>
    ${effectiveMax < maxCards ? `<p class="warning">⚠️ Restam apenas ${effectiveMax} ${plural(effectiveMax, 'mão', 'mãos')} para distribuir</p>` : ''}
  `;
  return showModal({
    title: '🎯 Resultado', body,
    buttons: [
      { label: 'Confirmar', className: 'btn-primary', fullRow: true,
        validate: () => {
          const val = parseInt(el('tricksValue').dataset.value, 10);
          if (isNaN(val) || val < 0 || val > effectiveMax) { alert(`Digite um valor entre 0 e ${effectiveMax}`); return false; }
          return true;
        },
        getValue: () => parseInt(el('tricksValue').dataset.value, 10) },
      { label: '↺ Reiniciar', className: 'btn-secondary', value: 'RESET' },
      { label: '↶ Desfazer', className: 'btn-secondary', value: 'UNDO', disabled: !canUndo },
    ],
  });
}
async function askLastTricks(playerName, maxCards, bid, required, canUndo) {
  const isValid = required >= 0 && required <= maxCards;
  let body;
  if (isValid) {
    body = `
      <p class="player-name">${escapeHtml(playerName)}</p>
      <p><strong>${escapeHtml(playerName)}</strong> pediu <strong>${bid} ${plural(bid, 'mão', 'mãos')}</strong>.</p>
      <p>Confirme que <strong>${escapeHtml(playerName)}</strong> realmente ganhou <strong>${required} ${plural(required, 'mão', 'mãos')}</strong>?</p>
      ${numberPickerHTML('tricksValue', 0, maxCards, required, true)}
      <p class="warning">⚠️ <strong>${escapeHtml(playerName)}</strong> é o último a responder. Como a soma dos resultados deve ser ${maxCards} mãos, este valor está travado.</p>
    `;
  } else {
    body = `
      <p class="player-name">${escapeHtml(playerName)}</p>
      <p><strong>${escapeHtml(playerName)}</strong> pediu <strong>${bid} ${plural(bid, 'mão', 'mãos')}</strong>.</p>
      <p>Quantas mãos <strong>${escapeHtml(playerName)}</strong> realmente ganhou?</p>
      <p class="warning">⚠️ Os resultados anteriores não permitem um valor válido para <strong>${escapeHtml(playerName)}</strong>. Reinicie os resultados.</p>
    `;
  }
  const buttons = [
    { label: '↺ Reiniciar', className: 'btn-secondary', value: 'RESET' },
    { label: '↶ Desfazer', className: 'btn-secondary', value: 'UNDO', disabled: !canUndo },
  ];
  if (isValid) buttons.unshift({ label: 'Confirmar', className: 'btn-primary', fullRow: true, value: required });
  return showModal({ title: '🎯 Resultado', body, buttons });
}
async function askTrump(playerName) {
  const buttonsHtml = SUITS.map(s => `
    <button class="trump-btn" data-suit="${s.icon}">
      <span class="trump-icon ${s.class}">${s.icon}</span>
      <span class="trump-name ${s.class}">${s.name}</span>
    </button>`).join('');
  const body = `
    <p class="player-name">${escapeHtml(playerName)}</p>
    <p>Rodada de 8 cartas — <strong>${escapeHtml(playerName)}</strong> é o primeiro a falar. <strong>Escolha o trunfo:</strong></p>
    <div class="trump-options">${buttonsHtml}</div>
  `;
  return new Promise(resolve => {
    const modal = el('modal');
    modal.querySelector('.modal-header').textContent = '🎴 Escolha de Trunfo';
    modal.querySelector('.modal-body').innerHTML = body;
    const footer = modal.querySelector('.modal-footer');
    footer.innerHTML = '';
    modal.querySelectorAll('.trump-btn').forEach(btn => {
      btn.onclick = () => { modal.classList.remove('active'); resolve(btn.dataset.suit); };
    });
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancelar';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.onclick = () => { modal.classList.remove('active'); resolve(null); };
    footer.appendChild(cancelBtn);
    modal.classList.add('active');
  });
}

// ============================================================
// TABLE HTML
// ============================================================
function buildTableHTML(g) {
  const n = g.players.length;
  const running = new Array(n).fill(0);
  const runningTotals = [];
  for (let r = 0; r < g.rounds.length; r++) {
    runningTotals[r] = [];
    for (let p = 0; p < n; p++) {
      const sc = g.rounds[r].scores[p];
      if (sc !== null && sc !== undefined) running[p] += sc;
      runningTotals[r][p] = running[p];
    }
  }
  let html = '<thead><tr>';
  html += '<th rowspan="2">C</th><th rowspan="2">O</th>';
  g.players.forEach((p, idx) => {
    const classes = ['player-header', 'player-start'];
    if (idx === n - 1) classes.push('player-end');
    html += `<th colspan="2" class="${classes.join(' ')}">${escapeHtml(p.name)}</th>`;
  });
  html += '</tr><tr>';
  g.players.forEach((_, idx) => {
    html += '<th class="sub-header player-start">Palp.</th>';
    html += `<th class="sub-header${idx === n - 1 ? ' player-end' : ''}">Total</th>`;
  });
  html += '</tr></thead><tbody>';

  g.rounds.forEach((round, rIdx) => {
    const isCurrent = rIdx === g.currentRound;
    const isPast = rIdx < g.currentRound;
    const startingPlayer = g.players[round.startingPlayer];
    const orderText = startingPlayer.name.substring(0, 2);

    html += `<tr class="${isCurrent ? 'current-row' : ''} ${isPast ? 'past-row' : ''}">`;
    html += `<td class="cards-cell">${round.cards}</td>`;
    html += `<td class="order-cell">${escapeHtml(orderText)}</td>`;

    g.players.forEach((_, pIdx) => {
      const bid = round.bids[pIdx], tricks = round.tricks[pIdx];
      const isCandidate = round.bonusCandidates.includes(pIdx);
      const gotBonus = round.bonusAwarded.includes(pIdx);
      const isLastPlayer = pIdx === n - 1;

      let bidClass = 'bid-cell player-start', bidText;
      if (bid === null) bidText = '—';
      else if (tricks === null) bidText = bid;
      else { bidText = `${bid}/${tricks}`; bidClass += (bid === tricks) ? ' hit' : ' miss'; }

      const isFuture = rIdx >= g.currentRound;
      let totalClass = 'total-cell', totalText;
      if (isFuture) { totalText = '—'; totalClass += ' future'; }
      else totalText = runningTotals[rIdx][pIdx];

      if (isCandidate) totalClass += ' candidate';
      if (gotBonus) totalClass += ' bonus';
      if (isLastPlayer) totalClass += ' player-end';
      const asterisk = isCandidate ? '<span class="asterisk">*</span>' : '';

      html += `<td class="${bidClass}">${bidText}</td>`;
      html += `<td class="${totalClass}">${totalText}${asterisk}</td>`;
    });
    html += '</tr>';
  });

  html += '<tr class="trump-row"><td colspan="2" class="trump-label">Trunfo</td>';
  g.players.forEach((_, pIdx) => {
    const isLastPlayer = pIdx === n - 1;
    const classes = ['player-start'];
    if (isLastPlayer) classes.push('player-end');
    const trumpIcon = findTrumpForPlayer(g, pIdx);
    let content = '—';
    if (trumpIcon) {
      const s = suitByIcon(trumpIcon);
      if (s) content = `<span class="trump-suit-icon ${s.class}">${s.icon}</span><span class="trump-suit-name ${s.class}">${s.name}</span>`;
    }
    html += `<td colspan="2" class="${classes.join(' ')}" style="background:var(--trump-row-bg)">${content}</td>`;
  });
  html += '</tr>';

  const lastRowIdx = g.rounds.length - 1;
  html += '<tr class="final-total-row"><td colspan="2">Total</td>';
  g.players.forEach((_, pIdx) => {
    const isLastPlayer = pIdx === n - 1;
    const classes = ['player-start'];
    if (isLastPlayer) classes.push('player-end');
    html += `<td colspan="2" class="${classes.join(' ')}">${runningTotals[lastRowIdx][pIdx]}</td>`;
  });
  html += '</tr></tbody>';
  return html;
}
function renderTable() {
  const table = el('scoreTable');
  table.innerHTML = buildTableHTML(game);
  requestAnimationFrame(() => {
    const firstRow = table.querySelector('thead tr:first-child');
    if (firstRow) document.documentElement.style.setProperty('--header-row-1', firstRow.offsetHeight + 'px');
  });
}

// ============================================================
// UPDATE UI
// ============================================================
function updateUI() {
  if (!game) {
    el('gameScreen').classList.remove('active');
    el('setupScreen').classList.add('active');
    updateRecoverButton();
    updateHistoryButton();
    updateTimeEstimate();
    return;
  }
  el('setupScreen').classList.remove('active');
  el('gameScreen').classList.add('active');
  const rIdx = game.currentRound;
  if (rIdx >= game.rounds.length) {
    const sorted = [...game.players].sort((a, b) => b.totalScore - a.totalScore);
    el('roundTitle').textContent = `🏆 ${sorted[0].name} venceu!`;
    el('roundInfo').textContent = `${sorted[0].totalScore} pontos • Fim de jogo`;
  } else {
    const round = game.rounds[rIdx];
    el('roundTitle').textContent = `Rodada ${rIdx + 1} de ${game.rounds.length}`;
    let info = `${round.cards} ${plural(round.cards, 'carta', 'cartas')} por jogador`;
    info += ` • Inicia: ${game.players[round.startingPlayer].name}`;
    if (round.bonusCandidates.length > 0) {
      const names = round.bonusCandidates.map(i => game.players[i].name).join(', ');
      info += ` • ⭐ Candidato${round.bonusCandidates.length > 1 ? 's' : ''}: ${names}`;
    }
    el('roundInfo').textContent = info;
  }
  el('fixRoundBtn').disabled = game.phase !== 'ready' || game.currentRound === 0;
  el('newGameBtn').disabled = (game.phase === 'bidding' || game.phase === 'results');
  renderTable();

  const sticky = el('stickyActions');
  const isGameOver = rIdx >= game.rounds.length;
  const currentMode = sticky.dataset.mode || '';
  if (isGameOver && currentMode !== 'over') {
    sticky.innerHTML = `
      <button id="showWinnersBtn" class="btn btn-primary">🏆 Resultados</button>
      <button id="statsBtn" class="btn btn-secondary">📊 Estatísticas</button>
    `;
    el('showWinnersBtn').onclick = () => showFinalStandings();
    el('statsBtn').onclick = () => showStatistics();
    sticky.dataset.mode = 'over';
  } else if (!isGameOver && currentMode !== 'playing') {
    sticky.innerHTML = `
      <button id="startRoundBtn" class="btn btn-primary">▶ Iniciar</button>
      <button id="resultsBtn" class="btn btn-success">✓ Resultados</button>
    `;
    el('startRoundBtn').onclick = startRound;
    el('resultsBtn').onclick = enterResults;
    sticky.dataset.mode = 'playing';
  }
  if (!isGameOver) {
    el('startRoundBtn').disabled = game.phase !== 'ready';
    el('resultsBtn').disabled = game.phase !== 'playing';
  }
}

// ============================================================
// FLOW
// ============================================================
async function startRound() {
  if (game.phase !== 'ready' || game.currentRound >= game.rounds.length) return;
  const round = game.rounds[game.currentRound];
  const n = game.players.length;
  round.bids = new Array(n).fill(null);
  round.tricks = new Array(n).fill(null);
  round.scores = new Array(n).fill(null);
  round.trump = null;
  game.phase = 'bidding';
  saveGame();
  updateUI();
  await runBiddingLoop(0);
}
async function resumeBidding() {
  const round = game.rounds[game.currentRound];
  const n = game.players.length;
  const order = getRoundOrder(round);
  let startIdx = 0;
  while (startIdx < n && round.bids[order[startIdx]] !== null) startIdx++;
  if (startIdx >= n) { game.phase = 'playing'; saveGame(); updateUI(); return; }
  await runBiddingLoop(startIdx);
}
async function runBiddingLoop(startIdx) {
  const round = game.rounds[game.currentRound];
  const n = game.players.length;
  const order = getRoundOrder(round);

  if (round.bonusCandidates.length > 0 && startIdx === 0) {
    const names = round.bonusCandidates.map(i => game.players[i].name).join(', ');
    const isPlural = round.bonusCandidates.length > 1;
    await showModal({
      title: '🎉 Candidatos a Bônus',
      body: `<p><strong>${escapeHtml(names)}</strong> ${isPlural ? 'são candidatos' : 'é candidato'} a bônus!</p>
             <p>Se ${isPlural ? 'ganharem' : 'ganhar'} esta rodada, ${isPlural ? 'ganham' : 'ganha'} <strong>${(game.config||DEFAULT_CONFIG).bonusPoints} pontos extras</strong>.</p>`,
      buttons: [{ label: 'Entendi', value: true }],
    });
  }
  if (round.cards === 8 && !round.trump) {
    const startingPlayer = game.players[round.startingPlayer];
    const trump = await askTrump(startingPlayer.name);
    if (trump === null) {
      round.bids = new Array(n).fill(null); round.tricks = new Array(n).fill(null);
      round.trump = null; game.phase = 'ready'; saveGame(); updateUI(); return;
    }
    round.trump = trump; saveGame(); updateUI();
  }
  let totalBids = 0;
  for (let j = 0; j < startIdx; j++) totalBids += round.bids[order[j]] || 0;

  let i = startIdx;
  while (i < n) {
    const playerIdx = order[i];
    const isLast = i === n - 1;
    let restricted = null;
    if (isLast) {
      const candidate = round.cards - totalBids;
      if (candidate >= 0 && candidate <= round.cards) restricted = candidate;
    }
    const canUndo = i > 0;
    const result = await askBid(round, i, restricted, canUndo);
    if (result === null) {
      round.bids = new Array(n).fill(null); round.tricks = new Array(n).fill(null);
      round.trump = null; game.phase = 'ready'; saveGame(); updateUI(); return;
    }
    if (result === 'UNDO') {
      if (i > 0) {
        const prevIdx = order[i - 1];
        totalBids -= (round.bids[prevIdx] || 0);
        round.bids[prevIdx] = null;
        i--; saveGame(); updateUI(); continue;
      }
      continue;
    }
    round.bids[playerIdx] = result; totalBids += result;
    saveGame(); updateUI(); i++;
  }
  game.phase = 'playing'; saveGame(); updateUI();
}

async function enterResults() {
  if (game.phase !== 'playing') return;
  game.phase = 'results'; saveGame(); updateUI();
  await runResultsLoop(0);
}
async function resumeResults() {
  const round = game.rounds[game.currentRound];
  const n = game.players.length;
  const order = getRoundOrder(round);
  let startIdx = 0;
  while (startIdx < n && round.tricks[order[startIdx]] !== null) startIdx++;
  if (startIdx >= n) { finishCurrentRound(); return; }
  await runResultsLoop(startIdx);
}
async function runResultsLoop(startIdx) {
  const round = game.rounds[game.currentRound];
  const n = game.players.length;
  const order = getRoundOrder(round);
  let totalTricks = 0;
  for (let j = 0; j < startIdx; j++) totalTricks += round.tricks[order[j]] || 0;

  let i = startIdx;
  while (i < n) {
    const pIdx = order[i];
    const player = game.players[pIdx];
    const bid = round.bids[pIdx];
    const remaining = round.cards - totalTricks;
    const isLast = i === n - 1;
    const canUndo = i > 0;
    const result = isLast
      ? await askLastTricks(player.name, round.cards, bid, remaining, canUndo)
      : await askTricks(player.name, round.cards, bid, remaining, canUndo);

    if (result === 'RESET') {
      round.tricks = new Array(n).fill(null); totalTricks = 0; i = 0;
      saveGame(); updateUI(); continue;
    }
    if (result === null) {
      round.tricks = new Array(n).fill(null);
      game.phase = 'playing'; saveGame(); updateUI(); return;
    }
    if (result === 'UNDO') {
      if (i > 0) {
        const prevIdx = order[i - 1];
        totalTricks -= (round.tricks[prevIdx] || 0);
        round.tricks[prevIdx] = null;
        i--; saveGame(); updateUI(); continue;
      }
      continue;
    }
    round.tricks[pIdx] = result; totalTricks += result;
    saveGame(); updateUI(); i++;
  }
  finishCurrentRound();
}
function finishCurrentRound() {
  recalculateState();
  game.currentRound++;
  game.phase = 'ready';
  if (game.currentRound >= game.rounds.length) {
    game.endTime = Date.now();
    game.status = 'finished';
  }
  saveGame();
  updateUI();
  if (game.currentRound >= game.rounds.length) showFinalStandings();
}
async function deleteLastRound() {
  if (game.phase !== 'ready' || game.currentRound === 0) return;
  const lastIdx = game.currentRound - 1;
  const lastRound = game.rounds[lastIdx];
  const confirmed = await showModal({
    title: '🗑️ Apagar Última Rodada',
    body: `<p>Apagar a <strong>rodada ${lastIdx + 1}</strong> (${lastRound.cards} ${plural(lastRound.cards, 'carta', 'cartas')})?</p>
           <p>Os resultados dessa rodada serão perdidos.</p>`,
    buttons: [
      { label: 'Cancelar', className: 'btn-secondary', value: false },
      { label: 'Apagar', className: 'btn-danger', value: true },
    ],
  });
  if (!confirmed) return;
  const r = game.rounds[lastIdx];
  r.trump = null;
  r.bids = new Array(game.players.length).fill(null);
  r.tricks = new Array(game.players.length).fill(null);
  r.scores = new Array(game.players.length).fill(null);
  r.bonusAwarded = [];
  game.currentRound = lastIdx;
  game.phase = 'ready';
  game.endTime = null;
  game.status = 'in_progress';
  recalculateState();
  saveGame();
  updateUI();
}
async function newGame() {
  if (game) {
    const confirmed = await showModal({
      title: '🔄 Nova Partida',
      body: '<p>Tem certeza que deseja iniciar uma <strong>nova partida</strong>?</p><p>A partida atual será mantida no histórico.</p>',
      buttons: [
        { label: 'Cancelar', className: 'btn-secondary', value: false },
        { label: 'Sim, nova partida', className: 'btn-danger', value: true },
      ],
    });
    if (!confirmed) return;
  }
  showSetup();
}
function showSetup() {
  game = null;
  el('gameScreen').classList.remove('active');
  el('setupScreen').classList.add('active');
  updateRecoverButton();
  updateTimeEstimate();
  updateHistoryButton();
}

// ============================================================
// FINAL STANDINGS / STATS
// ============================================================
function showFinalStandings(gOverride = null) {
  const gg = gOverride || game;
  const sorted = [...gg.players].sort((a, b) => b.totalScore - a.totalScore);
  const top = sorted[0];
  const rows = sorted.map((p, i) => {
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}º`;
    return `<div class="final-rank ${i === 0 ? 'winner' : ''}">
      <span class="rank-medal">${medal}</span>
      <span class="rank-name">${escapeHtml(p.name)}</span>
      <span class="rank-score"><strong>${p.totalScore}</strong> pts</span>
    </div>`;
  }).join('');
  const body = `
    <div class="winner-banner">
      <div class="winner-trophy">🏆</div>
      <div class="winner-name">${escapeHtml(top.name)}</div>
      <div class="winner-score">${top.totalScore} pontos</div>
    </div>
    <div class="final-standing">${rows}</div>
    <p class="range-hint" style="margin-top:16px; text-align:center;">Feche para ver a tabela completa.</p>
  `;
  return showModal({
    title: '🏆 Fim de Jogo!',
    body,
    buttons: [
      { label: 'Compartilhar', className: 'btn-success', value: 'SHARE' },
      { label: 'Ver tabela completa', className: 'btn-primary', value: true },
    ],
  }).then(result => {
    if (result === 'SHARE') shareResult(gg);
  });
}

function computeStats(g) {
  const n = g.players.length;
  const stats = {
    roundsWon: new Array(n).fill(0), tricksWon: new Array(n).fill(0),
    tricksMissed: new Array(n).fill(0), longestStreak: new Array(n).fill(0),
    bonuses: new Array(n).fill(0), maxTricksInRound: new Array(n).fill(0),
    zeroBids: new Array(n).fill(0),
    maxRoundScore: new Array(n).fill(-Infinity), minRoundScore: new Array(n).fill(Infinity),
  };
  const currentStreak = new Array(n).fill(0);
  for (let r = 0; r < g.rounds.length; r++) {
    const round = g.rounds[r];
    if (!round.tricks.every(t => t !== null)) break;
    for (let p = 0; p < n; p++) {
      const bid = round.bids[p], tricks = round.tricks[p], score = round.scores[p];
      const won = bid === tricks;
      if (won) {
        stats.roundsWon[p]++; stats.tricksWon[p] += tricks;
        currentStreak[p]++;
        if (currentStreak[p] > stats.longestStreak[p]) stats.longestStreak[p] = currentStreak[p];
        if (bid === 0) stats.zeroBids[p]++;
        if (tricks > stats.maxTricksInRound[p]) stats.maxTricksInRound[p] = tricks;
      } else {
        currentStreak[p] = 0;
        stats.tricksMissed[p] += Math.abs(bid - tricks);
      }
      if (round.bonusAwarded.includes(p)) stats.bonuses[p]++;
      if (score > stats.maxRoundScore[p]) stats.maxRoundScore[p] = score;
      if (score < stats.minRoundScore[p]) stats.minRoundScore[p] = score;
    }
  }
  const cfg = g.config || DEFAULT_CONFIG;
  const scoreWithoutBonus = g.players.map((p, i) => p.totalScore - (stats.bonuses[i] * cfg.bonusPoints));
  return { stats, scoreWithoutBonus };
}
function buildStatsSections(g) {
  const { stats, scoreWithoutBonus } = computeStats(g);
  return [
    { title: '🎯 Mais acertou rodadas', values: stats.roundsWon, suffix: 'acertos' },
    { title: '🃏 Mais ganhou mãos', values: stats.tricksWon, suffix: 'mãos' },
    { title: '❌ Menos errou mãos', values: stats.tricksMissed, suffix: 'erros', sortAsc: true },
    { title: '⭐ Mais ganhou bônus', values: stats.bonuses, suffix: 'bônus' },
    { title: '💰 Pontuação final sem bônus', values: scoreWithoutBonus, suffix: 'pts' },
    { title: '🔥 Maior sequência', values: stats.longestStreak, suffix: 'seguidas' },
    { title: '💪 Mais mãos em uma rodada', values: stats.maxTricksInRound, suffix: 'mãos' },
    { title: '0️⃣ Mais acertou pedindo zero', values: stats.zeroBids, suffix: 'vezes' },
    { title: '⬆️ Maior pontuação em rodada', values: stats.maxRoundScore.map(v => v === -Infinity ? 0 : v), suffix: 'pts' },
    { title: '⬇️ Menor pontuação em rodada', values: stats.minRoundScore.map(v => v === Infinity ? 0 : v), suffix: 'pts' },
  ];
}
function sortSectionPlayers(sec, g) {
  return g.players
    .map((p, i) => ({ name: p.name, value: sec.values[i] }))
    .sort((a, b) => sec.sortAsc ? a.value - b.value : b.value - a.value);
}
function showStatistics(gOverride = null) {
  const gg = gOverride || game;
  const sections = buildStatsSections(gg);
  const html = sections.map(sec => {
    const sorted = sortSectionPlayers(sec, gg);
    const rows = sorted.map((item, i) => {
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}º`;
      const bg = i === 0 ? 'var(--winner-rank-bg)' : 'var(--modal-surface)';
      const colorStyle = i === 0 ? 'color:var(--winner-rank-fg);' : '';
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:${bg};${colorStyle}border-radius:8px;font-size:0.92rem;${i===0?'font-weight:800;':''}">
        <span style="font-size:1.05rem;min-width:26px;">${medal}</span>
        <span style="flex:1;font-weight:700;">${escapeHtml(item.name)}</span>
        <span style="font-weight:600;white-space:nowrap;">${item.value} ${sec.suffix}</span>
      </div>`;
    }).join('');
    return `<div style="margin-bottom:14px;">
      <h3 style="margin:0 0 6px;font-size:0.95rem;font-weight:700;color:var(--accent-bright);">${sec.title}</h3>
      <div style="display:flex;flex-direction:column;gap:4px;">${rows}</div>
    </div>`;
  }).join('');
  return showModal({
    title: '📊 Estatísticas',
    body: html,
    buttons: [
      { label: 'Compartilhar', className: 'btn-success', value: 'SHARE' },
      { label: 'Fechar', className: 'btn-secondary', value: true },
    ],
  }).then(result => { if (result === 'SHARE') shareStats(gg); });
}

// ============================================================
// SHARE
// ============================================================
async function shareResult(gOverride = null) {
  const gg = gOverride || game;
  const scene = el('shareScene');
  scene.innerHTML = buildShareSceneHTML(gg);
  try {
    const blob = await snapdom.toBlob(scene, { scale: 2, backgroundColor: cssVar('--bg'), format: 'png' });
    await shareOrDownload(blob, `jogo-russo-${new Date().toISOString().slice(0,10)}.png`);
  } catch (err) {
    console.error('Erro:', err);
    await showModal({ title: '❌ Erro', body: '<p>Não foi possível gerar a imagem.</p>', buttons: [{ label: 'OK', className: 'btn-primary', value: true }] });
  } finally { scene.innerHTML = ''; }
}
async function shareStats(gOverride = null) {
  const gg = gOverride || game;
  const scene = el('shareScene');
  scene.innerHTML = buildStatsSceneHTML(gg);
  try {
    const blob = await snapdom.toBlob(scene, { scale: 2, backgroundColor: cssVar('--bg'), format: 'png' });
    await shareOrDownload(blob, `jogo-russo-estat-${new Date().toISOString().slice(0,10)}.png`);
  } catch (err) {
    console.error('Erro:', err);
    await showModal({ title: '❌ Erro', body: '<p>Não foi possível gerar a imagem.</p>', buttons: [{ label: 'OK', className: 'btn-primary', value: true }] });
  } finally { scene.innerHTML = ''; }
}
function buildFooterParts(g) {
  const parts = [];
  if (g.startTime) {
    const startDate = new Date(g.startTime);
    parts.push(`📅 ${startDate.toLocaleDateString('pt-BR')}`);
    if (g.endTime) {
      const endDate = new Date(g.endTime);
      const startStr = startDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const endStr = endDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      parts.push(`🕒 ${startStr} - ${endStr} [${formatDuration(g.startTime, g.endTime)}]`);
    } else {
      parts.push(`🕒 ${startDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
    }
  } else {
    const now = new Date();
    parts.push(`📅 ${now.toLocaleDateString('pt-BR')}`);
    parts.push(`🕒 ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
  }
  if (g.local) parts.push(`📍 ${escapeHtml(g.local)}`);
  return parts;
}
function buildShareSceneHTML(g) {
  const sorted = [...g.players].sort((a, b) => b.totalScore - a.totalScore);
  const tableHtml = buildTableHTML(g);
  const top3 = sorted.slice(0, 3);
  const rankingRows = top3.map((p, i) => {
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉';
    const bg = i === 0 ? cssVar('--winner-rank-bg') : cssVar('--surface');
    const color = i === 0 ? cssVar('--winner-rank-fg') : cssVar('--ink');
    return `<div style="display:flex;align-items:center;gap:14px;padding:14px 16px;background:${bg};color:${color};border-radius:10px;font-size:1.15rem;${i===0?'font-weight:800;':''}">
      <span style="font-size:1.5rem;min-width:36px;text-align:center;">${medal}</span>
      <span style="flex:1;font-weight:700;">${escapeHtml(p.name)}</span>
      <span style="font-weight:700;"><strong>${p.totalScore}</strong> pts</span>
    </div>`;
  }).join('');
  const footerParts = buildFooterParts(g);
  return `
    <div style="width:fit-content;max-width:1400px;margin:0 auto;padding:28px;background:${cssVar('--bg')};color:${cssVar('--ink')};font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
      <h1 style="margin:0 0 20px;font-size:1.3rem;font-weight:800;color:${cssVar('--ink-strong')};display:flex;align-items:center;justify-content:center;gap:10px;">
        <img src="icon192.png" style="width:30px;height:30px;border-radius:7px;" alt="">
        Jogo Russo
      </h1>
      <div style="overflow-x:visible;border-radius:12px;border:1px solid ${cssVar('--border')};background:${cssVar('--surface')};">
        <table>${tableHtml}</table>
      </div>
      <div style="margin-top:28px;">
        <h2 style="margin:0 0 12px;font-size:1.3rem;font-weight:800;color:${cssVar('--ink-strong')};text-align:center;">Ranking - Top3</h2>
        <div style="display:flex;flex-direction:column;gap:8px;max-width:460px;margin:0 auto;">
          ${rankingRows}
        </div>
      </div>
      <p style="margin:22px 0 0;text-align:center;font-size:0.9rem;color:${cssVar('--ink-2')};">${footerParts.join('  •  ')}</p>
    </div>`;
}
function buildStatsSceneHTML(g) {
  const sections = buildStatsSections(g);
  const sectionsHtml = sections.map(sec => {
    const sorted = sortSectionPlayers(sec, g);
    const rows = sorted.map((item, i) => {
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}º`;
      const bg = i === 0 ? cssVar('--winner-rank-bg') : cssVar('--surface');
      const color = i === 0 ? cssVar('--winner-rank-fg') : cssVar('--ink');
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:${bg};color:${color};border-radius:8px;font-size:0.95rem;${i===0?'font-weight:800;':''}">
        <span style="font-size:1.15rem;min-width:28px;text-align:center;">${medal}</span>
        <span style="flex:1;font-weight:700;">${escapeHtml(item.name)}</span>
        <span style="font-weight:700;white-space:nowrap;">${item.value} ${sec.suffix}</span>
      </div>`;
    }).join('');
    return `<div>
      <h3 style="margin:0 0 8px;font-size:0.95rem;font-weight:700;color:${cssVar('--accent-bright')};">${sec.title}</h3>
      <div style="display:flex;flex-direction:column;gap:5px;">${rows}</div>
    </div>`;
  }).join('');
  const footerParts = buildFooterParts(g);
  return `
    <div style="width:fit-content;max-width:640px;margin:0 auto;padding:28px;background:${cssVar('--bg')};color:${cssVar('--ink')};font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
      <h1 style="margin:0 0 20px;font-size:1.3rem;font-weight:800;color:${cssVar('--ink-strong')};display:flex;align-items:center;justify-content:center;gap:10px;">
        <img src="icon192.png" style="width:30px;height:30px;border-radius:7px;" alt="">
        Jogo Russo — Estatísticas
      </h1>
      <div style="display:grid;grid-template-columns:260px 260px;gap:16px;">
        ${sectionsHtml}
      </div>
      <p style="margin:24px 0 0;text-align:center;font-size:0.9rem;color:${cssVar('--ink-2')};">${footerParts.join('  •  ')}</p>
    </div>`;
}
async function shareOrDownload(blob, fileName) {
  const file = new File([blob], fileName, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('Share falhou, caindo no download:', err);
    }
  }
  const a = document.createElement('a');
  a.download = fileName;
  a.style.display = 'none';
  a.href = URL.createObjectURL(blob);
  a.addEventListener('click', () => { setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); });
  document.body.appendChild(a);
  a.click();
}

// ============================================================
// HISTORY UI
// ============================================================
function showHistory() {
  const history = sortHistoryDesc(loadHistory());
  const modal = el('modal');
  const box = modal.querySelector('.modal-box');
  box.classList.toggle('wide', false);
  modal.querySelector('.modal-header').textContent = '📂 Histórico de Partidas';

  if (history.length === 0) {
    modal.querySelector('.modal-body').innerHTML = '<p style="text-align:center;color:var(--modal-ink-2);padding:20px 0;">Nenhuma partida registrada ainda.</p>';
    const footer = modal.querySelector('.modal-footer');
    footer.innerHTML = '';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Fechar';
    closeBtn.className = 'btn btn-secondary';
    closeBtn.onclick = () => modal.classList.remove('active');
    footer.appendChild(closeBtn);
    modal.classList.add('active');
    return;
  }

  const itemsHtml = history.map(g => {
    const startDate = g.startTime ? new Date(g.startTime) : null;
    const dateStr = startDate ? startDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
    const timeStr = startDate ? startDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    const isFinished = g.status === 'finished';
    const playersList = g.players.map(p => escapeHtml(p.name)).join(', ');

    let statusLine;
    if (isFinished) {
      const sortedPlayers = [...g.players].sort((a, b) => b.totalScore - a.totalScore);
      const maxScore = Math.max(...sortedPlayers.map(p => p.totalScore));
      const winners = sortedPlayers.filter(p => p.totalScore === maxScore);
      const winnersNames = winners.map(w => escapeHtml(w.name)).join(', ');
      const winnersInfo = `${winnersNames} (${maxScore} pts)`;
      const duration = g.endTime ? ` • ${formatDuration(g.startTime, g.endTime)}` : '';
      statusLine = `🏆 ${winnersInfo}${duration}`;
    } else {
      statusLine = `⏳ Rodada ${g.currentRound + 1} de ${g.rounds.length}`;
    }

    const statusBadge = isFinished
      ? '<span class="badge badge-finished">Finalizada</span>'
      : '<span class="badge badge-in_progress">Em andamento</span>';
    const openLabel = isFinished ? '👁️ Abrir' : '▶ Continuar';

    return `
      <div class="history-item status-${isFinished ? 'finished' : 'in_progress'}">
        <div class="history-item-top">
          <span class="history-date">${dateStr} ${timeStr}</span>
          ${statusBadge}
        </div>
        <div class="history-meta">👥 ${playersList}</div>
        ${g.local ? `<div class="history-meta">📍 ${escapeHtml(g.local)}</div>` : ''}
        <div class="history-winner">${statusLine}</div>
        <div class="history-actions">
          <button class="btn btn-success" data-action="open" data-id="${g.id}">${openLabel}</button>
          <button class="btn btn-danger" data-action="delete" data-id="${g.id}">🗑️ Remover</button>
        </div>
      </div>`;
  }).join('');

  modal.querySelector('.modal-body').innerHTML = itemsHtml;
  const footer = modal.querySelector('.modal-footer');
  footer.innerHTML = '';

  const clearBtn = document.createElement('button');
  clearBtn.textContent = 'Limpar tudo';
  clearBtn.className = 'btn btn-danger';
  clearBtn.onclick = () => { modal.classList.remove('active'); clearHistory(); };
  footer.appendChild(clearBtn);

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Fechar';
  closeBtn.className = 'btn btn-secondary';
  closeBtn.onclick = () => modal.classList.remove('active');
  footer.appendChild(closeBtn);

  modal.querySelectorAll('[data-action]').forEach(btn => {
    btn.onclick = async () => {
      const id = parseInt(btn.dataset.id, 10);
      const action = btn.dataset.action;
      const g = loadHistory().find(x => x.id === id);
      if (!g) return;
      modal.classList.remove('active');
      if (action === 'open') await resumeGame(g);
      else if (action === 'delete') await deleteHistoricalGame(id);
    };
  });

  modal.classList.add('active');
}
async function deleteHistoricalGame(id) {
  const history = loadHistory();
  const g = history.find(x => x.id === id);
  if (!g) return;
  const dateStr = g.startTime ? new Date(g.startTime).toLocaleDateString('pt-BR') : '—';
  const isFinished = g.status === 'finished';

  let infoHtml;
  if (isFinished) {
    const sorted = [...g.players].sort((a, b) => b.totalScore - a.totalScore);
    const maxScore = Math.max(...sorted.map(p => p.totalScore));
    const winners = sorted.filter(p => p.totalScore === maxScore);
    const winnersNames = winners.map(w => `<strong>${escapeHtml(w.name)}</strong>`).join(', ');
    const winnersInfo = `${winnersNames} (${maxScore} pts)`;
    infoHtml = `<p>🏆 ${winners.length > 1 ? 'Vencedores' : 'Vencedor'}: ${winnersInfo}</p>`;
  } else {
    infoHtml = `<p>⏳ Em andamento — rodada ${g.currentRound + 1} de ${g.rounds.length}</p>`;
  }

  const confirmed = await showModal({
    title: '🗑️ Apagar Partida',
    body: `<p>Apagar a partida de <strong>${dateStr}</strong>${g.local ? ` (${escapeHtml(g.local)})` : ''}?</p>
           ${infoHtml}
           <p><strong>Esta ação não pode ser desfeita.</strong></p>`,
    buttons: [
      { label: 'Cancelar', className: 'btn-secondary', value: false },
      { label: 'Apagar', className: 'btn-danger', value: true },
    ],
  });
  if (!confirmed) return;
  saveHistory(history.filter(x => x.id !== id));
  updateRecoverButton();
  updateHistoryButton();
  showHistory();
}
async function clearHistory() {
  const history = loadHistory();
  if (history.length === 0) return;
  const confirmed = await showModal({
    title: '🗑️ Limpar Histórico',
    body: `<p>Apagar <strong>todas as ${history.length} ${plural(history.length, 'partida', 'partidas')}</strong> do histórico?</p>
           <p><strong>Esta ação não pode ser desfeita.</strong></p>`,
    buttons: [
      { label: 'Cancelar', className: 'btn-secondary', value: false },
      { label: 'Apagar tudo', className: 'btn-danger', value: true },
    ],
  });
  if (!confirmed) return;
  saveHistory([]);
  updateRecoverButton();
  updateHistoryButton();
}
async function resumeGame(g) {
  game = g;
  recalculateState();
  updateUI();
  if (game.phase === 'bidding') await resumeBidding();
  else if (game.phase === 'results') await resumeResults();
}

// ============================================================
// SETUP
// ============================================================
function updateNameInputs(count) {
  const container = el('nameInputs');
  container.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = `Jogador ${i + 1}`;
    input.id = `playerName${i}`;
    input.className = 'name-input';
    container.appendChild(input);
  }
}
function estimateTimeSeconds(count, mode) {
  const seq = generateCardSequence(count, mode);
  const rounds = seq.length;
  const totalCards = seq.reduce((a, b) => a + b, 0);
  return rounds * TIME_SHUFFLE + rounds * count * TIME_BID_PER_PLAYER + totalCards * TIME_TRICK;
}
function formatTimeEstimate(count, mode) {
  const seconds = estimateTimeSeconds(count, mode);
  const minutes = seconds / 60;
  const e = Math.round(minutes / 5) * 5;
  const low = Math.max(5, e - 10);
  const high = e + 10;
  return `(de ${low} min a ${high} min)`;
}
function updateTimeEstimate() {
  const count = parseInt(document.querySelector('.count-btn.active').dataset.count, 10);
  const mode = document.querySelector('.mode-btn.active').dataset.mode;
  el('timeEstimate').textContent = formatTimeEstimate(count, mode);
}
function updateRecoverButton() {
  const g = getLastInProgressGame();
  const btn = el('recoverGameBtn');
  if (!btn) return;
  if (g) {
    btn.classList.add('visible');
    const round = g.currentRound;
    const total = g.rounds.length;
    const players = g.players.map(p => p.name).join(', ');
    const info = round >= total ? `${players} • Finalizada` : `${players} • Rodada ${round + 1} de ${total}`;
    el('recoverInfo').textContent = info;
  } else {
    btn.classList.remove('visible');
  }
}
function updateHistoryButton() {
  const history = loadHistory();
  const finished = history.filter(g => g.status === 'finished').length;
  const inProgress = history.filter(g => g.status === 'in_progress').length;
  let text;
  if (history.length === 0) {
    text = 'Nenhuma partida salva';
  } else {
    const parts = [];
    if (finished > 0) parts.push(`${finished} ${plural(finished, 'finalizada', 'finalizadas')}`);
    if (inProgress > 0) parts.push(`${inProgress} em andamento`);
    text = parts.join(' • ');
  }
  const countEl = el('historyCount');
  if (countEl) countEl.textContent = text;
}
async function recoverSavedGame() {
  const g = getLastInProgressGame();
  if (!g) return;
  await resumeGame(g);
}
function startGame() {
  const count = parseInt(document.querySelector('.count-btn.active').dataset.count, 10);
  const mode = document.querySelector('.mode-btn.active').dataset.mode;
  const names = [];
  for (let i = 0; i < count; i++) {
    const v = el(`playerName${i}`).value.trim();
    names.push(v || `Jogador ${i + 1}`);
  }
  const local = el('localInput').value.trim();
  const config = {
    winPoints: parseInt(el('cfgWin').value, 10) || DEFAULT_CONFIG.winPoints,
    trickPoints: parseInt(el('cfgTrick').value, 10) || DEFAULT_CONFIG.trickPoints,
    penaltyPoints: parseInt(el('cfgPenalty').value, 10) || DEFAULT_CONFIG.penaltyPoints,
    bonusPoints: parseInt(el('cfgBonus').value, 10) || DEFAULT_CONFIG.bonusPoints,
  };
  game = createGame(names, mode, config, local);
  recalculateState();
  game.phase = 'ready';
  saveGame();
  updateUI();
}

// ============================================================
// STANDALONE / INSTALL
// ============================================================
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}
function shouldBlockForInstall() {
  return !isStandalone();
}

let deferredPrompt = null;
function setupInstallPrompt() {
  const btn = el('installNowBtn');
  if (!btn) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btn.style.display = 'inline-flex';
  });
  btn.onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btn.style.display = 'none';
  };
  window.addEventListener('appinstalled', () => {
    btn.style.display = 'none';
    deferredPrompt = null;
  });
}

// ============================================================
// SERVICE WORKER
// ============================================================
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registro:', err));
  });
}

// ============================================================
// BOOT
// ============================================================
function boot() {
  migrateLegacy();
  registerSW();

  if (shouldBlockForInstall()) {
    el('installScreen').classList.add('active');
    setupInstallPrompt();

    const card = el('installScreen').querySelector('.install-card');
    if (!card.querySelector('.install-skip-link')) {
      const link = document.createElement('a');
      link.href = '#';
      link.className = 'install-note install-skip-link';
      link.textContent = 'Acessar diretamente pelo navegador';
      link.style.cssText = 'display:block; margin-top:12px; color:var(--ink-2); text-decoration:underline; cursor:pointer; font-size:0.85rem;';
      link.onclick = (e) => {
        e.preventDefault();
        el('installScreen').classList.remove('active');
        el('setupScreen').classList.add('active');
        updateNameInputs(5);
        updateTimeEstimate();
        updateRecoverButton();
        updateHistoryButton();
      };
      card.appendChild(link);
    }
    return;
  }

  el('setupScreen').classList.add('active');
  updateNameInputs(5);
  updateTimeEstimate();
  updateRecoverButton();
  updateHistoryButton();
}

// ============================================================
// INIT
// ============================================================
window.addEventListener('beforeunload', (event) => {
  if (game) {
    event.preventDefault();
    event.returnValue = '';
    return '';
  }
});

window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.count-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.count-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      updateNameInputs(parseInt(btn.dataset.count, 10));
      updateTimeEstimate();
    });
  });
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      updateTimeEstimate();
    });
  });

  el('startGameBtn').addEventListener('click', startGame);
  el('recoverGameBtn').addEventListener('click', recoverSavedGame);
  el('historyBtn').addEventListener('click', showHistory);
  el('fixRoundBtn').addEventListener('click', deleteLastRound);
  el('newGameBtn').addEventListener('click', newGame);

  boot();
});