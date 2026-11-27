import { baseURL } from '../helpers/api';
import { samplePath } from '../helpers/fixtures';
import { mockMode } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test.afterEach(() => {
  mockMode('normal');
});

test(
  'a reviewer uploads, reviews, revises and reads history in the browser',
  { tag: '@browser' },
  async ({ page }) => {
    // A short model delay keeps the queued and extracting states visible.
    mockMode('brief');
    await page.goto(baseURL());
    await page.getByRole('table', { name: 'Uploaded documents' }).waitFor();

    await page.getByRole('button', { name: 'Upload PDF' }).click();
    const rejected = page.getByRole('dialog', { name: 'Upload PDF' });
    await rejected.getByRole('button', { name: 'Upload PDF' }).click();
    await expect(rejected.getByRole('alert')).toHaveText('Choose a PDF file.');
    await rejected.getByLabel('PDF file').setInputFiles({
      name: 'browser-not-a-pdf.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not a pdf'),
    });
    await rejected.getByRole('button', { name: 'Upload PDF' }).click();
    const failedCard = page
      .getByRole('list', { name: 'Uploads' })
      .getByRole('listitem')
      .filter({ hasText: 'browser-not-a-pdf.pdf' });
    await expect(failedCard).toContainText('Upload failed: The file has no PDF header.');
    await failedCard.getByRole('button', { name: 'Dismiss' }).click();
    await expect(failedCard).toHaveCount(0);

    await page.getByRole('button', { name: 'Upload PDF' }).click();
    const dialog = page.getByRole('dialog', { name: 'Upload PDF' });
    await dialog.getByRole('combobox', { name: 'Document type' }).click();
    await page.getByRole('option', { name: 'Lease', exact: true }).click();
    await dialog.getByRole('combobox').filter({ hasText: 'Lease' }).waitFor();
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Invoice', exact: true }).click();
    await dialog.getByLabel('PDF file').setInputFiles(samplePath('invoice-001.pdf'));
    await dialog.getByText('invoice-001.pdf', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Upload PDF' }).click();
    await page.waitForURL('**/review/*');
    await page.getByText(/^(Queued|Extracting)$/).waitFor();
    await page.getByText('In review · 5 pending', { exact: true }).waitFor();
    await page.getByTitle('Source PDF version 1').waitFor();

    const fields = page.getByRole('article');
    await expect(fields).toHaveCount(5);
    // The correction form checks the value against the field's type before sending it.
    const total = fields.filter({ hasText: 'Total Amount' });
    await total.getByRole('button', { name: 'Correct' }).click();
    const amount = total.getByLabel('Corrected value');
    await expect(amount).toHaveAttribute('inputmode', 'decimal');
    await amount.fill('about two thousand');
    await total.getByRole('button', { name: 'Save correction' }).click();
    await expect(total.getByRole('alert')).toHaveText('Enter an amount such as 1985.00.');
    await total.getByRole('button', { name: 'Cancel' }).click();
    const issueDate = fields.filter({ hasText: 'Issue Date' });
    await issueDate.getByRole('button', { name: 'Correct' }).click();
    await expect(issueDate.getByLabel('Corrected value')).toHaveAttribute('type', 'date');
    await issueDate.getByRole('button', { name: 'Cancel' }).click();
    const vendor = fields.filter({ hasText: 'Vendor Name' });
    await vendor.getByRole('button', { name: 'Correct' }).click();
    await vendor.getByLabel('Corrected value').fill('Meridian Office Supplies LLC');
    await vendor.getByLabel('Note (optional)').fill('Verified vendor');
    await vendor.getByRole('button', { name: 'Save correction' }).click();
    await vendor.getByText('Corrected to Meridian Office Supplies LLC').waitFor();
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    // Leave the corrected vendor alone and approve the other four fields one at a time.
    while ((await approve.count()) > 1) {
      const field = fields.filter({ has: approve }).first();
      const heading = await field.getByRole('heading').textContent();
      await field.getByRole('button', { name: 'Approve', exact: true }).click();
      await fields
        .filter({ has: page.getByRole('heading', { name: heading ?? '', exact: true }) })
        .getByText(/^approved$/i)
        .waitFor();
    }

    await page.getByRole('button', { name: 'Upload revision' }).click();
    const revision = page.getByRole('dialog', { name: 'Upload revision' });
    await revision.getByLabel('PDF file').setInputFiles(samplePath('invoice-001.v2.pdf'));
    await revision.getByRole('button', { name: 'Upload revision' }).click();
    await expect(page.getByText('3 carried over', { exact: false })).toContainText('2 pending');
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
    await expect(page.getByRole('button', { name: /^(Approve|Correct)$/ })).toHaveCount(0);

    await page.getByRole('link', { name: 'All documents' }).click();
    await page.getByRole('table', { name: 'Uploaded documents' }).waitFor();
    await page.getByRole('link', { name: /Market report excerpt/i }).click();
    const gap = page.getByRole('article').filter({ hasText: 'Median Household Income' });
    await gap.getByText('Gap', { exact: true }).waitFor();
    await gap.getByText('Field omitted by the deterministic test model.').waitFor();
  },
);
