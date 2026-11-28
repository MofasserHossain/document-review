import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const {
  values: { seed, mock, help },
} = parseArgs({
  options: {
    seed: { type: 'boolean' },
    mock: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (help) {
  console.log('Usage: pnpm dev [--seed] [--mock]\nStarts Docker Compose on available local ports.');
} else {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const webPort = await availablePort(3000);
  const bucketPort = await availablePort(9000);
  const files = ['-f', 'devservices/compose.yaml', '-f', 'devservices/compose.dev.yaml'];
  if (mock) {
    files.push('-f', 'devservices/compose.test.yaml');
  }
  console.log(
    `Starting http://localhost:${webPort} (bucket: ${bucketPort}, fixtures: ${seed ? 'on' : 'off'}).`,
  );
  const result = spawnSync(
    'docker',
    ['compose', '--project-directory', '.', ...files, 'up', '--build'],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        SEED_FIXTURES: seed ? '1' : '0',
        REVIEW_WEB_PORT: String(webPort),
        REVIEW_BUCKET_PORT: String(bucketPort),
        // The browser uploads to the emulator on the port chosen above.
        GCS_EMULATOR_PUBLIC_ENDPOINT: `http://localhost:${bucketPort}`,
      },
    },
  );
  if (result.error) {
    console.error(result.error.message);
  }
  process.exitCode = result.status ?? (result.signal === 'SIGINT' ? 130 : 1);
}

async function availablePort(firstPort) {
  for (let port = firstPort; port < firstPort + 100; port++) {
    const available = await new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', (error) => {
        if (error.code === 'EADDRINUSE') {
          resolve(false);
        } else {
          reject(error);
        }
      });
      server.listen(port, '127.0.0.1', () =>
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve(true);
          }
        }),
      );
    });
    if (available) {
      return port;
    }
  }
  throw new Error(`No available local port starting at ${firstPort}.`);
}
