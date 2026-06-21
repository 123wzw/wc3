import Koa from 'koa';
import cors from 'cors';
import logger from 'koa-logger';
import { koaBody } from 'koa-body';
import { createServer } from 'http';
import { config, prisma, redis } from './config';
import router from './routes';
import { initWebSocket } from './websocket';
import { loadAllTasks, getScheduledTaskCount } from './scheduler';

const app = new Koa();

app.use(cors({ origin: '*' }) as any);

app.use(logger());
app.use(koaBody({ jsonLimit: '10mb' }));

app.use(async (ctx, next) => {
  try {
    await next();
  } catch (error: any) {
    console.error('Request error:', error);
    ctx.status = error.status || 500;
    ctx.body = {
      error: error.message || 'Internal Server Error',
    };
  }
});

app.use(router.routes());
app.use(router.allowedMethods());

app.use((ctx) => {
  ctx.body = {
    message: 'Task Scheduler API',
    version: '1.0.0',
    endpoints: {
      tasks: '/api/tasks',
      executions: '/api/executions',
      stats: '/api/stats',
    },
  };
});

const server = createServer(app.callback());

initWebSocket(server);

async function startServer(): Promise<void> {
  try {
    await prisma.$connect();
    console.log('Connected to PostgreSQL database');

    await redis.ping();
    console.log('Connected to Redis');

    await loadAllTasks();
    console.log(`Loaded ${getScheduledTaskCount()} scheduled tasks`);

    server.listen(config.port, () => {
      console.log(`Server running on http://localhost:${config.port}`);
      console.log(`WebSocket server running on ws://localhost:${config.port}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully');
  await prisma.$disconnect();
  await redis.quit();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully');
  await prisma.$disconnect();
  await redis.quit();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

startServer();
