# Async fractal

The Monday Respect Game without the live call, for projects like DJ ZAO. Zaal, 8 Dec 2026 (Telegram 29982 to 29989): "u can pick on the dj zao fractal and comment what you have done each week thru async fractals", and "test the respect async with submissions to the repo". Monthly since 14 Dec 2026 (Telegram 31045): one round per calendar month, December first, then January.

## How a round runs

1. **Submit.** A round issue opens in the project repo for the month. Each person comments what they did, any time that month, with links. All of a person's comments count together. Anything posted or edited after closing does not.
2. **Circles.** When submissions close, everyone who posted is split into circles of 3 to 6. The organiser who opened the issue and anyone passed to `--exclude` sit out, and a round needs at least 3 people. Each circle gets its own issue. The split uses a seed (`owner/repo#issue`), so anyone can rerun it and get the same circles.
3. **Rank.** Each member reads the submissions and posts one line in their circle issue, best first, naming every member including themselves: `rank: @ana @ben @cleo @dev`. Their latest complete ranking counts: one that misses or repeats a name is skipped.
4. **Result.** The order is the average place across rankings. A result needs more than half the circle to rank. Ties go to more first places. Awards are 110, 68, 42, 26, 16, 10, the Monday x2 scale (ZAOresearch doc 1770, section 1).

## Running it

Uses your own `gh` login. `--dry` prints everything and touches nothing. The last part of `open` and `circles` is the closing time, with its zone. The dates below are examples.

```sh
node async/round.mjs open    bettercallzaal/DJ-ZAO 2026-12 2026-12-31T23:59-05:00
node async/round.mjs circles bettercallzaal/DJ-ZAO <round issue> 2027-01-05T18:00-05:00
node async/round.mjs tally   bettercallzaal/DJ-ZAO <round issue>
```

`circles` waits for submissions to close and `tally` waits for rankings to close. `tally` writes `data/async/<owner>__<repo>/<month>.json` and posts the results on the round issue.

## What this is not yet

- **Not on chain.** Test rounds only. Minting Respect needs each GitHub login tied to a wallet, then the result goes through OREC like a Monday breakout.
- **The page:** fractal.thezao.com/async shows the two newest rounds, every post, each circle and the live tally, and builds your rank line with Up and Down buttons. The rank button copies your line and opens the circle on GitHub, where you paste it, so the site holds no keys.

Inspired by Fractal Circle (mikaelcromsjo/fractal, a Telegram app). That repo has no licence, so none of its code is used here; this is our own build of the same idea on GitHub.
