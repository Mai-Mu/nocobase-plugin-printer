import type { Settings, PrinterCollection, FieldNode } from '../../common/contracts';
import { Help } from '../Help';
import { sameDesign } from '../../common/versioning';
import { typeFields } from '../fields-derive';
import { TemplateOptions } from './TemplateOptions';
import { PickData } from './PickData';
import { PublishDialog } from './PublishDialog';
import { exampleData } from '../samples/example-data';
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
  HistoryOutlined,
  PrinterOutlined,
  RollbackOutlined,
  SendOutlined,
  SaveOutlined,
  SettingOutlined,
  TagOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Alert, Button, Drawer, Input, Modal, Space, Spin, Tooltip, message } from 'antd';
import copy from 'copy-to-clipboard';
import { DetailHeader, Tag, useKitTheme } from '@orchisky/client-kit/client';
import { Designer } from '../designer';
import { parsePrintRows, parseTemplate, serializeTemplate } from '../engine/template';
import { configOf, Draft, errorText, LibraryAPI, pack, Saved, unpack } from '../library-derive';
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

const VersionHistory = React.lazy(() => import('./VersionHistory'));

function editorConfig(value: Saved | undefined, fallback?: Draft['config']) {
  const config = configOf(value || fallback);
  return value?.publishedVersion ? config : { ...config, enabled: false };
}

