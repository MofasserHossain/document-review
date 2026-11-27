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
  'missing OpenAI configuration blocks uploads before transfer',
  { tag: '@browser' },
  async ({ page }) => {
    process.env.E2E_EXTRACTION_CONFIGURED = '0';
    try {
      docker('up', '-d', '--no-deps', 'web');
      await waitForWeb();
      const before = sql('SELECT count(*) FROM "UploadDocument"');
      await page.goto(baseURL());
      await expect(page.getByRole('button', { name: 'Upload PDF' })).toBeDisabled();
      await expect(pageAlerts(page)).toContainText('Set OPENAI_API_KEY');
      await page.goto(reviewURL('doc-invoice-001'));
      await expect(page.getByRole('button', { name: 'Upload revision' })).toBeDisabled();
      await expect(pageAlerts(page)).toContainText('docker compose up -d web worker');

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
  'the upload list reports loading and recovers from errors',
  { tag: '@browser' },
  async ({ page }) => {
    let release = () => {};
    const firstResponse = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requests = 0;
    await page.route('**/api/upload-intents', async (route) => {
      requests += 1;
      if (requests === 1) {
        await firstResponse;
        await route.fulfill({ status: 503, json: { error: 'Upload service unavailable.' } });
      } else if (requests === 2) {
        await route.fulfill({
          json: [{ id: 'upload-test', filename: 'pending.pdf', status: 'extracting' }],
        });
      } else if (requests === 3) {
        await route.fulfill({ status: 400, json: { error: 'Could not check uploads.' } });
      } else {
        await route.fulfill({ json: [] });
      }
    });

    await page.goto(baseURL());
    await setVisibility(page, 'visible');
    const loading = page.getByRole('status').filter({ hasText: 'Loading uploads…' });
    try {
      await expect(loading).toBeVisible({ timeout: 5000 });
    } finally {
      release();
    }
    await expect(pageAlerts(page)).toContainText('Upload service unavailable.');
    await expect(loading).toHaveCount(0);

    const uploads = page.getByRole('list', { name: 'Uploads' });
    await expect(uploads.getByText('pending.pdf', { exact: true })).toBeVisible();
    await expect(pageAlerts(page)).toContainText('Could not check uploads.');
    await expect(uploads.getByText('pending.pdf', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Retry loading uploads' }).click();
    await expect(uploads).toHaveCount(0);
    await expect(pageAlerts(page)).toHaveCount(0);
  },
);

test(
  'only the upload list polls until another window’s upload finishes',
  { tag: '@browser' },
  async ({ page }) => {
    mockMode('slow');
    let documentRequests = 0;
    let uploadRequests = 0;
    page.on('request', (request) => {
      if (request.method() !== 'GET') {
        return;
      }
      const path = new URL(request.url()).pathname;
      if (path === '/api/documents') {
        documentRequests += 1;
      }
      if (path === '/api/upload-intents') {
        uploadRequests += 1;
      }
    });
    const filename = `browser-elsewhere-${Date.now()}.pdf`;
    const intent = await api<{ uploadId: string; url: string }>(
      '/api/upload-intents',
      json({ type: 'invoice', filename }),
      201,
    );
    await page.goto(baseURL());
    await setVisibility(page, 'visible');
    const card = page
      .getByRole('list', { name: 'Uploads' })
      .getByRole('listitem')
      .filter({ hasText: filename });
    await expect(card.getByRole('status', { name: 'Processing' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Uploaded documents' })).toBeVisible();
    const initialDocumentRequests = documentRequests;
    const initialUploadRequests = uploadRequests;

    // The other window finishes the transfer and finalizes the upload.
    const put = await fetch(intent.url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: new Uint8Array(sampleBytes('invoice-001.pdf')),
    });
    expect(put.ok, await put.text()).toBe(true);
    const accepted = await api<{ id: string }>(
      '/documents',
      json({ uploadId: intent.uploadId }),
      202,
    );
    await expect
      .poll(() => uploadRequests, { timeout: 6500 })
      .toBeGreaterThan(initialUploadRequests);
    const link = page.getByRole('link', { name: filename, exact: true });
    await expect(link).toHaveCount(0);
    expect(documentRequests).toBe(initialDocumentRequests);

    // Even a full reload keeps an actively extracting upload out of the documents table.
    await page.reload();
    await setVisibility(page, 'visible');
    await expect(card.getByRole('status', { name: 'Processing' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Uploaded documents' })).toBeVisible();
    await expect(link).toHaveCount(0);
    const reloadedDocumentRequests = documentRequests;
    await settled(accepted.id, 'extracted', 20);
    await expect(link).toBeVisible();
    await expect(page.getByRole('list', { name: 'Uploads' })).toHaveCount(0);
    expect(documentRequests).toBe(reloadedDocumentRequests + 1);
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

    await page.getByRole('combobox', { name: 'Version' }).click();
    await page.getByRole('option', { name: 'Version 1', exact: true }).click();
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
    await expect(approveButton(vendor)).toBeDisabled();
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
    await expect(approveButton(vendor)).toBeDisabled();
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
      if (pathname.startsWith('/review/') || pathname.startsWith('/api/documents/')) {
        reviewRequests.push(pathname);
      }
    });
    await page.goto(baseURL());
    const table = page.getByRole('table', { name: 'Uploaded documents' });
    await expect(
      table.getByRole('cell', { name: 'In review · 5 pending', exact: true }).first(),
    ).toBeVisible();
    await table.getByRole('link', { name: /Meridian Office Supplies/ }).hover();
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
    const filename = `browser-walkthrough-${Date.now()}.pdf`;
    await dialog.getByLabel('PDF file').setInputFiles({
      name: filename,
      mimeType: 'application/pdf',
      buffer: sampleBytes('invoice-001.pdf'),
    });
    await dialog.getByText(filename, { exact: true }).waitFor();
    let failedUploadRefresh = false;
    await page.route('**/api/upload-intents', async (route) => {
      if (failedUploadRefresh || route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      failedUploadRefresh = true;
      await route.fulfill({
        status: 503,
        json: { error: 'Upload status temporarily unavailable.' },
      });
    });
    await dialog.getByRole('button', { name: 'Upload PDF' }).click();
    const activeCard = page
      .getByRole('list', { name: 'Uploads' })
      .getByRole('listitem')
      .filter({ hasText: filename });
    const link = page.getByRole('link', { name: filename, exact: true });
    await expect(pageAlerts(page)).toContainText('Upload status temporarily unavailable.');
    await expect(activeCard.getByRole('status', { name: 'Processing' })).toBeVisible();
    await expect(link).toHaveCount(0);
    await expect(link).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('list', { name: 'Uploads' })).toHaveCount(0);
    await expect(page).toHaveURL(new URL('/', baseURL()).href);
    await table
      .getByRole('row')
      .filter({ has: link })
      .getByRole('cell', { name: 'Extracted' })
      .click({ force: true });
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
    await page.getByRole('link', { name: /Market report excerpt/i }).click();
    const gap = page.getByRole('article').filter({ hasText: 'Median Household Income' });
    await gap.getByText('Gap', { exact: true }).waitFor();
    await gap.getByText('Field omitted by the deterministic test model.').waitFor();
  },
);
