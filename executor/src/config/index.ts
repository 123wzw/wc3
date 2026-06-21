import Redis from 'ioredis';

export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  maxRetriesPerRequest: null,
} as any);

export const config = {
  queueName: 'task-execution',
  logChannel: 'task-logs',
  executionChannel: 'execution-updates',
  executorHeartbeatChannel: 'executor-heartbeat',
  heartbeatInterval: 5000,
  concurrency: parseInt(process.env.EXECUTOR_CONCURRENCY || '5', 10),
};
