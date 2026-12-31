import React, { useMemo, useState } from 'react';
import { TreeSelect } from 'antd';
import type { TreeSelectProps } from 'antd';
import type { FieldNode } from '../common/contracts';
import { validPath } from '../common/resolve';
import { findField } from './fields-derive';
import { useT } from './locale';

type Kind = 'rule' | 'all' | 'value' | 'table' | 'id' | 'display';
type Props<T extends string | string[]> = Pick<
  TreeSelectProps<T>,
  | 'style'
  | 'disabled'
  | 'placeholder'
  | 'maxTagCount'
  | 'allowClear'
  | 'popupMatchSelectWidth'
  | 'id'
  | 'aria-label'
  | 'multiple'
> & {
  fields: FieldNode[];
  kind: Kind;
  target?: string;
  selectable?: (field: FieldNode, path: string) => boolean;
  manual?: boolean;
  showFieldLabel?: boolean;
  value?: T;
  onChange?: (value: T, field?: FieldNode) => void;
};

interface Choice {
  value: string;
  title: string;
  label: string;
  isLeaf: boolean;
  selectable: boolean;
  disabled?: boolean;
  children?: Choice[];
}

// 关联字段的 children 是延迟取值的 getter。构造下拉选项时只判断属性是否存在。
function fieldMode(field: FieldNode, kind: Kind) {
  const branch = !!field.target || 'children' in field;
  if (kind === 'id') return field.target ? 'branch' : 'skip';
  if (kind === 'table' && field.multiple) return 'leaf';
  if (kind === 'value' && field.multiple) return 'skip';
  if (branch) return 'branch';
  if (kind === 'table') return 'skip';
  if (kind === 'rule' && ['array', 'json', 'jsonb', 'object', 'virtual'].includes(field.type)) return 'skip';
  return 'leaf';
}

export function FieldTreeSelect<T extends string | string[] = string>({
  fields,
  kind,
  target,
  selectable,
  manual,
  showFieldLabel,
  value,
  onChange,
  style,
  ...props
}: Props<T>) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [state, setState] = useState<{ root: FieldNode[]; levels: Map<string, FieldNode[]> }>();
  const levels = state?.root === fields ? state.levels : undefined;
  const labeled = showFieldLabel && !props.multiple;
  const selection = useMemo(() => {
    if (!labeled || typeof value !== 'string') return value;
    // 关闭时选项树已收起，只沿绑定路径读取字段名。缺少元数据时仍可显示原路径。
    const field = findField(fields, value);
    const label =
      field?.label && field.label !== field.value && field.label !== value ? field.label + ' · ' + value : value;
    return { value, label };
  }, [labeled, fields, value]);
  const { tree, index } = useMemo(() => {
    // 不向组件库传入原始字段对象，避免过滤、复制和虚拟列表意外触发关联读取。
    const index = new Map<string, FieldNode>();
    const keyword = search.trim().toLowerCase();
    function build(nodes: FieldNode[], parent = '', includeAll = false): Choice[] {
      const result: Choice[] = [];
      for (const field of nodes) {
        const mode = fieldMode(field, kind);
        if (mode === 'skip') continue;
        const path = parent ? parent + '.' + field.value : field.value;
        const title =
          field.label + (field.multiple ? '[]' : '') + (field.label === field.value ? '' : ' · ' + field.value);
        const match = includeAll || !keyword || (title + ' ' + path).toLowerCase().includes(keyword);
        const leaf = mode === 'leaf';
        const choice: Choice = {
          value: path,
          title,
          label: parent ? path : title,
          isLeaf: leaf,
          selectable: (leaf || kind === 'all') && (!selectable || selectable(field, path)),
        };
        index.set(path, field);
        if (!leaf) {
          const next = levels?.get(path);
          if (next) {
            choice.children = build(next, path, match);
            if (kind === 'id' && target && field.target === target && (match || 'id'.includes(keyword))) {
              choice.children.unshift({
                value: path + '.id',
                title: 'ID',
                label: path + '.id',
                isLeaf: true,
                selectable: true,
              });
            }
            if (!choice.children.length && match) {
              choice.children.push({
                value: path + '.$empty',
                title: t('暂无可选字段'),
                label: '',
                disabled: true,
                selectable: false,
                isLeaf: true,
              });
            }
          }
        }
        if (match || choice.children?.length) result.push(choice);
      }
      return result;
    }
    const root = !open && typeof value === 'string' ? fields.find((item) => item.value === value) : undefined;
    return { tree: open ? build(fields) : root ? build([root]) : [], index };
  }, [fields, kind, target, open, search, levels, selectable, t, value]);

  function expand(keys: React.Key[]) {
    const next = new Map<string, FieldNode[]>();
    const wanted = new Set(keys.map(String));
    for (const key of wanted) {
      const parent = key.lastIndexOf('.');
      if (parent >= 0 && !next.has(key.slice(0, parent))) continue;
      const field = index.get(key);
      if (field) next.set(key, levels?.get(key) ?? field.children ?? []);
    }
    setState({ root: fields, levels: next });
  }

  function changeOpen(visible: boolean) {
    setOpen(visible);
    if (!visible) {
      setSearch('');
      setState(undefined);
    }
  }

  const picker = (
    <TreeSelect<T | { value: T; label: string }>
      {...props}
      style={{ width: '100%', ...style }}
      showSearch
      open={open}
      onDropdownVisibleChange={changeOpen}
      onInputKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          changeOpen(false);
        }
      }}
      searchValue={search}
      onSearch={setSearch}
      filterTreeNode={false}
      notFoundContent={search ? t('仅搜索已展开的字段，请先展开关联') : t('暂无可选字段')}
      treeData={tree}
      treeExpandedKeys={Array.from(levels?.keys() ?? [])}
      onTreeExpand={expand}
      treeExpandAction={kind === 'all' ? false : 'click'}
      treeNodeLabelProp={kind === 'value' || kind === 'table' ? 'value' : 'label'}
      labelInValue={labeled}
      value={selection}
      onChange={(selected) => {
        const next = (typeof selected === 'string' || Array.isArray(selected) ? selected : selected?.value) as T;
        setSearch('');
        if ((kind === 'rule' || kind === 'value') && typeof next === 'string') onChange?.(next, index.get(next));
        else onChange?.(next);
      }}
    />
  );
  if (!manual) return picker;
  return (
    <div
      onKeyDownCapture={(event) => {
        const path = search.trim();
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || !validPath(path)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!props.multiple) {
          onChange?.(path as T);
          setSearch('');
          changeOpen(false);
          return;
        }
        const paths = Array.isArray(value) ? value : [];
        if (!paths.includes(path)) onChange?.([...paths, path] as T);
        setSearch('');
      }}
    >
      {picker}
    </div>
  );
}
