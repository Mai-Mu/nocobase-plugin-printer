import React, { useEffect, useRef, useState } from 'react';
import { Help } from '../../Help';
import { AimOutlined, ApiOutlined, CodeOutlined, CopyOutlined, KeyOutlined, PlusOutlined } from '@ant-design/icons';
import { useApp } from '@nocobase/client';
import { useKitTheme } from '@orchisky/client-kit/client';
import {
  Alert,
  Button,
  Checkbox,
  Input,
  List,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Switch,
  Tabs,
  Typography,
  message,
} from 'antd';
import copy from 'copy-to-clipboard';
import type { Id, PrinterAPI } from '../../../common/contracts';
import { type McpIdentity, isProduction, normalizeMcpIdentity, sameMcpTarget } from '../../../common/mcp-identity';
import { useT } from '../../locale';
import { errorText } from '../../library-derive';
import { DrawerSection } from '../ManagementDrawer';
import { connectionExamples, printerPageUrl } from './connection';

type KeyInfo = { id: Id; name: string; createdAt: string };
type Status = { enabled: boolean; keys: KeyInfo[]; identity: McpIdentity | null };
const emptyIdentity: McpIdentity = {
  customerName: '',
  customerCode: '',
  environmentName: '',
  environmentCode: '',
  production: false,
};

function IdentityFields({
  value,
  disabled,
  onChange,
}: {
  value: McpIdentity;
  disabled: boolean;
  onChange: (value: McpIdentity) => void;
}) {
  const t = useT();
  const detected = isProduction(value.environmentCode, value.environmentName);
  function field(key: Exclude<keyof McpIdentity, 'production'>, label: string, example: string) {
    const code = key.endsWith('Code');
    return (
      <label>
        <div style={{ marginBottom: 4 }}>{t(label)}</div>
        <Input
          aria-label={t(label)}
          disabled={disabled}
          value={value[key]}
          placeholder={example}
          maxLength={code ? 10 : 48}
          onChange={({ target }) => onChange({ ...value, [key]: code ? target.value.toLowerCase() : target.value })}
        />
      </label>
    );
  }
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 }}>
        {field('customerName', 'MCP.CustomerName', t('MCP.CustomerExample'))}
        {field('customerCode', 'MCP.CustomerCode', 'acme')}
        {field('environmentName', 'MCP.EnvironmentName', t('MCP.EnvironmentExample'))}
        {field('environmentCode', 'MCP.EnvironmentCode', 'test')}
      </div>
      <Space wrap style={{ marginBlock: 12 }}>
        <Checkbox
          checked={detected || value.production}
          disabled={disabled || detected}
          onChange={({ target }) => onChange({ ...value, production: target.checked })}
        >
          {t('MCP.Production')}
        </Checkbox>
        {detected && <Typography.Text type="warning">{t('MCP.Detected')}</Typography.Text>}
        <Help title={t('MCP.CodeHint')} />
      </Space>
    </>
  );
}

function CurrentTarget({ identity }: { identity: McpIdentity }) {
  const t = useT();
  return (
    <Space wrap style={{ marginBottom: 12 }}>
      <Typography.Text type="secondary">{t('MCP.Current')}</Typography.Text>
      <Typography.Text strong>
        {identity.customerName} ({identity.customerCode})
      </Typography.Text>
      <span>/</span>
      <Typography.Text strong>
        {identity.environmentName} ({identity.environmentCode})
      </Typography.Text>
      {identity.production && (
        <Typography.Text strong type="danger">
          {t('MCP.Production')}
        </Typography.Text>
      )}
    </Space>
  );
}

