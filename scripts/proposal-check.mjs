#!/usr/bin/env node
/**
 * Proposal check: read every open OREC proposal into plain words BEFORE the vote, and flag
 * anything that could hand over control or move value. Zaal, 1 Dec 2026 (ZAO DEVZ #2746),
 * after the Unlock DAO takeover on Base (ZAOresearch doc 2757): a proposal with a friendly
 * title hid calls that handed over the DAO's upgrade keys.
 *
 * Why it is needed here: ZAO proposals are created by a vote on a bare proposal id. What the
 * proposal will execute (target contract, call data, memo) lives on the ornode until execution.
 * So this script:
 *   1. reads proposals from the ornode (zao-ornode.frapps.xyz),
 *   2. proves each one: keccak256(abi.encodePacked(addr, cdata, memo)) must equal its on-chain id,
 *      so the ornode cannot show one thing while the chain executes another,
 *   3. decodes the call into plain words (who gets how much Respect, which setting changes),
 *   4. flags ownership, upgrade, approval, transfer, burn and OREC-setting calls, unknown
 *      contracts or calls, oversized awards, missing content, and a label that does not match
 *      the call (the Unlock pattern).
 *
 *   node scripts/proposal-check.mjs                 print open proposals
 *   node scripts/proposal-check.mjs --all           print the last 40, executed ones too
 *   node scripts/proposal-check.mjs --post          also post NEW open ones to Telegram, once each
 *       needs TG_BOT_TOKEN and TG_CHAT_ID (TG_THREAD_ID for a topic); remembers posted ids in
 *       data/proposal-check-seen.json
 *   node scripts/proposal-check.mjs --post --since-minutes 35
 *       post only open proposals created in the last 35 minutes, with no seen file (for a
 *       scheduled GitHub Action, which cannot keep state without pushing to main)
 *   PROPOSAL_FILE=x.json node scripts/...          read proposals from a file (tests, offline)
 *
 * Read-only: it signs nothing, holds no key, and never votes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keccak256, encodePacked } from 'viem';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORNODE = process.env.ORNODE_URL || 'https://zao-ornode.frapps.xyz';
const MAX_AWARD = Number(process.env.MAX_AWARD || 300); // one member's Respect in one proposal; weekly top is 110 x2

export const CONTRACTS = {
  '0xcb05f9254765ca521f7698e61e0a6ca6456be532': 'OREC (the ZAO voting contract)',
  '0x34ce89baa7e4a4b00e17f7e4c0cb97105c216957': 'OG Respect',
  '0x9885cceef7e8371bf8d6f2413723d25917e7445c': 'ZOR Respect',
  '0x3bc1a0ad72417f2d411118085256fc53cbddd137': 'Hats',
};
const OREC = '0xcb05f9254765ca521f7698e61e0a6ca6456be532';
const ZOR = '0x9885cceef7e8371bf8d6f2413723d25917e7445c';

// What each known call means, and whether it is routine for The ZAO.
const CALLS = {
  '0x5da7e1d4': { name: 'mintRespectGroup', plain: 'give Respect to a group', routine: true },
  '0xdfd469ed': { name: 'mintRespect', plain: 'give Respect to one member', routine: true },
  '0x141d51cb': { name: 'signal', plain: 'post a signal (the weekly tick)', routine: true },
  '0xb4de12ce': { name: 'burnRespectGroup', plain: 'BURN Respect from members', danger: 'burns Respect' },
  '0x20cea51a': { name: 'setMinWeight', plain: 'change the minimum vote weight', danger: 'changes voting rules' },
  '0xe89075c7': { name: 'setMaxLiveVotes', plain: 'change the max live votes', danger: 'changes voting rules' },
  '0xf2fde38b': { name: 'transferOwnership', plain: 'HAND OVER OWNERSHIP of a contract', danger: 'hands over control' },
  '0x715018a6': { name: 'renounceOwnership', plain: 'GIVE UP OWNERSHIP of a contract', danger: 'hands over control' },
  '0x3659cfe6': { name: 'upgradeTo', plain: 'REPLACE A CONTRACT\'S CODE', danger: 'upgrades code' },
  '0x4f1ef286': { name: 'upgradeToAndCall', plain: 'REPLACE A CONTRACT\'S CODE and run it', danger: 'upgrades code' },
  '0x99a88ec4': { name: 'upgrade (ProxyAdmin)', plain: 'REPLACE A CONTRACT\'S CODE', danger: 'upgrades code' },
  '0x9623609d': { name: 'upgradeAndCall (ProxyAdmin)', plain: 'REPLACE A CONTRACT\'S CODE and run it', danger: 'upgrades code' },
  '0x8f283970': { name: 'changeAdmin', plain: 'CHANGE A CONTRACT\'S ADMIN', danger: 'hands over control' },
  '0x7eff275e': { name: 'changeProxyAdmin', plain: 'CHANGE A CONTRACT\'S ADMIN', danger: 'hands over control' },
  '0x2f2ff15d': { name: 'grantRole', plain: 'GIVE A ROLE (power) to an address', danger: 'grants power' },
  '0xd547741f': { name: 'revokeRole', plain: 'take a role away', danger: 'changes power' },
  '0x095ea7b3': { name: 'approve', plain: 'LET AN ADDRESS SPEND tokens', danger: 'approves spending' },
  '0xa22cb465': { name: 'setApprovalForAll', plain: 'LET AN ADDRESS MOVE ALL tokens', danger: 'approves spending' },
  '0xa9059cbb': { name: 'transfer', plain: 'SEND tokens', danger: 'moves value' },
  '0x23b872dd': { name: 'transferFrom', plain: 'MOVE tokens', danger: 'moves value' },
  '0x42842e0e': { name: 'safeTransferFrom', plain: 'MOVE an NFT', danger: 'moves value' },
  '0xf242432a': { name: 'safeTransferFrom (1155)', plain: 'MOVE tokens', danger: 'moves value' },
  '0x2eb2c2d6': { name: 'safeBatchTransferFrom', plain: 'MOVE tokens', danger: 'moves value' },
  '0x8d80ff0a': { name: 'multiSend', plain: 'RUN SEVERAL CALLS AT ONCE', danger: 'hides several calls' },
  '0xac9650d8': { name: 'multicall', plain: 'RUN SEVERAL CALLS AT ONCE', danger: 'hides several calls' },
};

// The call each ornode label is supposed to carry. A label that does not match is flagged.
const LABEL_CALL = {
  respectBreakoutX2: 'mintRespectGroup',
  respectBreakout: 'mintRespectGroup',
  respectAccountBatch: 'mintRespectGroup',
  respectAccount: 'mintRespect',
  tick: 'signal',
  burnRespect: 'burnRespectGroup',
  burnRespectBatch: 'burnRespectGroup',
};

// --- decoding (abi-free, same layout rules as pull-data.mjs) -------------------
const numAt = (body, byteOffset) => parseInt(body.slice(byteOffset * 2, byteOffset * 2 + 64), 16);
const addrAt = (body, byteOffset) => '0x' + body.slice(byteOffset * 2 + 24, byteOffset * 2 + 64);
function readBytes(body, byteOffset) {
  const start = byteOffset * 2;
  const len = parseInt(body.slice(start, start + 64), 16);
  return '0x' + body.slice(start + 64, start + 64 + len * 2);
}
/** Respect1155 award id: 3 zero bytes | mintType(1) | periodNumber(8) | owner(20). */
function unpackId(idHex) {
  const hex = idHex.replace(/^0x/, '').padStart(64, '0');
  return { mintType: parseInt(hex.slice(6, 8), 16), period: parseInt(hex.slice(8, 24), 16), owner: '0x' + hex.slice(24, 64) };
}

