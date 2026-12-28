import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { PageGuides } from './PageGuides';
import { pageNumberStyle, pageNumberText, panelOffset } from '../engine/page-derive';
import {
  Item,
  Kind,
  Panel,
  dragDelta,
  geometry,
  kinds,
  positionFixed,
  ptPerMm,
  pxPerPt,
  shift,
  zoomLimit,
} from './designer-derive';
import type { CanvasSample } from '../engine/template';
import { ElementView, paperTokens } from './ElementView';

export const dragType = 'application/x-printer-field';
const gutter = 30;

const Ruler = React.memo(function Ruler({
  length,
  unit,
  vertical = false,
}: {
  length: number;
  unit: number;
  vertical?: boolean;
}) {
  const theme = useKitTheme();
  const tick =
    [0.1, 0.2, 0.5, 1, 2, 5, 10].find((n) => n * unit >= 4 && length / n <= 1500) || Math.ceil(length / 1500);
  const major = tick * unit >= 10 ? 5 : 10;
  const style: React.CSSProperties = vertical
    ? { width: gutter, height: length * unit, left: 0, borderRight: '1px solid ' + theme.borderStrong }
    : { height: gutter, width: length * unit, top: 0, borderBottom: '1px solid ' + theme.borderStrong };
  return (
    <div
      aria-hidden
      style={{ ...style, position: 'sticky', zIndex: 3, background: theme.surface, color: theme.textMuted }}
    >
      {Array.from({ length: Math.floor(length / tick) + 1 }, (_, i) => {
        const size = i % major ? 4 : 9;
        const pos = i * tick * unit;
        const mark = vertical
          ? { width: size, height: 1, right: 0, top: pos }
          : { width: 1, height: size, bottom: 0, left: pos };
        const label = vertical
          ? { right: 11, top: pos + 2, writingMode: 'vertical-rl' as const }
          : { left: pos + 2, bottom: 10 };
        return (
          <React.Fragment key={i}>
            <span style={{ ...mark, position: 'absolute', background: theme.borderStrong }} />
            {i % major === 0 && (
              <span style={{ ...label, position: 'absolute', fontSize: 10, lineHeight: 1, fontFamily: theme.fontMono }}>
                {Number((i * tick).toFixed(1))}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
});

interface CanvasProps {
  layoutLocked: boolean;
  documentMode: boolean;
  guides: boolean;
  onPanelChange: (next: Panel) => void;
  panel: Panel;
  samples?: Map<string, CanvasSample>;
  scale?: number;
  onScale: (n: number) => void;
  selected: number[];
  onSelect: (ids: number[]) => void;
  onUpdate: (items: Item[]) => void;
  onInsert: (kind: Kind, position: { left: number; top: number }) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  focusRef: React.RefObject<HTMLDivElement>;
}

type Drag = { pointer: number; left: number; top: number; handle: string; ids: number[]; items: Item[]; zoom: number };

function moved(drag: Drag, event: React.PointerEvent) {
  const delta = dragDelta(event.clientX - drag.left, event.clientY - drag.top, drag.zoom);
  if (!delta) return;
  const { handle } = drag;
  return drag.items.map((item, i) =>
    drag.ids.includes(i) ? shift(item, handle === 's' ? 0 : delta.x, handle === 'e' ? 0 : delta.y, !!handle) : item,
  );
}

export function Canvas({
  samples,
  layoutLocked,
  panel,
  documentMode,
  guides,
  onPanelChange,
  scale,
  onScale,
  selected,
  onSelect,
  onUpdate,
  onInsert,
  onKeyDown,
  focusRef,
}: CanvasProps) {
  const t = useT();
  const theme = useKitTheme();
  const [bounds, setBounds] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<Item[]>();
  const dragging = useRef<Drag>();
  const paper = useRef<HTMLDivElement>(null);
  const items = panel.items;
  const offset = panelOffset(panel);
  const w = Number(panel.width);
  const h = Number(panel.height);
  const zoom = scale ?? zoomLimit(Math.min((bounds.w - 82) / w, (bounds.h - 82) / h) / (ptPerMm * pxPerPt));
  const unit = pxPerPt * zoom;
  const mm = unit * ptPerMm;
  useLayoutEffect(() => {
    const node = focusRef.current;
    const resize = () => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      setBounds((current) => (current.w === w && current.h === h ? current : { w, h }));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    return () => observer.disconnect();
  }, [focusRef]);
  useLayoutEffect(() => {
    onScale(zoom);
  }, [zoom, onScale]);
  useEffect(() => {
    dragging.current = undefined;
    setDraft(undefined);
  }, [items, zoom, layoutLocked]);

  function start(e: React.PointerEvent, i: number, handle = '') {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    focusRef.current.focus({ preventScroll: true });
    const toggle = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!handle && toggle && selected.includes(i)) {
      onSelect(selected.filter((id) => id !== i));
      return;
    }
    const ids = handle ? [i] : selected.includes(i) ? selected : toggle ? [...selected, i] : [i];
    onSelect(ids);
    if (layoutLocked || (!handle && positionFixed(items[i]))) return;
    dragging.current = { pointer: e.pointerId, left: e.clientX, top: e.clientY, handle, ids, items, zoom };
    paper.current.setPointerCapture(e.pointerId);
  }

  function handleDrag(e: React.PointerEvent, done: boolean) {
    const drag = dragging.current;
    if (layoutLocked || !drag || drag.pointer !== e.pointerId) return;
    const next = moved(drag, e);
    if (done) {
      dragging.current = undefined;
      setDraft(undefined);
      if (next?.some((it, i) => it !== items[i])) onUpdate(next);
    } else setDraft(next);
  }

  function cancelDrag() {
    dragging.current = undefined;
    setDraft(undefined);
  }

  const grid = mm * (mm > 28 ? 1 : 5);
  const gridLine = (angle: number) =>
    `linear-gradient(${angle}deg, ${paperTokens.colorBorderSecondary} 1px, transparent 1px)`;
  return (
    <div
      ref={focusRef}
      tabIndex={0}
      aria-label={t('设计画布')}
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        overflow: 'auto',
        outline: 'none',
        backgroundColor: theme.surfaceSubtle,
        backgroundImage: `radial-gradient(${theme.faint} 0.8px, transparent 0.9px)`,
        backgroundSize: '16px 16px',
        userSelect: 'none',
      }}
      onPointerDown={() => {
        onSelect([]);
        focusRef.current.focus({ preventScroll: true });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancelDrag();
        if (!dragging.current) onKeyDown(e);
      }}
    >
      <div
        style={{
          width: w * mm + gutter,
          height: h * mm + gutter,
          display: 'grid',
          boxSizing: 'content-box',
          gridTemplateColumns: gutter + 'px 1fr',
          gridTemplateRows: gutter + 'px 1fr',
          margin: '0 auto',
          padding: Math.max(22, (bounds.h - h * mm - gutter) / 2) + 'px 22px',
        }}
      >
        <span
          style={{
            position: 'sticky',
            left: 0,
            top: 0,
            background: theme.surface,
            zIndex: 4,
            textAlign: 'center',
            fontFamily: theme.fontMono,
            fontSize: 11,
            lineHeight: gutter + 'px',
            color: theme.textMuted,
          }}
        >
          mm
        </span>
        <Ruler length={w} unit={mm} />
        <Ruler vertical length={h} unit={mm} />
        <div
          ref={paper}
          style={{
            position: 'relative',
            isolation: 'isolate',
            width: w * mm,
            height: h * mm,
            background: paperTokens.colorBgBase,
            boxShadow: theme.shadowHover,
            fontFamily: panel.fontFamily,
          }}
          onDragOver={(e) => {
            if (!layoutLocked && e.dataTransfer.types.includes(dragType)) e.preventDefault();
          }}
          onDrop={(e) => {
            const kind = e.dataTransfer.getData(dragType) as Kind;
            if (layoutLocked || !kinds.includes(kind)) return;
            e.preventDefault();
            const box = paper.current.getBoundingClientRect();
            onInsert(kind, {
              left: (e.clientX - box.left) / unit - offset.x,
              top: (e.clientY - box.top) / unit - offset.y,
            });
          }}
          onPointerMove={(e) => handleDrag(e, false)}
          onPointerUp={(e) => handleDrag(e, true)}
          onLostPointerCapture={cancelDrag}
          onPointerCancel={cancelDrag}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: 0.5,
              pointerEvents: 'none',
              backgroundImage: [gridLine(90), gridLine(0)].join(','),
              backgroundSize: grid + 'px ' + grid + 'px',
            }}
          />
          {(draft ?? items).map((item, i) => {
            const b = geometry(item);
            const active = selected.includes(i);
            return (
              <div
                key={i}
                data-printer-field={i}
                onPointerDown={(e) => start(e, i)}
                style={{
                  position: 'absolute',
                  left: (b.left + offset.x) * unit,
                  top: (b.top + offset.y) * unit,
                  width: b.width * unit,
                  height: b.height * unit,
                  touchAction: 'none',
                  cursor: layoutLocked || positionFixed(item) ? 'pointer' : 'move',
                  zIndex: active ? 2147483647 : Number(item.options.zIndex) || 0,
                  transform: 'rotate(' + (Number(item.options.transform) || 0) + 'deg)',
                  outline: active ? '1.5px solid ' + theme.accent : '1px dashed ' + paperTokens.colorTextQuaternary,
                }}
              >
                <div
                  style={{
                    width: b.width + 'pt',
                    height: b.height + 'pt',
                    transformOrigin: '0 0',
                    transform: 'scale(' + zoom + ')',
                    pointerEvents: 'none',
                  }}
                >
                  <ElementView
                    sample={samples?.get(item.id)}
                    item={item}
                    panelFont={panel.fontFamily}
                    defaults={panel.textStyle}
                  />
                </div>
                {!layoutLocked &&
                  active &&
                  selected.length === 1 &&
                  ['e', 's', 'se'].map((direction) => (
                    <span
                      key={direction}
                      data-printer-handle={direction}
                      onPointerDown={(e) => start(e, i, direction)}
                      style={{
                        position: 'absolute',
                        width: 9,
                        height: 9,
                        borderRadius: theme.radiusSm,
                        background: theme.accent,
                        border: '1px solid ' + theme.surface,
                        cursor: direction + '-resize',
                        touchAction: 'none',
                        right: direction === 's' ? 'calc(50% - 4px)' : -4,
                        bottom: direction === 'e' ? 'calc(50% - 4px)' : -4,
                      }}
                    />
                  ))}
              </div>
            );
          })}
          {!(panel.paperNumberDisabled ?? (!documentMode || !!panel.flow)) && (
            <span
              aria-label={t('页码设置')}
              style={{ ...pageNumberStyle(panel, zoom), color: paperTokens.colorTextBase }}
            >
              {pageNumberText(panel.paperNumberFormat, 1, 1)}
            </span>
          )}
          {guides && <PageGuides panel={panel} unit={unit} locked={layoutLocked} onChange={onPanelChange} />}
        </div>
      </div>
    </div>
  );
}
