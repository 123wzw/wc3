import { spawn, ChildProcess } from 'child_process';
import { TaskJobData, ExecutionResult } from '../types';
import { sendLog, sendExecutionResult, formatLogMessage } from '../logger';

const runningProcesses = new Map<string, ChildProcess>();

function flushLineBuffer(
  buffer: string,
  executionId: string,
  taskId: string,
  level: 'info' | 'error',
  stream: 'stdout' | 'stderr',
  logs: string[]
): string {
  const lines = buffer.split('\n');
  const remaining = lines.pop() || '';

  for (const line of lines) {
    if (line.length > 0) {
      const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
      if (trimmed.length > 0) {
        const formatted = formatLogMessage(trimmed);
        logs.push(formatted);
        sendLog(executionId, taskId, trimmed, level, stream);
      }
    }
  }

  return remaining;
}

export async function executeTask(jobData: TaskJobData): Promise<ExecutionResult> {
  const { taskId, executionId, name, command, args, timeout } = jobData;
  const startTime = Date.now();
  const logs: string[] = [];

  sendLog(executionId, taskId, formatLogMessage(`Starting task: ${name}`), 'info');
  sendLog(executionId, taskId, formatLogMessage(`Command: ${command}`), 'info');
  sendLog(executionId, taskId, formatLogMessage(`Timeout: ${timeout}ms`), 'info');

  if (args && Object.keys(args).length > 0) {
    sendLog(executionId, taskId, formatLogMessage('Arguments:', args), 'info');
  }

  let child: ChildProcess | null = null;
  let stdoutBuffer = '';
  let stderrBuffer = '';
  let resolved = false;

  const flushAllBuffers = () => {
    if (stdoutBuffer.length > 0) {
      const formatted = formatLogMessage(stdoutBuffer);
      logs.push(formatted);
      sendLog(executionId, taskId, stdoutBuffer, 'info', 'stdout');
      stdoutBuffer = '';
    }
    if (stderrBuffer.length > 0) {
      const formatted = formatLogMessage(stderrBuffer);
      logs.push(formatted);
      sendLog(executionId, taskId, stderrBuffer, 'error', 'stderr');
      stderrBuffer = '';
    }
  };

  try {
    const commandArgs = parseCommand(command);
    const cmd = commandArgs[0];
    const cmdArgs = commandArgs.slice(1);

    sendLog(executionId, taskId, formatLogMessage(`Executing: ${cmd} ${cmdArgs.join(' ')}`), 'info');

    const spawnOptions: any = {
      env: {
        ...process.env,
        TASK_ID: taskId,
        EXECUTION_ID: executionId,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        NODE_ENV: 'development',
        FORCE_COLOR: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    };

    if (process.platform === 'win32') {
      spawnOptions.shell = true;
      spawnOptions.windowsHide = true;
    }

    child = spawn(cmd, cmdArgs, spawnOptions);

    runningProcesses.set(executionId, child);

    child.stdout?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      stdoutBuffer += text;
      if (stdoutBuffer.includes('\n')) {
        stdoutBuffer = flushLineBuffer(stdoutBuffer, executionId, taskId, 'info', 'stdout', logs);
      } else if (stdoutBuffer.length > 0) {
        setTimeout(() => {
          if (stdoutBuffer.length > 0) {
            stdoutBuffer = flushLineBuffer(stdoutBuffer + '\n', executionId, taskId, 'info', 'stdout', logs);
          }
        }, 100);
      }
    });

    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      stderrBuffer += text;
      if (stderrBuffer.includes('\n')) {
        stderrBuffer = flushLineBuffer(stderrBuffer, executionId, taskId, 'error', 'stderr', logs);
      } else if (stderrBuffer.length > 0) {
        setTimeout(() => {
          if (stderrBuffer.length > 0) {
            stderrBuffer = flushLineBuffer(stderrBuffer + '\n', executionId, taskId, 'error', 'stderr', logs);
          }
        }, 100);
      }
    });

    const forceFlushInterval = setInterval(() => {
      if (stdoutBuffer.length > 0) {
        stdoutBuffer = flushLineBuffer(stdoutBuffer + '\n', executionId, taskId, 'info', 'stdout', logs);
      }
      if (stderrBuffer.length > 0) {
        stderrBuffer = flushLineBuffer(stderrBuffer + '\n', executionId, taskId, 'error', 'stderr', logs);
      }
    }, 500);

    const result = await new Promise<ExecutionResult>((resolve) => {
      let timeoutId: NodeJS.Timeout | null = null;

      if (timeout > 0) {
        timeoutId = setTimeout(() => {
          if (!resolved && runningProcesses.has(executionId)) {
            resolved = true;
            clearInterval(forceFlushInterval);
            flushAllBuffers();
            sendLog(executionId, taskId, formatLogMessage(`Task timed out after ${timeout}ms`), 'error');
            try {
              if (child) {
                if (process.platform === 'win32') {
                  spawn('taskkill', ['/pid', child.pid!.toString(), '/f', '/t']);
                } else {
                  child.kill('SIGTERM');
                  setTimeout(() => child && child.kill('SIGKILL'), 5000);
                }
              }
            } catch (killErr) {
              sendLog(executionId, taskId, formatLogMessage('Failed to kill process:', killErr), 'error');
            }
            resolve({
              executionId,
              taskId,
              status: 'TIMEOUT',
              error: `Task timed out after ${timeout}ms`,
              duration: Date.now() - startTime,
              logs,
            });
          }
        }, timeout);
      }

      child?.on('error', (err) => {
        if (resolved) return;
        resolved = true;
        clearInterval(forceFlushInterval);
        if (timeoutId) clearTimeout(timeoutId);
        flushAllBuffers();
        const errorMsg = formatLogMessage(`Process error: ${err.message}`);
        logs.push(errorMsg);
        sendLog(executionId, taskId, err.message, 'error');
        resolve({
          executionId,
          taskId,
          status: 'FAILED',
          error: err.message,
          duration: Date.now() - startTime,
          logs,
        });
      });

      child?.on('close', (code, signal) => {
        if (resolved) return;
        resolved = true;
        clearInterval(forceFlushInterval);
        if (timeoutId) clearTimeout(timeoutId);
        flushAllBuffers();
        const duration = Date.now() - startTime;

        if (code === 0) {
          const successMsg = formatLogMessage(`Task completed successfully in ${duration}ms`);
          logs.push(successMsg);
          sendLog(executionId, taskId, successMsg, 'info');
          resolve({
            executionId,
            taskId,
            status: 'SUCCESS',
            exitCode: code,
            duration,
            logs,
          });
        } else {
          const errorMsg = formatLogMessage(
            `Task failed with code ${code}, signal ${signal}. Duration: ${duration}ms`
          );
          logs.push(errorMsg);
          sendLog(executionId, taskId, errorMsg, 'error');
          resolve({
            executionId,
            taskId,
            status: 'FAILED',
            exitCode: code ?? undefined,
            error: signal || `Exit code: ${code}`,
            duration,
            logs,
          });
        }
      });
    });

    runningProcesses.delete(executionId);
    sendExecutionResult(result);
    return result;
  } catch (error: any) {
    if (child) runningProcesses.delete(executionId);
    flushAllBuffers();
    const errorMsg = formatLogMessage(`Execution error: ${error.message}`);
    logs.push(errorMsg);
    sendLog(executionId, taskId, errorMsg, 'error');

    const result: ExecutionResult = {
      executionId,
      taskId,
      status: 'FAILED',
      error: error.message,
      duration: Date.now() - startTime,
      logs,
    };
    sendExecutionResult(result);
    return result;
  }
}

function parseCommand(command: string): string[] {
  const args: string[] = [];
  let current = '';
  let inQuotes = false;
  let quoteChar = '';

  for (let i = 0; i < command.length; i++) {
    const char = command[i];

    if ((char === '"' || char === "'") && !inQuotes) {
      inQuotes = true;
      quoteChar = char;
    } else if (char === quoteChar && inQuotes) {
      inQuotes = false;
      quoteChar = '';
    } else if (char === ' ' && !inQuotes) {
      if (current.trim()) {
        args.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }

  if (current.trim()) {
    args.push(current);
  }

  return args;
}

export function cancelTask(executionId: string): boolean {
  const child = runningProcesses.get(executionId);
  if (child) {
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', child.pid!.toString(), '/f', '/t']);
      } else {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 5000);
      }
      runningProcesses.delete(executionId);
      return true;
    } catch (error) {
      console.error('Failed to cancel task:', error);
      return false;
    }
  }
  return false;
}

export function getRunningTasks(): string[] {
  return Array.from(runningProcesses.keys());
}
