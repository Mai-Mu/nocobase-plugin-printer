import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Popconfirm, Space, Spin, Table, Tabs, Typography, message } from 'antd';
import { CodeOutlined, EditOutlined } from '@ant-design/icons';
import { Help } from '../../Help';
import { inputCollection, type Scene } from '../../../common/integration';
import { useT } from '../../locale';
import { errorText } from '../../library-derive';
import { SceneEditor } from './SceneEditor';
import { Jobs } from './Jobs';
import { Debugger } from './Debugger';
import { Identifier, Toolbar, StatusTag, paging, search, type Props, type Config } from './shared';

type Editor = { initial?: Scene };
type Change = { item: Scene; operation?: 'disable' };

export default function Integration({ api, settings, revision, collections, developer, initialScene, onDebug }: Props) {
  const t = useT();
  const [data, setData] = useState<Config>();
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [filter, setFilter] = useState('');
  const [sub, setSub] = useState('debug');
  const [refresh, setRefresh] = useState(0);
  const [toast, holder] = message.useMessage();
  useEffect(() => {
    setSub('debug');
    setFilter('');
  }, [developer, initialScene]);
  useEffect(() => {
    const ctrl = new AbortController();
    setError('');
    void api
      .post<Config>('integrations', {}, ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(errorText(e));
      });
    return () => ctrl.abort();
  }, [api, revision, refresh]);

  async function change(update: Change) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await api.post('saveIntegration', { kind: 'scene', ...update });
      setEditor(undefined);
      toast.success(t('SDK.Saved'));
      setRefresh((i) => i + 1);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (error && !data) return <Alert type="error" showIcon message={error} />;
  if (!data) return <Spin />;
  const { scenes } = data;
  const sceneList = (
    <>
      <Toolbar
        value={filter}
        change={setFilter}
        placeholder={t('SDK.SearchScene')}
        label={t('SDK.AddScene')}
        create={() => setEditor({})}
      />
      <Table<Scene>
        rowKey="code"
        size="small"
        scroll={{ x: 995 }}
        pagination={paging}
        dataSource={scenes.filter((s) =>
          search(filter, [s.code, s.name, s.typeCode, s.collectionName, inputCollection(s)]),
        )}
        locale={{ emptyText: t('SDK.NoScenes') }}
        columns={[
          {
            title: (
              <>
                {t('SDK.Scene')}
                <Help title={t('SDK.ScenesHint')} />
              </>
            ),
            width: 230,
            render: (_, s) => <Identifier code={s.code} title={s.name} />,
          },
          {
            title: t('打印类型'),
            render: (_, s) => (
              <>
                {settings.types.find((type) => type.code === s.typeCode)?.name || s.typeCode}
                <br />
                <Typography.Text type="secondary">
                  {inputCollection(s) || t('SDK.data')} · {t('SDK.' + s.printMode)}
                </Typography.Text>
              </>
            ),
          },
          {
            title: t('SDK.Scope'),
            render: (_, s) => (
              <Space direction="vertical" size={0}>
                {t('SDK.' + s.scope)}
                {s.serial && <Typography.Text type="secondary">{t('Serial.Enabled')}</Typography.Text>}
              </Space>
            ),
          },
          {
            title: t('SDK.Output'),
            render: (_, s) => (
              <>
                {s.copiesField || s.copies + ' ' + t('SDK.CopiesUnit')} ·{' '}
                {s.formats.join(' / ').toUpperCase() || t('SDK.WebOnly')}
                <br />
                <Typography.Text type="secondary">
                  {t(s.printServer ? 'Helper.Silent' : 'Helper.Browser')} ·{' '}
                  {s.preview ? t('SDK.Preview') : t('SDK.Direct')} · {s.dpi} dpi
                </Typography.Text>
              </>
            ),
          },
          {
            title: t('状态'),
            width: 120,
            render: (_, s) => (
              <Space size={6}>
                <StatusTag enabled={s.enabled} />
                <Typography.Text type="secondary">r{s.revision}</Typography.Text>
              </Space>
            ),
          },
          {
            title: t('操作'),
            width: 235,
            render: (_, s) => (
              <Space size={2}>
                <Button
                  size="small"
                  type="link"
                  icon={<EditOutlined />}
                  disabled={busy}
                  onClick={() => setEditor({ initial: s })}
                >
                  {t('编辑')}
                </Button>
                <Button
                  type="link"
                  size="small"
                  disabled={!s.enabled}
                  icon={<CodeOutlined />}
                  onClick={() => onDebug(s.code)}
                >
                  {t('SDK.Debug')}
                </Button>
                {s.enabled && (
                  <Popconfirm
                    title={t('SDK.disableConfirm')}
                    okText={t('确定')}
                    cancelText={t('取消')}
                    onConfirm={() => change({ item: s, operation: 'disable' })}
                  >
                    <Button danger size="small" type="link" disabled={busy}>
                      {t('SDK.disable')}
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
    </>
  );

  return (
    <>
      {holder}
      {error && <Alert showIcon type="error" message={error} />}
      {developer ? (
        <Tabs
          activeKey={sub}
          onChange={(v) => {
            setSub(v);
            setFilter('');
          }}
          destroyInactiveTabPane
          items={[
            {
              key: 'debug',
              label: t('SDK.Debugger'),
              children: <Debugger scenes={scenes} initialScene={initialScene} />,
            },
            { key: 'jobs', label: t('SDK.Jobs'), children: <Jobs api={api} revision={revision} /> },
          ]}
        />
      ) : (
        sceneList
      )}
      {editor && (
        <SceneEditor
          settings={settings}
          collections={collections}
          busy={busy}
          initial={editor.initial}
          close={() => setEditor(undefined)}
          save={(item) => change({ item })}
        />
      )}
    </>
  );
}
