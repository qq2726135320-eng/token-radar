# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qq2726135320-eng/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qq2726135320-eng/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol by implied value, priced from the market's own live-token multiples, with a farm plan for each one.

The model (radar-2) prices a token that does not exist yet from the snapshot alone: each protocol's TVL times the median market-cap / TVL of the live-token protocols in its own category, times a growth factor from its 7-day TVL change, a maturity factor from the days since it was first tracked, and a breadth factor from the chains it runs on. No name is ever special-cased. The board covers all 40 watchlist protocols plus every other rankable pre-token protocol the watchlist leaves out, and the dashboard shows the live-token set aside, the comparables that price each category, and a six-step farm plan with costs and times for every row.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

`snapshot.json` is the sealed input from the competition kit. The program needs Node 22.18 or later and nothing else: standard library only, no network, and it writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` to the output directory.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nnr95jr9&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
