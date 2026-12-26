// ============================================================
// RANKINGS (with ties)
// ============================================================
// Ranking de competição: rank = 1 + número de valores estritamente maiores.
// Ex: [100, 100, 90] → [1, 1, 3]; [100, 90, 90, 80] → [1, 2, 2, 4]
function computeRanks(values) {
  const ranks = [];
  let currentRank = 1;
  for (let i = 0; i < values.length; i++) {
    if (i > 0 && values[i] !== values[i - 1]) currentRank = i + 1;
    ranks.push(currentRank);
  }
  return ranks;
}
function medalForRank(rank) {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `${rank}º`;
}

// ============================================================
// FINAL STANDINGS
// ============================================================
function showFinalStandings(gOverride = null) {
  const gg = gOverride || game;
  const sorted = [...gg.players].sort((a, b) => b.totalScore - a.totalScore);
  const values = sorted.map(p => p.totalScore);
  const ranks = computeRanks(values);
  const topScore = values[0];
  const winnerNames = sorted.filter((_, i) => ranks[i] === 1).map(p => escapeHtml(p.name)).join(', ');

  const rows = sorted.map((p, i) => {
    const rank = ranks[i];
    return `<div class="final-rank ${rank === 1 ? 'winner' : ''}">
      <span class="rank-medal">${medalForRank(rank)}</span>
      <span class="rank-name">${escapeHtml(p.name)}</span>
      <span class="rank-score"><strong>${p.totalScore}</strong> pts</span>
    </div>`;
  }).join('');

  let footerLine = '';
  if (gg.startTime) {
    const startStr = new Date(gg.startTime).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const dur = formatDuration(gg.startTime, gg.endTime);
    footerLine = dur ? `🕒 Início: ${startStr} - Duração ${dur}` : `🕒 Início: ${startStr}`;
  }

  const body = `
    <div class="winner-banner">
      <div class="winner-trophy">🏆</div>
      <div class="winner-name">${winnerNames}</div>
      <div class="winner-score">${topScore} pontos</div>
    </div>
    <div class="final-standing">${rows}</div>
    ${footerLine ? `<p class="range-hint" style="margin-top:16px; text-align:center;">${footerLine}</p>` : ''}
  `;
  return showModal({
    title: '🏆 Fim de Jogo!',
    body,
    buttons: [
      { label: 'Compartilhar', className: 'btn-success', value: 'SHARE' },
      { label: 'Fechar', className: 'btn-secondary', value: true },
    ],
  }).then(result => {
    if (result === 'SHARE') shareResult(gg);
  });
}

// ============================================================
// STATISTICS
// ============================================================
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
    const values = sorted.map(it => it.value);
    const ranks = computeRanks(values);
    const rows = sorted.map((item, i) => {
      const rank = ranks[i];
      const bg = rank === 1 ? 'var(--winner-rank-bg)' : 'var(--modal-surface)';
      const colorStyle = rank === 1 ? 'color:var(--winner-rank-fg);' : '';
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:${bg};${colorStyle}border-radius:8px;font-size:0.92rem;${rank===1?'font-weight:800;':''}">
        <span style="font-size:1.05rem;min-width:26px;">${medalForRank(rank)}</span>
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
// HISTORY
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
async function recoverSavedGame() {
  const g = getLastInProgressGame();
  if (!g) return;
  await resumeGame(g);
}