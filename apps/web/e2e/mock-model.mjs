import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';

let mode = 'normal';

const fixtureFields = {
  tenant_name: [/Residential LP \("Landlord"\) and (Dana Okafor) \("Tenant"\)/, (text) => text],
  monthly_rent: [/monthly rent of \$([\d,.]+)/, (text) => text.replaceAll(',', '')],
  security_deposit: [
    /sum of \$([\d,.]+) as a security deposit/,
    (text) => text.replaceAll(',', ''),
  ],
  lease_start: [/commencing on March 1, 2025/, () => '2025-03-01'],
  term_months: [/twenty-four \(24\)\nmonths/, () => 24],
  report_quarter: [/Reporting Period: (Q3 2025)/, (text) => text],
  market_area: [/Market Area: (Eastport-Harborview Submarket)/, (text) => text],
  vacancy_rate: [/overall vacancy rate declined to (4.2)%/, Number],
  average_rent_1br: [
    /Average asking rent for a one-bedroom unit reached \$([\d,]+)/,
    (text) => text.replaceAll(',', ''),
  ],
  year_over_year_rent_growth: [/year-over-year increase of (3.8)%/, Number],
  invoice_number: [/Invoice Number:\s*(\S+)/, (text) => text],
  issue_date: [/Issue Date:\s*(\d{4}-\d{2}-\d{2})/, (text) => text],
  due_date: [/Due Date:\s*(\d{4}-\d{2}-\d{2})/, (text) => text],
  vendor_name: [/^MERIDIAN OFFICE SUPPLIES LLC/m, (text) => text],
  total_amount: [/Total Due:\s*\$([\d,.]+)/, (text) => text.replaceAll(',', '')],
};

// Quotes a live model may pick for an unchanged field in a later version: the bare value, or the
// value with the lines around it.
const rewordedQuotes = {
  invoice_number: (match) => match[1],
  issue_date: (match) => match[1],
  vendor_name: (match, text) =>
    text.match(/^MERIDIAN OFFICE SUPPLIES LLC\n.+\n.+/m)?.[0] ?? match[0],
};

createServer(async (request, response) => {
  response.setHeader('Content-Type', 'application/json');
  try {
    if (request.method === 'POST' && request.url?.startsWith('/test-mode/')) {
      mode = request.url.slice('/test-mode/'.length);
      response.end('{}');
      return;
    }
    const requestMode = mode;
    if (requestMode === 'error') {
      response.statusCode = 503;
      response.end(JSON.stringify({ error: { message: 'Injected provider outage' } }));
      return;
    }
    const chunks = [];
    for await (const chunk of request) {
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString());
    // The prompt is a JSON header line followed by the raw document text in a tagged block.
    const content = input.messages[1].content;
    const [header] = content.split('\n', 1);
    const { requestedFields } = JSON.parse(header);
    const open = '\n<document_text>\n';
    const documentText = content.slice(
      content.indexOf(open) + open.length,
      content.lastIndexOf('\n</document_text>'),
    );
    const fields = requestedFields.map(({ field }) => {
      const rule = fixtureFields[field];
      const match = rule && documentText.match(rule[0]);
      return match
        ? {
            field,
            value: rule[1](match[1] ?? match[0]),
            evidence:
              requestMode === 'invented-quote' && field === 'due_date'
                ? 'Invented due date evidence'
                : requestMode === 'reworded-quotes' && rewordedQuotes[field]
                  ? rewordedQuotes[field](match, documentText)
                  : match[0],
            gapReason: null,
          }
        : {
            field,
            value: null,
            evidence: null,
            gapReason: 'Field omitted by the deterministic test model.',
          };
    });
    // slow outlasts the API helper's timeout; brief keeps extraction states visible in the browser.
    const delays = { slow: 12000, brief: 2500 };
    await setTimeout(delays[requestMode] ?? Number(process.env.MOCK_MODEL_DELAY_MS ?? 0));
    response.end(
      JSON.stringify({
        id: 'local-test-completion',
        model: input.model,
        created: 0,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify({ fields }) },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      }),
    );
  } catch {
    response.statusCode = 400;
    response.end(JSON.stringify({ error: 'Invalid test model request.' }));
  }
}).listen(8080, '0.0.0.0');
