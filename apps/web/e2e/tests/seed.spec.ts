import { api, fieldOf, settled, type DocumentDetail } from '../helpers/api';
import { expect, test } from '../helpers/test';

const seeded = ['doc-invoice-001', 'doc-lease-001', 'doc-report-001'];

test('seeds only version 1 of each sample and verifies its evidence', async () => {
  for (const id of seeded) {
    const document = await api<DocumentDetail>(`/documents/${id}`);
    expect(document.versions.map((version) => version.number)).toEqual([1]);
  }
  const [invoice, lease, market] = await Promise.all(seeded.map((id) => settled(id, 'extracted')));

  expect(invoice.values.filter((field) => field.value !== null)).toHaveLength(5);
  expect(lease.values.filter((field) => field.value !== null)).toHaveLength(5);
  expect(fieldOf(lease, 'term_months').evidence).toContain('\n');
  expect(fieldOf(market, 'vacancy_rate').value).toBe(4.2);
  const income = fieldOf(market, 'median_household_income');
  expect(income.value).toBeNull();
  expect(income.gapReason).toBeTruthy();
});
