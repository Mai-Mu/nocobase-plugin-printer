import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldNode } from '../../common/contracts';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { TemplateOptions } from '../workbench/TemplateOptions';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../locale', () => ({ useT: () => String }));
afterEach(cleanup);

function fixture() {
  const users = vi.fn(() => [{ type: 'string', label: '用户编码', value: 'code' }]);
  const roles = vi.fn(() => [
    {
      type: 'belongsTo',
      target: 'users',
      value: 'users',
      label: '用户',
      get children() {
        return users();
      },
    },
  ]);
  const creator = vi.fn(() => [
    {
      type: 'hasMany',
      target: 'roles',
      value: 'roles',
      label: '角色',
      multiple: true,
      get children() {
        return roles();
      },
    },
  ]);
  const other = vi.fn(() => {
    throw new Error('不应展开无关分支');
  });
  const fields: FieldNode[] = [
    {
      value: 'createdBy',
      label: '创建人',
      type: 'belongsTo',
      target: 'users',
      get children() {
        return creator();
      },
    },
    {
      value: 'supplier',
      label: '供应商',
      type: 'belongsTo',
      target: 'suppliers',
      get children() {
        return other();
      },
    },
  ];
  return { fields, counts: () => [creator, roles, users, other].map((spy) => spy.mock.calls.length) };
}

describe('多级关联按需加载', () => {
  it('打开模板设置、回显已有条件与搜索时不加载子级，只按点击顺序逐层读取并保存路径', async () => {
    const { fields, counts } = fixture();
    const apply = vi.fn();
    const path = 'createdBy.roles.users.code';
    render(
      <TemplateOptions
        settings={{
          types: [{ code: 'test', mode: 'DATABASE', sourceName: 'orders', name: '订单' }],
          mappings: [],
          templates: [],
          models: [],
        }}
        collections={[{ name: 'orders', title: '订单', fields }]}
        config={{ typeCode: 'test', code: 'demo', rules: { [path]: { $eq: 'A' } }, extraFields: [path] }}
        saved
        name="示例"
        template={{ schemaVersion: 1, pages: [{ width: 100, height: 70, elements: [] }] }}
        onApply={apply}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('高级设置'));
    fireEvent.click(screen.getByText('新增行'));
    const input = screen.getAllByLabelText('适用字段').at(-1);
    fireEvent.mouseDown(input);
    await screen.findByText('创建人 · createdBy');
    expect(screen.queryByText(/角色/)).toBeNull();
    fireEvent.change(input, { target: { value: '用户编码' } });
    expect(screen.queryByText('用户编码 · code')).toBeNull();
    expect(counts()).toEqual([0, 0, 0, 0]);
    fireEvent.change(input, { target: { value: '创建人' } });
    fireEvent.click(await screen.findByText('创建人 · createdBy'));
    expect(counts()).toEqual([1, 0, 0, 0]);
    fireEvent.click(await screen.findByText('角色[] · roles'));
    expect(counts()).toEqual([1, 1, 0, 0]);
    fireEvent.click(await screen.findByText('用户 · users'));
    fireEvent.click(await screen.findByText('用户编码 · code'));
    expect(counts()).toEqual([1, 1, 1, 0]);
    const tags = screen.getAllByLabelText('适用值').at(-1);
    fireEvent.change(tags, { target: { value: 'B' } });
    fireEvent.keyDown(tags, { key: 'Enter', keyCode: 13 });
    await act(async () => {
      fireEvent.click(screen.getByText('Save'));
    });
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({
        rules: { $and: [{ [path]: { $eq: 'A' } }, { [path]: { $in: ['B'] } }] },
      }),
      '示例',
    );
    expect(counts()).toEqual([1, 1, 1, 0]);
  });

  it('只在展开的目标表上提供 ID，未声明 ID 时仍可选择', async () => {
    const { fields, counts } = fixture();
    const change = vi.fn();
    render(<FieldTreeSelect fields={fields} kind="id" target="users" onChange={change} />);
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(screen.queryByText('ID')).toBeNull();
    fireEvent.click(await screen.findByText('创建人 · createdBy'));
    fireEvent.click(await screen.findByText('ID'));
    expect(change).toHaveBeenCalledWith('createdBy.id');
    expect(counts()).toEqual([1, 0, 0, 0]);
  });
});
