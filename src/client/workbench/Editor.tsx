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
import { Layout, loadLayout, PrintMode } from '../print/layout-derive';

interface Props {
  api: LibraryAPI;
  settings: Settings;
  collections: PrinterCollection[];
  initial: Draft;
  onBack: () => void;
}

type Dialog = 'json' | 'data';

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
  const [template, setTemplate] = useState(() => initial.parsedTemplate ?? unpack(initial.source, t));
  const [layoutLocked, setLayoutLocked] = useState(false);
  const [index, setIndex] = useState(0);
  const panel = template.panels[index] ?? template.panels[0];
  const [data, setData] = useState(initial.data);
  const [printMode, setPrintMode] = useState<PrintMode>();
  const [printer, setPrinter] = useState<typeof import('../print')>();
  const PrintDialog = printer?.PrintDialog;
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
  const canJoin = config.category !== 'DOCUMENT';
  const layout = record?.layout ?? (source.panels ? undefined : source.options);
  const {
    enabled: joined,
    x,
    y,
  } = loadLayout({ width: Number(panel.width), height: Number(panel.height) }, canJoin ? layout : undefined);
  const joinTitle = joined ? `${t('Print.Join')} ${x} × ${y}` : t('Print.Join');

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

  // 设计画布不依赖 HiPrint 排版引擎。分块加载失败时保留当前草稿，可再次点击重试。
  async function openPrint(mode: PrintMode) {
    if (printMode) return;
    setPrintMode(mode);
    if (printer) return;
    try {
      setPrinter(await import('../print'));
    } catch {
      setPrintMode(undefined);
      toast.error(t('Print.Unavailable'));
    }
  }

  function open(mode: Dialog) {
    setError('');
    setEditing(mode === 'json' ? JSON.stringify(result, null, 2) : data);
    setDialog(mode);
  }

  function closeDialog() {
    setPicking(false);
    setDialog(undefined);
  }

  function applyData(value: string, mode = printMode) {
    try {
      const rows = value.trim() ? parsePrintRows(value, t) : [];
      if (mode === 'batch' && !rows.length) throw new Error(t('Print.NoData'));
      setData(value);
      setPrintMode(mode);
      closeDialog();
    } catch (e) {
      setPicking(false);
      setError(errorText(e));
    }
  }

  function handleTemplateText(action: 'copy' | 'download' | 'apply') {
    if (layoutLocked && action === 'apply') return;
    try {
      // 复制和下载读取当前草稿，不先应用到画布，保留包装记录和函数内的换行。
      const parsed = parseTemplate(editing, t);
      if (action === 'apply') {
        setSource(parsed.source);
        setTemplate(parsed.template);
        setIndex(0);
        closeDialog();
        return;
      }
      const text = serializeTemplate(pack(parsed.source, parsed.template));
      if (action === 'download') return download(text);
      if (copy(text)) toast.success(t('Copied'));
      else toast.error(t('Copy failed'));
    } catch (e) {
      setError(errorText(e));
    }
  }

  function download(text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (name.trim() || 'label') + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const title = dialog === 'data' ? t('Sample data') : t('Template JSON');
  const lockedJSON = dialog === 'json' && layoutLocked;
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
              {canJoin && (
                <Button
                  style={
                    joined
                      ? {
                          ...actionStyle,
                          color: ut.token.colorSuccessText,
                          backgroundColor: ut.successWeak,
                          borderColor: ut.success,
                        }
                      : actionStyle
                  }
                  icon={joined ? <CheckCircleOutlined /> : <AppstoreOutlined />}
                  aria-pressed={joined}
                  title={joinTitle}
                  loading={printMode === 'join' && !printer}
                  disabled={printMode === 'trial' && !printer}
                  onClick={() => openPrint('join')}
                >
                  {t('Print.Join')}
                </Button>
              )}
              <Button
                style={actionStyle}
                icon={<PrinterOutlined />}
                loading={printMode === 'trial' && !printer}
                disabled={printMode === 'join' && !printer}
                onClick={() => openPrint('trial')}
                title={t('Print preview')}
              >
                {t('Print.Trial')}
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
          layoutLocked={layoutLocked}
          onLayoutLockChange={setLayoutLocked}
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
          {joined && <span style={{ marginInlineStart: 'auto' }}>{joinTitle}</span>}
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
      {printMode && PrintDialog && (
        <PrintDialog
          key={printMode}
          mode={printMode}
          category={config.category}
          panel={panel}
          data={data}
          layout={layout}
          onSaveLayout={saveLayout}
          saveWithTemplate={!record || dirty}
          onLoadData={() => open('data')}
          onClose={() => setPrintMode(undefined)}
        />
      )}
      {dialog && (
        <Modal
          open
          title={title}
          onCancel={closeDialog}
          width={740}
          footer={
            <Space wrap>
              {dialog === 'data' ? (
                <Button
                  icon={<PrinterOutlined />}
                  onClick={() => applyData(editing, printMode === 'batch' ? 'trial' : 'batch')}
                >
                  {t(printMode === 'batch' ? 'Print.Trial' : 'Print.Batch')}
                </Button>
              ) : (
                <>
                  <Button disabled={lockedJSON} icon={<UploadOutlined />} onClick={() => input.current?.click()}>
                    {t('Import JSON')}
                  </Button>
                  <Button
                    icon={<CopyOutlined />}
                    title={t('Copy single-line JSON')}
                    onClick={() => handleTemplateText('copy')}
                  >
                    {t('Copy JSON')}
                  </Button>
                  <Button icon={<DownloadOutlined />} onClick={() => handleTemplateText('download')}>
                    {t('Download TXT')}
                  </Button>
                </>
              )}
              <Button
                type="primary"
                disabled={lockedJSON}
                onClick={() => (dialog === 'data' ? applyData(editing) : handleTemplateText('apply'))}
              >
                {t('Apply')}
              </Button>
            </Space>
          }
        >
          {lockedJSON && <Alert type="info" showIcon message={t('Unlock layout to edit template JSON')} />}
          {dialog === 'json' && !layoutLocked && (
            <input
              hidden
              type="file"
              ref={input}
              accept=".json,.txt,application/json,text/plain"
              onChange={async (e) => {
                const target = e.currentTarget;
                const file = target.files?.[0];
                target.value = '';
                if (!file) return;
                try {
                  const text = await file.text();
                  if (input.current !== target) return;
                  setEditing(text);
                  setError('');
                } catch (err) {
                  if (input.current === target) setError(errorText(err));
                }
              }}
            />
          )}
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
              onPick={(json) => applyData(json)}
            />
          )}
          <Input.TextArea
            aria-label={title}
            readOnly={lockedJSON}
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
    </Drawer>
  );
}
