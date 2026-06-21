import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Modal, Button, Space, Typography, Tag, Empty, Spin } from 'antd';
import { ReloadOutlined, PauseOutlined, CaretRightOutlined, DownloadOutlined } from '@ant-design/icons';
import { LogMessage, Execution } from '../types';
import { wsService } from '../services/websocket';
import { executionApi } from '../services/api';

const { Title, Text } = Typography;

interface LogViewerProps {
  open: boolean;
  execution: Execution | null;
  onCancel: () => void;
}

const LogViewer: React.FC<LogViewerProps> = ({ open, execution, onCancel }) => {
  const [logs, setLogs] = useState<LogMessage[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [loading, setLoading] = useState(false);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);

  const handleLog = useCallback((log: LogMessage) => {
    if (!isPaused) {
      setLogs((prev) => [...prev, log]);
    }
  }, [isPaused]);

  useEffect(() => {
    if (open && execution) {
      setLogs([]);
      setIsPaused(false);
      loadHistoricalLogs(execution.id);
      wsService.subscribeToLogs(execution.id, handleLog);

      return () => {
        wsService.unsubscribeFromLogs(execution.id, handleLog);
      };
    }
  }, [open, execution, handleLog]);

  useEffect(() => {
    if (autoScrollRef.current && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  const handleScroll = () => {
    if (logContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = logContainerRef.current;
      autoScrollRef.current = scrollTop + clientHeight >= scrollHeight - 50;
    }
  };

  const loadHistoricalLogs = async (executionId: string) => {
    setLoading(true);
    try {
      const result = await executionApi.getExecutionLogs(executionId);
      const historicalLogs: LogMessage[] = (result.logs || []).map((msg, index) => ({
        executionId,
        taskId: execution?.taskId || '',
        timestamp: Date.now() - (result.logs!.length - index) * 1000,
        level: 'info',
        message: msg,
      }));
      setLogs(historicalLogs);
    } catch (error) {
      console.error('Failed to load historical logs:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setLogs([]);
  };

  const handleDownload = () => {
    const content = logs.map((log) => `[${new Date(log.timestamp).toISOString()}] [${log.level.toUpperCase()}] ${log.message}`).join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `execution-${execution?.id}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatTime = (timestamp: number): string => {
    return new Date(timestamp).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  };

  const getStatusColor = (status: string): string => {
    const colors: Record<string, string> = {
      PENDING: 'default',
      RUNNING: 'processing',
      SUCCESS: 'success',
      FAILED: 'error',
      TIMEOUT: 'warning',
      CANCELLED: 'default',
    };
    return colors[status] || 'default';
  };

  const getLogClass = (log: LogMessage): string => {
    let cls = 'log-line log-info';
    if (log.level === 'error') cls = 'log-line log-error';
    if (log.level === 'warn') cls = 'log-line log-warn';
    if (log.stream === 'stdout') cls += ' log-stdout';
    if (log.stream === 'stderr') cls += ' log-stderr';
    return cls;
  };

  if (!execution) return null;

  return (
    <Modal
      title={
        <Space>
          <Title level={5} style={{ margin: 0 }}>
            执行日志
          </Title>
          <Tag color={getStatusColor(execution.status)}>{execution.status}</Tag>
          <Text type="secondary" style={{ fontSize: 12 }}>
            #{execution.id.slice(0, 8)}
          </Text>
        </Space>
      }
      open={open}
      onCancel={onCancel}
      width={900}
      footer={null}
      destroyOnClose
    >
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text type="secondary">
            任务: {execution.task?.name || execution.taskId}
            {execution.duration !== undefined && ` | 耗时: ${execution.duration}ms`}
          </Text>
          <Space>
            <Button
              size="small"
              icon={isPaused ? <CaretRightOutlined /> : <PauseOutlined />}
              onClick={() => setIsPaused(!isPaused)}
            >
              {isPaused ? '继续' : '暂停'}
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => loadHistoricalLogs(execution.id)}
            >
              刷新
            </Button>
            <Button size="small" onClick={handleClear}>
              清空
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={handleDownload}
              disabled={logs.length === 0}
            >
              下载
            </Button>
          </Space>
        </div>

        <div
          ref={logContainerRef}
          className="log-container"
          onScroll={handleScroll}
        >
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <Spin tip="加载日志中..." />
            </div>
          ) : logs.length === 0 ? (
            <Empty
              description="暂无日志"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              style={{ padding: '40px' }}
            />
          ) : (
            logs.map((log, index) => (
              <div key={index} className={getLogClass(log)}>
                <span className="timestamp">{formatTime(log.timestamp)}</span>
                <span style={{ marginRight: 8 }}>
                  [{log.level.toUpperCase()}]
                </span>
                {log.message}
              </div>
            ))
          )}
        </div>

        {isPaused && (
          <div style={{ textAlign: 'center' }}>
            <Tag color="warning">日志已暂停更新，新日志将在恢复后显示</Tag>
          </div>
        )}
      </Space>
    </Modal>
  );
};

export default LogViewer;
