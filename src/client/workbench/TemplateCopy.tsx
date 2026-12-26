import React, { useState } from 'react';
import { Help } from '../Help';
import { Alert, Checkbox, Form, Input, Modal, Radio, Space } from 'antd';
import { errorText, LibraryAPI, Summary } from '../library-derive';
import { useT } from '../locale';

export function TemplateCopy({
  row,
  api,
  onClose,
  onCopied,
}: {
  row: Summary;
  api: LibraryAPI;
  onClose: () => void;
  onCopied: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(() => row.name.slice(0, 100) + ' · ' + t('Copy'));
  const [source, setSource] = useState<'published' | 'draft'>(row.publishedVersion ? 'published' : 'draft');
  const [copyType, setType] = useState(true);
  const [copyRules, setRules] = useState(true);
  const [copyLayout, setLayout] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function copy() {
    if (busy || !name.trim()) return;
    setError('');
    setBusy(true);
    try {
      await api.write('copy', {
        id: row.id,
        version: row.version,
        name: name.trim(),
        source,
        copyType,
        copyRules: copyType && copyRules,
        copyLayout,
      });
      onCopied();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={
        <>
          {t('Duplicate')}
          <Help title={t('Library.CopyHint')} />
        </>
      }
      confirmLoading={busy}
      okText={t('Library.ConfirmCopy')}
      okButtonProps={{ disabled: !name.trim() }}
      onOk={copy}
      cancelText={t('Cancel')}
      cancelButtonProps={{ disabled: busy }}
      onCancel={busy ? undefined : onClose}
      closable={!busy}
    >
      <Form component="div" layout="vertical" disabled={busy}>
        <Form.Item label={t('Template name')} required>
          <Input
            aria-label={t('Template name')}
            autoFocus
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Form.Item>
        {row.publishedVersion > 0 && row.hasDraft && (
          <Form.Item label={t('Library.CopySource')}>
            <Radio.Group value={source} onChange={(e) => setSource(e.target.value)}>
              <Radio value="published">
                {t('Library.LiveSource')} V{row.publishedVersion}
              </Radio>
              <Radio value="draft">{t('Library.LatestDraft')}</Radio>
            </Radio.Group>
          </Form.Item>
        )}
        <Form.Item label={t('Library.CopyConfiguration')} style={{ marginBottom: 12 }}>
          <Space direction="vertical">
            <Checkbox
              checked={copyType}
              onChange={(e) => {
                setType(e.target.checked);
                if (!e.target.checked) setRules(false);
              }}
            >
              {t('Library.CopyType')}
            </Checkbox>
            <Checkbox checked={copyRules} disabled={busy || !copyType} onChange={(e) => setRules(e.target.checked)}>
              {t('Library.CopyRules')}
            </Checkbox>
            <Checkbox checked={copyLayout} onChange={(e) => setLayout(e.target.checked)}>
              {t('Library.CopyLayout')}
            </Checkbox>
          </Space>
        </Form.Item>
      </Form>
      {error && <Alert style={{ marginTop: 12 }} type="error" showIcon message={error} />}
    </Modal>
  );
}
