// node tests/account.mjs   Accounts against a small stand-in for Supabase:
// two devices, two people, expired keys, no connection. Every device is a
// process of its own, with a pretend browser around the real code.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

if (process.argv[2] === 'device') {
  await device(JSON.parse(process.argv[3]));
  process.exit(0);
}

// ---- the server ----
const users = new Map();
const rows = new Map();
const sessions = new Map();
const refresh = new Map();
const secrets = new Map();
const grants = [];
let down = false;
let n = 0;
const uid = (mail) => {
  if (!users.has(mail))
    users.set(mail, {
      id: `00000000-0000-4000-8000-${String(users.size + 1).padStart(12, '0')}`,
      aud: 'authenticated',
      role: 'authenticated',
      email: mail,
      user_metadata: {},
      app_metadata: {},
      created_at: new Date().toISOString(),
    });
  return users.get(mail);
};
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
const session = (user, life = 3600) => {
  const exp = Math.floor(Date.now() / 1000) + life;
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, n: ++n })}.sig`;
  const refresh_token = `r${++n}`;
  sessions.set(access_token, { user, exp });
  refresh.set(refresh_token, user);
  return { access_token, token_type: 'bearer', expires_in: life, expires_at: exp, refresh_token, user };
};
const server = createServer(async (req, res) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers':
      '*, authorization, apikey, content-type, prefer, x-client-info, accept-profile, content-profile, x-supabase-api-version',
    'access-control-allow-methods': '*',
  };
  const send = (code, x) => {
    res.writeHead(code, { ...cors, 'content-type': 'application/json' });
    res.end(x === undefined ? '' : JSON.stringify(x));
  };
  if (req.method === 'OPTIONS') {
    send(204);
    return;
  }
  if (down) {
    req.socket.destroy();
    return;
  }
  let body = '';
  for await (const c of req) body += c;
  const u = new URL(req.url, 'http://x');
  const d = body ? JSON.parse(body) : {};
  const who = sessions.get((req.headers.authorization || '').replace('Bearer ', ''));
  const me = who && who.exp > Date.now() / 1000 ? who.user : null;
  if (req.headers.apikey !== 'sb_publishable_test') {
    send(401, { message: 'No API key found in request' });
    return;
  }
  if (u.pathname === '/functions/v1/account') {
    const mail = `${d.name.toLowerCase()}@users.nodetorobot.invalid`;
    if (d.do === 'join') {
      if (users.has(mail)) {
        send(409, { code: 'name_taken', message: 'This name is already taken.' });
        return;
      }
      uid(mail).user_metadata = { user_name: d.name };
      secrets.set(mail, { password: d.password, key: `KEY-${++n}` });
    } else {
      const own = secrets.get(mail);
      if (own?.key !== d.key) {
        send(400, { code: 'key_wrong', message: 'The name and the rescue key do not belong together.' });
        return;
      }
      secrets.set(mail, { password: d.password, key: `KEY-${++n}` });
    }
    send(200, { name: d.name, key: secrets.get(mail).key });
    return;
  }
  if (u.pathname === '/auth/v1/token') {
    const g = u.searchParams.get('grant_type');
    grants.push(g);
    if (g === 'refresh_token') {
      const user = refresh.get(d.refresh_token);
      refresh.delete(d.refresh_token);
      if (!user || !users.has(user.email)) {
        send(400, {
          error_code: 'refresh_token_not_found',
          msg: 'Invalid Refresh Token: Refresh Token Not Found',
        });
        return;
      }
      send(200, session(user));
      return;
    }
    if (g === 'password') {
      const user = users.get(d.email);
      if (!user || secrets.get(d.email)?.password !== d.password)
        send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      else send(200, session(user));
      return;
    }
    // The note of Google. Real ones are signed, here only the contents are checked.
    if (g === 'id_token') {
      const note = JSON.parse(Buffer.from(d.id_token.split('.')[1], 'base64url'));
      const print = createHash('sha256')
        .update(d.nonce || '')
        .digest('hex');
      if (note.aud !== 'our-client')
        send(400, { error_code: 'bad', msg: 'Unacceptable audience in id_token' });
      else if (note.nonce !== print) send(400, { error_code: 'bad', msg: 'Nonces mismatch' });
      else send(200, session(uid(note.email)));
      return;
    }
    if (g === 'pkce') {
      const [, challenge, mail] = d.auth_code.split('|');
      if (
        createHash('sha256')
          .update(d.code_verifier || '')
          .digest('base64url') !== challenge
      ) {
        send(400, {
          error_code: 'bad_code_verifier',
          msg: 'code challenge does not match previously saved code verifier',
        });
        return;
      }
      const user = uid(mail);
      user.user_metadata = { user_name: mail.split('@')[0] };
      send(200, session(user));
      return;
    }
  }
  if (u.pathname === '/auth/v1/logout') {
    send(204);
    return;
  }
  if (u.pathname === '/auth/v1/user') {
    send(me ? 200 : 403, me || { msg: 'invalid' });
    return;
  }
  if (!me) {
    send(401, { code: 'PGRST301', message: 'JWT expired' });
    return;
  }
  if (u.pathname === '/rest/v1/progress' && req.method === 'GET') {
    const r = rows.get(me.id);
    send(200, r ? [{ data: r }] : []);
    return;
  }
  if (u.pathname === '/rest/v1/progress' && req.method === 'POST') {
    if (d.user_id !== me.id) {
      send(403, { code: '42501', message: 'new row violates row-level security policy' });
      return;
    }
    rows.set(me.id, d.data);
    send(201);
    return;
  }
  if (u.pathname === '/rest/v1/rpc/delete_me') {
    rows.delete(me.id);
    users.delete(me.email);
    send(204);
    return;
  }
  send(404, { message: `no ${u.pathname}` });
});
await new Promise((r) => {
  server.listen(0, '127.0.0.1', r);
});
const url = `http://127.0.0.1:${server.address().port}`;
if (process.argv[2] === 'serve') {
  console.log(url);
  setInterval(() => {}, 1e6);
  process.on('SIGTERM', () => process.exit(0));
  await new Promise(() => {});
}

