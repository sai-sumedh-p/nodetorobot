// Shared UI controls for the standalone simulator and class exercises.
export async function benchActions(page) {
  const $ = (s) => page.locator(s);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const file = (name) =>
    $('.file-row')
      .filter({ has: page.getByText(name, { exact: true }) })
      .first();
  const edit = async (text, save = true) => {
    await $('.cm-content').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
    if (save) await page.keyboard.press('Control+s');
  };
  const term = async (line, wait = true) => {
    const tty = $('.term.on .xterm-screen').first();
    await tty.click();
    await page.keyboard.insertText(line);
    await page.keyboard.press('Enter');
    if (wait)
      await page.waitForFunction(
        (cmd) => {
          const t = document.querySelector('.bench').bench.S.ttys[0];
          return t.log.at(-1)?.line === cmd && !t.busy;
        },
        line,
        { timeout: 45000 },
      );
  };
  const read = (path) =>
    page.evaluate((p) => {
      const fs = document.querySelector('.bench').bench.sys.fs;
      const name = fs.abs(p);
      return fs.isFile(name) ? fs.read(name) : null;
    }, path);
  const enterName = async (text) => {
    await dialog.locator('input').fill(text);
    await dialog.locator('button[type=submit]').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  await page.waitForSelector('.bench .term.on .xterm');
  return { $, btn, dialog, file, edit, term, read, enterName };
}
