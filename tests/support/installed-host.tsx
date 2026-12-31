// 仅提供测试宿主的外部模块和 API 适配器。插件主体和所有按需分块从待安装目录加载。
import React from 'react';
import { createRoot } from 'react-dom/client';
import * as antd from 'antd';
import * as icons from '@ant-design/icons';
import * as dndCore from '@dnd-kit/core';
import * as dndSortable from '@dnd-kit/sortable';
import zh from 'antd/locale/zh_CN';
import * as client from './client-adapter';

const components: Record<string, any> = {};
const app = Object.assign(client.app, {
  addComponents: (values) => Object.assign(components, values),
  addProvider: () => {},
  schemaInitializerManager: { addItem: () => {} },
  schemaSettingsManager: { add: () => {} },
});
app.apiClient.resource = () =>
  Object.fromEntries(
    ['settings', 'list', 'get', 'create', 'update'].map((action) => [
      action,
      async (params) => ({ data: await (window as any).actionBridge(action, params) }),
    ]),
  );
const externals = {
  ...client,
  useCurrentPageUid: () => 'prPage',
  useFieldSchema: () => ({ 'x-uid': 'prBlock' }),
  lazy: (load, name) => ({ [name]: React.lazy(() => load().then((m) => ({ default: m[name] }))) }),
};
Object.assign(window, {
  react: React,
  antd,
  '@ant-design/icons': icons,
  '@dnd-kit/core': dndCore,
  '@dnd-kit/sortable': dndSortable,
  '@nocobase/client': externals,
  '@formily/react': externals,
  async startPrinter() {
    const plugin = new (window as any)['@orchisky/plugin-printer'].default();
    plugin.app = app;
    (window as any).printerPlugin = plugin;
    await plugin.load();
    const { PrinterBlock } = components;
    createRoot(document.getElementById('app')).render(
      <antd.ConfigProvider locale={zh} theme={{ token: { motion: false } }}>
        <React.Suspense fallback={null}>
          <PrinterBlock />
        </React.Suspense>
      </antd.ConfigProvider>,
    );
  },
});
