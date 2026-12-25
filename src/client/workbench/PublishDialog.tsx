import React, { useMemo, useState } from 'react';
import { PrinterOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Space } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import type { Category } from '../../common/contracts';
import { errorText } from '../library-derive';
import { useT } from '../locale';
import { Layout, loadLayout, planSheet } from '../print/layout-derive';

interface PublishProps {
  open: boolean;
  name: string;
  category: Category;
  enabled: boolean;
  published: number;
  restoredFrom?: number;
  panels: any[];
  layout?: Layout;
  busy: boolean;
  onTrial: () => void;
  onCancel: () => void;
  onPublish: (value: { note: string; enableOnPublish: boolean }) => void;
}

export function PublishDialog({
  open,
  name,
  category,
  enabled,
  published,
  restoredFrom,
  panels,
  layout,
  busy,
  onTrial,
  onCancel,
  onPublish,
}: PublishProps) {
  const t = useT();
  const ut = useKitTheme();
  const [note, setNote] = useState(() =>
    restoredFrom ? t('Version.RestoredFrom', { version: restoredFrom }) : published ? '' : t('Version.First'),
  );
  const [enable, setEnable] = useState(false);
  // 只校验画板结构和拼版尺寸。打开发布对话框不启动 HiPrint。
  const problem = useMemo(() => {
    if (!name.trim()) return t('Enter a template name');
    if (!panels.length) return t('Provide at least one panel in panels');
    for (const [index, panel] of panels.entries()) {
      const label = { width: Number(panel.width), height: Number(panel.height) };
      try {
        if (!panel.printElements?.length) throw new Error(t('Version.EmptyPanel'));
        planSheet(label, loadLayout(label, layout), t);
      } catch (e) {
        return t('画板') + ' ' + (index + 1) + ' · ' + errorText(e);
      }
    }
  }, [name, panels, layout, t]);
  const confirm = () => {
    if (!busy && !problem && note.trim()) onPublish({ note: note.trim(), enableOnPublish: !published && enable });
  };
  return (
    <Modal
      open={open}
      title={t('Version.Publish') + ' · V' + (published + 1)}
      onCancel={onCancel}
      closable={!busy}
      maskClosable={false}
      keyboard={!busy}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<PrinterOutlined />} onClick={onTrial} disabled={busy || !!problem}>
            {t('Print.Trial')}
          </Button>
          <Space>
            <Button onClick={onCancel} disabled={busy}>
              {t('Cancel')}
            </Button>
            <Button type="primary" loading={busy} onClick={confirm} disabled={!!problem || !note.trim()}>
              {t('Version.ConfirmPublish')}
            </Button>
          </Space>
        </div>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div style={{ overflowWrap: 'anywhere' }}>
          <strong>{name}</strong>
          <span style={{ color: ut.textSecondary }}>
            {' · '}
            {t(category === 'DOCUMENT' ? '单据' : '标签')}
            {layout?.enabled && ' · ' + t('Print.Join') + ' ' + layout.x + ' × ' + layout.y}
          </span>
        </div>
        {problem ? (
          <Alert type="error" showIcon message={problem} />
        ) : (
          <Alert
            type="info"
            showIcon
            message={t((published ? enabled : enable) ? 'Version.Live' : 'Version.Inactive')}
          />
        )}
        <label style={{ display: 'grid', gap: 6 }}>
          <span>{t('Version.Note')}</span>
          <Input.TextArea
            aria-label={t('Version.Note')}
            autoFocus
            value={note}
            disabled={busy}
            maxLength={500}
            showCount
            rows={3}
            placeholder={t('Version.Describe')}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {!published && (
          <Checkbox checked={enable} disabled={busy} onChange={(e) => setEnable(e.target.checked)}>
            {t('Version.Enable')}
          </Checkbox>
        )}
      </div>
    </Modal>
  );
}
