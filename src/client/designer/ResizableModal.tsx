import React, { useRef, useState } from 'react';
import { Modal, type ModalProps } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';

type Size = { width?: number; height?: number };
const edges = {
  left: { left: 0, top: 8, bottom: 8, width: 6, cursor: 'ew-resize' },
  right: { right: 0, top: 8, bottom: 18, width: 6, cursor: 'ew-resize' },
  bottom: { bottom: 0, left: 8, right: 18, height: 6, cursor: 'ns-resize' },
  corner: { bottom: 2, right: 2, width: 18, height: 18, cursor: 'nwse-resize' },
};

export function ResizableModal({ children, ...props }: ModalProps) {
  const t = useT();
  const theme = useKitTheme();
  const [size, setSize] = useState<Size>({});
  const start = useRef<{ x: number; y: number; width: number; height: number }>();
  return (
    <Modal
      {...props}
      centered
      width={size.width ?? 1200}
      style={{ maxWidth: 'calc(100vw - 32px)', paddingBottom: 0 }}
      styles={{
        content: { display: 'flex', flexDirection: 'column', height: size.height, maxHeight: 'calc(100dvh - 32px)' },
        body: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, gap: 10 },
      }}
    >
      {children}
      {Object.entries(edges).map(([edge, style]) => (
        <span
          key={edge}
          title={t('Template.ResizeExpression')}
          style={{ position: 'absolute', touchAction: 'none', color: theme.textMuted, ...style }}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            const dialog = event.currentTarget.closest('[role="dialog"]');
            if (!dialog) return;
            event.preventDefault();
            const { width, height } = dialog.getBoundingClientRect();
            start.current = { x: event.clientX, y: event.clientY, width, height };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!start.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const { x, y, width, height } = start.current;
            // 居中弹窗的两边同步移动，尺寸变化量是鼠标位移的两倍。
            const dx = (event.clientX - x) * (edge === 'left' ? -2 : 2);
            const dy = (event.clientY - y) * 2;
            setSize({
              width: edge === 'bottom' ? size.width : Math.min(window.innerWidth - 32, Math.max(720, width + dx)),
              height:
                edge === 'bottom' || edge === 'corner'
                  ? Math.min(window.innerHeight - 32, Math.max(260, height + dy))
                  : size.height,
            });
          }}
          onLostPointerCapture={() => (start.current = undefined)}
        >
          {edge === 'corner' && (
            <svg width="16" height="16" aria-hidden="true" viewBox="0 0 16 16">
              <path d="M3 14L14 3M8 14L14 8M13 14L14 13" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          )}
        </span>
      ))}
    </Modal>
  );
}
