import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useAPIClient } from '@nocobase/client';
import { Alert, Button, Empty, Form, Input, Pagination, Radio, Select, Space, Tabs, Typography } from 'antd';
import { DownloadOutlined, PlayCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import { Help } from '../../Help';
import { inputCollection, type PrintInput, type Scene } from '../../../common/integration';
import { exportDpis, type OutputFormat, type RenderPage } from '../../../common/render';
import type { Match } from '../../actions/actions-derive';
import { newRequestId } from '../../scene/request-id';
import { useT } from '../../locale';
import { codeOptions, selectProps } from '../../fields-derive';
import { errorText } from '../../library-derive';
import { Copy } from './shared';
import { examples, sample, readExample } from './examples';

type Matches = { matches: Match[] };
type FileResult = {
  jobId: string;
  format: OutputFormat;
  mimeType: string;
  pageCount: number;
  templates: { code: string; publishedVersion?: number }[];
  pages: RenderPage[];
  files: { name: string; base64: string }[];
  warning?: string;
};

export function Debugger({ scenes, initialScene }: { scenes: Scene[]; initialScene?: string }) {
  const t = useT();
  const available = scenes.filter((s) => s.enabled);
  const [code, setCode] = useState(initialScene);
  const scene = available.find((s) => s.code === code) ?? available[0];
  if (!scene) return <Empty description={t('SDK.NoEnabled')} />;
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <Typography.Text strong>{t('SDK.Scene')}</Typography.Text>
        <Select
          {...selectProps}
          aria-label={t('SDK.Scene')}
          style={{ width: 'min(100%,340px)' }}
          value={scene.code}
          onChange={setCode}
          options={codeOptions(available)}
        />
        <Help title={t('SDK.DebugHint')} />
      </div>
      <Console key={scene.code + '-' + scene.revision} scene={scene} />
    </>
  );
}

