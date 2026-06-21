import { prisma } from '../config';
import { ExecutionStatus, TaskStatus } from '@prisma/client';
import { enqueueTask } from '../queue';

export async function setTaskDependencies(taskId: string, dependsOnTaskIds: string[]): Promise<void> {
  const uniqueDeps = [...new Set(dependsOnTaskIds.filter((id) => id !== taskId))];

  const hasCycle = await detectCycle(taskId, uniqueDeps);
  if (hasCycle) {
    throw new Error('Dependency cycle detected');
  }

  await prisma.$transaction(async (tx) => {
    await tx.taskDependency.deleteMany({
      where: { taskId },
    });

    if (uniqueDeps.length > 0) {
      await tx.taskDependency.createMany({
        data: uniqueDeps.map((dependsOnTaskId) => ({
          taskId,
          dependsOnTaskId,
        })),
        skipDuplicates: true,
      });
    }
  });
}

export async function getTaskDependencies(taskId: string) {
  return prisma.taskDependency.findMany({
    where: { taskId },
    include: {
      dependsOnTask: {
        select: {
          id: true,
          name: true,
          status: true,
          lastRunAt: true,
        },
      },
    },
  });
}

export async function getTaskDependents(taskId: string) {
  return prisma.taskDependency.findMany({
    where: { dependsOnTaskId: taskId },
    include: {
      task: {
        select: {
          id: true,
          name: true,
          status: true,
          lastRunAt: true,
        },
      },
    },
  });
}

export async function checkDependenciesMet(taskId: string): Promise<{
  met: boolean;
  details: Array<{
    taskId: string;
    taskName: string;
    status: TaskStatus;
    lastExecutionStatus?: ExecutionStatus | null;
    met: boolean;
  }>;
}> {
  const dependencies = await prisma.taskDependency.findMany({
    where: { taskId },
    include: {
      dependsOnTask: {
        include: {
          executions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
  });

  if (dependencies.length === 0) {
    return { met: true, details: [] };
  }

  const details = await Promise.all(
    dependencies.map(async (dep) => {
      const depTask = dep.dependsOnTask;
      const lastExecution = depTask.executions[0];

      let depMet = false;
      if (lastExecution && lastExecution.status === ExecutionStatus.SUCCESS) {
        depMet = true;
      } else if (depTask.status === TaskStatus.COMPLETED && lastExecution?.status === ExecutionStatus.SUCCESS) {
        depMet = true;
      }

      return {
        taskId: depTask.id,
        taskName: depTask.name,
        status: depTask.status,
        lastExecutionStatus: lastExecution?.status || null,
        met: depMet,
      };
    })
  );

  const allMet = details.every((d) => d.met);
  return { met: allMet, details };
}

async function detectCycle(taskId: string, newDeps: string[]): Promise<boolean> {
  const visited = new Set<string>();
  const stack = [...newDeps];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === taskId) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);

    const deps = await prisma.taskDependency.findMany({
      where: { taskId: current },
      select: { dependsOnTaskId: true },
    });

    for (const dep of deps) {
      stack.push(dep.dependsOnTaskId);
    }
  }

  return false;
}

export async function triggerDependentTasks(taskId: string): Promise<void> {
  const dependents = await prisma.taskDependency.findMany({
    where: { dependsOnTaskId: taskId },
    include: {
      task: true,
    },
  });

  for (const dep of dependents) {
    if (dep.task.status !== TaskStatus.ACTIVE) {
      continue;
    }

    const { met } = await checkDependenciesMet(dep.taskId);
    if (!met) {
      console.log(`Task ${dep.task.name} (${dep.taskId}) dependencies not yet met, skipping trigger`);
      continue;
    }

    const existingExecution = await prisma.taskExecution.findFirst({
      where: {
        taskId: dep.taskId,
        status: { in: [ExecutionStatus.PENDING, ExecutionStatus.RUNNING] },
      },
    });

    if (existingExecution) {
      console.log(`Task ${dep.task.name} (${dep.taskId}) already has a running execution`);
      continue;
    }

    console.log(`Triggering dependent task: ${dep.task.name} (${dep.taskId})`);

    const execution = await prisma.taskExecution.create({
      data: {
        taskId: dep.taskId,
        status: ExecutionStatus.PENDING,
      },
    });

    await enqueueTask({
      taskId: dep.taskId,
      executionId: execution.id,
      name: dep.task.name,
      command: dep.task.command,
      args: dep.task.args as Record<string, unknown> | undefined,
      timeout: dep.task.timeout,
      maxRetries: dep.task.maxRetries,
    });

    const { parseExpression } = await import('cron-parser');
    try {
      const interval = parseExpression(dep.task.cronExpression);
      const nextRunAt = interval.next().toDate();
      await prisma.task.update({
        where: { id: dep.taskId },
        data: {
          lastRunAt: new Date(),
          nextRunAt,
          lastExecutionId: execution.id,
        },
      });
    } catch {}
  }
}
