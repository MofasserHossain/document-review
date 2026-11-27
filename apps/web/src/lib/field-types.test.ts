import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fieldTypeOf } from './field-types.ts';

await test('each field takes its type from the extraction definitions', () => {
  assert.equal(fieldTypeOf('invoice', 'total_amount'), 'money');
  assert.equal(fieldTypeOf('invoice', 'issue_date'), 'date');
  assert.equal(fieldTypeOf('lease', 'term_months'), 'number');
  assert.equal(fieldTypeOf('market_report', 'vacancy_rate'), 'percent');
  assert.equal(fieldTypeOf('market_report', 'market_area'), 'string');
});
