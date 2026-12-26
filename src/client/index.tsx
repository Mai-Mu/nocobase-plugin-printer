import { registerPrinterActions } from './actions';
import { Plugin, SchemaSettings, lazy, useSchemaInitializer } from '@nocobase/client';
import { useT } from './locale';
import { PrinterProvider } from './sdk/Provider';
import { createPrinter } from './sdk/service';
import { registerPrintHelper } from './silent/print-service';
export { PrintService, printService } from './silent/print-service';
export type { PrintOptions, PrintResult as HelperPrintResult, PrinterStatus } from './silent/print-service';
import type { Printer } from '../../sdk/web/types';

const { PrinterBlock } = lazy(() => import('./workbench/PrinterBlock'), 'PrinterBlock');

export class PluginPrinterClient extends Plugin {
  printer: Printer;

  async load() {
    const t = (key: string) => String(this.app.i18n.t(key, { ns: '@orchisky/plugin-printer' }));
    registerPrintHelper(t);
    const runtime = createPrinter(this.app.apiClient, t);
    this.printer = runtime.printer;
    this.app.addProvider(PrinterProvider, { runtime });
    this.app.addComponents({ PrinterBlock });
    registerPrinterActions(this.app);
    this.app.schemaSettingsManager.add(
      new SchemaSettings({
        name: 'blockSettings:printer',
        items: [
          {
            name: 'delete',
            type: 'remove',
            useComponentProps: () => ({ removeParentsIfNoChildren: true, breakRemoveOn: { 'x-component': 'Grid' } }),
          },
        ],
      }),
    );
    this.app.schemaInitializerManager.addItem('page:addBlock', 'otherBlocks.printer', {
      type: 'item',
      name: 'printer',
      icon: 'PrinterOutlined',
      useComponentProps() {
        const { insert } = useSchemaInitializer();
        const t = useT();
        return {
          title: t('Label printing'),
          onClick: () =>
            insert({
              type: 'void',
              'x-decorator': 'BlockItem',
              'x-component': 'PrinterBlock',
              'x-settings': 'blockSettings:printer',
            }),
        };
      },
    });
  }
}

export default PluginPrinterClient;
