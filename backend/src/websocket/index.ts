import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { redis, config, prisma } from '../config';
import { LogMessage, ExecutionResult } from '../types';
import { ExecutionStatus } from '@prisma/client';
import { triggerDependentTasks } from '../services/dependencyService';
import { setWebSocket } from '../services/executorMonitorService';

let io: SocketIOServer;

const subscribedClients = new Map<string, Set<string>>();

export function initWebSocket(server: HttpServer): void {
  io = new SocketIOServer(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  io.on('connection', (socket: Socket) => {
    console.log(`Client connected: ${socket.id}`);

    socket.on('subscribe:logs', (executionId: string) => {
      subscribeToLogs(socket, executionId);
    });

    socket.on('unsubscribe:logs', (executionId: string) => {
      unsubscribeFromLogs(socket, executionId);
    });

    socket.on('subscribe:task', (taskId: string) => {
      subscribeToTask(socket, taskId);
    });

    socket.on('unsubscribe:task', (taskId: string) => {
      unsubscribeFromTask(socket, taskId);
    });

    socket.on('disconnect', () => {
      console.log(`Client disconnected: ${socket.id}`);
      handleDisconnect(socket);
    });
  });

  startLogListener();
  startExecutionListener();
  setWebSocket(io);

  console.log('WebSocket server initialized');
}

function subscribeToLogs(socket: Socket, executionId: string): void {
  const key = `logs:${executionId}`;
  if (!subscribedClients.has(key)) {
    subscribedClients.set(key, new Set());
  }
  subscribedClients.get(key)!.add(socket.id);
  socket.join(key);
  console.log(`Socket ${socket.id} subscribed to logs for execution ${executionId}`);
}

function unsubscribeFromLogs(socket: Socket, executionId: string): void {
  const key = `logs:${executionId}`;
  const clients = subscribedClients.get(key);
  if (clients) {
    clients.delete(socket.id);
    if (clients.size === 0) {
      subscribedClients.delete(key);
    }
  }
  socket.leave(key);
}

function subscribeToTask(socket: Socket, taskId: string): void {
  const key = `task:${taskId}`;
  if (!subscribedClients.has(key)) {
    subscribedClients.set(key, new Set());
  }
  subscribedClients.get(key)!.add(socket.id);
  socket.join(key);
  console.log(`Socket ${socket.id} subscribed to task ${taskId}`);
}

function unsubscribeFromTask(socket: Socket, taskId: string): void {
  const key = `task:${taskId}`;
  const clients = subscribedClients.get(key);
  if (clients) {
    clients.delete(socket.id);
    if (clients.size === 0) {
      subscribedClients.delete(key);
    }
  }
  socket.leave(key);
}

function handleDisconnect(socket: Socket): void {
  for (const [key, clients] of subscribedClients.entries()) {
    if (clients.has(socket.id)) {
      clients.delete(socket.id);
      if (clients.size === 0) {
        subscribedClients.delete(key);
      }
    }
  }
}

function startLogListener(): void {
  const subscriber = redis.duplicate();
  subscriber.subscribe(config.logChannel, (err) => {
    if (err) {
      console.error('Failed to subscribe to log channel:', err);
    }
  });

  subscriber.on('message', async (channel, message) => {
    if (channel === config.logChannel) {
      try {
        const logMessage: LogMessage = JSON.parse(message);
        io.to(`logs:${logMessage.executionId}`).emit('log', logMessage);
        io.to(`task:${logMessage.taskId}`).emit('log', logMessage);
      } catch (error) {
        console.error('Failed to parse log message:', error);
      }
    }
  });
}

function startExecutionListener(): void {
  const subscriber = redis.duplicate();
  subscriber.subscribe('execution-updates', (err) => {
    if (err) {
      console.error('Failed to subscribe to execution updates:', err);
    }
  });
  subscriber.subscribe('execution-start', (err) => {
    if (err) {
      console.error('Failed to subscribe to execution start:', err);
    }
  });

  subscriber.on('message', async (channel, message) => {
    if (channel === 'execution-updates') {
      try {
        const result: ExecutionResult = JSON.parse(message);
        await persistExecutionResult(result);
        io.to(`logs:${result.executionId}`).emit('execution:end', result);
        io.to(`task:${result.taskId}`).emit('execution:end', result);
      } catch (error) {
        console.error('Failed to parse execution update:', error);
      }
    } else if (channel === 'execution-start') {
      try {
        const data = JSON.parse(message);
        const { executionId, taskId, startedAt } = data;
        try {
          await prisma.taskExecution.update({
            where: { id: executionId },
            data: {
              status: 'RUNNING',
              startedAt: new Date(startedAt),
            },
          });
        } catch (dbErr) {
          console.error('Failed to update execution status to RUNNING:', dbErr);
        }
        io.to(`logs:${executionId}`).emit('execution:start', data);
        io.to(`task:${taskId}`).emit('execution:start', data);
      } catch (error) {
        console.error('Failed to parse execution start:', error);
      }
    }
  });
}

async function persistExecutionResult(result: ExecutionResult): Promise<void> {
  const now = new Date();
  const updateData: any = {
    status: result.status as ExecutionStatus,
    endedAt: now,
    duration: result.duration,
    exitCode: result.exitCode,
    error: result.error,
  };

  if (result.logs && result.logs.length > 0) {
    updateData.logs = result.logs;
  }

  try {
    await prisma.taskExecution.update({
      where: { id: result.executionId },
      data: updateData,
    });

    if (result.status === ExecutionStatus.SUCCESS) {
      await prisma.task.update({
        where: { id: result.taskId },
        data: {
          status: 'COMPLETED',
        },
      });

      triggerDependentTasks(result.taskId).catch((err) => {
        console.error(`Failed to trigger dependent tasks for ${result.taskId}:`, err);
      });
    }
  } catch (error) {
    console.error('Failed to persist execution result:', error);
  }
}

export function broadcastLog(log: LogMessage): void {
  if (io) {
    io.to(`logs:${log.executionId}`).emit('log', log);
    io.to(`task:${log.taskId}`).emit('log', log);
  }
}

export function broadcastExecutionStart(executionId: string, taskId: string): void {
  if (io) {
    io.to(`logs:${executionId}`).emit('execution:start', { executionId, taskId, startedAt: new Date() });
    io.to(`task:${taskId}`).emit('execution:start', { executionId, taskId, startedAt: new Date() });
  }
}

export function broadcastExecutionEnd(result: ExecutionResult): void {
  if (io) {
    io.to(`logs:${result.executionId}`).emit('execution:end', result);
    io.to(`task:${result.taskId}`).emit('execution:end', result);
  }
}

export function getWebSocketServer(): SocketIOServer {
  return io;
}
