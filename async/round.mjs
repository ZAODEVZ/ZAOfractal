#!/usr/bin/env node
// Runs one async fractal round (one calendar month) on GitHub with the gh CLI (your own gh login, no tokens in this repo).
//
//   node async/round.mjs open    <owner/repo> <month> <closes>       [--dry]
//   node async/round.mjs circles <owner/repo> <round-issue> <closes> [--exclude=login,login] [--dry]
//   node async/round.mjs tally   <owner/repo> <round-issue>          [--dry]
//
// <month>   the month the round covers, e.g. 2026-12.
// <closes>  an ISO time with its zone, e.g. 2026-12-31T23:59-05:00. Posts and rankings made or edited
//          after it do not count, and the next step will not run before it.
// open     makes the round issue where people post what they did.
// circles  reads the submissions, splits people into circles (seed = repo#issue, so anyone can
//          check it), opens one issue per circle and links them on the round issue.
// tally    reads each circle's rankings, writes data/async/<owner>__<repo>/<month>.json and posts the results.
// --dry    prints what it would do and touches nothing.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { submissions, makeCircles, tally, circleBody, closesAt, onTime, circlesOf, monthName, monthOf } from './lib.mjs';

const LABEL = 'async-fractal';
const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const [cmd, repo, third, fourth] = args.filter((a) => !a.startsWith('--'));
const dry = !!flags.dry;

const gh = (path, opts = []) => JSON.parse(execFileSync('gh', ['api', path, ...opts], { encoding: 'utf8', maxBuffer: 64 << 20 }) || 'null');
const ghAll = (path) => JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', path], { encoding: 'utf8', maxBuffer: 64 << 20 })).flat();
const comments = (n) => ghAll(`repos/${repo}/issues/${n}/comments?per_page=100`).map((c) => ({ user: c.user?.login, body: c.body, at: c.updated_at || c.created_at }));
const project = () => repo.split('/')[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Dj Zao$/i, 'DJ ZAO');

// "Sun 20 Dec, 6:00 PM Eastern" from an ISO time; null when the zone is missing or it does not parse.
function deadline(iso) {
    const t = /T\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(String(iso || '')) ? Date.parse(iso) : NaN;
    if (Number.isNaN(t)) return null;
    const f = (o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o }).format(t);
    return { iso: new Date(t).toISOString(), text: `${f({ weekday: 'short' })} ${f({ day: 'numeric' })} ${f({ month: 'short' })}, ${f({ hour: 'numeric', minute: '2-digit' })} Eastern` };
}

function mustBeClosed(issue) {
    const closes = closesAt(issue.body);
    if (!closes) throw new Error(`#${issue.number} has no "Closes:" line`);
    if (!dry && Date.now() < Date.parse(closes)) throw new Error(`#${issue.number} is open until ${closes}. Run this after it closes, or add --dry to look now.`);
    return closes;
}

function post(path, body) {
    if (dry) { console.log(`[dry] POST ${path}\n${JSON.stringify(body, null, 2)}\n`); return { number: 0, html_url: '(dry run)' }; }
    const out = execFileSync('gh', ['api', '-X', 'POST', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });
    return JSON.parse(out);
}

function roundOf(issue) {
    const month = monthOf(issue.title);
    if (!month) throw new Error(`#${issue.number} is not a round issue (title needs to end in a month, e.g. "December 2026")`);
    return { month, name: monthName(month) };
}

function usage(msg) { if (msg) console.error(msg); console.error('usage: node async/round.mjs open|circles|tally <owner/repo> ... (see the top of this file)'); process.exit(2); }

if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) usage('owner/repo missing');

