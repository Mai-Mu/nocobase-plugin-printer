import type { Settings, PrinterCollection, FieldNode } from '../../common/contracts';
import { typeFields } from '../fields-derive';
import { TemplateOptions } from './TemplateOptions';
import { PickData } from './PickData';
import React, { useMemo, useRef, useState } from 'react';
import {
  AppstoreOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  CodeOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  PrinterOutlined,
  SaveOutlined,
  SettingOutlined,
  TagOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Alert, Button, Drawer, Input, Modal, Space, Tooltip, message } from 'antd';
import copy from 'copy-to-clipboard';
import { DetailHeader, useKitTheme } from '@orchisky/client-kit/client';
import { Designer } from '../designer';
import { parsePrintRows, parseTemplate, serializeTemplate } from '../engine/template';
import { configOf, Draft, errorText, LibraryAPI, pack, unpack } from '../library-derive';
import { useT } from '../locale';
import { PrintDialog } from '../print';
import type { Layout, PrintMode } from '../print/layout-derive';

interface Props {
  api: LibraryAPI;
  settings: Settings;
  collections: PrinterCollection[];
  initial: Draft;
  onBack: () => void;
}

type Dialog = PrintMode | 'json' | 'data' | 'export';

export default function Editor({ api, initial, onBack, settings, collections }: Props) {
  const t = useT();
  const ut = useKitTheme();
  const [record, setRecord] = useState(initial.record);
  const [options, setOptions] = useState(false);
  const [picking, setPicking] = useState(false);
  const [config, setConfig] = useState(() => configOf(initial.record || initial.config));
  const fields = useMemo<FieldNode[]>(
    () => [
      ...typeFields(settings, collections, config.typeCode),
      { value: 'systemPrintedBy', label: t('打印人'), type: 'string' },
      { value: 'systemPrintedAt', label: t('打印时间'), type: 'date' },
      { value: 'printUserName', label: t('打印人姓名'), type: 'string' },
    ],
    [settings, collections, config.typeCode, t],
  );
  const [name, setName] = useState(initial.name);
  const [editingName, setEditingName] = useState<string>();
  const [source, setSource] = useState(initial.source);
  const [template, setTemplate] = useState(() => unpack(initial.source, t));
  const [index, setIndex] = useState(0);
  const panel = template.panels[index] ?? template.panels[0];
  const [data, setData] = useState(initial.data);
  const [dialog, setDialog] = useState<Dialog>();
  const [editing, setEditing] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, modalHolder] = Modal.useModal();
  const [toast, toastHolder] = message.useMessage();
  const input = useRef<HTMLInputElement>(null);
  const result = useMemo(() => pack(source, template), [source, template]);
  // 只比较会保存的内容。撤销回上次保存的版本时，状态栏也要恢复。
  const content = useMemo(() => JSON.stringify([result, config]), [result, config]);
  const [savedContent, setSavedContent] = useState(content);
  const dirty = content !== savedContent || (editingName ?? name).trim() !== (record?.name ?? initial.name);
  const unsaved = !record || dirty;
  const tone = busy ? ut.process : unsaved ? ut.danger : ut.success;
  const tint = busy ? ut.processWeak : unsaved ? ut.dangerWeak : ut.successWeak;
  const actionStyle = { fontSize: 15, height: 34, paddingInline: 10 };

  function finishRename() {
    const next = editingName?.trim();
    if (next) setName(next);
    else toast.warning(t('Enter a template name'));
    setEditingName(undefined);
  }

  function back() {
    if (!dirty) return onBack();
    modal.confirm({
      title: t('Discard unsaved changes?'),
      okText: t('Discard'),
      cancelText: t('Continue editing'),
      okButtonProps: { danger: true },
      onOk: onBack,
    });
  }

  async function saveTemplate(layout?: Layout) {
    if (!name.trim()) throw new Error(t('Enter a template name'));
    setBusy(true);
    try {
      const saved = await api.write(record ? 'update' : 'create', {
        ...config,
        id: record?.id,
        version: record?.version,
        name: name.trim(),
        template: result,
        ...(layout ? { layout, panelIndex: index } : {}),
      });
      setRecord(saved);
      const nextConfig = configOf(saved);
      setConfig(nextConfig);
      setName(saved.name);
      setSavedContent(JSON.stringify([result, nextConfig]));
      toast.success(t(layout ? 'Template and layout saved' : 'Template saved'));
    } finally {
      setBusy(false);
    }
  }

  async function saveLayout(layout: Layout) {
    try {
      if (!record || dirty) return await saveTemplate(layout);
      const saved = await api.write('saveLayout', {
        id: record.id,
        version: record.version,
        layout,
        panelIndex: index,
      });
      setRecord(saved);
      toast.success(t('Shared layout saved'));
    } catch (e) {
      throw new Error(errorText(e));
    }
  }

  function open(mode: Dialog) {
    setError('');
    if (mode === 'json') setEditing(JSON.stringify(result, null, 2));
    if (mode === 'data') setEditing(data);
    if (mode === 'export') setEditing(serializeTemplate(result));
    setDialog(mode);
  }

  function apply(batch = false) {
    try {
      if (dialog === 'data') {
        if (editing.trim()) parsePrintRows(editing, t);
        setData(editing);
      } else {
        const parsed = parseTemplate(editing, t);
        setSource(parsed.source);
        setTemplate(parsed.template);
        setIndex(0);
      }
      setDialog(batch ? 'batch' : undefined);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([editing], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (name.trim() || 'label') + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const title = dialog === 'data' ? t('Sample data') : dialog === 'export' ? t('Export template') : t('Template JSON');
  const editorOpen = dialog === 'data' || dialog === 'json' || dialog === 'export';
  return (
    <Drawer
      open
      placement="right"
      width="100%"
      closable={false}
      keyboard={false}
      styles={{
        body: {
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          background: ut.surface,
          minHeight: 0,
          overflow: 'hidden',
        },
      }}
    >
      {toastHolder}
      {modalHolder}
      <div
        style={{
          pointerEvents: busy ? 'none' : undefined,
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
        }}
      >
        <DetailHeader
          onBack={back}
          backLabel={t('Back to templates')}
          style={{ padding: '7px 14px', margin: 0, borderRadius: 0, borderWidth: '0 0 1px', gap: 10 }}
          icon={<TagOutlined style={{ color: ut.accent, fontSize: 21 }} />}
          title={
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                verticalAlign: 'middle',
                maxWidth: 'min(70vw, clamp(230px, 32vw, 560px))',
              }}
            >
              {editingName === undefined ? (
                <Tooltip title={t('Double-click to rename')}>
                  <button
                    type="button"
                    title={name}
                    onDoubleClick={() => setEditingName(name)}
                    onKeyDown={(event) => {
                      if (['Enter', 'F2', ' '].includes(event.key)) {
                        event.preventDefault();
                        setEditingName(name);
                      }
                    }}
                    style={{
                      cursor: 'text',
                      padding: 0,
                      border: 0,
                      background: 'transparent',
                      color: ut.text,
                      fontSize: 17,
                      fontWeight: 650,
                      fontFamily: 'inherit',
                      lineHeight: '30px',
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {name}
                  </button>
                </Tooltip>
              ) : (
                <Input
                  autoFocus
                  aria-label={t('Template name')}
                  maxLength={120}
                  style={{ fontWeight: 600, minWidth: 0, width: 210, fontSize: 16 }}
                  value={editingName}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setEditingName(e.target.value)}
                  onBlur={finishRename}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setEditingName(undefined);
                  }}
                  placeholder={t('Enter a template name')}
                />
              )}
              <span
                title={config.code}
                style={{
                  fontFamily: ut.fontMono,
                  fontSize: 12,
                  color: ut.textSecondary,
                  fontWeight: 400,
                  flexShrink: 0,
                  maxWidth: 'clamp(125px, 15vw, 224px)',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
              >
                {config.code || t('New template')}
              </span>
            </span>
          }
          actions={
            <Space wrap size={6}>
              <Button style={actionStyle} icon={<SettingOutlined />} onClick={() => setOptions(true)}>
                {t('模板设置')}
              </Button>
              <Button style={actionStyle} icon={<CodeOutlined />} onClick={() => open('json')}>
                {t('Template JSON')}
              </Button>
              <Button style={actionStyle} icon={<DatabaseOutlined />} onClick={() => open('data')}>
                {t('Sample data')}
              </Button>
              {config.category !== 'DOCUMENT' && (
                <Button style={actionStyle} icon={<AppstoreOutlined />} onClick={() => open('join')}>
                  {t('Print.Join')}
                </Button>
              )}
              <Button
                style={actionStyle}
                icon={<PrinterOutlined />}
                onClick={() => open('trial')}
                title={t('Print preview')}
              >
                {t('Print.Trial')}
              </Button>
              <Button style={actionStyle} icon={<DownloadOutlined />} onClick={() => open('export')}>
                {t('Export')}
              </Button>
              <Button
                style={actionStyle}
                loading={busy}
                icon={<SaveOutlined />}
                type="primary"
                onClick={() => saveTemplate().catch((e) => toast.error(errorText(e)))}
              >
                {t('Save')}
              </Button>
            </Space>
          }
        />
        <Designer
          template={template}
          fields={fields}
          category={config.category}
          panelIndex={index}
          onPanelIndexChange={setIndex}
          onChange={setTemplate}
        />
        <footer
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            paddingInline: 14,
            fontSize: 12,
            minHeight: 22,
            lineHeight: '20px',
            flexShrink: 0,
            backgroundColor: globalThis.CSS?.supports?.('color', 'color-mix(in srgb, currentColor 10%, transparent)')
              ? 'color-mix(in srgb, ' + tone + ' 12%, transparent)'
              : tint,
            color: busy ? ut.token.colorPrimaryText : unsaved ? ut.token.colorErrorText : ut.token.colorSuccessText,
          }}
        >
          {busy ? <LoadingOutlined /> : unsaved ? <ExclamationCircleOutlined /> : <CheckCircleOutlined />}
          <span role="status">{t(busy ? 'Saving' : unsaved ? 'Unsaved' : 'Saved')}</span>
          {config.category !== 'DOCUMENT' && record?.layout?.enabled && (
            <span style={{ marginInlineStart: 'auto' }}>
              {t('Print.Join')} {record.layout.x} × {record.layout.y}
            </span>
          )}
        </footer>
      </div>

      {options && (
        <TemplateOptions
          name={name}
          config={config}
          template={template}
          saved={!!record}
          collections={collections}
          settings={settings}
          onApply={(next, nextName) => {
            setConfig(next);
            setName(nextName);
            setOptions(false);
          }}
          onClose={() => setOptions(false)}
        />
      )}
      {editorOpen && (
        <Modal
          open
          title={title}
          onCancel={() => setDialog(undefined)}
          width={740}
          footer={
            <Space wrap>
              {dialog === 'json' && (
                <Button icon={<UploadOutlined />} onClick={() => input.current?.click()}>
                  {t('Import JSON')}
                </Button>
              )}
              {dialog === 'data' && (
                <Button icon={<PrinterOutlined />} onClick={() => apply(true)}>
                  {t('Print.Batch')}
                </Button>
              )}
              {dialog === 'export' ? (
                <>
                  <Button
                    icon={<CopyOutlined />}
                    onClick={() => (copy(editing) ? toast.success(t('Copied')) : toast.error(t('Copy failed')))}
                  >
                    {t('Copy JSON')}
                  </Button>
                  <Button type="primary" icon={<DownloadOutlined />} onClick={download}>
                    {t('Download TXT')}
                  </Button>
                </>
              ) : (
                <Button type="primary" onClick={() => apply()}>
                  {t('Apply')}
                </Button>
              )}
            </Space>
          }
        >
          <input
            hidden
            type="file"
            ref={input}
            accept=".json,.txt,application/json,text/plain"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                try {
                  setEditing(await file.text());
                  setError('');
                } catch (err) {
                  setError(errorText(err));
                }
            }}
          />
          {dialog === 'data' && (
            <Space>
              <Button icon={<DatabaseOutlined />} onClick={() => setPicking(true)}>
                {t('选择业务数据')}
              </Button>
              <span style={{ color: ut.textMuted }}>
                {settings.types.find((c) => c.code === config.typeCode)?.name || t('未绑定，仅试印')}
              </span>
            </Space>
          )}
          {picking && (
            <PickData
              config={config}
              settings={settings}
              collections={collections}
              template={template}
              onClose={() => setPicking(false)}
              onPick={(json) => {
                setEditing(json);
                setPicking(false);
                setError('');
              }}
            />
          )}
          <Input.TextArea
            aria-label={title}
            readOnly={dialog === 'export'}
            spellCheck={false}
            value={editing}
            onChange={(e) => {
              setEditing(e.target.value);
              setError('');
            }}
            style={{ height: 'min(54vh, 540px)', fontFamily: ut.fontMono, fontSize: 13, marginBlock: 10 }}
          />
          {dialog === 'data' && (
            <span style={{ color: ut.textSecondary }}>
              {t('Only the first record is used for trial printing. Batch printing uses all records.')}
            </span>
          )}
          {error && <Alert type="error" message={error} />}
        </Modal>
      )}

      {!editorOpen && dialog && (
        <PrintDialog
          mode={dialog as PrintMode}
          category={config.category}
          panel={panel}
          data={data}
          layout={record?.layout ?? (source.panels ? undefined : source.options)}
          onSaveLayout={saveLayout}
          saveWithTemplate={!record || dirty}
          onClose={() => setDialog(undefined)}
        />
      )}
    </Drawer>
  );
}
