import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const original = fileURLToPath(new URL('../fixtures/documents/invoice-001.pdf', import.meta.url));
const revision = fileURLToPath(
  new URL('../fixtures/documents/invoice-001.v2.pdf', import.meta.url),
);

export async function reviewInBrowser(base) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(base);
    await page.getByRole('table', { name: 'Uploaded documents' }).waitFor();

    await page.getByRole('button', { name: 'Upload PDF' }).click();
    const rejected = page.getByRole('dialog', { name: 'Upload PDF' });
    await rejected.getByLabel('PDF file').setInputFiles({
      name: 'not-a-pdf.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not a pdf'),
    });
    await rejected.getByRole('button', { name: 'Upload PDF' }).click();
    const failedCard = page
      .getByRole('list', { name: 'Uploads' })
      .getByRole('listitem')
      .filter({ hasText: 'not-a-pdf.pdf' });
    await failedCard.getByText('Upload failed: The file has no PDF header.').waitFor();
    await failedCard.getByRole('button', { name: 'Dismiss' }).click();
    await failedCard.waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Upload PDF' }).click();
    const upload = page.getByRole('dialog', { name: 'Upload PDF' });
    await upload.getByRole('combobox', { name: 'Document type' }).click();
    await page.getByRole('option', { name: 'Lease', exact: true }).click();
    await upload.getByRole('combobox').filter({ hasText: 'Lease' }).waitFor();
    await upload.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Invoice', exact: true }).click();
    await upload.getByLabel('PDF file').setInputFiles(original);
    await upload.getByText('invoice-001.pdf', { exact: true }).waitFor();
    await upload.getByRole('button', { name: 'Upload PDF' }).click();
    await page.waitForURL('**/review/*');
    await page.getByText(/^(Queued|Extracting)$/).waitFor();
    await page.getByText('In review · 5 pending', { exact: true }).waitFor();
    await page.getByTitle('Source PDF version 1').waitFor();

    const fields = page.getByRole('article');
    assert.equal(await fields.count(), 5);
    const vendor = fields.filter({ hasText: 'Vendor Name' });
    await vendor.getByRole('button', { name: 'Correct' }).click();
    await vendor.getByLabel('Corrected value').fill('Meridian Office Supplies LLC');
    await vendor.getByLabel('Note (optional)').fill('Verified vendor');
    await vendor.getByRole('button', { name: 'Save correction' }).click();
    await vendor.getByText('Corrected to Meridian Office Supplies LLC').waitFor();
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    while ((await approve.count()) > 1) {
      const field = fields.filter({ has: approve }).first();
      const heading = await field.getByRole('heading').textContent();
      await field.getByRole('button', { name: 'Approve', exact: true }).click();
      await fields
        .filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
        .getByText(/^approved$/i)
        .waitFor();
    }

    await page.getByRole('button', { name: 'Upload revision' }).click();
    const update = page.getByRole('dialog', { name: 'Upload revision' });
    await update.getByLabel('PDF file').setInputFiles(revision);
    await update.getByRole('button', { name: 'Upload revision' }).click();
    await page.getByText('3 carried over', { exact: false }).waitFor();
    assert.match(await page.getByText('3 carried over', { exact: false }).innerText(), /2 pending/);
    await page.getByTitle('Source PDF version 2').waitFor();
    await fields
      .filter({ hasText: 'Due Date' })
      .getByText(/Previous \(v1\): 2025-10-14.*approved/i)
      .waitFor();
    await page.getByText('In review · 2 pending', { exact: true }).waitFor();
    for (const name of ['Due Date', 'Total Amount']) {
      const changed = fields.filter({ hasText: name });
      await changed.getByRole('button', { name: 'Approve', exact: true }).click();
      await changed.getByText(/^approved$/i).waitFor();
    }
    await page.getByText('Review complete', { exact: true }).waitFor();
    await page.getByRole('combobox', { name: 'Version' }).click();
    await page.getByRole('option', { name: 'Version 1', exact: true }).click();
    await page.getByTitle('Source PDF version 1').waitFor();
    await page.getByText(/Version 1 is read-only/).waitFor();
    assert.equal(await page.getByRole('button', { name: /^(Approve|Correct)$/ }).count(), 0);
    await page.getByRole('link', { name: 'All documents' }).click();
    await page.getByRole('table', { name: 'Uploaded documents' }).waitFor();
    await page.getByRole('link', { name: /Market report excerpt/i }).click();
    const gap = page.getByRole('article').filter({ hasText: 'Median Household Income' });
    await gap.getByText('Gap', { exact: true }).waitFor();
    await gap.getByText('Field omitted by the deterministic test model.').waitFor();
    console.log(
      'Chromium passed upload cards, extraction states, review, correction, v2 carry-over to Review complete, read-only history, visible gaps, and PDF preview.',
    );
  } finally {
    await browser.close();
  }
}
