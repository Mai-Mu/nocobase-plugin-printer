import { singlePage } from '../../common/design-model';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Help } from '../Help';
import { PrintMethod } from '../silent/PrintMethod';
import { prepareSilentPrint } from '../silent/output';
import { DatabaseOutlined, LeftOutlined, PrinterOutlined, RightOutlined, SaveOutlined } from '@ant-design/icons';
import { Alert, Button, Divider, InputNumber, Modal, Radio, Space, Spin, Switch, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { defaults, Job, Layout, loadLayout, mm, planSheet, printJob, PrintMode, Row, Translate } from './layout-derive';
import type { Category, DownloadFile, Id } from '../../common/contracts';
import { ExportButtons } from './ExportButtons';
export { printBusiness } from './business';
export type { Translate } from './layout-derive';
import { businessRenderers, drawSheets, labelRenderer, Notice, paginate } from './sheets';

interface PreviewProps {
  panel: any;
  renderer?: ReturnType<typeof labelRenderer>;
  data: Row[];
  ids?: Id[];
  category?: Category;
  business?: boolean;
  onReady?: (ready: boolean) => void;
}

export interface PrintDialogProps extends PreviewProps {
  mode: 'trial' | 'join';
  download?: DownloadFile;
  exportName?: string;
  layout?: Partial<Layout> & { offset?: number };
  onSaveLayout: (layout: Layout) => Promise<void>;
  onLoadData: () => void;
  saveWithTemplate?: boolean;
  onClose: () => void;
}

const fields = [
  ['x', 'Print.Columns'],
  ['y', 'Print.Rows'],
  ['width', 'Print.Width'],
  ['height', 'Print.Height'],
  ['leftMargin', 'Print.LeftMargin'],
  ['horizontalGap', 'Print.Gap'],
  ['offsetX', 'Print.X'],
  ['offsetY', 'Print.Y'],
] as const;
const fieldGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 };

