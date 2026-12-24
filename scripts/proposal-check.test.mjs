import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keccak256, encodePacked } from 'viem';
import { checkProposal, formatCheck } from './proposal-check.mjs';

const real = JSON.parse(fs.readFileSync(new URL('./fixtures/ornode-proposals.json', import.meta.url), 'utf8')).proposals;
const byType = (t) => real.find((p) => p.attachment.propType === t);
const idOf = (c) => keccak256(encodePacked(['address', 'bytes', 'bytes'], [c.addr, c.cdata, c.memo]));
const pad = (hex) => hex.replace(/^0x/, '').padStart(64, '0');

test('real proposals from the ornode: content matches the on-chain id, nothing flagged', () => {
  for (const p of real) {
    const c = checkProposal(p);
    assert.equal(c.verified, true, p.attachment.propType);
    assert.deepEqual(c.flags, [], `${p.attachment.propType}: ${c.flags.join('; ')}`);
  }
});

test('a breakout mint reads as members and Respect, with a total', () => {
  const c = checkProposal(byType('respectBreakoutX2'));
  assert.match(c.lines[0], /ZOR Respect: give Respect to a group/);
  assert.ok(c.totalRespect > 0);
  assert.ok(c.lines.some((l) => /Total: \d+ Respect to \d+ members?/.test(l)));
});

test('a single-member mint reads the member and amount', () => {
  const c = checkProposal(byType('respectAccount'));
  assert.ok(c.lines.some((l) => /: 110 Respect \(week \d+\)/.test(l)));
});

test('the weekly tick reads as a signal on OREC', () => {
  const c = checkProposal(byType('tick'));
  assert.match(c.lines[0], /OREC .*: post a signal/);
});

test('the Unlock pattern: friendly label, hidden transferOwnership, is flagged', () => {
  const content = { addr: '0x9885CCeEf7E8371Bf8d6f2413723D25917E7445c', cdata: '0xf2fde38b' + pad('0x1234567890123456789012345678901234567890'), memo: '0x' + '00'.repeat(32) };
  const c = checkProposal({ id: idOf(content), content, attachment: { propType: 'respectBreakoutX2', propTitle: 'AI and automation plan' }, status: 'NotExecuted' }, {});
  assert.equal(c.verified, true);
  assert.ok(c.flags.some((f) => /hands over control/.test(f)));
  assert.ok(c.flags.some((f) => /LABEL DOES NOT MATCH THE CALL/.test(f)));
  assert.ok(c.lines.some((l) => /New owner\/admin\/code: 0x1234567890123456789012345678901234567890/.test(l)));
  assert.match(formatCheck(c), /^🚩 CHECK BEFORE VOTING: AI and automation plan/);
});

test('content that does not hash to the id is flagged', () => {
  const p = structuredClone(byType('tick'));
  p.content.cdata = p.content.cdata.slice(0, -2) + 'ff';
  const c = checkProposal(p);
  assert.equal(c.verified, false);
  assert.ok(c.flags.some((f) => /DOES NOT MATCH THE ON-CHAIN ID/.test(f)));
});

test('a proposal with no content is flagged', () => {
  const c = checkProposal({ id: '0x' + 'ab'.repeat(32), status: 'NotExecuted' });
  assert.ok(c.flags.some((f) => /no content published/.test(f)));
});

test('unknown contract, unknown call and oversized award are flagged', () => {
  const unknown = { addr: '0x000000000000000000000000000000000000dEaD', cdata: '0xdeadbeef', memo: '0x' };
  const u = checkProposal({ id: idOf(unknown), content: unknown, status: 'NotExecuted' });
  assert.ok(u.flags.some((f) => /unknown contract/.test(f)));
  assert.ok(u.flags.some((f) => /unknown call 0xdeadbeef/.test(f)));

  // mintRespect((id, value), bytes) with 5000 Respect to one member
  const id = '0x0000000a' + '0'.repeat(14) + '7d' + '1234567890123456789012345678901234567890';
  const big = { addr: '0x9885CCeEf7E8371Bf8d6f2413723D25917E7445c', cdata: '0xdfd469ed' + pad(id) + pad('0x1388') + pad('0x60') + pad('0x0'), memo: '0x' + '00'.repeat(32) };
  const b = checkProposal({ id: idOf(big), content: big, attachment: { propType: 'respectAccount' }, status: 'NotExecuted' });
  assert.ok(b.flags.some((f) => /5000 Respect in one go/.test(f)));
});

test('changing the voting contract itself is flagged', () => {
  const c0 = { addr: '0xcB05F9254765CA521F7698e61E0A6CA6456Be532', cdata: '0x20cea51a' + pad('0x1'), memo: '0x' };
  const c = checkProposal({ id: idOf(c0), content: c0, status: 'NotExecuted' });
  assert.ok(c.flags.some((f) => /changes voting rules/.test(f)));
  assert.ok(c.flags.some((f) => /changes the voting contract itself/.test(f)));
});
