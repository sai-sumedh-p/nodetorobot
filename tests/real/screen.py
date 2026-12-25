"""Turns what a program sends to a terminal into what a person reads there."""
import re


def screen(text):
    """What a terminal shows in the end: some programs go back and write over their own lines."""
    rows, r, c = [[]], 0, 0
    for m in re.finditer(r'\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07]*\x07|\x1b.|(.|\n)', text, re.S):
        n = int(re.sub(r'\D', '', (m[1] or '').split(';')[0]) or 0)
        k, ch = m[2], m[3]
        if k == 'A':
            r = max(0, r - (n or 1))
        elif k == 'B':
            r += n or 1
        elif k == 'C':
            c += n or 1
        elif k == 'D':
            c = max(0, c - (n or 1))
        elif k == 'G':
            c = max(0, (n or 1) - 1)
        elif k == 'K':
            rows[r] = [] if n == 2 else rows[r][:c] if n == 0 else [' '] * c + rows[r][c:]
        elif k == 'J':
            rows[r] = rows[r][:c]
            del rows[r + 1:]
        elif ch == '\n':
            r += 1
        elif ch == '\r':
            c = 0
        elif ch == '\b':
            c = max(0, c - 1)
        elif ch and ch >= ' ' or ch == '\t':
            row = rows[r]
            row.extend([' '] * (c + 1 - len(row)))
            row[c] = ch
            c += 1
        while len(rows) <= r:
            rows.append([])
    return '\n'.join(''.join(x) for x in rows)
