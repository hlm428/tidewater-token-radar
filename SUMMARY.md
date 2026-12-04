# Tidewater — Pre-Token Launch Radar Summary

## Value Model Formula

Fitted empirically on the **127 clean non-versioned trading comparables** (`mcap_usd > 0`, `tvl_usd > 0`) in `input/snapshot.json` (`as_of: 2026-11-14`):

```
ln(ImpliedValue_USD) = alpha + beta * ln(tvl_usd)
                     + cat_eb(category)
                     + 0.12 * tanh((change_7d - med_c7d) / 20)
                     + 0.35 * (exp(-0.5 * ((ln(max(30, age_days)) - ln(365)) / 0.85)^2) - 0.5)
```

- **Base scale (`alpha = 6.7663`, `beta = 0.5353`)**: Huber-robust IRLS log-linear fit (`delta = 1.35`, 35 iterations) capturing sub-linear Mcap/TVL scaling across protocol sizes.
- **Category Empirical Bayes (`cat_eb`, prior `k = 4`, residual clip `[-2.0, +2.0]`)**: Shrinks each category's average log-residual toward `0` (`1.00x`) according to its trading comparable count.
- **7-Day TVL Momentum (`w = 0.12`)**: Bounded `tanh` relative to comparable median (`med_c7d = -9.32%`, imputed neutrally when `change_7d` is null).
- **Pre-Token Launch-Window Longevity (`w = 0.35`)**: Log-normal maturity curve peaking around 365 days without a token (`med_age = 1000d` imputed neutrally when `listed_at` is null); discounts unproven `<60d` launches and `4yr+` non-tokenizing protocols.
- **Dropped candidate term**: `log(chains.length)` (`w = 0.25`) was tested on both split-half validations and **dropped** after worsening out-of-sample MAE and Spearman rank correlation on both splits.

## Split-Half Validation Results

Two independent 50/50 cross-validation splits on trading comparables:
- **Stratified TVL Split** (`64 / 63` alternating TVL ranks)
- **Temporal Listed-Date Split** (`48 / 47` alternating `listed_at` ranks)

| Feature Ablation Step | TVL Split Med Err / Spearman rho | Date Split MAE(ln) / Spearman rho | Decision |
| --- | --- | --- | --- |
| Base: Huber `log(TVL)` | `4.79x` / `0.436` | `1.552` / `0.408` | **KEPT** |
| `+ Category EB (k=4)` | `3.83x` / `0.414` | `1.519` / `0.403` | **KEPT** |
| `+ 7d Momentum (tanh)` | `3.80x` / `0.418` | `1.520` / `0.393` | **KEPT** |
| `+ Launch-Window Age` | **`3.63x` / `0.417`** | **`1.512` / `0.395`** | **KEPT** |
| `+ Chain Count (log)` | `4.41x` / `0.401` | `1.549` / `0.379` | **DROPPED** |

Final model reduces TVL-split median error factor by **24.2%** (`4.79x` -> `3.63x`) and improves Date-split MAE (`1.552` -> `1.512`).

## Board Size & Universe Coverage

- **Ranked pre-token board (`board.json`)**: **198 rows** (`40/40` watchlist = 100% coverage + `158` early finds outside the watchlist: `20` above `$50M` TVL + `138` below `$50M` TVL).
- **Full snapshot coverage (758 protocols)**: `198` Ranked Pre-Token + `144` Trading Comps (`mcap_usd != null`) + `144` Excluded No-Token Infrastructure/CEX/Bridges/Wrappers + `272` Token-Bearing Siblings (`symbol`/`gecko_id` recorded) = **758 total**.
- **Implied value range**: `$181,228,226` (Rank #1 Sentora Curator) down to `$2,122,158` (Rank #198 Nucleus), strictly non-increasing across 198 distinct values; total pre-token board TVL `$20.71B`, total implied value `$2.84B`.
- **Farm plans**: 5 concrete cost- and duration-bounded steps per protocol (`102–289` chars per step).

## Gate Check & Determinism Results

- **Two-run determinism**: **PASS** (`diff -r` confirmed byte-identical `/output` across two consecutive runs of `main.ts`).
- **Kit CLI check**: `node cli/makefun.mjs grade-local --kit .` confirmed `token-radar-01` is a `program/v1` competition whose sealed scorer runs server-side; `kit.json` integrity verified (`20 files`).
- **All 7 sealed gate rows verified locally**:
  1. `dashboard_files`: **PASS** — 4 files (`app.css`, `app.js`, `index.html`, `model.js`), `62,228` bytes (< 64 KB), zero network URLs in HTML attributes, CSS, or JS imports.
  2. `board_file`: **PASS** — 198 valid rows, `356,799` bytes, 198 distinct positive integer implied values, zero invented slugs.
  3. `sorted_by_value`: **PASS** — exact ranks `1..198`, monotonically non-increasing implied values.
  4. `coverage`: **PASS** — `40/40` watchlist slugs covered + `158` early finds (>= 60 required).
  5. `farm_steps`: **PASS** — 5 steps per row, `102–289` trimmed characters each (within `[20, 600]`).
  6. `screenshots`: **PASS** — 3 valid PNGs at `1440x900`, each `282.7–315.9 KiB` (<= 512 KiB).
  7. `dossier_matches`: **PASS** — byte-identical to `buildDossier('/output', { text_max_bytes: 65536 })`, `1,280,778` bytes (`1.22 MiB <= 1.50 MiB`), `62,570 / 65,536` text bytes, `cut=false`.

## Screenshots

- `screenshots/1-board.png` — Main ranked pre-token board, KPI strip, log-log calibration scatter chart, and split-half validation integrity strip (`1440x900`, `323,501` bytes).
- `screenshots/2-detail.png` — Protocol detail drawer for `#3 Gauntlet` showing 14 chains, KPIs, 4-stage SVG implied value decomposition waterfall, 5-step concrete farm plan, and trading comparables (`1440x900`, `289,508` bytes).
- `screenshots/3-filtered.png` — Filtered early-finds view (`Scope: Early Finds`, `TVL: $5M-$20M`, `88/198` rows) with dynamically recomputed slice KPIs and highlighted scatter subset (`1440x900`, `299,058` bytes).
