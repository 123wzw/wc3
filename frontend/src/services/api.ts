import axios from 'axios';
import { Task, Execution, CreateTaskInput, UpdateTaskInput, SystemStats, PaginatedResponse, LogMessage, ExecutorStatus, DependencyCheckResult } from '../types';

const api = axios.create({
  baseURL: '/api',
  timeout: 10000,
});

export const taskApi = {
  getTasks: (page = 1, pageSize = 20, status?: string): Promise<PaginatedResponse<Task>> =>
    api
      .get('/tasks', { params: { page, pageSize, status } })
      .then((res) => res.data),

  getTaskById: (id: string): Promise<Task> =>
    api.get(`/tasks/${id}`).then((res) => res.data),

  createTask: (data: CreateTaskInput): Promise<Task> =>
    api.post('/tasks', data).then((res) => res.data),

  updateTask: (id: string, data: UpdateTaskInput): Promise<Task> =>
    api.put(`/tasks/${id}`, data).then((res) => res.data),

  deleteTask: (id: string): Promise<void> =>
    api.delete(`/tasks/${id}`).then((res) => res.data),

  pauseTask: (id: string): Promise<Task> =>
    api.post(`/tasks/${id}/pause`).then((res) => res.data),

  resumeTask: (id: string): Promise<Task> =>
    api.post(`/tasks/${id}/resume`).then((res) => res.data),

  runTaskNow: (id: string): Promise<{ message: string; executionId: string }> =>
    api.post(`/tasks/${id}/run`).then((res) => res.data),

  getTaskDependencies: (id: string): Promise<Task[]> =>
    api.get(`/tasks/${id}/dependencies`).then((res) => res.data),

  getTaskDependents: (id: string): Promise<Task[]> =>
    api.get(`/tasks/${id}/dependents`).then((res) => res.data),

  updateTaskDependencies: (id: string, dependsOnIds: string[]): Promise<{ message: string }> =>
    api.put(`/tasks/${id}/dependencies`, { dependsOn: dependsOnIds }).then((res) => res.data),

  checkDependenciesMet: (id: string): Promise<DependencyCheckResult> =>
    api.get(`/tasks/${id}/dependencies/check`).then((res) => res.data),
};

export const executorApi = {
  getExecutors: (): Promise<ExecutorStatus[]> =>
    api.get('/executors').then((res) => res.data),
};

export const executionApi = {
  getExecutions: (page = 1, pageSize = 20, taskId?: string, status?: string): Promise<PaginatedResponse<Execution>> =>
    api
      .get('/executions', { params: { page, pageSize, taskId, status } })
      .then((res) => res.data),

  getExecutionById: (id: string): Promise<Execution> =>
    api.get(`/executions/${id}`).then((res) => res.data),

  getExecutionLogs: (id: string): Promise<{ executionId: string; logs: string[]; status: string }> =>
    api.get(`/executions/${id}/logs`).then((res) => res.data),
};

export const statsApi = {
  getSystemStats: (): Promise<SystemStats> =>
    api.get('/stats').then((res) => res.data),
};

export default api;
