import React, { Suspense, useRef, useState } from 'react';
import { useField, useFieldSchema } from '@formily/react';
import {
  Action,
  ButtonEditor,
  RemoveButton,
  SchemaInitializerItem,
  SchemaSettingAccessControl,
  SchemaSettings,
  SchemaSettingsLinkageRules,
  useAPIClient,
  usePlugin,
  useCollection,
  useCollectionRecordData,
  useDataBlockRequest,
  useDesignable,
  usePerformanceTableBlockContext,
  useSchemaInitializer,
  useSchemaToolbar,
  withDynamicSchemaProps,
} from '@nocobase/client';
import { message, Spin } from 'antd';
import { useT } from '../locale';
import { ensurePrintHelper } from '../silent/connection';
import { usePrinterAPI } from '../usePrinter';
import { errorText } from '../library-derive';
import { Match, PreparedJob, PrintConfig, PrintRequest, printRequest, resolveIds } from './actions-derive';
import type { Id } from '../../common/contracts';

export { History } from './History';

const Configure = React.lazy(() => import('./Configure'));
const loadPreview = () => import('./Preview');
const BusinessDialog = React.lazy(() => import('./BusinessDialog'));
const ChooseTemplate = React.lazy(() => loadPreview().then((m) => ({ default: m.ChooseTemplate })));
const settingsName = 'actionSettings:printer';

function Initializer({ rowAction = false }: { rowAction?: boolean }) {
  const { insert } = useSchemaInitializer();
  const t = useT();
  return (
    <SchemaInitializerItem
      title={t('模板打印')}
      icon="PrinterOutlined"
      onClick={() =>
        insert({
          type: 'void',
          title: t('模板打印'),
          'x-component': 'PrinterAction',
          'x-action': 'customize',
          'x-toolbar': 'ActionSchemaToolbar',
          'x-settings': settingsName,
          'x-component-props': { rowAction, ...(rowAction ? {} : { icon: 'PrinterOutlined' }) },
        })
      }
    />
  );
}

