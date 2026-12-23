// POST /api/room-token  ->  a short-lived token for one Fractal video room (ORD-2428).
//
// Bodies:
//   { mode: 'status' }                                        -> { configured }
//   { mode: 'host', room, name, address, message, signature } -> moderator token + invite (members only)
//   { mode: 'guest', room, name, invite }                     -> guest token (never moderator)
//
// Logic lives in api/_lib/room-core.js. The private key is read from Vercel
// settings at call time and never leaves this function. Errors never echo it.

import { handleRoomRequest, createLimiter, MemberError } from './_lib/room-core.js';

const allow = createLimiter();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress;
  if (body?.mode !== 'status' && !allow(ip, Date.now())) {
    res.setHeader('Retry-After', '600');
    return res.status(429).json({ error: 'Too many tries. Wait ten minutes, or use the new-tab room or Discord.' });
  }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    return res.status(200).json(await handleRoomRequest(body, { host }));
  } catch (err) {
    const status = err instanceof MemberError ? err.status : 500;
    const error = err instanceof MemberError ? err.message : 'Something went wrong. Use the new-tab room or Discord.';
    return res.status(status).json({ error });
  }
}
