import { registerPrinterActions } from './actions';
import { Plugin, SchemaSettings, lazy, useSchemaInitializer } from '@nocobase/client';
import { useT } from './locale';

const { PrinterBlock } = lazy(() => import('./workbench/PrinterBlock'), 'PrinterBlock');

export class PluginPrinterClient extends Plugin {
  async load() {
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
