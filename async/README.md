# Async fractal

The Monday Respect Game without the live call, for projects like DJ ZAO. Zaal, 8 Dec 2026: "u can pick on the dj zao fractal and comment what you have done each week thru async fractals", and "test the respect async with submissions to the repo".

## How a week runs

1. **Submit.** A week issue opens in the project repo. Each person comments what they did that week, with links. The latest comment per person counts.
2. **Circles.** When submissions close, everyone who posted is split into circles of 3 to 6. Each circle gets its own issue. The split uses a seed (`owner/repo#issue`), so anyone can rerun it and get the same circles.
3. **Rank.** Each member reads the submissions and posts one line in their circle issue, best first, naming every member including themselves: `rank: @ana @ben @cleo @dev`.
4. **Result.** The order is the average place across rankings. A result needs more than half the circle to rank. Ties go to more first places. Awards follow the Monday scale: 110, 68, 42, 26, 16, 10.

## Running it

Uses your own `gh` login. `--dry` prints everything and touches nothing.

```sh
node async/week.mjs open    bettercallzaal/DJ-ZAO 1 "Sun 13 Dec, 6pm Eastern"
node async/week.mjs circles bettercallzaal/DJ-ZAO <week issue> "Tue 15 Dec, 6pm Eastern"
node async/week.mjs tally   bettercallzaal/DJ-ZAO <week issue>
```

`tally` writes `data/async/<owner>__<repo>/week-<n>.json` and posts the results on the week issue.

## What this is not yet

- **Not on chain.** Test rounds only. Minting Respect needs each GitHub login tied to a wallet, then the result goes through OREC like a Monday breakout.
- **The page:** fractal.thezao.com/async shows the week, every post, each circle and the live tally, and builds your rank line with Up and Down buttons. Posting opens GitHub with the text ready, so the site holds no keys.

Inspired by Fractal Circle (mikaelcromsjo/fractal, a Telegram app). That repo has no licence, so none of its code is used here; this is our own build of the same idea on GitHub.
