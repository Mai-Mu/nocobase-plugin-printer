import React, { useEffect, useState } from 'react';
import { CheckOutlined } from '@ant-design/icons';
import { Alert, Button, Drawer, Form, Input, Radio, Select, Space, Spin, Switch, Typography } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { usePlugin } from '@nocobase/client';
import type { Printer, SceneInfo } from '../../../sdk/web/types';
import type { PrinterAPI, Settings } from '../../common/contracts';
import { useT } from '../locale';
import { errorText } from '../library-derive';
import { usePrinterCollections } from '../usePrinter';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { PrintMethod } from '../silent/PrintMethod';
import { SerialFields } from './SerialFields';
import { multiIdPath, displayFields, PrintConfig, targetCollections, validIdPath } from './actions-derive';

interface Props {
  collection: string;
  api: PrinterAPI;
  initial?: PrintConfig;
  onSave: (config: PrintConfig) => void;
  onClose: () => void;
}

const searchable = { showSearch: true, optionFilterProp: 'label' };
const columns: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0,1fr))',
  columnGap: 16,
};
const caption = (item: { name: string; code: string }) => ({ value: item.code, label: item.name + ' · ' + item.code });

export default function Configure({ collection, api, initial, onSave, onClose }: Props) {
  const t = useT();
  const ut = useKitTheme();
  const collections = usePrinterCollections();
  const current = collections.find((c) => c.name === collection);
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [form] = Form.useForm<PrintConfig & { serialOn: boolean }>();
  const path = Form.useWatch('fieldName', form);
  const serialOn = Form.useWatch('serialOn', form);
  const plugin = usePlugin<{ printer: Printer }>('@orchisky/plugin-printer');
  const [scenes, setScenes] = useState<SceneInfo[]>([]);
  const sceneCode = Form.useWatch('sceneCode', form);
  const scene = scenes.find((row) => row.code === sceneCode);
  useEffect(() => {
    const ctrl = new AbortController();
    plugin.printer
      .scenes(ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted)
          setScenes(rows.filter((row) => row.input !== 'data' && row.collectionName === collection));
      })
      .catch(() => {
        /* 旧按钮在场景不可用时仍可配置 */
      });
    return () => ctrl.abort();
  }, [plugin, collection]);
  const mode = Form.useWatch('printMode', form) || initial?.printMode || 'auto';
  const templateCode = Form.useWatch('templateCode', form);
  const typeCode = Form.useWatch('typeCode', form);
  const target = Form.useWatch('collectionName', form);
  const preview = Form.useWatch('previewBeforePrint', form);
  const fixed = mode === 'fixed';
  const templates =
    settings?.templates.filter((item) => item.enabled && settings.types.some((type) => type.code === item.typeCode)) ||
    [];
  const type = settings?.types.find(
    (item) => item.code === (fixed ? templates.find((temp) => temp.code === templateCode)?.typeCode : typeCode),
  );
  const targets = type ? targetCollections(settings, type.code, collections, collection) : [];
  const selected = targets.find((c) => c.name === target);
  const canGroup = multiIdPath(current, selected?.name, path);
  const section = (title: string) => (
    <div style={{ fontWeight: 600, color: ut.text, padding: '16px 0', borderTop: '1px solid ' + ut.border }}>
      {title}
    </div>
  );

  useEffect(() => {
    let active = true;
    api
      .post<Settings>('settings')
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api]);

  function chooseTarget(name?: string) {
    // 其他尚未展开的分支可能也指向目标表，跨表路径由用户明确选择。
    form.setFieldsValue({
      collectionName: name,
      serialOn: false,
      serial: { labelField: undefined },
      fieldName: name === collection ? 'id' : undefined,
      previewFields: [],
    });
  }

  function chooseType(code: string) {
    const list = targetCollections(settings, code, collections, collection);
    chooseTarget(list.length === 1 || list[0]?.name === collection ? list[0]?.name : undefined);
  }

  const required = [{ required: true, message: t('请填写此项') }];
  const invalid = (!!typeCode && !fixed && !type) || (fixed && !!templateCode && !type) || (!!target && !selected);
  const pathsMissing = !!selected && target !== collection && !current?.fields.some((field) => field.target);

  function submit(values: PrintConfig & { serialOn: boolean }) {
    if (values.sceneCode) {
      if (!scene) return;
      onSave({
        title: values.title.trim(),
        sceneCode: scene.code,
        collectionName: collection,
        fieldName: 'id',
        source: scene.code,
        selectionMode: values.selectionMode,
        printMode: 'auto',
        typeCode: '',
        previewBeforePrint: false,
        previewFields: [],
      });
      return;
    }
    if (!type || !selected || !validIdPath(current, selected.name, values.fieldName)) return;
    onSave({
      title: values.title.trim(),
      printMode: values.printMode,
      typeCode: type.code,
      ...(fixed ? { templateCode: values.templateCode } : {}),
      collectionName: selected.name,
      fieldName: values.fieldName,
      ...(canGroup &&
        values.serialOn && {
          serial: { ...form.getFieldValue('serial'), sourceCollection: collection, fieldName: values.fieldName },
        }),
      source: values.source.trim(),
      selectionMode: values.selectionMode,
      printServer: values.printServer === true,
      previewBeforePrint: !!values.previewBeforePrint,
      previewFields: values.previewBeforePrint ? displayFields(selected, values.previewFields || []) : [],
    });
  }

  return (
    <Drawer
      open
      title={t('配置打印按钮')}
      width={560}
      onClose={onClose}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>{t('取消')}</Button>
          <Button
            type="primary"
            icon={<CheckOutlined />}
            disabled={!settings || !current || (sceneCode ? !scene : invalid || pathsMissing)}
            onClick={() => form.submit()}
          >
            {t('保存配置')}
          </Button>
        </Space>
      }
    >
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : !settings ? (
        <Spin />
      ) : !current ? (
        <Alert type="warning" showIcon message={t('当前表不可用，请检查主数据源和访问权限')} />
      ) : (
        <Form
          form={form}
          layout="vertical"
          autoComplete="off"
          onFinish={submit}
          initialValues={
            initial
              ? { printServer: false, ...initial, serialOn: !!initial.serial }
              : {
                  title: t('模板打印'),
                  source: current.title || current.name,
                  selectionMode: 'multiple',
                  printMode: 'auto',
                  printServer: false,
                  previewBeforePrint: true,
                  previewFields: [],
                }
          }
        >
          <div style={columns}>
            <Form.Item
              label={t('按钮名称')}
              name="title"
              rules={[{ required: true, whitespace: true, message: t('请填写此项') }]}
            >
              <Input maxLength={50} />
            </Form.Item>
            {!sceneCode && (
              <Form.Item
                label={t('打印来源')}
                name="source"
                rules={[{ required: true, whitespace: true, message: t('请填写此项') }]}
              >
                <Input maxLength={100} />
              </Form.Item>
            )}
          </div>
          <Form.Item name="selectionMode" label={t('打印记录范围')} rules={required}>
            <Radio.Group
              options={[
                { label: t('仅一条'), value: 'single' },
                { label: t('允许多条'), value: 'multiple' },
              ]}
            />
          </Form.Item>
          {section(t('模板与数据'))}
          <Form.Item name="sceneCode" label={t('SDK.Scene')} tooltip={t('SDK.ButtonHint')}>
            <Select {...searchable} allowClear options={scenes.map(caption)} placeholder={t('SDK.LocalSettings')} />
          </Form.Item>
          {sceneCode ? (
            <Alert
              showIcon
              type={scene ? 'info' : 'warning'}
              message={
                scene
                  ? [scene.name, scene.typeCode, t(scene.printServer ? 'Helper.Silent' : 'Helper.Browser')].join(' · ')
                  : t('SDK.Collection')
              }
            />
          ) : (
            <>
              <Form.Item
                name="printMode"
                label={t('模板选择方式')}
                rules={required}
                tooltip={
                  mode === 'manual'
                    ? t('从任意记录匹配的模板中选一个，用于整批打印。')
                    : fixed
                      ? t('使用指定模板，跳过匹配规则。')
                      : t('根据规则为每条记录匹配模板。')
                }
              >
                <Radio.Group
                  optionType="button"
                  buttonStyle="solid"
                  onChange={() => {
                    form.setFieldsValue({ typeCode: undefined, templateCode: undefined });
                    chooseTarget();
                  }}
                  options={[
                    { value: 'auto', label: t('自动匹配') },
                    { value: 'manual', label: t('手动选择') },
                    { value: 'fixed', label: t('固定模板') },
                  ]}
                />
              </Form.Item>
              {fixed ? (
                <Form.Item
                  key="template"
                  name="templateCode"
                  label={t('打印模板')}
                  rules={required}
                  tooltip={type && t('打印类型') + ' · ' + type.name}
                >
                  <Select
                    {...searchable}
                    placeholder={t('选择已启用且已绑定类型的模板')}
                    options={templates.map(caption)}
                    onChange={(value) => chooseType(templates.find((item) => item.code === value)?.typeCode)}
                  />
                </Form.Item>
              ) : (
                <Form.Item key="type" name="typeCode" label={t('打印类型')} rules={required}>
                  <Select
                    {...searchable}
                    placeholder={t('选择打印类型')}
                    options={settings.types.map(caption)}
                    onChange={chooseType}
                  />
                </Form.Item>
              )}
              {invalid && <Alert type="warning" showIcon message={t('原配置已失效，请重新选择打印类型或模板')} />}
              <Form.Item
                name="collectionName"
                label={t('打印数据表')}
                rules={required}
                tooltip={
                  type && !targets.length
                    ? t('没有可用的数据表，请检查数据源或「数据模型」中的业务表映射。')
                    : t('当前表') + ' · ' + current.title
                }
              >
                <Select
                  {...searchable}
                  disabled={!type || type.mode === 'DATABASE'}
                  placeholder={t('选择打印数据表')}
                  options={targets.map((c) => ({ label: c.title + ' · ' + c.name, value: c.name }))}
                  onChange={chooseTarget}
                />
              </Form.Item>
              <Form.Item
                name="fieldName"
                label={t('目标 ID 路径')}
                rules={[
                  ...required,
                  {
                    validator: (_, value) =>
                      !value || validIdPath(current, selected?.name, value)
                        ? Promise.resolve()
                        : Promise.reject(t('请选择有效的关联路径')),
                  },
                ]}
                tooltip={
                  pathsMissing ? (
                    <Typography.Text type="warning">{t('当前表没有指向目标表的关联路径')}</Typography.Text>
                  ) : (
                    selected && selected.name !== collection && t('一对多关联将展开打印，相同的目标 ID 只打印一次。')
                  )
                }
              >
                {target === collection ? (
                  <Input disabled />
                ) : (
                  <FieldTreeSelect
                    key={target}
                    fields={current.fields}
                    kind="id"
                    target={selected?.name}
                    disabled={!selected || pathsMissing}
                    placeholder={t('选择关联路径')}
                  />
                )}
              </Form.Item>
              {canGroup && (
                <>
                  <Form.Item
                    label={t('Serial.Enabled')}
                    name="serialOn"
                    valuePropName="checked"
                    tooltip={t('Serial.Hint')}
                  >
                    <Switch />
                  </Form.Item>
                  {serialOn && preview && (
                    <div style={{ display: 'grid', gap: 14, marginBottom: 16 }}>
                      <SerialFields source={current} target={selected} />
                    </div>
                  )}
                </>
              )}
              {section(t('SDK.Output'))}
              <Form.Item name="printServer" label={t('Helper.Method')} tooltip={t('Helper.Hint')}>
                <PrintMethod />
              </Form.Item>
              <Form.Item name="previewBeforePrint" label={t('打印前预览')} valuePropName="checked">
                <Switch />
              </Form.Item>
              {preview && (
                <Form.Item
                  name="previewFields"
                  label={t('预览展示字段')}
                  tooltip={t('在预览中辅助核对数据，不影响打印内容。')}
                >
                  <FieldTreeSelect
                    key={target}
                    fields={selected?.fields || []}
                    kind="display"
                    multiple
                    allowClear
                    disabled={!selected}
                    maxTagCount={4}
                    placeholder={t('选择要核对的字段')}
                  />
                </Form.Item>
              )}
            </>
          )}
        </Form>
      )}
    </Drawer>
  );
}
