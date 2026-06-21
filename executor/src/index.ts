import { Worker, Job } from 'bullmq';
import { redis, config } from './config';
import { executeTask, cancelTask, getRunningTasks } from './executor';
import { TaskJobData, ExecutionResult, ExecutorHeartbeat } from './types';
import { sendLog, formatLogMessage, sendExecutionStart } from './logger';
import os from 'os';
import { v4 as uuidv4 } from 'uuid';

async function processJob(job: Job<TaskJobData>): Promise<ExecutionResult> {
  const { taskId, executionId, name } = job.data;

  console.log(`[Executor] Processing job: ${job.id}, task: ${name} (${taskId})`);

  try {
    const result = await executeTask(job.data);
    console.log(`[Executor] Job ${job.id} completed with status: ${result.status}`);
    return result;
  } catch (error: any) {
    console.error(`[Executor] Job ${job.id} failed:`, error);
    const errorResult: ExecutionResult = {
      executionId,
      taskId,
      status: 'FAILED',
      error: error.message,
    };
    return errorResult;
  }
}

const startTime = Date.now();
const executorId = uuidv4();
const hostname = os.hostname();
const cpuCount = os.cpus().length;
const systemTotalMemory = os.totalmem();

let completedCount = 0;
let failedCount = 0;
let lastCpuUsage = process.cpuUsage();
let lastCpuTimestamp = process.hrtime.bigint();

function calculateCpuPercent(): number {
  const currentCpuUsage = process.cpuUsage(lastCpuUsage);
  const currentTimestamp = process.hrtime.bigint();
  const elapsedNs = Number(currentTimestamp - lastCpuTimestamp);

  const totalUsedUs = currentCpuUsage.user + currentCpuUsage.system;
  const elapsedUs = elapsedNs / 1000;

  lastCpuUsage = process.cpuUsage();
  lastCpuTimestamp = currentTimestamp;

  if (elapsedUs <= 0) return 0;
  return Math.min(100, (totalUsedUs / elapsedUs) * 100 / cpuCount);
}

async function sendHeartbeat(worker: Worker<TaskJobData, ExecutionResult>): Promise<void> {
  try {
    const memUsage = process.memoryUsage();
    const cpuPercent = calculateCpuPercent();
    const memoryRssPercent = (memUsage.rss / systemTotalMemory) * 100;
    const activeCount = getRunningTasks().length;

    const heartbeat: ExecutorHeartbeat = {
      executorId,
      hostname,
      pid: process.pid,
      timestamp: Date.now(),
      cpuUsage: process.cpuUsage().user + process.cpuUsage().system,
      cpuPercent: parseFloat(cpuPercent.toFixed(2)),
      memoryUsage: memUsage.heapUsed,
      memoryPercent: parseFloat(memoryRssPercent.toFixed(2)),
      memoryRss: memUsage.rss,
      memoryHeapTotal: memUsage.heapTotal,
      memoryHeapUsed: memUsage.heapUsed,
      uptime: Date.now() - startTime,
      activeJobs: activeCount,
      completedJobs: completedCount,
      failedJobs: failedCount,
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
    };

    await redis.publish(config.executorHeartbeatChannel, JSON.stringify(heartbeat));
  } catch (err) {
    console.error('[Executor] Failed to send heartbeat:', err);
  }
}

async function startExecutor(): Promise<void> {
  try {
    await redis.ping();
    console.log('[Executor] Connected to Redis');

    const worker = new Worker<TaskJobData, ExecutionResult>(
      config.queueName,
      async (job) => {
        return processJob(job);
      },
      {
        connection: redis as any,
        concurrency: config.concurrency,
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
      }
    );

    worker.on('completed', (job: Job, result: ExecutionResult) => {
      completedCount++;
      console.log(`[Executor] Job ${job.id} completed: ${result.status}`);
    });

    worker.on('failed', (job: Job | undefined, error: Error) => {
      failedCount++;
      if (job) {
        console.error(`[Executor] Job ${job.id} failed:`, error.message);
        sendLog(
          job.data.executionId,
          job.data.taskId,
          formatLogMessage(`Job failed: ${error.message}`),
          'error'
        );
      }
    });

    worker.on('error', (error: Error) => {
      console.error('[Executor] Worker error:', error);
    });

    worker.on('active', (job: Job) => {
      console.log(`[Executor] Job ${job.id} is now active`);
      sendExecutionStart(job.data.executionId, job.data.taskId);
      sendLog(
        job.data.executionId,
        job.data.taskId,
        formatLogMessage('Task execution started'),
        'info'
      );
    });

    worker.on('stalled', (jobId: string) => {
      console.warn(`[Executor] Job ${jobId} has stalled`);
    });

    console.log(`[Executor] Started with concurrency: ${config.concurrency}`);
    console.log(`[Executor] Waiting for jobs on queue: ${config.queueName}`);
    console.log(`[Executor] ID: ${executorId}, Hostname: ${hostname}, PID: ${process.pid}`);

    await sendHeartbeat(worker);
    const heartbeatInterval = setInterval(() => {
      sendHeartbeat(worker).catch((err) =>
        console.error('[Executor] Heartbeat error:', err)
      );
    }, config.heartbeatInterval);

    process.on('SIGTERM', async () => {
      console.log('[Executor] SIGTERM received, shutting down...');
      clearInterval(heartbeatInterval);
      const runningTasks = getRunningTasks();
      for (const executionId of runningTasks) {
        cancelTask(executionId);
      }
      await worker.close();
      await redis.quit();
      console.log('[Executor] Shutdown complete');
      process.exit(0);
    });

    process.on('SIGINT', async () => {
      console.log('[Executor] SIGINT received, shutting down...');
      clearInterval(heartbeatInterval);
      const runningTasks = getRunningTasks();
      for (const executionId of runningTasks) {
        cancelTask(executionId);
      }
      await worker.close();
      await redis.quit();
      console.log('[Executor] Shutdown complete');
      process.exit(0);
    });
  } catch (error) {
    console.error('[Executor] Failed to start:', error);
    process.exit(1);
  }
}

startExecutor();
