import { CONFIG } from '../../config.js';
import { asset } from './where.js';

// Only the three runtime directories move. Worker entry points stay on this site.
export function runtimeRoot(config) {
  if (config.offline || !config.runtimeBase) return null;
  const base = new URL(config.runtimeBase);
  const loopback = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    (base.protocol !== 'https:' && !loopback) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.hostname.includes('*') ||
    !/^[A-Za-z0-9_./-]+$/.test(base.pathname)
  )
    throw Error(
      'Use a trusted HTTPS directory for runtimeBase, without credentials, parameters or a fragment.',
    );
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base;
}
export function runtime(path) {
  const local = asset(path);
  const base = local.protocol === 'file:' ? null : runtimeRoot(CONFIG);
  return base ? new URL(path, base) : local;
}
