import { db, Prisma } from '@review/core/db';
import type { validateFields } from '@review/core/evidence';
import { baselineVersion, unchangedEvidence } from '@review/core/reviews';

const leaseMs = 30_000;

export async function claimVersion(versionId: string, attemptId: string, model: string) {
  return await db.$transaction(async (tx) => {
    const result = await tx.documentVersion.updateMany({
      where: { id: versionId, status: 'QUEUED' },
      data: {
        status: 'EXTRACTING',
        failure: null,
        activeAttempt: attemptId,
        leaseUntil: new Date(Date.now() + leaseMs),
      },
    });
    if (!result.count) {
      return null;
    }
    await tx.extractionAttempt.create({ data: { id: attemptId, versionId, model } });
    return tx.documentVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { document: true },
    });
  });
}

export async function renewLease(
  versionId: string,
  attemptId: string,
  controller: AbortController,
) {
  try {
    const renewed = await db.documentVersion.updateMany({
      where: { id: versionId, status: 'EXTRACTING', activeAttempt: attemptId },
      data: { leaseUntil: new Date(Date.now() + leaseMs) },
    });
    if (!renewed.count) {
      controller.abort(new Error('The extraction claim was lost.'));
    }
  } catch (error) {
    console.error('Lease renewal failed', { versionId, attemptId, error });
  }
}

// A stopping worker hands its version back at once instead of leaving it to the lease.
export async function releaseAttempt(versionId: string, attemptId: string) {
  await db.$transaction(async (tx) => {
    const released = await tx.documentVersion.updateMany({
      where: { id: versionId, status: 'EXTRACTING', activeAttempt: attemptId },
      data: { status: 'QUEUED', activeAttempt: null, leaseUntil: null },
    });
    if (released.count) {
      await tx.extractionAttempt.update({
        where: { id: attemptId },
        data: { failure: 'Worker stopped; extraction requeued.', finishedAt: new Date() },
      });
    }
  });
}

export async function publishExtraction(
  claimed: { id: string; documentId: string; number: number },
  attemptId: string,
  text: string,
  values: ReturnType<typeof validateFields>,
) {
  const versionId = claimed.id;
  await db.$transaction(async (tx) => {
    const owned = await tx.documentVersion.updateMany({
      where: {
        id: versionId,
        status: 'EXTRACTING',
        activeAttempt: attemptId,
        leaseUntil: { gt: new Date() },
      },
      data: { parsedText: text, status: 'EXTRACTED', activeAttempt: null, leaseUntil: null },
    });
    if (!owned.count) {
      return;
    }
    const earlier = await tx.documentVersion.findMany({
      where: { documentId: claimed.documentId, number: { lt: claimed.number } },
      select: { id: true, number: true, status: true },
    });
    const baseline = baselineVersion(earlier, claimed.number);
    // The baseline's text lets an unchanged field carry its review even when the model quoted it
    // differently this time.
    const previousVersion = baseline
      ? await tx.documentVersion.findUniqueOrThrow({
          where: { id: baseline.id },
          select: { parsedText: true, values: { include: { review: true } } },
        })
      : null;
    const priorFields = new Map(
      (previousVersion?.values ?? []).map((field) => [field.field, field]),
    );
    for (const field of values) {
      const prior = priorFields.get(field.field);
      const carried =
        prior &&
        unchangedEvidence(
          { value: prior.value, evidence: prior.evidence, text: previousVersion?.parsedText },
          { value: field.value, evidence: field.evidence, text },
        )
          ? prior.review
          : null;
      await tx.extractedField.create({
        data: {
          ...field,
          value: field.value ?? undefined,
          versionId,
          review: carried
            ? {
                create: {
                  decision: carried.decision,
                  reviewedValue: carried.reviewedValue ?? Prisma.DbNull,
                  note: carried.note,
                  carriedFrom: carried.id,
                },
              }
            : undefined,
        },
      });
    }
    await tx.extractionAttempt.update({
      where: { id: attemptId },
      data: { finishedAt: new Date() },
    });
  });
}

export async function failExtraction(versionId: string, attemptId: string, failure: string) {
  await db.$transaction(async (tx) => {
    const owned = await tx.documentVersion.updateMany({
      where: {
        id: versionId,
        status: 'EXTRACTING',
        activeAttempt: attemptId,
        leaseUntil: { gt: new Date() },
      },
      data: { status: 'FAILED', failure, activeAttempt: null, leaseUntil: null },
    });
    if (owned.count) {
      await tx.extractionAttempt.update({
        where: { id: attemptId },
        data: { failure, finishedAt: new Date() },
      });
    }
  });
}

export async function reclaimExpiredAttempts() {
  const expired = await db.documentVersion.findMany({
    where: { status: 'EXTRACTING', leaseUntil: { lte: new Date() } },
    select: { id: true, activeAttempt: true },
  });
  for (const version of expired) {
    await db.$transaction(async (tx) => {
      const reclaimed = await tx.documentVersion.updateMany({
        where: {
          id: version.id,
          status: 'EXTRACTING',
          activeAttempt: version.activeAttempt,
          leaseUntil: { lte: new Date() },
        },
        data: { status: 'QUEUED', activeAttempt: null, leaseUntil: null },
      });
      if (reclaimed.count && version.activeAttempt) {
        await tx.extractionAttempt.update({
          where: { id: version.activeAttempt },
          data: { failure: 'Worker claim expired.', finishedAt: new Date() },
        });
      }
    });
  }
}