export default function Editor({ api, initial, onBack, settings, collections }: Props) {
  const t = useT();
  const ut = useKitTheme();
  const [record, setRecord] = useState(initial.record);
  const [options, setOptions] = useState(false);
  const [picking, setPicking] = useState(false);
  const config = useMemo(() => editorConfig(record, initial.config), [record, initial.config]);
  const [history, setHistory] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [conflict, setConflict] = useState('');
  const [revision, setRevision] = useState(0);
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
  // 设置单独保存。只有保存或重新载入版式时才更新画布的比较基准。
  const content = useMemo(() => JSON.stringify(result), [result]);
  const [savedContent, setSavedContent] = useState(content);
  const published = record?.publishedVersion || 0;
  const currentDesign = record?.publishedTemplate ?? record?.template;
  const unchanged = useMemo(() => !!published && sameDesign(result, currentDesign), [result, currentDesign, published]);
  const dirty = content !== savedContent || (editingName ?? name).trim() !== (record?.name ?? initial.name);
  const unsaved = !record || dirty;
  const tone = busy ? ut.process : unsaved ? ut.danger : ut.success;
  const tint = busy ? ut.processWeak : unsaved ? ut.dangerWeak : ut.successWeak;
  const actionStyle = { fontSize: 15, height: 34, paddingInline: 10 };
  const canJoin = config.category !== 'DOCUMENT';
  // 仅首次发布前允许导入旧包装的拼版。恢复历史版式不能重新启用旧底纸。
  const layout = record?.layout ?? (published || source.panels ? undefined : source.options);
  const resolvedLayout = loadLayout(
    { width: Number(panel.width), height: Number(panel.height) },
    canJoin ? layout : undefined,
  );
  const { enabled: joined, x, y } = resolvedLayout;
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

  function accept(saved: Saved, replace = false) {
    const design = replace ? unpack(saved.template, t) : template;
    setRecord(saved);
    setName(saved.name);
    setSavedContent(replace ? JSON.stringify(pack(saved.template, design)) : content);
    if (replace) {
      setEditingName(undefined);
      setSource(saved.template);
      setTemplate(design);
      setIndex(0);
      setData(exampleData(design));
      // 放弃、恢复或重新加载时，不允许通过旧画布的撤销栈带回旧内容。
      setRevision((value) => value + 1);
    }
  }

  function handleFailure(e: any) {
    if (record && (e?.response?.status ?? e?.status) === 409) {
      setPublishing(false);
      setHistory(false);
      setPrintMode(undefined);
      setConflict(errorText(e));
    } else {
      toast.error(errorText(e));
    }
  }

  async function reload() {
    setBusy(true);
    try {
      const latest = await api.get(record.id);
      if (latest.archived) return onBack();
      accept(latest, true);
      setOptions(false);
      setConflict('');
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    modal.confirm({
      title: t(record.hasDraft ? 'Version.DiscardConfirm' : 'Discard unsaved changes?'),
      content: record.hasDraft ? t('Version.DiscardHint', { version: published }) : undefined,
      okText: t('Version.Discard'),
      cancelText: t('Cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        // 只有本机的未保存修改时，从已加载的正式版还原，不会删除其他人刚保存的草稿。
        if (!record.hasDraft) return accept(record, true);
        setBusy(true);
        try {
          const saved = await api.post<Saved>('discardDraft', { id: record.id, version: record.version });
          accept(saved, true);
          toast.success(t('Version.Discarded'));
        } catch (e) {
          handleFailure(e);
        } finally {
          setBusy(false);
        }
      },
    });
  }

  async function saveTemplate(newLayout?: Layout, release?: { note: string; enableOnPublish: boolean }) {
    if (!name.trim()) throw new Error(t('Enter a template name'));
    setBusy(true);
    try {
      const values = {
        ...config,
        id: record?.id,
        version: record?.version,
        name: name.trim(),
        template: result,
        // 旧版 JSON 的拼版在 options 中。业务打印只读取共享拼版，首次发布时一并转成现行结构。
        ...(release && !published && !record?.layout && joined ? { layout: resolvedLayout } : {}),
        ...(newLayout ? { layout: newLayout, panelIndex: index } : {}),
      };
      const saved = release
        ? await api.post<Saved>('publish', { ...values, ...release })
        : await api.write(record ? 'update' : 'create', values);
      accept(saved);
      setPublishing(false);
      toast.success(
        release
          ? t('Version.Published', { version: saved.publishedVersion })
          : t(
              newLayout
                ? 'Template and layout saved'
                : saved.hasDraft === false
                  ? 'Template saved'
                  : 'Version.DraftSaved',
            ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(next: Draft['config'], nextName: string) {
    setBusy(true);
    try {
      if (record) {
        // 与列表相同，只提交共享设置。保留未保存的画布、撤销栈、样例和已保存草稿。
        const saved = await api.write('update', { ...next, id: record.id, version: record.version, name: nextName });
        setRecord(saved);
        setName(saved.name);
        toast.success(t('Library.SettingsSaved'));
      } else {
        const saved = await api.write('create', { ...next, name: nextName, template: result });
        accept(saved);
        toast.success(t('Version.DraftSaved'));
      }
      setOptions(false);
    } catch (e) {
      if (record && (e?.response?.status ?? e?.status) === 409) return handleFailure(e);
      throw e;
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
      if (e?.response?.status === 409 || e?.status === 409) return handleFailure(e);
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
                maxWidth: 'min(70vw, clamp(216px, 24vw, 460px))',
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
                  maxWidth: 'clamp(104px, 11vw, 200px)',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
              >
                {config.code || t('New template')}
              </span>
            </span>
          }
          titleExtra={
            published ? (
              <Space size={4} wrap>
                <Button
                  type="link"
                  size="small"
                  icon={<HistoryOutlined />}
                  onClick={() => setHistory(true)}
                  title={t('Library.Versions')}
                >
                  V{published} · {t('Library.Versions')}
                </Button>
                {(record.hasDraft || !unchanged) && <Tag tone="warning" label={t('Library.HasDraft')} />}
              </Space>
            ) : (
              <Tag tone="warning" label={t('Library.Unpublished')} />
            )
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
                title={t('Export.CurrentPanel')}
              >
                {t('Export.Trial')}
              </Button>
              {published > 0 && (record.hasDraft || !unchanged) && (
                <Tooltip title={t('Version.Discard')}>
                  <Button
                    style={actionStyle}
                    aria-label={t('Version.Discard')}
                    icon={<RollbackOutlined />}
                    onClick={discard}
                  />
                </Tooltip>
              )}
              <Button
                style={actionStyle}
                loading={busy}
                icon={<SaveOutlined />}
                onClick={() => saveTemplate().catch(handleFailure)}
              >
                {t('Version.SaveDraft')}
              </Button>
              <Tooltip title={unchanged ? t('Version.NoChanges') : undefined}>
                <Button
                  style={actionStyle}
                  icon={<SendOutlined />}
                  type="primary"
                  disabled={busy || unchanged}
                  onClick={() => setPublishing(true)}
                >
                  {t('Version.Publish')}
                </Button>
              </Tooltip>
            </Space>
          }
        />
        <Designer
          key={revision}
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

      {history && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <VersionHistory
            api={api}
            code={record.code}
            record={record}
            dirty={dirty}
            onClose={() => setHistory(false)}
            onConflict={handleFailure}
            onRestore={(saved) => {
              accept(saved, true);
              toast.success(t('Version.Restored'));
            }}
          />
        </React.Suspense>
      )}
      {publishing && (
        <PublishDialog
          open={!printMode}
          name={name}
          category={config.category}
          enabled={config.enabled}
          published={published}
          restoredFrom={record?.restoredFrom}
          panels={template.panels}
          layout={resolvedLayout}
          busy={busy}
          onTrial={() => openPrint('trial')}
          onCancel={() => setPublishing(false)}
          onPublish={(release) => saveTemplate(undefined, release).catch(handleFailure)}
        />
      )}
      {options && (
        <TemplateOptions
          name={name}
          config={config}
          template={template}
          saved={!!record}
          unpublished={!published}
          collections={collections}
          settings={settings}
          onApply={saveSettings}
          onClose={() => setOptions(false)}
        />
      )}
      {!!conflict && (
        <Modal
          open
          title={t('Version.Conflict')}
          onCancel={() => setConflict('')}
          closable={!busy}
          maskClosable={false}
          keyboard={!busy}
          footer={
            <Space wrap>
              <Button disabled={busy} onClick={() => setConflict('')}>
                {t('Continue editing')}
              </Button>
              <Button
                icon={<CopyOutlined />}
                onClick={() =>
                  copy(serializeTemplate(result)) ? toast.success(t('Copied')) : toast.error(t('Copy failed'))
                }
              >
                {t('Copy JSON')}
              </Button>
              <Button type="primary" loading={busy} onClick={reload}>
                {t('Version.Reload')}
              </Button>
            </Space>
          }
        >
          <Alert type="warning" showIcon message={conflict} description={t('Version.ReloadHint')} />
        </Modal>
      )}
      {printMode && PrintDialog && (
        <PrintDialog
          key={printMode}
          mode={printMode}
          download={api.download}
          exportName={name + ' - ' + t('画板') + ' ' + (index + 1)}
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
          title={
            <>
              {title}
              {dialog === 'data' && (
                <Help title={t('Only the first record is used for trial printing. Batch printing uses all records.')} />
              )}
            </>
          }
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
          {error && <Alert type="error" message={error} />}
        </Modal>
      )}
    </Drawer>
  );
}
