import type { Locator, Page } from '@playwright/test';

import { api, baseURL, json, settled, upload, waitForWeb } from '../helpers/api';
import { sampleBytes, samplePath } from '../helpers/fixtures';
import { docker, mockMode, sql } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test.afterEach(() => {
  mockMode('normal');
});

function reviewURL(id: string, query = '') {
  return new URL(`/review/${id}${query}`, baseURL()).href;
}

// Counts the page's requests for one document's detail, whatever version they ask for.
function countDetailRequests(page: Page, id: string) {
  const counter = { requests: 0 };
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === `/api/documents/${id}`) {
      counter.requests += 1;
    }
  });
  return counter;
}

// A headless page never hides itself, so the test tells it that it is hidden or shown again.
function setVisibility(page: Page, visibility: 'hidden' | 'visible') {
  return page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }, visibility);
}

// Holds matching requests until the returned function is called.
async function holdRequests(page: Page, url: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    url,
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  return release;
}

async function extractedInvoice(filename: string) {
  const accepted = await upload(sampleBytes('invoice-001.pdf'), { filename });
  await settled(accepted.id, 'extracted');
  return accepted;
}

const approveButton = (field: Locator) =>
  field.getByRole('button', { name: 'Approve', exact: true });

// Alerts in the page content. Next.js's route announcer is also an alert, outside <main>.
const pageAlerts = (page: Page) => page.getByRole('main').getByRole('alert');

test('the review page renders its document title on the server', async () => {
  const response = await fetch(reviewURL('doc-invoice-001'));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toMatch(/<h1[^>]*>Invoice — Meridian Office Supplies<\/h1>/);
  expect(html).toContain('<title>Invoice — Meridian Office Supplies · Document Review</title>');
});

test('unknown documents and pages show a 404 page', { tag: '@browser' }, async ({ page }) => {
  const backLink = page.getByRole('link', { name: 'All documents' });
  for (const id of ['doc-missing-001', 'not%20a%20document']) {
    const response = await page.goto(reviewURL(id));
    expect(response?.status(), id).toBe(404);
    await expect(page.getByRole('heading', { name: 'Document not found' })).toBeVisible();
    await expect(backLink).toHaveAttribute('href', '/');
  }
  const response = await page.goto(new URL('/no-such-page', baseURL()).href);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(backLink).toHaveAttribute('href', '/');
});

test(
  'a page that fails to render shows the error page and recovers',
  { tag: '@browser' },
  async ({ page }) => {
    // A detail the page can't render: its fields aren't a list.
    const detail = '**/api/documents/doc-invoice-001';
    const progress = { pending: 0, approved: 0, corrected: 0, carriedOver: 0 };
    const version = { id: 'broken', number: 1, status: 'extracted', failure: null, progress };
    await page.route(detail, (route) =>
      route.fulfill({
        json: {
          title: 'Broken',
          status: 'extracted',
          versions: [],
          currentVersion: version,
          selectedVersion: { ...version, values: null },
        },
      }),
    );
    await page.goto(reviewURL('doc-invoice-001'));
    await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();

    await page.unroute(detail);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('article')).toHaveCount(5);
  },
);

test(
  'missing OpenAI configuration appears in the upload dialog on submit',
  { tag: '@browser' },
  async ({ page }) => {
    process.env.E2E_EXTRACTION_CONFIGURED = '0';
    try {
      docker('up', '-d', '--no-deps', 'web');
      await waitForWeb();
      const before = sql('SELECT count(*) FROM "UploadDocument"');
      for (const { url, title } of [
        { url: baseURL(), title: 'Upload PDF' },
        { url: reviewURL('doc-invoice-001'), title: 'Upload revision' },
      ]) {
        await page.goto(url);
        await page.getByRole('button', { name: title }).click();
        const dialog = page.getByRole('dialog', { name: title });
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await dialog.getByLabel('PDF file').setInputFiles(samplePath('invoice-001.pdf'));
        await dialog.getByRole('button', { name: title }).click();
        await expect(dialog.getByRole('alert')).toContainText('Set OPENAI_API_KEY');
        await expect(dialog).toBeVisible();
      }

      const rejected = await api<{ error: string }>(
        '/api/upload-intents',
        json({ type: 'invoice', filename: 'blocked.pdf' }),
        503,
      );
      expect(rejected.error).toContain('Set OPENAI_API_KEY');
      await upload(sampleBytes('invoice-001.pdf'), { status: 503 });
      await api('/documents/doc-invoice-001/retry', json({}), 503);
      expect(sql('SELECT count(*) FROM "UploadDocument"')).toBe(before);
    } finally {
      delete process.env.E2E_EXTRACTION_CONFIGURED;
      docker('up', '-d', '--no-deps', 'web');
      await waitForWeb();
    }
  },
);

