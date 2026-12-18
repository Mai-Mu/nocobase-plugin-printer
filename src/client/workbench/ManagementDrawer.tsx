import React from 'react';
import { Button, Drawer, Space } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';

export const drawerForm = {
  layout: 'horizontal',
  labelAlign: 'right',
  labelCol: { flex: '116px' },
  wrapperCol: { flex: '1 1 0' },
  labelWrap: true,
  colon: true,
} as const;

export const drawerGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
  gap: '16px 24px',
};

interface DrawerProps {
  title: React.ReactNode;
  busy: boolean;
  onClose: () => void;
  onSave?: () => void;
  okText?: string;
  children: React.ReactNode;
}

export function ManagementDrawer({ title, busy, onClose, onSave, okText, children }: DrawerProps) {
  const t = useT();
  return (
    <Drawer
      open
      width="min(1060px, 94vw)"
      title={title}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
      onClose={onClose}
      extra={
        <Space>
          <Button disabled={busy} onClick={onClose}>
            {onSave ? t('Cancel') : t('关闭')}
          </Button>
          {onSave && (
            <Button type="primary" loading={busy} onClick={onSave}>
              {okText ?? t('Save')}
            </Button>
          )}
        </Space>
      }
    >
      {children}
    </Drawer>
  );
}

export function DrawerSection({
  icon,
  title,
  extra,
  first,
  children,
}: {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  extra?: React.ReactNode;
  first?: boolean;
  children: React.ReactNode;
}) {
  const ut = useKitTheme();
  return (
    <section style={first ? undefined : { borderTop: '1px solid ' + ut.border, paddingTop: 20, marginTop: 20 }}>
      {title && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {icon && <span style={{ color: ut.accent, fontSize: 15 }}>{icon}</span>}
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: ut.text }}>{title}</h3>
          {extra && <div style={{ marginInlineStart: 'auto' }}>{extra}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
