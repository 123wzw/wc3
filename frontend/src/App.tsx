import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Layout,
  Table,
  Button,
  Space,
  Tag,
  Typography,
  Statistic,
  Row,
  Col,
  Card,
  Popconfirm,
  message,
  Tabs,
  Select,
  Input,
  Modal,
  Tooltip,
  Badge,
  Progress,
  Descriptions,
  Empty,
  Divider,
} from 'antd';
import {
  PlusOutlined,
  PlayCircleOutlined,
  PauseCircleOutlined,
  EditOutlined,
  DeleteOutlined,
  SyncOutlined,
  FileTextOutlined,
  RocketOutlined,
  ReloadOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  CloudServerOutlined,
  CodeOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { Task, Execution, SystemStats, TaskStatus, ExecutionStatus, ExecutorStatus } from './types';
import { taskApi, executionApi, statsApi, executorApi } from './services/api';
import { wsService } from './services/websocket';
import TaskFormModal from './components/TaskFormModal';
import LogViewer from './components/LogViewer';

const { Header, Content } = Layout;
const { Title, Text } = Typography;
const { Option } = Select;
const { TabPane } = Tabs;
const { Search } = Input;

const App: React.FC = () => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [executors, setExecutors] = useState<ExecutorStatus[]>([]);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [executorsLoading, setExecutorsLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [executionPagination, setExecutionPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [searchText, setSearchText] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [logViewerVisible, setLogViewerVisible] = useState(false);
  const [selectedExecution, setSelectedExecution] = useState<Execution | null>(null);
  const [activeTab, setActiveTab] = useState('tasks');
  const wsConnected = useRef(false);

  const loadStats = useCallback(async () => {
    try {
      const data = await statsApi.getSystemStats();
      setStats(data);
    } catch (error) {
      console.error('Failed to load stats:', error);
    }
  }, []);

  const loadTasks = useCallback(async (page = 1, pageSize = 20, status?: string, search?: string) => {
    setLoading(true);
    try {
      const data = await taskApi.getTasks(page, pageSize, status);
      let filteredTasks = data.data;
      if (search) {
        const lowerSearch = search.toLowerCase();
        filteredTasks = filteredTasks.filter(
          (t) => t.name.toLowerCase().includes(lowerSearch) || t.command.toLowerCase().includes(lowerSearch)
        );
      }
      setTasks(filteredTasks);
      setPagination({ current: page, pageSize, total: data.total });
    } catch (error) {
      message.error('加载任务列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadExecutions = useCallback(async (current = 1, pageSize = 20) => {
    try {
      const data = await executionApi.getExecutions(current, pageSize);
      setExecutions(data.data);
      setExecutionPagination({ current, pageSize, total: data.total });
    } catch (error) {
      message.error('加载执行历史失败');
    }
  }, []);

  const loadExecutors = useCallback(async () => {
    setExecutorsLoading(true);
    try {
      const data = await executorApi.getExecutors();
      setExecutors(data);
    } catch (error) {
      console.error('Failed to load executors:', error);
    } finally {
      setExecutorsLoading(false);
    }
  }, []);

  const initWebSocket = useCallback(() => {
    if (wsConnected.current) return;
    wsService.connect();
    wsConnected.current = true;

    wsService.subscribeToExecutorUpdates((executor) => {
      setExecutors((prev) => {
        const idx = prev.findIndex((e) => e.executorId === executor.executorId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = executor;
          return updated;
        }
        return [...prev, executor];
      });
    });

    wsService.subscribeToExecutorOffline((executorId) => {
      setExecutors((prev) =>
        prev.map((e) =>
          e.executorId === executorId ? { ...e, isOnline: false } : e
        )
      );
    });
  }, []);

  useEffect(() => {
    loadStats();
    loadTasks();
    initWebSocket();

    const statsInterval = setInterval(loadStats, 5000);
    return () => clearInterval(statsInterval);
  }, [loadStats, loadTasks, initWebSocket]);

  useEffect(() => {
    if (activeTab === 'executions') {
      loadExecutions();
    }
  }, [activeTab, loadExecutions]);

  useEffect(() => {
    if (activeTab === 'executors') {
      loadExecutors();
      const interval = setInterval(loadExecutors, 5000);
      return () => clearInterval(interval);
    }
  }, [activeTab, loadExecutors]);

  const handleSearch = (value: string) => {
    setSearchText(value);
    loadTasks(1, pagination.pageSize, statusFilter, value);
  };

  const handleStatusFilter = (value: string | undefined) => {
    setStatusFilter(value);
    loadTasks(1, pagination.pageSize, value, searchText);
  };

  const handleTableChange = (current: number, pageSize: number) => {
    loadTasks(current, pageSize, statusFilter, searchText);
  };

  const handleExecutionTableChange = (current: number, pageSize: number) => {
    loadExecutions(current, pageSize);
  };

  const handleCreate = () => {
    setEditingTask(null);
    setModalVisible(true);
  };

  const handleEdit = (task: Task) => {
    setEditingTask(task);
    setModalVisible(true);
  };

  const handlePause = async (task: Task) => {
    try {
      await taskApi.pauseTask(task.id);
      message.success('任务已暂停');
      loadTasks(pagination.current, pagination.pageSize, statusFilter, searchText);
      loadStats();
    } catch (error) {
      message.error('暂停任务失败');
    }
  };

  const handleResume = async (task: Task) => {
    try {
      await taskApi.resumeTask(task.id);
      message.success('任务已恢复');
      loadTasks(pagination.current, pagination.pageSize, statusFilter, searchText);
      loadStats();
    } catch (error) {
      message.error('恢复任务失败');
    }
  };

  const handleDelete = async (task: Task) => {
    try {
      await taskApi.deleteTask(task.id);
      message.success('任务已删除');
      loadTasks(pagination.current, pagination.pageSize, statusFilter, searchText);
      loadStats();
    } catch (error) {
      message.error('删除任务失败');
    }
  };

  const handleRunNow = async (task: Task) => {
    try {
      const result = await taskApi.runTaskNow(task.id);
      message.success(`任务已加入执行队列，执行ID: ${result.executionId.slice(0, 8)}`);
      loadStats();
    } catch (error) {
      message.error('立即执行失败');
    }
  };

  const handleViewLogs = (execution: Execution) => {
    setSelectedExecution(execution);
    setLogViewerVisible(true);
  };

  const getStatusTag = (status: TaskStatus) => {
    const statusConfig: Record<TaskStatus, { color: string; icon: React.ReactNode; text: string }> = {
      ACTIVE: { color: 'success', icon: <PlayCircleOutlined />, text: '运行中' },
      PAUSED: { color: 'default', icon: <PauseCircleOutlined />, text: '已暂停' },
      COMPLETED: { color: 'processing', icon: <CheckCircleOutlined />, text: '已完成' },
      FAILED: { color: 'error', icon: <CloseCircleOutlined />, text: '失败' },
    };
    const config = statusConfig[status];
    return (
      <Tag icon={config.icon} color={config.color}>
        {config.text}
      </Tag>
    );
  };

  const getExecutionStatusTag = (status: ExecutionStatus) => {
    const statusConfig: Record<ExecutionStatus, { color: string; icon: React.ReactNode; text: string }> = {
      PENDING: { color: 'default', icon: <ClockCircleOutlined />, text: '等待中' },
      RUNNING: { color: 'processing', icon: <SyncOutlined spin />, text: '执行中' },
      SUCCESS: { color: 'success', icon: <CheckCircleOutlined />, text: '成功' },
      FAILED: { color: 'error', icon: <CloseCircleOutlined />, text: '失败' },
      TIMEOUT: { color: 'warning', icon: <ExclamationCircleOutlined />, text: '超时' },
      CANCELLED: { color: 'default', icon: <CloseCircleOutlined />, text: '已取消' },
    };
    const config = statusConfig[status];
    return (
      <Tag icon={config.icon} color={config.color}>
        {config.text}
      </Tag>
    );
  };

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  const formatDuration = (ms: number): string => {
    const seconds = Math.floor(ms / 1000);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (days > 0) return `${days}天 ${hours}时 ${minutes}分`;
    if (hours > 0) return `${hours}时 ${minutes}分 ${secs}秒`;
    if (minutes > 0) return `${minutes}分 ${secs}秒`;
    return `${secs}秒`;
  };

  const getProgressColor = (percent: number): string => {
    if (percent < 50) return 'success';
    if (percent < 80) return 'normal';
    if (percent < 95) return 'active';
    return 'exception';
  };

  const renderExecutorPanel = () => {
    if (!executorsLoading && executors.length === 0) {
      return (
        <Empty
          description={
            <Space direction="vertical" align="center">
              <Text type="secondary">暂无在线执行器</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                请确保 executor 进程已启动，并且可以连接到 Redis
              </Text>
            </Space>
          }
        />
      );
    }

    const onlineCount = executors.filter((e) => e.isOnline).length;
    const offlineCount = executors.length - onlineCount;
    const totalCpu = executors.reduce((sum, e) => sum + (e.isOnline ? e.cpuPercent : 0), 0);
    const totalMem = executors.reduce((sum, e) => sum + (e.isOnline ? e.memoryRss : 0), 0);
    const totalActive = executors.reduce((sum, e) => sum + e.activeJobs, 0);
    const totalCompleted = executors.reduce((sum, e) => sum + e.completedJobs, 0);

    return (
      <>
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col xs={12} sm={6}>
            <Card size="small">
              <Statistic
                title="在线执行器"
                value={onlineCount}
                prefix={<CloudServerOutlined style={{ color: '#52c41a' }} />}
                suffix={offlineCount > 0 ? <Text type="secondary" style={{ fontSize: 14 }}>/{executors.length}</Text> : undefined}
                valueStyle={{ color: '#52c41a' }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={6}>
            <Card size="small">
              <Statistic
                title="平均 CPU 占用"
                value={onlineCount > 0 ? totalCpu / onlineCount : 0}
                precision={1}
                suffix="%"
                prefix={<SyncOutlined style={{ color: '#1890ff' }} />}
              />
            </Card>
          </Col>
          <Col xs={12} sm={6}>
            <Card size="small">
              <Statistic
                title="总内存占用"
                value={parseFloat((totalMem / 1024 / 1024).toFixed(1))}
                suffix="MB"
                prefix={<CodeOutlined style={{ color: '#722ed1' }} />}
              />
            </Card>
          </Col>
          <Col xs={12} sm={6}>
            <Card size="small">
              <Statistic
                title="执行中任务"
                value={totalActive}
                suffix={totalCompleted > 0 ? <Text type="secondary" style={{ fontSize: 14 }}> (累计 {totalCompleted})</Text> : undefined}
                prefix={<RocketOutlined style={{ color: '#fa8c16' }} />}
              />
            </Card>
          </Col>
        </Row>

        <Divider orientation="left" plain style={{ margin: '8px 0 16px' }}>
          <Text strong>执行器详情</Text>
        </Divider>

        <Row gutter={[16, 16]}>
          {executors.map((exec) => (
            <Col xs={24} lg={12} xl={8} key={exec.executorId}>
              <Card
                size="small"
                style={{
                  opacity: exec.isOnline ? 1 : 0.6,
                  borderColor: exec.isOnline ? undefined : '#ffccc7',
                }}
                title={
                  <Space>
                    <Badge
                      status={exec.isOnline ? 'success' : 'default'}
                      text={
                        <Text strong style={{ fontSize: 14 }}>
                          {exec.hostname}
                          {exec.isOnline ? '' : '（离线）'}
                        </Text>
                      }
                    />
                  </Space>
                }
                extra={
                  <Tag color={exec.activeJobs > 0 ? 'processing' : 'default'}>
                    {exec.activeJobs > 0 ? `${exec.activeJobs} 个运行中` : '空闲'}
                  </Tag>
                }
              >
                <Descriptions column={2} size="small" bordered style={{ marginBottom: 12 }}>
                  <Descriptions.Item label="PID" span={1}>
                    {exec.pid}
                  </Descriptions.Item>
                  <Descriptions.Item label="ID" span={1}>
                    <Text code copyable style={{ fontSize: 12 }}>
                      {exec.executorId.slice(0, 8)}
                    </Text>
                  </Descriptions.Item>
                  <Descriptions.Item label="平台" span={1}>
                    {exec.platform}/{exec.arch}
                  </Descriptions.Item>
                  <Descriptions.Item label="Node" span={1}>
                    {exec.nodeVersion}
                  </Descriptions.Item>
                  <Descriptions.Item label="运行时间" span={2}>
                    {formatDuration(exec.uptime)}
                  </Descriptions.Item>
                </Descriptions>

                <div style={{ marginBottom: 8 }}>
                  <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      CPU 占用
                    </Text>
                    <Text strong style={{ fontSize: 12 }}>
                      {exec.cpuPercent}%
                    </Text>
                  </Space>
                  <Progress
                    percent={Math.min(100, exec.cpuPercent)}
                    status={getProgressColor(exec.cpuPercent) as any}
                    showInfo={false}
                    size="small"
                  />
                </div>

                <div style={{ marginBottom: 8 }}>
                  <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      内存占用 (RSS)
                    </Text>
                    <Text strong style={{ fontSize: 12 }}>
                      {formatBytes(exec.memoryRss)} ({exec.memoryPercent}%)
                    </Text>
                  </Space>
                  <Progress
                    percent={Math.min(100, exec.memoryPercent)}
                    status={getProgressColor(exec.memoryPercent) as any}
                    showInfo={false}
                    size="small"
                  />
                </div>

                <Row gutter={8} style={{ marginTop: 12 }}>
                  <Col span={8}>
                    <Card size="small" style={{ textAlign: 'center', padding: 4 }}>
                      <Statistic
                        value={exec.activeJobs}
                        valueStyle={{ fontSize: 16 }}
                        title={<Text type="secondary" style={{ fontSize: 11 }}>执行中</Text>}
                      />
                    </Card>
                  </Col>
                  <Col span={8}>
                    <Card size="small" style={{ textAlign: 'center', padding: 4 }}>
                      <Statistic
                        value={exec.completedJobs}
                        valueStyle={{ fontSize: 16, color: '#52c41a' }}
                        title={<Text type="secondary" style={{ fontSize: 11 }}>已完成</Text>}
                      />
                    </Card>
                  </Col>
                  <Col span={8}>
                    <Card size="small" style={{ textAlign: 'center', padding: 4 }}>
                      <Statistic
                        value={exec.failedJobs}
                        valueStyle={{ fontSize: 16, color: exec.failedJobs > 0 ? '#ff4d4f' : undefined }}
                        title={<Text type="secondary" style={{ fontSize: 11 }}>失败</Text>}
                      />
                    </Card>
                  </Col>
                </Row>

                <div style={{ marginTop: 12, textAlign: 'right' }}>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    最后心跳: {dayjs(exec.timestamp).format('HH:mm:ss')}
                  </Text>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      </>
    );
  };

  const taskColumns: ColumnsType<Task> = [
    {
      title: '任务名称',
      dataIndex: 'name',
      key: 'name',
      width: 180,
      render: (text: string, record) => (
        <Space>
          <Text strong>{text}</Text>
          {record.status === 'ACTIVE' && <Badge status="processing" />}
        </Space>
      ),
    },
    {
      title: 'Cron 表达式',
      dataIndex: 'cronExpression',
      key: 'cronExpression',
      width: 150,
      render: (text: string) => <Tag color="blue">{text}</Tag>,
    },
    {
      title: '执行命令',
      dataIndex: 'command',
      key: 'command',
      ellipsis: true,
      render: (text: string) => (
        <Tooltip title={text}>
          <Text code>{text}</Text>
        </Tooltip>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: TaskStatus) => getStatusTag(status),
    },
    {
      title: '执行次数',
      dataIndex: ['_count', 'executions'],
      key: 'executions',
      width: 90,
      render: (count: number) => count || 0,
    },
    {
      title: '依赖',
      dataIndex: ['_count', 'dependsOn'],
      key: 'deps',
      width: 80,
      render: (count: number, record: Task) => {
        const depCount = count || 0;
        const dependentCount = record._count?.dependents || 0;
        if (depCount === 0 && dependentCount === 0) {
          return <Text type="secondary">-</Text>;
        }
        return (
          <Space size={2} direction="vertical">
            {depCount > 0 && (
              <Tooltip title={`依赖 ${depCount} 个前置任务`}>
                <Tag color="blue" style={{ margin: 0 }}>↑ {depCount}</Tag>
              </Tooltip>
            )}
            {dependentCount > 0 && (
              <Tooltip title={`有 ${dependentCount} 个任务依赖它`}>
                <Tag color="purple" style={{ margin: 0 }}>↓ {dependentCount}</Tag>
              </Tooltip>
            )}
          </Space>
        );
      },
    },
    {
      title: '上次执行',
      dataIndex: 'lastRunAt',
      key: 'lastRunAt',
      width: 160,
      render: (time?: string) => (time ? dayjs(time).format('YYYY-MM-DD HH:mm:ss') : '-'),
    },
    {
      title: '下次执行',
      dataIndex: 'nextRunAt',
      key: 'nextRunAt',
      width: 160,
      render: (_: string | undefined, record: Task) =>
        record.status === 'ACTIVE' && record.nextRunAt ? dayjs(record.nextRunAt).format('YYYY-MM-DD HH:mm:ss') : '-',
    },
    {
      title: '超时',
      dataIndex: 'timeout',
      key: 'timeout',
      width: 80,
      render: (timeout: number) => `${timeout / 1000}s`,
    },
    {
      title: '操作',
      key: 'action',
      width: 260,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="立即执行">
            <Button
              type="text"
              icon={<RocketOutlined />}
              size="small"
              onClick={() => handleRunNow(record)}
            />
          </Tooltip>
          {record.status === 'ACTIVE' ? (
            <Tooltip title="暂停">
              <Button
                type="text"
                icon={<PauseCircleOutlined />}
                size="small"
                onClick={() => handlePause(record)}
              />
            </Tooltip>
          ) : record.status === 'PAUSED' ? (
            <Tooltip title="恢复">
              <Button
                type="text"
                icon={<PlayCircleOutlined />}
                size="small"
                onClick={() => handleResume(record)}
              />
            </Tooltip>
          ) : null}
          <Tooltip title="编辑">
            <Button
              type="text"
              icon={<EditOutlined />}
              size="small"
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
          <Popconfirm
            title="确定删除此任务？"
            description="删除后将无法恢复，相关执行历史会被保留。"
            onConfirm={() => handleDelete(record)}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Tooltip title="删除">
              <Button type="text" danger icon={<DeleteOutlined />} size="small" />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const executionColumns: ColumnsType<Execution> = [
    {
      title: '执行ID',
      dataIndex: 'id',
      key: 'id',
      width: 120,
      render: (id: string) => <Text code>{id.slice(0, 8)}</Text>,
    },
    {
      title: '任务名称',
      dataIndex: ['task', 'name'],
      key: 'taskName',
      width: 150,
      render: (name: string, record) => name || record.taskId,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: ExecutionStatus) => getExecutionStatusTag(status),
    },
    {
      title: '开始时间',
      dataIndex: 'startedAt',
      key: 'startedAt',
      width: 160,
      render: (time?: string) => (time ? dayjs(time).format('YYYY-MM-DD HH:mm:ss') : '-'),
    },
    {
      title: '结束时间',
      dataIndex: 'endedAt',
      key: 'endedAt',
      width: 160,
      render: (time?: string) => (time ? dayjs(time).format('YYYY-MM-DD HH:mm:ss') : '-'),
    },
    {
      title: '耗时',
      dataIndex: 'duration',
      key: 'duration',
      width: 100,
      render: (duration?: number) => (duration !== undefined ? `${duration}ms` : '-'),
    },
    {
      title: '退出码',
      dataIndex: 'exitCode',
      key: 'exitCode',
      width: 80,
      render: (code?: number) => (code !== undefined ? code : '-'),
    },
    {
      title: '错误信息',
      dataIndex: 'error',
      key: 'error',
      ellipsis: true,
      render: (error?: string) => (error ? <Text type="danger">{error}</Text> : '-'),
    },
    {
      title: '操作',
      key: 'action',
      width: 100,
      fixed: 'right',
      render: (_, record) => (
        <Tooltip title="查看日志">
          <Button
            type="text"
            icon={<FileTextOutlined />}
            size="small"
            onClick={() => handleViewLogs(record)}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header className="page-header" style={{ background: '#fff', padding: '16px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Space>
            <SyncOutlined spin style={{ fontSize: 24, color: '#1890ff' }} />
            <Title level={3} style={{ margin: 0 }}>
              定时任务管理系统
            </Title>
          </Space>
          <Space>
            <Text type="secondary">
              {stats ? (
                <Space>
                  <Badge status="processing" text={`${stats.tasks.active} 个运行中`} />
                  <Badge status="default" text={`${stats.tasks.paused} 个已暂停`} />
                </Space>
              ) : (
                '加载中...'
              )}
            </Text>
          </Space>
        </div>
      </Header>

      <Content className="content-wrapper">
        {stats && (
          <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
            <Col xs={12} sm={6}>
              <Card className="stats-card">
                <Statistic
                  title="任务总数"
                  value={stats.tasks.total}
                  prefix={<ClockCircleOutlined />}
                  valueStyle={{ color: '#1890ff' }}
                />
              </Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card className="stats-card">
                <Statistic
                  title="执行总数"
                  value={stats.executions.total}
                  prefix={<SyncOutlined />}
                  valueStyle={{ color: '#722ed1' }}
                />
              </Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card className="stats-card">
                <Statistic
                  title="执行成功"
                  value={stats.executions.success}
                  prefix={<CheckCircleOutlined />}
                  valueStyle={{ color: '#52c41a' }}
                />
              </Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card className="stats-card">
                <Statistic
                  title="成功率"
                  value={stats.executions.successRate}
                  suffix="%"
                  precision={1}
                  valueStyle={{
                    color: stats.executions.successRate >= 90 ? '#52c41a' : stats.executions.successRate >= 70 ? '#faad14' : '#ff4d4f',
                  }}
                />
              </Card>
            </Col>
          </Row>
        )}

        <Card>
          <Tabs activeKey={activeTab} onChange={setActiveTab}>
            <TabPane tab="任务管理" key="tasks">
              <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
                <Space>
                  <Search
                    placeholder="搜索任务名称或命令"
                    allowClear
                    style={{ width: 300 }}
                    onSearch={handleSearch}
                  />
                  <Select
                    placeholder="按状态筛选"
                    allowClear
                    style={{ width: 150 }}
                    onChange={handleStatusFilter}
                    value={statusFilter}
                  >
                    <Option value="ACTIVE">运行中</Option>
                    <Option value="PAUSED">已暂停</Option>
                    <Option value="COMPLETED">已完成</Option>
                    <Option value="FAILED">失败</Option>
                  </Select>
                  <Button icon={<ReloadOutlined />} onClick={() => loadTasks(pagination.current, pagination.pageSize, statusFilter, searchText)}>
                    刷新
                  </Button>
                </Space>
                <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
                  新建任务
                </Button>
              </Space>

              <Table
                columns={taskColumns}
                dataSource={tasks}
                rowKey="id"
                loading={loading}
                scroll={{ x: 1200 }}
                pagination={{
                  ...pagination,
                  showSizeChanger: true,
                  showQuickJumper: true,
                  showTotal: (total) => `共 ${total} 条记录`,
                  onChange: handleTableChange,
                }}
              />
            </TabPane>

            <TabPane tab="执行历史" key="executions">
              <Space style={{ marginBottom: 16 }}>
                <Button icon={<ReloadOutlined />} onClick={() => loadExecutions()}>
                  刷新
                </Button>
              </Space>

              <Table
                columns={executionColumns}
                dataSource={executions}
                rowKey="id"
                scroll={{ x: 1200 }}
                pagination={{
                  ...executionPagination,
                  showSizeChanger: true,
                  showQuickJumper: true,
                  showTotal: (total) => `共 ${total} 条记录`,
                  onChange: handleExecutionTableChange,
                }}
              />
            </TabPane>

            <TabPane
              tab={
                <Space>
                  <CloudServerOutlined />
                  执行器监控
                  {executors.filter((e) => e.isOnline).length > 0 && (
                    <Badge
                      count={executors.filter((e) => e.isOnline).length}
                      style={{ backgroundColor: '#52c41a' }}
                      offset={[4, 2]}
                    />
                  )}
                </Space>
              }
              key="executors"
            >
              <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
                <Text type="secondary">
                  每 5 秒自动刷新，也会通过 WebSocket 实时更新
                </Text>
                <Button
                  icon={<ReloadOutlined />}
                  onClick={loadExecutors}
                  loading={executorsLoading}
                >
                  刷新
                </Button>
              </Space>

              {renderExecutorPanel()}
            </TabPane>
          </Tabs>
        </Card>
      </Content>

      <TaskFormModal
        open={modalVisible}
        task={editingTask}
        onCancel={() => setModalVisible(false)}
        onSuccess={() => {
          loadTasks(pagination.current, pagination.pageSize, statusFilter, searchText);
          loadStats();
        }}
      />

      <LogViewer
        open={logViewerVisible}
        execution={selectedExecution}
        onCancel={() => setLogViewerVisible(false)}
      />
    </Layout>
  );
};

export default App;
