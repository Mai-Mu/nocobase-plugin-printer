import { useMemo } from 'react';
import { useAPIClient, useCompile, useCollectionManager, useCurrentPageUid, useCurrentRoute } from '@nocobase/client';
import { useFieldSchema } from '@formily/react';
import type { FieldNode, PrinterCollection } from '../common/contracts';
import type { LibraryAPI } from './library-derive';
import { pageSize } from './api-derive';

export function usePrinterAPI(uid?: string) {
  const client = useAPIClient();
  const route = useCurrentRoute();
  const page = useCurrentPageUid();
  const schema = useFieldSchema();
  const blockUid = uid || schema?.['x-uid'];
  const pageUid = route?.schemaUid || page;
  return useMemo<LibraryAPI>(() => {
    const resource = client.resource('printer');
    const scope = { pageUid, blockUid };
    return {
      download: (data, signal) =>
        client.request<Blob>({
          url: 'printer:render',
          method: 'post',
          params: scope,
          data,
          responseType: 'blob',
          signal,
          timeout: 105000,
          skipNotify: true,
        }),
      post: async (action, values = {}, signal) =>
        (await resource[action]({ ...scope, values }, signal ? { signal, skipNotify: true } : undefined)).data.data,
      list: async (page, search, signal, filters) =>
        (await resource.list({ ...scope, page, pageSize, search, ...filters }, { signal })).data,
      get: async (target, signal) =>
        (await resource.get({ ...scope, ...(typeof target === 'object' ? target : { id: target }) }, { signal })).data
          .data,
      write: async (action, values) =>
        (
          await resource[action]({
            ...scope,
            filterByTk: action === 'update' ? values.id : undefined,
            values,
          })
        ).data.data,
      remove: async ({ id, version }) => {
        await resource.destroy({ ...scope, filterByTk: id, values: { id, version } });
      },
    };
  }, [client, pageUid, blockUid]);
}

// 延迟构建关联树，打开模板库时不展开整个平台的所有关系。
export function usePrinterCollections(): PrinterCollection[] {
  const cm = useCollectionManager();
  const compile = useCompile();
  return useMemo(() => {
    const title = (label: any, name: string) => {
      const value = compile(label || name);
      return typeof value === 'string' ? value : name;
    };
    const cache = new Map<string, FieldNode[]>();
    const all = cm
      .getCollections()
      .filter((item: any) => !item.hidden && !item.isThrough && !item.name.startsWith('o_printer_'));
    const available = new Set(all.map((item) => item.name));
    function build(name: string, depth = 0): FieldNode[] {
      const key = depth + ':' + name;
      if (cache.has(key)) return cache.get(key);
      const fields: FieldNode[] = [];
      cache.set(key, fields);
      for (const field of cm.getCollectionFields(name) as any[]) {
        const { name: value, type, target } = field;
        if (!value || field.hidden || ['password', 'sort'].includes(type) || field.interface === 'password') continue;
        const node: FieldNode = { value, type, label: title(field.uiSchema?.title || field.title, value) };
        if (target) {
          if (depth >= 3 || !available.has(target)) continue;
          node.target = target;
          node.multiple = ['hasMany', 'belongsToMany', 'belongsToArray', 'array'].includes(type);
          // 不参与对象展开和序列化，只有显式展开关联或按路径取数时才读取。
          Object.defineProperty(node, 'children', { get: () => build(target, depth + 1) });
        }
        fields.push(node);
      }
      return fields;
    }
    return all.map(({ name, title: caption, titleField }) => ({
      name,
      title: title(caption, name),
      titleField,
      get fields() {
        return build(name);
      },
    }));
  }, [cm, compile]);
}
