import React from 'react';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Button, Select, Space, Typography } from 'antd';
import { useT } from '../locale';
import type { LabelPosition, previewPages } from './actions-derive';

interface Props {
  serial: NonNullable<ReturnType<typeof previewPages>['serial']>;
  group: number;
  index: number;
  busy: boolean;
  choose: (entry: LabelPosition) => void;
}

export function SerialPicker({ serial, group, index, busy, choose }: Props) {
  const t = useT();
  const { groups } = serial;
  const title = serial.split ? t('Hook.Label') : serial.title;
  const { entries } = groups[group];
  const common = { showSearch: true, optionFilterProp: 'label', disabled: busy, popupMatchSelectWidth: true };
  return (
    <Space wrap size={12}>
      {groups.length > 1 && (
        <Space size={6}>
          <Typography.Text>{t('Serial.Order')}</Typography.Text>
          <Select
            {...common}
            aria-label={t('Serial.Order')}
            style={{ width: 190 }}
            options={groups.map((g, i) => ({ value: i, label: g.title + ' (' + g.entries.length + ')' }))}
            value={group}
            onChange={(next) => choose(groups[next].entries[0])}
          />
        </Space>
      )}
      <Space size={6}>
        {title && <Typography.Text>{title}</Typography.Text>}
        <Space.Compact>
          <Button
            icon={<LeftOutlined />}
            aria-label={t('Serial.Previous')}
            disabled={busy || !index}
            onClick={() => choose(entries[index - 1])}
          />
          <Select
            {...common}
            aria-label={title || t('Serial.Number')}
            style={{ width: 240 }}
            options={entries.map((item, i) => ({
              label:
                item.splitCount > 1
                  ? item.text +
                    ' · ' +
                    t('Hook.SplitPosition', {
                      split: item.splitIndex,
                      splits: item.splitCount,
                      copy: item.copyIndex,
                      copies: item.copyCount,
                    })
                  : item.text,
              value: i,
            }))}
            value={index}
            onChange={(next) => choose(entries[next])}
          />
          <Button
            icon={<RightOutlined />}
            aria-label={t('Serial.Next')}
            disabled={busy || index === entries.length - 1}
            onClick={() => choose(entries[index + 1])}
          />
        </Space.Compact>
        <Typography.Text type="secondary">
          {index + 1} / {entries.length}
        </Typography.Text>
      </Space>
    </Space>
  );
}
