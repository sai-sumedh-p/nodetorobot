// Where the files of the site are. In a browser and in its workers, that is the
// address of the site. In Node, where the tests run, it is the folder "site".
const web = globalThis.location?.origin;
const BASE =
  web && web !== 'null' && !globalThis.process?.versions?.node
    ? `${web}/`
    : import.meta.url.replace(/js\/core\/[^/]*$/, '');

/** The address of a file, given from the top folder: asset('vendor/three.js'). */
export const asset = (path) => new URL(path, BASE);
