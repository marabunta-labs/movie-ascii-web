// Relay de YouTube: /api/yt?v=<id> devuelve el MP4 de 360p (itag 18, vídeo+audio) con soporte de Range.
// Vive en el mismo origen que la web, así que el <canvas> puede leer los píxeles sin CORS.
// La URL de googlevideo va ligada a la IP que la pidió, por eso los bytes pasan por aquí.
import { Innertube, UniversalCache, Platform } from 'youtubei.js';
import { Readable } from 'node:stream';

// youtubei.js necesita un intérprete de JS para descifrar las URLs (receta de su documentación).
Platform.shim.eval = async (data, env) => {
  const props = [];
  if (env.n) props.push(`n: exportedVars.nFunction("${env.n}")`);
  if (env.sig) props.push(`sig: exportedVars.sigFunction("${env.sig}")`);
  return new Function(`${data.output}\nreturn { ${props.join(', ')} }`)();
};

let ytPromise;
const getYt = () => (ytPromise ??= Innertube.create({ cache: new UniversalCache(false), generate_session_locally: true }));

const urls = new Map(); // id -> { url, exp } (en memoria, por instancia caliente)
const TTL = 10 * 60 * 1000;
const CLIENTS = ['MWEB', 'WEB', 'ANDROID', 'TV']; // probados otros (embebidos, IOS, VR…): no mejoran el resultado // MWEB es el que más vídeos devuelve con itag 18

async function resolve(id, fresh) {
  const hit = urls.get(id);
  if (!fresh && hit && hit.exp > Date.now()) return hit.url;
  const yt = await getYt();
  let reason = 'No playable format';
  for (const client of CLIENTS) {
    try {
      const info = await yt.getBasicInfo(id, { client });
      const f = info.streaming_data?.formats?.find(x => x.itag === 18);
      if (!f) { reason = info.playability_status?.reason || reason; continue; }
      const url = f.url || (await f.decipher(yt.session.player));
      urls.set(id, { url, exp: Date.now() + TTL });
      return url;
    } catch (e) { reason = e.message || reason; }
  }
  const err = new Error(/not a bot|sign in/i.test(reason) ? 'YouTube is asking this server to sign in (bot check)' : reason);
  err.status = 404; throw err;
}

const fail = (res, status, error) => {
  res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error }));
};

export default async function handler(req, res) {
  if (req.method !== 'GET') return fail(res, 405, 'GET only');
  const id = new URL(req.url, 'http://x').searchParams.get('v') || '';
  if (!/^[\w-]{11}$/.test(id)) return fail(res, 400, 'Invalid video id');
  // Solo desde nuestra propia web (no es un proxy abierto)
  if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return fail(res, 403, 'Forbidden');

  const ac = new AbortController();
  res.on('close', () => ac.abort());
  try {
    let up;
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = await resolve(id, attempt > 0);
      up = await fetch(url, { headers: req.headers.range ? { Range: req.headers.range } : {}, signal: ac.signal });
      if (up.ok) break;
      urls.delete(id);
    }
    if (!up.ok) return fail(res, up.status === 403 ? 502 : up.status, `YouTube refused the request (${up.status})`);
    res.statusCode = up.status;
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = up.headers.get(h); if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'no-store');
    Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    if (!res.headersSent) fail(res, e.status || 502, e.message === 'fetch failed' ? 'YouTube did not respond to this server (bot check)' : String(e.message || e).slice(0, 200));
  }
}
