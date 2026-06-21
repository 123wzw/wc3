import Router from 'koa-router';
import * as taskController from '../controllers/taskController';
import * as executionController from '../controllers/executionController';
import * as executorMonitor from '../services/executorMonitorService';

const router = new Router({ prefix: '/api' });

router.get('/tasks', taskController.getTasks);
router.get('/tasks/:id', taskController.getTaskById);
router.post('/tasks', taskController.createTask);
router.put('/tasks/:id', taskController.updateTask);
router.delete('/tasks/:id', taskController.deleteTask);
router.post('/tasks/:id/pause', taskController.pauseTask);
router.post('/tasks/:id/resume', taskController.resumeTask);
router.post('/tasks/:id/run', taskController.runTaskNow);
router.get('/tasks/:id/dependencies', taskController.getTaskDependencies);
router.get('/tasks/:id/dependents', taskController.getTaskDependents);
router.get('/tasks/:id/dependencies/check', taskController.checkTaskDependencies);
router.put('/tasks/:id/dependencies', taskController.updateTaskDependencies);

router.get('/executions', executionController.getExecutions);
router.get('/executions/:id', executionController.getExecutionById);
router.get('/executions/:id/logs', executionController.getExecutionLogs);

router.get('/stats', executionController.getSystemStats);

router.get('/executors', async (ctx) => {
  const stats = await executorMonitor.getExecutorStats();
  ctx.body = stats.executors;
});

export default router;
