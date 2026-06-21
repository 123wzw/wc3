import { TaskStatus, ExecutionStatus } from '@prisma/client';

export interface CreateTaskInput {
  name: string;
  description?: string;
  cronExpression: string;
  command: string;
  args?: Record<string, unknown>;
  timeout?: number;
  maxRetries?: number;
  dependsOn?: string[];
}

export interface UpdateTaskInput {
  name?: string;
  description?: string;
  cronExpression?: string;
  command?: string;
  args?: Record<string, unknown>;
  timeout?: number;
  maxRetries?: number;
  status?: TaskStatus;
  dependsOn?: string[];
}

export interface ExecutorHeartbeat {
  executorId: string;
  hostname: string;
  pid: number;
  timestamp: number;
  cpuUsage: number;
  cpuPercent: number;
  memoryUsage: number;
  memoryPercent: number;
  memoryRss: number;
  memoryHeapTotal: number;
  memoryHeapUsed: number;
  uptime: number;
  activeJobs: number;
  completedJobs: number;
  failedJobs: number;
  platform: string;
  arch: string;
  nodeVersion: string;
}

export interface TaskJobData {
  taskId: string;
  executionId: string;
  name: string;
  command: string;
  args?: Record<string, unknown>;
  timeout: number;
  maxRetries: number;
}

export interface LogMessage {
  executionId: string;
  taskId: string;
  timestamp: number;
  level: 'info' | 'error' | 'warn';
  message: string;
  stream?: 'stdout' | 'stderr';
}

export interface ExecutionResult {
  executionId: string;
  taskId: string;
  status: ExecutionStatus;
  exitCode?: number;
  error?: string;
  duration?: number;
  logs?: string[];
}

export interface SocketEvent {
  type: 'log' | 'execution:start' | 'execution:end' | 'execution:update';
  data: LogMessage | ExecutionResult | any;
}
