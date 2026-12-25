// Large files over a weak line. When a download breaks off or goes quiet, it is
// asked for again, and the reader gets the rest as if nothing had happened.
export const LOST = 'the connection broke off. Check your internet, then try again';
const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const within = (p, ms) => {
  let t;
  return Promise.race([
    p,
    new Promise((_, no) => {
      t = setTimeout(() => no(new Error('no data')), ms);
    }),
  ]).finally(() => clearTimeout(t));
};

// tell(bytes) is called for each piece, lost() when all tries have failed.
export function sturdy(
  get,
  { tries = 6, quiet = 20000, pause = (n) => Math.min(8000, 500 * 2 ** n), tell = null, lost = null } = {},
) {
  return async (url, init) => {
    let bad = 0;
    let stop = null;
    let at = 0;
    let skip = 0;
    let size = 0;
    let reader = null;
    const fail = async (e) => {
      stop?.abort();
      if (++bad >= tries) {
        const x = new Error(LOST);
        lost?.(x);
        throw x;
      }
      await sleep(pause(bad - 1));
    };
    const open = async () => {
      for (;;) {
        stop = new AbortController();
        try {
          const r = await within(get(url, { ...init, signal: stop.signal }), quiet);
          if (r.status >= 500) throw new Error(`answer ${r.status}`);
          return r;
        } catch (e) {
          await fail(e);
        }
      }
    };
    const begin = (r) => {
      size = r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length')) || 0;
      reader = r.body.getReader();
    };
    const first = await open();
    if (!first.ok || !first.body || init?.method === 'HEAD') return first;
    begin(first);
    const body = new ReadableStream({
      async pull(c) {
        for (;;) {
          try {
            const { done, value } = await within(reader.read(), quiet);
            if (done) {
              if (at < size) throw new Error('the file is not complete');
              c.close();
              return;
            }
            // After a new start, the part that arrived before is left out.
            if (skip >= value.length) {
              skip -= value.length;
              continue;
            }
            const v = skip ? value.subarray(skip) : value;
            skip = 0;
            at += v.length;
            tell?.(v.length);
            c.enqueue(v);
            return;
          } catch (e) {
            try {
              await fail(e);
              begin(await open());
              skip = at;
            } catch (x) {
              c.error(x);
              return;
            }
          }
        }
      },
      cancel() {
        stop.abort();
      },
    });
    return new Response(body, { headers: first.headers });
  };
}
