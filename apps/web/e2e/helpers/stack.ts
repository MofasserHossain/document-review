import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

export const repoRoot = resolve(__dirname, '../../../..');

function required(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Run the suite through \`pnpm test:e2e\`.`);
  }
  return value;
}

// The isolated Compose project that global setup started for this run.
export function stackEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    MOCK_MODEL_DELAY_MS: '0',
    SEED_FIXTURES: '1',
    REVIEW_IMAGE: required('E2E_IMAGE'),
    REVIEW_WEB_PORT: required('E2E_WEB_PORT'),
    REVIEW_BUCKET_PORT: required('E2E_BUCKET_PORT'),
    // The suite deletes unreferenced PDFs, so it always uses its own emulator, whatever .env says.
    GCS_EMULATOR_ENDPOINT: 'http://bucket:4443',
    GCS_EMULATOR_PUBLIC_ENDPOINT: `http://localhost:${required('E2E_BUCKET_PORT')}`,
    GCS_BUCKET: '',
    GCP_PROJECT_ID: '',
    GCP_SERVICE_ACCOUNT_KEY: '',
  };
}

function compose(args: string[], timeout: number) {
  return execFileSync(
    'docker',
    [
      'compose',
      '--project-directory',
      repoRoot,
      '-p',
      required('E2E_PROJECT'),
      '-f',
      join(repoRoot, 'devservices/compose.yaml'),
      '-f',
      join(repoRoot, 'devservices/compose.test.yaml'),
      ...args,
    ],
    { env: stackEnv(), encoding: 'utf8', timeout },
  );
}

export function docker(...args: string[]) {
  return compose(args, 300_000);
}

// A first build downloads the base image and every dependency, which can take far longer than any
// other command, so it alone gets 30 minutes.
export function buildImage() {
  return compose(['build', 'web'], 1_800_000);
}

export function sql(query: string) {
  return docker(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'review',
    '-d',
    'review',
    '-Atc',
    query,
  ).trim();
}

type MockMode = 'normal' | 'slow' | 'brief' | 'error' | 'invented-quote' | 'reworded-quotes';

// The deterministic model keeps one mode for every request until it is changed again.
export function mockMode(mode: MockMode) {
  docker(
    'exec',
    '-T',
    'mock-model',
    'node',
    '-e',
    `fetch("http://localhost:8080/test-mode/${mode}",{method:"POST"}).then(r=>{if(!r.ok)process.exitCode=1})`,
  );
}

// Removes the project's containers, volumes and image. Set E2E_KEEP=1 to inspect a failed run.
export function teardownStack() {
  const project = process.env.E2E_PROJECT;
  if (!project) {
    return;
  }
  if (process.env.E2E_KEEP === '1') {
    console.log(`Keeping ${project} for inspection.`);
    return;
  }
  docker('down', '--volumes', '--remove-orphans');
  try {
    execFileSync('docker', ['image', 'rm', required('E2E_IMAGE')], { encoding: 'utf8' });
  } catch {
    console.warn(`Could not remove the test image ${process.env.E2E_IMAGE}.`);
  }
}

// Builds a PDF inside the worker container, which has Poppler, and returns its bytes.
export function joinedPdf(files: string[]) {
  const paths = files.map((file) => `/app/fixtures/documents/${file}`).join(' ');
  return Buffer.from(
    docker(
      'exec',
      '-T',
      'worker',
      'sh',
      '-ec',
      `file=$(mktemp); trap 'rm -f "$file"' EXIT; pdfunite ${paths} "$file"; base64 "$file"`,
    ),
    'base64',
  );
}
