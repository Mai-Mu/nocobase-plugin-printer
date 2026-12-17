import React, { useMemo, useState } from 'react';
import { DatabaseOutlined, FileTextOutlined, FilterOutlined } from '@ant-design/icons';
import { createForm } from '@formily/core';
import { FormProvider, FieldContext, ObjectField, SchemaContext, Schema } from '@formily/react';
import {
  Filter,
  PendingFilterChangesContext,
  SchemaComponentOptions,
  usePendingFilterChangesManager,
} from '@nocobase/client';
import { Alert, Button, Drawer, Form, Input, InputNumber, Radio, Select, Space, Switch, Tag, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import type { FieldNode, PrinterCollection, Settings } from '../../common/contracts';
import { extractFields, validPath } from '../../common/resolve';
import { errorText, TemplateConfig } from '../library-derive';
import { codeOptions, fieldOptions, selectProps, typeFields } from '../fields-derive';

function filterOptions(fields: FieldNode[], t: (key: string) => string) {
  return fields.map((f) => {
    const basic = { name: f.value, title: f.label };
    if (f.children?.length) return { ...basic, children: filterOptions(f.children, t) };
    const number = ['integer', 'bigInt', 'float', 'double', 'decimal', 'number'].includes(f.type);
    const bool = f.type === 'boolean';
    const compare = [
      { label: t('大于'), value: '$gt' },
      { label: t('大于等于'), value: '$gte' },
      { label: t('小于'), value: '$lt' },
      { label: t('小于等于'), value: '$lte' },
    ];
    const contents = [
      { label: t('包含'), value: '$includes' },
      { label: t('不包含'), value: '$notIncludes' },
      { label: t('开头是'), value: '$startsWith' },
      { label: t('结尾是'), value: '$endsWith' },
    ];
    const operators = [
      { label: t('等于'), value: '$eq' },
      { label: t('不等于'), value: '$ne' },
      ...(bool ? [] : number || f.type === 'date' ? compare : contents),
      { label: t('为空'), value: '$empty', noValue: true },
      { label: t('不为空'), value: '$notEmpty', noValue: true },
    ];
    const schema = bool
      ? {
          type: 'boolean',
          'x-component': 'Select',
          enum: [
            { label: t('是'), value: true },
            { label: t('否'), value: false },
          ],
        }
      : { type: number ? 'number' : 'string', 'x-component': number ? 'InputNumber' : 'Input' };
    return { ...basic, operators, schema };
  });
}
function complete(filter: any, group = true): boolean {
  if (!filter || typeof filter !== 'object' || !Object.keys(filter).length) return false;
  return Object.entries(filter).every(([key, v]) => {
    if (['$and', '$or'].includes(key))
      return Array.isArray(v) && (group || v.length > 0) && v.every((c) => complete(c, false));
    if (key.startsWith('$')) return v != null && v !== '';
    return validPath(key) && complete(v, false);
  });
}
interface Props {
  settings: Settings;
  collections: PrinterCollection[];
  config: TemplateConfig;
  name: string;
  saved: boolean;
  directSave?: boolean;
  template: any;
  onApply: (config: TemplateConfig, name: string) => void | Promise<void>;
  onClose: () => void;
}
export function TemplateOptions({
  settings,
  collections,
  config,
  name,
  saved,
  directSave,
  template,
  onApply,
  onClose,
}: Props) {
  const t = useT();
  const ut = useKitTheme();
  const [draft, setDraft] = useState(config);
  const [draftName, setDraftName] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = usePendingFilterChangesManager();
  const [form] = useState(() => createForm({ initialValues: { rules: JSON.parse(JSON.stringify(config.rules)) } }));
  const fields = useMemo(
    () => typeFields(settings, collections, draft.typeCode),
    [settings, collections, draft.typeCode],
  );
  const choices = useMemo(() => fieldOptions(fields), [fields]);
  const options = useMemo(() => filterOptions(fields, t), [fields, t]);
  const schema = useMemo(
    () => new Schema({ name: 'rules', type: 'object', 'x-component': 'Filter', 'x-component-props': { options } }),
    [options],
  );
  const info = useMemo(() => {
    try {
      return { ...extractFields(template, draft.extraFields), invalid: false };
    } catch {
      return { templateFields: [], requiredFields: [], invalid: true };
    }
  }, [template, draft.extraFields]);
  const current = settings.types.find((c) => c.code === draft.typeCode);
  const update = (change: TemplateConfig) => {
    setDraft((value) => ({ ...value, ...change }));
    setError('');
  };
  async function apply() {
    if (saving) return;
    if (!draftName.trim()) return setError(t('Enter a template name'));
    pending.flushAll();
    const rules = JSON.parse(JSON.stringify(form.values.rules || { $and: [] }));
    if (!complete(rules)) return setError(t('请补全或移除空的匹配条件'));
    if (!draft.extraFields.every(validPath)) return setError(t('请检查字段路径是否有效且唯一'));
    setSaving(true);
    try {
      await onApply({ ...draft, code: draft.code.trim(), rules }, draftName.trim());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  const separator = { borderTop: '1px solid ' + ut.border, paddingTop: 20, marginTop: 20 };
  const heading: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: '0 0 12px',
    fontSize: 15,
    fontWeight: 600,
    color: ut.text,
  };
  return (
    <Drawer
      open
      width={750}
      title={t('模板设置')}
      maskClosable={false}
      closable={!saving}
      keyboard={!saving}
      onClose={onClose}
      extra={
        <Space>
          <Button disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="primary" loading={saving} onClick={apply}>
            {directSave ? t('Save') : t('Apply')}
          </Button>
        </Space>
      }
    >
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 12 }} />}
      <Form layout="vertical" component="div" disabled={saving}>
        <section>
          <h3 style={heading}>
            <FileTextOutlined style={{ color: ut.accent }} />
            {t('基本信息')}
          </h3>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Form.Item label={t('Template name')} required style={{ flex: '1 1 190px', margin: 0 }}>
              <Input
                aria-label={t('Template name')}
                aria-required
                maxLength={120}
                placeholder={t('Enter a template name')}
                value={draftName}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setError('');
                }}
              />
            </Form.Item>
            <Form.Item label={t('模板编码')} style={{ flex: '1 1 190px', margin: 0 }}>
              <Input
                maxLength={120}
                placeholder={t('留空自动生成')}
                value={draft.code}
                disabled={saved}
                onChange={(e) => update({ code: e.target.value })}
              />
            </Form.Item>
            <Form.Item label={t('模板分类')} style={{ margin: 0 }}>
              <Radio.Group
                optionType="button"
                buttonStyle="solid"
                value={draft.category}
                onChange={(e) => update({ category: e.target.value })}
                options={[
                  { label: t('标签'), value: 'LABEL' },
                  { label: t('单据'), value: 'DOCUMENT' },
                ]}
              />
            </Form.Item>
          </div>
        </section>
        <section style={separator}>
          <h3 style={heading}>
            <FilterOutlined style={{ color: ut.accent }} />
            {t('打印与匹配')}
          </h3>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Form.Item label={t('打印类型')} style={{ flex: '1 1 240px', minWidth: 0, margin: 0 }}>
              <Select
                {...selectProps}
                allowClear
                placeholder={t('未绑定，仅试印')}
                options={codeOptions(settings.types)}
                value={draft.typeCode}
                onChange={(typeCode) => {
                  if (typeCode === draft.typeCode) return;
                  pending.cancelAll();
                  update({ typeCode: typeCode || null, extraFields: [] });
                  form.setValuesIn('rules', { $and: [] });
                }}
              />
            </Form.Item>
            <Form.Item
              label={t('优先级')}
              style={{ margin: 0 }}
              tooltip={t('自动匹配时优先使用数值大的模板，同优先级按编码升序。')}
            >
              <InputNumber
                style={{ width: 115 }}
                precision={0}
                value={draft.priority}
                onChange={(v) => update({ priority: v ?? 0 })}
              />
            </Form.Item>
            <Form.Item label={t('启用')} style={{ margin: 0, minWidth: 72 }}>
              <Switch checked={draft.enabled} onChange={(enabled) => update({ enabled })} />
            </Form.Item>
          </div>
          {current && (
            <>
              <Typography.Paragraph style={{ margin: '16px 0 8px' }}>{t('匹配条件')}</Typography.Paragraph>
              <div
                style={{
                  border: '1px solid ' + ut.border,
                  borderRadius: ut.radiusSm,
                  padding: 12,
                  marginBottom: 8,
                  overflowX: 'auto',
                }}
              >
                <PendingFilterChangesContext.Provider value={pending}>
                  <FormProvider form={form}>
                    <SchemaComponentOptions components={{ Input, Select, InputNumber }}>
                      <FieldContext.Provider value={null}>
                        <SchemaContext.Provider value={schema}>
                          <ObjectField name="rules" key={current.code} component={[Filter, { options }]} />
                        </SchemaContext.Provider>
                      </FieldContext.Provider>
                    </SchemaComponentOptions>
                  </FormProvider>
                </PendingFilterChangesContext.Provider>
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                {t('条件为空时匹配全部记录。更换打印类型会重置条件和额外字段。')}
              </Typography.Text>
            </>
          )}
        </section>
        <section style={separator}>
          <h3 style={heading}>
            <DatabaseOutlined style={{ color: ut.accent }} />
            {t('取数字段')} · {info.templateFields.length}
          </h3>
          {info.invalid && (
            <Alert type="error" message={t('模板字段格式有误，请先修正格式化配置')} style={{ marginBottom: 12 }} />
          )}
          <Form.Item
            label={t('额外取数字段')}
            style={{ marginBottom: 8 }}
            extra={t('可补充手写函数依赖的字段，输入路径后按回车。')}
          >
            <Select
              {...selectProps}
              mode="tags"
              value={draft.extraFields}
              options={choices}
              onChange={(extraFields) => update({ extraFields })}
            />
          </Form.Item>
          <Space wrap size={[4, 8]}>
            {info.templateFields.map((f) => (
              <Tag
                key={f}
                color={info.requiredFields.includes(f) ? ut.accent : undefined}
                style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
              >
                {f}
                {info.requiredFields.includes(f) ? ' *' : ''}
              </Tag>
            ))}
          </Space>
          <Typography.Paragraph type="secondary" style={{ marginTop: 10, fontSize: 13 }}>
            {directSave ? t('星号为必填字段。') : t('星号为必填字段。模板设置应用后，请保存模板。')}
          </Typography.Paragraph>
        </section>
      </Form>
    </Drawer>
  );
}
