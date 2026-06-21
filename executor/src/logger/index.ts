import { redis, config } from '../config';
import { LogMessage, ExecutionResult } from '../types';

export function sendLog(
  executionId: string,
  taskId: string,
  message: string,
  level: 'info' | 'error' | 'warn' = 'info',
  stream?: 'stdout' | 'stderr'
): void {
  const logMessage: LogMessage = {
    executionId,
    taskId,
    timestamp: Date.now(),
    level,
    message,
    stream,
  };

  redis.publish(config.logChannel, JSON.stringify(logMessage)).catch((err) => {
    console.error('Failed to publish log:', err);
  });
}

export function sendExecutionResult(result: ExecutionResult): void {
  redis.publish(config.executionChannel, JSON.stringify(result)).catch((err) => {
    console.error('Failed to publish execution result:', err);
  });
}

export function sendExecutionStart(executionId: string, taskId: string): void {
  const payload = {
    executionId,
    taskId,
    startedAt: new Date().toISOString(),
  };
  redis.publish('execution-start', JSON.stringify(payload)).catch((err) => {
    console.error('Failed to publish execution start:', err);
  });
}

export function formatLogMessage(message: string, ...args: unknown[]): string {
  const timestamp = new Date().toISOString();
  const formattedArgs = args.map((arg) => {
    if (typeof arg === 'object') {
      return JSON.stringify(arg);
    }
    return String(arg);
  });
  return `[${timestamp}] ${message}${formattedArgs.length > 0 ? ' ' + formattedArgs.join(' ') : ''}`;
}
