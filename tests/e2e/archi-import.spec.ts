import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/** Original synthetic Archi model (model version 5.0.0) written for EnterArch's tests. */
const ARCHI_FIXTURE = fileURLToPath(new URL('../fixtures/archi/bike-share.archimate', import.meta.url));
const STUDIO = 'http://localhost:5181/';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

/** A deflated zip with the given entries, as Archi writes a model that has images. */
function zip(entries: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const body = deflateRawSync(e.data);
    const name = Buffer.from(e.name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(e.data), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(e.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc32(e.data), 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(e.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    parts.push(head, name, body);
    central.push(cd, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

test('Archi model import: .archimate file through the review dialog, opened in the Modeler', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/projects`);
  await expect(page.locator('input[type=file]')).toHaveAttribute('accept', /\.archimate/);
  await page.locator('input[type=file]').setInputFiles(ARCHI_FIXTURE);
  const dialog = page.getByRole('dialog', { name: 'Import Archi model' });
  await expect(dialog).toContainText('Archi model file (model version 5.0.0)');
  await expect(dialog).toContainText('22 elements, 24 relationships, 2 views');
  await expect(dialog).toContainText('2 need a decision');
  // Sketch and canvas views are listed in the read report, not dropped silently.
  await dialog.getByText(/^Read report: \d+ items/).click();
  await expect(dialog).toContainText('Sketch view “Station ideas” was left out');
  await expect(dialog).toContainText('Canvas view “Rider journey canvas” was left out');
  await expect(dialog.getByRole('status')).toContainText('Destination validation: 0 errors');
  await dialog.getByRole('button', { name: 'Commit import' }).click();

  // The first view opens: seven element shapes (the group, note and view reference are not carried), four connections.
  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.locator('.react-flow__node')).toHaveCount(7);
  await expect(page.locator('.react-flow__edge')).toHaveCount(4);
  await expect(page.locator('.am-rf-node[aria-label^="Trip record,"]')).toBeVisible();
  await page.goto(`${STUDIO}#/projects`);
  await expect(page.getByText(/Imported from bike-share\.archimate \(Archi model file, model version 5\.0\.0, archimate-3\.x\)/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Archi model import reads an archive (.archimate saved with images) and reports the images', async ({ page }) => {
  await page.goto(`${STUDIO}#/projects`);
  const archive = zip([
    { name: 'model.xml', data: readFileSync(ARCHI_FIXTURE) },
    { name: 'images/_station.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
  ]);
  await page.locator('input[type=file]').setInputFiles({ name: 'bike-share-images.archimate', mimeType: 'application/octet-stream', buffer: archive });
  const dialog = page.getByRole('dialog', { name: 'Import Archi model' });
  await expect(dialog).toContainText('Archi model archive (model version 5.0.0)');
  await expect(dialog).toContainText('22 elements, 24 relationships, 2 views');
  await dialog.getByText(/^Read report: \d+ items/).click();
  await expect(dialog).toContainText('The file is an Archi archive with 1 image. Images are not imported.');
  // The original archive stays downloadable unchanged.
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download original file' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('bike-share-images.archimate');
  expect(readFileSync((await file.path())!).equals(archive)).toBe(true);
});
