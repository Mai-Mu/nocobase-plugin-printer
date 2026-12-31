// 真正的编辑器入口。只替换宿主配置与存储，所有测试数据都留在浏览器会话中。
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zh from 'antd/locale/zh_CN';
import Editor from '../../src/client/workbench/Editor';
import { blank } from '../../src/client/library-derive';
import { validateTemplate } from '../../src/common/template-protocol';
import { shipment, shipmentData } from '../../src/client/samples/example-data';
import delivery from '../../src/client/samples/label-100x70.json';
import sample from '../../src/client/samples/print-data.json';
import { miniData, miniTemplate } from '../../src/client/samples/label-5x5';

const preset = location.pathname.slice(1);
const stored = JSON.parse(sessionStorage.getItem(preset) || 'null');
const documentMode = preset === 'document';
const draft = blank(
  documentMode ? '送货单' : preset === 'mini' ? '五列微型标签' : '交货标签',
  documentMode ? 'DOCUMENT' : 'LABEL',
);
const materials = {
  name: 'materials',
  title: '物料',
  fields: [
    { value: 'serialCode', label: '序列号', type: 'string' },
    { value: 'code', label: '物料编码', type: 'string' },
    { value: 'minBoxNumber', label: '最小包装数', type: 'number' },
    { value: 'createdAt', label: '创建时间', type: 'datetime' },
  ],
};
if (preset === 'delivery' || preset === 'parts') draft.config.typeCode = 'MATERIAL';
const data = documentMode
  ? shipmentData
  : preset === 'mini'
    ? miniData
    : preset === 'parts'
      ? { code: 'SKU-01', minBoxNumber: 24 }
      : sample;
const defaults = documentMode ? shipment : preset === 'mini' ? miniTemplate : delivery;
const initial = {
  ...draft,
  name: stored?.name ?? draft.name,
  record: stored,
  source: stored?.template ?? defaults,
  data: JSON.stringify(data, null, 2),
};
const api = {
  async write(action, values) {
    const next = { ...stored, ...values, version: (values.version || 0) + 1, code: 'V1-DEMO', id: 1 };
    validateTemplate(next.template);
    sessionStorage.setItem(preset, JSON.stringify(next));
    return structuredClone(next);
  },
};
createRoot(document.getElementById('app')).render(
  <ConfigProvider locale={zh} theme={{ token: { motion: false } }}>
    <Editor
      api={api as any}
      initial={initial}
      settings={{
        types: [{ name: '物料', code: 'MATERIAL', mode: 'DATABASE', sourceName: materials.name }],
        models: [],
        mappings: [],
        templates: [],
      }}
      collections={[materials]}
      onBack={() => {}}
    />
  </ConfigProvider>,
);
