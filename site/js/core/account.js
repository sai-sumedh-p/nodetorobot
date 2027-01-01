// Accounts are optional. They exist only if this copy of the site has a
// Supabase project in config.js. Then progress is kept there, too, and two
// devices end up with the same. Files stay in the browser.
import { CONFIG } from '../../config.js';
import { store } from './store.js';
import { clean, stable } from './merge.js';
import { go } from './go.js';
import { fromGoogle, toGoogle } from './google.js';
import { nameAt } from './routes.js';

const S = CONFIG.supabase || {};
const SLOT = 'nodetorobot.auth';
const BACK = 'nodetorobot.back';
const CAME = 'nodetorobot.came';
export const available = /^https?:\/\/[^/]+$/.test(S.url || '') && !!S.key;
export const ways = {
  providers: [S.google && 'google', S.github && 'github'].filter(Boolean),
  names: !!S.names,
};
// People with a user name have no email address. Supabase wants one, so the
// server makes it of the name. ".invalid" never exists: no mail can go there.
const addressOf = (name) => `${name.trim().toLowerCase()}@users.nodetorobot.invalid`;
/** Somebody is just coming back from Google. */
const answer = fromGoogle();
// Is somebody signed in, or just coming back from the sign-in page?
export const remembered = () => {
  if (!available) return false;
  if (answer) return true;
  try {
    return (
      !!localStorage.getItem(SLOT) ||
      (/[?&](code|error)=/.test(location.search) && !!localStorage.getItem(`${SLOT}-code-verifier`))
    );
  } catch {
    return false;
  }
};

let auth = null;
let db = null;
let starting = null;
let timer = 0;
let running = null;
let directory = null;
// Older assignment drafts were keyed by membership alone.
const memberships = new Map();
let again = false;
const listeners = new Set();
export const account = {
  user: null,
  classMember: false,
  synced: null,
  error: null,
  working: false,
  arriving: !!answer, // coming back from Google, and not signed in yet
  on(f) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
  start() {
    return (starting ??= begin().catch((e) => {
      starting = null;
      tell({ error: words(e) });
    }));
  },
  async signIn(provider) {
    const from = location.pathname + location.hash;
    if (provider === 'google') {
      await toGoogle(from);
      return;
    }
    await account.start();
    try {
      sessionStorage.setItem(BACK, from);
    } catch {
      /* then it goes to the progress page */
    }
    check(await auth.signInWithOAuth({ provider, options: { redirectTo: here() } }));
  },
  async classroom(action, args = {}) {
    if (!CONFIG.classes || !account.user) throw Error('Sign in to use classes.');
    if (action !== 'directory') return check(await db.rpc('class_' + action, args));
    const uid = account.user.id;
    if (directory?.uid === uid) return directory.request;
    const request = Promise.resolve(db.rpc('class_directory', {}))
      .then(check)
      .then((data) => {
        if (account.user?.id === uid) {
          const known = memberships.get(uid) || new Set();
          for (const m of data.requests) known.add(m.id);
          memberships.set(uid, known);
          const classMember = data.requests.some((m) => m.state === 'approved');
          if (account.classMember !== classMember) tell({ classMember });
        }
        return data;
      })
      .finally(() => {
        if (directory?.request === request) directory = null;
      });
    directory = { uid, request };
    return request;
  },
  // The key is returned only once. Let the dialog deliver it before calling enter.
  async join(name, password, classLink) {
    const { key } = await server({ do: 'join', name, password, classLink });
    return key;
  },
  async enter(name, password) {
    await account.start();
    check(await auth.signInWithPassword({ email: addressOf(name), password }));
    keepWay('name');
  },
  async rescue(name, key, password) {
    const fresh = await server({ do: 'rescue', name, key, password });
    return fresh.key;
  },
  async signOut({ forget = false } = {}) {
    clearTimeout(timer);
    const owner = account.user?.id;
    if (!forget) await sync().catch(() => {});
    await auth.signOut({ scope: 'local' });
    tell({ user: null, classMember: false, synced: null, error: null });
    if (forget) {
      store.reset();
      clearClassWork(owner);
    }
  },
  // Deletes the account and everything that is kept with it on the server.
  async remove() {
    clearTimeout(timer);
    const owner = account.user?.id;
    check(await db.rpc('delete_me'));
    await auth.signOut({ scope: 'local' }).catch(() => {});
    store.take({}, { owner: null });
    clearClassWork(owner);
    tell({ user: null, classMember: false, synced: null, error: null });
  },
  sync: () => sync(),
  // The reports of visitors. The database gives them only to the owner of the site.
  reports: async () =>
    check(await db.from('reports').select('*').order('id', { ascending: false }).limit(200)),
  tick: async (id, state) => check(await db.from('reports').update({ state }).eq('id', id)),
};
// A second tab has its own sessionStorage. Signal only explicit deletion, never a normal sign-out.
const erase = 'nodetorobot.forget';
function clearClassWork(owner, notify = true) {
  if (!owner) return;
  const queue = 'nodetorobot.class.' + owner + '.';
  const members = memberships.get(owner) || new Set();
  const keys = Object.keys(localStorage);
  for (const key of keys) {
    if (key.startsWith(queue)) members.add(key.slice(queue.length).split(':')[0]);
    if (key.startsWith(queue) || key.startsWith('nodetorobot.draft.' + owner + '.'))
      localStorage.removeItem(key);
  }
  let editing = false;
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith('nodetorobot.session.' + owner + '.')) sessionStorage.removeItem(key);
    if (key !== 'nodetorobot.assignment' && key !== 'nodetorobot.preview') continue;
    try {
      const task = JSON.parse(sessionStorage.getItem(key));
      if (task?.owner !== owner) continue;
      editing = true;
      if (task.data?.mid) members.add(task.data.mid);
    } catch {
      // A broken active task cannot be resumed.
    }
    sessionStorage.removeItem(key);
  }
  for (const key of keys)
    if (key.startsWith('nodetorobot.own.') && members.has(key.split('.')[2])) localStorage.removeItem(key);
  memberships.delete(owner);
  if (!notify && editing && (!account.user || account.user.id === owner)) {
    // Stop the old editor before pagehide can save it again.
    if (account.user) tell({ user: null, classMember: false });
    location.replace('/progress');
  }
  if (notify) {
    localStorage.setItem(erase, owner);
    localStorage.removeItem(erase);
  }
}
if (globalThis.document)
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key === erase && e.newValue) clearClassWork(e.newValue, false);
  });
