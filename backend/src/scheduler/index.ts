import cron from 'node-cron';
import { parseExpression } from 'cron-parser';
import { TaskStatus } from '@prisma/client';
import { prisma } from '../config';
import { enqueueTask } from '../queue';
import { TaskJobData } from '../types';
import { checkDependenciesMet } from '../services/dependencyService';

const scheduledTasks = new Map<string, cron.ScheduledTask>();

async function calculateNextRun(cronExpression: string): Promise<Date> {
  const interval = parseExpression(cronExpression);
  return interval.next().toDate();
}

async function executeTask(taskId: string): Promise<void> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
  });

  if (!task || task.status !== TaskStatus.ACTIVE) {
    return;
  }

  const { met, details } = await checkDependenciesMet(taskId);
  if (!met) {
    console.log(`Task ${task.name} (${taskId}) dependencies not met, skipping scheduled run. Details:`, JSON.stringify(details));
    return;
  }

  const execution = await prisma.taskExecution.create({
    data: {
      taskId: task.id,
      status: 'PENDING',
    },
  });

  const jobData: TaskJobData = {
    taskId: task.id,
    executionId: execution.id,
    name: task.name,
    command: task.command,
    args: task.args as Record<string, unknown> | undefined,
    timeout: task.timeout,
    maxRetries: task.maxRetries,
  };

  await enqueueTask(jobData);

  const nextRunAt = await calculateNextRun(task.cronExpression);
  await prisma.task.update({
    where: { id: task.id },
    data: {
      lastRunAt: new Date(),
      nextRunAt,
      lastExecutionId: execution.id,
    },
  });
}

export async function scheduleTask(taskId: string): Promise<void> {
  try {
    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    if (scheduledTasks.has(taskId)) {
      const existing = scheduledTasks.get(taskId);
      if (existing && typeof existing.stop === 'function') {
        try {
          existing.stop();
        } catch (stopErr) {
          console.warn(`Failed to stop existing schedule for task ${taskId}:`, stopErr);
        }
      }
      scheduledTasks.delete(taskId);
    }

    if (task.status === TaskStatus.ACTIVE) {
      const scheduledTask = cron.schedule(task.cronExpression, () => {
        executeTask(taskId).catch((err) =>
          console.error(`Error executing task ${taskId}:`, err)
        );
      });

      if (!scheduledTask || typeof scheduledTask.stop !== 'function') {
        throw new Error(`Failed to create cron schedule for task ${taskId}`);
      }

      scheduledTasks.set(taskId, scheduledTask);

      const nextRunAt = await calculateNextRun(task.cronExpression);
      await prisma.task.update({
        where: { id: taskId },
        data: { nextRunAt },
      });

      console.log(`Scheduled task: ${task.name} (${taskId}) with cron: ${task.cronExpression}`);
    }
  } catch (error) {
    console.error(`Failed to schedule task ${taskId}:`, error);
    throw error;
  }
}

export async function unscheduleTask(taskId: string): Promise<void> {
  try {
    const scheduledTask = scheduledTasks.get(taskId);
    if (scheduledTask && typeof scheduledTask.stop === 'function') {
      scheduledTask.stop();
    }
    scheduledTasks.delete(taskId);
    console.log(`Unscheduled task: ${taskId}`);
  } catch (error) {
    console.error(`Failed to unschedule task ${taskId}:`, error);
    scheduledTasks.delete(taskId);
  }
}

export async function rescheduleTask(taskId: string): Promise<void> {
  try {
    await unscheduleTask(taskId);
    await scheduleTask(taskId);
  } catch (error) {
    console.error(`Failed to reschedule task ${taskId}:`, error);
    throw error;
  }
}

export async function loadAllTasks(): Promise<void> {
  const tasks = await prisma.task.findMany({
    where: { status: TaskStatus.ACTIVE },
  });

  console.log(`Loading ${tasks.length} active tasks into scheduler...`);

  for (const task of tasks) {
    try {
      await scheduleTask(task.id);
      console.log(`Scheduled task: ${task.name} (${task.id})`);
    } catch (error) {
      console.error(`Failed to schedule task ${task.id}:`, error);
    }
  }
}

export function getScheduledTaskCount(): number {
  return scheduledTasks.size;
}
