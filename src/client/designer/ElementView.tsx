import React, { useLayoutEffect, useRef, useState } from 'react';
import { QRCode, theme } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import JsBarcode from 'jsbarcode';
import { useT } from '../locale';
import { designText } from '../engine/text-derive';
import { Item, kindOf, names } from './designer-derive';

// 工具栏跟随用户主题，纸张与油墨始终按浅色纸面呈现。
export const paperTokens = theme.getDesignToken();

function Barcode({ value, format }: { value: string; format: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const [bad, setBad] = useState(false);
  useLayoutEffect(() => {
    try {
      JsBarcode(svg.current, value, { format: format || 'CODE128', displayValue: false, margin: 0 });
      svg.current.setAttribute('preserveAspectRatio', 'none');
      setBad(false);
    } catch {
      setBad(true);
    }
  }, [value, format]);
  return (
    <>
      <svg ref={svg} style={{ display: bad ? 'none' : 'block', width: '100%', height: '100%' }} />
      {bad && value}
    </>
  );
}

const pt = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) + 'pt' : undefined);

// 设计模式只展示文本和静态测试值；函数执行与数据绑定由预览器负责。
export const ElementView = React.memo(function ElementView({ item }: { item: Item }) {
  const t = useT();
  const o = item.options;
  const kind = kindOf(item);
  const color = o.color || paperTokens.colorTextBase;
  const borderColor = o.borderColor || color;
  const stroke = (pt(o.borderWidth) || '0.75pt') + ' ' + (o.borderStyle || 'solid') + ' ' + borderColor;
  const shape = kind === 'rect' || kind === 'oval';
  const code = kind === 'barcode' || kind === 'qrcode';
  const value = String(o.testData || item.printElementType?.data || o.field || o.title || '01');
  const title = String(o.title ?? item.printElementType?.title ?? '');
  const field = o.field || item.printElementType?.field;
  const visual: React.CSSProperties = {
    color,
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    pointerEvents: 'none',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: o.backgroundColor,
    borderLeft: shape || o.borderLeft || kind === 'vline' ? stroke : undefined,
    borderRight: shape || o.borderRight ? stroke : undefined,
    borderTop: shape || o.borderTop || kind === 'hline' ? stroke : undefined,
    borderBottom: shape || o.borderBottom ? stroke : undefined,
    borderRadius: kind === 'oval' ? '50%' : pt(o.borderRadius),
    paddingLeft: pt(o.paddingLeft),
    paddingRight: pt(o.paddingRight),
    paddingTop: pt(o.paddingTop),
    paddingBottom: pt(o.paddingBottom),
    fontSize: pt(o.fontSize) || '9pt',
    fontWeight: o.fontWeight,
    fontStyle: o.fontStyle,
    fontFamily: o.fontFamily,
    lineHeight: pt(o.lineHeight) || 1.1,
    letterSpacing: pt(o.letterSpacing),
    textAlign: o.textAlign,
    textDecoration: o.textDecoration,
    overflowWrap: 'anywhere',
    justifyContent:
      o.textContentVerticalAlign === 'bottom'
        ? 'flex-end'
        : o.textContentVerticalAlign === 'middle'
          ? 'center'
          : 'flex-start',
  };
  let content: React.ReactNode;
  if (code) {
    const correction = (['M', 'L', 'H', 'Q'] as const)[Number(o.qrCodeLevel)] ?? 'M';
    content = (
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          placeItems: 'center',
          gridTemplateRows: '100%',
          gridTemplateColumns: '100%',
        }}
      >
        {kind === 'qrcode' ? (
          <QRCode
            value={value.slice(0, 1024)}
            type="svg"
            bordered={false}
            errorLevel={correction}
            color={color}
            style={{ width: '100%', height: '100%', padding: 0, border: 'none', borderRadius: 0 }}
          />
        ) : (
          <Barcode value={value.slice(0, 512)} format={o.barcodeMode} />
        )}
      </div>
    );
  } else if (kind === 'image') {
    content = /^data:image\/(?:png|gif|webp|jpeg|bmp);base64,/i.test(o.src) ? (
      <img
        src={o.src}
        alt={title}
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: o.fit || 'fill' }}
      />
    ) : (
      <PictureOutlined style={{ margin: 'auto' }} />
    );
  } else if (kind === 'table' || kind === 'emptyTable') {
    const columns = o.columns ?? item.printElementType?.columns;
    const heads = Array.isArray(columns?.[0]) ? columns[0] : [{ title: t(names[kind]) }];
    content = (
      <table
        style={{ width: '100%', height: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 'inherit' }}
      >
        <tbody>
          {[0, 1].map((row) => (
            <tr key={row}>
              {heads.map((col: any, i: number) => (
                <td key={i} style={{ border: stroke }}>
                  {String((row ? col?.field : col?.title) || '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else if (!shape && kind !== 'hline' && kind !== 'vline') {
    content = (
      <span
        style={{
          flexShrink: 0,
          whiteSpace: o.textContentWrap ? 'nowrap' : 'pre-wrap',
          textOverflow: o.textContentWrap,
          overflow: 'hidden',
        }}
      >
        {kind === 'html' ? String(o.content ?? title) : designText(o, title, field)}
      </span>
    );
  }
  return <div style={visual}>{content}</div>;
});
