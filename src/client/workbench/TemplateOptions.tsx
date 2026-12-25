import React, { useMemo, useState } from 'react';
import { DatabaseOutlined, FileTextOutlined, FilterOutlined, SettingOutlined } from '@ant-design/icons';
import { drawerForm, drawerGrid, DrawerSection, ManagementDrawer } from './ManagementDrawer';
import { RuleTable } from './RuleTable';
import { completeRules, packRules, RuleGroup, unpackRules } from './rules-derive';
import { Alert, Button, Form, Input, InputNumber, Radio, Select, Space, Switch, Tag, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import type { PrinterCollection, Settings } from '../../common/contracts';
import { extractFields, validPath } from '../../common/resolve';
import { errorText, TemplateConfig } from '../library-derive';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { codeOptions, selectProps, typeFields } from '../fields-derive';

interface Props {
  settings: Settings;
  collections: PrinterCollection[];
  config: TemplateConfig;
  name: string;
  saved: boolean;
  unpublished?: boolean;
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
  unpublished = !saved,
  template,
  onApply,
  onClose,
}: Props) {
  const t = useT();
  const ut = useKitTheme();
  const [draft, setDraft] = useState(() => (unpublished ? { ...config, enabled: false } : config));
  const [draftName, setDraftName] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [editedRules, setEditedRules] = useState<RuleGroup>();
  const originalRules = useMemo(() => unpackRules(draft.rules), [draft.rules]);
  const rules = editedRules ?? originalRules;
  const fields = useMemo(
    () => typeFields(settings, collections, draft.typeCode),
    [settings, collections, draft.typeCode],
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
    if (!completeRules(rules)) return setError(t('请补全或移除空的匹配条件'));
    if (!draft.extraFields.every(validPath)) {
      setAdvanced(true);
      return setError(t('请检查字段路径是否有效且唯一'));
    }
    setSaving(true);
    try {
      await onApply(
        { ...draft, code: draft.code.trim(), rules: editedRules ? packRules(editedRules) : draft.rules },
        draftName.trim(),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  const heading: React.CSSProperties = { margin: '0 0 12px', fontSize: 15, fontWeight: 600, color: ut.text };
  return (
    <ManagementDrawer
      title={t('模板设置')}
      busy={saving}
      onClose={onClose}
      onSave={apply}
      okText={saved ? t('Save') : t('Version.SaveDraft')}
    >
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 12 }} />}
      {(!saved || !unpublished) && (
        <Alert
          showIcon
          type="info"
          message={t(saved ? 'Library.SharedSettings' : 'Library.FirstSave')}
          style={{ marginBottom: 12 }}
        />
      )}
      <Form {...drawerForm} component="div" disabled={saving}>
        <DrawerSection first title={t('基本信息')} icon={<FileTextOutlined />}>
          <div style={drawerGrid}>
            <Form.Item label={t('Template name')} required style={{ minWidth: 0, margin: 0 }}>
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
            <Form.Item label={t('模板编码')} style={{ minWidth: 0, margin: 0 }}>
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
            <Form.Item label={t('启用')} style={{ margin: 0 }}>
              <Space wrap>
                <Switch
                  aria-label={t('启用')}
                  disabled={saving || unpublished}
                  checked={draft.enabled}
                  onChange={(enabled) => update({ enabled })}
                />
                {unpublished && (
                  <Typography.Text type="secondary">{t('Library.PublishBeforeEnabling')}</Typography.Text>
                )}
              </Space>
            </Form.Item>
          </div>
        </DrawerSection>
        <DrawerSection title={t('打印与匹配')} icon={<FilterOutlined />}>
          <div style={drawerGrid}>
            <Form.Item label={t('打印类型')} style={{ minWidth: 0, margin: 0 }}>
              <Select
                {...selectProps}
                allowClear
                placeholder={t('未绑定')}
                options={codeOptions(settings.types)}
                value={draft.typeCode}
                onChange={(typeCode) => {
                  if (typeCode === draft.typeCode) return;
                  setEditedRules(undefined);
                  update({ typeCode: typeCode || null, extraFields: [], rules: { $and: [] } });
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
          </div>
          {current && (
            <div style={{ marginTop: 20 }}>
              <h3 style={heading}>{t('适用规则')}</h3>
              <RuleTable
                settings={settings}
                typeCode={current.code}
                collections={collections}
                fields={fields}
                group={rules}
                onChange={(next) => {
                  setEditedRules(next);
                  setError('');
                }}
                onReset={() => {
                  setEditedRules(undefined);
                  setError('');
                }}
              />
              <Typography.Paragraph type="secondary" style={{ marginBlock: '8px 0', fontSize: 13 }}>
                {t('条件为空时匹配全部记录。更换打印类型会重置条件和额外字段。')}
              </Typography.Paragraph>
            </div>
          )}
        </DrawerSection>
        <DrawerSection>
          <Button icon={<SettingOutlined />} aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
            {t('高级设置')}
          </Button>
          {advanced && (
            <>
              <h3 style={{ ...heading, marginTop: 18 }}>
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
                <FieldTreeSelect
                  fields={fields}
                  kind="all"
                  multiple
                  manual
                  aria-label={t('额外取数字段')}
                  value={draft.extraFields}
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
                {t('星号为必填字段。')}
              </Typography.Paragraph>
            </>
          )}
        </DrawerSection>
      </Form>
    </ManagementDrawer>
  );
}