// ---- a device: does what the script says, and tells how it ended ----
async function device({ url: at, box, search = '', path = '/', hash = '', tab = {}, script }) {
  const store = (m) => ({
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => {
      m[k] = String(v);
    },
    removeItem: (k) => {
      delete m[k];
    },
  });
  const local = { ...box };
  globalThis.localStorage = store(local);
  const session = { ...tab };
  globalThis.sessionStorage = store(session);
  const gone = [];
  const loc = {
    origin: 'https://learn.example',
    pathname: path,
    hash,
    search,
    get href() {
      return `${this.origin}${this.pathname}${this.search}${this.hash}`;
    },
    assign: (x) => gone.push(x),
    replace: (x) => gone.push(x),
  };
  globalThis.location = loc;
  globalThis.window = globalThis;
  globalThis.document = { hidden: false, visibilityState: 'visible', addEventListener() {} };
  const went = [];
  globalThis.dispatchEvent = (e) => went.push(e.detail);
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  globalThis.history = {
    state: null,
    replaceState: (a, b, x) => {
      const v = new URL(x, loc.href);
      loc.pathname = v.pathname;
      loc.search = v.search;
      loc.hash = v.hash;
    },
  };
  const { CONFIG } = await import('../site/config.js');
  Object.assign(CONFIG.supabase, {
    url: at,
    key: 'sb_publishable_test',
    github: true,
    google: 'our-client',
    names: true,
  });
  const S = await import('../site/js/core/store.js');
  const A = await import('../site/js/core/account.js');
  const { account } = A;
  const out = { errors: [] };
  const wait = (ok, ms = 6000) =>
    new Promise((r) => {
      const t0 = Date.now();
      const t = setInterval(() => {
        if (ok() || Date.now() - t0 > ms) {
          clearInterval(t);
          r(ok());
        }
      }, 20);
    });
  for (const [what, ...a] of script) {
    try {
      if (what === 'finish') S.store.finish(a[0], { clean: !!a[1], ms: a[2] || 1000, xp: 100 });
      else if (what === 'trial') S.store.trial(...a);
      else if (what === 'files') S.store.saveFiles(a[0], { at: 0, files: { '/home/kit/x.py': a[1] } });
      else if (what === 'start') {
        out.remembered = A.remembered();
        await account.start();
        await wait(() => account.synced || account.error, a[0] || 3000);
      } else if (what === 'join' || what === 'enter' || what === 'rescue') {
        if (what !== 'enter') {
          out.key = await account[what](...a);
          if (!out.key || account.user) throw Error('Expected a rescue key before sign-in');
        }
        await account.enter(a[0], what === 'rescue' ? a[2] : a[1]);
        await wait(() => account.synced || account.error);
      } else if (what === 'oauth') await account.signIn(a[0]);
      else if (what === 'sync') {
        await account.sync();
      } else if (what === 'out') await account.signOut({ forget: !!a[0] });
      else if (what === 'remove') await account.remove();
      else if (what === 'sleep')
        await new Promise((r) => {
          setTimeout(r, a[0]);
        });
    } catch (e) {
      out.errors.push(`${what}: ${A.words(e)}`);
    }
  }
  console.log(
    JSON.stringify({
      ...out,
      user: account.user,
      error: account.error,
      synced: !!account.synced,
      gone,
      went,
      came: A.justCame(),
      tab: session,
      href: loc.href,
      box: local,
      data: S.store.data,
      xp: S.store.data.xp,
    }),
  );
}
const run = (o) =>
  new Promise((yes, no) => {
    const p = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), 'device', JSON.stringify({ url, box: {}, ...o })],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let t = '';
    let e = '';
    p.stdout.on('data', (x) => {
      t += x;
    });
    p.stderr.on('data', (x) => {
      e += x;
    });
    p.on('close', () => {
      try {
        yes(JSON.parse(t.trim().split('\n').at(-1)));
      } catch {
        no(new Error(`a device said: ${t.slice(-400)}${e.slice(-900)}`));
      }
    });
  });
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `  (${typeof more === 'string' ? more : JSON.stringify(more)})` : ''}`,
  );
};
const addressOf = (who) => (who.includes('@') ? who : `${who.toLowerCase()}@users.nodetorobot.invalid`);
const row = (who) => rows.get(users.get(addressOf(who))?.id);
const levels = (d) => Object.keys(d.done).sort().join(' ');

// ---- the story ----
const A = 'Ada';
const B = 'bo';
let one = await run({
  script: [
    ['finish', 'l1', true, 900],
    ['trial', 'race', 50, 'silver', true],
    ['files', 'sandbox', 'print("ada")'],
    ['enter', A, 'wrong-password'],
  ],
});
check('a wrong password is explained', /do not match/.test(one.errors[0] || ''), one);
check('and nobody is signed in', !one.user);
one = await run({
  box: one.box,
  script: [['join', A, 'first-password']],
});
check('makes an account with a user name', one.user?.name === A && one.synced && !one.errors.length, one);
const [oldKey, taken] = [one.key, await run({ script: [['join', 'ADA', 'x-password']] })];
check('a name exists only once', /already taken/.test(taken.errors[0] || '') && !taken.user, taken);
const lostKey = await run({ script: [['rescue', A, 'KEY-0', 'good-password']] });
check('a wrong rescue key is refused', /do not belong together/.test(lostKey.errors[0] || ''), lostKey);
const saved = await run({ script: [['rescue', A, oldKey, 'good-password']] });
check('the rescue key sets a new password', saved.user?.name === A && saved.key !== oldKey, saved);
const before = await run({ script: [['enter', A, 'first-password']] });
check('and the old password is gone', !before.user && before.errors.length === 1, before);
check(
  'the progress is on the server',
  levels(row(A) || { done: {} }) === 'l1' && row(A).best.race.medal === 'silver',
  row(A),
);
check('but no files', !JSON.stringify(row(A)).includes('print('));
const two = await run({
  script: [
    ['finish', 'l1', false, 700],
    ['finish', 'l2', true],
    ['trial', 'race', 41, 'gold', true],
    ['trial', 'chaos', 90, 'silver', false],
    ['enter', A, 'good-password'],
  ],
});
check(
  'a second device brings both together',
  levels(two.data) === 'l1 l2' &&
    two.data.done.l1.clean &&
    two.data.done.l1.ms === 700 &&
    two.data.best.race.medal === 'gold',
  two.data,
);
check('the points are counted once', two.xp === 150 + 150 + 200 + 140, two.xp);
one = await run({ box: one.box, script: [['start']] });
check('the first device remembers the person', one.remembered && one.user?.name === A, one);
check('and gets the new progress', levels(one.data) === 'l1 l2' && one.data.best.race.score === 41, one.data);
one = await run({ box: one.box, script: [['start'], ['finish', 'a1', true], ['sleep', 4600]] });
check('new progress is sent by itself', levels(row(A)) === 'a1 l1 l2', levels(row(A)));
let bo = await run({
  box: one.box,
  script: [['start'], ['out'], ['join', B, 'good-password']],
});
check(
  'another person on the same computer starts with the own progress',
  bo.user?.name === B && levels(bo.data) === '' && bo.xp === 0 && !bo.data.files.sandbox,
  bo.data,
);
check('and nothing gets mixed on the server', levels(row(B)) === '' && levels(row(A)) === 'a1 l1 l2');
bo = await run({
  box: bo.box,
  script: [['start'], ['finish', 'b1', false], ['out'], ['enter', A, 'good-password']],
});
check(
  'the first person comes back and finds everything, files included',
  bo.user?.name === A &&
    levels(bo.data) === 'a1 l1 l2' &&
    /ada/.test(bo.data.files.sandbox?.files['/home/kit/x.py'] || ''),
  bo.data,
);
check("the second person's progress was saved at sign-out", levels(row(B)) === 'b1', levels(row(B)));
// Begin with a genuinely expired session. A replacement has its normal lifetime,
// so a slow test machine cannot expire it between refresh and the progress write.
const expired = session(users.get(addressOf(B)), -1);
const grantsBefore = grants.length;
const short = await run({
  box: { 'nodetorobot.auth': JSON.stringify(expired) },
  script: [['start'], ['finish', 'b2', true], ['sync']],
});
check(
  'an expired key is renewed',
  short.synced &&
    !short.errors.length &&
    grants.slice(grantsBefore).includes('refresh_token') &&
    JSON.parse(short.box['nodetorobot.auth']).expires_at > Date.now() / 1000 &&
    levels(row(B)) === 'b1 b2',
  short,
);
down = true;
const off = await run({ box: one.box, script: [['start', 1200], ['finish', 'a2', true], ['sync']] });
down = false;
check(
  'without a connection the progress stays here, and the message is kind',
  levels(off.data).includes('a2') && /does not answer/.test(`${off.error} ${off.errors}`),
  off,
);
const back = await run({ box: off.box, script: [['start']] });
check('and is sent when the connection is back', levels(row(A)).includes('a2') && !back.error, back);
const go = await run({
  script: [
    ['finish', 'c1', true],
    ['oauth', 'github'],
  ],
});
const to = new URL(go.gone[0] || 'http://none/');
check(
  'sign-in with GitHub goes to the right place',
  to.pathname === '/auth/v1/authorize' &&
    to.searchParams.get('provider') === 'github' &&
    to.searchParams.get('redirect_to') === 'https://learn.example/' &&
    to.searchParams.get('code_challenge')?.length > 40,
  go.gone,
);

// ---- Google ----
const note = (x) => `h.${Buffer.from(JSON.stringify({ aud: 'our-client', ...x })).toString('base64url')}.s`;
const out = await run({
  path: '/levels/3-1-start-your-first-nodes',
  script: [
    ['finish', 'a3', true],
    ['oauth', 'google'],
  ],
});
const ask = new URL(out.gone[0] || 'http://none/');
const q = Object.fromEntries(ask.searchParams);
check(
  'sign-in with Google goes to Google, and asks for no more than the address',
  ask.host === 'accounts.google.com' &&
    q.response_type === 'id_token' &&
    q.client_id === 'our-client' &&
    q.redirect_uri === 'https://learn.example/progress' &&
    q.scope === 'openid email' &&
    /^[0-9a-f]{64}$/.test(q.nonce) &&
    q.state.length > 30,
  out.gone,
);
const homecoming = (more, tab = out.tab) =>
  run({
    box: out.box,
    tab,
    path: '/progress',
    hash: `#${new URLSearchParams({ state: q.state, ...more })}`,
    script: [['start', 1500]],
  });
