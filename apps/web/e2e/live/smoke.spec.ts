import { test } from '@playwright/test';

import { baseURL, upload } from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { reviewAndRevise } from '../helpers/scenarios';

test('a live model verifies the invoice, carries reviews to v2 and keeps v1 read-only', async () => {
  await reviewAndRevise(process.env.REVIEW_ORIGIN ?? baseURL());
});

test('a live stack accepts a multipart upload', async () => {
  await upload(sampleBytes('invoice-001.pdf'), { filename: 'invoice-multipart.pdf' });
});
