import React, { useState } from 'react';
import { Button, Checkbox, Collapse, Input, InputNumber, Modal, Select, Space, Typography } from 'antd';
import { RotateRightOutlined, UndoOutlined } from '@ant-design/icons';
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
    paperNumberDisabled: panel.paperNumberDisabled ?? !documentMode,
  } as Panel);
  const width = Number(draft.width);
  const height = Number(draft.height);
  const wm = draft.watermarkOptions || {};
  const guides = showGuides(draft, documentMode);
  const { paperHeader, paperFooter, minimum, height: points } = pageBounds(draft);
  const resize = (w: number, h: number) =>
    setDraft({
      ...draft,
      width: w,
      height: h,
      ...(guides && h > 0 && height > 0 && h !== height ? resizeGuides(draft, h) : {}),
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
  // 相反方向共用一个有符号的值，向左输入后自动清空向右输入，旧模板也能直接回显。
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
    const next = guides ? { ...draft, paperHeader, paperFooter } : draft;
    if (Number(panel.width) === width && Number(panel.height) === height) return onApply(next);
    onApply({
      ...next,
      width,
      height,
      paperFooter: guides ? paperFooter : height * ptPerMm,
      paperType: '',
      paperList: { ...draft.paperList, width, height, paperType: '' },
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
      okButtonProps={{ disabled: !!formatError || !(width > 0 && height > 0 && width <= 2000 && height <= 2000) }}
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
        <Checkbox
          style={{ gridColumn: '1 / -1' }}
          checked={guides}
          onChange={(e) =>
            setDraft({ ...draft, pageGuides: e.target.checked, paperHeader: undefined, paperFooter: undefined })
          }
        >
          {t('显示页眉和页脚分界线')}
        </Checkbox>
        {guides && (
          <>
            {guideInput('paperHeader', '页眉线', paperHeader, 0, paperFooter - minimum)}
            {guideInput('paperFooter', '页脚线', paperFooter, paperHeader + minimum, points)}
            <div style={{ gridColumn: '1 / -1', fontSize: 12 }}>
              {t('在画布上拖动分界线。页眉线上方和页脚线下方的元素会在每页重复。')}
            </div>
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
                  <Checkbox
                    style={{ gridColumn: documentMode ? undefined : '1 / -1' }}
                    checked={!draft.paperNumberDisabled}
                    onChange={(e) => set('paperNumberDisabled', !e.target.checked)}
                  >
                    {t('显示页码')}
                  </Checkbox>
                  {documentMode && (
                    <>
                      <Checkbox
                        disabled={!canContinue}
                        checked={canContinue && draft.paperNumberContinue === true}
                        onChange={(e) => set('paperNumberContinue', e.target.checked)}
                      >
                        {t('连续页码')}
                      </Checkbox>
                      <Typography.Text type="secondary" style={{ gridColumn: '1 / -1', fontSize: 12 }}>
                        {t('Paper.ContinueHint')}
                      </Typography.Text>
                    </>
                  )}
                  {number('paperNumberLeft', '横坐标', t('Paper.AutoRight'))}
                  {number('paperNumberTop', '纵坐标', String(defaultNumberTop(height)))}
                  <Field wide label={t('页码格式')}>
                    <PresetInput
                      label={t('页码格式')}
                      value={draft.paperNumberFormat}
                      placeholder={defaultPageFormat}
                      options={patterns.map((value) => ({ value, label: pageNumberText(value, 1, 10) }))}
                      onChange={(value) => set('paperNumberFormat', value)}
                    />
                    <Typography.Text type={formatError ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
                      {formatError ? t(formatError) : t('Paper.NumberHint')}
                    </Typography.Text>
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
                    <Input
                      value={wm.content}
                      onChange={(e) => set('watermarkOptions', { ...wm, content: e.target.value })}
                    />
                  </Field>
                  <Field label={t('水印字号（px）')}>
                    <InputNumber
                      style={{ width: '100%' }}
                      min={1}
                      value={parseFloat(wm.fontSize) || 14}
                      onChange={(n) => set('watermarkOptions', { ...wm, fontSize: n + 'px' })}
                    />
                  </Field>
                  <Field label={t('旋转角度')}>
                    <InputNumber
                      style={{ width: '100%' }}
                      value={wm.rotate}
                      onChange={(n) => set('watermarkOptions', { ...wm, rotate: n })}
                    />
                  </Field>
                  <Field label={t('水印颜色')}>
                    <Input
                      value={wm.fillStyle}
                      onChange={(e) => set('watermarkOptions', { ...wm, fillStyle: e.target.value })}
                    />
                  </Field>
                  <Checkbox
                    checked={!!wm.timestamp}
                    onChange={(e) => set('watermarkOptions', { ...wm, timestamp: e.target.checked })}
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
