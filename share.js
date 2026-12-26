// ============================================================
// SHARE — images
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
  const values = sorted.map(p => p.totalScore);
  const ranks = computeRanks(values);

  // Pódio: todos com rank ≤ 3 (inclui empates; pode ter mais de 3 linhas)
  const podium = sorted
    .map((p, i) => ({ p, rank: ranks[i] }))
    .filter(({ rank }) => rank <= 3);

  const rankingRows = podium.map(({ p, rank }) => {
    const bg = rank === 1 ? cssVar('--winner-rank-bg') : cssVar('--surface');
    const color = rank === 1 ? cssVar('--winner-rank-fg') : cssVar('--ink');
    return `<div style="display:flex;align-items:center;gap:14px;padding:14px 16px;background:${bg};color:${color};border-radius:10px;font-size:1.15rem;${rank===1?'font-weight:800;':''}">
      <span style="font-size:1.5rem;min-width:36px;text-align:center;">${medalForRank(rank)}</span>
      <span style="flex:1;font-weight:700;">${escapeHtml(p.name)}</span>
      <span style="font-weight:700;"><strong>${p.totalScore}</strong> pts</span>
    </div>`;
  }).join('');

  const footerParts = buildFooterParts(g);
  return `
    <div style="width:fit-content;max-width:1400px;margin:0 auto;padding:28px;background:${cssVar('--bg')};color:${cssVar('--ink')};font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
      <h1 style="margin:0 0 20px;font-size:1.3rem;font-weight:800;color:${cssVar('--ink-strong')};display:flex;align-items:center;justify-content:center;gap:10px;">
        <img src="icon256.png" style="width:30px;height:30px;border-radius:7px;" alt="">
        Jogo Russo
      </h1>
      <div style="overflow-x:visible;border-radius:12px;border:1px solid ${cssVar('--border')};background:${cssVar('--surface')};">
        <table>${tableHtml}</table>
      </div>
      <div style="margin-top:28px;">
        <h2 style="margin:0 0 12px;font-size:1.3rem;font-weight:800;color:${cssVar('--ink-strong')};text-align:center;">Ranking - Pódio</h2>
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
    const values = sorted.map(it => it.value);
    const ranks = computeRanks(values);
    const rows = sorted.map((item, i) => {
      const rank = ranks[i];
      const bg = rank === 1 ? cssVar('--winner-rank-bg') : cssVar('--surface');
      const color = rank === 1 ? cssVar('--winner-rank-fg') : cssVar('--ink');
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:${bg};color:${color};border-radius:8px;font-size:0.95rem;${rank===1?'font-weight:800;':''}">
        <span style="font-size:1.15rem;min-width:28px;text-align:center;">${medalForRank(rank)}</span>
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
        <img src="icon256.png" style="width:30px;height:30px;border-radius:7px;" alt="">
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