import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';

export const prisma = new PrismaClient({
  log: ['query', 'error', 'warn'],
});

export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  maxRetriesPerRequest: null,
} as any);

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  taskTimeout: parseInt(process.env.TASK_TIMEOUT || '30000', 10),
  maxRetryAttempts: parseInt(process.env.MAX_RETRY_ATTEMPTS || '3', 10),
  queueName: 'task-execution',
  logChannel: 'task-logs',
  executorHeartbeatChannel: 'executor-heartbeat',
  executorStatusKey: 'executor:status',
  executorHeartbeatTTL: 15,
};
