import React, { useMemo, useState } from 'react';
import { LeftOutlined, PrinterOutlined, RightOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Space, Spin, Tag, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { errorText, unpack } from '../library-derive';
import { useT } from '../locale';
import { BusinessPreview } from '../print';
import { ExportButtons } from '../print/ExportButtons';
import type { ExportSource } from '../print/export-derive';
import { Help } from '../Help';
import type { LabelChoice } from '../../common/serial';
import { SerialPicker } from './SerialPicker';
import { displayTitle, Match, previewPages } from './actions-derive';
import { usePrinterCollections } from '../usePrinter';

interface DialogProps {
  busy: boolean;
  onClose: () => void;
}

interface Selection {
  matches: Match[];
  code?: string;
  mixed?: boolean;
  onSelect: (code: string) => void;
}

function TemplateSelect({ selection, disabled }: { selection: Selection; disabled: boolean }) {
  const t = useT();
  const { matches, mixed, code, onSelect } = selection;
  const options = matches.map((item) => ({
    value: item.code,
    label: item.name + ' · ' + item.code + (item.total > 1 ? '  (' + item.count + '/' + item.total + ')' : ''),
  }));
  if (mixed) options.unshift({ value: '', label: t('逐条自动匹配') });
  return (
    <Select
      aria-label={t('当前模板')}
      showSearch
      optionFilterProp="label"
      style={{ width: '100%', minWidth: 0 }}
      placeholder={t('选择打印模板')}
      value={code}
      onChange={onSelect}
      disabled={disabled}
      options={options}
    />
  );
}

export function ChooseTemplate({
  matches,
  busy,
  onClose,
  onSelect,
}: DialogProps & {
  matches: Match[];
  onSelect: (code: string) => void;
}) {
  const t = useT();
  const [choice, setChoice] = useState<string>(matches.length === 1 ? matches[0].code : undefined);
  const selected = matches.find((item) => item.code === choice);
  const partial = selected && selected.count < selected.total;
  return (
    <Modal
      open
      title={
        <>
          {t('选择打印模板')}
          <Help title={t('匹配数按模板统计，选择的模板将用于整批记录。')} />
        </>
      }
      width={560}
      onCancel={onClose}
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
      cancelButtonProps={{ disabled: busy }}
      cancelText={t('取消')}
      okText={t('打印整批')}
      okButtonProps={{ disabled: !selected, loading: busy }}
      onOk={() => onSelect(choice)}
    >
      <Space direction="vertical" size={14} style={{ width: '100%', marginBlock: 12 }}>
        <TemplateSelect selection={{ matches, code: choice, onSelect: setChoice }} disabled={busy} />
        {selected && (
          <Alert
            type={partial ? 'warning' : 'success'}
            showIcon
            message={t('匹配记录') + '  ' + selected.count + ' / ' + selected.total}
            description={partial ? t('部分记录不匹配此模板。继续后，未匹配的记录也将按此模板打印。') : undefined}
          />
        )}
      </Space>
    </Modal>
  );
}

function valueText(value: unknown) {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.map(valueText).join('、');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

interface PreviewProps extends DialogProps {
  count?: boolean;
  scene?: boolean;
  printServer?: boolean;
  items?: ReturnType<typeof previewPages>;
  selection?: Selection;
  error?: string;
  onRetry?: () => void;
  collectionName?: string;
  initialPage?: number;
  history?: boolean;
  exportSource?: (index: number) => ExportSource;
  onPrint: (index: number) => void;
  onPrintCurrent?: (choice: LabelChoice) => void;
}

export function Preview({
  items,
  selection,
  error,
  onRetry,
  collectionName,
  initialPage = 0,
  history,
  count = true,
  scene,
  printServer,
  busy: printing,
  onClose,
  onPrint,
  onPrintCurrent,
  exportSource,
}: PreviewProps) {
  const [exporting, setExporting] = useState(false);
  const busy = printing || exporting;
  const ut = useKitTheme();
  const t = useT();
  const [pageIndex, setIndex] = useState(initialPage);
  const [bookmark, setBookmark] = useState<LabelChoice>();
  const position = items?.serial?.locate(bookmark);
  const chosen = position?.entry;
  const index = chosen?.page ?? pageIndex;
  const [jump, setJump] = useState<string>();
  const [ready, setReady] = useState(false);
  const current = useMemo(() => items?.at(index), [items, index]);
  const { group: item, rows, page, records } = current ?? {};
  const match = selection?.matches.find((m) => m.code === selection.code);
  const canChoose = selection && (selection.mixed || selection.matches.length > 1);
  const ids = useMemo(
    () => item && (item.category === 'DOCUMENT' || history ? records.map((record) => record.sourceId) : item.ids),
    [item, records, history],
  );
  const layout = item?.category === 'LABEL' && item.layout?.enabled === true ? item.layout : undefined;
  const unit = items?.joined ? t('Print.Page') : t(scene && item?.category === 'LABEL' ? '标签' : '记录');
  const parsed = useMemo(() => {
    if (!item) return {};
    try {
      const source = typeof item.template === 'string' ? JSON.parse(item.template) : item.template;
      return { template: unpack(source, t) };
    } catch (e) {
      return { error: errorText(e) };
    }
  }, [item, t]);
  const collection = usePrinterCollections().find((c) => c.name === collectionName);
  const multiple = records?.length > 1;
  const showRecords = records && (multiple || Object.keys(records[0].display).length > 0);
  function select(code: string) {
    if (busy || code === selection.code) return;
    if (chosen) setBookmark({ id: chosen.id, copy: chosen.copy });
    setReady(false);
    setIndex(0);
    setJump(undefined);
    selection.onSelect(code);
  }
  function change(next: number) {
    if (busy || !Number.isInteger(next) || next < 0 || next >= items.length || next === index) return;
    setReady(false);
    setIndex(next);
  }

  return (
    <Modal
      open
      width={960}
      title={
        <>
          {history ? t('历史快照') : t('打印预览')}
          {printServer && (
            <Tag color="processing" style={{ marginInlineStart: 8 }}>
              {t('Helper.Silent')}
            </Tag>
          )}
          {items && (
            <Help
              title={
                (exportSource ? t(history ? 'Export.SingleHistory' : 'Export.Batch') + ' ' : '') +
                t(
                  count
                    ? printServer
                      ? 'Helper.Count'
                      : '提交后将记录打印次数，取消浏览器打印不会撤销记录。'
                    : 'SDK.NoCount',
                ) +
                (printServer ? ' ' + t('Helper.Hint') : '') +
                (chosen ? ' ' + t('Serial.CurrentHint') : '')
              }
            />
          )}
        </>
      }
      onCancel={onClose}
      maskClosable={!busy}
      keyboard={!busy}
      closable={!busy}
      footer={
        items ? (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            {chosen ? (
              <Typography.Text type="secondary">
                {t('Print.Page')} {index + 1} / {items.length}
              </Typography.Text>
            ) : (
              <Space>
                <Button
                  icon={<LeftOutlined />}
                  aria-label={items.joined ? t('Print.Previous') : t('上一条')}
                  disabled={busy || !index}
                  onClick={() => change(index - 1)}
                />
                {unit}
                {items.length > 10 ? (
                  <Input
                    aria-label={unit}
                    size="small"
                    inputMode="numeric"
                    disabled={busy}
                    value={jump ?? String(index + 1)}
                    style={{ width: 74, textAlign: 'center' }}
                    onFocus={(event) => event.target.select()}
                    onChange={(event) => setJump(event.target.value.replace(/\D/g, ''))}
                    onPressEnter={(event) => event.currentTarget.blur()}
                    onBlur={(event) => {
                      setJump(undefined);
                      change(Number(event.target.value) - 1);
                    }}
                  />
                ) : (
                  index + 1
                )}
                / {items.length}
                <Button
                  icon={<RightOutlined />}
                  aria-label={items.joined ? t('Print.Next') : t('下一条')}
                  disabled={busy || index === items.length - 1}
                  onClick={() => change(index + 1)}
                />
              </Space>
            )}
            <Space wrap>
              <Button disabled={busy} onClick={onClose}>
                {t('关闭')}
              </Button>
              {exportSource && (
                <ExportButtons
                  {...exportSource(index)}
                  description={t(history ? 'Export.SingleHistory' : 'Export.Batch')}
                  disabled={!ready || !!parsed.error || busy}
                  onBusy={setExporting}
                />
              )}
              {chosen && onPrintCurrent && (
                <Button
                  icon={<PrinterOutlined />}
                  disabled={busy || !ready || !!parsed.error}
                  onClick={() => onPrintCurrent({ id: chosen.id, copy: chosen.copy })}
                >
                  {t('Serial.PrintOne')}
                </Button>
              )}
              <Button
                type="primary"
                icon={<PrinterOutlined />}
                disabled={!ready || !!parsed.error || exporting}
                loading={printing}
                onClick={() => onPrint(index)}
              >
                {history ? t('补打此条') : t('打印全部') + ' (' + items.total + ')'}
              </Button>
            </Space>
          </div>
        ) : null
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '62vh', gap: 12, paddingBlock: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          {item && (
            <Space wrap>
              <Typography.Text strong>{item.name}</Typography.Text>
              <Tag>{item.code}</Tag>
              {layout && (
                <Tag color="success">
                  {t('Print.Join')} {layout.x} × {layout.y} · {layout.width} × {layout.height} mm
                </Tag>
              )}
              {!multiple && records[0].sourceId != null && (
                <Typography.Text type="secondary">
                  {t('数据 ID')} · {records[0].sourceId}
                </Typography.Text>
              )}
            </Space>
          )}
          {canChoose && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginInlineStart: 'auto',
                width: 'min(100%, 380px)',
              }}
            >
              <Typography.Text style={{ whiteSpace: 'nowrap' }}>{t('当前模板')}</Typography.Text>
              <TemplateSelect selection={{ ...selection, onSelect: select }} disabled={busy} />
            </div>
          )}
        </div>
        {chosen && (
          <SerialPicker
            serial={items.serial}
            group={position.group}
            index={position.index}
            busy={busy}
            choose={(next) => {
              if (next.page !== index) setReady(false);
              setBookmark({ id: next.id, copy: next.copy });
            }}
          />
        )}
        {match && match.count < match.total && (
          <Alert
            type="warning"
            showIcon
            message={
              t('匹配记录') +
              ' ' +
              match.count +
              ' / ' +
              match.total +
              ' · ' +
              t('部分记录不匹配此模板。继续后，未匹配的记录也将按此模板打印。')
            }
          />
        )}
        {!items &&
          (error ? (
            <Alert
              type="error"
              showIcon
              message={error}
              action={
                <Button size="small" onClick={onRetry}>
                  {t('重试')}
                </Button>
              }
            />
          ) : (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
              <Spin />
            </div>
          ))}
        {showRecords && (
          <div
            key={'records-' + index}
            style={{
              flexShrink: 0,
              maxHeight: '14vh',
              overflow: 'auto',
              padding: 12,
              background: ut.surfaceSubtle,
              borderRadius: ut.radiusSm,
            }}
          >
            {records.map(({ sourceId, display }, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '4px 24px',
                  flexWrap: 'wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {multiple && (
                  <Typography.Text type="secondary">
                    {chosen?.cell === i && <Tag color="processing">{t('Serial.Current')}</Tag>}#{i + 1}{' '}
                    {sourceId != null && t('数据 ID') + ' · ' + sourceId}
                  </Typography.Text>
                )}
                {Object.entries(display).map(([key, value]) => (
                  <div key={key}>
                    <span style={{ color: ut.textSecondary, marginInlineEnd: 8 }}>{displayTitle(collection, key)}</span>
                    {valueText(value)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {items &&
          (parsed.error ? (
            <Alert type="error" showIcon message={parsed.error} />
          ) : (
            <BusinessPreview
              key={index}
              template={parsed.template}
              data={rows}
              ids={ids}
              sheet={page}
              layout={layout}
              category={item.category}
              onReady={setReady}
            />
          ))}
      </div>
    </Modal>
  );
}