function usePreview(
  { panel, data, category, onReady, business, ids, renderer }: PreviewProps,
  mode: PrintMode,
  layout: Layout,
  copies: number,
  page: number,
  t: Translate,
  fitWidth = false,
) {
  const ut = useKitTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const colors = useMemo(
    () => ({ accent: ut.accent, danger: ut.danger, border: ut.borderStrong, shadow: ut.shadow }),
    [ut.accent, ut.danger, ut.borderStrong, ut.shadow],
  );
  const label = useMemo(
    () => ({ width: Number(panel?.width), height: Number(panel?.height) }),
    [panel?.width, panel?.height],
  );
  const documentMode = category === 'DOCUMENT';
  const render = useMemo(
    () => renderer ?? labelRenderer(panel, t, { documentMode, business }),
    [renderer, panel, t, documentMode, business],
  );
  const result = useMemo((): { job?: Job; error?: string } => {
    try {
      const plan = planSheet(label, documentMode ? defaults(label) : layout, t);
      if (!panel?.items?.length) throw new Error(t('Print.NoContent'));
      return { job: printJob(plan, mode, data, copies, t) };
    } catch (error) {
      return { error: error.message };
    }
  }, [label, layout, panel, data, mode, copies, t, documentMode]);
  const [expanded, setExpanded] = useState<{ source: typeof result; job?: Job; error?: string }>();
  useEffect(() => {
    if (!result.job || !documentMode) return;
    const controller = new AbortController();
    paginate(result.job, render, controller.signal, ids, t)
      .then((job) => {
        if (!controller.signal.aborted) setExpanded({ source: result, job });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setExpanded({ source: result, error: error.message });
      });
    return () => controller.abort();
  }, [result, render, documentMode, ids, t]);
  const paginating = documentMode && !!result.job && expanded?.source !== result;
  const job = documentMode ? (expanded?.source === result ? expanded.job : undefined) : result.job;
  const error = result.error || (expanded?.source === result ? expanded.error : undefined);
  const current = Math.min(page, (job?.pages ?? 1) - 1);
  const [checked, setChecked] = useState<{ result: typeof result; current: number; notice: Notice }>();
  const pending = paginating || (!!job && (checked?.result !== result || checked.current !== current));
  const notice = error ? { error } : pending ? {} : (checked?.notice ?? {});
  const ready = !!job && !pending && !notice.error;
  const callback = useRef(onReady);
  callback.current = onReady;
  useEffect(() => {
    callback.current?.(ready);
  }, [ready]);
  useEffect(() => () => callback.current?.(false), []);

  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(
      async () => {
        if (!frame.current) return;
        try {
          const next = await drawSheets(frame.current, job, label, render, { page: current, signal, t, colors, ids });
          if (!signal.aborted) setChecked({ result, current, notice: next });
        } catch (error) {
          if (!signal.aborted) setChecked({ result, current, notice: { error: error.message } });
        }
      },
      business ? 0 : 90,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [result, current, job, label, render, colors, t, business, ids]);

  const view = (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0, gap: 10 }}>
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: fitWidth ? 'auto' : 'hidden',
          containerType: 'inline-size',
          borderRadius: ut.radiusSm,
          border: '1px solid ' + ut.border,
          background: ut.surfaceSubtle,
        }}
      >
        {job && (
          <iframe
            title={t('Print.Preview')}
            ref={frame}
            tabIndex={-1}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              // 只扩展预览框，沿用已有等比缩放逻辑。实际输出始终使用模板纸型。
              height: fitWidth
                ? 'max(100%, calc(38px + (100cqw - 38px) * ' + label.height / label.width + '))'
                : '100%',
              border: 0,
              pointerEvents: 'none',
              opacity: pending ? 0 : 1,
            }}
          />
        )}
        {pending && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <Spin />
          </div>
        )}
      </div>
      {(notice.error || notice.warning) && (
        <Alert type={notice.error ? 'error' : 'warning'} message={notice.error || notice.warning} showIcon />
      )}
    </div>
  );
  return { job, label, render, view, pending, current, notice, colors };
}

export function LabelPreview(props: PreviewProps & { layout?: PrintDialogProps['layout']; sheet: number }) {
  const t = useT();
  const { width, height } = props.panel ?? {};
  const layout = useMemo(
    () => loadLayout({ width: Number(width), height: Number(height) }, props.layout),
    [width, height, props.layout],
  );
  const [page, setPage] = useState(0);
  const [wide, setWide] = useState(false);
  const documentMode = props.category === 'DOCUMENT';
  const { view, job, current } = usePreview(
    props,
    'batch',
    layout,
    1,
    documentMode ? page : props.sheet,
    t,
    documentMode && wide,
  );
  return (
    <>
      {view}
      {job && documentMode && (
        <Space style={{ alignSelf: 'center', marginBlock: 8 }}>
          <Button type={wide ? 'primary' : 'default'} aria-pressed={wide} onClick={() => setWide((v) => !v)}>
            {wide ? t('适应窗口') : t('适应宽度')}
          </Button>
          {job.pages > 1 && (
            <>
              <Button
                aria-label={t('Print.Previous')}
                disabled={!current}
                icon={<LeftOutlined />}
                onClick={() => setPage(current - 1)}
              />
              {current + 1} / {job.pages}
              <Button
                aria-label={t('Print.Next')}
                disabled={current >= job.pages - 1}
                icon={<RightOutlined />}
                onClick={() => setPage(current + 1)}
              />
            </>
          )}
        </Space>
      )}
    </>
  );
}

