import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, Button, Space, Card } from 'antd';
import zh from 'antd/locale/zh_CN';
import { app, t } from './client-adapter';
import { createPrinter } from '../../src/client/scene/service';
import { PrinterProvider } from '../../src/client/scene/Provider';
import { registerPrinterActions } from '../../src/client/actions';
import Integration from '../../src/client/workbench/integration';
import { Catalog } from '../../src/client/workbench/Catalog';

let SceneAction;
registerPrinterActions({
  addComponents: ({ PrinterAction }) => {
    SceneAction = PrinterAction;
  },
  schemaSettingsManager: { add() {} },
  schemaInitializerManager: { addItem() {} },
});
const runtime = createPrinter(app.apiClient as any, t);
(window as any).testPrint = runtime.print;
const api = { post: (name: string, values: any) => (window as any).printerTestRequest('printer:' + name, values) };
function Example({ settings }) {
  const [dev, setDev] = useState(false);
  const [scene, setScene] = useState<string>();
  const [result, setResult] = useState('');
  const [catalog, setCatalog] = useState(settings);
  if (settings.types.some((type) => type.sourceName === 'hookBoxes')) {
    return (
      <ConfigProvider locale={zh} theme={{ token: { motion: false } }}>
        <PrinterProvider runtime={runtime}>
          <Card
            title="打印类型"
            extra={
              <Button
                onClick={() =>
                  runtime.print({ sceneCode: 'BOX_SCENE', recordIds: [1] }).then(
                    (receipt) => setResult(receipt.status),
                    (e) => setResult(e.message),
                  )
                }
              >
                拆分标签
              </Button>
            }
          >
            <span>{result}</span>
            <Catalog
              api={api}
              settings={catalog}
              kind="type"
              refresh={() => api.post('settings', {}).then(setCatalog)}
              collections={[{ name: 'hookBoxes', title: '装箱记录', fields: [] }]}
            />
          </Card>
        </PrinterProvider>
      </ConfigProvider>
    );
  }
  return (
    <ConfigProvider locale={zh} theme={{ token: { motion: false } }}>
      <PrinterProvider runtime={runtime}>
        <div style={{ padding: 24 }}>
          <Card
            title={
              <Space>
                <Button type={!dev ? 'primary' : 'default'} onClick={() => setDev(false)}>
                  打印场景
                </Button>
                <Button type={dev ? 'primary' : 'default'} onClick={() => setDev(true)}>
                  开发者接入
                </Button>
              </Space>
            }
            extra={
              <Space>
                <span>{result}</span>
                <SceneAction printConfig={{ sceneCode: 'BOX_PRINT', fieldName: 'id', collectionName: 'demoBoxes' }}>
                  装箱场景按钮
                </SceneAction>
                <Button
                  onClick={() =>
                    runtime.print({ sceneCode: 'WORK_SERIAL', recordIds: [2, 1] }).then(
                      (r) => setResult('sn-' + r.status),
                      (e) => setResult(String(e)),
                    )
                  }
                >
                  工单标签
                </Button>
                <Button
                  onClick={() =>
                    runtime.print({ sceneCode: 'BOX_PRINT', recordIds: [1] }).then(
                      (r) => setResult(r.status),
                      (e) => setResult(String(e)),
                    )
                  }
                >
                  打印装箱标签
                </Button>
              </Space>
            }
          >
            <Integration
              api={api}
              settings={settings}
              revision={1}
              developer={dev}
              initialScene={scene}
              onDebug={(code) => {
                setScene(code);
                setDev(true);
              }}
              collections={[
                {
                  name: 'demoOrders',
                  title: '工单',
                  fields: [
                    { value: 'number', type: 'string', label: '工单号' },
                    {
                      value: 'serials',
                      type: 'hasMany',
                      target: 'demoBoxes',
                      multiple: true,
                      label: '关联序列号',
                      children: [{ value: 'id', label: 'ID', type: 'bigint' }],
                    },
                  ],
                },
                {
                  name: 'demoBoxes',
                  title: '装箱单',
                  fields: [
                    { value: 'code', label: '箱号', type: 'string' },
                    { value: 'pieces', label: '张数', type: 'integer' },
                  ],
                },
              ]}
            />
          </Card>
        </div>
      </PrinterProvider>
    </ConfigProvider>
  );
}
api
  .post('settings', {})
  .then((settings) => createRoot(document.querySelector('main')).render(<Example settings={settings} />))
  .catch((error) => console.error(error.message));
