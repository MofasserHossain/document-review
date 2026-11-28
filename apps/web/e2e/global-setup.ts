import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:net';

import { waitFor, waitForWeb } from './helpers/api';
import { buildImage, docker, teardownStack } from './helpers/stack';

const seeded = ['doc-invoice-001', 'doc-lease-001', 'doc-report-001'];

async function listen() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return server;
}

function portOf(server: Server) {
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not reserve a local port.');
  }
  return String(address.port);
}

async function seedsExtracted() {
  const statuses = await Promise.all(
    seeded.map(async (id) => {
      const response = await fetch(new URL(`/api/documents/${id}`, process.env.E2E_BASE_URL));
      return response.ok ? ((await response.json()) as { status: string }).status : 'missing';
    }),
  );
  if (statuses.includes('failed')) {
    throw new Error(`A seeded sample failed to extract: ${statuses.join(', ')}.`);
  }
  return statuses.every((status) => status === 'extracted');
}

// Starts a uniquely named Compose project on free ports with the deterministic model, then waits
// for the three seeded samples. Every test shares this stack.
export default async function globalSetup() {
  const project = `review-e2e-${randomBytes(5).toString('hex')}`;
  const servers = [await listen(), await listen()];
  const [web, bucket] = servers.map(portOf);
  await Promise.all(
    servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
  Object.assign(process.env, {
    E2E_PROJECT: project,
    E2E_IMAGE: `local/${project}`,
    E2E_WEB_PORT: web,
    E2E_BUCKET_PORT: bucket,
    E2E_BASE_URL: `http://localhost:${web}`,
  });
  console.log(`Starting the isolated stack ${project} at ${process.env.E2E_BASE_URL}.`);
  console.log('Building the image. A first build downloads every dependency and takes longer.');
  try {
    buildImage();
    docker('up', '-d', '--no-build');
    await waitForWeb();
    await waitFor('the seeded samples to extract', seedsExtracted, 120);
  } catch (error) {
    teardownStack();
    throw error;
  }
}