function Console({ scene }: { scene: Scene }) {
  const t = useT();
  const ut = useKitTheme();
  const client = useAPIClient();
  const [records, setRecords] = useState(scene.input !== 'data');
  const [text, setText] = useState(records ? '' : sample(scene));
  const [template, setTemplate] = useState<string>();
  const [hits, setHits] = useState<Matches>();
  const [fmt, setFmt] = useState(scene.formats[0]);
  const [scope, setScope] = useState(scene.scope);
  const [dpi, setDpi] = useState(scene.dpi);
  const [result, setResult] = useState<FileResult>();
  const [elapsed, setElapsed] = useState<number>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);
  function reset(clear = false) {
    if (clear) {
      setTemplate(undefined);
      setHits(undefined);
    }
    setError('');
    setResult(undefined);
    setElapsed(undefined);
  }
  const input = useMemo<PrintInput>(() => {
    try {
      return {
        ...readExample(scene, records, text),
        templateCode: template,
        output: { format: fmt, scope, encoding: 'base64', ...(fmt === 'png' ? { dpi } : {}) },
      };
    } catch {
      return undefined;
    }
  }, [scene, records, text, template, fmt, scope, dpi]);
  async function send(action: 'match' | 'render') {
    if (active.current) return;
    reset();
    if (!input) {
      setError(t(records ? 'SDK.EnterIds' : 'SDK.InvalidJSON'));
      return;
    }
    const ctrl = new AbortController();
    active.current = ctrl;
    setBusy(action);
    const started = performance.now();
    try {
      const { output, ...values } = input;
      const reply = await client.request<{ data: FileResult | Matches }>({
        method: 'post',
        url: 'printerScene:' + action,
        timeout: 105000,
        signal: ctrl.signal,
        skipNotify: true,
        data: {
          ...values,
          debug: true,
          revision: scene.revision,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          ...(action === 'match' ? { templateCode: undefined } : { output }),
        },
      });
      if (ctrl.signal.aborted) return;
      if (action === 'match') {
        const data = reply.data.data as Matches;
        setHits(data);
        if (scene.printMode === 'manual') setTemplate(data.matches[0]?.code);
      } else setResult(reply.data.data as FileResult);
      setElapsed(Math.round(performance.now() - started));
    } catch (e) {
      if (!ctrl.signal.aborted) setError(errorText(e));
    } finally {
      active.current = undefined;
      if (!ctrl.signal.aborted) setBusy('');
    }
  }
  const manual = scene.printMode === 'manual';
  const canRender = !!fmt && (!manual || !!template);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,390px),1fr))', gap: 20 }}>
        <Form layout="vertical" disabled={!!busy}>
          <Form.Item label={t('SDK.Input')}>
            <Radio.Group
              value={records}
              onChange={({ target: { value } }) => {
                setRecords(value);
                setText(value ? '' : sample(scene));
                reset(true);
              }}
            >
              <Radio value={true} disabled={scene.input === 'data'}>
                {t('SDK.records')}
              </Radio>
              <Radio value={false} disabled={scene.input === 'records'}>
                {t('SDK.data')}
              </Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item
            label={records ? t(scene.serial ? 'Serial.Ids' : 'SDK.RecordIds') : t('SDK.Payload')}
            tooltip={records ? inputCollection(scene) : t('SDK.AllowedFields') + ' · ' + scene.dataFields.join(', ')}
          >
            <Input.TextArea
              autoSize={{ minRows: records ? 2 : 4, maxRows: 9 }}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                reset(true);
              }}
              aria-label={records ? t(scene.serial ? 'Serial.Ids' : 'SDK.RecordIds') : t('SDK.Payload')}
              style={{ fontFamily: ut.fontMono }}
              placeholder={records ? '101, 102' : '{}'}
            />
          </Form.Item>
          <Form.Item
            label={t('SDK.Matching')}
            tooltip={hits && !hits.matches.length ? t(manual ? 'SDK.NoCommon' : 'SDK.Mixed') : undefined}
          >
            <Space.Compact block>
              <Select
                {...selectProps}
                allowClear={!manual}
                aria-label={t('SDK.Matching')}
                disabled={!!busy || scene.printMode === 'fixed' || !hits?.matches.length}
                value={scene.printMode === 'fixed' ? scene.templateCodes[0] : template}
                placeholder={t(manual ? 'SDK.Choose' : 'SDK.auto')}
                options={hits?.matches.map((m) => ({
                  value: m.code,
                  label: m.name + ' · ' + m.code + ' · V' + m.publishedVersion,
                }))}
                onChange={(c) => {
                  setTemplate(c);
                  reset();
                }}
              />
              <Button icon={<SearchOutlined />} loading={busy === 'match'} onClick={() => send('match')}>
                {t('SDK.Match')}
              </Button>
            </Space.Compact>
          </Form.Item>
          {!!fmt && (
            <Form.Item label={t('SDK.Output')}>
              <Space wrap>
                <Radio.Group
                  optionType="button"
                  value={fmt}
                  options={scene.formats.map((value) => ({ value, label: value.toUpperCase() }))}
                  onChange={(e) => {
                    setFmt(e.target.value);
                    reset();
                  }}
                />
                {fmt === 'png' && (
                  <Select
                    aria-label={t('SDK.Dpi')}
                    value={dpi}
                    options={exportDpis.map((value) => ({ value, label: value + ' dpi' }))}
                    onChange={(v) => {
                      setDpi(v);
                      reset();
                    }}
                  />
                )}
                <Select
                  aria-label={t('SDK.Scope')}
                  value={scope}
                  options={['sheet', 'label'].map((value) => ({ value, label: t('SDK.' + value) }))}
                  onChange={(v) => {
                    setScope(v);
                    reset();
                  }}
                />
              </Space>
            </Form.Item>
          )}
          <Space wrap>
            {fmt ? (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                disabled={!canRender || !!busy}
                loading={busy === 'render'}
                onClick={() => send('render')}
              >
                {t('SDK.TestRender')}
              </Button>
            ) : (
              <Help title={t('SDK.MatchOnly')} />
            )}
            {elapsed != null && <Typography.Text type="secondary">{elapsed} ms</Typography.Text>}
          </Space>
        </Form>
        <div
          style={{
            background: ut.surfaceSubtle,
            border: '1px solid ' + ut.border,
            borderRadius: ut.radius,
            padding: 16,
            minHeight: 260,
            minWidth: 0,
            display: 'grid',
            alignContent: 'center',
          }}
        >
          {error ? (
            <Alert showIcon type="error" message={error} />
          ) : result ? (
            <Output result={result} />
          ) : hits ? (
            <div>
              <Typography.Text strong>
                {t('SDK.CommonTemplates')} · {hits.matches.length}
              </Typography.Text>
              {hits.matches.map((m) => (
                <p key={m.code}>
                  {m.name} · {m.code} · V{m.publishedVersion} · {m.count}/{m.total}
                </p>
              ))}
            </div>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('SDK.DebugEmpty')} />
          )}
        </div>
      </div>
      <Examples input={input} canRender={canRender} />
    </>
  );
}

