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
import { usePrinterAPI } from '../usePrinter';
import { errorText } from '../library-derive';
import { Match, previewPages, PrintConfig, printRequest, resolveIds } from './actions-derive';
import type { Id, PrintGroup } from '../../common/contracts';

export { History } from './History';

const Configure = React.lazy(() => import('./Configure'));
const loadPreview = () => import('./Preview');
const Preview = React.lazy(() => loadPreview().then((m) => ({ default: m.Preview })));
const ChooseTemplate = React.lazy(() => loadPreview().then((m) => ({ default: m.ChooseTemplate })));
const settingsName = 'actionSettings:printer';
type Request = ReturnType<typeof printRequest>;
type Job = { groups: PrintGroup[]; snapshot: { at: string; digest: string } };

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
    const t = useT();
    const [editing, setEditing] = useState(false);
    const [manual, setManual] = useState<{ ids: Id[]; matches: Match[] }>();
    const [preview, setPreview] = useState<{ request: Request; items: ReturnType<typeof previewPages>; job: Job }>();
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

    async function issue(request: Request, job: Job) {
      const { printBusiness } = await import('../print');
      let recorded = false;
      try {
        await printBusiness(job.groups, t, async () => {
          await api.post('issue', { ...request, snapshot: job.snapshot });
          recorded = true;
          setPreview(undefined);
          setManual(undefined);
        });
      } catch (error) {
        if (recorded) throw new Error(t('已生成打印记录，请从记录中补打') + ' · ' + errorText(error));
        throw error;
      } finally {
        if (recorded) service?.refresh?.();
      }
    }

    async function prepare(ids: Id[], choice?: string) {
      const request = printRequest(config, ids, choice);
      if (!config.previewBeforePrint) return issue(request, await api.post<Job>('prepare', request));
      const [result] = await Promise.all([api.post<Job>('prepare', request), loadPreview()]);
      const items = previewPages(result.groups, request.previewFields);
      if (!items.length) throw new Error(t('没有可打印的数据'));
      setPreview({ items, request, job: result });
    }

    async function start() {
      if (!config) {
        if (designable) return setEditing(true);
        throw new Error(t('此打印按钮尚未配置'));
      }
      const rows = rowAction ? [record] : table.selectedRowData;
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
      if (config.printMode !== 'manual') return prepare(ids);
      const matches = await api.post<Match[]>('match', printRequest(config, ids));
      if (!matches.length) throw new Error(t('没有匹配的打印模板'));
      setManual({ ids, matches });
    }

    return (
      <>
        <Component {...props} loading={busy} onClick={() => run(start)} />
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
            {manual && !preview && (
              <ChooseTemplate
                busy={busy}
                matches={manual.matches}
                preview={config.previewBeforePrint}
                onClose={() => setManual(undefined)}
                onSelect={(code) => run(() => prepare(manual.ids, code))}
              />
            )}
            {preview && (
              <Preview
                items={preview.items}
                exportSource={() => ({
                  download: api.download,
                  name: preview.job.groups.length === 1 ? preview.job.groups[0].name : t('Export.BusinessName'),
                  values: () => ({ ...preview.request, kind: 'business', snapshot: preview.job.snapshot }),
                })}
                collectionName={preview.request.collectionName}
                busy={busy}
                onClose={() => setPreview(undefined)}
                onPrint={() => run(() => issue(preview.request, preview.job))}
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
