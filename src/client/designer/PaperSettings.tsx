import React, { useState } from 'react';
import { Help } from '../Help';
import { Button, Checkbox, Collapse, Input, InputNumber, Modal, Select, Space, Typography } from 'antd';
import { RotateRightOutlined, UndoOutlined } from '@ant-design/icons';
import { millimeters, points as toPoints } from '../../common/design-model';
import { useT } from '../locale';
import { Field, fieldGrid, PresetInput } from './Controls';
import { Panel, ptPerMm } from './designer-derive';
import {
  defaultNumberTop,
  defaultPageFormat,
  pageBounds,
  pageFormatError,
  pageNumberText,
  panelOffset,
  paperSizeLabel,
  resizeGuides,
  showGuides,
} from '../engine/page-derive';

const presets = [
  [100, 70],
  [5, 5],
  [4, 4],
  [10, 10],
  [40, 30],
  [50, 30],
  [60, 40],
  [80, 50],
  [100, 100],
  [100, 150],
  [210, 297],
  [297, 210],
];

export function PaperSettings({
  panel,
  documentMode,
  canContinue,
  onCancel,
  onApply,
}: {
  panel: Panel;
  documentMode: boolean;
  canContinue: boolean;
  onCancel: () => void;
  onApply: (panel: Panel) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState({
    ...panel,
    paperNumberDisabled: panel.paperNumberDisabled ?? (!documentMode || !!panel.flow),
  } as Panel);
  const width = Number(draft.width);
  const height = Number(draft.height);
  const wm = draft.watermark || {};
  const guides = showGuides(draft, documentMode);
  const { paperHeader, paperFooter, minimum, height: points } = pageBounds(draft);
  const resize = (w: number, h: number) =>
    setDraft({
      ...draft,
      width: w,
      height: h,
      ...((guides || draft.flow || draft.paperFooter != null) && h > 0 && height > 0 && h !== height
        ? resizeGuides(draft, h)
        : {}),
    });
  const set = (key: string, value: any) =>
    key === 'height' ? resize(width, value) : setDraft({ ...draft, [key]: value });
  const guideInput = (key: string, name: string, value: number, min: number, max: number) => (
    <Field label={t(name)}>
      <InputNumber
        aria-label={t(name)}
        style={{ width: '100%' }}
        suffix="pt"
        min={min}
        max={max}
        precision={2}
        step={0.1}
        value={value}
        onChange={(n) => set(key, n ?? undefined)}
      />
    </Field>
  );
  const number = (key: string, name: string, placeholder?: string) => {
    const mm = key === 'width' || key === 'height';
    return (
      <Field label={t(name)}>
        <InputNumber
          aria-label={t(name)}
          style={{ width: '100%' }}
          step={mm ? 1 : 0.1}
          min={mm ? 0.01 : 0}
          max={mm ? 2000 : undefined}
          placeholder={placeholder}
          suffix={mm ? undefined : 'pt'}
          value={draft[key] == null ? null : Number(draft[key])}
          onChange={(n) => set(key, n ?? undefined)}
        />
      </Field>
    );
  };
  const { x, y } = panelOffset(draft);
  // 相反方向共用一个有符号的值，向左输入后自动清空向右输入。
  const offsetInput = (name: string, key: 'leftOffset' | 'topOffset', sign: 1 | -1, gridArea: string) => {
    const amount = (key === 'leftOffset' ? x : y) * sign;
    return (
      <InputNumber
        aria-label={t(name)}
        prefix={t(name)}
        style={{ width: '100%', gridArea }}
        min={0}
        precision={2}
        step={0.1}
        placeholder="0"
        value={amount > 0 ? amount : null}
        onChange={(n) => {
          if (n || amount > 0) set(key, n ? n * sign : 0);
        }}
      />
    );
  };
  const margin = draft.flow ? draft.margin || 0 : 0;
  const marginError =
    !!draft.flow &&
    (margin * 2 >= Math.min(width, height) * ptPerMm ||
      paperHeader + 0.01 < margin ||
      paperFooter - 0.01 > height * ptPerMm - margin ||
      paperFooter <= paperHeader);
  const dimensions = width + ' × ' + height + ' mm';
  const formatError = pageFormatError(draft.paperNumberFormat);
  const patterns = [
    defaultPageFormat,
    '${paperNo} / ${paperCount}',
    '${paperNo}',
    '— ${paperNo} —',
    t('Paper.Page'),
    t('Paper.PageOf'),
  ];
  function apply() {
    const next =
      guides || draft.flow
        ? { ...draft, paperHeader: draft.paperHeader ?? paperHeader, paperFooter: draft.paperFooter ?? paperFooter }
        : { ...draft };
    if (panel.flow !== draft.flow) {
      next.items = panel.items.map(({ region, gap, ...rest }) => rest);
      if (draft.flow) next.items.sort((a, b) => a.options.top - b.options.top);
    }
    if (Number(panel.width) === width && Number(panel.height) === height) return onApply(next);
    onApply({
      ...next,
      width,
      height,
      paperFooter: guides || draft.flow ? paperFooter : height * ptPerMm,
      paperType: '',
    });
  }
  return (
    <Modal
      open
      centered
      title={t('画板设置')}
      onCancel={onCancel}
      onOk={apply}
      okText={t('应用')}
      cancelText={t('取消')}
      okButtonProps={{
        disabled: marginError || !!formatError || !(width > 0 && height > 0 && width <= 2000 && height <= 2000),
      }}
    >
      <div style={{ ...fieldGrid, maxHeight: '64vh', overflowY: 'auto', padding: 2 }}>
        <Field wide label={t('纸张规格')}>
          <Space.Compact block>
            <Select
              style={{ flex: 1 }}
              aria-label={t('纸张规格')}
              value={dimensions}
              options={presets.map(([w, h]) => ({
                value: w + ' × ' + h + ' mm',
                label: paperSizeLabel(w, h, t),
                w,
                h,
              }))}
              onChange={(_, choice: any) => resize(choice.w, choice.h)}
            />
            <Button icon={<RotateRightOutlined />} onClick={() => resize(height, width)}>
              {t('旋转')}
            </Button>
          </Space.Compact>
        </Field>
        {number('width', '宽度（mm）')}
        {number('height', '高度（mm）')}
        <Field wide label={t('画板偏移') + '（pt）'}>
          <div
            style={{
              display: 'grid',
              gridTemplateAreas: '". up ." "left reset right" ". down ."',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 6,
            }}
          >
            {offsetInput('上偏移', 'topOffset', -1, 'up')}
            {offsetInput('左偏移', 'leftOffset', -1, 'left')}
            <Button
              style={{ gridArea: 'reset' }}
              type="text"
              icon={<UndoOutlined />}
              disabled={!x && !y}
              onClick={() => setDraft({ ...draft, leftOffset: 0, topOffset: 0 })}
            >
              {t('偏移归零')}
            </Button>
            {offsetInput('右偏移', 'leftOffset', 1, 'right')}
            {offsetInput('下偏移', 'topOffset', 1, 'down')}
          </div>
        </Field>
        <span style={{ gridColumn: '1 / -1' }}>
          <Checkbox checked={guides} onChange={(e) => setDraft({ ...draft, pageGuides: e.target.checked })}>
            {t('显示页眉和页脚分界线')}
          </Checkbox>
          <Help title={t('在画布上拖动分界线。页眉线上方和页脚线下方的元素会在每页重复。')} />
        </span>
        {documentMode && (
          <span style={{ gridColumn: '1 / -1' }}>
            <Checkbox
              checked={!!draft.flow}
              onChange={(e) => setDraft({ ...draft, flow: e.target.checked, margin: 0 })}
            >
              {t('Template.Flow')}
            </Checkbox>
            <Help title={t('Template.FlowHint')} />
          </span>
        )}
        {documentMode && draft.flow && (
          <Field wide label={t('Template.FlowMargin')} hint={t('Template.FlowMarginHint')}>
            <InputNumber
              aria-label={t('Template.FlowMargin')}
              min={0}
              precision={2}
              value={millimeters(margin)}
              style={{ width: '100%' }}
              onChange={(n) => {
                const next = toPoints(n ?? 0),
                  delta = next - margin;
                setDraft({
                  ...draft,
                  margin: next,
                  paperHeader: (draft.paperHeader ?? paperHeader) + delta,
                  paperFooter: (draft.paperFooter ?? paperFooter) - delta,
                });
              }}
            />
            {marginError && <Typography.Text type="danger">{t('Template.Region')}</Typography.Text>}
          </Field>
        )}
        {guides && (
          <>
            {guideInput('paperHeader', '页眉线', paperHeader, margin, paperFooter - minimum)}
            {guideInput('paperFooter', '页脚线', paperFooter, paperHeader + minimum, points - margin)}
          </>
        )}
        <Collapse
          ghost
          defaultActiveKey={formatError ? ['pagination'] : []}
          style={{ gridColumn: '1 / -1' }}
          items={[
            {
              key: 'pagination',
              label: t('页码设置'),
              children: (
                <div style={fieldGrid}>
                  {documentMode && (
                    <>
                      <Checkbox
                        style={{ alignSelf: 'center' }}
                        checked={draft.panelPageRule !== 'none'}
                        onChange={(e) => set('panelPageRule', e.target.checked ? undefined : 'none')}
                      >
                        {t('Template.Paginate')}
                      </Checkbox>
                      <Field label={t('Template.PadTo')}>
                        <Select
                          aria-label={t('Template.PadTo')}
                          disabled={draft.panelPageRule === 'none'}
                          style={{ width: '100%' }}
                          value={draft.panelPaperRule || ''}
                          onChange={(v) => set('panelPaperRule', v || undefined)}
                          options={[
                            { value: '', label: t('Template.KeepPages') },
                            { value: 'even', label: t('Template.EvenPages') },
                            { value: 'odd', label: t('Template.OddPages') },
                          ]}
                        />
                      </Field>
                    </>
                  )}
                  <Checkbox
                    style={{ gridColumn: documentMode ? undefined : '1 / -1' }}
                    checked={!draft.paperNumberDisabled}
                    onChange={(e) => set('paperNumberDisabled', !e.target.checked)}
                  >
                    {t('显示页码')}
                  </Checkbox>
                  {documentMode && (
                    <span>
                      <Checkbox
                        disabled={!canContinue}
                        checked={canContinue && draft.paperNumberContinue === true}
                        onChange={(e) => set('paperNumberContinue', e.target.checked)}
                      >
                        {t('连续页码')}
                      </Checkbox>
                      <Help title={t('Paper.ContinueHint')} />
                    </span>
                  )}
                  {number('paperNumberLeft', '横坐标', t('Paper.AutoRight'))}
                  {number('paperNumberTop', '纵坐标', String(defaultNumberTop(height)))}
                  <Field wide label={t('页码格式')} hint={t('Paper.NumberHint')}>
                    <PresetInput
                      label={t('页码格式')}
                      value={draft.paperNumberFormat}
                      placeholder={defaultPageFormat}
                      options={patterns.map((value) => ({ value, label: pageNumberText(value, 1, 10) }))}
                      onChange={(value) => set('paperNumberFormat', value)}
                    />
                    {formatError && (
                      <Typography.Text type="danger" style={{ fontSize: 12 }}>
                        {t(formatError)}
                      </Typography.Text>
                    )}
                  </Field>
                </div>
              ),
            },
            {
              key: 'watermark',
              label: t('水印设置'),
              children: (
                <div style={fieldGrid}>
                  <Field wide label={t('水印文字')}>
                    <Input value={wm.content} onChange={(e) => set('watermark', { ...wm, content: e.target.value })} />
                  </Field>
                  <Field label={t('水印字号（px）')}>
                    <InputNumber
                      style={{ width: '100%' }}
                      min={1}
                      value={wm.fontSize ? (wm.fontSize * 4) / 3 : 14}
                      onChange={(n) => set('watermark', { ...wm, fontSize: n ? n * 0.75 : undefined })}
                    />
                  </Field>
                  <Field label={t('旋转角度')}>
                    <InputNumber
                      style={{ width: '100%' }}
                      value={wm.rotate}
                      onChange={(n) => set('watermark', { ...wm, rotate: n ?? undefined })}
                    />
                  </Field>
                  <Field label={t('水印颜色')}>
                    <Input
                      value={wm.color}
                      onChange={(e) => set('watermark', { ...wm, color: e.target.value || undefined })}
                    />
                  </Field>
                  <Checkbox
                    checked={!!wm.timestamp}
                    onChange={(e) => set('watermark', { ...wm, timestamp: e.target.checked })}
                  >
                    {t('水印显示日期')}
                  </Checkbox>
                </div>
              ),
            },
          ]}
        />
      </div>
    </Modal>
  );
}
