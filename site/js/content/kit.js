// Helpers for writing levels.
export const T1 = (c) => ({ t: 1, c });
export const T2 = (c) => ({ t: 2, c });
export const T3 = (c) => ({ t: 3, c });
export const T4 = (c) => ({ t: 4, c });
export const wait = (ms) => ({ wait: ms });
export const stop = (t) => ({ stop: t });
export const keys = (t, k) => ({ t, keys: k });
export const put = (path, text) => ({ put: path, text });
export const edit = (path, from, to) => ({ edit: path, from, to });
export const UP = '\x1b[A';
export const DOWN = '\x1b[B';
export const RIGHT = '\x1b[C';
export const LEFT = '\x1b[D';
export const near = (a, b, d) => Math.abs(a - b) <= d;
export const TWIST = 'geometry_msgs/msg/Twist';
