import React, { useEffect, useState } from 'react';
import { useFieldSchema } from '@formily/react';
import { useApp } from '@nocobase/client';
import {
  AppstoreOutlined,
  ApartmentOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  ApiOutlined,
  BranchesOutlined,
  CodeOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { SegmentedProvider, useKitTheme } from '@orchisky/client-kit/client';
import { Alert, Button, Segmented, Spin, Tooltip } from 'antd';
import { Library } from './Library';
import { Catalog } from './Catalog';
import { consumeDraftLink, linkedTemplate } from './mcp/connection';
import { History } from '../actions/History';
import { errorText } from '../library-derive';
import { usePrinterAPI, usePrinterCollections } from '../usePrinter';
import { useT } from '../locale';
import type { Settings } from '../../common/contracts';

const McpSettings = React.lazy(() => import('./mcp/McpSettings'));
const Integration = React.lazy(() => import('./integration'));

export function PrinterBlock() {
  const t = useT();
  const ut = useKitTheme();
  const api = usePrinterAPI();
  const blockUid = useFieldSchema()?.['x-uid'];
  const router = useApp().router?.router;
  const [linkedCode, setLinkedCode] = useState(() => linkedTemplate(window.location.href, blockUid));
  const clearLink = React.useCallback(() => {
    if (!linkedCode || !blockUid) return;
    setLinkedCode(undefined);
    // 异步加载期间用户可能已离开当前页面，仅清理当前区块消费过的链接。
    const link = consumeDraftLink(window.location.href, blockUid, linkedCode);
    if (!link) return;
    const current = router?.state?.location;
    if (current?.pathname === link.pathname && current.search === link.search && current.hash === link.hash) {
      // 同步更新平台缓存的页签地址，保留历史状态、其他搜索条件与锚点。
      void router.navigate(
        { search: link.nextSearch, hash: link.hash },
        { replace: true, state: current.state, preventScrollReset: true },
      );
    } else {
      window.history.replaceState(window.history.state, '', link.href);
    }
  }, [linkedCode, blockUid, router]);
  const collections = usePrinterCollections();
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((v) => v + 1);
  const [tab, setTab] = useState('library');
  const canManageMcp = settings?.canManageMcp === true;
  const manage = settings?.canManageIntegrations === true;
  const [testScene, setTestScene] = useState<string>();
  const activeTab =
    (tab === 'mcp' && !canManageMcp) || (['scenes', 'developer'].includes(tab) && !manage) ? 'library' : tab;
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
    ...(manage ? [{ value: 'scenes', title: t('SDK.Scenes'), Icon: BranchesOutlined }] : []),
    { value: 'history', title: t('打印记录'), Icon: HistoryOutlined },
    ...(manage ? [{ value: 'developer', title: t('SDK.Developer'), Icon: CodeOutlined }] : []),
    ...(canManageMcp ? [{ value: 'mcp', title: t('MCP.Settings'), Icon: ApiOutlined }] : []),
  ].map(({ value, title, Icon }) => ({
    value,
    label: (
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 16,
          fontWeight: value === activeTab ? 600 : 500,
        }}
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
              value={activeTab}
              onChange={(value) => {
                clearLink();
                setTestScene(undefined);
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
            activeTab === 'library' ? (
              <Library {...props} revision={revision} linkedCode={linkedCode} onLinked={clearLink} />
            ) : activeTab === 'history' ? (
              <History api={api} revision={revision} collections={collections} />
            ) : activeTab === 'scenes' || activeTab === 'developer' ? (
              <React.Suspense fallback={<Spin />}>
                <Integration
                  {...props}
                  revision={revision}
                  developer={activeTab === 'developer'}
                  initialScene={testScene}
                  onDebug={(code) => {
                    setTestScene(code);
                    setTab('developer');
                  }}
                />
              </React.Suspense>
            ) : activeTab === 'mcp' ? (
              <React.Suspense fallback={<Spin />}>
                <McpSettings api={api} revision={revision} />
              </React.Suspense>
            ) : (
              <Catalog {...props} key={activeTab} kind={activeTab as 'type' | 'model'} />
            )
          ) : (
            !error && <Spin />
          )}
        </div>
      </section>
    </SegmentedProvider>
  );
}
