#!/usr/bin/env node
// Runs one async fractal week on GitHub with the gh CLI (your own gh login, no tokens in this repo).
//
//   node async/week.mjs open    <owner/repo> <week> "<deadline>"   [--dry]
//   node async/week.mjs circles <owner/repo> <week-issue> "<deadline>" [--exclude=login,login] [--dry]
//   node async/week.mjs tally   <owner/repo> <week-issue>          [--dry]
//
// open     makes the week issue where people post what they did.
// circles  reads the submissions, splits people into circles (seed = repo#issue, so anyone can
//          check it), opens one issue per circle and links them on the week issue.
// tally    reads each circle's rankings, writes data/async/<repo>/week-<n>.json and posts the results.
// --dry    prints what it would do and touches nothing.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { submissions, makeCircles, tally, circleBody } from './lib.mjs';

const LABEL = 'async-fractal';
const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const [cmd, repo, third, fourth] = args.filter((a) => !a.startsWith('--'));
const dry = !!flags.dry;

const gh = (path, opts = []) => JSON.parse(execFileSync('gh', ['api', path, ...opts], { encoding: 'utf8', maxBuffer: 64 << 20 }) || 'null');
const ghAll = (path) => JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', path], { encoding: 'utf8', maxBuffer: 64 << 20 })).flat();
const comments = (n) => ghAll(`repos/${repo}/issues/${n}/comments?per_page=100`).map((c) => ({ user: c.user?.login, body: c.body, at: c.created_at }));
const project = () => repo.split('/')[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Dj Zao$/i, 'DJ ZAO');

function post(path, body) {
    if (dry) { console.log(`[dry] POST ${path}\n${JSON.stringify(body, null, 2)}\n`); return { number: 0, html_url: '(dry run)' }; }
    const out = execFileSync('gh', ['api', '-X', 'POST', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });
    return JSON.parse(out);
}

function weekOf(issue) {
    const m = String(issue.title || '').match(/week (\d+)/i);
    if (!m) throw new Error(`#${issue.number} is not a week issue (title needs "week <n>")`);
    return Number(m[1]);
}

function usage(msg) { if (msg) console.error(msg); console.error('usage: node async/week.mjs open|circles|tally <owner/repo> ... (see the top of this file)'); process.exit(2); }

if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) usage('owner/repo missing');

if (cmd === 'open') {
    const week = Number(third);
    if (!Number.isInteger(week) || week < 1 || !fourth) usage('open needs <week> and "<deadline>"');
    const body = [
        `${project()} async fractal, week ${week}.`,
        '',
        'What did you do for the project this week? Post one comment: what you did, with links (PRs, mixes, posts, feedback you gave). Your latest comment counts.',
        '',
        `Submissions close ${fourth}. Then everyone who posted is put into circles of 3 to 6, and each circle ranks its members on its own issue.`,
        'Awards by place: 110, 68, 42, 26, 16, 10 Respect, the same scale as the Monday fractal.',
    ].join('\n');
    const i = post(`repos/${repo}/issues`, { title: `${project()} async fractal: week ${week}`, body, labels: [LABEL] });
    console.log(`week ${week}: ${i.html_url}`);
} else if (cmd === 'circles') {
    const n = Number(third);
    if (!n || !fourth) usage('circles needs <week-issue> and "<deadline>"');
    const issue = gh(`repos/${repo}/issues/${n}`);
    const week = weekOf(issue);
    const exclude = [issue.user?.login, ...String(flags.exclude || '').split(',')].filter(Boolean);
    const subs = submissions(comments(n), { exclude });
    const circles = makeCircles(subs.map((s) => s.user), `${repo}#${n}`);
    if (!circles.length) { console.log(`${subs.length} submission(s): need at least 3 for a game. Nothing opened.`); process.exit(0); }
    const links = circles.map((members, k) => {
        const i = post(`repos/${repo}/issues`, {
            title: `${project()} async fractal: week ${week}, circle ${k + 1}`,
            body: circleBody({ project: project(), week, circle: k + 1, members, deadline: fourth }) + `\n\nWeek issue: #${n}`,
            labels: [LABEL],
        });
        return `- Circle ${k + 1}: ${members.map((m) => '@' + m).join(' ')} (${i.html_url})`;
    });
    post(`repos/${repo}/issues/${n}/comments`, { body: [`Submissions closed: ${subs.length} people. Circles (seed \`${repo}#${n}\`):`, '', ...links, '', `Rank in your circle's issue by ${fourth}.`].join('\n') });
    console.log(links.join('\n'));
} else if (cmd === 'tally') {
    const n = Number(third);
    if (!n) usage('tally needs <week-issue>');
    const week = weekOf(gh(`repos/${repo}/issues/${n}`));
    const prefix = `${project()} async fractal: week ${week}, circle `;
    const circleIssues = ghAll(`repos/${repo}/issues?labels=${LABEL}&state=all&per_page=100`)
        .filter((i) => !i.pull_request && String(i.title).startsWith(prefix))
        .sort((a, b) => a.number - b.number);
    if (!circleIssues.length) usage(`no circle issues found for week ${week}`);
    const out = { repo, week, weekIssue: n, scale: '2x Fibonacci', circles: [] };
    const lines = [];
    for (const ci of circleIssues) {
        const members = (String(ci.body).match(/^Members: (.+)$/m)?.[1].match(/@[\w-]+/g) || []).map((m) => m.slice(1).toLowerCase());
        const r = tally(members, comments(ci.number));
        out.circles.push({ issue: ci.number, members, ...r });
        const k = ci.title.slice(prefix.length);
        lines.push(r.ok ? `- Circle ${k}: ${r.results.map((x) => `${x.place}. @${x.user} (${x.respect})`).join(', ')}` : `- Circle ${k}: no result, ${r.reason}`);
    }
    const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'async', repo.replace('/', '__'), `week-${week}.json`);
    if (dry) console.log(`[dry] would write ${file}\n${JSON.stringify(out, null, 2)}`);
    else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 2) + '\n'); }
    post(`repos/${repo}/issues/${n}/comments`, { body: [`Week ${week} results (test round, Respect not minted):`, '', ...lines].join('\n') });
    console.log(lines.join('\n'));
} else usage(`unknown command "${cmd || ''}"`);