const gina = await homecoming({ id_token: note({ email: 'gina@example.com', nonce: q.nonce }) });
check(
  'coming back from Google signs in, with the progress from here',
  gina.remembered && gina.user?.name === 'gina' && levels(row('gina@example.com')) === 'a3' && !gina.error,
  gina,
);
check('the note is gone from the address', gina.href === 'https://learn.example/progress', gina.href);
check(
  'and the page is the one from before',
  gina.went[0] === '/levels/3-1-start-your-first-nodes' && gina.came === 'Google',
  [gina.went, gina.came],
);
check('the next time, the window knows the way', gina.box['nodetorobot.way'] === 'Google', gina.box);
const stolen = await homecoming({ id_token: note({ email: 'gina@example.com', nonce: 'of-somebody-else' }) });
check('a note for another browser is refused', !stolen.user && /did not work/.test(stolen.error), stolen);
const pushed = await homecoming({ id_token: note({ email: 'eve@example.com', nonce: q.nonce }), state: 'x' });
check(
  'nobody can sign somebody in with a link',
  !pushed.user && /does not remember/.test(pushed.error) && !users.has('eve@example.com'),
  pushed,
);
const cold = await homecoming({ id_token: note({ email: 'gina@example.com', nonce: q.nonce }) }, {});
check('without the memory of this browser it does not work', !cold.user && !!cold.error, cold);
const no = await homecoming({ error: 'access_denied' });
check(
  'who changes their mind is back where they were, without a complaint',
  !no.user && !no.error && no.went[0] === '/levels/3-1-start-your-first-nodes',
  no,
);
const home = await run({
  box: go.box,
  search: `?code=${encodeURIComponent(`x|${to.searchParams.get('code_challenge')}|cy@example.com`)}`,
  script: [['start']],
});
check(
  'and comes back signed in, with a clean address',
  home.remembered && home.user?.name === 'cy' && home.synced && !/code=/.test(home.href),
  home,
);
check('with the progress from before', levels(row('cy@example.com')) === 'c1');
const lost = await run({ search: '?code=stolen', script: [['start', 800]] });
check('a foreign link does nothing', !lost.remembered && !lost.user, lost);
const del = await run({ box: home.box, script: [['start'], ['remove']] });
check('the account can be deleted', !users.has('cy@example.com') && !del.user && !del.errors.length, del);
check('the progress in the browser stays', levels(del.data) === 'c1');
const forget = await run({ box: back.box, script: [['start'], ['out', true]] });
check(
  'signing out on a shared computer leaves nothing',
  levels(forget.data) === '' &&
    !Object.keys(forget.box).some((k) => /auth/.test(k)) &&
    levels(row(A)).includes('a2'),
  forget.box,
);
console.log(bad ? `${bad} problems` : 'Accounts work');
server.closeAllConnections?.();
server.close();
process.exit(bad ? 1 : 0);
