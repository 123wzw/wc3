import { Queue } from 'bullmq';
import { redis, config } from '../config';
import { TaskJobData } from '../types';

export const taskQueue = new Queue<TaskJobData>(config.queueName, {
  connection: redis as any,
  defaultJobOptions: {
    removeOnComplete: true,
    removeOnFail: 100,
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 1000,
    },
  },
});

export async function enqueueTask(jobData: TaskJobData): Promise<string> {
  const job = await taskQueue.add(`task:${jobData.taskId}` as any, jobData, {
    jobId: `${jobData.taskId}:${jobData.executionId}`,
    attempts: jobData.maxRetries,
  } as any);
  return job.id as string;
}

export async function removeTaskFromQueue(taskId: string): Promise<void> {
  const jobs = await taskQueue.getJobs(['delayed', 'waiting', 'active']);
  for (const job of jobs) {
    if (job.name === `task:${taskId}`) {
      await job.remove();
    }
  }
}

export async function getQueueStats(): Promise<{
  waiting: number;
  active: number;
  completed: number;
  failed: number;
}> {
  const [waiting, active, completed, failed] = await Promise.all([
    taskQueue.getWaitingCount(),
    taskQueue.getActiveCount(),
    taskQueue.getCompletedCount(),
    taskQueue.getFailedCount(),
  ]);
  return { waiting, active, completed, failed };
}
