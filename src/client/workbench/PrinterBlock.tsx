import React, { useEffect, useState } from 'react';
import {
  AppstoreOutlined,
  ApartmentOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { SegmentedProvider, useKitTheme } from '@orchisky/client-kit/client';
import { Alert, Button, Spin, Tabs } from 'antd';
import { Library } from './Library';
import { Catalog } from './Catalog';
import { History } from '../actions';
import { errorText } from '../library-derive';
import { usePrinterAPI, usePrinterCollections } from '../usePrinter';
import { useT } from '../locale';
import type { Settings } from '../../common/contracts';

export function PrinterBlock() {
  const t = useT();
  const ut = useKitTheme();
  const api = usePrinterAPI();
  const collections = usePrinterCollections();
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((v) => v + 1);
  const [tab, setTab] = useState('library');
  useEffect(() => {
    let active = true;
    setError('');
    api
      .post<Settings>('settings')
      .then((result) => {
        if (active) setSettings(result);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api, revision]);
  const items = [
    { key: 'library', label: t('Template library'), icon: <AppstoreOutlined /> },
    { key: 'type', label: t('打印类型'), icon: <ApartmentOutlined /> },
    { key: 'model', label: t('数据模型'), icon: <DatabaseOutlined /> },
    { key: 'mapping', label: t('模型映射'), icon: <LinkOutlined /> },
    { key: 'history', label: t('打印记录'), icon: <HistoryOutlined /> },
  ];
  const props = { api, collections, settings, refresh };
  return (
    <SegmentedProvider>
      <Tabs
        activeKey={tab}
        onChange={(value) => {
          setTab(value);
          refresh();
        }}
        items={items}
        tabBarStyle={{ paddingInline: 16, background: ut.surface, marginBottom: 12, borderRadius: ut.radius }}
      />
      {error && (
        <Alert message={error} showIcon type="error" action={<Button onClick={refresh}>{t('Retry')}</Button>} />
      )}
      {settings ? (
        tab === 'library' ? (
          <Library {...props} />
        ) : tab === 'history' ? (
          <History api={api} />
        ) : (
          <Catalog {...props} key={tab} kind={tab as 'type' | 'model' | 'mapping'} />
        )
      ) : (
        !error && <Spin />
      )}
    </SegmentedProvider>
  );
}