if (cmd === 'open') {
    const name = monthName(third);
    const due = deadline(fourth);
    if (!name || !due) usage('open needs <month> and <closes>, e.g. 2026-12 2026-12-31T23:59-05:00');
    const same = ghAll(`repos/${repo}/issues?labels=${LABEL}&state=all&per_page=100`).find((i) => !i.pull_request && monthOf(i.title) === third);
    if (same) throw new Error(`${name} already exists: ${same.html_url}`);
    const body = [
        `${project()} async fractal, ${name}.`,
        '',
        'What did you do for the project this month? Comment any time before it closes: what you did, with links (PRs, mixes, posts, feedback you gave). Post as often as you like, all your comments count together. Anything posted or edited after closing does not.',
        '',
        `Submissions close ${due.text}. Then everyone who posted, apart from the organiser who opened this issue, is put into circles of 3 to 6. It takes at least 3 people. After that, each circle ranks its members on its own issue.`,
        'Awards by place: 110, 68, 42, 26, 16, 10 Respect, the same scale as the Monday fractal.',
        '',
        `Closes: ${due.iso}`,
    ].join('\n');
    const i = post(`repos/${repo}/issues`, { title: `${project()} async fractal: ${name}`, body, labels: [LABEL] });
    console.log(`${name}: ${i.html_url}`);
} else if (cmd === 'circles') {
    const n = Number(third);
    const due = deadline(fourth);
    if (!n || !due) usage('circles needs <round-issue> and <closes>, e.g. 2027-01-05T18:00-05:00');
    const issue = gh(`repos/${repo}/issues/${n}`);
    const { name } = roundOf(issue);
    const closes = mustBeClosed(issue);
    const already = circlesOf(ghAll(`repos/${repo}/issues?labels=${LABEL}&state=all&per_page=100`), n);
    if (already.length) throw new Error(`#${n} already has circles: ${already.map((i) => '#' + i.number).join(' ')}`);
    const exclude = [issue.user?.login, ...String(flags.exclude || '').split(',')].filter(Boolean);
    const subs = submissions(onTime(comments(n), closes), { exclude });
    const circles = makeCircles(subs.map((s) => s.user), `${repo}#${n}`);
    if (!circles.length) { console.log(`${subs.length} submission(s): need at least 3 for a game. Nothing opened.`); process.exit(0); }
    const links = circles.map((members, k) => {
        const i = post(`repos/${repo}/issues`, {
            title: `${project()} async fractal: ${name}, circle ${k + 1}`,
            body: circleBody({ project: project(), round: name, circle: k + 1, members, deadline: due.text, closes: due.iso, roundIssue: n }),
            labels: [LABEL],
        });
        return `- Circle ${k + 1}: ${members.map((m) => '@' + m).join(' ')} (${i.html_url})`;
    });
    post(`repos/${repo}/issues/${n}/comments`, { body: [`Submissions closed: ${subs.length} people. Circles (seed \`${repo}#${n}\`):`, '', ...links, '', `Rank in your circle's issue by ${due.text}.`].join('\n') });
    console.log(links.join('\n'));
} else if (cmd === 'tally') {
    const n = Number(third);
    if (!n) usage('tally needs <round-issue>');
    const { month, name } = roundOf(gh(`repos/${repo}/issues/${n}`));
    const prefix = `${project()} async fractal: ${name}, circle `;
    const circleIssues = circlesOf(ghAll(`repos/${repo}/issues?labels=${LABEL}&state=all&per_page=100`), n);
    if (!circleIssues.length) usage(`no circle issues found for ${name}`);
    const closing = circleIssues.map(mustBeClosed);
    const out = { repo, month, roundIssue: n, scale: '2x Fibonacci', circles: [] };
    const lines = [];
    for (const [k0, ci] of circleIssues.entries()) {
        const members = (String(ci.body).match(/^Members: (.+)$/m)?.[1].match(/@[\w-]+/g) || []).map((m) => m.slice(1).toLowerCase());
        const r = tally(members, onTime(comments(ci.number), closing[k0]));
        out.circles.push({ issue: ci.number, members, ...r });
        const k = ci.title.slice(prefix.length);
        lines.push(r.ok ? `- Circle ${k}: ${r.results.map((x) => `${x.place}. @${x.user} (${x.respect})`).join(', ')}` : `- Circle ${k}: no result, ${r.reason}`);
    }
    const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'async', repo.replace('/', '__'), `${month}.json`);
    if (dry) console.log(`[dry] would write ${file}\n${JSON.stringify(out, null, 2)}`);
    else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 2) + '\n'); }
    post(`repos/${repo}/issues/${n}/comments`, { body: [`${name} results (test round, Respect not minted):`, '', ...lines].join('\n') });
    console.log(lines.join('\n'));
} else usage(`unknown command "${cmd || ''}"`);
