// Accounts with a user name and a password, and without an email address.
//
//   POST { do: 'join',   name, password, classLink? }  makes an account
//   POST { do: 'rescue', name, password, key }   sets a new password
//
// Both answer with { key }: a rescue key that is shown once. The server keeps
// only its hash. Signing in does not come through here: the browser asks
// Supabase Auth directly, with the address that addressOf() makes of the name.
//
// This function has to be open to people who have no account yet, so it does
// not ask for a token. What protects it are the reservation in class_signup and the separate account_knock recovery limits.

const URL_ = Deno.env.get('SUPABASE_URL')!;
const DOMAIN = 'users.nodetorobot.invalid'; // .invalid never exists, so no mail can ever go there
const HOMES = [
  /^https:\/\/nodetorobot\.github\.io$/,
  /^https:\/\/([a-z0-9-]+\.)?nodetorobot\.pages\.dev$/,
  /^https:\/\/learn\.nodetorobot\.workers\.dev$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];
// Only a limited class link can reserve a class slot. Six-letter join codes have no effect here.
const LINK = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const NAME = /^[a-z][a-z0-9_-]{2,19}$/i;
const TAKEN = new Set(
  'admin administrator root system support help team staff moderator mod official nodetorobot node2robot kit owner security info contact api www mail null undefined anonymous guest test'.split(
    ' ',
  ),
);
const COMMON = new Set(
  'password password1 password123 passw0rd 12345678 123456789 1234567890 11111111 00000000 87654321 qwertyui qwerty123 qwertyuiop asdfghjk asdfghjkl 1q2w3e4r iloveyou sunshine princess football baseball superman welcome1 abcd1234 abc12345 letmein1 robotics ros2ros2 nodetorobot'.split(
    ' ',
  ),
);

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

