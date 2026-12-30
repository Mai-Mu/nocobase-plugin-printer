import React from 'react';
import { Form, Select, Typography } from 'antd';
import { ApiOutlined } from '@ant-design/icons';
import type { PrintType } from '../../common/contracts';
import type { HookCatalog, HookSource } from '../../common/hooks';
import { supportsType } from '../../common/hooks';
import { useT } from '../locale';
import { codeOptions, selectProps } from '../fields-derive';
import { DrawerSection, drawerGrid } from './ManagementDrawer';

const stages = ['before', 'after'] as const;
const names = { before: 'beforeHook', after: 'afterHook' } as const;

export function HookSummary({ type, hooks }: { type: PrintType; hooks?: HookCatalog }) {
  const t = useT();
  if (!type.beforeHook && !type.afterHook) return <>—</>;
  return (
    <>
      {stages.map((stage) => {
        const code = type[names[stage]];
        if (!code) return null;
        const found = hooks?.[stage].find((h) => h.code === code && supportsType(h, type));
        return (
          <div key={stage}>
            <Typography.Text type={found ? undefined : 'danger'}>
              {t(stage === 'before' ? 'Hook.Before' : 'Hook.After')} ·{' '}
              {found?.name ?? code + ' (' + t('Hook.Invalid') + ')'}
            </Typography.Text>
          </div>
        );
      })}
    </>
  );
}

export function HookFields({ hooks, mode }: { hooks?: HookCatalog; mode: HookSource['mode'] }) {
  const t = useT();
  const form = Form.useFormInstance();
  const sourceName = Form.useWatch('sourceName', form);
  const current = { before: Form.useWatch('beforeHook', form), after: Form.useWatch('afterHook', form) };
  return (
    <DrawerSection title={t('Hook.Title')} icon={<ApiOutlined />}>
      <div style={drawerGrid}>
        {stages.map((stage) => {
          const selected = current[stage];
          const list = (hooks?.[stage] || []).filter((h) => supportsType(h, { mode, sourceName }));
          const value = list.find((h) => h.code === selected);
          const outputs = stage === 'before' ? hooks?.before.find((h) => h.code === selected)?.outputFields : undefined;
          const invalid = sourceName && selected && !value;
          const options: { label: string; value: string; disabled?: boolean }[] = codeOptions(list);
          if (invalid)
            options.unshift({ label: selected + ' (' + t('Hook.Invalid') + ')', value: selected, disabled: true });
          const label = t(stage === 'before' ? 'Hook.Before' : 'Hook.After');
          const fields = value?.inputFields;
          return (
            <Form.Item
              key={stage}
              label={label}
              tooltip={t(stage === 'before' ? 'Hook.BeforeHelp' : 'Hook.AfterHelp')}
              name={names[stage]}
              validateStatus={invalid ? 'error' : undefined}
              help={invalid ? t('Hook.Fix') : undefined}
              extra={
                value && (
                  <Typography.Text type="secondary">
                    {(value.inputs || ['records'])
                      .map((v) => t(v === 'records' ? 'Hook.Records' : 'Hook.Data'))
                      .join(' / ')}
                    {!!fields?.length && (
                      <>
                        {' '}
                        · {t('Hook.Depends')} {fields.join(', ')}
                      </>
                    )}
                    {!!outputs?.length && (
                      <span style={{ display: 'block', overflowWrap: 'anywhere' }}>
                        {t('Hook.Outputs')} {outputs.map((f) => f.title + ' (' + f.name + ')').join(', ')}
                      </span>
                    )}
                  </Typography.Text>
                )
              }
            >
              <Select
                {...selectProps}
                allowClear
                aria-label={label}
                options={options}
                disabled={!sourceName}
                notFoundContent={t('Hook.Empty')}
                placeholder={t('Hook.None')}
              />
            </Form.Item>
          );
        })}
      </div>
    </DrawerSection>
  );
}