/** Member names from the site's own list (dao/src/lib/constants.ts), so posts say "Zaal", not 0x... */
export function loadNames(file = path.join(ROOT, 'dao', 'src', 'lib', 'constants.ts')) {
  const names = {};
  try {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/'(0x[0-9a-fA-F]{40})':\s*'([^']+)'/g)) names[m[1].toLowerCase()] = m[2];
  } catch { /* names are a nicety */ }
  return names;
}
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;

/** Decode one proposal into plain words plus flags. */
export function checkProposal(p, names = {}) {
  const flags = [];
  const lines = [];
  const who = (a) => names[a.toLowerCase()] || short(a);
  const label = p.attachment?.propType || null;
  const title = p.attachment?.propTitle || p.attachment?.mintTitle || label || 'untitled';

  if (!p.content) {
    flags.push('no content published: nobody can see what this would do. Do not vote yes until it is published');
    return { id: p.id, title, label, status: p.status, verified: false, lines, flags, totalRespect: 0 };
  }
  const { addr, cdata, memo } = p.content;
  let verified = false;
  try { verified = keccak256(encodePacked(['address', 'bytes', 'bytes'], [addr, cdata, memo])).toLowerCase() === String(p.id).toLowerCase(); } catch { verified = false; }
  if (!verified) flags.push('CONTENT DOES NOT MATCH THE ON-CHAIN ID: what you see is not what would run');

  const target = addr.toLowerCase();
  const targetName = CONTRACTS[target];
  if (!targetName) flags.push(`calls an unknown contract ${addr}`);
  const selector = cdata.slice(0, 10).toLowerCase();
  const call = CALLS[selector];
  const body = cdata.slice(10);
  lines.push(`Calls ${targetName || addr}: ${call ? call.plain : `unknown call ${selector}`}.`);
  if (!call) flags.push(`unknown call ${selector}: decode it by hand before voting`);
  else if (call.danger) flags.push(`${call.name}: ${call.danger}`);

  // The call must fit the contract: Respect mints only on ZOR, the tick only on OREC.
  if (call && (call.name === 'mintRespectGroup' || call.name === 'mintRespect') && target !== ZOR) flags.push('a Respect mint aimed at a contract that is not ZOR Respect');
  if (call && call.name === 'signal' && target !== OREC) flags.push('a signal aimed at a contract that is not OREC');
  if (target === OREC && call && call.name !== 'signal') flags.push('changes the voting contract itself');

  if (label && LABEL_CALL[label] && (!call || call.name !== LABEL_CALL[label])) {
    flags.push(`LABEL DOES NOT MATCH THE CALL: labelled "${label}" but it runs ${call ? call.name : selector} (the Unlock pattern)`);
  }
  if (label && !LABEL_CALL[label]) flags.push(`new proposal type "${label}": check it by hand`);

  let totalRespect = 0;
  const award = (idHex, value) => {
    const { owner, period } = unpackId(idHex);
    totalRespect += value;
    lines.push(`  ${who(owner)}: ${value} Respect (week ${period})`);
    if (value > MAX_AWARD) flags.push(`${who(owner)} gets ${value} Respect in one go (over ${MAX_AWARD})`);
  };
  try {
    if (call?.name === 'mintRespectGroup' || call?.name === 'burnRespectGroup') {
      const start = numAt(body, 0);
      const count = numAt(body, start);
      for (let i = 0; i < count; i++) {
        const base = start + 32 + i * 64;
        award(body.slice(base * 2, base * 2 + 64), numAt(body, base + 32));
      }
      lines.push(`  Total: ${totalRespect} Respect to ${count} member${count === 1 ? '' : 's'}.`);
    } else if (call?.name === 'mintRespect') {
      award(body.slice(0, 64), numAt(body, 32));
    } else if (call?.name === 'signal') {
      const data = readBytes(body, numAt(body, 32));
      const raw = data.replace(/^0x/, '');
      lines.push(`  Signal type ${numAt(body, 0)}${raw ? `, value ${raw.length <= 16 ? Number(BigInt(data)) : data}` : ''}.`);
    } else if (call?.name === 'transferOwnership' || call?.name === 'changeAdmin' || call?.name === 'upgradeTo') {
      lines.push(`  New owner/admin/code: ${addrAt(body, 0)}`);
    } else if (call?.name === 'approve' || call?.name === 'transfer') {
      lines.push(`  To ${who(addrAt(body, 0))}, amount ${BigInt('0x' + body.slice(64, 128)).toString()}`);
    }
  } catch (e) {
    flags.push(`could not decode the call data (${e.message}): check it by hand`);
  }
  return { id: p.id, title, label, status: p.status, verified, lines, flags, totalRespect };
}

