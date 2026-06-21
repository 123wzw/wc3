import React, { useEffect, useState } from 'react';
import { Modal, Form, Input, InputNumber, Switch, Select, Spin, message, Alert } from 'antd';
import CronEditor from './CronEditor';
import { Task, CreateTaskInput, UpdateTaskInput, PaginatedResponse } from '../types';
import { taskApi } from '../services/api';

const { TextArea } = Input;

interface TaskFormModalProps {
  open: boolean;
  task?: Task | null;
  onCancel: () => void;
  onSuccess: () => void;
}

interface FormValues {
  name: string;
  description?: string;
  cronExpression: string;
  command: string;
  args?: string;
  timeout: number;
  maxRetries: number;
  enabled: boolean;
  dependsOn?: string[];
}

const TaskFormModal: React.FC<TaskFormModalProps> = ({ open, task, onCancel, onSuccess }) => {
  const [form] = Form.useForm<FormValues>();
  const [loading, setLoading] = React.useState(false);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [allTasks, setAllTasks] = useState<Task[]>([]);

  useEffect(() => {
    if (!open) return;

    const fetchAll = async () => {
      setTasksLoading(true);
      try {
        const res: PaginatedResponse<Task> = await taskApi.getTasks(1, 1000);
        setAllTasks(res.data || []);
      } catch (err) {
        console.error('Failed to load tasks:', err);
      } finally {
        setTasksLoading(false);
      }
    };
    fetchAll();
  }, [open]);

  useEffect(() => {
    if (open && task) {
      const loadDeps = async () => {
        let deps: string[] = [];
        try {
          const depTasks = await taskApi.getTaskDependencies(task.id);
          deps = depTasks.map((t) => t.id);
        } catch (e) {
          console.error('Failed to load dependencies:', e);
        }
        form.setFieldsValue({
          name: task.name,
          description: task.description || '',
          cronExpression: task.cronExpression,
          command: task.command,
          args: task.args ? JSON.stringify(task.args, null, 2) : '',
          timeout: task.timeout / 1000,
          maxRetries: task.maxRetries,
          enabled: task.status === 'ACTIVE',
          dependsOn: deps,
        });
      };
      loadDeps();
    } else if (open) {
      form.resetFields();
      form.setFieldsValue({
        timeout: 30,
        maxRetries: 3,
        enabled: true,
        dependsOn: [],
      });
    }
  }, [open, task, form]);

  const handleSubmit = async (values: FormValues) => {
    setLoading(true);
    try {
      let args: Record<string, unknown> | undefined;
      if (values.args && values.args.trim()) {
        args = JSON.parse(values.args);
      }

      const dependsOn = values.dependsOn || [];
      const taskData: CreateTaskInput | UpdateTaskInput = {
        name: values.name,
        description: values.description || undefined,
        cronExpression: values.cronExpression,
        command: values.command,
        args,
        timeout: values.timeout * 1000,
        maxRetries: values.maxRetries,
        dependsOn,
      };

      if (task) {
        await taskApi.updateTask(task.id, taskData);
        message.success('任务更新成功');
      } else {
        await taskApi.createTask(taskData as CreateTaskInput);
        message.success('任务创建成功');
      }
      onSuccess();
      onCancel();
    } catch (error: any) {
      message.error(error.response?.data?.error || error.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  const validateJson = (_: unknown, value: string) => {
    if (!value || !value.trim()) {
      return Promise.resolve();
    }
    try {
      JSON.parse(value);
      return Promise.resolve();
    } catch {
      return Promise.reject(new Error('请输入有效的 JSON 格式'));
    }
  };

  return (
    <Modal
      title={task ? '编辑任务' : '创建任务'}
      open={open}
      onCancel={onCancel}
      onOk={() => form.submit()}
      confirmLoading={loading}
      width={700}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleSubmit}
        initialValues={{
          timeout: 30,
          maxRetries: 3,
          enabled: true,
        }}
      >
        <Form.Item
          name="name"
          label="任务名称"
          rules={[{ required: true, message: '请输入任务名称' }]}
        >
          <Input placeholder="请输入任务名称" />
        </Form.Item>

        <Form.Item name="description" label="任务描述">
          <TextArea rows={2} placeholder="请输入任务描述" />
        </Form.Item>

        <Form.Item
          name="cronExpression"
          label="Cron 表达式"
          rules={[{ required: true, message: '请输入 Cron 表达式' }]}
        >
          <Form.Item noStyle shouldUpdate={(prev, curr) => prev.cronExpression !== curr.cronExpression}>
            {({ getFieldValue }) => (
              <CronEditor
                value={getFieldValue('cronExpression') || ''}
                onChange={(val) => form.setFieldsValue({ cronExpression: val })}
              />
            )}
          </Form.Item>
        </Form.Item>

        <Form.Item
          name="command"
          label="执行命令"
          rules={[{ required: true, message: '请输入执行命令' }]}
          help="可以是任何可执行的命令，如：node script.js、python task.py 等"
        >
          <Input placeholder="例如：node /path/to/script.js" />
        </Form.Item>

        <Form.Item name="args" label="参数 (JSON 格式)" rules={[{ validator: validateJson }]}>
          <TextArea rows={4} placeholder='{"key": "value"}' />
        </Form.Item>

        <Form.Item
          name="timeout"
          label="超时时间 (秒)"
          rules={[{ required: true, message: '请输入超时时间' }]}
        >
          <InputNumber min={1} max={86400} style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item
          name="maxRetries"
          label="最大重试次数"
          rules={[{ required: true, message: '请输入最大重试次数' }]}
        >
          <InputNumber min={0} max={10} style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item name="dependsOn" label="前置依赖任务">
          {tasksLoading ? (
            <Spin tip="加载任务列表..." />
          ) : (
            <>
              <Alert
                message="任务依赖说明"
                description="本任务只有在所有被选中的前置任务执行成功后，才会被调度执行。后端会自动检测并阻止循环依赖。"
                type="info"
                showIcon
                style={{ marginBottom: 8 }}
              />
              <Select
                mode="multiple"
                placeholder="选择此任务依赖的前置任务（需等它们成功后才会执行）"
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: '100%' }}
              >
                {allTasks
                  .filter((t) => t.id !== task?.id)
                  .map((t) => (
                    <Select.Option key={t.id} value={t.id} label={`${t.name} (${t.status})`}>
                      {t.name} ({t.status})
                    </Select.Option>
                  ))}
              </Select>
            </>
          )}
        </Form.Item>

        <Form.Item name="enabled" label="启用状态" valuePropName="checked">
          <Switch checkedChildren="启用" unCheckedChildren="禁用" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default TaskFormModal;
