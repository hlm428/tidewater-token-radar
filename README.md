# tidewater-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hlm428/tidewater-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hlm428/tidewater-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Tidewater is a pre-token launch radar. It ranks 198 pre-token protocols by implied value, fitted from 127 trading comparables with a Huber log-linear model on TVL plus category empirical-Bayes, 7-day TVL momentum and a launch-window age curve, and ships a no-network dashboard with a concrete 5-step farm plan per protocol. Split-half validation cuts the median error factor from 4.79x to 3.63x. Board coverage is 40/40 watchlist plus 158 early finds; implied values run from $181,228,226 (Sentora Curator, #1) down to $2,122,158 (Nucleus, #198).

## Run it

```sh
node main.ts --output ./output
```

`main.ts` (Node 22, standard library only) reads the protocol snapshot from `--input`, or `MAKEFUN_INPUT`, or `/input/snapshot.json`, or `input/snapshot.json`, and writes the ranked board (`board.json`), the dashboard data (`data.js`), the dossier (`dossier.json`) and the dashboard plus screenshots into `./output`. Two consecutive runs are byte-identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=400yns85&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
