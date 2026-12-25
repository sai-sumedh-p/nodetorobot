// One Python and one C++ compiler for the whole page, however many simulated
// computers are opened one after the other. Both are loaded when first needed.
import { WorkerLink } from '../py/client.js';
import { CppLink } from '../cpp/client.js';
import { asset } from './where.js';

export const python = new WorkerLink(asset('vendor/pyodide/').href);
export const cplusplus = new CppLink();