export function formatCheck(c) {
  const head = c.flags.length ? `🚩 CHECK BEFORE VOTING: ${c.title}` : `✅ ${c.title}`;
  return [
    head,
    `Proposal ${c.id.slice(0, 10)}, ${c.status}${c.verified ? ', content matches the on-chain id' : ''}`,
    ...c.lines,
    ...c.flags.map((f) => `⚠️ ${f}`),
  ].join('\n');
}

async function fetchProposals(limit = 40) {
  if (process.env.PROPOSAL_FILE) return JSON.parse(fs.readFileSync(process.env.PROPOSAL_FILE, 'utf8')).proposals;
  const r = await fetch(`${ORNODE}/v1/getProposals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: { limit } }) });
  if (!r.ok) throw new Error(`ornode ${r.status}`);
  const j = await r.json();
  return Array.isArray(j.proposals) ? j.proposals : [];
}

async function postTelegram(text) {
  const { TG_BOT_TOKEN, TG_CHAT_ID, TG_THREAD_ID } = process.env;
  const r = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: TG_CHAT_ID, text: text.slice(0, 4000), ...(TG_THREAD_ID ? { message_thread_id: Number(TG_THREAD_ID) } : {}), link_preview_options: { is_disabled: true } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`telegram: ${j.description || r.status}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const sinceAt = argv.indexOf('--since-minutes');
  const sinceMinutes = sinceAt >= 0 ? Number(argv[sinceAt + 1]) : null;
  const names = loadNames();
  const all = await fetchProposals();
  const list = args.has('--all') ? all : all.filter((p) => p.status === 'NotExecuted');
  const checks = list.map((p) => checkProposal(p, names));
  for (const c of checks) console.log(formatCheck(c) + '\n');
  const flagged = checks.filter((c) => c.flags.length).length;
  console.log(`${checks.length} proposal${checks.length === 1 ? '' : 's'} checked, ${flagged} flagged.`);

  if (args.has('--post')) {
    if (!process.env.TG_BOT_TOKEN || !process.env.TG_CHAT_ID) throw new Error('--post needs TG_BOT_TOKEN and TG_CHAT_ID');
    const open = checks.filter((x) => x.status === 'NotExecuted');
    if (sinceMinutes) {
      const cutoff = Date.now() / 1000 - sinceMinutes * 60;
      const created = new Map(all.map((p) => [p.id, p.createTs || 0]));
      for (const c of open.filter((x) => created.get(x.id) >= cutoff)) await postTelegram(formatCheck(c));
    } else {
      const seenFile = path.join(ROOT, 'data', 'proposal-check-seen.json');
      let seen = [];
      try { seen = JSON.parse(fs.readFileSync(seenFile, 'utf8')); } catch { /* first run */ }
      for (const c of open.filter((x) => !seen.includes(x.id))) {
        await postTelegram(formatCheck(c));
        seen.push(c.id);
        fs.writeFileSync(seenFile, JSON.stringify(seen, null, 1));
      }
    }
  }
  if (flagged) process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
