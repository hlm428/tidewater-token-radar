/* Tidewater Pre-Token Launch Radar: Valuation Model, Split-Half Validation & Farm Plan Engine */
(root => {
  'use strict';

  const EXCL_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
  const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
  const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  const CFG = { huberDelta: 1.35, huberIters: 35, catClip: 2.0, catPriorK: 4, wGrowth: 0.12, gScale: 20, wAge: 0.35, agePeak: 365, ageSig: 0.85, wChains: 0.25 };

  const median = a => {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const fmtUsdShort = n => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);
  const ageDays = (d, asOfMs) => {
    if (!d) return null;
    const t = Date.parse(`${d}T00:00:00Z`);
    return Number.isFinite(t) ? Math.max(1, Math.round((asOfMs - t) / 86400000)) : null;
  };

  function spearmanCorr(a, b) {
    const n = a.length;
    if (n < 2) return 0;
    const ranks = arr => {
      const idx = arr.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = new Array(n);
      for (let i = 0; i < n;) {
        let j = i;
        while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
        for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
        i = j + 1;
      }
      return r;
    };
    const ra = ranks(a), rb = ranks(b);
    const ma = ra.reduce((s, v) => s + v, 0) / n, mb = rb.reduce((s, v) => s + v, 0) / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { const xa = ra[i] - ma, xb = rb[i] - mb; num += xa * xb; da += xa * xa; db += xb * xb; }
    return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
  }

  function fitHuberLogLinear(xs, ys) {
    const n = xs.length, w = new Array(n).fill(1);
    let alpha = 0, beta = 0.5;
    for (let it = 0; it < CFG.huberIters; it++) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i < n; i++) { sw += w[i]; sx += w[i] * xs[i]; sy += w[i] * ys[i]; sxx += w[i] * xs[i] * xs[i]; sxy += w[i] * xs[i] * ys[i]; }
      const det = sw * sxx - sx * sx;
      if (Math.abs(det) < 1e-12) break;
      alpha = (sxx * sy - sx * sxy) / det;
      beta = (sw * sxy - sx * sy) / det;
      for (let i = 0; i < n; i++) { const r = Math.abs(ys[i] - (alpha + beta * xs[i])); w[i] = r <= CFG.huberDelta ? 1 : CFG.huberDelta / r; }
    }
    return { alpha, beta };
  }

  function classifyUniverse(snapshot) {
    const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`), wl = new Set(snapshot.watchlist);
    const b = { watchlist: [], early: [], excludedInfra: [], trading: [], tokenSibling: [], cleanComps: [] };
    for (const p of snapshot.protocols) {
      const cat = p.category || 'Uncategorized';
      const item = {
        slug: p.slug, name: p.name, category: cat, chains: p.chains ? p.chains.slice() : [],
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at,
        gecko_id: p.gecko_id, symbol: p.symbol, age_days: ageDays(p.listed_at, asOfMs), is_watchlist: wl.has(p.slug)
      };
      if (p.mcap_usd !== null) {
        item.segment = 'trading'; b.trading.push(item);
        if (p.mcap_usd > 0 && p.tvl_usd > 0 && !VER_RE.test(p.name)) b.cleanComps.push(item);
      } else if (p.gecko_id !== null || p.symbol !== null) {
        item.segment = 'token_sibling'; b.tokenSibling.push(item);
      } else if (item.is_watchlist) {
        item.segment = 'watchlist'; b.watchlist.push(item);
      } else {
        const why = EXCL_CATS.has(cat) ? `Category: ${cat}` : VER_RE.test(p.name) ? 'Versioned deployment'
          : WRAP_RE.test(p.name) ? 'Wrapped/staked derivative' : EXCH_RE.test(p.name) ? 'Exchange-branded custody' : null;
        if (why) { item.segment = 'excluded_infra'; item.exclude_reason = why; b.excludedInfra.push(item); }
        else { item.segment = 'early'; item.above_floor = p.tvl_usd >= snapshot.floor_usd; b.early.push(item); }
      }
    }
    return b;
  }

  function fitModelOnSet(train, opts) {
    const reg = fitHuberLogLinear(train.map(c => Math.log(c.tvl_usd)), train.map(c => Math.log(c.mcap_usd)));
    const medC7 = median(train.filter(c => c.change_7d !== null).map(c => c.change_7d));
    const medAge = Math.round(median(train.filter(c => c.age_days !== null).map(c => c.age_days)));
    const catAdj = Object.create(null), catCounts = Object.create(null);
    if (opts.useCat) {
      const byCat = Object.create(null);
      for (const c of train) {
        const res = clamp(Math.log(c.mcap_usd) - (reg.alpha + reg.beta * Math.log(c.tvl_usd)), -CFG.catClip, CFG.catClip);
        (byCat[c.category] ||= []).push(res);
      }
      for (const [k, arr] of Object.entries(byCat)) {
        catCounts[k] = arr.length;
        catAdj[k] = (arr.length / (arr.length + CFG.catPriorK)) * (arr.reduce((s, v) => s + v, 0) / arr.length);
      }
    }
    return { alpha: reg.alpha, beta: reg.beta, medC7, medAge, catAdj, catCounts };
  }

  function predictLogMcap(row, fit, opts) {
    const logBase = fit.alpha + fit.beta * Math.log(Math.max(1, row.tvl_usd));
    const logCat = opts.useCat && fit.catAdj[row.category] ? fit.catAdj[row.category] : 0;
    const c7 = row.change_7d === null ? fit.medC7 : row.change_7d;
    const logGrowth = opts.useGrowth ? CFG.wGrowth * Math.tanh((c7 - fit.medC7) / CFG.gScale) : 0;
    const age = row.age_days === null ? fit.medAge : row.age_days;
    const z = (Math.log(Math.max(30, age)) - Math.log(CFG.agePeak)) / CFG.ageSig;
    const logAge = opts.useAge ? CFG.wAge * (Math.exp(-0.5 * z * z) - 0.5) : 0;
    const logCh = opts.useChains ? CFG.wChains * (Math.log(Math.max(1, row.chains.length)) - 0.7) : 0;
    return { total: logBase + logCat + logGrowth + logAge + logCh, logBase, logCat, logGrowth, logAge };
  }

  function evalFold(train, test, opts) {
    const fit = fitModelOnSet(train, opts), yt = [], yp = [], ae = [];
    for (const r of test) {
      const y = Math.log(r.mcap_usd), p = predictLogMcap(r, fit, opts).total;
      yt.push(y); yp.push(p); ae.push(Math.abs(y - p));
    }
    return { rho: spearmanCorr(yt, yp), mae: ae.reduce((s, v) => s + v, 0) / ae.length, medErr: Math.exp(median(ae)) };
  }

  function runSplitHalfValidation(cleanComps) {
    const byTvl = cleanComps.slice().sort((a, b) => a.tvl_usd - b.tvl_usd || a.slug.localeCompare(b.slug));
    const tvlA = byTvl.filter((_, i) => !(i & 1)), tvlB = byTvl.filter((_, i) => i & 1);
    const byDate = cleanComps.filter(c => c.listed_at !== null).sort((a, b) => a.listed_at.localeCompare(b.listed_at) || a.slug.localeCompare(b.slug));
    const dA = byDate.filter((_, i) => !(i & 1)), dB = byDate.filter((_, i) => i & 1);
    const specs = [
      ['tvl_only', 'Base: Huber log(TVL)', 'kept', { useCat: 0, useGrowth: 0, useAge: 0, useChains: 0 }],
      ['cat_eb', '+ Category EB (k=4)', 'kept', { useCat: 1, useGrowth: 0, useAge: 0, useChains: 0 }],
      ['growth_7d', '+ 7d Momentum (tanh)', 'kept', { useCat: 1, useGrowth: 1, useAge: 0, useChains: 0 }],
      ['age_curve', '+ Launch-Window Age', 'kept', { useCat: 1, useGrowth: 1, useAge: 1, useChains: 0 }],
      ['chains_test', '+ Chain Count (log)', 'dropped', { useCat: 1, useGrowth: 1, useAge: 1, useChains: 1 }]
    ];
    return {
      tvlSplitSizes: [tvlA.length, tvlB.length],
      dateSplitSizes: [dA.length, dB.length],
      steps: specs.map(([id, label, status, o]) => {
        const t1 = evalFold(tvlA, tvlB, o), t2 = evalFold(tvlB, tvlA, o);
        const r1 = evalFold(dA, dB, o), r2 = evalFold(dB, dA, o);
        return {
          id, label, status,
          tvl_rho: (t1.rho + t2.rho) / 2, tvl_mae: (t1.mae + t2.mae) / 2, tvl_med_err: (t1.medErr + t2.medErr) / 2,
          date_rho: (r1.rho + r2.rho) / 2, date_mae: (r1.mae + r2.mae) / 2, date_med_err: (r1.medErr + r2.medErr) / 2
        };
      })
    };
  }

  const GAS = {
    'Ethereum': ['$6-$18/tx', '$4-$12 bridge', '15-20 min'], 'Bitcoin': ['$2-$8/tx', '$3-$10 channel', '20-30 min'],
    'Solana': ['$0.01-$0.05/tx', '$0.50-$2 CCTP', '5-10 min'], 'Base': ['$0.03-$0.15/tx', '$1-$4 relay', '8-12 min'],
    'Arbitrum': ['$0.05-$0.25/tx', '$1-$4 bridge', '8-12 min'], 'Optimism': ['$0.03-$0.15/tx', '$1-$4 bridge', '8-12 min'],
    'Polygon': ['$0.01-$0.05/tx', '$1-$3 bridge', '8-12 min'], 'Binance': ['$0.08-$0.30/tx', '$1-$3 bridge', '8-12 min'],
    'Avalanche': ['$0.05-$0.25/tx', '$1-$4 bridge', '8-12 min'], 'Sui': ['$0.01-$0.04/tx', '$0.50-$2 bridge', '8-12 min'],
    'Stellar': ['$0.01/tx', '$0.50-$1 anchor', '10-15 min'], 'Hyperliquid L1': ['$0.01-$0.05/tx', '$1 Arbitrum USDC', '10-12 min'],
    'Monad': ['$0.02-$0.10/tx', '$1-$3 bridge', '8-12 min'], 'Berachain': ['$0.02-$0.12/tx', '$1-$3 bridge', '8-12 min'],
    'Plume Mainnet': ['$0.02-$0.10/tx', '$1-$3 bridge', '10-15 min']
  };

  const PLANS = {
    curator: [
      '2. Deposit into {N}\'s highest-liquidity curated vault on {P} (5-8 min, {G}, 0% entry fee); verify curator performance fee and collateral caps.',
      '3. Hold receipt vault shares uninterrupted for {H} across 2+ epoch snapshots; curator points weight time-weighted TVL.',
      '4. Split 20-30% of the {N} stack into a secondary vault or chain ({S}, {G}, 5 min) to diversify withdrawal queue liquidity.'
    ],
    alloc: [
      '2. Mint {N} receipt vault shares on {P} with {B} (5-10 min, {G}, ~0.05% spread); verify ERC-4626 redemption delay first.',
      '3. Stake receipt shares in {N} for {H} to accrue allocator yield and retroactive eligibility; claim or compound {K}.',
      '4. Optionally supply <=50% of receipt shares as collateral in a partnered money market at <=40% LTV (10 min, {G}) while borrow APY stays below vault yield.'
    ],
    lend: [
      '2. Supply {B} of blue-chip collateral (USDC, WETH, or BTC) into {N} on {P} (5-10 min, {G}, 0% supply fee).',
      '3. Borrow 35-45% LTV in a correlated asset (~0.5-2.0% net spread APR, 5 min) to qualify for supplier and borrower buckets with health factor >1.8.',
      '4. Keep active supply/borrow balances across {H}, adjusting collateral {K} ({G}) to avoid liquidation spikes.'
    ],
    dex: [
      '2. Provide concentrated LP on {N}\'s deepest {P} stable or blue-chip pool (+/-5% to +/-10% range, {B}, 10 min, {G}).',
      '3. Execute 3-5 organic spot swaps of $250-$1,000 notional across distinct weeks (0.05-0.30% fee, 5 min/week) to log LP duration and trader volume.',
      '4. Rebalance out-of-range ticks {K} ({G}, 5-8 min) and hold core LP for {H} to capture fees plus eligibility snapshots.'
    ],
    perp: [
      '2. Deposit {B} USDC margin into {N} on {P} (8-10 min, {G}), keeping 50%+ idle margin as liquidation buffer.',
      '3. Generate $15k-$40k maker volume over {H} with post-only limit orders (0.00-0.02% maker vs ~0.05% taker fee, 15 min 2x/week), hedged on spot.',
      '4. Allocate 25-40% of margin into {N}\'s liquidity/HLP vault if offered (5 min, 1-7d lock) to earn passive fee share alongside trading points.'
    ],
    basis: [
      '2. Mint {N}\'s basis-yield receipt on {P} using {B} USDC/USDT (8-12 min, {G}, ~0.05-0.15% slippage).',
      '3. Stake into the cooldown/locked tranche (7-30 day unstake window, 5 min) and hold {H} so positive carry offsets gas and opportunity cost.',
      '4. Review perp funding rates and reserve coverage {K} (5 min, $0); trim size if 14-day rolling funding turns persistently negative.'
    ],
    rwa: [
      '2. Complete {N} onboarding/KYC if gated (15-25 min, $0 fee) or buy its permissionless receipt token on {P} ({G}, 0.05-0.15% spread).',
      '3. Hold {B} in the primary T-bill or credit vault for {H}; 4-8% underlying RWA yield subsidizes farm capital cost.',
      '4. Verify T+1 to T+5 redemption SLA and review composable DeFi integrations {K} (5 min, $0) before adding leverage.'
    ],
    cdp: [
      '2. Open a collateralized vault on {N} ({P}, {B} at >=180% CR, 10 min, {G}, 0-0.5% mint fee).',
      '3. Deploy minted stablecoin into {N}\'s stability pool or primary stable LP (5 min, {G}, 0.01-0.05% slippage) for dual activity credit.',
      '4. Maintain the vault for {H}, monitoring collateral ratio and stability rate {K} (5 min) to avoid redemptions.'
    ],
    pred: [
      '2. Fund {N} on {P} with {B} USDC ({G}, 10 min) and pick 5+ liquid binary markets with <2c bid-ask spread.',
      '3. Quote two-sided resting limit orders near midpoint (0% maker fee, 15 min/week) across {H} to earn liquidity rewards without directional bets.',
      '4. Rotate filled orders into fresh weekly markets {K} (5-10 min) so volume spans multiple calendar months organically.'
    ],
    stake: [
      '2. Delegate {B} of native/LST collateral into {N} on {P} (10 min, {G}, 0% protocol deposit fee).',
      '3. Pick an active non-saturated operator with clear slashing terms and stay delegated across {H} (3+ full epochs).',
      '4. Plan around the 7-21 day unbonding cooldown and verify validator uptime and rewards {K} (5 min, $0).'
    ],
    gen: [
      '2. Deposit {B} into {N}\'s core {C} contract on {P} (10 min, {G}, <=0.2% spread).',
      '3. Keep continuous on-chain activity for {H} with recurring organic tx cadence ({K}, {G}).',
      '4. Claim or compound yield {K} (5 min) and monitor official governance channels for snapshot or claim deadlines.'
    ]
  };

  const CAT_GROUP = {
    'Risk Curators': 'curator', 'Onchain Capital Allocator': 'alloc',
    'Lending': 'lend', 'Uncollateralized Lending': 'lend', 'Dexs': 'dex', 'Liquidity Manager': 'dex',
    'Derivatives': 'perp', 'Interest Rate Derivatives': 'perp', 'Basis Trading': 'basis',
    'RWA': 'rwa', 'CeDeFi': 'rwa', 'OTC Marketplace': 'rwa',
    'CDP': 'cdp', 'CDP Manager': 'cdp', 'Stablecoin Wrapper': 'cdp', 'Dual-Token Stablecoin': 'cdp',
    'Prediction Market': 'pred', 'Restaking': 'stake', 'Collateral Markets': 'stake',
    'Staking Pool': 'stake', 'Anchor BTC': 'stake', 'Decentralized BTC': 'stake'
  };

  function buildFarmSteps(row) {
    const pri = row.chains[0] || 'Ethereum', sec = row.chains[1] || null;
    const g = GAS[pri] || ['$0.05-$0.40/tx', '$1-$5 bridge', '10-15 min'];
    const t = row.tvl_usd >= 500e6 ? ['$2,500-$8,000', '$2,500', '60-90 days', 'bi-weekly (10 min)']
      : row.tvl_usd >= 50e6 ? ['$1,000-$3,000', '$1,000', '45-75 days', 'weekly (10 min)']
      : ['$300-$1,000', '$300', '30-60 days', 'weekly (10 min)'];

    const chNote = sec ? `${pri} (also live on ${sec}, ${row.chains.length} chains total)` : pri;
    const momNote = row.change_7d === null ? '7d TVL flow is unreported, so confirm live liquidity before scaling'
      : row.change_7d >= 2 ? `7d TVL grew +${row.change_7d.toFixed(1)}%, showing active inflows`
      : row.change_7d <= -8 ? `7d TVL fell ${row.change_7d.toFixed(1)}%, so stage entry in two tranches and verify exit liquidity`
      : `7d TVL moved ${row.change_7d >= 0 ? '+' : ''}${row.change_7d.toFixed(1)}%, near peer median`;

    const s1 = `1. Fund wallet on ${chNote} with ${t[0]} in USDC or native collateral (${g[1]}, ${g[0]}, ${g[2]}); sizing above ${t[1]} clears dust cutoffs at ${fmtUsdShort(row.tvl_usd)} TVL.`;
    const tok = { N: row.name, P: pri, S: sec || 'alternate market', G: g[0], B: t[0], H: t[2], K: t[3], C: row.category };
    const mid = PLANS[CAT_GROUP[row.category] || 'gen'].map(tpl => tpl.replace(/\{([NPSGBHKC])\}/g, (_, k) => tok[k]));
    const ageTxt = row.age_days !== null ? `running ${row.age_days}d since ${row.listed_at} with no token recorded` : 'with no listed date or token recorded';
    const s5 = `5. Risk & exit check (5 min/week, $0): ${row.name} is ${ageTxt}; ${momNote}. Cap exposure at <=10% of farm stack and test a small withdrawal (${g[0]}) before scaling.`;
    return { steps: [s1, ...mid, s5], meta: { primary_chain: pri, capital_band: t[0], gas_est: g[0], horizon: t[2], cadence: t[3] } };
  }

  function evaluateSnapshot(snapshot) {
    const b = classifyUniverse(snapshot);
    const fullOpts = { useCat: 1, useGrowth: 1, useAge: 1, useChains: 0 };
    const fit = fitModelOnSet(b.cleanComps, fullOpts);
    const validation = runSplitHalfValidation(b.cleanComps);
    const scored = [...b.watchlist, ...b.early].map(row => {
      const pred = predictLogMcap(row, fit, fullOpts), imp = Math.max(1, Math.round(Math.exp(pred.total))), farm = buildFarmSteps(row);
      return {
        slug: row.slug, name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd,
        change_7d: row.change_7d, listed_at: row.listed_at, age_days: row.age_days, is_watchlist: row.is_watchlist,
        segment: row.segment, above_floor: row.tvl_usd >= snapshot.floor_usd,
        implied_value_usd: imp, implied_to_tvl: imp / Math.max(1, row.tvl_usd),
        breakdown: { base_usd: Math.round(Math.exp(pred.logBase)), cat_mult: Math.exp(pred.logCat), cat_comp_count: fit.catCounts[row.category] || 0, growth_mult: Math.exp(pred.logGrowth), age_mult: Math.exp(pred.logAge) },
        farm_steps: farm.steps, farm_meta: farm.meta
      };
    }).sort((a, c) => c.implied_value_usd - a.implied_value_usd || c.tvl_usd - a.tvl_usd || (a.slug < c.slug ? -1 : a.slug > c.slug ? 1 : 0));
    scored.forEach((r, i) => { r.rank = i + 1; });

    const compsByCat = Object.create(null);
    for (const c of b.cleanComps) (compsByCat[c.category] ||= []).push(c);
    for (const k of Object.keys(compsByCat)) compsByCat[k].sort((x, y) => y.mcap_usd - x.mcap_usd);

    let preTvl = 0, wlTvl = 0, earlyTvl = 0, totImp = 0;
    for (const r of scored) { preTvl += r.tvl_usd; totImp += r.implied_value_usd; if (r.is_watchlist) wlTvl += r.tvl_usd; else earlyTvl += r.tvl_usd; }

    return {
      meta: {
        as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
        total_protocols: snapshot.protocols.length, watchlist_total: snapshot.watchlist.length, watchlist_covered: b.watchlist.length,
        board_count: scored.length, early_count: b.early.length,
        early_above_floor: b.early.filter(x => x.above_floor).length,
        early_below_floor: b.early.filter(x => !x.above_floor).length,
        trading_count: b.trading.length, clean_comp_count: b.cleanComps.length,
        token_sibling_count: b.tokenSibling.length, excluded_infra_count: b.excludedInfra.length,
        token_recorded_total: b.trading.length + b.tokenSibling.length,
        no_token_total: b.watchlist.length + b.early.length + b.excludedInfra.length,
        pre_token_tvl_usd: preTvl, watchlist_tvl_usd: wlTvl, early_tvl_usd: earlyTvl, total_implied_usd: totImp,
        median_implied_usd: Math.round(median(scored.map(r => r.implied_value_usd))),
        median_ratio: median(scored.map(r => r.implied_to_tvl))
      },
      fit, validation, board: scored, cleanComps: b.cleanComps, compsByCat,
      trading: b.trading.slice().sort((x, y) => (y.mcap_usd || 0) - (x.mcap_usd || 0)),
      excludedInfra: b.excludedInfra.slice().sort((x, y) => y.tvl_usd - x.tvl_usd),
      tokenSibling: b.tokenSibling.slice().sort((x, y) => y.tvl_usd - x.tvl_usd)
    };
  }

  root.TidewaterModel = { CFG, classifyUniverse, fitHuberLogLinear, fitModelOnSet, runSplitHalfValidation, buildFarmSteps, evaluateSnapshot };
})(typeof globalThis !== 'undefined' ? globalThis : window);
