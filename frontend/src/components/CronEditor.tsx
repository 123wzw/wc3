import React, { useState, useMemo } from 'react';
import { Select, Input, Button, Space, Typography, Card, Tag } from 'antd';
import { parseExpression } from 'cron-parser';

const { Text, Title } = Typography;
const { Option } = Select;

interface CronEditorProps {
  value: string;
  onChange: (value: string) => void;
}

const cronPresets = [
  { label: '每分钟', value: '* * * * *', description: '每分钟执行一次' },
  { label: '每小时', value: '0 * * * *', description: '每小时整点执行' },
  { label: '每天零点', value: '0 0 * * *', description: '每天凌晨 00:00 执行' },
  { label: '每天早8点', value: '0 8 * * *', description: '每天早上 08:00 执行' },
  { label: '每周一早9点', value: '0 9 * * 1', description: '每周一早上 09:00 执行' },
  { label: '每月1号零点', value: '0 0 1 * *', description: '每月 1 号凌晨 00:00 执行' },
  { label: '工作日早9点', value: '0 9 * * 1-5', description: '周一至周五早上 09:00 执行' },
];

const CronEditor: React.FC<CronEditorProps> = ({ value, onChange }) => {
  const [manualMode, setManualMode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => {
    if (!value) {
      return { valid: false, nextRuns: [] };
    }
    try {
      const interval = parseExpression(value);
      const nextRuns: Date[] = [];
      for (let i = 0; i < 5; i++) {
        nextRuns.push(interval.next().toDate());
      }
      setError(null);
      return { valid: true, nextRuns };
    } catch (e: any) {
      setError(e.message);
      return { valid: false, nextRuns: [] };
    }
  }, [value]);

  const formatDate = (date: Date): string => {
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div>
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Space.Compact style={{ width: '100%' }}>
          <Select
            style={{ width: '60%' }}
            placeholder="选择预设或自定义"
            value={manualMode ? undefined : value}
            onChange={(val) => {
              setManualMode(false);
              onChange(val);
            }}
            allowClear
          >
            {cronPresets.map((preset) => (
              <Option key={preset.value} value={preset.value}>
                <Space>
                  <Text strong>{preset.label}</Text>
                  <Tag color="blue">{preset.value}</Tag>
                </Space>
              </Option>
            ))}
          </Select>
          <Button onClick={() => setManualMode(!manualMode)}>
            {manualMode ? '使用预设' : '自定义'}
          </Button>
        </Space.Compact>

        {manualMode && (
          <Input
            placeholder="输入 Cron 表达式，如：0 9 * * 1-5"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            status={error ? 'error' : ''}
          />
        )}

        {error && (
          <Text type="danger">
            Cron 表达式格式错误：{error}
          </Text>
        )}

        {validation.valid && (
          <Card size="small" title="Cron 表达式说明">
            <Space direction="vertical" style={{ width: '100%' }} size="small">
              <Text>
                <Text strong>表达式：</Text>
                <Tag color="geekblue">{value}</Tag>
              </Text>
              <div>
                <Text strong>最近 5 次执行时间：</Text>
                <ul style={{ marginTop: 8, paddingLeft: 20 }}>
                  {validation.nextRuns.map((date, index) => (
                    <li key={index}>
                      <Text type="secondary">{formatDate(date)}</Text>
                    </li>
                  ))}
                </ul>
              </div>
            </Space>
          </Card>
        )}

        <Card size="small" title="Cron 表达式格式说明">
          <Text type="secondary" style={{ fontSize: 12 }}>
            <pre style={{ margin: 0, fontFamily: 'monospace' }}>
{`┌───────────── 分钟 (0 - 59)
│ ┌───────────── 小时 (0 - 23)
│ │ ┌───────────── 日期 (1 - 31)
│ │ │ ┌───────────── 月份 (1 - 12)
│ │ │ │ ┌───────────── 星期 (0 - 6，0 为周日)
│ │ │ │ │
* * * * *`}
            </pre>
            <p style={{ marginTop: 8 }}>
              常用符号：<br />
              <Text code>*</Text> 任意值 | <Text code>,</Text> 列表 | <Text code>-</Text> 范围 | <Text code>/</Text> 步长
            </p>
          </Text>
        </Card>
      </Space>
    </div>
  );
};

export default CronEditor;
