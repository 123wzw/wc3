import { Context } from 'koa';
import { prisma } from '../config';
import { getQueueStats } from '../queue';

export async function getExecutions(ctx: Context): Promise<void> {
  const { page = '1', pageSize = '20', taskId, status } = ctx.query;
  const skip = (parseInt(page as string) - 1) * parseInt(pageSize as string);
  const take = parseInt(pageSize as string);

  const where: any = {};
  if (taskId) {
    where.taskId = taskId;
  }
  if (status) {
    where.status = status;
  }

  const [executions, total] = await Promise.all([
    prisma.taskExecution.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        task: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    }),
    prisma.taskExecution.count({ where }),
  ]);

  ctx.body = {
    data: executions,
    total,
    page: parseInt(page as string),
    pageSize: parseInt(pageSize as string),
  };
}

export async function getExecutionById(ctx: Context): Promise<void> {
  const { id } = ctx.params;
  const execution = await prisma.taskExecution.findUnique({
    where: { id },
    include: {
      task: true,
    },
  });

  if (!execution) {
    ctx.status = 404;
    ctx.body = { error: 'Execution not found' };
    return;
  }

  ctx.body = execution;
}

export async function getExecutionLogs(ctx: Context): Promise<void> {
  const { id } = ctx.params;
  const execution = await prisma.taskExecution.findUnique({
    where: { id },
    select: {
      id: true,
      logs: true,
      status: true,
    },
  });

  if (!execution) {
    ctx.status = 404;
    ctx.body = { error: 'Execution not found' };
    return;
  }

  ctx.body = {
    executionId: id,
    logs: execution.logs || [],
    status: execution.status,
  };
}

export async function getSystemStats(ctx: Context): Promise<void> {
  const [totalTasks, activeTasks, pausedTasks, totalExecutions, successfulExecutions, failedExecutions, queueStats] =
    await Promise.all([
      prisma.task.count(),
      prisma.task.count({ where: { status: 'ACTIVE' } }),
      prisma.task.count({ where: { status: 'PAUSED' } }),
      prisma.taskExecution.count(),
      prisma.taskExecution.count({ where: { status: 'SUCCESS' } }),
      prisma.taskExecution.count({ where: { status: { in: ['FAILED', 'TIMEOUT', 'CANCELLED'] } } }),
      getQueueStats(),
    ]);

  ctx.body = {
    tasks: {
      total: totalTasks,
      active: activeTasks,
      paused: pausedTasks,
    },
    executions: {
      total: totalExecutions,
      success: successfulExecutions,
      failed: failedExecutions,
      successRate: totalExecutions > 0 ? (successfulExecutions / totalExecutions) * 100 : 0,
    },
    queue: queueStats,
  };
}
