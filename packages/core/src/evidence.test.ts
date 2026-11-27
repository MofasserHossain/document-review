import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateFields } from './evidence.ts';

await test('accepts exact multiline quotes and produces one gap for a missing or fabricated field', () => {
  const fields = [
    { field: 'rent', type: 'money' },
    { field: 'deposit', type: 'money' },
    { field: 'income', type: 'money' },
  ] as const;
  const quote = 'Monthly rent:\n$2,350.00';
  const [rent, deposit, income] = validateFields(
    fields,
    [
      { field: 'rent', value: '2350.00', evidence: quote },
      { field: 'deposit', value: '1', evidence: 'Deposit: $1' },
    ],
    quote,
  );
  assert.deepEqual(rent, { field: 'rent', value: '2350.00', evidence: quote, gapReason: null });
  assert.equal(deposit.value, null);
  assert.match(deposit.gapReason!, /verbatim/);
  assert.equal(income.value, null);
  assert.match(income.gapReason!, /did not return/);
});

await test('rejects impossible dates and duplicate model results', () => {
  const fields = [{ field: 'due', type: 'date' }] as const;
  assert.equal(
    validateFields(fields, [{ field: 'due', value: '2025-02-30', evidence: 'quote' }], 'quote')[0]
      .value,
    null,
  );
  const row = { field: 'due', value: '2025-02-28', evidence: 'quote' };
  assert.match(validateFields(fields, [row, row], 'quote')[0].gapReason!, /multiple/);
});

await test('accepts a quote that differs from the PDF text only in whitespace and stores the source passage', () => {
  const text =
    'The initial term shall be twenty-four (24)\nmonths, commencing on March 1, 2025.\n' +
    '                    Total Due:      $5,230.29\n';
  const [term, total] = validateFields(
    [
      { field: 'term_months', type: 'number' },
      { field: 'total_amount', type: 'money' },
    ],
    [
      { field: 'term_months', value: 24, evidence: 'twenty-four (24) months' },
      { field: 'total_amount', value: '5230.29', evidence: ' Total Due: $5,230.29 ' },
    ],
    text,
  );
  assert.equal(term.evidence, 'twenty-four (24)\nmonths');
  assert.equal(total.evidence, 'Total Due:      $5,230.29');
  assert.ok(text.includes(term.evidence!) && text.includes(total.evidence!));
});

await test('stores a money amount returned as a JSON number as its decimal string', () => {
  const text = 'Average asking rent for a one-bedroom unit reached $1,985 per month,';
  const [rent] = validateFields(
    [{ field: 'average_rent_1br', type: 'money' }],
    [{ field: 'average_rent_1br', value: 1985, evidence: text }],
    text,
  );
  assert.equal(rent.value, '1985');
  assert.equal(rent.evidence, text);
});

await test('rejects a quote that changes any character other than whitespace', () => {
  const text = 'Harborview Residential LP ("Landlord") and Dana Okafor ("Tenant").';
  const [tenant] = validateFields(
    [{ field: 'tenant_name', type: 'string' }],
    [{ field: 'tenant_name', value: 'Dana Okafor', evidence: 'Dana Okafor (\\"Tenant\\")' }],
    text,
  );
  assert.equal(tenant.value, null);
  assert.match(tenant.gapReason ?? '', /verbatim/);
});

await test('matches a later-page quote and rejects a quote that erases the page boundary', () => {
  const definitions = [{ field: 'total_amount', type: 'money' }] as const;
  const text = 'Continued on page 2\n\fTotal Due: $565.00\n\f';
  const field = { field: 'total_amount', value: '565.00', evidence: 'Total Due: $565.00' };
  const [verified] = validateFields(definitions, [field], text);
  assert.equal(verified.evidence, field.evidence);
  const [gap] = validateFields(
    definitions,
    [{ ...field, evidence: 'Continued on page 2\nTotal Due: $565.00' }],
    text,
  );
  assert.match(gap.gapReason ?? '', /verbatim/);
  const [spanning] = validateFields(
    definitions,
    [{ ...field, evidence: 'Continued on page 2\n\fTotal Due: $565.00' }],
    text,
  );
  assert.equal(spanning.evidence, 'Continued on page 2\n\fTotal Due: $565.00');
});
