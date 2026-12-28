import { placeFlow, type Design } from '../../common/design-model';
import { canvasSamples, type CanvasSample } from '../engine/template';
import { TemplateVariables } from './TemplateVariables';
import React, { useEffect, useRef, useState } from 'react';
import { Help } from '../Help';
import { Button, Divider, Dropdown, InputNumber, Select, Space, Tooltip } from 'antd';
import {
  AlignLeftOutlined,
  ArrowLeftOutlined,
  BarcodeOutlined,
  BorderOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FontSizeOutlined,
  FullscreenOutlined,
  LockOutlined,
  MinusOutlined,
  MoreOutlined,
  PicCenterOutlined,
  PictureOutlined,
  PlusOutlined,
  QrcodeOutlined,
  RadiusSettingOutlined,
  RedoOutlined,
  TableOutlined,
  UndoOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import type { Category, FieldNode } from '../../common/contracts';
import { paperSizeLabel, renderPanel, showGuides } from '../engine/page-derive';
import { Canvas, dragType } from './Canvas';
import { Inspector } from './Inspector';
import { PaperSettings } from './PaperSettings';
import {
  Align,
  Item,
  Kind,
  Panel,
  alignment,
  arrange,
  kindOf,
  kinds,
  names,
  newItem,
  itemId,
  positionFixed,
  shift,
  zoomLimit,
} from './designer-derive';

interface Props {
  sampleData?: string;
  layoutLocked: boolean;
  onLayoutLockChange: (locked: boolean) => void;
  fields?: FieldNode[];
  category?: Category;
  template: Design;
  onChange: (next: Design) => void;
  panelIndex: number;
  onPanelIndexChange: (index: number) => void;
}

const icons: Record<Kind, React.ReactNode> = {
  text: <FontSizeOutlined />,
  image: <PictureOutlined />,
  longText: <AlignLeftOutlined />,
  table: <TableOutlined />,
  emptyTable: <PicCenterOutlined />,
  html: <CodeOutlined />,
  customText: <EditOutlined />,
  hline: <MinusOutlined />,
  vline: <MinusOutlined rotate={90} />,
  rect: <BorderOutlined />,
  oval: <RadiusSettingOutlined />,
  barcode: <BarcodeOutlined />,
  qrcode: <QrcodeOutlined />,
};

function Zoom({ scale, setScale }: { scale: number; setScale: (v?: number) => void }) {
  const t = useT();
  const holder = useRef<HTMLDivElement>(null);
  const step = (v: number) => (v >= 10 ? 1 : v >= 3 ? 0.25 : 0.05);
  useEffect(() => {
    const node = holder.current;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      setScale(zoomLimit(scale - Math.sign(e.deltaY) * step(scale)));
    }
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [scale, setScale]);
  return (
    <div ref={holder}>
      <Space.Compact>
        <Button
          aria-label={t('缩小')}
          icon={<MinusOutlined />}
          disabled={scale <= 0.25}
          onClick={() => setScale(zoomLimit(scale - step(scale)))}
        />
        <InputNumber
          aria-label={t('缩放比例')}
          min={25}
          max={5000}
          controls={false}
          value={Math.round(scale * 100)}
          suffix="%"
          style={{ width: 74 }}
          onChange={(n) => {
            if (n) setScale(zoomLimit(n / 100));
          }}
        />
        <Button
          aria-label={t('放大')}
          icon={<PlusOutlined />}
          disabled={scale >= 50}
          onClick={() => setScale(zoomLimit(scale + step(scale)))}
        />
        <Tooltip title={t('适应窗口')}>
          <Button aria-label={t('适应窗口')} icon={<FullscreenOutlined />} onClick={() => setScale()} />
        </Tooltip>
        <Button
          aria-label={t('还原为 100%')}
          title={t('还原为 100%')}
          onClick={() => setScale(1)}
          style={{ paddingInline: 8 }}
        >
          100%
        </Button>
      </Space.Compact>
    </div>
  );
}

type Snapshot = { template: Design; index: number; layout: boolean };

export function Designer({
  sampleData,
  template,
  onChange,
  panelIndex,
  onPanelIndexChange,
  fields = [],
  category,
  layoutLocked,
  onLayoutLockChange,
}: Props) {
  const documentMode = category === 'DOCUMENT';
  const t = useT();
  const theme = useKitTheme();
  const panels: Panel[] = template.boards;
  const index = panels[panelIndex] ? panelIndex : 0;
  const panel = panels[index];
  const items = panel.items;
  const [showSample, setShowSample] = useState(true);
  const [samples, setSamples] = useState<Map<string, CanvasSample>>();
  const sample = sampleData?.trim();
  const hasData = !!sample && sample !== '{}' && sample !== '[]';
  useEffect(() => {
    if (!showSample || !hasData) {
      setSamples(undefined);
      return;
    }
    let active = true;
    canvasSamples(panel, sample)
      .then((next) => {
        if (active) setSamples(next);
      })
      .catch(() => {
        if (active) setSamples(undefined);
      });
    return () => {
      active = false;
    };
  }, [panel, sample, hasData, showSample]);
  const [scale, setScale] = useState<number>();
  const [actual, setActual] = useState(1);
  const [paper, setPaper] = useState(false);
  const [selection, select] = useState<number[]>([]);
  const ids = selection.filter((i) => items[i]);
  const picked = ids.length === 1 ? items[ids[0]] : null;
  const [gap, setGap] = useState(10);
  const focusRef = useRef<HTMLDivElement>(null);
  const clipboard = useRef<Item[]>([]);
  const undo = useRef<Snapshot[]>([]);
  const redo = useRef<Snapshot[]>([]);
  const last = useRef(template);

  // 导入或切换模板时清除上一份历史，避免跨模板撤销。
  useEffect(() => {
    if (template === last.current) return;
    last.current = template;
    undo.current = [];
    redo.current = [];
    select([]);
    setScale(undefined);
    setPaper(false);
  }, [template]);

  function commit(next: Design, nextIndex = index, layout = true) {
    if (layout && layoutLocked) return;
    undo.current = [...undo.current.slice(-49), { template, index, layout }];
    redo.current = [];
    last.current = next;
    onChange(next);
    if (nextIndex !== index) onPanelIndexChange(nextIndex);
  }

  function canRestore(history: Snapshot[]) {
    return !!history.length && (!layoutLocked || !history[history.length - 1].layout);
  }
  function navigateHistory(back: boolean) {
    const from = back ? undo : redo;
    const to = back ? redo : undo;
    if (!canRestore(from.current)) return;
    const snap = from.current.pop();
    if (!snap) return;
    to.current.push({ template, index, layout: snap.layout });
    last.current = snap.template;
    onChange(snap.template);
    if (index !== snap.index) onPanelIndexChange(snap.index);
    select([]);
  }

  function replacePanel(newPanel: Panel) {
    commit({ ...template, boards: panels.map((p, i) => (i === index ? placeFlow(newPanel, panel) : p)) });
  }
  function update(next: Item[]) {
    if (next.length === items.length && next.every((it, i) => it === items[i])) return;
    replacePanel({ ...panel, items: next });
  }
  function editSelection(next: Item) {
    const layout = ['left', 'top', 'width', 'height', 'transform'].some((k) => picked.options[k] !== next.options[k]);
    const edited = items.map((it, i) => (i === ids[0] ? next : it));
    commit(
      { ...template, boards: panels.map((p, i) => (i === index ? placeFlow({ ...p, items: edited }, panel) : p)) },
      index,
      layout,
    );
  }
  function moveTo(next: number) {
    onPanelIndexChange(next);
    setScale(undefined);
    select([]);
  }
  function insert(kind: Kind, point?: { left: number; top: number }) {
    if (layoutLocked) return;
    const next = newItem(panel, kind, t(names[kind]), point);
    update([...items, next]);
    select([items.length]);
    focusRef.current?.focus({ preventScroll: true });
  }
  function remove() {
    if (layoutLocked || !ids.length) return;
    update(items.filter((_, i) => !ids.includes(i)));
    select([]);
  }
  function duplicate(source: Item[]) {
    if (layoutLocked || !source.length) return;
    const copies = source.map((item) => {
      const options = { ...item.options };
      if (positionFixed(item)) delete options.fixed;
      return shift({ ...item, id: itemId(), options }, 2, 2);
    });
    update([...items, ...copies]);
    select(copies.map((_, i) => i + items.length));
    focusRef.current?.focus({ preventScroll: true });
  }
  function keyDown(e: React.KeyboardEvent) {
    const key = e.key.toLowerCase();
    const command = e.ctrlKey || e.metaKey;
    const arrows: Record<string, [number, number]> = {
      arrowleft: [-1, 0],
      arrowright: [1, 0],
      arrowup: [0, -1],
      arrowdown: [0, 1],
    };
    if (key === 'escape') select([]);
    else if (command && key === 'a') select(items.map((_, i) => i));
    else if (command && key === 'z') navigateHistory(!e.shiftKey);
    else if (command && key === 'y') navigateHistory(false);
    else if (command && key === 'c') clipboard.current = ids.map((i) => items[i]);
    else if (command && key === 'v') duplicate(clipboard.current);
    else if (command && key === 'd') duplicate(ids.map((i) => items[i]));
    else if (ids.length && (key === 'delete' || key === 'backspace')) remove();
    else if (ids.length && arrows[key]) {
      e.preventDefault();
      e.stopPropagation();
      if (layoutLocked) return;
      const [dx, dy] = arrows[key];
      const amount = e.shiftKey ? 1 : 0.1;
      update(items.map((item, i) => (ids.includes(i) ? shift(item, dx * amount, dy * amount) : item)));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function panelAction(key: string) {
    if (layoutLocked) return;
    if (key === 'add') {
      const next = panels.length;
      commit(
        {
          ...template,
          boards: [
            ...panels,
            renderPanel(
              {
                index: next,
                name: next + 1,
                width: panel.width,
                height: panel.height,
                items: [],
                variables: panel.variables,
              },
              documentMode,
            ),
          ],
        },
        next,
      );
    } else if (key === 'remove' && panels.length > 1) {
      const next = panels.filter((_, i) => i !== index).map((p, i) => ({ ...p, index: i }));
      commit({ ...template, boards: next }, Math.min(index, next.length - 1));
    } else if (key === 'clear') update([]);
    select([]);
    setScale(undefined);
  }
  const line = '1px solid ' + theme.border;
  const title = { color: theme.text, fontWeight: 600 };
  const lockLabel = t(layoutLocked ? '解锁模板布局' : '锁定模板布局');
  const label = (item: Item, i: number) =>
    [i + 1, t(names[kindOf(item)]), item.options.title, item.options.field].filter(Boolean).join(' · ');
  return (
    <div
      style={{
        display: 'flex',
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        color: theme.text,
        background: theme.surface,
        overflow: 'hidden',
      }}
    >
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 12px',
            borderBottom: line,
            flexWrap: 'wrap',
          }}
        >
          <Select
            aria-label={t('画板')}
            style={{ width: 106 }}
            value={index}
            onChange={moveTo}
            options={panels.map((p, i) => ({ label: t('画板') + ' ' + (i + 1), value: i }))}
          />
          <Dropdown
            disabled={layoutLocked}
            trigger={['click']}
            menu={{
              onClick: ({ key }) => panelAction(key),
              items: [
                { key: 'add', label: t('新增画板'), icon: <PlusOutlined /> },
                { key: 'clear', label: t('清空画板'), disabled: !items.length },
                { key: 'remove', label: t('移除画板'), disabled: panels.length === 1, danger: true },
              ],
            }}
          >
            <Button disabled={layoutLocked} icon={<MoreOutlined />} aria-label={t('画板操作')} />
          </Dropdown>
          <Button disabled={layoutLocked} title={t('画板设置')} onClick={() => setPaper(true)}>
            {paperSizeLabel(Number(panel.width), Number(panel.height), t)}
          </Button>
          {hasData && (
            <Tooltip title={t('Template.SampleHint')}>
              <Button
                aria-label={t('Template.SampleView')}
                aria-pressed={showSample}
                icon={<EyeOutlined />}
                type={showSample ? 'primary' : 'default'}
                ghost={showSample}
                onClick={() => setShowSample(!showSample)}
              >
                {t('Template.SampleView')}
              </Button>
            </Tooltip>
          )}
          <TemplateVariables fields={fields} design={template} apply={(next) => commit(next, index, false)} />
          <Tooltip title={lockLabel}>
            <Button
              aria-label={lockLabel}
              aria-pressed={layoutLocked}
              type={layoutLocked ? 'primary' : 'default'}
              icon={layoutLocked ? <LockOutlined /> : <UnlockOutlined />}
              onClick={() => onLayoutLockChange(!layoutLocked)}
            />
          </Tooltip>
          <Tooltip title={t('撤销')}>
            <Button
              type="text"
              aria-label={t('撤销')}
              icon={<UndoOutlined />}
              disabled={!canRestore(undo.current)}
              onClick={() => navigateHistory(true)}
            />
          </Tooltip>
          <Tooltip title={t('重做')}>
            <Button
              type="text"
              aria-label={t('重做')}
              icon={<RedoOutlined />}
              disabled={!canRestore(redo.current)}
              onClick={() => navigateHistory(false)}
            />
          </Tooltip>
          <div style={{ flex: 1 }} />
          <Zoom scale={actual} setScale={setScale} />
        </div>
        <Canvas
          samples={samples}
          layoutLocked={layoutLocked}
          panel={panel}
          documentMode={documentMode}
          guides={showGuides(panel, documentMode)}
          onPanelChange={replacePanel}
          scale={scale}
          onScale={setActual}
          selected={ids}
          onSelect={select}
          onUpdate={update}
          onInsert={insert}
          onKeyDown={keyDown}
          focusRef={focusRef}
        />
      </div>
      <aside
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: 'clamp(265px, 23.5%, 316px)',
          flexShrink: 0,
          minHeight: 0,
          borderLeft: line,
          background: theme.surface,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            justifyContent: 'space-between',
            minHeight: 44,
            padding: '0 14px',
            borderBottom: line,
          }}
        >
          <strong style={title}>
            {picked ? t(names[kindOf(picked)]) + ' · ' + t('属性') : ids.length > 1 ? t('排列与编辑') : t('设计工具')}
          </strong>
          {ids.length > 0 && (
            <Space size={4}>
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                disabled={layoutLocked}
                title={t('复制')}
                onClick={() => duplicate(ids.map((i) => items[i]))}
              />
              <Button size="small" type="link" icon={<ArrowLeftOutlined />} onClick={() => select([])}>
                {t('返回工具')}
              </Button>
            </Space>
          )}
        </div>
        {picked ? (
          <Inspector
            variables={Object.keys(panel.variables || {})}
            panelFont={panel.fontFamily}
            key={ids[0]}
            fields={fields}
            item={picked}
            layoutLocked={layoutLocked}
            onUpdate={editSelection}
            onDelete={remove}
            onBack={() => select([])}
          />
        ) : (
          <div style={{ padding: 14, flex: 1, overflowY: 'auto' }}>
            {ids.length > 1 && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 6 }}>
                  <InputNumber
                    style={{ width: '100%', gridColumn: '1 / -1' }}
                    addonBefore={t('间距')}
                    disabled={layoutLocked}
                    suffix="pt"
                    min={0}
                    step={0.1}
                    value={gap}
                    onChange={(v) => setGap(v || 0)}
                  />
                  {(Object.keys(alignment) as Align[]).map((mode) => (
                    <Button
                      key={mode}
                      disabled={layoutLocked}
                      size="small"
                      onClick={() => update(arrange(items, ids, mode, gap))}
                    >
                      {t(alignment[mode])}
                    </Button>
                  ))}
                  <Button
                    disabled={layoutLocked}
                    danger
                    icon={<DeleteOutlined />}
                    style={{ gridColumn: '1 / -1' }}
                    onClick={remove}
                  >
                    {t('删除选中')}
                  </Button>
                </div>
                <Divider style={{ marginBlock: 14 }} />
              </>
            )}
            <div style={{ ...title, marginBottom: 10 }}>
              {t('插入元素')}
              <Help
                title={
                  layoutLocked
                    ? t('布局已锁定，仍可选择元素编辑内容和样式。')
                    : t('点击或拖放插入元素。按住 Shift 多选，方向键微调，Delete 删除。')
                }
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 6 }}>
              {kinds.map((kind) => (
                <Button
                  key={kind}
                  icon={icons[kind]}
                  disabled={layoutLocked}
                  draggable={!layoutLocked}
                  style={{
                    fontSize: 12,
                    padding: '0 2px',
                    gap: 4,
                    height: 36,
                    cursor: layoutLocked ? 'not-allowed' : 'grab',
                  }}
                  onClick={() => insert(kind)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(dragType, kind);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  {t(names[kind])}
                </Button>
              ))}
            </div>
            <Divider style={{ marginBlock: 16 }} />
            <div style={{ ...title, marginBottom: 10 }}>{t('查找元素')}</div>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              style={{ width: '100%' }}
              value={null}
              placeholder={t('按标题或字段名查找')}
              options={items.map((it, i) => ({ label: label(it, i), value: i }))}
              onChange={(v) => {
                if (v == null) return;
                select([v]);
                focusRef.current?.focus({ preventScroll: true });
                focusRef.current
                  ?.querySelector('[data-printer-field="' + v + '"]')
                  ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}
            />
          </div>
        )}
      </aside>
      {paper && (
        <PaperSettings
          panel={panel}
          documentMode={documentMode}
          canContinue={index > 0}
          onCancel={() => setPaper(false)}
          onApply={(next) => {
            replacePanel(next);
            setScale(undefined);
            setPaper(false);
          }}
        />
      )}
    </div>
  );
}
