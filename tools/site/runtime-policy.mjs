import { CONFIG } from '../../site/config.js';
import { runtimeRoot } from '../../site/js/core/runtime.js';

// Accept only the selected runtime directories, leaving worker-src and all other rules intact.
export function runtimePolicy(text, config = CONFIG) {
  const base = runtimeRoot(config);
  if (!base) return text;
  const paths = ['pyodide', 'clang', 'mujoco']
    .map((name) => new URL('vendor/' + name + '/', base).href)
    .join(' ');
  return text.replace(/(script-src|connect-src) 'self'/g, (_, rule) => rule + " 'self' " + paths);
}
