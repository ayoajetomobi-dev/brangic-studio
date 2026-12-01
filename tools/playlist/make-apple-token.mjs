// Makes the Apple Music developer token the Playlist Converter needs (a JWT signed with your MusicKit key).
// No packages needed. Your .p8 key never leaves your computer; only the token goes in the page.
//
//   node tools/playlist/make-apple-token.mjs --team ABCDE12345 --key XYZ987KEYID --p8 ~/Downloads/AuthKey_XYZ987KEYID.p8
//
// Options: --days N (default and maximum 180), --origin https://brangic.studio (repeatable; the token then only
// works on those sites, default https://brangic.studio), --origin none (works anywhere, e.g. for local testing).
import { readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const get = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : undefined; };
const all = (name) => args.flatMap((a, i) => (a === '--' + name ? [args[i + 1]] : []));

const team = get('team'), kid = get('key');
const p8 = (get('p8') || '').replace(/^~(?=\/|$)/, homedir());
if (!team || !kid || !p8) {
  console.error('Usage: node tools/playlist/make-apple-token.mjs --team TEAM_ID --key KEY_ID --p8 path/to/AuthKey_KEY_ID.p8 [--days 180] [--origin https://brangic.studio]');
  process.exit(1);
}
const days = Math.min(180, Math.max(1, Number(get('days') || 180)));
let origins = all('origin');
if (!origins.length) origins = ['https://brangic.studio'];
if (origins.includes('none')) origins = [];

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const now = Math.floor(Date.now() / 1000);
const header = { alg: 'ES256', kid };
const payload = { iss: team, iat: now, exp: now + days * 86400 };
if (origins.length) payload.origin = origins;

const data = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(payload));
const key = createPrivateKey(readFileSync(p8, 'utf8'));
const sig = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
const token = data + '.' + b64url(sig);

console.log(token);
console.error(`\nExpires ${new Date(payload.exp * 1000).toDateString()}` + (origins.length ? `, works on ${origins.join(', ')}` : ', works on any site') + '.');
console.error('Paste it into Settings on the Playlist Converter page, or into docs/playlist/config.js.');
