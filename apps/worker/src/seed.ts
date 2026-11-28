import { readFile } from 'node:fs/promises';

import { db } from '@review/core/db';
import { getStorage } from '@review/core/storage';

const fixtures = new URL('../../../fixtures/', import.meta.url);
type Sample = {
  id: string;
  type: string;
  title: string;
  versions: { version: number; file: string }[];
};
async function seedFixtures() {
  const samples = JSON.parse(
    await readFile(new URL('documents.json', fixtures), 'utf8'),
  ) as Sample[];
  for (const sample of samples) {
    const source = sample.versions.find((version) => version.version === 1);
    if (!source) {
      throw new Error(`Missing version 1 for ${sample.id}.`);
    }
    const key = `fixtures/${sample.id}/1.pdf`;
    const where = { documentId_number: { documentId: sample.id, number: 1 } };
    if (await db.documentVersion.findUnique({ where })) {
      continue;
    }
    await getStorage().savePdf(key, await readFile(new URL(source.file, fixtures)));
    await db.$transaction(async (tx) => {
      await tx.document.upsert({
        where: { id: sample.id },
        update: {},
        create: { id: sample.id, title: sample.title, type: sample.type },
      });
      await tx.documentVersion.upsert({
        where,
        update: {},
        create: {
          documentId: sample.id,
          number: 1,
          filename: source.file.split('/').at(-1)!,
          objectKey: key,
        },
      });
    });
  }
}

try {
  await getStorage().ensureBucket();
  if (process.env.SEED_FIXTURES !== '0') {
    await seedFixtures();
  }
} finally {
  await db.$disconnect();
}