export function BusinessPreview({
  template,
  data,
  ids,
  sheet,
  layout,
  category,
  onReady,
}: {
  template: any;
  data: Row[];
  ids?: Id[];
  sheet: number;
  layout?: PrintDialogProps['layout'];
  category: Category;
  onReady?: (ready: boolean) => void;
}) {
  const t = useT();
  const [panel, setPanel] = useState(0);
  const panels = template.boards;
  const current = panels[panel] ? panel : 0;
  const renderers = useMemo(() => businessRenderers(panels, t, category === 'DOCUMENT'), [panels, t, category]);
  return (
    <>
      {panels.length > 1 && (
        <Space>
          <Button icon={<LeftOutlined />} disabled={!current} onClick={() => setPanel(current - 1)} />
          {t('画板')} {current + 1} / {panels.length}
          <Button
            icon={<RightOutlined />}
            disabled={current >= panels.length - 1}
            onClick={() => setPanel(current + 1)}
          />
        </Space>
      )}
      <LabelPreview
        key={current}
        business
        panel={panels[current]}
        renderer={renderers[current]}
        data={data}
        ids={ids}
        sheet={sheet}
        layout={layout}
        category={category}
        onReady={onReady}
      />
    </>
  );
}

export function PrintDialog(props: PrintDialogProps) {
  const { mode, panel, onSaveLayout, onClose } = props;
  const t = useT();
  const ut = useKitTheme();
  const setup = mode === 'join';
  const multiple = !setup && props.data.length > 1;
  const [firstOnly, setFirstOnly] = useState(false);
  const batch = multiple && !firstOnly;
  const rows = useMemo(() => (firstOnly ? props.data.slice(0, 1) : props.data), [firstOnly, props.data]);
  const initial = useMemo(
    () =>
      loadLayout(
        { width: Number(panel.width), height: Number(panel.height) },
        props.category === 'DOCUMENT' ? undefined : props.layout,
      ),
    [panel.width, panel.height, props.layout, props.category],
  );
  const [layout, setLayout] = useState(initial);
  const defaultCopies = !multiple && !setup && initial.enabled ? initial.x : 1;
  const [copies, setCopies] = useState(defaultCopies);
  const [wide, setWide] = useState(false);
  const [page, setPage] = useState(0);
  const [printing, setBusy] = useState(false);
  const [printServer, setPrintServer] = useState(false);
  const [exporting, setExporting] = useState(false);
  const busy = printing || exporting;
  const [failure, setFailure] = useState('');
  const output = useRef<AbortController>();
  const { job, label, render, view, pending, current, notice, colors } = usePreview(
    { ...props, data: rows },
    mode,
    layout,
    copies,
    page,
    t,
    props.category === 'DOCUMENT' && wide,
  );
  const plan = job?.plan;
  const disabled = busy || pending || !job || !!notice.error;
  useEffect(() => () => output.current?.abort(), []);
  useEffect(() => {
    // 换样例后按新记录重新计数，避免把上一批的张数乘到新数据上。
    setFirstOnly(false);
    setCopies(defaultCopies);
    setPage(0);
    setFailure('');
  }, [props.data, defaultCopies]);
  const update = (patch: Partial<Layout>) => {
    setFailure('');
    setLayout((previous) => ({ ...previous, ...patch }));
  };

  const save = async () => {
    if (output.current) return;
    const controller = new AbortController();
    output.current = controller;
    setBusy(true);
    try {
      await onSaveLayout(layout.enabled ? layout : { ...initial, enabled: false });
      if (!controller.signal.aborted) onClose();
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error.message || t('Print.SaveError'));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      output.current = undefined;
    }
  };

  const print = async () => {
    if (disabled || output.current || !job) return;
    const controller = new AbortController();
    output.current = controller;
    const { signal } = controller;
    setBusy(true);
    setFailure('');
    const frame = document.createElement('iframe');
    frame.title = t('Print.Document');
    frame.tabIndex = -1;
    Object.assign(frame.style, {
      position: 'fixed',
      top: '0',
      left: '-10000px',
      width: '1px',
      height: '1px',
      border: 0,
    });
    document.body.append(frame);
    const finish = () => {
      frame.remove();
      if (controller !== output.current) return;
      output.current = undefined;
      if (!signal.aborted) setBusy(false);
    };
    signal.addEventListener('abort', finish, { once: true });
    try {
      const local = printServer ? await prepareSilentPrint(t) : undefined;
      signal.throwIfAborted();
      const result = await drawSheets(frame, job, label, render, { signal, t, colors, onSheet: local?.append });
      signal.throwIfAborted();
      if (result.error) throw new Error(result.error);
      if (batch && result.warning && !window.confirm(result.warning + ' ' + t('Print.Confirm'))) {
        finish();
        return;
      }
      if (local) {
        await local.submit(async () => signal.throwIfAborted());
        finish();
        return;
      }
      const win = frame.contentWindow;
      if (!win) throw new Error(t('Print.Unavailable'));
      win.addEventListener('afterprint', finish, { once: true });
      win.print();
    } catch (error) {
      if (!signal.aborted) setFailure(error.message || t('Print.Unavailable'));
      finish();
    }
  };

  const renderField = ([key, title]: (typeof fields)[number]) => {
    const integer = key === 'x' || key === 'y';
    const offset = key === 'offsetX' || key === 'offsetY';
    return (
      <label key={key} style={{ display: 'grid', gap: 4, fontSize: 13, color: ut.textSecondary }}>
        {t(title)}
        <InputNumber
          aria-label={t(title)}
          value={layout[key]}
          min={offset ? undefined : integer ? 1 : 0}
          step={integer ? 1 : 0.05}
          suffix={integer ? undefined : 'mm'}
          onChange={(value) => update({ [key]: value })}
          disabled={busy}
          style={{ width: '100%' }}
        />
      </label>
    );
  };
  const settingPanel = (
    <div style={{ flex: '1 1 310px', minWidth: 0 }}>
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }}>
        <Typography.Text strong>{t('Print.Label')}</Typography.Text>
        <Typography.Text>
          {label.width} × {label.height} mm
        </Typography.Text>
      </Space>
      <label style={{ display: 'flex', justifyContent: 'space-between', cursor: 'pointer', marginBottom: 12 }}>
        <span>
          {t('Print.Enable')}
          <Help title={t(layout.enabled ? 'Print.Guide' : 'Print.Disabled')} />
        </span>
        <Switch checked={layout.enabled} disabled={busy} onChange={(enabled) => update({ enabled })} />
      </label>
      {layout.enabled && (
        <>
          <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
            <Typography.Text strong>{t('Print.Paper')}</Typography.Text>
            <Button size="small" disabled={busy} onClick={() => update({ ...defaults(label), enabled: true })}>
              {t('Print.Reset')}
            </Button>
          </Space>
          <div style={fieldGrid}>{fields.slice(0, 6).map(renderField)}</div>
          <Divider style={{ marginBlock: 14 }} />
          <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
            <Typography.Text strong>
              {t('Print.Shift')}
              <Help title={t('Print.Note')} />
            </Typography.Text>
            <Button size="small" disabled={busy} onClick={() => update({ offsetX: 0, offsetY: 0 })}>
              {t('Print.Zero')}
            </Button>
          </Space>
          <div style={{ ...fieldGrid, marginBottom: 6 }}>{fields.slice(6).map(renderField)}</div>
        </>
      )}
    </div>
  );
  const printTools = (
    <Space wrap>
      {props.category === 'DOCUMENT' && (
        <Button aria-pressed={wide} onClick={() => setWide((v) => !v)}>
          {wide ? t('适应窗口') : t('适应宽度')}
        </Button>
      )}
      {multiple && (
        <Radio.Group
          aria-label={t('Print.SampleRange')}
          optionType="button"
          disabled={busy}
          value={firstOnly}
          options={[
            { label: t('Print.AllSamples', { total: props.data.length }), value: false },
            { label: t('Print.FirstOnly'), value: true },
          ]}
          onChange={(e) => {
            setFirstOnly(e.target.value);
            setCopies(1);
            setPage(0);
            setFailure('');
          }}
        />
      )}
      <label>
        {t(batch ? 'Print.Copies' : 'Print.Quantity')}{' '}
        <InputNumber
          min={1}
          aria-label={t(batch ? 'Print.Copies' : 'Print.Quantity')}
          value={copies}
          disabled={busy}
          onChange={(value) => {
            setPage(0);
            setFailure('');
            setCopies(value);
          }}
        />
      </label>
      {job?.pages > 1 && (
        <Space>
          <Button
            aria-label={t('Print.Previous')}
            icon={<LeftOutlined />}
            disabled={busy || !current}
            onClick={() => setPage(current - 1)}
          />
          <span>
            {current + 1} / {job.pages}
          </span>
          <Button
            aria-label={t('Print.Next')}
            icon={<RightOutlined />}
            disabled={busy || current >= job.pages - 1}
            onClick={() => setPage(current + 1)}
          />
        </Space>
      )}
    </Space>
  );
  return (
    <Modal
      open
      centered
      title={
        <Space wrap size="middle">
          {t(setup ? 'Print.Join' : 'Print.Trial')}
          {!setup && (
            <Button icon={<DatabaseOutlined />} onClick={props.onLoadData} disabled={busy}>
              {t('Load sample data')}
            </Button>
          )}
          {!setup && (
            <Space size={0}>
              <PrintMethod value={printServer} onChange={setPrintServer} disabled={busy} />
              <Help title={t('Helper.Hint')} />
            </Space>
          )}
          {plan && (
            <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
              {!setup && t(plan.joined ? 'Print.Join' : 'Print.Normal') + ' · '}
              {plan.width} × {plan.height} mm
              {!setup && ` · ${t(props.category === 'DOCUMENT' ? 'Print.DocumentTotal' : 'Print.Total')} ${job.count}`}
            </Typography.Text>
          )}
        </Space>
      }
      width={setup ? 1040 : 'min(1080px, 94vw)'}
      onCancel={onClose}
      closable={!busy}
      keyboard={!busy}
      maskClosable={!busy}
      styles={{ body: { maxHeight: 'calc(100dvh - 185px)', overflowY: 'auto' } }}
      footer={
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
        >
          {setup ? <span /> : printTools}
          {setup ? (
            <Button
              type="primary"
              icon={<SaveOutlined />}
              onClick={save}
              disabled={layout.enabled && disabled}
              loading={busy}
            >
              {t(props.saveWithTemplate ? 'Save template and layout' : 'Print.Save')}
            </Button>
          ) : (
            <Space wrap>
              <ExportButtons
                download={props.download}
                name={props.exportName || t('Print.Trial')}
                description={t('Export.CurrentPanel')}
                disabled={disabled}
                onBusy={setExporting}
                values={() => ({
                  kind: 'trial',
                  template: singlePage(panel),
                  category: props.category ?? 'LABEL',
                  data: job.rows,
                  layout: props.category === 'DOCUMENT' ? undefined : layout,
                  copies,
                })}
              />
              <Button type="primary" icon={<PrinterOutlined />} onClick={print} disabled={disabled} loading={printing}>
                {t(batch ? 'Print.All' : 'Print.Submit')}
              </Button>
            </Space>
          )}
        </div>
      }
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, paddingBlock: 10 }}>
        {setup && settingPanel}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            flex: '10 1 470px',
            minWidth: 0,
            minHeight: setup ? 320 : 'clamp(260px, calc(100dvh - 218px), 780px)',
          }}
        >
          {view}
          {setup && plan?.joined && (
            <Typography.Text type="secondary">
              {t('Print.RightMargin')} {mm(plan.rightMargin)} mm · {t('Print.Pitch')} {mm(plan.pitch)} mm
            </Typography.Text>
          )}
          {setup && !pending && !notice.error && !notice.warning && (
            <Alert type="success" showIcon message={t('Print.NoOverflow')} />
          )}
          {failure && <Alert type="error" showIcon message={failure} />}
        </div>
      </div>
    </Modal>
  );
}