function Examples({ input, canRender }: { input?: PrintInput; canRender: boolean }) {
  const t = useT();
  const ut = useKitTheme();
  const app = useApp();
  const [action, setAction] = useState<'render' | 'submit'>('render');
  const method = canRender ? action : 'match';
  const body = useMemo(() => {
    if (!input) return;
    if (method === 'match') {
      const { output, templateCode, ...source } = input;
      return source;
    }
    return method === 'submit' ? { ...input, requestId: newRequestId('example') } : input;
  }, [input, method]);
  const snippets = body && examples(body, app.getApiUrl('printerApi:' + method), app.getName());
  return (
    <div style={{ marginTop: 20 }}>
      <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
        <Space wrap>
          <Typography.Text strong>{t('SDK.Examples')}</Typography.Text>
          <Help title={t('SDK.ExampleHint')} />
          {snippets && canRender && (
            <Radio.Group
              size="small"
              optionType="button"
              value={action}
              onChange={(event) => setAction(event.target.value)}
              options={[
                { value: 'render', label: t('SDK.RenderExample') },
                { value: 'submit', label: t('SDK.SubmitExample') },
              ]}
            />
          )}
        </Space>
        {snippets && (
          <Space wrap>
            <Copy text={snippets.HTTP} label={t('SDK.CopyHTTP')} />
            <Copy text={snippets.cURL} label={t('SDK.CopyCurl')} />
          </Space>
        )}
      </Space>
      {!snippets ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('SDK.FillExample')} />
      ) : (
        <>
          <div style={{ marginTop: 8 }}>
            <Typography.Text type={method === 'submit' ? 'warning' : 'secondary'}>
              {t(
                method === 'submit'
                  ? 'SDK.SubmitExampleHint'
                  : method === 'match'
                    ? 'SDK.MatchExampleHint'
                    : 'SDK.RenderExampleHint',
              )}
            </Typography.Text>
          </div>
          <Tabs
            size="small"
            items={Object.entries(snippets).map(([key, code]) => ({
              key,
              label: key,
              children: (
                <pre
                  style={{
                    borderRadius: ut.radiusSm,
                    fontFamily: ut.fontMono,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    padding: 14,
                    background: ut.surfaceSubtle,
                    maxHeight: 340,
                    overflow: 'auto',
                  }}
                >
                  {code}
                </pre>
              ),
            }))}
          />
        </>
      )}
    </div>
  );
}

function Output({ result }: { result: FileResult }) {
  const t = useT();
  const [page, setPage] = useState(1);
  const [url, setUrl] = useState<string>();
  const file = result.files[page - 1];
  const size = result.pages[page - 1];
  useEffect(() => {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const link = URL.createObjectURL(new Blob([bytes], { type: result.mimeType }));
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [file, result.mimeType]);
  return (
    <>
      <Space wrap style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <Typography.Text strong>
          {result.templates.map((m) => m.code + ' V' + m.publishedVersion).join(', ')}
        </Typography.Text>
        <Button href={url} download={file.name} disabled={!url} icon={<DownloadOutlined />} size="small">
          {t('SDK.Download')}
        </Button>
      </Space>
      {result.warning && <Alert type="warning" showIcon message={result.warning} />}
      {url &&
        (result.format === 'html' ? (
          <iframe title="HTML" sandbox="" src={url} style={{ border: 0, width: '100%', height: 350 }} />
        ) : result.format === 'pdf' ? (
          <iframe title="PDF" src={url} style={{ border: 0, width: '100%', height: 350 }} />
        ) : (
          <img
            alt={t('SDK.TestRender')}
            src={url}
            style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', justifySelf: 'center' }}
          />
        ))}
      <Space direction="vertical" style={{ marginTop: 8 }}>
        {result.files.length > 1 && (
          <Pagination
            size="small"
            current={page}
            total={result.files.length}
            pageSize={1}
            showSizeChanger={false}
            onChange={setPage}
          />
        )}
        <Typography.Text>
          {result.pageCount} {t('SDK.Pages')} · {size.width} × {size.height} mm{' '}
          {size.widthPx && ' · ' + size.widthPx + ' × ' + size.heightPx + ' px'}
        </Typography.Text>
        <Typography.Text type="secondary" style={{ overflowWrap: 'anywhere' }}>
          {t('SDK.PreviewJob')} <span>{result.jobId}</span>
        </Typography.Text>
      </Space>
    </>
  );
}
