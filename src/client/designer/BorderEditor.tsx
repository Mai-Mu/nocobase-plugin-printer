import React, { useState } from 'react';
import { Button, InputNumber, Select, Space, Tooltip } from 'antd';
import { UndoOutlined } from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { defaultPen, effectiveEdges, Edges, Line, lines, sides, stroke } from '../engine/paper-style';
import { Field, ColorInput } from './Controls';
import { Item, kindOf } from './designer-derive';

const names: Record<Line, string> = {
  top: '上边框',
  bottom: '下边框',
  left: '左边框',
  right: '右边框',
  horizontal: '内部横线',
  vertical: '内部竖线',
  header: '表头下边线',
};
const styles = { solid: '实线', dashed: '虚线', dotted: '点线', double: '双线' };

export function BorderEditor({ item, onChange }: { item: Item; onChange: (value?: Edges) => void }) {
  const t = useT();
  const theme = useKitTheme();
  const o = item.options;
  const kind = kindOf(item);
  const table = kind === 'table' || kind === 'emptyTable';
  const available: readonly Line[] = table ? lines : kind === 'vline' ? ['left'] : kind === 'hline' ? ['top'] : sides;
  const [pen, setPen] = useState(() => defaultPen(o));
  const edges = effectiveEdges(o, kind);
  function preset(selection: readonly Line[], clear = false) {
    const result = { ...o.borderEdges };
    for (const key of selection) result[key] = clear ? null : pen;
    onChange(result);
  }
  function line(key: Line) {
    const vertical = key === 'left' || key === 'right' || key === 'vertical';
    const edge = edges[key];
    const same = stroke(edge) === stroke(pen);
    const at = { left: 0, top: 0, right: 100, bottom: 100, header: 33.33, horizontal: 66.67, vertical: 50 }[key] + '%';
    const label = t(names[key]);
    const description = edge
      ? [label, t(styles[edge.style]), edge.width + ' pt', edge.color].join(' · ')
      : label + ' · ' + t('无');
    const value = edge ? stroke(edge) : '1px dashed ' + theme.token.colorBorder;
    return (
      <Tooltip title={description} key={key}>
        <Button
          type="text"
          size="small"
          aria-label={label}
          aria-pressed={!!edge}
          onClick={() => preset([key], same)}
          style={{
            position: 'absolute',
            padding: 0,
            minWidth: 0,
            boxShadow: 'none',
            border: 0,
            ...(vertical
              ? { left: at, top: 0, width: 18, height: '100%', transform: 'translateX(-50%)' }
              : { top: at, left: 0, width: '100%', height: 18, transform: 'translateY(-50%)' }),
          }}
        >
          <span
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              ...(vertical
                ? { height: '100%', top: 0, left: '50%', borderLeft: value, transform: 'translateX(-50%)' }
                : { width: '100%', left: 0, top: '50%', borderTop: value, transform: 'translateY(-50%)' }),
            }}
          />
        </Button>
      </Tooltip>
    );
  }
  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 86px', gap: 8 }}>
        <Field label={t('边框样式')}>
          <Select
            aria-label={t('边框样式')}
            value={pen.style}
            options={Object.entries(styles).map(([value, name]) => ({
              value,
              label: (
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {t(name)}
                  <span style={{ flex: 1, borderTop: '3px ' + value + ' currentColor' }} />
                </span>
              ),
            }))}
            onChange={(style) => setPen({ ...pen, style })}
          />
        </Field>
        <Field label={t('边框大小')}>
          <InputNumber
            aria-label={t('边框大小')}
            min={0.01}
            step={0.25}
            suffix="pt"
            style={{ width: '100%' }}
            value={pen.width}
            onChange={(width) => setPen({ ...pen, width: width ?? 0.75 })}
          />
        </Field>
      </div>
      <Field label={t('边框颜色')}>
        <ColorInput
          label={t('边框颜色')}
          placeholder="#000000"
          value={pen.color}
          onChange={(color) => setPen({ ...pen, color: color || '#000000' })}
        />
      </Field>
      <Space size={[4, 4]} wrap>
        <Button size="small" onClick={() => preset(available, true)}>
          {t('无框线')}
        </Button>
        <Button size="small" onClick={() => preset(available.filter((key) => sides.some((side) => side === key)))}>
          {t(available.length === 1 ? '应用' : '外框')}
        </Button>
        {table && (
          <>
            <Button size="small" onClick={() => preset(['vertical', 'horizontal', 'header'])}>
              {t('内部框线')}
            </Button>
            <Button size="small" onClick={() => preset(available)}>
              {t('所有框线')}
            </Button>
          </>
        )}
        <Tooltip title={t('恢复默认')}>
          <Button
            size="small"
            icon={<UndoOutlined />}
            aria-label={t('恢复默认')}
            disabled={!o.borderEdges}
            onClick={() => onChange()}
          />
        </Tooltip>
      </Space>
      <div
        style={{
          borderRadius: theme.radiusSm,
          border: '1px solid ' + theme.border,
          padding: 22,
          background: '#ffffff',
        }}
      >
        <div
          style={{
            position: 'relative',
            height: table ? 118 : 80,
            display: 'grid',
            gridTemplateColumns: table ? '1fr 1fr' : '1fr',
            alignItems: 'center',
            justifyItems: 'center',
            color: '#707070',
          }}
        >
          {table ? (
            ['表头', '表头', '表体', '表体', '表体', '表体'].map((name, i) => (
              <span key={i} style={{ fontSize: 12 }}>
                {t(name)}
              </span>
            ))
          ) : (
            <span>Aa</span>
          )}
          {available.map(line)}
        </div>
      </div>
      <span style={{ fontSize: 12, color: theme.textSecondary }}>{t('Border.Hint')}</span>
    </div>
  );
}
