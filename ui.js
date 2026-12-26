// ============================================================
// MODAL SYSTEM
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
// TABLE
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
    const maxScore = sorted[0].totalScore;
    const winners = sorted.filter(p => p.totalScore === maxScore);
    const winnerNames = winners.map(w => w.name).join(', ');
    el('roundTitle').textContent = `🏆 ${winnerNames} venceu${winners.length > 1 ? 'ram' : ''}!`;
    el('roundInfo').textContent = `${maxScore} pontos • Fim de jogo`;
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
  const raw = rounds * TIME_SHUFFLE
            + rounds * count * TIME_BID_PER_PLAYER
            + totalCards * count * TIME_TRICK_PER_PLAYER;
  // Partidas longas entram em "ritmo": o custo médio por rodada diminui
  // à medida que as rodadas aumentam. 14 rodadas (4p curto) → fator 1.00;
  // 30 rodadas (6p completo) → fator 0.84.
  const flow = Math.max(0.5, 1.14 - rounds / 100);
  return raw * flow;
}
function formatTimeEstimate(count, mode) {
  const seconds = estimateTimeSeconds(count, mode);
  const minutes = seconds / 60;
  const e = Math.round(minutes / 5) * 5;
  const low = Math.max(5, Math.round(e * 0.85 / 5) * 5);
  const high = Math.round(e * 1.15 / 5) * 5;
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
// THEME
// ============================================================
function applyTheme(theme) {
  const link = el('themeStyle');
  if (link) link.href = theme === 'light' ? 'theme-light.css' : 'theme-dark.css';
  document.documentElement.dataset.theme = theme;
  const metaTC = document.querySelector('meta[name="theme-color"]');
  if (metaTC) metaTC.content = theme === 'light' ? '#F3EEE6' : '#0f1923';
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });
}
function initThemeSelector() {
  const current = getSavedTheme();
  applyTheme(current);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.onclick = () => {
      const theme = btn.dataset.theme;
      saveTheme(theme);
      applyTheme(theme);
    };
  });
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
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registro:', err));
}

// ============================================================
// BOOT
// ============================================================
function boot() {
  migrateLegacy();
  registerSW();

  loadVersion().then(v => {
    const s = el('appVersion');
    if (s && v) s.textContent = v;
  });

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

  initThemeSelector();
  boot();
});