// Accounts are optional. They exist only if this copy of the site has a
// Supabase project in config.js. Then progress is kept there, too, and two
// devices end up with the same. Files stay in the browser.
import { CONFIG } from '../../config.js';
import { store } from './store.js';
import { clean, stable } from './merge.js';
import { go } from './go.js';

const S = CONFIG.supabase || {};
const SLOT = 'nodetorobot.auth';
const BACK = 'nodetorobot.back';
export const available = /^https?:\/\/[^/]+$/.test(S.url || '') && !!S.key;
export const ways = {
  providers: (S.providers || []).filter((p) => ['google', 'github'].includes(p)),
  names: !!S.names,
};
// People with a user name have no email address. Supabase wants one, so the
// server makes it of the name. ".invalid" never exists: no mail can go there.
const addressOf = (name) => `${name.trim().toLowerCase()}@users.nodetorobot.invalid`;
// Is somebody signed in, or just coming back from the sign-in page?
export const remembered = () => {
  if (!available) return false;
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
let again = false;
const listeners = new Set();
export const account = {
  user: null,
  synced: null,
  error: null,
  working: false,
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
    await account.start();
    try {
      sessionStorage.setItem(BACK, location.pathname + location.hash);
    } catch {
      /* then it goes to the progress page */
    }
    check(await auth.signInWithOAuth({ provider, options: { redirectTo: here() } }));
  },
  // Makes an account with a user name. Returns the rescue key, which nobody can
  // look up later: with it, a forgotten password can be replaced.
  async join(name, password) {
    const { key } = await server({ do: 'join', name, password });
    await account.enter(name, password);
    return key;
  },
  async enter(name, password) {
    await account.start();
    check(await auth.signInWithPassword({ email: addressOf(name), password }));
  },
  async rescue(name, key, password) {
    const fresh = await server({ do: 'rescue', name, key, password });
    await account.enter(name, password);
    return fresh.key;
  },
  async signOut({ forget = false } = {}) {
    clearTimeout(timer);
    if (!forget) await sync().catch(() => {});
    await auth.signOut({ scope: 'local' });
    tell({ user: null, synced: null, error: null });
    if (forget) store.reset();
  },
  // Deletes the account and everything that is kept with it on the server.
  async remove() {
    clearTimeout(timer);
    check(await db.rpc('delete_me'));
    await auth.signOut({ scope: 'local' }).catch(() => {});
    store.take({}, { owner: null });
    tell({ user: null, synced: null, error: null });
  },
  sync: () => sync(),
};
const tell = (x) => {
  Object.assign(account, x);
  listeners.forEach((f) => f(account));
};
// Where Google and GitHub send people back to. This address has to be allowed
// in the settings of the account server.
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
    return 'The account server does not answer. Your progress is safe in this browser and will be sent later.';
  if (/rate limit/i.test(t)) return 'Too many tries in a short time. Please wait five minutes and try again.';
  if (/invalid login credentials/i.test(t)) return 'This name and this password do not belong together.';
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
          name: u.user_metadata?.user_name || u.user_metadata?.full_name || u.email || 'you',
          email: u.email || '',
        }
      : null;
    if (user?.id !== account.user?.id) {
      tell({ user, error: null });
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
    go(to);
  }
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