const PrinterAction = withDynamicSchemaProps(
  ({ printConfig: config, rowAction, ...props }: any) => {
    const field = useField();
    const schema = useFieldSchema();
    const { designable, dn } = useDesignable();
    const collection = useCollection();
    const record = useCollectionRecordData();
    const table = usePerformanceTableBlockContext();
    const service = useDataBlockRequest();
    const api = usePrinterAPI(schema['x-uid']);
    const client = useAPIClient();
    const plugin = usePlugin<{ printer: import('../../../sdk/web/types').Printer }>('@orchisky/plugin-printer');
    const t = useT();
    const [editing, setEditing] = useState(false);
    const [manual, setManual] = useState<{ ids: Id[]; matches: Match[] }>();
    const [preview, setPreview] = useState<{ request: PrintRequest; matches?: Match[] }>();
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const Component = rowAction ? Action.Link : Action;
    if (designable) field.data = { ...field.data, openPrintSettings: () => setEditing(true) };

    function save(value: PrintConfig) {
      const componentProps = { ...schema['x-component-props'], printConfig: value };
      schema.title = value.title;
      schema['x-component-props'] = componentProps;
      field.title = value.title;
      field.componentProps.printConfig = value;
      dn.emit('patch', {
        schema: { 'x-uid': schema['x-uid'], title: value.title, 'x-component-props': componentProps },
      });
      setEditing(false);
    }

    async function run(fn: () => Promise<void>) {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        await fn();
      } catch (e) {
        message.error(errorText(e));
      } finally {
        lock.current = false;
        setBusy(false);
      }
    }

    async function issue(request: PrintRequest, job: PreparedJob) {
      const { printBusiness } = await import('../print');
      let recorded = false;
      try {
        await printBusiness(
          job.groups,
          t,
          async () => {
            await api.post('issue', { ...request, snapshot: job.snapshot });
            recorded = true;
            setPreview(undefined);
            setManual(undefined);
          },
          config.printServer === true,
        );
      } catch (error) {
        if (recorded)
          throw new Error(
            t(config.printServer ? 'Helper.Recorded' : '已生成打印记录，请从记录中补打') + ' · ' + errorText(error),
          );
        throw error;
      } finally {
        if (recorded) service?.refresh?.();
      }
    }

    async function printDirect(ids: Id[], choice?: string) {
      if (config.printServer === true) await ensurePrintHelper(t);
      const request = printRequest(config, ids, choice);
      return issue(request, await api.post<PreparedJob>('prepare', request));
    }

    async function start() {
      if (!config) {
        if (designable) return setEditing(true);
        throw new Error(t('此打印按钮尚未配置'));
      }
      const rows = rowAction ? [record] : table.selectedRowData;
      if (config.serial && config.serial.sourceCollection !== collection?.name) throw new Error(t('SDK.Collection'));
      const ids = await resolveIds(
        rows,
        config,
        async (sourceIds, appends) => {
          const result = await client
            .resource(collection.name)
            .list({ filter: { id: { $in: sourceIds } }, appends, paginate: false });
          return result.data.data;
        },
        t,
      );
      if (config.sceneCode) {
        if (collection?.name !== config.collectionName) throw new Error(t('SDK.Collection'));
        try {
          const result = await plugin.printer.print({
            sceneCode: config.sceneCode,
            recordIds: ids,
            expectedCollection: collection.name,
          });
          if (result.status === 'submitted') service?.refresh?.();
        } catch (error) {
          // 助手报错前若已生成记录，刷新列表中已变更的打印次数。
          if (error?.receipt && !error.receipt.replayed) service?.refresh?.();
          throw error;
        }
        return;
      }
      let matches: Match[] | undefined;
      if (config.printMode === 'manual') {
        matches = await api.post<Match[]>('match', printRequest(config, ids));
        if (!matches.length) throw new Error(t('没有匹配的打印模板'));
        if (!config.previewBeforePrint) return setManual({ ids, matches });
      }
      if (!config.previewBeforePrint) return printDirect(ids);
      // 手动预览优先展示整批通用模板，同级沿用服务端顺序。自动模式由服务端按记录分组。
      const initial = matches?.find((item) => item.count === item.total) ?? matches?.[0];
      setPreview({ request: printRequest(config, ids, initial?.code), matches });
    }

    return (
      <>
        {/* 平台 Action 会用全屏遮罩等待 onClick 的 Promise。预览要等用户选择，不能把它交回去等待。 */}
        <Component
          {...props}
          loading={busy}
          onClick={() => {
            void run(start);
          }}
        />
        {(editing || manual || preview) && (
          <Suspense fallback={<Spin size="small" />}>
            {editing && designable && (
              <Configure
                collection={collection?.name}
                api={api}
                initial={config && { ...config, title: field.title || config.title }}
                onSave={save}
                onClose={() => setEditing(false)}
              />
            )}
            {manual && (
              <ChooseTemplate
                busy={busy}
                matches={manual.matches}
                onClose={() => setManual(undefined)}
                onSelect={(code) => run(() => printDirect(manual.ids, code))}
              />
            )}
            {preview && (
              <BusinessDialog
                api={api}
                initial={preview}
                printServer={config.printServer === true}
                busy={busy}
                onClose={() => setPreview(undefined)}
                onPrint={(request, job) => run(() => issue(request, job))}
              />
            )}
          </Suspense>
        )}
      </>
    );
  },
  { displayName: 'PrinterAction' },
);

export function registerPrinterActions(app: any) {
  app.addComponents({ PrinterAction });
  app.schemaSettingsManager.add(
    new SchemaSettings({
      name: settingsName,
      items: [
        {
          name: 'configure',
          type: 'item',
          useComponentProps() {
            const field = useField();
            const t = useT();
            return { title: t('配置打印按钮'), onClick: () => field.data?.openPrintSettings?.() };
          },
        },
        {
          name: 'editButton',
          Component: ButtonEditor,
          useComponentProps() {
            const { buttonEditorProps } = useSchemaToolbar();
            const schema = useFieldSchema();
            return { ...buttonEditorProps, isLink: !!schema['x-component-props']?.rowAction };
          },
        },
        {
          name: 'linkageRules',
          Component: SchemaSettingsLinkageRules,
          useComponentProps() {
            const { linkageRulesProps } = useSchemaToolbar();
            return { ...linkageRulesProps };
          },
        },
        SchemaSettingAccessControl,
        {
          name: 'remove',
          sort: 100,
          Component: RemoveButton as any,
          useComponentProps() {
            return useSchemaToolbar().removeButtonProps;
          },
        },
      ],
    }),
  );
  app.schemaInitializerManager.addItem('performance:configureActionsInitializers', 'itemGroup2.printer', {
    type: 'item',
    Component: Initializer,
  });
  app.schemaInitializerManager.addItem('performance:actionColumnInitializers', 'itemGroup2.printer', {
    type: 'item',
    Component: () => <Initializer rowAction />,
  });
}
