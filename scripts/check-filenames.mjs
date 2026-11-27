import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const codeExtension = /\.(?:[cm]?[jt]sx?)$/;
const skippedDirectories = new Set(['node_modules', 'test-results', 'playwright-report']);
const kebabCaseFile = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*)*$/;

async function invalidFiles(directory) {
  const invalid = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!skippedDirectories.has(entry.name)) {
        invalid.push(...(await invalidFiles(path)));
      }
    } else if (entry.isFile() && codeExtension.test(entry.name)) {
      const stem = entry.name.replace(codeExtension, '');
      if (!kebabCaseFile.test(stem)) invalid.push(path);
    }
  }
  return invalid;
}

const sourceRoots = process.argv.slice(2);
const results = await Promise.all(
  (sourceRoots.length
    ? sourceRoots
    : ['apps/web/src', 'apps/web/e2e', 'apps/worker/src', 'packages/core/src', 'scripts']
  ).map(invalidFiles),
);
const invalid = results.flat().sort();
if (invalid.length) {
  console.error('Use lowercase kebab-case source filenames:');
  for (const path of invalid) console.error(`  ${path}`);
  process.exitCode = 1;
}
