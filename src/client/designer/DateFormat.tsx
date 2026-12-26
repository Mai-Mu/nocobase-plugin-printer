import React, { useState } from 'react';
import { Help } from '../Help';
import { Alert, Button, Input, Modal, Space } from 'antd';
import { CodeOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { datePatterns, dateText, exampleDateScript, formatDateValue } from '../engine/date-derive';
import { CopyPrompt, Field, PresetInput } from './Controls';

const example = '2026-12-22T14:05:09';
const presets = datePatterns.map((value) => ({ value, label: value + ' → ' + dateText(example, value) }));
type Options = Record<string, any>;

function ScriptDialog({
  source,
  sample,
  onSave,
  onCancel,
}: {
  source?: string;
  sample?: string | number;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const theme = useKitTheme();
  const [script, setScript] = useState(source || exampleDateScript);
  const [test, setTest] = useState(String(sample == null || sample === '' ? example : sample));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: boolean }>();
  const prompt = [
    t('Prompt.request'),
    t('Date.Advanced'),
    'function(value, parts) {}',
    t('Date.Parameters'),
    t('Date.Return'),
    t('Prompt.runtime'),
    t('Prompt.requirement'),
  ].join('\n');
  async function run(apply = false) {
    setBusy(true);
    try {
      if (!script.trim()) throw new Error(t('Date.ScriptRequired'));
      if (!test.trim()) throw new Error(t('Date.TestRequired'));
      const raw = typeof sample === 'number' && Number.isFinite(Number(test)) ? Number(test) : test;
      const text = await formatDateValue(raw, { dateScript: script }, t);
      setResult({ text });
      if (apply) onSave(script);
    } catch (error) {
      setResult({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      width={620}
      title={
        <>
          {t('Date.Advanced')}
          <Help title={t('Date.Parameters') + ' ' + t('Date.Return')} />
        </>
      }
      onCancel={onCancel}
      confirmLoading={busy}
      okButtonProps={{ 'aria-label': t('应用') }}
      okText={t('应用')}
      onOk={() => run(true)}
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Field
          label={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>function(value, parts)</span>
              <Space size={4}>
                <Button
                  type="link"
                  size="small"
                  onClick={() => {
                    setScript(exampleDateScript);
                    setResult(undefined);
                  }}
                >
                  {t('Date.WeekExample')}
                </Button>
                <CopyPrompt label={t('Date.Advanced')} prompt={prompt} />
              </Space>
            </div>
          }
        >
          <Input.TextArea
            rows={7}
            aria-label={t('Date.Advanced')}
            spellCheck={false}
            value={script}
            disabled={busy}
            style={{ fontFamily: theme.fontMono }}
            onChange={(e) => {
              setScript(e.target.value);
              setResult(undefined);
            }}
          />
        </Field>
        <Field label={t('Date.Raw')}>
          <Space.Compact block>
            <Input
              value={test}
              aria-label={t('Date.Raw')}
              disabled={busy}
              onChange={(e) => {
                setTest(e.target.value);
                setResult(undefined);
              }}
            />
            <Button aria-label={t('Date.Test')} icon={<PlayCircleOutlined />} onClick={() => run()} loading={busy}>
              {t('Date.Test')}
            </Button>
          </Space.Compact>
        </Field>
        {result && (
          <Alert
            showIcon
            type={result.error ? 'error' : 'success'}
            message={result.error ? result.text : t('Date.Result') + ' · ' + (result.text || t('空值'))}
          />
        )}
      </Space>
    </Modal>
  );
}

export function DateFormat({ spec, onChange }: { spec: Options; onChange: (patch: Options) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ display: 'flex', gap: 6, flex: '1 1 auto', minWidth: 0 }}>
      {spec.dateScript ? (
        <Button style={{ flex: 1 }} icon={<CodeOutlined />} type="primary" ghost onClick={() => setOpen(true)}>
          {t('Date.Advanced')}
        </Button>
      ) : (
        <PresetInput
          label={t('格式')}
          options={presets}
          value={spec.format}
          placeholder="yyyy-MM-dd"
          onChange={(format) => onChange({ format })}
        />
      )}
      {spec.dateScript ? (
        <Button onClick={() => onChange({ dateScript: undefined })}>{t('Date.UsePattern')}</Button>
      ) : (
        <Button onClick={() => setOpen(true)}>{t('高级')} JS</Button>
      )}
      {open && (
        <ScriptDialog
          source={spec.dateScript}
          sample={spec.testData}
          onSave={(dateScript) => {
            onChange({ dateScript });
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
        />
      )}
    </div>
  );
}
