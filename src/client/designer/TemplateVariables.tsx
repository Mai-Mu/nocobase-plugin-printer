import React, { useState } from 'react';
import { Button, Modal, Input, Typography, Space, Alert } from 'antd';
import { DeleteOutlined, PlusOutlined, FunctionOutlined } from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import type { FieldNode } from '../../common/contracts';
import { editAtom, saveDesign, storeAtom, type Design } from '../../common/design-model';
import { validateTemplate } from '../../common/template-protocol';
import { TemplateError } from '../../common/template-schema';
import { useT } from '../locale';
import { FormatEditor } from './Bindings';

interface Props {
  design: Design;
  fields: FieldNode[];
  apply: (next: Design) => void;
}
type Entry = { name: string; parts: Record<string, any>[] };

// 修改局部副本，校验整份模板后一次提交，删除被引用的变量不会产生悬空引用。
export function TemplateVariables({ design, fields, apply }: Props) {
  const t = useT();
  const theme = useKitTheme();
  const vars = design.boards[0]?.variables || {};
  const [rows, setRows] = useState<Entry[]>();
  const [error, setError] = useState('');
  const show = () => {
    setError('');
    setRows(
      Object.entries(vars).map(([name, raw]) => ({ name, parts: (Array.isArray(raw) ? raw : [raw]).map(editAtom) })),
    );
  };
  const update = (index: number, value: Partial<Entry>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...value } : row)));
  const names = (rows || []).map((r) => r.name);
  const save = () => {
    if (new Set(names).size !== names.length || rows.some((row) => !row.name || !row.parts.length)) {
      setError(t('Template.VariableInvalid'));
      return;
    }
    const variables = Object.fromEntries(
      rows.map(({ name, parts }) => [name, parts.length === 1 ? storeAtom(parts[0]) : parts.map(storeAtom)]),
    );
    const next = { boards: design.boards.map((board) => ({ ...board, variables })) };
    try {
      const normalized = validateTemplate(saveDesign(next)).variables;
      apply({ boards: design.boards.map((board) => ({ ...board, variables: normalized })) });
      setRows(undefined);
    } catch (e) {
      setError(e instanceof TemplateError ? e.path + ' · ' + t(e.reason) : t('Template.Invalid'));
    }
  };
  return (
    <>
      <Button
        title={t('Template.Variables')}
        aria-label={t('Template.Variables')}
        icon={<FunctionOutlined />}
        onClick={show}
      >
        {t('Template.Variables')}
      </Button>
      {rows && (
        <Modal
          open
          width={640}
          title={t('Template.Variables')}
          onOk={save}
          onCancel={() => setRows(undefined)}
          okText={t('应用')}
        >
          <Typography.Paragraph type="secondary">{t('Template.VariableHint')}</Typography.Paragraph>
          {error && <Alert type="error" showIcon message={error} />}
          <div style={{ maxHeight: '55vh', overflowY: 'auto' }}>
            {rows.map((row, i) => (
              <div key={i} style={{ padding: '12px 0', borderBottom: '1px solid ' + theme.border }}>
                <Space wrap>
                  <Input
                    aria-label={t('Template.VariableName')}
                    placeholder={t('Template.VariableName')}
                    value={row.name}
                    onChange={(e) => update(i, { name: e.target.value })}
                  />
                  <FormatEditor
                    fields={fields}
                    value={row.parts}
                    parsed={row.parts.length ? row.parts : undefined}
                    variables={names.filter((n) => n && n !== row.name)}
                    onChange={(parts) => update(i, { parts: parts || [] })}
                  />
                  <Button
                    aria-label={t('删除')}
                    icon={<DeleteOutlined />}
                    type="text"
                    danger
                    onClick={() => setRows(rows.filter((_, n) => n !== i))}
                  />
                </Space>
                <div
                  style={{
                    marginTop: 6,
                    fontFamily: theme.fontMono,
                    wordBreak: 'break-all',
                    color: theme.textSecondary,
                  }}
                >
                  {JSON.stringify(row.parts.map(storeAtom))}
                </div>
              </div>
            ))}
          </div>
          <Button
            style={{ marginTop: 12 }}
            icon={<PlusOutlined />}
            onClick={() => setRows([...rows, { name: '', parts: [] }])}
          >
            {t('Template.AddVariable')}
          </Button>
        </Modal>
      )}
    </>
  );
}
