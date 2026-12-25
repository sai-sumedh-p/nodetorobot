// "Report a problem": takes a report from a visitor and keeps it for the owner of the site.
//
//   POST { text, facts, page, answer }     answers with { number }
//
// It has to be open to everybody, so it does not ask for a token. What protects it: it answers only to
// our own pages, one network can send a few reports in an hour, and nobody but the owner can read them
// (see the part "Report a problem" in supabase/schema.sql).

const URL_ = Deno.env.get('SUPABASE_URL')!;
const HOMES = [
  /^https:\/\/nodetorobot\.github\.io$/,
  /^https:\/\/learn\.nodetorobot\.workers\.dev$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];
const LIMITS = [8, 150]; // for one network, and for everybody, in one hour

/** The secret key of the project. Supabase gives it to every function. */
function secret(): string {
  try {
    const all = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const one = all.default ?? Object.values(all)[0];
    if (typeof one === 'string' && one) return one;
  } catch {
    /* an older project: see the next line */
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
const KEY = secret();

async function ask(name: string, body: unknown) {
  const headers: Record<string, string> = { apikey: KEY, 'content-type': 'application/json' };
  if (KEY.startsWith('ey')) headers.authorization = `Bearer ${KEY}`; // only the old keys are tokens
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${name} answered ${r.status}`);
  return await r.json();
}

/** A keyed hash of the network address: enough to count, useless to anybody else. It is kept for a day. */
async function visitor(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const h = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(ip));
  return [...new Uint8Array(h)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}
const text = (x: unknown, n: number) =>
  // deno-lint-ignore no-control-regex
  typeof x === 'string'
    ? x
        .replace(/[\x00-\x08\x0b-\x1f]/g, '')
        .trim()
        .slice(0, n)
    : '';

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  const home = HOMES.some((h) => h.test(origin));
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    vary: 'origin',
    ...(home && {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': 'content-type, apikey',
      'access-control-allow-methods': 'POST',
      'access-control-max-age': '86400',
    }),
  };
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST' || !home) return say(403, { message: 'This address belongs to NodeToRobot.' });
  try {
    const raw = await req.text();
    if (raw.length > 40000) return say(413, { message: 'This is too long. Please send a shorter text.' });
    let x: Record<string, unknown>;
    try {
      x = JSON.parse(raw);
    } catch {
      return say(400, { message: 'This is not a report.' });
    }
    const words = text(x.text, 4000);
    if (words.length < 3) return say(400, { message: 'Please write in a few words what is wrong.' });
    const free = await ask('account_knock', {
      p_who: await visitor(req),
      p_what: 'report',
      p_each: LIMITS[0],
      p_all: LIMITS[1],
    });
    if (free !== true)
      return say(429, { message: 'Too many reports in the last hour. Please send it a little later.' });
    const number = await ask('report_keep', {
      p_page: text(x.page, 300),
      p_text: words,
      p_answer: text(x.answer, 200),
      p_facts: text(x.facts, 9000),
    });
    return say(200, { number });
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'unknown fault');
    return say(500, { message: 'The report could not be kept. Please try again in a few minutes.' });
  }
});
