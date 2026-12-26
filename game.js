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
async function resumeGame(g) {
  game = g;
  recalculateState();
  updateUI();
  if (game.phase === 'bidding') await resumeBidding();
  else if (game.phase === 'results') await resumeResults();
}