export default function McpSettings({ api, revision }: { api: PrinterAPI; revision: number }) {
  const t = useT();
  const ut = useKitTheme();
  const app = useApp();
  const [toast, holder] = message.useMessage();
  const [status, setStatus] = useState<Status>();
  const [draft, setDraft] = useState<McpIdentity>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState<string>();
  const [token, setToken] = useState('');
  const [search, setSearch] = useState('');
  const mutation = useRef<symbol>();

  useEffect(() => {
    setDraft(undefined);
    setName(undefined);
    setToken('');
    setStatus(undefined);
    setPending(false);
    return () => {
      mutation.current = undefined;
    };
  }, [api]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void api
      .post<Status>('mcpSettings')
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch((e) => {
        if (active) {
          setError(errorText(e));
          setStatus(undefined);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, revision, reload]);

  async function change(action: string, values: object) {
    if (pending || loading) return;
    const request = Symbol();
    mutation.current = request;
    setPending(true);
    try {
      const result = await api.post(action, values);
      if (request !== mutation.current) return;
      if (action === 'mcpSaveIdentity') {
        setStatus((before) => before && { ...before, identity: result.identity });
        setDraft(undefined);
        toast.success(t('MCP.IdentitySaved'));
      }
      if (action === 'mcpCreateKey') {
        setToken(result.token);
        setSearch('');
      }
      if (action === 'mcpRevokeKey') toast.success(t('MCP.Revoked'));
    } catch (e) {
      if (request === mutation.current) toast.error(errorText(e));
    } finally {
      if (request === mutation.current) {
        setPending(false);
        setReload((v) => v + 1);
      }
    }
  }

  function copyButton(value: string, label: string, disabled = false) {
    return (
      <Button
        disabled={disabled}
        icon={<CopyOutlined />}
        onClick={() => (copy(value) ? toast.success(t('Copied')) : toast.error(t('Copy failed')))}
      >
        {label}
      </Button>
    );
  }

  function close() {
    if (pending) return;
    setToken('');
    setName(undefined);
  }

  const busy = loading || pending;
  const keys = status?.keys ?? [];
  const saved = normalizeMcpIdentity(status?.identity);
  const normalized = normalizeMcpIdentity(draft);
  const targetChanged = !!saved && !!normalized && !sameMcpTarget(saved, normalized);
  const locked = targetChanged && (status?.enabled || keys.length > 0);
  const dirty =
    !!draft &&
    (!saved ||
      !normalized ||
      targetChanged ||
      saved.customerName !== normalized.customerName ||
      saved.environmentName !== normalized.environmentName);
  // 新连接必须与已保存目标完全一致。编辑中的表单不能用于签发或复制配置。
  const examples = saved && !dirty ? connectionExamples(app.getApiUrl('printer:mcp'), app.getName(), saved) : null;
  const filtered = keys.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      {holder}
      {error && <Alert showIcon type="error" message={error} />}
      {loading && !status && <Spin />}
      {status && (
        <>
          <DrawerSection
            first
            title={
              <>
                {t('MCP.Identity')}
                {!saved && <Help title={t('MCP.IdentityRequired')} />}
              </>
            }
            icon={<AimOutlined />}
            extra={
              <Space>
                {draft && (
                  <Button disabled={busy} onClick={() => setDraft(undefined)}>
                    {t('Cancel')}
                  </Button>
                )}
                <Button
                  type="primary"
                  disabled={!dirty || !normalized || busy || locked}
                  onClick={() => change('mcpSaveIdentity', normalized)}
                >
                  {t('MCP.SaveIdentity')}
                </Button>
              </Space>
            }
          >
            {saved && <CurrentTarget identity={saved} />}
            <IdentityFields value={draft ?? saved ?? emptyIdentity} disabled={busy} onChange={setDraft} />
            {draft &&
            !normalized &&
            draft.customerName &&
            draft.customerCode &&
            draft.environmentName &&
            draft.environmentCode ? (
              <Alert type="warning" showIcon message={t('MCP.IdentityInvalid')} />
            ) : targetChanged ? (
              <Alert type="warning" showIcon message={t('MCP.IdentityLocked')} description={t('MCP.IdentityImpact')} />
            ) : dirty && saved ? (
              <Alert type="info" showIcon message={t('MCP.Unsaved')} />
            ) : null}
          </DrawerSection>
          <DrawerSection
            title={
              <>
                {t('MCP.Service')}
                <Help title={t('MCP.Scope')} />
              </>
            }
            icon={<ApiOutlined />}
            extra={
              <Switch
                aria-label={t('MCP.Service')}
                checked={status.enabled}
                disabled={busy || (!status.enabled && !examples)}
                checkedChildren={t('MCP.On')}
                unCheckedChildren={t('MCP.Off')}
                onChange={(enabled) => change('mcpToggle', { enabled })}
              />
            }
          >
            {examples && (
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  readOnly
                  aria-label={t('MCP.Endpoint')}
                  value={examples.endpoint}
                  style={{ fontFamily: ut.fontMono }}
                />
                {copyButton(examples.endpoint, t('MCP.CopyUrl'), busy)}
              </Space.Compact>
            )}
          </DrawerSection>
          <DrawerSection
            title={
              <>
                {t('MCP.Keys') + ' · ' + keys.length}
                <Help title={t(status.enabled ? 'MCP.KeysHint' : 'MCP.Disabled')} />
              </>
            }
            icon={<KeyOutlined />}
            extra={
              <Button
                type="primary"
                icon={<PlusOutlined />}
                disabled={busy || !status.enabled || !examples}
                onClick={() => setName('')}
              >
                {t('MCP.Create')}
              </Button>
            }
          >
            {(keys.length > 20 || search) && (
              <Input
                allowClear
                placeholder={t('MCP.Search')}
                style={{ maxWidth: 340 }}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
            {keys.length > 0 && (
              <List
                size="small"
                dataSource={filtered}
                rowKey="id"
                pagination={filtered.length > 12 && { pageSize: 12, showSizeChanger: false }}
                renderItem={(item) => (
                  <List.Item>
                    <div style={{ flex: 1, overflowWrap: 'anywhere' }}>
                      <Typography.Text strong>{item.name}</Typography.Text>
                      <Typography.Text type="secondary" style={{ marginInlineStart: 12 }}>
                        {new Date(item.createdAt).toLocaleString()}
                      </Typography.Text>
                    </div>
                    <Popconfirm
                      title={t('MCP.RevokeConfirm', { name: item.name })}
                      description={t('MCP.RevokeHint')}
                      okButtonProps={{ danger: true }}
                      okText={t('MCP.Revoke')}
                      cancelText={t('Cancel')}
                      onConfirm={() => change('mcpRevokeKey', { id: item.id })}
                    >
                      <Button danger type="link" disabled={busy}>
                        {t('MCP.Revoke')}
                      </Button>
                    </Popconfirm>
                  </List.Item>
                )}
              />
            )}
          </DrawerSection>
          {examples && saved && (
            <DrawerSection
              title={
                <>
                  {t('MCP.Setup')}
                  <Help
                    title={
                      t('MCP.SetupHint', { variable: examples.variable }) +
                      ' ' +
                      t('MCP.Usage', { customer: saved.customerName, environment: saved.environmentName })
                    }
                  />
                </>
              }
              icon={<CodeOutlined />}
            >
              <Typography.Paragraph>
                {t('MCP.Connection')} <Typography.Text code>{examples.serverName}</Typography.Text>
              </Typography.Paragraph>
              <Tabs
                size="small"
                items={(['codex', 'claude'] as const).map((client) => ({
                  key: client,
                  label: client === 'codex' ? 'Codex' : 'Claude Code',
                  children: (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <span>{t(client === 'codex' ? 'MCP.Codex' : 'MCP.Claude')}</span>
                        {copyButton(examples[client], t('MCP.CopyConfig'), busy)}
                      </div>
                      <pre
                        style={{
                          padding: 12,
                          background: ut.surfaceSubtle,
                          borderRadius: ut.radiusSm,
                          fontFamily: ut.fontMono,
                          overflowX: 'auto',
                        }}
                      >
                        {examples[client]}
                      </pre>
                    </>
                  ),
                }))}
              />
            </DrawerSection>
          )}
        </>
      )}
      {name !== undefined && (
        <Modal
          open
          title={token ? t('MCP.Created') : t('MCP.Create')}
          maskClosable={false}
          closable={!pending}
          keyboard={!pending}
          onCancel={close}
          footer={
            token ? (
              <Space>
                {copyButton(token, t('MCP.CopyKey'))}
                <Button type="primary" onClick={close}>
                  {t('MCP.Saved')}
                </Button>
              </Space>
            ) : undefined
          }
          okText={t('MCP.Create')}
          cancelText={t('Cancel')}
          confirmLoading={pending}
          okButtonProps={{ disabled: !name.trim() || !status?.enabled || busy || !examples }}
          cancelButtonProps={{ disabled: pending }}
          onOk={() => change('mcpCreateKey', { name: name.trim(), pageUrl: printerPageUrl(window.location.href) })}
        >
          {saved && <CurrentTarget identity={saved} />}
          {token ? (
            <>
              <Alert showIcon type="warning" message={t('MCP.Once')} />
              {examples && (
                <Typography.Paragraph code style={{ marginTop: 12 }}>
                  {examples.variable}
                </Typography.Paragraph>
              )}
              <p style={{ fontFamily: ut.fontMono, wordBreak: 'break-all', userSelect: 'all', marginTop: 16 }}>
                {token}
              </p>
            </>
          ) : (
            <>
              <Typography.Paragraph>{t('MCP.KeyName')}</Typography.Paragraph>
              <Input
                autoFocus
                aria-label={t('MCP.KeyName')}
                maxLength={120}
                placeholder={t('MCP.NameExample')}
                disabled={pending}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </>
          )}
        </Modal>
      )}
    </>
  );
}
