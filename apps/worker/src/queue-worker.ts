import { Queue, Worker, type Processor } from 'bullmq';

export function startQueueWorker<Data>({
  name,
  redisUrl,
  processJob,
}: {
  name: string;
  redisUrl: string;
  processJob: Processor<Data, void>;
}) {
  const redis = new URL(redisUrl);
  const connection = { host: redis.hostname, port: Number(redis.port || 6379) };

  const queue = new Queue<Data>(name, {
    connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false },
  });
  queue.on('error', (error) => console.error('Queue connection error', error));

  const worker = new Worker<Data, void>(name, processJob, { connection });
  worker.on('error', (error) => console.error('Worker error', error));

  return {
    queue,
    async close() {
      await worker.close();
      await queue.close();
    },
  };
}
