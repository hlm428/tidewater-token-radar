/* Tidewater Pre-Token Launch Radar: Offline Interactive Dashboard Controller */
(() => {
  'use strict';

  const snap = window.TIDEWATER_SNAPSHOT, api = window.TidewaterModel;
  if (!snap || !api) { document.body.innerHTML = '<div style="padding:24px;font-family:sans-serif">Missing ../data.js or model.js.</div>'; return; }

  const data = api.evaluateSnapshot(snap), bySlug = Object.create(null);
  for (const r of data.board) bySlug[r.slug] = r;

  const st = { tab: 'board', scope: 'all', search: '', category: 'all', chain: 'all', tvl: 'all', sortKey: 'rank', sortDir: 'asc', selected: null };
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtUsd = n => (n == null || !Number.isFinite(n) ? '--' : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${Math.round(n)}`);
  const fmtPct = v => (v == null || !Number.isFinite(v) ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
  const fmtX = v => `${(v >= 10 ? v.toFixed(1) : v.toFixed(2))}x`;
  const pctCls = v => (v == null ? 'flat' : v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : 'flat');
  const chipCls = m => (m >= 1.03 ? 'up' : m <= 0.97 ? 'dn' : '');

  function applyQueryParams() {
    if (!location?.search) return;
    const q = new URLSearchParams(location.search);
    for (const k of ['tab', 'scope', 'chain', 'tvl']) if (q.get(k)) st[k] = q.get(k);
    if (q.get('cat')) st.category = q.get('cat');
    if (q.get('sort')) st.sortKey = q.get('sort');
    if (q.get('q')) st.search = q.get('q');
    if (q.get('detail') && bySlug[q.get('detail')]) st.selected = q.get('detail');
  }

  const isFiltered = () => st.scope !== 'all' || st.category !== 'all' || st.chain !== 'all' || st.tvl !== 'all' || st.search.trim() !== '';

  function getFilteredBoard() {
    const q = st.search.trim().toLowerCase(), dir = st.sortDir === 'asc' ? 1 : -1;
    return data.board.filter(r => {
      if (st.scope === 'watchlist' && !r.is_watchlist) return false;
      if (st.scope === 'early' && r.is_watchlist) return false;
      if (st.scope === 'early_below' && (r.is_watchlist || r.above_floor)) return false;
      if (st.scope === 'pos7d' && !(r.change_7d !== null && r.change_7d > 0)) return false;
      if (st.category !== 'all' && r.category !== st.category) return false;
      if (st.chain !== 'all' && !r.chains.includes(st.chain)) return false;
      if (st.tvl === '500m' && r.tvl_usd < 500e6) return false;
      if (st.tvl === '50m_500m' && (r.tvl_usd < 50e6 || r.tvl_usd >= 500e6)) return false;
      if (st.tvl === '20m_50m' && (r.tvl_usd < 20e6 || r.tvl_usd >= 50e6)) return false;
      if (st.tvl === '5m_20m' && r.tvl_usd >= 20e6) return false;
      return !q || `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q);
    }).sort((a, b) => {
      if (st.sortKey === 'tvl') return (b.tvl_usd - a.tvl_usd) * dir;
      if (st.sortKey === 'growth') return ((b.change_7d ?? -9999) - (a.change_7d ?? -9999)) * dir;
      if (st.sortKey === 'age') return ((b.age_days ?? -1) - (a.age_days ?? -1)) * dir;
      if (st.sortKey === 'ratio') return (b.implied_to_tvl - a.implied_to_tvl) * dir;
      return (a.rank - b.rank) * dir;
    });
  }

  function renderMasthead() {
    const m = data.meta;
    $('universeTabs').innerHTML = [
      ['board', 'Pre-Token Board', m.board_count], ['trading', 'Trading Comps', m.trading_count],
      ['excluded', 'Excluded Infra', m.excluded_infra_count], ['siblings', 'Token Siblings', m.token_sibling_count]
    ].map(([id, label, n]) => `<button type="button" class="u-tab${st.tab === id ? ' active' : ''}" data-tab="${id}">${label}<span class="u-tab-count">${n}</span></button>`).join('');
    $('provenanceBadge').innerHTML = `<span class="prov-pill">DefiLlama ${esc(m.as_of)}</span><span class="prov-pill">${m.total_protocols} protocols &middot; ${m.watchlist_covered}/${m.watchlist_total} watchlist</span>`;
  }

  function renderKpis(rows) {
    const m = data.meta, filt = st.tab === 'board' && isFiltered();
    let fTvl = 0, fImp = 0, fWl = 0;
    for (const r of rows) { fTvl += r.tvl_usd; fImp += r.implied_value_usd; if (r.is_watchlist) fWl++; }
    const bErr = data.validation.steps[0].tvl_med_err, fin = data.validation.steps[3];
    const drop = ((1 - fin.tvl_med_err / bErr) * 100).toFixed(1);
    const cards = [
      ['', 'Snapshot Universe', `${m.total_protocols}`, `${m.token_recorded_total} record token · ${m.no_token_total} no token`],
      ['amber', filt ? 'Filtered Slice / Board' : 'Ranked Pre-Token Board', filt ? `${rows.length} / ${m.board_count}` : `${m.board_count}`,
        filt ? `${fWl} watchlist · ${rows.length - fWl} early finds` : `${m.watchlist_covered}/${m.watchlist_total} watchlist (100%) · ${m.early_count} early`],
      ['', filt ? 'Filtered TVL' : 'Pre-Token Board TVL', fmtUsd(filt ? fTvl : m.pre_token_tvl_usd),
        filt ? `${((fTvl / m.pre_token_tvl_usd) * 100).toFixed(1)}% of ${fmtUsd(m.pre_token_tvl_usd)} board TVL` : `${fmtUsd(m.watchlist_tvl_usd)} WL (${((m.watchlist_tvl_usd / m.pre_token_tvl_usd) * 100).toFixed(1)}%) · ${fmtUsd(m.early_tvl_usd)} early`],
      ['accent', filt ? 'Filtered Implied Value' : 'Total Implied Value', fmtUsd(filt ? fImp : m.total_implied_usd),
        filt ? `Avg ${fmtUsd(rows.length ? fImp / rows.length : 0)} · Imp/TVL ${fmtX(fTvl ? fImp / fTvl : 0)}` : `Median ${fmtUsd(m.median_implied_usd)} · Med Imp/TVL ${fmtX(m.median_ratio)}`],
      ['accent', 'Split-Half Holdout CV', `${fin.tvl_med_err.toFixed(2)}x Med Err`, `-${drop}% vs TVL-only (${bErr.toFixed(2)}x) · rho ${fin.tvl_rho.toFixed(3)}`]
    ];
    $('kpiStrip').innerHTML = cards.map(([c, l, v, s]) => `<div class="kpi-card ${c}"><div class="kpi-label">${l}</div><div class="kpi-val">${esc(v)}</div><div class="kpi-sub">${esc(s)}</div></div>`).join('');
  }

  function renderScatter(rows) {
    const filt = isFiltered(), hit = new Set(rows.map(r => r.slug));
    $('scatterSub').textContent = filt
      ? `Highlighting ${rows.length} filtered protocols against ${data.meta.clean_comp_count} trading comparables (log-log scale)`
      : `${data.meta.clean_comp_count} clean trading comparables (mcap > 0) calibrate ${data.meta.board_count} pre-token protocols (log-log scale)`;

    const minX = Math.log10(4.5e6), maxX = Math.log10(1.2e10), minY = Math.log10(4e5), maxY = Math.log10(3.5e9);
    const sx = v => 48 + ((Math.log10(Math.max(4.5e6, Math.min(1.2e10, v))) - minX) / (maxX - minX)) * 678;
    const sy = v => 160 - ((Math.log10(Math.max(4e5, Math.min(3.5e9, v))) - minY) / (maxY - minY)) * 148;
    const s = ['<svg viewBox="0 0 740 184" preserveAspectRatio="xMidYMid meet" role="img" aria-label="TVL vs Implied Value"><rect x="48" y="12" width="678" height="148" fill="#FAF9F6" stroke="#EAE7DF"/>'];

    for (const [v, lbl] of [[5e6, '$5M'], [25e6, '$25M'], [100e6, '$100M'], [500e6, '$500M'], [3e9, '$3B']]) {
      const x = sx(v).toFixed(1);
      s.push(`<line x1="${x}" y1="12" x2="${x}" y2="160" stroke="#ECEAE2"/><text x="${x}" y="176" text-anchor="middle" font-size="9.5" fill="#64748B" font-family="monospace">${lbl}</text>`);
    }
    for (const [v, lbl] of [[1e6, '$1M'], [10e6, '$10M'], [100e6, '$100M'], [1e9, '$1B']]) {
      const y = sy(v).toFixed(1);
      s.push(`<line x1="48" y1="${y}" x2="726" y2="${y}" stroke="#ECEAE2"/><text x="42" y="${+y + 3}" text-anchor="end" font-size="9.5" fill="#64748B" font-family="monospace">${lbl}</text>`);
    }

    const flX = sx(data.meta.floor_usd).toFixed(1), fit = data.fit;
    s.push(`<line x1="${flX}" y1="12" x2="${flX}" y2="160" stroke="#D97706" stroke-dasharray="3 3" opacity=".65"/><text x="${+flX + 4}" y="22" font-size="9" fill="#B45309" font-family="monospace">$50M watchlist floor</text>`);
    for (const cp of data.cleanComps) s.push(`<circle cx="${sx(cp.tvl_usd).toFixed(1)}" cy="${sy(cp.mcap_usd).toFixed(1)}" r="2.6" fill="#94A3B8" opacity=".42"/>`);
    s.push(`<line x1="${sx(5e6).toFixed(1)}" y1="${sy(Math.exp(fit.alpha + fit.beta * Math.log(5e6))).toFixed(1)}" x2="${sx(6e9).toFixed(1)}" y2="${sy(Math.exp(fit.alpha + fit.beta * Math.log(6e9))).toFixed(1)}" stroke="#0F6E6E" stroke-width="1.6" stroke-dasharray="5 3"/>`);
    s.push(`<text x="720" y="23" text-anchor="end" font-size="9.5" font-weight="700" fill="#0A4F4F" font-family="monospace">Huber fit: beta = ${fit.beta.toFixed(3)}</text>`);

    for (let pass = 0; pass < 2; pass++) {
      for (let i = data.board.length - 1; i >= 0; i--) {
        const r = data.board[i], act = !filt || hit.has(r.slug);
        if ((pass === 0 && act) || (pass === 1 && !act)) continue;
        const px = sx(r.tvl_usd), py = sy(r.implied_value_usd), op = act ? '.92' : '.15';
        if (r.is_watchlist) {
          const d = act ? 4 : 2.5;
          s.push(`<polygon points="${px.toFixed(1)},${(py - d).toFixed(1)} ${(px + d).toFixed(1)},${py.toFixed(1)} ${px.toFixed(1)},${(py + d).toFixed(1)} ${(px - d).toFixed(1)},${py.toFixed(1)}" fill="${act ? '#D97706' : '#CBD5E1'}" stroke="#FFF" stroke-width=".6" opacity="${op}"/>`);
        } else {
          s.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${act ? 3.3 : 2.2}" fill="${act ? '#0F6E6E' : '#CBD5E1'}" stroke="#FFF" stroke-width=".5" opacity="${op}"/>`);
        }
      }
    }

    const src = filt ? rows : data.board, placed = [];
    for (let k = 0; k < src.length && placed.length < 3; k++) {
      const lr = src[k], lx = sx(lr.tvl_usd), ly = sy(lr.implied_value_usd);
      if (placed.some(([px, py]) => Math.abs(lx - px) < 88 && Math.abs(ly - py) < 20)) continue;
      placed.push([lx, ly]);
      const anc = lx > 575 ? 'end' : 'start', nm = lr.name.length > 18 ? `${lr.name.slice(0, 17)}.` : lr.name;
      s.push(`<text x="${(lx + (anc === 'end' ? -7 : 7)).toFixed(1)}" y="${Math.max(32, Math.min(152, ly - 5)).toFixed(1)}" text-anchor="${anc}" font-size="9.5" font-weight="700" fill="#131B24" stroke="#FAF9F6" stroke-width="3" paint-order="stroke" font-family="sans-serif">#${lr.rank} ${esc(nm)}</text>`);
    }
    $('scatterWrap').innerHTML = `${s.join('')}</svg>`;
  }

  function renderIntegrityPanel() {
    const f = data.fit, v = data.validation;
    $('formulaBox').innerHTML = `ln(V) = ${f.alpha.toFixed(2)} + ${f.beta.toFixed(3)}&middot;ln(TVL) + CatEB(k=4) + 0.12&middot;tanh((&Delta;7d ${f.medC7 >= 0 ? '- ' : '+ '}${Math.abs(f.medC7).toFixed(1)})/20) + 0.35&middot;AgeCurve(365d)`;
    $('validationWrap').innerHTML = `<table class="val-table"><thead><tr><th>Feature Ablation</th><th>TVL Split (${v.tvlSplitSizes.join('/')}) Med / <span class="sym">&rho;</span></th><th>Date Split (${v.dateSplitSizes.join('/')}) MAE / <span class="sym">&rho;</span></th><th>Status</th></tr></thead><tbody>${
      v.steps.map(s => `<tr class="${s.status === 'dropped' ? 'row-dropped' : s.id === 'age_curve' ? 'row-active' : ''}"><td>${esc(s.label)}</td><td class="mono">${s.tvl_med_err.toFixed(2)}x / ${s.tvl_rho.toFixed(3)}</td><td class="mono">${s.date_mae.toFixed(3)} / ${s.date_rho.toFixed(3)}</td><td><span class="pill-${s.status}">${s.status.toUpperCase()}</span></td></tr>`).join('')
    }</tbody></table>`;
    $('limitationsText').textContent = `Source: ${data.meta.source}. Chain count worsened held-out MAE and Spearman rho on both splits and was dropped. Limitations: DefiLlama records no token, not proof none exists; implied value is a cross-sectional comparable estimate and does not predict launch dates.`;
  }

  function populateFilterDropdowns() {
    const cats = Object.create(null), chains = Object.create(null);
    for (const r of data.board) { cats[r.category] = (cats[r.category] || 0) + 1; for (const c of r.chains) chains[c] = (chains[c] || 0) + 1; }
    const ck = Object.keys(cats).sort((a, b) => cats[b] - cats[a] || a.localeCompare(b));
    const chk = Object.keys(chains).sort((a, b) => chains[b] - chains[a] || a.localeCompare(b));
    $('categorySelect').innerHTML = `<option value="all">Category: All (${ck.length})</option>${ck.map(c => `<option value="${esc(c)}">${esc(c)} (${cats[c]})</option>`).join('')}`;
    $('chainSelect').innerHTML = `<option value="all">Chain: All (${chk.length})</option>${chk.map(c => `<option value="${esc(c)}">${esc(c)} (${chains[c]})</option>`).join('')}`;
    $('categorySelect').value = st.category; $('chainSelect').value = st.chain; $('tvlSelect').value = st.tvl; $('sortSelect').value = st.sortKey; $('searchInput').value = st.search;
  }

  function renderToolbar(rows) {
    const m = data.meta, tb = $('filterToolbar');
    if (st.tab !== 'board') { tb.hidden = true; return; }
    tb.hidden = false;
    const posN = data.board.filter(r => r.change_7d !== null && r.change_7d > 0).length;
    $('scopePills').innerHTML = [
      ['all', `All Pre-Token (${m.board_count})`], ['watchlist', `Watchlist (${m.watchlist_covered})`],
      ['early', `Early Finds (${m.early_count})`], ['early_below', `Early <$50M (${m.early_below_floor})`], ['pos7d', `Positive 7d (${posN})`]
    ].map(([id, lbl]) => `<button type="button" class="scope-pill${st.scope === id ? ' active' : ''}" data-scope="${id}">${esc(lbl)}</button>`).join('');
    const fTvl = rows.reduce((s, r) => s + r.tvl_usd, 0), fImp = rows.reduce((s, r) => s + r.implied_value_usd, 0);
    const tags = [];
    if (st.scope !== 'all') tags.push(`Scope: ${st.scope.replace('_', ' ')}`);
    if (st.category !== 'all') tags.push(`Category: ${st.category}`);
    if (st.chain !== 'all') tags.push(`Chain: ${st.chain}`);
    if (st.tvl !== 'all') tags.push(`TVL: ${st.tvl.replace('_', ' to ')}`);
    if (st.search.trim()) tags.push(`Query: "${st.search.trim()}"`);
    $('filterSummary').innerHTML = `<div>Showing <strong class="mono">${rows.length}</strong> of <strong class="mono">${m.board_count}</strong> pre-token protocols &middot; Slice TVL <strong class="mono">${fmtUsd(fTvl)}</strong> &middot; Slice Implied <strong class="mono">${fmtUsd(fImp)}</strong> (click any row for breakdown &amp; 5-step farm plan)</div><div class="active-tags">${tags.length ? tags.map(t => `<span class="ftag">${esc(t)}</span>`).join('') : '<span>Full pre-token board active</span>'}</div>`;
  }

  function renderBoardTable(rows) {
    if (!rows.length) { $('tableWrap').innerHTML = '<div class="empty-state">No pre-token protocols match the current filters. Click Reset to view all 198 rows.</div>'; return; }
    const maxImp = data.board[0].implied_value_usd;
    const th = (k, l, n) => `<th class="sortable${n ? ' num' : ''}" data-sort="${k}">${l}${st.sortKey === k ? (st.sortDir === 'asc' ? ' &#9650;' : ' &#9660;') : ''}</th>`;
    $('tableWrap').innerHTML = `<table class="board-table"><thead><tr>${th('rank', 'Rank', 0)}<th>Protocol &amp; Chains</th><th>Category</th>${th('tvl', 'TVL', 1)}${th('growth', '7d &Delta;', 1)}${th('age', 'Age / Listed', 1)}<th>Model Multipliers</th>${th('rank', 'Implied Value', 1)}${th('ratio', 'Imp / TVL', 1)}<th>Farm Plan (5 Steps)</th></tr></thead><tbody>${
      rows.map(r => {
        const ch = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');
        const bw = Math.max(4, Math.round((Math.log(r.implied_value_usd) / Math.log(maxImp)) * 100));
        const badge = r.is_watchlist ? '<span class="badge badge-wl">Watchlist</span>' : `<span class="badge badge-early">${r.above_floor ? 'Early $50M+' : 'Early'}</span>`;
        const age = r.age_days !== null ? `${r.age_days}d &middot; ${r.listed_at.slice(0, 7)}` : 'Unlisted', b = r.breakdown;
        return `<tr class="${st.selected === r.slug ? 'selected' : ''}" data-slug="${esc(r.slug)}"><td class="rank-cell">#${r.rank}</td><td><div class="proto-name-row"><span class="proto-name">${esc(r.name)}</span>${badge}</div><div class="proto-meta">${esc(ch)}</div></td><td><span class="badge badge-cat">${esc(r.category)}</span></td><td class="num mono">${fmtUsd(r.tvl_usd)}</td><td class="num mono ${pctCls(r.change_7d)}">${fmtPct(r.change_7d)}</td><td class="num mono">${age}</td><td class="factors-cell"><span class="f-chip ${chipCls(b.cat_mult)}">Cat ${fmtX(b.cat_mult)}</span><span class="f-chip ${chipCls(b.growth_mult)}">7d ${fmtX(b.growth_mult)}</span><span class="f-chip ${chipCls(b.age_mult)}">Age ${fmtX(b.age_mult)}</span></td><td class="num val-bar-cell"><div class="val-usd">${fmtUsd(r.implied_value_usd)}</div><div class="val-bar-track"><div class="val-bar-fill" style="width:${bw}%"></div></div></td><td class="num mono">${fmtX(r.implied_to_tvl)}</td><td><div class="farm-preview"><span class="farm-chip">${esc(r.farm_meta.capital_band)} &middot; ${esc(r.farm_meta.horizon)}</span><span class="inspect-cta">Plan &rarr;</span></div></td></tr>`;
      }).join('')
    }</tbody></table>`;
  }

  function renderSecondaryTable() {
    const list = st.tab === 'trading' ? data.trading : st.tab === 'excluded' ? data.excludedInfra : data.tokenSibling;
    const heads = {
      trading: '<th>#</th><th>Protocol (Token Trades)</th><th>Ticker</th><th>Category</th><th class="num">TVL</th><th class="num">Market Cap</th><th class="num">Mcap/TVL</th><th class="num">7d &Delta;</th><th>Calibration</th>',
      excluded: '<th>#</th><th>Protocol (No Token Recorded)</th><th>Category</th><th class="num">TVL</th><th class="num">7d &Delta;</th><th>Exclusion Reason</th>',
      siblings: '<th>#</th><th>Protocol (Token Sibling)</th><th>Ticker</th><th>Category</th><th class="num">TVL</th><th class="num">7d &Delta;</th><th>Status</th>'
    };
    $('tableWrap').innerHTML = `<table class="board-table"><thead><tr>${heads[st.tab]}</tr></thead><tbody>${list.map((r, i) => {
      const base = `<td class="rank-cell">${i + 1}</td><td><span class="proto-name">${esc(r.name)}</span><div class="proto-meta">${esc(r.chains.slice(0, 3).join(', '))}</div></td>`;
      const cat = `<td><span class="badge badge-cat">${esc(r.category)}</span></td>`;
      const tvl = `<td class="num mono">${fmtUsd(r.tvl_usd)}</td>`, c7 = `<td class="num mono ${pctCls(r.change_7d)}">${fmtPct(r.change_7d)}</td>`;
      if (st.tab === 'trading') {
        const cal = r.mcap_usd > 0 && !/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(r.name);
        return `<tr>${base}<td class="mono">${esc(r.symbol || '--')}</td>${cat}${tvl}<td class="num mono">${fmtUsd(r.mcap_usd)}</td><td class="num mono">${r.mcap_usd > 0 ? fmtX(r.mcap_usd / r.tvl_usd) : '--'}</td>${c7}<td><span class="${cal ? 'pill-kept">Calibration Comp' : 'pill-dropped">Excluded (0/V2)'}</span></td></tr>`;
      }
      if (st.tab === 'excluded') return `<tr>${base}${cat}${tvl}${c7}<td><span class="pill-dropped">${esc(r.exclude_reason)}</span></td></tr>`;
      return `<tr>${base}<td class="mono">${esc(r.symbol || r.gecko_id || '--')}</td>${cat}${tvl}${c7}<td><span class="badge badge-cat">Token recorded (mcap null)</span></td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function renderWaterfallSvg(r) {
    const b = r.breakdown, s0 = b.base_usd, s1 = Math.round(s0 * b.cat_mult), s2 = Math.round(s1 * b.growth_mult), s3 = r.implied_value_usd;
    const stg = [['Huber TVL Base', s0, `TVL^${data.fit.beta.toFixed(3)}`, '#475569'], [`Category EB (${b.cat_comp_count})`, s1, fmtX(b.cat_mult), b.cat_mult >= 1 ? '#0F6E6E' : '#B91C1C'], ['7d Momentum', s2, fmtX(b.growth_mult), b.growth_mult >= 1 ? '#047857' : '#B91C1C'], ['Launch Age Curve', s3, fmtX(b.age_mult), '#0A4F4F']];
    const maxV = Math.max(s0, s1, s2, s3, 1);
    return `<svg class="waterfall-svg" viewBox="0 0 680 106" role="img" aria-label="Implied value breakdown"><line x1="12" y1="78" x2="668" y2="78" stroke="#DDDAD0"/>${stg.map(([lbl, val, tag, col], i) => {
      const x = 22 + i * 162, h = Math.max(8, Math.round((val / maxV) * 52)), y = 78 - h;
      return `<rect x="${x}" y="${y}" width="128" height="${h}" rx="4" fill="${col}" opacity="${i === 3 ? '1' : '.86'}"/><text x="${x + 64}" y="${y - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#131B24" font-family="monospace">${fmtUsd(val)}</text><text x="${x + 64}" y="90" text-anchor="middle" font-size="10" font-weight="700" fill="#131B24" font-family="sans-serif">${esc(lbl)}</text><text x="${x + 64}" y="101" text-anchor="middle" font-size="9.5" fill="#4A5568" font-family="monospace">${esc(tag)}</text>${i < 3 ? `<text x="${x + 145}" y="58" text-anchor="middle" font-size="13" fill="#94A3B8">&rarr;</text>` : ''}`;
    }).join('')}</svg>`;
  }

  function renderDrawer() {
    const dr = $('detailDrawer'), bd = $('drawerBackdrop');
    if (!st.selected || !bySlug[st.selected]) { dr.hidden = true; bd.hidden = true; return; }
    const r = bySlug[st.selected], b = r.breakdown;
    const badge = r.is_watchlist ? '<span class="badge badge-wl">Watchlist Floor</span>' : `<span class="badge badge-early">${r.above_floor ? 'Early ($50M+)' : 'Early (<$50M)'}</span>`;
    const catPeers = (data.compsByCat[r.category] || []).slice(0, 4), peers = catPeers.slice();
    if (peers.length < 3) {
      const seen = new Set(peers.map(p => p.slug));
      for (const p of data.cleanComps.slice().sort((a, c) => Math.abs(Math.log(a.tvl_usd) - Math.log(r.tvl_usd)) - Math.abs(Math.log(c.tvl_usd) - Math.log(r.tvl_usd)))) {
        if (peers.length < 3 && !seen.has(p.slug)) { seen.add(p.slug); peers.push(p); }
      }
    }
    const peerTitle = catPeers.length >= 3 ? `Same-Category Trading Comparables (${r.category}, n=${b.cat_comp_count})` : `Trading Comparables (${b.cat_comp_count} in ${r.category}, shrunk k=4 + nearest TVL peers)`;
    const kpis = [
      ['primary', 'Implied Launch Value', fmtUsd(r.implied_value_usd), `Implied/TVL ${fmtX(r.implied_to_tvl)}`, ''],
      ['', 'Current TVL', fmtUsd(r.tvl_usd), `${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} tracked`, ''],
      ['', '7-Day TVL Change', fmtPct(r.change_7d), `Comp med ${fmtPct(data.fit.medC7)} · ${fmtX(b.growth_mult)}`, pctCls(r.change_7d)],
      ['', 'Pre-Token Runway', r.age_days !== null ? `${r.age_days}d` : 'Unlisted', `${r.listed_at ? `Listed ${r.listed_at}` : `Imputed ${data.fit.medAge}d`} · ${fmtX(b.age_mult)}`, '']
    ];
    dr.innerHTML = `<div class="drawer-head"><div><div class="drawer-title-row"><span class="drawer-rank">#${r.rank}</span><h2 class="drawer-name">${esc(r.name)}</h2>${badge}<span class="badge badge-cat">${esc(r.category)}</span></div><div class="chain-tags">${r.chains.map(c => `<span class="chain-tag">${esc(c)}</span>`).join('')}</div></div><button type="button" class="drawer-close" id="closeDrawerBtn" aria-label="Close detail">&times;</button></div>`
      + `<div class="drawer-kpis">${kpis.map(([c, l, v, sub, vc]) => `<div class="dk-box ${c}"><div class="dk-label">${l}</div><div class="dk-val ${vc}">${esc(v)}</div><div class="dk-sub">${esc(sub)}</div></div>`).join('')}</div>`
      + `<div class="drawer-sec"><h3 class="drawer-sec-title"><span>Implied Value Decomposition</span><span class="mono">Base ${fmtUsd(b.base_usd)} &times; ${fmtX(b.cat_mult)} &times; ${fmtX(b.growth_mult)} &times; ${fmtX(b.age_mult)} = ${fmtUsd(r.implied_value_usd)}</span></h3>${renderWaterfallSvg(r)}</div>`
      + `<div class="drawer-sec"><h3 class="drawer-sec-title"><span>Concrete Farm Plan (5 Actionable Steps)</span><span class="mono">${esc(r.slug)}</span></h3><div class="farm-meta-bar">${[['Primary Chain', r.farm_meta.primary_chain], ['Suggested Capital', r.farm_meta.capital_band], ['Est. Gas Cost', r.farm_meta.gas_est], ['Farm Horizon', r.farm_meta.horizon]].map(([k, v]) => `<div class="fm-item"><div class="fm-k">${k}</div><div class="fm-v">${esc(v)}</div></div>`).join('')}</div><ol class="farm-list">${r.farm_steps.map(step => `<li class="farm-step">${esc(step)}</li>`).join('')}</ol></div>`
      + `<div class="drawer-sec"><h3 class="drawer-sec-title"><span>${esc(peerTitle)}</span><span class="mono">${esc(data.meta.as_of)}</span></h3><table class="comps-mini"><thead><tr><th>Comparable</th><th>Category</th><th>Ticker</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">Mcap/TVL</th></tr></thead><tbody>${peers.map(p => `<tr><td><strong>${esc(p.name)}</strong></td><td>${esc(p.category)}</td><td class="mono">${esc(p.symbol || '--')}</td><td class="num mono">${fmtUsd(p.tvl_usd)}</td><td class="num mono">${fmtUsd(p.mcap_usd)}</td><td class="num mono">${fmtX(p.mcap_usd / p.tvl_usd)}</td></tr>`).join('')}</tbody></table></div>`;
    dr.hidden = false; bd.hidden = false;
    $('closeDrawerBtn').addEventListener('click', closeDrawer);
  }

  function closeDrawer() { st.selected = null; renderAll(); }

  function renderAll() {
    const rows = getFilteredBoard();
    renderMasthead();
    renderKpis(rows);
    $('analyticsGrid').hidden = st.tab !== 'board';
    if (st.tab === 'board') { renderScatter(rows); renderIntegrityPanel(); renderToolbar(rows); renderBoardTable(rows); }
    else { renderToolbar(rows); renderSecondaryTable(); }
    renderDrawer();
  }

  function bindEvents() {
    $('universeTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.getAttribute('data-tab'); st.selected = null; renderAll(); } });
    $('scopePills').addEventListener('click', e => { const b = e.target.closest('[data-scope]'); if (b) { st.scope = b.getAttribute('data-scope'); renderAll(); } });
    $('searchInput').addEventListener('input', e => { st.search = e.target.value; renderAll(); });
    $('categorySelect').addEventListener('change', e => { st.category = e.target.value; renderAll(); });
    $('chainSelect').addEventListener('change', e => { st.chain = e.target.value; renderAll(); });
    $('tvlSelect').addEventListener('change', e => { st.tvl = e.target.value; renderAll(); });
    $('sortSelect').addEventListener('change', e => { st.sortKey = e.target.value; st.sortDir = 'asc'; renderAll(); });
    $('resetBtn').addEventListener('click', () => { Object.assign(st, { scope: 'all', search: '', category: 'all', chain: 'all', tvl: 'all', sortKey: 'rank', sortDir: 'asc' }); populateFilterDropdowns(); renderAll(); });
    $('tableWrap').addEventListener('click', e => {
      const th = e.target.closest('th[data-sort]');
      if (th) { const k = th.getAttribute('data-sort'); st.sortDir = st.sortKey === k && st.sortDir === 'asc' ? 'desc' : 'asc'; st.sortKey = k; $('sortSelect').value = k; renderAll(); return; }
      const tr = e.target.closest('tr[data-slug]');
      if (tr) { st.selected = tr.getAttribute('data-slug'); renderAll(); }
    });
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.selected) closeDrawer(); });
  }

  applyQueryParams();
  populateFilterDropdowns();
  bindEvents();
  renderAll();
})();
