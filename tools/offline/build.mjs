// Set the same configuration before rendering pages and bundling the browser code.
import { CONFIG } from '../../site/config.js';
Object.assign(CONFIG, { offline: true, counter: '', runtimeBase: '', classes: false, supabase: null });
await import('../build.mjs');
