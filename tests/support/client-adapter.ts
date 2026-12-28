import React from 'react';
import { Button } from 'antd';
import zh from '../../src/locale/zh-CN.json';
export class Plugin {}
export const t = (key: string, values?: any) =>
  (zh[key] ?? key).replace(/{{(\w+)}}/g, (raw, param) => values?.[param] ?? raw);
export const app = {
  i18n: { t },
  getName: () => 'main',
  getApiUrl: (action: string) => 'https://example.invalid/api/' + action,
  apiClient: {
    resource: () => ({}),
    request: async ({ url, data }) => ({ data: { data: await (window as any).printerTestRequest(url, data) } }),
  },
};
export const useAPIClient = () => app.apiClient;
export const useApp = () => app;
export const usePlugin = () => (window as any).printerPlugin;
export const useCompile = () => (s) => (s === '{{t("Member")}}' ? '成员' : t(s));
export const useCurrentRoute = () => ({});
export const useCurrentPageUid = () => 'test';
export const useCollectionManager = () => ({
  getCollections: () => [{ name: 'demoBoxes', title: '装箱单' }],
  getCollectionFields: () => [
    { name: 'code', type: 'string', title: '箱号' },
    { name: 'pieces', type: 'integer', title: '张数' },
  ],
});

// 与平台 Action 一样，onClick 返回的 Promise 未结束时，全局遮罩挡住页面。
export function Action({ onClick, loading, children }) {
  const [waiting, setWaiting] = React.useState(false);
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      Button,
      {
        loading,
        onClick: async () => {
          setWaiting(true);
          try {
            await onClick();
          } finally {
            setWaiting(false);
          }
        },
      },
      children,
    ),
    waiting &&
      React.createElement('div', {
        'data-global-loading': true,
        style: { position: 'fixed', inset: 0, background: '#0005', zIndex: 9999 },
      }),
  );
}
export const withDynamicSchemaProps = (component) => component;
export class SchemaSettings {}
export const useDesignable = () => ({});
export const useCollection = () => ({ name: 'demoBoxes' });
export const useCollectionRecordData = () => ({ id: 1 });
export const usePerformanceTableBlockContext = () => ({ selectedRowData: [{ id: 1 }] });
export const useDataBlockRequest = () => ({});
export const useField = () => ({});
export const useFieldSchema = () => ({ 'x-uid': 'testAction' });
export const useSchemaInitializer = () => ({});
export const useSchemaToolbar = () => ({});
export const ButtonEditor = () => null;
export const SchemaInitializerItem = () => null;
export const SchemaSettingsLinkageRules = () => null;
export const RemoveButton = () => null;
export const SchemaSettingAccessControl = {};

export const useCurrentUserContext = () => ({ data: { data: { nickname: '测试用户' } } });
