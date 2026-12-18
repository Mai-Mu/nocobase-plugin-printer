import React, { useRef, useState } from 'react';
import { useKitTheme } from '@orchisky/client-kit/client';
import { pageBounds, panelOffset } from '../engine/page-derive';
import { useT } from '../locale';
import { Panel, round } from './designer-derive';

type Guide = 'paperHeader' | 'paperFooter';
type Props = { panel: Panel; unit: number; locked: boolean; onChange: (next: Panel) => void };

export function PageGuides({ panel, unit, locked, onChange }: Props) {
  const t = useT();
  const theme = useKitTheme();
  const drag = useRef<{ pointer: number; origin: number; key: Guide }>();
  const [draft, setDraft] = useState<{ key: Guide; value: number }>();
  const bounds = pageBounds(panel);
  const { height, paperHeader, paperFooter, minimum } = bounds;
  const limits = (key: Guide) => (key === 'paperHeader' ? [0, paperFooter - minimum] : [paperHeader + minimum, height]);
  function clamp(key: Guide, value: number) {
    const [min, max] = limits(key);
    return round(Math.max(min, Math.min(max, value)));
  }
  function commit(key: Guide, value: number) {
    if (value !== bounds[key]) onChange({ ...panel, paperHeader, paperFooter, [key]: value });
  }
  function reset() {
    drag.current = undefined;
    setDraft(undefined);
  }
  function move(event: React.PointerEvent, done: boolean) {
    const { pointer, origin, key } = drag.current ?? {};
    if (pointer !== event.pointerId) return;
    const delta = event.clientY - origin;
    const value = Math.abs(delta) < 3 ? bounds[key] : clamp(key, bounds[key] + Math.round((delta * 10) / unit) / 10);
    if (done) {
      reset();
      commit(key, value);
    } else setDraft({ key, value });
  }
  function line(key: Guide) {
    const [min, max] = limits(key);
    const label = t(key === 'paperHeader' ? '页眉线' : '页脚线');
    const active = draft?.key === key;
    const value = active ? draft.value : bounds[key];
    return (
      <div
        role="slider"
        tabIndex={locked ? -1 : 0}
        aria-disabled={locked}
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={value + ' pt'}
        title={label + ' · ' + value + ' pt'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: (value + panelOffset(panel).y) * unit - 3,
          height: 6,
          zIndex: 2147483646,
          cursor: locked ? 'default' : 'ns-resize',
          pointerEvents: locked ? 'none' : 'auto',
          touchAction: 'none',
        }}
        onPointerDown={(event) => {
          if (locked || event.button !== 0 || !event.isPrimary) return;
          event.stopPropagation();
          drag.current = { pointer: event.pointerId, origin: event.clientY, key };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => move(event, false)}
        onPointerUp={(event) => move(event, true)}
        onPointerCancel={reset}
        onLostPointerCapture={reset}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (locked) return;
          if (event.key === 'Escape') reset();
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            commit(key, clamp(key, value + (event.key === 'ArrowUp' ? -1 : 1) * (event.shiftKey ? 1 : 0.1)));
          }
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: '3px 0 auto',
            borderTop: '1px dashed ' + theme.accent,
            opacity: active ? 1 : 0.7,
          }}
        />
        <span
          style={{
            position: 'absolute',
            right: 0,
            top: key === 'paperHeader' ? -14 : 4,
            fontSize: 11,
            padding: '0 5px',
            lineHeight: '16px',
            background: theme.surface,
            color: theme.accent,
            borderRadius: theme.radiusSm,
          }}
        >
          {label}
          {active && ' · ' + value + ' pt'}
        </span>
      </div>
    );
  }
  return (
    <>
      {line('paperHeader')}
      {line('paperFooter')}
    </>
  );
}