const tell = (x) => {
  Object.assign(account, x);
  listeners.forEach((f) => f(account));
};
// Where GitHub sends people back to. This address has to be allowed in the
// settings of the account server.
const here = () => `${location.origin}/`;
// Asks the function that makes accounts (supabase/functions/account).
async function server(question) {
  const r = await fetch(`${S.url}/functions/v1/account`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: S.key },
    body: JSON.stringify(question),
  });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(answer.message || 'The account server does not answer. Please try again later.');
  return answer;
}
const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};
function words(e) {
  const t = String(e?.message || e);
  if (/failed to fetch|fetch failed|NetworkError|Load failed/i.test(t))
    return 'The account server does not answer. Check your connection. Your progress stays in this browser until it can sync.';
  if (/classes_owner_id_fkey/.test(t))
    return 'You still own classes. Delete them or wait for expiry and cleanup before deleting your account.';
  if (e?.status === 429 || /rate limit/i.test(t))
    return 'Too many tries in a short time. Please wait five minutes and try again.';
  if (/invalid login credentials/i.test(t))
    return 'This name and this password do not match. Check your user name and Caps Lock, then try again.';
  if (/is not enabled|unacceptable audience|nonces? mismatch|bad_jwt|bad id token/i.test(t))
    return 'This way of signing in did not work. Please try again, or use a user name and a password.';
  return t;
}
export { words };

