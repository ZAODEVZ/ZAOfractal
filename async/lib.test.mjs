import test from 'node:test';
import assert from 'node:assert/strict';
import { submissions, circleSizes, makeCircles, parseRanking, validRanking, tally, AWARDS, circleBody, closesAt, onTime, circlesOf, monthName, monthOf } from './lib.mjs';

test('submissions: all posts per person together, bots and organiser out, empty bodies out', () => {
    const s = submissions([
        { user: 'Ana', body: 'first', at: '2026-12-09T10:00Z' },
        { user: 'ana', body: 'second', at: '2026-12-09T11:00Z' },
        { user: 'github-actions[bot]', body: 'x', at: '2026-12-09T11:00Z' },
        { user: 'zaal', body: 'organiser note', at: '2026-12-09T11:00Z' },
        { user: 'ben', body: '   ', at: '2026-12-09T11:00Z' },
        { user: 'cleo', body: 'mix 3 up', at: '2026-12-09T09:00Z' },
    ], { exclude: ['@Zaal'] });
    assert.deepEqual(s.map((x) => [x.user, x.body]), [['ana', 'first\n\nsecond'], ['cleo', 'mix 3 up']]);
});

test('circleSizes: at most 6, balanced, none under 3 people', () => {
    assert.deepEqual(circleSizes(2), []);
    assert.deepEqual(circleSizes(3), [3]);
    assert.deepEqual(circleSizes(6), [6]);
    assert.deepEqual(circleSizes(7), [4, 3]);
    assert.deepEqual(circleSizes(13), [5, 4, 4]);
    for (let n = 3; n < 60; n++) {
        const s = circleSizes(n);
        assert.equal(s.reduce((a, b) => a + b, 0), n);
        assert.ok(s.every((x) => x >= 3 && x <= 6), `n=${n} ${s}`);
    }
});

test('makeCircles: same seed same circles, everyone placed once', () => {
    const users = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'];
    const one = makeCircles(users, 'dj-zao-w1');
    assert.deepEqual(one, makeCircles([...users].reverse(), 'dj-zao-w1'));
    assert.deepEqual(one.flat().sort(), users);
    assert.deepEqual(one.map((c) => c.length), [4, 4]);
    assert.deepEqual(makeCircles(['a', 'b'], 's'), []);
});

test('parseRanking and validRanking', () => {
    assert.deepEqual(parseRanking('great week all\nrank: @Ana @ben, @cleo'), ['ana', 'ben', 'cleo']);
    assert.equal(parseRanking('no line here'), null);
    assert.ok(validRanking(['ana', 'ben', 'cleo'], ['cleo', 'ana', 'ben']));
    assert.ok(!validRanking(['ana', 'ana', 'cleo'], ['cleo', 'ana', 'ben']));
    assert.ok(!validRanking(['ana', 'ben'], ['cleo', 'ana', 'ben']));
    assert.ok(!validRanking(['ana', 'ben', 'zed'], ['cleo', 'ana', 'ben']));
});

test('tally: average place, quorum, outsiders ignored, latest counts', () => {
    const members = ['ana', 'ben', 'cleo', 'dev'];
    const r = tally(members, [
        { user: 'ana', body: 'rank: @ben @ana @cleo @dev', at: '1' },
        { user: 'ben', body: 'rank: @dev @cleo @ben @ana', at: '1' },
        { user: 'ben', body: 'rank: @ben @ana @cleo @dev', at: '2' },
        { user: 'cleo', body: 'rank: @ana @ben @cleo @dev', at: '1' },
        { user: 'outsider', body: 'rank: @dev @cleo @ben @ana', at: '3' },
        { user: 'dev', body: 'rank: @dev @ben', at: '3' },
    ]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.voters, ['ana', 'ben', 'cleo']);
    assert.deepEqual(r.order, ['ben', 'ana', 'cleo', 'dev']);
    assert.deepEqual(r.results.map((x) => x.respect), AWARDS.slice(0, 4));
});

test('tally: no result under quorum', () => {
    const r = tally(['ana', 'ben', 'cleo', 'dev'], [{ user: 'ana', body: 'rank: @ana @ben @cleo @dev' }, { user: 'ben', body: 'rank: @ana @ben @cleo @dev' }]);
    assert.equal(r.ok, false);
    assert.match(r.reason, /2 of 4 ranked, need 3/);
});

test('tally: ties go to more first places, then login', () => {
    const r = tally(['ana', 'ben', 'cleo'], [
        { user: 'ana', body: 'rank: @ana @ben @cleo' },
        { user: 'ben', body: 'rank: @ben @ana @cleo' },
    ]);
    assert.deepEqual(r.order, ['ana', 'ben', 'cleo']);
});

test('circleBody names every member and the awards', () => {
    const b = circleBody({ project: 'DJ ZAO', round: 'December 2026', circle: 2, members: ['ana', 'ben', 'cleo'], deadline: 'Sun 20 Dec, 6:00 PM Eastern', closes: '2026-12-20T23:00:00.000Z', roundIssue: 7 });
    assert.equal(closesAt(b), '2026-12-20T23:00:00.000Z');
    assert.deepEqual(circlesOf([{ number: 8, title: 'DJ ZAO async fractal: December 2026, circle 2', body: b }], 7).length, 1);
    assert.match(b, /rank: @ana @ben @cleo/);
    assert.match(b, /110, 68, 42 Respect/);
});

test('onTime: late posts, late edits and undated comments do not count', () => {
    const end = '2026-12-20T23:00:00.000Z';
    const got = onTime([{ user: 'ana', at: '2026-12-20T23:00:00Z' }, { user: 'ben', at: '2026-12-20T23:00:01Z' }, { user: 'cleo' }], end);
    assert.deepEqual(got.map((c) => c.user), ['ana']);
    assert.equal(closesAt('Submissions close soon.'), null);
});

test('circlesOf: two issues for the same month never share circles', () => {
    const c = (number, round) => ({ number, title: 'X async fractal: December 2026, circle 1', body: `Members: @a\nRound issue: #${round}` });
    assert.deepEqual(circlesOf([c(9, 2), c(8, 1), { ...c(7, 1), pull_request: {} }], 1).map((i) => i.number), [8]);
});

test('tally: a later ranking that misses a name leaves the last complete one standing', () => {
    const r = tally(['ana', 'ben', 'cleo'], [
        { user: 'ana', body: 'rank: @cleo @ana @ben', at: '1' },
        { user: 'ana', body: 'rank: @ana @ben', at: '2' },
        { user: 'ben', body: 'rank: @cleo @ben @ana', at: '1' },
    ]);
    assert.equal(r.order[0], 'cleo');
    assert.equal(r.voters.length, 2);
});

test('monthName and monthOf: a round title and its key go both ways', () => {
    assert.equal(monthName('2026-12'), 'December 2026');
    assert.equal(monthOf('DJ ZAO async fractal: January 2027'), '2027-01');
    for (const bad of ['2026-13', '1', '', null]) assert.equal(monthName(bad), null);
    for (const bad of ['DJ ZAO async fractal: December 2026, circle 1', 'X async fractal: week 1', null]) assert.equal(monthOf(bad), null);
});
