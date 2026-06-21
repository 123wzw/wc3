import { Redis } from 'ioredis';
import { redis, config, prisma } from '../config';
import { ExecutorHeartbeat } from '../types';

const onlineExecutors = new Map<string, ExecutorHeartbeat & { lastSeen: number }>();

let io: any = null;

export function initExecutorMonitor(websocketIo?: any): void {
  io = websocketIo;
  startHeartbeatListener();
  startExecutorCleanup();
}

export function setWebSocket(websocketIo: any): void {
  io = websocketIo;
}

function startHeartbeatListener(): void {
  const subscriber = redis.duplicate();
  subscriber.subscribe(config.executorHeartbeatChannel, (err) => {
    if (err) {
      console.error('Failed to subscribe to executor heartbeat channel:', err);
    }
  });

  subscriber.on('message', async (channel, message) => {
    if (channel === config.executorHeartbeatChannel) {
      try {
        const heartbeat: ExecutorHeartbeat = JSON.parse(message);
        await handleHeartbeat(heartbeat);
      } catch (error) {
        console.error('Failed to parse executor heartbeat:', error);
      }
    }
  });

  console.log('Executor monitor heartbeat listener started');
}

async function handleHeartbeat(heartbeat: ExecutorHeartbeat): Promise<void> {
  const now = Date.now();

  onlineExecutors.set(heartbeat.executorId, {
    ...heartbeat,
    lastSeen: now,
  });

  await redis
    .hset(
      config.executorStatusKey,
      heartbeat.executorId,
      JSON.stringify({ ...heartbeat, lastSeen: now })
    )
    .catch((err) => console.error('Failed to save executor status:', err));

  await redis
    .expire(config.executorStatusKey, config.executorHeartbeatTTL * 2)
    .catch(() => {});

  if (io) {
    io.emit('executor:update', {
      ...heartbeat,
      isOnline: true,
      lastSeen: heartbeat.timestamp,
    });
  }
}

function startExecutorCleanup(): void {
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    const ttlMs = config.executorHeartbeatTTL * 1000;
    const offlineExecutors: string[] = [];

    for (const [executorId, data] of onlineExecutors.entries()) {
      if (now - data.lastSeen > ttlMs) {
        offlineExecutors.push(executorId);
      }
    }

    for (const executorId of offlineExecutors) {
      console.log(`Executor ${executorId} went offline`);
      onlineExecutors.delete(executorId);
      redis.hdel(config.executorStatusKey, executorId).catch(() => {});

      if (io) {
        io.emit('executor:offline', { executorId });
      }
    }
  }, 5000);

  cleanupInterval.unref();
}

export function getOnlineExecutors(): Array<ExecutorHeartbeat & { lastSeen: number; isOnline: boolean }> {
  const now = Date.now();
  const ttlMs = config.executorHeartbeatTTL * 1000;

  return Array.from(onlineExecutors.values()).map((executor) => ({
    ...executor,
    isOnline: now - executor.lastSeen <= ttlMs,
  }));
}

export async function getExecutorStats(): Promise<{
  total: number;
  online: number;
  offline: number;
  totalActiveJobs: number;
  totalCompletedJobs: number;
  totalFailedJobs: number;
  avgCpuPercent: number;
  avgMemoryPercent: number;
  totalMemoryRss: number;
  executors: Array<ExecutorHeartbeat & { lastSeen: number; isOnline: boolean }>;
}> {
  const executors = getOnlineExecutors();
  const online = executors.filter((e) => e.isOnline);

  const totalActiveJobs = online.reduce((sum, e) => sum + e.activeJobs, 0);
  const totalCompletedJobs = online.reduce((sum, e) => sum + e.completedJobs, 0);
  const totalFailedJobs = online.reduce((sum, e) => sum + e.failedJobs, 0);
  const avgCpuPercent = online.length > 0 ? online.reduce((sum, e) => sum + e.cpuPercent, 0) / online.length : 0;
  const avgMemoryPercent =
    online.length > 0 ? online.reduce((sum, e) => sum + e.memoryPercent, 0) / online.length : 0;
  const totalMemoryRss = online.reduce((sum, e) => sum + e.memoryRss, 0);

  return {
    total: executors.length,
    online: online.length,
    offline: executors.length - online.length,
    totalActiveJobs,
    totalCompletedJobs,
    totalFailedJobs,
    avgCpuPercent,
    avgMemoryPercent,
    totalMemoryRss,
    executors,
  };
}