/** Asks Supabase with the rights of the server. */
async function ask(path: string, method: string, body?: unknown) {
  const headers: Record<string, string> = { apikey: KEY, 'content-type': 'application/json' };
  if (KEY.startsWith('ey')) headers.authorization = `Bearer ${KEY}`; // only the old keys are tokens
  const r = await fetch(`${URL_}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { ok: r.ok, status: r.status, data: text ? JSON.parse(text) : null };
}

const addressOf = (name: string) => `${name.toLowerCase()}@${DOMAIN}`;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const hash = async (text: string) =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/** 80 random bits as four groups of four, without letters that look like digits. */
function newKey(): string {
  const letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x, i) => letters[x % 32] + (i % 4 === 3 && i < 15 ? '-' : '')).join('');
}
const plain = (key: string) => key.toUpperCase().replace(/[^0-9A-Z]/g, '');

/** A keyed hash of the network address: enough to count, useless to anybody else. */
async function visitor(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(ip))).slice(0, 32);
}

class Refused extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

function checkPassword(name: string, password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < 8)
    throw new Refused('password_short', 'The password needs at least 8 characters.');
  if (password.length > 72)
    throw new Refused('password_long', 'The password can have 72 characters at most.');
  const p = password.toLowerCase();
  if (COMMON.has(p) || p === name.toLowerCase() || /^(.)\1+$/.test(p))
    throw new Refused(
      'password_easy',
      'This password is one of the first that somebody would try. Please choose another one.',
    );
}

async function join(name: string, password: unknown, link: unknown, network: string) {
  if (name.includes('@'))
    throw new Refused(
      'name_mail',
      'Please choose a user name, not your email address. We do not want to know it.',
    );
  if (!NAME.test(name))
    throw new Refused(
      'name_form',
      'A user name has 3 to 20 letters, digits, - or _ and begins with a letter.',
    );
  if (TAKEN.has(name.toLowerCase())) throw new Refused('name_taken', 'This name is already taken.', 409);
  checkPassword(name, password);
  if (link !== undefined && (typeof link !== 'string' || !LINK.test(link)))
    throw new Refused(
      'bad_link',
      'Use a signup link from your teacher. A class code is for joining after sign-in.',
    );
  const reservation = await ask('/rest/v1/rpc/class_signup', 'POST', {
    network_tag: network,
    ticket: link ?? null,
  });
  if (!reservation.ok) throw new Error(`class_signup answered ${reservation.status}`);
  if (typeof reservation.data !== 'string' || !LINK.test(reservation.data))
    throw new Refused(
      'too_many',
      link
        ? 'This signup link is closed, full or unavailable. Ask your teacher to check it.'
        : 'This network reached its signup limit. Use a signup link from your teacher or try later.',
      429,
    );
  const r = await ask('/auth/v1/admin/users', 'POST', {
    email: addressOf(name),
    password,
    email_confirm: true,
    user_metadata: { user_name: name },
  });
  if (!r.ok) {
    // Do not release on a timeout or a 5xx. Auth might already have created the account.
    if (link && [400, 409, 422].includes(r.status)) {
      const released = await ask('/rest/v1/rpc/class_release', 'POST', { reservation_id: reservation.data });
      if (!released.ok) throw new Error('Could not release signup reservation');
    }
    if (r.data?.code === 'weak_password' || /password/i.test(r.data?.message || r.data?.msg || ''))
      throw new Refused('password_refused', 'Choose a different password and try again.');
    if (r.status === 409 || r.data?.code === 'email_exists' || /already|exists/i.test(JSON.stringify(r.data)))
      throw new Refused('name_taken', 'This name is already taken.', 409);
    throw new Error(`admin/users answered ${r.status}`);
  }
  const key = newKey();
  const kept = await ask('/rest/v1/rpc/account_keep_key', 'POST', {
    p_user: r.data.id,
    p_hash: await hash(plain(key)),
  });
  if (!kept.ok) throw new Error(`account_keep_key answered ${kept.status}`);
  return { name, key };
}

async function rescue(name: string, password: unknown, key: unknown) {
  if (!NAME.test(name) || typeof key !== 'string' || plain(key).length !== 16)
    throw new Refused('key_wrong', 'The name and the rescue key do not belong together.');
  checkPassword(name, password);
  const r = await ask('/rest/v1/rpc/account_by_key', 'POST', {
    p_email: addressOf(name),
    p_hash: await hash(plain(key)),
  });
  if (!r.ok) throw new Error(`account_by_key answered ${r.status}`);
  if (!r.data) throw new Refused('key_wrong', 'The name and the rescue key do not belong together.');
  const set = await ask(`/auth/v1/admin/users/${r.data}`, 'PUT', { password });
  if (!set.ok) throw new Error(`admin/users answered ${set.status}`);
  const fresh = newKey(); // a key works once
  const kept = await ask('/rest/v1/rpc/account_keep_key', 'POST', {
    p_user: r.data,
    p_hash: await hash(plain(fresh)),
  });
  if (!kept.ok) throw new Error(`account_keep_key answered ${kept.status}`);
  return { name, key: fresh };
}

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
  if (req.method !== 'POST' || !home)
    return say(403, { code: 'not_here', message: 'This address belongs to NodeToRobot.' });
  try {
    const raw = await req.text();
    if (raw.length > 2000) throw new Refused('too_long', 'This is too long.', 413);
    let x: Record<string, unknown>;
    try {
      x = JSON.parse(raw);
    } catch {
      throw new Refused('not_json', 'This is not a question that we understand.');
    }
    if (!x || typeof x !== 'object' || Array.isArray(x))
      throw new Refused('not_json', 'Send one account request at a time.');
    const what = x.do === 'join' || x.do === 'rescue' ? x.do : null;
    if (!what) throw new Refused('unknown', 'This is not a question that we understand.');
    const name = typeof x.name === 'string' ? x.name.trim() : '';
    const network = await visitor(req);
    if (what === 'join') return say(200, await join(name, x.password, x.classLink, network));
    const knock = await ask('/rest/v1/rpc/account_knock', 'POST', {
      p_who: network,
      p_what: what,
      p_each: 12,
      p_all: 200,
    });
    if (!knock.ok) throw new Error(`account_knock answered ${knock.status}`);
    if (knock.data !== true)
      throw new Refused(
        'too_many',
        'Too many tries from this network in the last hour. Please try again later.',
        429,
      );
    return say(200, await rescue(name, x.password, x.key));
  } catch (e) {
    if (e instanceof Refused) return say(e.status, { code: e.code, message: e.message });
    console.error(e instanceof Error ? e.message : 'unknown fault'); // never the question itself: it holds a password
    return say(500, {
      code: 'fault',
      message:
        'The account server has a problem. Your progress is safe in this browser. Please try again in a few minutes.',
    });
  }
});
