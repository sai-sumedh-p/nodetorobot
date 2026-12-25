// "Continue with Google", in the way of OpenID Connect: we send people to Google, and
// Google sends them back with a signed note that says who they are. The account server
// checks the signature. Compared with the usual way through the account server:
//   - Google shows people the address of this site, and not a strange one
//   - there is no secret key that somebody has to keep
//   - our pages load nothing from Google, so Google does not learn who only reads here
// https://developers.google.com/identity/openid-connect/reference
import { CONFIG } from '../../config.js';

const AT = 'https://accounts.google.com/o/oauth2/v2/auth';
const SLOT = 'nodetorobot.google';
/** Where Google sends people back to. The same address has to be in the settings at Google. */
const HERE = '/progress';

const random = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, '');
const fingerprint = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/**
 * Leaves for Google. Two random numbers stay here: "state" comes back unchanged, so that
 * nobody can sign somebody in with a link, and the fingerprint of "nonce" comes back inside the
 * signed note, so that a note works only for the browser that asked for it.
 */
export async function toGoogle(from) {
  const mine = { state: random(), nonce: random(), from };
  sessionStorage.setItem(SLOT, JSON.stringify(mine));
  const ask = new URLSearchParams({
    client_id: CONFIG.supabase.google,
    redirect_uri: location.origin + HERE,
    response_type: 'id_token',
    scope: 'openid email', // more is not needed: no name, no picture
    nonce: await fingerprint(mine.nonce),
    state: mine.state,
    prompt: 'select_account', // on a computer that many people use, nobody gets the wrong account
  });
  location.assign(`${AT}?${ask}`);
}

/**
 * What Google has sent back, or null. Takes it out of the address at once, so that it does not
 * stay in the history or in a picture of the screen.
 */
export function fromGoogle() {
  const got = new URLSearchParams(globalThis.location?.hash?.slice(1) || '');
  if (!got.has('state') || !(got.has('id_token') || got.has('error'))) return null;
  history.replaceState(history.state, '', location.pathname);
  let mine = null;
  try {
    mine = JSON.parse(sessionStorage.getItem(SLOT));
    sessionStorage.removeItem(SLOT);
  } catch {
    /* then it does not fit */
  }
  if (!mine || mine.state !== got.get('state')) return { lost: true };
  return { token: got.get('id_token'), nonce: mine.nonce, from: mine.from, error: got.get('error') };
}
