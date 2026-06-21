export type TaskStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'FAILED';

export type ExecutionStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'CANCELLED';

export interface Task {
  id: string;
  name: string;
  description?: string;
  cronExpression: string;
  command: string;
  args?: Record<string, unknown>;
  timeout: number;
  maxRetries: number;
  status: TaskStatus;
  lastRunAt?: string;
  nextRunAt?: string;
  lastExecutionId?: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    executions: number;
    dependsOn: number;
    dependents: number;
  };
  dependsOn?: Task[];
  dependents?: Task[];
  executions?: Execution[];
}

export interface Execution {
  id: string;
  taskId: string;
  status: ExecutionStatus;
  startedAt?: string;
  endedAt?: string;
  duration?: number;
  exitCode?: number;
  error?: string;
  logs?: string[];
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  task?: {
    id: string;
    name: string;
  };
}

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

export interface LogMessage {
  executionId: string;
  taskId: string;
  timestamp: number;
  level: 'info' | 'error' | 'warn';
  message: string;
  stream?: 'stdout' | 'stderr';
}

export interface SystemStats {
  tasks: {
    total: number;
    active: number;
    paused: number;
  };
  executions: {
    total: number;
    success: number;
    failed: number;
    successRate: number;
  };
  queue: {
    waiting: number;
    active: number;
    completed: number;
    failed: number;
  };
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

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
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

export interface ExecutorStatus extends ExecutorHeartbeat {
  isOnline: boolean;
  lastSeen: number;
}

export interface DependencyCheckResult {
  met: boolean;
  details: DependencyDetail[];
}

export interface DependencyDetail {
  taskId: string;
  taskName: string;
  met: boolean;
  reason?: string;
  lastExecutionId?: string;
  lastExecutionStatus?: ExecutionStatus;
  lastExecutionEndedAt?: string;
}
