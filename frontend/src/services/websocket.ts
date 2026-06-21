import { io, Socket } from 'socket.io-client';
import { LogMessage, ExecutionResult, ExecutorStatus } from '../types';

type LogCallback = (log: LogMessage) => void;
type ExecutionStartCallback = (data: { executionId: string; taskId: string; startedAt: Date }) => void;
type ExecutionEndCallback = (result: ExecutionResult) => void;
type ExecutorUpdateCallback = (executor: ExecutorStatus) => void;
type ExecutorOfflineCallback = (executorId: string) => void;

class WebSocketService {
  private socket: Socket | null = null;
  private logCallbacks: Map<string, Set<LogCallback>> = new Map();
  private executionStartCallbacks: Map<string, Set<ExecutionStartCallback>> = new Map();
  private executionEndCallbacks: Map<string, Set<ExecutionEndCallback>> = new Map();
  private executorUpdateCallbacks: Set<ExecutorUpdateCallback> = new Set();
  private executorOfflineCallbacks: Set<ExecutorOfflineCallback> = new Set();
  private connected = false;

  connect(): void {
    if (this.socket && this.connected) {
      return;
    }

    this.socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    this.socket.on('connect', () => {
      console.log('WebSocket connected');
      this.connected = true;
    });

    this.socket.on('disconnect', () => {
      console.log('WebSocket disconnected');
      this.connected = false;
    });

    this.socket.on('connect_error', (error: Error) => {
      console.error('WebSocket connection error:', error);
      this.connected = false;
    });

    this.socket.on('log', (log: LogMessage) => {
      this.handleLog(log);
    });

    this.socket.on('execution:start', (data: { executionId: string; taskId: string; startedAt: Date }) => {
      this.handleExecutionStart(data);
    });

    this.socket.on('execution:end', (result: ExecutionResult) => {
      this.handleExecutionEnd(result);
    });

    this.socket.on('executor:update', (executor: ExecutorStatus) => {
      this.handleExecutorUpdate(executor);
    });

    this.socket.on('executor:offline', (executorId: string) => {
      this.handleExecutorOffline(executorId);
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  subscribeToLogs(executionId: string, callback: LogCallback): void {
    if (!this.logCallbacks.has(executionId)) {
      this.logCallbacks.set(executionId, new Set());
    }
    this.logCallbacks.get(executionId)!.add(callback);
    this.socket?.emit('subscribe:logs', executionId);
  }

  unsubscribeFromLogs(executionId: string, callback: LogCallback): void {
    const callbacks = this.logCallbacks.get(executionId);
    if (callbacks) {
      callbacks.delete(callback);
      if (callbacks.size === 0) {
        this.logCallbacks.delete(executionId);
        this.socket?.emit('unsubscribe:logs', executionId);
      }
    }
  }

  subscribeToTask(taskId: string, callback: LogCallback): void {
    if (!this.logCallbacks.has(taskId)) {
      this.logCallbacks.set(taskId, new Set());
    }
    this.logCallbacks.get(taskId)!.add(callback);
    this.socket?.emit('subscribe:task', taskId);
  }

  unsubscribeFromTask(taskId: string, callback: LogCallback): void {
    const callbacks = this.logCallbacks.get(taskId);
    if (callbacks) {
      callbacks.delete(callback);
      if (callbacks.size === 0) {
        this.logCallbacks.delete(taskId);
        this.socket?.emit('unsubscribe:task', taskId);
      }
    }
  }

  subscribeToExecutionStart(taskId: string, callback: ExecutionStartCallback): void {
    if (!this.executionStartCallbacks.has(taskId)) {
      this.executionStartCallbacks.set(taskId, new Set());
    }
    this.executionStartCallbacks.get(taskId)!.add(callback);
  }

  unsubscribeFromExecutionStart(taskId: string, callback: ExecutionStartCallback): void {
    const callbacks = this.executionStartCallbacks.get(taskId);
    if (callbacks) {
      callbacks.delete(callback);
      if (callbacks.size === 0) {
        this.executionStartCallbacks.delete(taskId);
      }
    }
  }

  subscribeToExecutionEnd(executionId: string, callback: ExecutionEndCallback): void {
    if (!this.executionEndCallbacks.has(executionId)) {
      this.executionEndCallbacks.set(executionId, new Set());
    }
    this.executionEndCallbacks.get(executionId)!.add(callback);
  }

  unsubscribeFromExecutionEnd(executionId: string, callback: ExecutionEndCallback): void {
    const callbacks = this.executionEndCallbacks.get(executionId);
    if (callbacks) {
      callbacks.delete(callback);
      if (callbacks.size === 0) {
        this.executionEndCallbacks.delete(executionId);
      }
    }
  }

  private handleLog(log: LogMessage): void {
    const executionCallbacks = this.logCallbacks.get(log.executionId);
    if (executionCallbacks) {
      executionCallbacks.forEach((callback) => callback(log));
    }

    const taskCallbacks = this.logCallbacks.get(log.taskId);
    if (taskCallbacks) {
      taskCallbacks.forEach((callback) => callback(log));
    }
  }

  private handleExecutionStart(data: { executionId: string; taskId: string; startedAt: Date }): void {
    const callbacks = this.executionStartCallbacks.get(data.taskId);
    if (callbacks) {
      callbacks.forEach((callback) => callback(data));
    }
  }

  private handleExecutionEnd(result: ExecutionResult): void {
    const callbacks = this.executionEndCallbacks.get(result.executionId);
    if (callbacks) {
      callbacks.forEach((callback) => callback(result));
    }

    const taskCallbacks = this.executionEndCallbacks.get(result.taskId);
    if (taskCallbacks) {
      taskCallbacks.forEach((callback) => callback(result));
    }
  }

  subscribeToExecutorUpdates(callback: ExecutorUpdateCallback): void {
    this.executorUpdateCallbacks.add(callback);
  }

  unsubscribeFromExecutorUpdates(callback: ExecutorUpdateCallback): void {
    this.executorUpdateCallbacks.delete(callback);
  }

  subscribeToExecutorOffline(callback: ExecutorOfflineCallback): void {
    this.executorOfflineCallbacks.add(callback);
  }

  unsubscribeFromExecutorOffline(callback: ExecutorOfflineCallback): void {
    this.executorOfflineCallbacks.delete(callback);
  }

  private handleExecutorUpdate(executor: ExecutorStatus): void {
    this.executorUpdateCallbacks.forEach((callback) => callback(executor));
  }

  private handleExecutorOffline(executorId: string): void {
    this.executorOfflineCallbacks.forEach((callback) => callback(executorId));
  }
}

export const wsService = new WebSocketService();

export default wsService;