test(
  'shows loading placeholders until the list, review and PDF are ready',
  { tag: '@browser' },
  async ({ page }) => {
    const releaseList = await holdRequests(page, '**/api/documents');
    await page.goto(baseURL());
    try {
      await expect(page.getByText('Loading documents…', { exact: true })).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
    } finally {
      releaseList();
    }
    await expect(page.getByRole('table', { name: 'Uploaded documents' })).toBeVisible();

    const releaseDetail = await holdRequests(page, '**/api/documents/doc-invoice-001');
    const releasePdf = await holdRequests(page, '**/api/documents/doc-invoice-001/pdf?**');
    await page.goto(reviewURL('doc-invoice-001'));
    const pdf = page.getByRole('region', { name: 'Source PDF' });
    try {
      await expect(page.getByText('Loading document…', { exact: true })).toBeVisible();
      await expect(pdf).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(0);
      releaseDetail();
      await expect(pdf.getByText('Loading source PDF…', { exact: true })).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(5);
    } finally {
      releaseDetail();
      releasePdf();
    }
    await expect(pdf.getByText('Loading source PDF…', { exact: true })).toHaveCount(0);
  },
);

test('moves between document pages using cursors', { tag: '@browser' }, async ({ page }) => {
  await page.route(/\/api\/documents(?:\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('limit', '1');
    await route.continue({ url: url.href });
  });
  await page.goto(baseURL());
  const rows = page.getByRole('table', { name: 'Uploaded documents' }).locator('tbody tr');
  await expect(rows).toHaveCount(1);
  const link = rows.first().getByRole('link');
  const first = (await link.getAttribute('href')) ?? '';
  expect(first).toMatch(/^\/review\//);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(link).not.toHaveAttribute('href', first);
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(link).toHaveAttribute('href', first);
});

test(
  'home discovers an external upload and shows its document through extraction',
  { tag: '@browser' },
  async ({ page }) => {
    mockMode('slow');
    await page.goto(baseURL());
    await setVisibility(page, 'visible');
    const table = page.getByRole('table', { name: 'Uploaded documents' });
    await expect(table).toBeVisible();
    const filename = `browser-elsewhere-${Date.now()}.pdf`;
    const accepted = await upload(sampleBytes('invoice-001.pdf'), { filename });
    const row = table.getByRole('row').filter({ hasText: filename });
    await page.reload();
    await expect(row.getByRole('cell', { name: 'Processing' })).toBeVisible({ timeout: 6500 });
    await expect(row).toHaveCount(1);
    await settled(accepted.id, 'extracted', 20);
    await expect(row).toContainText('Extracted', { timeout: 6500 });
    await upload(sampleBytes('invoice-001.v2.pdf'), {
      path: `/documents/${accepted.id}/versions`,
    });
    await page.reload();
    await expect(row.getByRole('cell', { name: 'v2', exact: true })).toBeVisible();
    await expect(row.getByRole('cell', { name: 'Processing' })).toBeVisible();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Extracted', { timeout: 20000 });
    await row.getByRole('cell', { name: 'Extracted' }).click({ force: true });
    await expect(page).toHaveURL(new URL(`/review/${accepted.id}`, baseURL()).href);
  },
);

test(
  'the review page stops polling once extraction finishes',
  { tag: '@browser' },
  async ({ page }) => {
    mockMode('brief');
    const accepted = await upload(sampleBytes('invoice-001.pdf'), {
      filename: `browser-polling-${Date.now()}.pdf`,
    });
    const detail = countDetailRequests(page, accepted.id);
    await page.goto(reviewURL(accepted.id));
    await page.getByText(/^(Queued|Extracting)$/).waitFor();
    await page.getByText('Extracted', { exact: true }).waitFor();
    expect(detail.requests).toBeGreaterThan(1);
    const whenExtracted = detail.requests;
    await page.waitForTimeout(6000);
    expect(detail.requests).toBe(whenExtracted);
  },
);

test(
  'a hidden tab pauses polling and refetches when shown again',
  { tag: '@browser' },
  async ({ page }) => {
    // A slow model keeps the extraction running while the tab is hidden.
    mockMode('slow');
    const accepted = await upload(sampleBytes('invoice-001.pdf'), {
      filename: `browser-hidden-${Date.now()}.pdf`,
    });
    const detail = countDetailRequests(page, accepted.id);
    await page.goto(reviewURL(accepted.id));
    await page.getByText(/^(Queued|Extracting)$/).waitFor();
    await expect.poll(() => detail.requests).toBeGreaterThan(1);
    await setVisibility(page, 'hidden');
    const whenHidden = detail.requests;
    await page.waitForTimeout(4500);
    expect(detail.requests).toBe(whenHidden);
    await setVisibility(page, 'visible');
    await expect.poll(() => detail.requests, { timeout: 1500 }).toBeGreaterThan(whenHidden);
  },
);

test(
  'the selected version stays in the URL across a reload',
  { tag: '@browser' },
  async ({ page }) => {
    const first = await extractedInvoice(`browser-versions-${Date.now()}.pdf`);
    await upload(sampleBytes('invoice-001.v2.pdf'), { path: `/documents/${first.id}/versions` });
    await settled(first.id, 'extracted');
    await page.goto(reviewURL(first.id));
    await page.getByTitle('Source PDF version 2').waitFor();

    const releaseVersion = await holdRequests(
      page,
      `**/api/documents/${first.id}?version=${first.currentVersion.id}`,
    );
    await page.getByRole('combobox', { name: 'Version' }).click();
    await page.getByRole('option', { name: 'Version 1', exact: true }).click();
    try {
      await expect(page.getByText('Loading version…', { exact: true })).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(0);
    } finally {
      releaseVersion();
    }
    await page.getByTitle('Source PDF version 1').waitFor();
    await expect(page).toHaveURL(reviewURL(first.id, `?version=${first.currentVersion.id}`));
    await page.reload();
    await page.getByText(/Version 1 is read-only/).waitFor();
    await page.getByTitle('Source PDF version 1').waitFor();

    // An accepted revision clears the choice, so the new current version shows.
    await page.getByRole('button', { name: 'Upload revision' }).click();
    const dialog = page.getByRole('dialog', { name: 'Upload revision' });
    await dialog.getByLabel('PDF file').setInputFiles(samplePath('invoice-001.v2.pdf'));
    await dialog.getByRole('button', { name: 'Upload revision' }).click();
    await page.getByTitle('Source PDF version 3').waitFor();
    await expect(page).toHaveURL(reviewURL(first.id));
  },
);

test(
  'a field card saves on its own and shows its own failure',
  { tag: '@browser' },
  async ({ page }) => {
    const accepted = await extractedInvoice(`browser-card-${Date.now()}.pdf`);
    await page.goto(reviewURL(accepted.id));
    const fields = page.getByRole('article');
    await expect(fields).toHaveCount(5);
    const vendor = fields.filter({ hasText: 'Vendor Name' });
    const total = fields.filter({ hasText: 'Total Amount' });

    // A failed save shows in its own card, not in the page banner.
    await page.route(
      '**/api/values/*/review',
      (route) =>
        route.fulfill({ status: 500, json: { error: 'The request could not be processed.' } }),
      { times: 1 },
    );
    await approveButton(vendor).click();
    await expect(vendor.getByRole('alert')).toHaveText('The request could not be processed.');
    await expect(pageAlerts(page)).toHaveCount(1);

    // While one card saves, the others stay usable, and several corrections can be open.
    const releaseSave = await holdRequests(page, '**/api/values/*/review');
    await approveButton(vendor).click();
    await expect(vendor.getByRole('button', { name: 'Approving…' })).toBeDisabled();
    await expect(vendor.getByRole('alert')).toHaveCount(0);
    await expect(approveButton(total)).toBeEnabled();
    await total.getByRole('button', { name: 'Correct' }).click();
    await fields.filter({ hasText: 'Due Date' }).getByRole('button', { name: 'Correct' }).click();
    await expect(page.getByLabel('Corrected value')).toHaveCount(2);

    // After the save, the card waits for the refetched document instead of updating optimistically.
    const releaseDetail = await holdRequests(page, `**/api/documents/${accepted.id}`);
    const saved = page.waitForResponse('**/api/values/*/review');
    const refetch = page.waitForRequest(`**/api/documents/${accepted.id}`);
    releaseSave();
    expect((await saved).status()).toBe(200);
    await refetch;
    await expect(vendor.getByRole('button', { name: 'Approving…' })).toBeDisabled();
    await expect(vendor.getByText('Pending', { exact: true })).toBeVisible();
    releaseDetail();
    await vendor.getByText(/^approved$/i).waitFor();
  },
);

test(
  'the review page recovers on its own after a failed load',
  { tag: '@browser' },
  async ({ page }) => {
    // A server failure is shown, then retried every few seconds until the document loads.
    await page.route(
      '**/api/documents/doc-invoice-001',
      (route) => route.fulfill({ status: 503, json: { error: 'The service is unavailable.' } }),
      { times: 1 },
    );
    await page.goto(reviewURL('doc-invoice-001'));
    await expect(pageAlerts(page)).toHaveText('The service is unavailable.');
    await expect(page.getByRole('article')).toHaveCount(5);
    await expect(pageAlerts(page)).toHaveCount(0);

    // A client error, such as a malformed version in the URL, is shown once and not retried.
    const detail = countDetailRequests(page, 'doc-invoice-001');
    await page.goto(reviewURL('doc-invoice-001', '?version=not-a-version'));
    await expect(pageAlerts(page)).toHaveText('Invalid version ID.');
    await page.waitForTimeout(5000);
    expect(detail.requests).toBe(1);
  },
);

test(
  'a reviewer uploads, reviews, revises and reads history in the browser',
  { tag: '@browser' },
  async ({ page }) => {
    // A short model delay keeps the queued and extracting states visible.
    mockMode('brief');
    const reviewRequests: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (
        pathname.startsWith('/review/') ||
        (pathname.startsWith('/api/documents/') && pathname !== '/api/documents/processing')
      ) {
        reviewRequests.push(pathname);
      }
    });
    await page.goto(baseURL());
    const table = page.getByRole('table', { name: 'Uploaded documents' });
    await expect(
      table.getByRole('cell', { name: 'In review · 5 pending', exact: true }).first(),
    ).toBeVisible();
    await table.getByRole('link').first().hover();
    await page.waitForLoadState('networkidle');
    expect(reviewRequests).toEqual([]);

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
    await expect(rejected.getByRole('alert')).toHaveText('The file has no PDF header.');

    const dialog = page.getByRole('dialog', { name: 'Upload PDF' });
    await dialog.getByRole('combobox', { name: 'Document type' }).click();
    await page.getByRole('option', { name: 'Lease', exact: true }).click();
    await dialog.getByRole('combobox').filter({ hasText: 'Lease' }).waitFor();
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Invoice', exact: true }).click();
    const filename = `browser-walkthrough-${Date.now()}.pdf`;
    await dialog.getByLabel('PDF file').setInputFiles({
      name: filename,
      mimeType: 'application/pdf',
      buffer: sampleBytes('invoice-001.pdf'),
    });
    await dialog.getByText(filename, { exact: true }).waitFor();
    // The browser sends the PDF straight to the bucket, with the method its upload intent names.
    const transferred = page.waitForResponse(
      (response) =>
        new URL(response.url()).port === process.env.E2E_BUCKET_PORT &&
        response.request().method() !== 'OPTIONS',
    );
    const posted = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/documents' &&
        response.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Upload PDF' }).click();
    expect((await transferred).ok()).toBe(true);
    expect((await posted).status()).toBe(202);
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new URL('/', baseURL()).href);
    const uploadedRow = table.getByRole('row').filter({ hasText: filename });
    await expect(uploadedRow.getByRole('cell', { name: 'Processing' })).toBeVisible();
    const extractedCell = uploadedRow.getByRole('cell', { name: 'Extracted' });
    await expect(extractedCell).toBeVisible({ timeout: 15000 });
    await extractedCell.click({ force: true });
    await page.waitForURL('**/review/*');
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
    const marketReport = table.getByRole('link', { name: /Market report excerpt/i });
    const nextPage = page.getByRole('button', { name: 'Next' });
    while (!(await marketReport.isVisible())) {
      const firstLink = table.getByRole('link').first();
      const firstHref = (await firstLink.getAttribute('href')) ?? '';
      await expect(nextPage).toBeEnabled({ timeout: 5000 });
      await nextPage.click();
      await expect(firstLink).not.toHaveAttribute('href', firstHref);
    }
    await marketReport.click();
    const gap = page.getByRole('article').filter({ hasText: 'Median Household Income' });
    await gap.getByText('Gap', { exact: true }).waitFor();
    await gap.getByText('Field omitted by the deterministic test model.').waitFor();
  },
);
