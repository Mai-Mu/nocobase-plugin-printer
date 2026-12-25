import React, { useMemo, useState } from 'react';
import { LeftOutlined, PrinterOutlined, RightOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { errorText, unpack } from '../library-derive';
import { useT } from '../locale';
import { BusinessPreview } from '../print';
import { ExportButtons } from '../print/ExportButtons';
import type { ExportSource } from '../print/export-derive';
import { displayTitle, Match, previewPages } from './actions-derive';
import { usePrinterCollections } from '../usePrinter';

interface DialogProps {
  busy: boolean;
  onClose: () => void;
}

export function ChooseTemplate({
  matches,
  preview,
  busy,
  onClose,
  onSelect,
}: DialogProps & {
  matches: Match[];
  preview: boolean;
  onSelect: (code: string) => void;
}) {
  const t = useT();
  const [choice, setChoice] = useState<string>(matches.length === 1 ? matches[0].code : undefined);
  const selected = matches.find((item) => item.code === choice);
  const partial = selected && selected.count < selected.total;
  return (
    <Modal
      open
      title={t('选择打印模板')}
      width={560}
      onCancel={onClose}
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
      cancelButtonProps={{ disabled: busy }}
      cancelText={t('取消')}
      okText={preview ? t('查看预览') : t('打印整批')}
      okButtonProps={{ disabled: !selected, loading: busy }}
      onOk={() => onSelect(choice)}
    >
      <Space direction="vertical" size={14} style={{ width: '100%', marginBlock: 12 }}>
        <Typography.Text type="secondary">{t('匹配数按模板统计，选择的模板将用于整批记录。')}</Typography.Text>
        <Select
          showSearch
          optionFilterProp="label"
          style={{ width: '100%' }}
          placeholder={t('选择打印模板')}
          value={choice}
          onChange={setChoice}
          disabled={busy}
          options={matches.map((item) => ({
            value: item.code,
            label: item.name + ' · ' + item.code + '  (' + item.count + '/' + item.total + ')',
          }))}
        />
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
  items: ReturnType<typeof previewPages>;
  collectionName?: string;
  initialPage?: number;
  history?: boolean;
  exportSource?: (index: number) => ExportSource;
  onPrint: (index: number) => void;
}

export function Preview({
  items,
  collectionName,
  initialPage = 0,
  history,
  busy: printing,
  onClose,
  onPrint,
  exportSource,
}: PreviewProps) {
  const [exporting, setExporting] = useState(false);
  const busy = printing || exporting;
  const ut = useKitTheme();
  const t = useT();
  const [index, setIndex] = useState(initialPage);
  const [jump, setJump] = useState<string>();
  const [ready, setReady] = useState(false);
  const { group: item, rows, page, records } = useMemo(() => items.at(index), [items, index]);
  const ids = useMemo(
    () => (item.category === 'DOCUMENT' || history ? records.map((record) => record.sourceId) : item.ids),
    [item, records, history],
  );
  const layout = item.category === 'LABEL' && item.layout?.enabled === true ? item.layout : undefined;
  const unit = items.joined ? t('Print.Page') : t('记录');
  const parsed = useMemo(() => {
    try {
      const source = typeof item.template === 'string' ? JSON.parse(item.template) : item.template;
      return { template: unpack(source, t) };
    } catch (e) {
      return { error: errorText(e) };
    }
  }, [item, t]);
  const collection = usePrinterCollections().find((c) => c.name === collectionName);
  const multiple = records.length > 1;
  const showRecords = multiple || Object.keys(records[0].display).length > 0;
  function change(next: number) {
    if (busy || !Number.isInteger(next) || next < 0 || next >= items.length || next === index) return;
    setReady(false);
    setIndex(next);
  }

  return (
    <Modal
      open
      width={960}
      title={history ? t('历史快照') : t('打印预览')}
      onCancel={onClose}
      maskClosable={!busy}
      keyboard={!busy}
      closable={!busy}
      footer={
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
        >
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
          <Space>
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
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '62vh', gap: 12, paddingBlock: 8 }}>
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
                    #{i + 1} {sourceId != null && t('数据 ID') + ' · ' + sourceId}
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
        {parsed.error ? (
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
        )}
        <Typography.Text type="secondary">
          {exportSource && t(history ? 'Export.SingleHistory' : 'Export.Batch') + ' '}
          {t('提交后将记录打印次数，取消浏览器打印不会撤销记录。')}
        </Typography.Text>
      </div>
    </Modal>
  );
}
