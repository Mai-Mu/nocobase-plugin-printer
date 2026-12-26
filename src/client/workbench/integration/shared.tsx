import React from 'react';
import { Button, Input, Space, Typography, message } from 'antd';
import { CopyOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { Tag } from '@orchisky/client-kit/client';
import copy from 'copy-to-clipboard';
import type { PrinterAPI, PrinterCollection, Settings } from '../../../common/contracts';
import type { Scene } from '../../../common/integration';
import { useT } from '../../locale';

export const itemStyle = { marginBlockEnd: 0 };

export interface Props {
  api: PrinterAPI;
  settings: Settings;
  collections: PrinterCollection[];
  developer: boolean;
  initialScene?: string;
  revision: number;
  onDebug: (scene: string) => void;
}
export type Config = { scenes: Scene[] };
export type EditorProps<T> = Pick<Props, 'settings' | 'collections'> & {
  initial?: T;
  busy: boolean;
  close: () => void;
  save: (value: T) => void;
};

export function StatusTag({ enabled }: { enabled: boolean }) {
  const t = useT();
  return <Tag tone={enabled ? 'success' : 'neutral'} label={t(enabled ? '启用' : 'SDK.Disabled')} />;
}

export function Toolbar({
  value,
  change,
  create,
  label,
  placeholder,
  disabled,
}: {
  value: string;
  change: (v: string) => void;
  create?: () => void;
  label?: string;
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
      <Input
        prefix={<SearchOutlined />}
        aria-label={placeholder}
        style={{ width: 'min(100%,360px)' }}
        value={value}
        onChange={(e) => change(e.target.value)}
        allowClear
        placeholder={placeholder}
      />
      {create && (
        <Button
          type="primary"
          disabled={disabled}
          style={{ marginInlineStart: 'auto' }}
          icon={<PlusOutlined />}
          onClick={create}
        >
          {label}
        </Button>
      )}
    </div>
  );
}

export function Copy({ text, label }: { text: string; label?: string }) {
  const t = useT();
  return (
    <Button
      size="small"
      aria-label={label ?? t('SDK.Copy')}
      icon={<CopyOutlined />}
      onClick={() => (copy(text) ? message.success(t('Copied')) : message.error(t('Copy failed')))}
    >
      {label}
    </Button>
  );
}
export function Identifier({ title, code }: { title: string; code: string }) {
  return (
    <Space direction="vertical" size={0}>
      <Typography.Text strong>{title}</Typography.Text>
      <Space size={4}>
        <Typography.Text type="secondary" code>
          {code}
        </Typography.Text>
        <Copy text={code} />
      </Space>
    </Space>
  );
}
export const search = (input: string, fields: string[]) =>
  fields.join(' ').toLowerCase().includes(input.trim().toLowerCase());
export const paging = { pageSize: 20, hideOnSinglePage: true, showSizeChanger: false };
