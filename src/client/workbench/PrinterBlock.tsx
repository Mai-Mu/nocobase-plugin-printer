import React, { useEffect, useState } from 'react';
import {
  AppstoreOutlined,
  ApartmentOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  LinkOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { SegmentedProvider, useKitTheme } from '@orchisky/client-kit/client';
import { Alert, Button, Segmented, Spin, Tooltip } from 'antd';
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
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((v) => v + 1);
  const [tab, setTab] = useState('library');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void api
      .post<Settings>('settings')
      .then((result) => {
        if (active) setSettings(result);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, revision]);
  const items = [
    { value: 'library', title: t('Template library'), Icon: AppstoreOutlined },
    { value: 'type', title: t('打印类型'), Icon: ApartmentOutlined },
    { value: 'model', title: t('数据模型'), Icon: DatabaseOutlined },
    { value: 'mapping', title: t('模型映射'), Icon: LinkOutlined },
    { value: 'history', title: t('打印记录'), Icon: HistoryOutlined },
  ].map(({ value, title, Icon }) => ({
    value,
    label: (
      <span
        style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: value === tab ? 600 : 500 }}
      >
        <Icon style={{ fontSize: 18 }} />
        {title}
      </span>
    ),
  }));
  const props = { api, collections, settings, refresh };
  return (
    <SegmentedProvider>
      <section
        style={{
          background: ut.surface,
          border: '1px solid ' + ut.border,
          borderRadius: ut.radius,
          boxShadow: ut.shadow,
          color: ut.text,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 16px',
            borderBottom: '1px solid ' + ut.border,
          }}
        >
          <div style={{ overflowX: 'auto', minWidth: 0, flex: 1 }}>
            <Segmented
              size="large"
              value={tab}
              onChange={(value) => {
                setTab(String(value));
                refresh();
              }}
              options={items}
            />
          </div>
          <Tooltip title={t('Refresh')}>
            <Button aria-label={t('Refresh')} icon={<ReloadOutlined />} loading={loading} onClick={refresh} />
          </Tooltip>
        </div>
        <div style={{ padding: '12px 16px' }}>
          {error && (
            <Alert message={error} showIcon type="error" action={<Button onClick={refresh}>{t('Retry')}</Button>} />
          )}
          {settings ? (
            tab === 'library' ? (
              <Library {...props} revision={revision} />
            ) : tab === 'history' ? (
              <History api={api} revision={revision} collections={collections} />
            ) : (
              <Catalog {...props} key={tab} kind={tab as 'type' | 'model' | 'mapping'} />
            )
          ) : (
            !error && <Spin />
          )}
        </div>
      </section>
    </SegmentedProvider>
  );
}
