// Async fractal: the monthly Respect Game without a live call.
//
// One round covers one calendar month and runs in three steps, all on GitHub:
//   1. Submit: a round issue in the project repo (DJ ZAO first). Each person comments what they
//      did that month, with links to their PRs, mixes or posts. All of a person's comments count together.
//   2. Circles: everyone who submitted is split into circles of 3 to 6. Each circle gets its own issue.
//   3. Rank: in their circle issue, each member posts one line, best first, naming every member
//      including themselves:  rank: @ana @ben @cleo @dev
//      The circle's order is the average place across the rankings. Awards follow the ZAO scale.
//
// Pure functions only: no network, no clock, no randomness except the seed you pass in.

// ZAO Fractal awards: doubled Fibonacci, rank 1 to 6. A smaller circle uses the top awards only.
export const AWARDS = [110, 68, 42, 26, 16, 10];

export const MIN_CIRCLE = 3;
export const MAX_CIRCLE = 6;

const norm = (u) => String(u || '').trim().replace(/^@/, '').toLowerCase();
const isLogin = (u) => /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/.test(u);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2026-12" to "December 2026"; null when it is not a month.
export function monthName(key) {
    const m = String(key || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
}

// "DJ ZAO async fractal: December 2026" to "2026-12"; null for circles and anything else.
export function monthOf(title) {
    const m = String(title || '').match(/async fractal: ([A-Z][a-z]+) (\d{4})$/);
    const i = m ? MONTHS.indexOf(m[1]) : -1;
    return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, '0')}`;
}

// Every round and circle issue carries one machine-readable line, "Closes: <ISO time>".
export function closesAt(body) {
    const m = String(body || '').match(/^Closes: (\S+)\s*$/m);
    const t = m ? Date.parse(m[1]) : NaN;
    return Number.isNaN(t) ? null : new Date(t).toISOString();
}

// Comments posted or last edited after closing do not count. at = the comment's last edit time.
export function onTime(comments, closes) {
    const list = Array.isArray(comments) ? comments : [];
    if (!closes) return list;
    const end = Date.parse(closes);
    return list.filter((c) => Date.parse(c && c.at) <= end);
}

// The circle issues that belong to one round issue. Matched by the round issue's number, not
// its month, so two issues for the same month never share circles.
export function circlesOf(issues, roundIssue) {
    return (issues || [])
        .filter((i) => !i.pull_request && /, circle \d+$/i.test(i.title || '') && Number(String(i.body || '').match(/^Round issue: #(\d+)\s*$/m)?.[1]) === Number(roundIssue))
        .sort((a, b) => a.number - b.number);
}

// Submissions from the round issue's comments: one per person, all their comments joined oldest first, bots and the
// organiser left out. comments: [{ user, body, at }] (at = ISO time).
export function submissions(comments, { exclude = [] } = {}) {
    const skip = new Set(exclude.map(norm));
    const byUser = new Map();
    const sorted = (Array.isArray(comments) ? [...comments] : []).sort((a, b) => String((a && a.at) || '').localeCompare(String((b && b.at) || '')));
    for (const c of sorted) {
        const user = norm(c && c.user);
        const body = String((c && c.body) || '').trim();
        if (!isLogin(user) || skip.has(user) || user.endsWith('[bot]') || !body) continue;
        const prev = byUser.get(user);
        byUser.set(user, { user, body: prev ? `${prev.body}\n\n${body}` : body, at: c.at || null });
    }
    return [...byUser.values()].sort((a, b) => a.user.localeCompare(b.user));
}

// A small seeded random (mulberry32), so a round's circles can be checked by anyone with the seed.
export function seeded(seed) {
    let h = 1779033703 ^ String(seed).length;
    for (const ch of String(seed)) { h = Math.imul(h ^ ch.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// How many people sit in each circle: as few circles as possible with no circle over 6,
// sizes differ by at most one. Fewer than 3 people: no circles (the round has no game).
export function circleSizes(n) {
    if (!Number.isInteger(n) || n < MIN_CIRCLE) return [];
    const count = Math.ceil(n / MAX_CIRCLE);
    const base = Math.floor(n / count);
    const extra = n % count;
    return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

// Split people into circles, shuffled by the seed. Returns [[login, ...], ...].
export function makeCircles(users, seed) {
    const people = [...new Set((users || []).map(norm).filter(isLogin))].sort();
    const sizes = circleSizes(people.length);
    if (!sizes.length) return [];
    const rand = seeded(seed);
    for (let i = people.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [people[i], people[j]] = [people[j], people[i]];
    }
    const out = [];
    let at = 0;
    for (const s of sizes) { out.push(people.slice(at, at + s).sort()); at += s; }
    return out;
}

// Read one ranking line from a comment: "rank: @a @b @c". Returns logins in order, or null.
export function parseRanking(body) {
    const m = String(body || '').match(/^\s*rank\s*:\s*(.+)$/im);
    if (!m) return null;
    const names = (m[1].match(/@?[A-Za-z0-9-]+/g) || []).map(norm).filter(isLogin);
    return names.length ? names : null;
}

// A ranking counts only if it names every circle member exactly once.
export function validRanking(ranking, members) {
    const set = new Set(members.map(norm));
    if (!Array.isArray(ranking) || ranking.length !== set.size) return false;
    const seen = new Set();
    for (const r of ranking) { if (!set.has(r) || seen.has(r)) return false; seen.add(r); }
    return true;
}

// The circle's result from its issue comments. comments: [{ user, body, at }].
// Only members' rankings count, each member's latest valid one. A result needs more than half
// the circle to have ranked. Order: lowest average place first; ties go to more first places,
// then to the login (so the result never depends on comment order).
export function tally(members, comments) {
    const team = [...new Set(members.map(norm))];
    const latest = new Map();
    for (const c of Array.isArray(comments) ? comments : []) {
        const user = norm(c && c.user);
        if (!team.includes(user)) continue;
        const r = parseRanking(c.body);
        if (!validRanking(r, team)) continue;
        const prev = latest.get(user);
        if (!prev || String(c.at || '') >= String(prev.at || '')) latest.set(user, { ranking: r, at: c.at || null });
    }
    const voters = [...latest.keys()].sort();
    const quorum = Math.floor(team.length / 2) + 1;
    if (voters.length < quorum) return { ok: false, reason: `${voters.length} of ${team.length} ranked, need ${quorum}`, voters, order: [] };
    const sum = Object.fromEntries(team.map((u) => [u, 0]));
    const firsts = Object.fromEntries(team.map((u) => [u, 0]));
    for (const { ranking } of latest.values()) ranking.forEach((u, i) => { sum[u] += i + 1; if (i === 0) firsts[u] += 1; });
    const order = [...team].sort((a, b) => sum[a] - sum[b] || firsts[b] - firsts[a] || a.localeCompare(b));
    const results = order.map((u, i) => ({ user: u, place: i + 1, avg: +(sum[u] / voters.length).toFixed(2), respect: AWARDS[i] ?? 0 }));
    return { ok: true, voters, order, results };
}

// Plain-words lines for the circle issue body and the round summary.
export function circleBody({ project, round, circle, members, deadline, closes, roundIssue }) {
    return [
        `${project} async fractal, ${round}, circle ${circle}.`,
        '',
        `Members: ${members.map((m) => '@' + m).join(' ')}`,
        '',
        'Read each member\'s posts on the round issue. Then post one comment, best first, naming every member including yourself:',
        '',
        '```',
        `rank: ${members.map((m) => '@' + m).join(' ')}`,
        '```',
        '',
        `Rankings close ${deadline}. Your latest complete ranking counts: one that misses or repeats a name is skipped. Anything posted or edited after closing does not count. More than half the circle must rank for a result.`,
        `Awards by place: ${AWARDS.slice(0, members.length).join(', ')} Respect.`,
        '',
        `Closes: ${closes}`,
        `Round issue: #${roundIssue}`,
    ].join('\n');
}
