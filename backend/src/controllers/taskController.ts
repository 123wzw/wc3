import { Context } from 'koa';
import { prisma } from '../config';
import { scheduleTask, unscheduleTask, rescheduleTask } from '../scheduler';
import { removeTaskFromQueue } from '../queue';
import { CreateTaskInput, UpdateTaskInput } from '../types';
import { parseExpression } from 'cron-parser';
import { TaskStatus } from '@prisma/client';
import {
  setTaskDependencies as setDeps,
  getTaskDependencies as getDeps,
  getTaskDependents as getDepsOf,
  checkDependenciesMet as checkDeps,
} from '../services/dependencyService';

export async function getTasks(ctx: Context): Promise<void> {
  const { page = '1', pageSize = '20', status } = ctx.query;
  const skip = (parseInt(page as string) - 1) * parseInt(pageSize as string);
  const take = parseInt(pageSize as string);

  const where: any = {};
  if (status) {
    where.status = status;
  }

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { executions: true },
        },
      },
    }),
    prisma.task.count({ where }),
  ]);

  ctx.body = {
    data: tasks,
    total,
    page: parseInt(page as string),
    pageSize: parseInt(pageSize as string),
  };
}

export async function getTaskById(ctx: Context): Promise<void> {
  const { id } = ctx.params;
  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      executions: {
        take: 10,
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  ctx.body = task;
}

export async function createTask(ctx: Context): Promise<void> {
  const input = ctx.request.body as CreateTaskInput;

  try {
    parseExpression(input.cronExpression);
  } catch (error) {
    ctx.status = 400;
    ctx.body = { error: 'Invalid cron expression' };
    return;
  }

  try {
    const task = await prisma.$transaction(async (tx) => {
      const newTask = await tx.task.create({
        data: {
          name: input.name,
          description: input.description,
          cronExpression: input.cronExpression,
          command: input.command,
          args: input.args as any,
          timeout: input.timeout || 30000,
          maxRetries: input.maxRetries || 3,
          status: TaskStatus.ACTIVE,
        },
      });

      if (input.dependsOn && input.dependsOn.length > 0) {
        const uniqueDeps = [...new Set(input.dependsOn.filter((id) => id !== newTask.id))];
        await tx.taskDependency.createMany({
          data: uniqueDeps.map((dependsOnTaskId) => ({
            taskId: newTask.id,
            dependsOnTaskId,
          })),
          skipDuplicates: true,
        });
      }

      return newTask;
    });

    if (input.dependsOn && input.dependsOn.length > 0) {
      try {
        await setDeps(task.id, input.dependsOn);
      } catch (depErr: any) {
        ctx.status = 400;
        ctx.body = { error: depErr.message || 'Failed to set dependencies' };
        return;
      }
    }

    await scheduleTask(task.id);

    ctx.status = 201;
    const taskWithDeps = await prisma.task.findUnique({
      where: { id: task.id },
      include: { dependsOn: { include: { dependsOnTask: { select: { id: true, name: true } } } } },
    });
    ctx.body = taskWithDeps;
  } catch (error: any) {
    if (error.message && error.message.includes('Dependency cycle')) {
      ctx.status = 400;
      ctx.body = { error: error.message };
    } else {
      ctx.status = 500;
      ctx.body = { error: error.message || 'Failed to create task' };
    }
  }
}

export async function updateTask(ctx: Context): Promise<void> {
  const { id } = ctx.params;
  const input = ctx.request.body as UpdateTaskInput;

  const existingTask = await prisma.task.findUnique({ where: { id } });
  if (!existingTask) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  if (input.cronExpression) {
    try {
      parseExpression(input.cronExpression);
    } catch (error) {
      ctx.status = 400;
      ctx.body = { error: 'Invalid cron expression' };
      return;
    }
  }

  try {
    const updateData: any = { ...input };
    delete updateData.dependsOn;

    const task = await prisma.task.update({
      where: { id },
      data: updateData,
    });

    if (input.dependsOn !== undefined) {
      await setDeps(task.id, input.dependsOn);
    }

    if (input.cronExpression || input.status !== undefined) {
      await rescheduleTask(task.id);
    }

    const taskWithDeps = await prisma.task.findUnique({
      where: { id: task.id },
      include: { dependsOn: { include: { dependsOnTask: { select: { id: true, name: true } } } } },
    });
    ctx.body = taskWithDeps;
  } catch (error: any) {
    if (error.message && error.message.includes('Dependency cycle')) {
      ctx.status = 400;
      ctx.body = { error: error.message };
    } else {
      ctx.status = 500;
      ctx.body = { error: error.message || 'Failed to update task' };
    }
  }
}

export async function deleteTask(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const existingTask = await prisma.task.findUnique({ where: { id } });
  if (!existingTask) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  await unscheduleTask(id);
  await removeTaskFromQueue(id);
  await prisma.task.delete({ where: { id } });

  ctx.status = 204;
}

export async function pauseTask(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const existingTask = await prisma.task.findUnique({ where: { id } });
  if (!existingTask) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  await unscheduleTask(id);
  await removeTaskFromQueue(id);

  const task = await prisma.task.update({
    where: { id },
    data: { status: TaskStatus.PAUSED, nextRunAt: null },
  });

  ctx.body = task;
}

export async function resumeTask(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const existingTask = await prisma.task.findUnique({ where: { id } });
  if (!existingTask) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  const task = await prisma.task.update({
    where: { id },
    data: { status: TaskStatus.ACTIVE },
  });

  await scheduleTask(id);

  ctx.body = task;
}

export async function runTaskNow(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  const execution = await prisma.taskExecution.create({
    data: {
      taskId: task.id,
      status: 'PENDING',
    },
  });

  const { enqueueTask } = await import('../queue');
  await enqueueTask({
    taskId: task.id,
    executionId: execution.id,
    name: task.name,
    command: task.command,
    args: task.args as Record<string, unknown> | undefined,
    timeout: task.timeout,
    maxRetries: task.maxRetries,
  });

  ctx.body = {
    message: 'Task scheduled for immediate execution',
    executionId: execution.id,
  };
}

export async function getTaskDependencies(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  const dependencies = await getDeps(id);
  ctx.body = dependencies;
}

export async function getTaskDependents(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  const dependents = await getDepsOf(id);
  ctx.body = dependents;
}

export async function checkTaskDependencies(ctx: Context): Promise<void> {
  const { id } = ctx.params;

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  const result = await checkDeps(id);
  ctx.body = result;
}

export async function updateTaskDependencies(ctx: Context): Promise<void> {
  const { id } = ctx.params;
  const { dependsOn } = ctx.request.body as { dependsOn?: string[] };

  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) {
    ctx.status = 404;
    ctx.body = { error: 'Task not found' };
    return;
  }

  try {
    await setDeps(id, dependsOn || []);
    const updatedTask = await prisma.task.findUnique({
      where: { id },
      include: { dependsOn: { include: { dependsOnTask: { select: { id: true, name: true } } } } },
    });
    ctx.body = updatedTask;
  } catch (error: any) {
    ctx.status = 400;
    ctx.body = { error: error.message || 'Failed to update dependencies' };
  }
}