async function begin() {
  const { AuthClient, PostgrestClient } = await import('../../vendor/supabase.js');
  const back = /[?&](code|error)=/.test(location.search);
  auth = new AuthClient({
    url: `${S.url}/auth/v1`,
    headers: { apikey: S.key },
    storageKey: SLOT,
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  });
  db = new PostgrestClient(`${S.url}/rest/v1`, {
    headers: { apikey: S.key },
    fetch: async (u, o = {}) => {
      const { data } = await auth.getSession();
      const h = new Headers(o.headers);
      h.set('Authorization', `Bearer ${data.session?.access_token || S.key}`);
      return fetch(u, { ...o, headers: h });
    },
  });
  // Answers from inside this callback must not wait for the client: it would block itself.
  auth.onAuthStateChange((event, session) => {
    const u = session?.user;
    const user = u
      ? {
          id: u.id,
          name: u.user_metadata?.user_name || u.user_metadata?.full_name || u.email?.split('@')[0] || 'you',
          email: u.email || '',
        }
      : null;
    if (user?.id !== account.user?.id) {
      tell({ user, classMember: false, error: null });
      if (CONFIG.classes && user)
        setTimeout(() => {
          if (account.user?.id === user.id) account.classroom('directory').catch(() => {});
        }, 0);
      if (user) setTimeout(() => sync().catch(() => {}), 0);
    }
  });
  const { error } = await auth.initialize();
  if (back) {
    let to = '#progress';
    try {
      to = sessionStorage.getItem(BACK) || to;
      sessionStorage.removeItem(BACK);
    } catch {
      /* no matter */
    }
    history.replaceState(null, '', here());
    if (!error && account.user) keepWay('GitHub');
    go(to);
  }
  if (answer) await arrive();
  if (error) tell({ error: words(error) });
  store.on(() => {
    if (!account.user || running) return;
    clearTimeout(timer);
    timer = setTimeout(() => sync().catch(() => {}), 4000);
  });
  globalThis.document?.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) {
      clearTimeout(timer);
      timer = 0;
      sync().catch(() => {});
    }
  });
  globalThis.addEventListener?.('online', () => {
    if (account.user) sync().catch(() => {});
  });
}

/** Shows the note of Google to the account server, and goes back to where it began. */
async function arrive() {
  const from = answer.from?.startsWith('/') ? answer.from : '/progress';
  try {
    if (answer.lost)
      throw new Error('This browser does not remember that it began to sign in. Please try it once more.');
    if (answer.error && answer.error !== 'access_denied')
      throw new Error('Google could not sign you in. Please try it once more.');
    // With "access_denied", somebody has changed their mind. That is no error.
    if (!answer.error) {
      check(await auth.signInWithIdToken({ provider: 'google', token: answer.token, nonce: answer.nonce }));
      keepWay('Google');
    }
  } catch (e) {
    tell({ arriving: false, error: words(e) });
    return;
  }
  // The front page, guides and some others have files of their own and must be loaded.
  if (from === '/' || from.startsWith('/#') || nameAt(...from.split('#')) === null) location.replace(from);
  else {
    tell({ arriving: false });
    if (!from.startsWith('/progress')) go(from);
  }
}

// How somebody signed in last time. The next time, the window reminds them of it: who takes
// another way by mistake would stand in front of a new and empty account.
const WAY = 'nodetorobot.way';
function keepWay(way) {
  try {
    localStorage.setItem(WAY, way);
    if (way !== 'name') sessionStorage.setItem(CAME, way);
  } catch {
    /* then without */
  }
}
export const lastWay = () => {
  try {
    return localStorage.getItem(WAY);
  } catch {
    return null;
  }
};
/** 'Google' or 'GitHub', once, right after somebody has come back from there. */
export function justCame() {
  if (!account.user || account.arriving) return null;
  try {
    const way = sessionStorage.getItem(CAME);
    sessionStorage.removeItem(CAME);
    return way;
  } catch {
    return null;
  }
}

// Fetches, merges, and sends back only what is new. Doing it in this order on
// every device means that nobody overwrites anybody.
function sync() {
  if (!account.user) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = once(account.user).finally(() => {
    running = null;
    tell({ working: false });
    if (again && !account.error) timer = setTimeout(() => sync().catch(() => {}), 500);
    again = false;
  });
  return running;
}
async function once(user) {
  tell({ working: true });
  try {
    const row = check(await db.from('progress').select('data').eq('user_id', user.id).maybeSingle());
    if (account.user !== user) return;
    const theirs = row ? clean(row.data) : null;
    const other = store.data.owner && store.data.owner !== user.id;
    const both = other ? store.switchTo(user.id, theirs || {}) : store.take(theirs || {}, { owner: user.id });
    if (!theirs || stable(both) !== stable(theirs))
      check(await db.from('progress').upsert({ user_id: user.id, data: both }, { onConflict: 'user_id' }));
    tell({ synced: Date.now(), error: null });
  } catch (e) {
    tell({ error: words(e) });
    throw e;
  }
}
