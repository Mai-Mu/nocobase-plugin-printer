import React from 'react';
import { ApartmentOutlined, DatabaseOutlined, FileTextOutlined } from '@ant-design/icons';
import { Checkbox, Form, Input, InputNumber, Radio, Select, Switch } from 'antd';
import { integrationCode, type Scene } from '../../../common/integration';
import { exportDpis } from '../../../common/render';
import { useT } from '../../locale';
import { PrintMethod } from '../../silent/PrintMethod';
import { SerialFields } from '../../actions/SerialFields';
import { multiIdPath } from '../../actions/actions-derive';
import { FieldTreeSelect } from '../../FieldTreeSelect';
import { codeOptions, collectionOptions, selectProps, typeFields } from '../../fields-derive';
import { drawerForm, drawerGrid, DrawerSection, ManagementDrawer } from '../ManagementDrawer';
import { itemStyle, type EditorProps } from './shared';

const defaults: Partial<Scene> = {
  printServer: false,
  preview: true,
  count: true,
  formats: ['png', 'pdf'],
  dpi: 300,
  scope: 'sheet',
  copies: 1,
  printMode: 'auto',
  input: 'records',
  enabled: true,
};

type SceneForm = Scene & { fromField: boolean; serialOn: boolean };

export function SceneEditor({ settings, collections, initial, busy, save, close }: EditorProps<Scene>) {
  const t = useT();
  const [form] = Form.useForm<SceneForm>();
  const typeCode = Form.useWatch('typeCode', form);
  const type = settings.types.find((item) => item.code === typeCode);
  const mode = Form.useWatch('input', form);
  const fromField = Form.useWatch('fromField', form);
  const fixed = Form.useWatch('printMode', form) === 'fixed';
  const preview = Form.useWatch('preview', form);
  const serialOn = Form.useWatch('serialOn', form);
  const orderName = Form.useWatch(['serial', 'sourceCollection'], form);
  const order = collections.find((c) => c.name === orderName);
  const formats = Form.useWatch('formats', form) ?? [];
  const target = Form.useWatch('collectionName', form);
  const mapped = settings.mappings.filter((m) => m.typeCode === typeCode).map((m) => m.collectionName);
  const table = collections.find((c) => c.name === (type?.mode === 'DATABASE' ? type.sourceName : target));
  const fields = typeFields(settings, collections, typeCode);
  const templates = settings.templates.filter((o) => o.typeCode === typeCode && !o.archived);
  const required = [{ required: true, message: t('请填写此项') }];
  const rules = [{ required: true, whitespace: true, message: t('请填写此项') }];
  const labels = (ids: string[]) => ids.map((value) => ({ value, label: t('SDK.' + value) }));
  const records = mode !== 'data';
  const custom = mode !== 'records';
  function submit({ serialOn, fromField, ...values }: SceneForm) {
    const raw = values.templateCodes as string[] | string;
    save({
      revision: initial?.revision,
      ...values,
      serial: serialOn && mode === 'records' ? values.serial : undefined,
      templateCodes: !raw ? [] : Array.isArray(raw) ? raw : [raw],
      collectionName: records ? table?.name : '',
      dataFields: custom ? values.dataFields : [],
      previewFields: records && preview ? values.previewFields || [] : [],
      copies: fromField ? 1 : values.copies,
      copiesField: fromField ? values.copiesField : '',
      count: records && values.count,
      preview: !!values.preview,
      formats: values.formats ?? [],
      dpi: values.dpi ?? initial?.dpi ?? 300,
    });
  }
  return (
    <ManagementDrawer
      title={t(initial ? 'SDK.EditScene' : 'SDK.AddScene')}
      busy={busy}
      onClose={close}
      onSave={() => form.submit()}
    >
      <Form
        form={form}
        {...drawerForm}
        labelCol={{ flex: '142px' }}
        initialValues={{
          ...defaults,
          ...initial,
          fromField: !!initial?.copiesField,
          serialOn: !!initial?.serial,
          templateCodes: initial?.printMode === 'fixed' ? initial.templateCodes[0] : (initial?.templateCodes ?? []),
        }}
        autoComplete="off"
        onFinish={submit}
        scrollToFirstError
      >
        <DrawerSection title={t('SDK.Access')} icon={<ApartmentOutlined />} first>
          <div style={drawerGrid}>
            <Form.Item style={itemStyle} name="name" label={t('名称')} rules={rules}>
              <Input maxLength={100} placeholder={t('SDK.SceneExample')} />
            </Form.Item>
            <Form.Item
              style={itemStyle}
              name="code"
              label={t('SDK.SceneCode')}
              rules={[...rules, { pattern: integrationCode, message: t('SDK.Code') }]}
              tooltip={t('SDK.Stable')}
            >
              <Input disabled={!!initial} maxLength={64} placeholder="BOX_PRINT" />
            </Form.Item>
            <Form.Item
              style={itemStyle}
              label={t('启用')}
              name="enabled"
              tooltip={t('SDK.EnabledHint')}
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </div>
        </DrawerSection>
        <DrawerSection title={t('SDK.Source')} icon={<DatabaseOutlined />}>
          <div style={drawerGrid}>
            <Form.Item style={itemStyle} name="typeCode" label={t('打印类型')} rules={required}>
              <Select
                {...selectProps}
                options={codeOptions(settings.types)}
                onChange={() =>
                  form.setFieldsValue({
                    templateCodes: undefined,
                    collectionName: undefined,
                    dataFields: [],
                    copiesField: undefined,
                    serial: { labelField: undefined, fieldName: undefined },
                    previewFields: [],
                  })
                }
              />
            </Form.Item>
            <Form.Item style={itemStyle} name="input" label={t('SDK.Input')} rules={required}>
              <Select
                options={labels(['records', 'data', 'both'])}
                onChange={(next) => {
                  if (next !== 'records') form.setFieldValue('serialOn', false);
                }}
              />
            </Form.Item>
            {records && type?.mode === 'DATABASE' && (
              <Form.Item style={itemStyle} label={t('业务表')}>
                <Input value={table?.title || type.sourceName} readOnly disabled />
              </Form.Item>
            )}
            {records && type?.mode === 'MODEL' && (
              <Form.Item
                style={itemStyle}
                name="collectionName"
                label={t('业务表')}
                rules={required}
                tooltip={t('SDK.MappingHint')}
              >
                <Select
                  {...selectProps}
                  options={collectionOptions(collections.filter((c) => mapped.includes(c.name)))}
                  onChange={() =>
                    form.setFieldsValue({
                      previewFields: [],
                      copiesField: undefined,
                      serial: { labelField: undefined, fieldName: undefined },
                    })
                  }
                />
              </Form.Item>
            )}
            {custom && (
              <Form.Item
                style={itemStyle}
                name="dataFields"
                label={t('SDK.AllowedFields')}
                rules={required}
                tooltip={t('SDK.FieldsHint')}
              >
                <Select
                  {...selectProps}
                  mode="tags"
                  tokenSeparators={[',', '，', ' ']}
                  allowClear
                  options={fields.map((f) => ({ label: f.label + ' · ' + f.value, value: f.value }))}
                  placeholder="code, name"
                />
              </Form.Item>
            )}
            <Form.Item
              style={itemStyle}
              label={t('模板选择方式')}
              name="printMode"
              tooltip={t(fixed ? 'SDK.FixedHint' : 'SDK.MatchHint')}
            >
              <Radio.Group
                options={labels(['auto', 'manual', 'fixed'])}
                onChange={() => form.setFieldValue('templateCodes', undefined)}
              />
            </Form.Item>
            <Form.Item
              style={itemStyle}
              label={t(fixed ? '固定模板' : 'SDK.AllowedTemplates')}
              name="templateCodes"
              rules={fixed ? required : []}
            >
              <Select
                key={String(fixed)}
                {...selectProps}
                mode={fixed ? undefined : 'multiple'}
                allowClear
                placeholder={t(fixed ? 'SDK.ChooseOne' : 'SDK.AnyPublished')}
                options={templates.map((o) => ({
                  value: o.code,
                  label: o.name + ' · ' + o.code + (!o.enabled || !o.publishedVersion ? ' · ' + t('SDK.Inactive') : ''),
                  disabled: !o.enabled || !o.publishedVersion || (serialOn && o.category !== 'LABEL'),
                }))}
              />
            </Form.Item>
          </div>
        </DrawerSection>
        {mode === 'records' && (
          <DrawerSection title={t('Serial.Section')} icon={<ApartmentOutlined />}>
            <div style={drawerGrid}>
              <Form.Item
                style={itemStyle}
                label={t('Serial.Enabled')}
                name="serialOn"
                valuePropName="checked"
                tooltip={t('Serial.Hint')}
              >
                <Switch />
              </Form.Item>
              {serialOn && (
                <>
                  <Form.Item
                    style={itemStyle}
                    label={t('Serial.Source')}
                    name={['serial', 'sourceCollection']}
                    rules={required}
                    tooltip={t('Serial.SourceHint')}
                  >
                    <Select
                      {...selectProps}
                      placeholder={t('Serial.SelectSource')}
                      options={collectionOptions(collections)}
                      onChange={() => form.setFieldsValue({ serial: { fieldName: undefined, groupField: undefined } })}
                    />
                  </Form.Item>
                  <Form.Item
                    style={itemStyle}
                    label={t('Serial.IdPath')}
                    name={['serial', 'fieldName']}
                    tooltip={t('Serial.PathHint')}
                    rules={[
                      ...required,
                      {
                        validator: (_, value) =>
                          !value || multiIdPath(order, table?.name, value)
                            ? Promise.resolve()
                            : Promise.reject(t('Serial.Path')),
                      },
                    ]}
                  >
                    <FieldTreeSelect
                      key={String(orderName) + ':' + table?.name}
                      kind="id"
                      target={table?.name}
                      fields={order?.fields ?? []}
                      disabled={!order || !table}
                      placeholder={t('Serial.SelectPath')}
                    />
                  </Form.Item>
                  <SerialFields source={order} target={table} />
                </>
              )}
            </div>
          </DrawerSection>
        )}
        <DrawerSection title={t('SDK.Output')} icon={<FileTextOutlined />}>
          <div style={drawerGrid}>
            <Form.Item style={itemStyle} label={t('SDK.CopiesSource')} name="fromField">
              <Radio.Group
                options={[
                  { value: false, label: t('SDK.FixedCopies') },
                  { value: true, label: t('SDK.ValueCopies') },
                ]}
              />
            </Form.Item>
            {fromField ? (
              <Form.Item
                style={itemStyle}
                label={t('SDK.CopiesField')}
                name="copiesField"
                rules={required}
                tooltip={t('SDK.CopiesHint')}
              >
                <FieldTreeSelect
                  fields={records ? table?.fields || [] : fields}
                  kind="value"
                  manual
                  allowClear
                  placeholder="pieces"
                />
              </Form.Item>
            ) : (
              <Form.Item style={itemStyle} label={t('SDK.CopiesLabel')} name="copies" rules={required}>
                <InputNumber min={1} max={1000} precision={0} />
              </Form.Item>
            )}
            {records && (
              <Form.Item
                style={itemStyle}
                name="count"
                label={t('SDK.Count')}
                valuePropName="checked"
                tooltip={t('SDK.CountHint')}
              >
                <Switch />
              </Form.Item>
            )}
            <Form.Item style={itemStyle} label={t('SDK.Scope')} name="scope" tooltip={t('SDK.ScopeHint')}>
              <Radio.Group options={labels(['sheet', 'label'])} />
            </Form.Item>
            <Form.Item style={itemStyle} name="formats" label={t('SDK.FormatsLabel')} tooltip={t('SDK.FormatsHint')}>
              <Checkbox.Group
                options={[
                  { label: 'PNG', value: 'png' },
                  { label: 'PDF', value: 'pdf' },
                ]}
              />
            </Form.Item>
            {formats.includes('png') && (
              <Form.Item style={itemStyle} name="dpi" label={t('SDK.Dpi')}>
                <Radio.Group options={exportDpis.map((value) => ({ value, label: value + ' dpi' }))} />
              </Form.Item>
            )}
            <Form.Item
              style={{ ...itemStyle, gridColumn: '1 / -1' }}
              label={t('Helper.Method')}
              name="printServer"
              tooltip={t('Helper.Hint')}
            >
              <PrintMethod />
            </Form.Item>
            <Form.Item style={itemStyle} label={t('SDK.Preview')} name="preview" valuePropName="checked">
              <Switch />
            </Form.Item>
            {preview && records && (
              <Form.Item style={itemStyle} label={t('预览展示字段')} name="previewFields">
                <FieldTreeSelect<string[]>
                  fields={table?.fields || []}
                  kind="display"
                  multiple
                  allowClear
                  maxTagCount={4}
                />
              </Form.Item>
            )}
          </div>
        </DrawerSection>
      </Form>
    </ManagementDrawer>
  );
}
