import { cellBorders, cellStyle, defaultElementFont, effectiveEdges, outerBorders } from '../engine/paper-style';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QRCode, theme } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import JsBarcode from 'jsbarcode';
import { useT } from '../locale';
import { designText } from '../engine/text-derive';
import type { MatrixGraphic } from '../engine/matrix-derive';
import { codeCaptionHeight } from '../engine/matrix-view';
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

function DataMatrix({ value, color }: { value: string; color: string }) {
  const t = useT();
  const [graphic, setGraphic] = useState<MatrixGraphic | null>();
  useEffect(() => {
    let active = true;
    import('../engine/matrix-derive')
      .then(({ encodeMatrix }) => {
        if (active) setGraphic(encodeMatrix(value, t));
      })
      .catch(() => {
        if (active) setGraphic(null);
      });
    return () => {
      active = false;
    };
  }, [value, t]);
  if (graphic === null) return <span>{t('Print.InvalidDataMatrix')}</span>;
  if (graphic?.value !== value) return null;
  return (
    <svg width="100%" height="100%" viewBox={graphic.viewBox} aria-label={t('Data Matrix')}>
      <rect width="100%" height="100%" fill="white" />
      <path d={graphic.path} fill={color} fillRule="evenodd" />
    </svg>
  );
}

const pt = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) + 'pt' : undefined);

// 设计模式只展示文本和静态测试值；函数执行与数据绑定由预览器负责。
export const ElementView = React.memo(function ElementView({ item, panelFont }: { item: Item; panelFont?: string }) {
  const t = useT();
  const kind = kindOf(item);
  const o = {
    ...item.options,
    fontFamily: item.options.fontFamily || defaultElementFont(kind, panelFont),
  } as Item['options'];
  const color = o.color || paperTokens.colorTextBase;
  const table = kind === 'table' || kind === 'emptyTable';
  const edges = effectiveEdges(o, kind);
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
    ...(!table && outerBorders(edges)),
    borderRadius: kind === 'oval' ? '50%' : pt(o.borderRadius),
    paddingLeft: pt(o.paddingLeft),
    paddingRight: pt(o.paddingRight),
    paddingTop: pt(o.paddingTop),
    paddingBottom: pt(o.paddingBottom),
    fontSize: pt(o.fontSize) || '9pt',
    fontWeight: o.fontWeight,
    fontStyle: o.fontStyle,
    fontFamily: o.fontFamily,
    lineHeight: pt(o.lineHeight) || '9.75pt',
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
    const line = kind === 'qrcode' ? codeCaptionHeight(o) : 0;
    content = (
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          placeItems: 'center',
          gridTemplateRows: line ? 'minmax(0, 1fr) ' + pt(line) : '100%',
          gridTemplateColumns: '100%',
        }}
      >
        {kind === 'qrcode' && o.qrcodeType === 'datamatrix' ? (
          <DataMatrix value={value} color={color} />
        ) : kind === 'qrcode' ? (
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
        {line > 0 && <span style={{ width: '100%', whiteSpace: 'nowrap', lineHeight: pt(line) }}>{value}</span>}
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
  } else if (table) {
    const columns = o.columns ?? item.printElementType?.columns;
    const heads = Array.isArray(columns?.[0])
      ? columns[0].filter((c: any) => c && c.checked !== false && c.checked !== 0)
      : [{ title: t(names[kind]) }];
    const total = heads.reduce((sum: number, col: any) => sum + (Number(col.width) || 100), 0);
    const showHeader = o.tableHeaderRepeat !== 'none';
    const rows = showHeader ? ['head', 'body'] : ['body'];
    Object.assign(visual, { padding: 0, backgroundColor: 'transparent', display: 'block', overflow: 'visible' });
    content = (
      <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse' }}>
        <colgroup>
          {heads.map((col: any, i: number) => (
            <col key={i} style={{ width: ((Number(col.width) || 100) * 100) / total + '%' }} />
          ))}
        </colgroup>
        <tbody>
          {rows.map((row, n) => (
            <tr key={row}>
              {heads.map((col: any, i: number) => (
                <td
                  key={i}
                  style={{
                    ...cellStyle(o, row === 'head', col),
                    ...cellBorders(edges, !i, i === heads.length - 1, !n, n === rows.length - 1, row === 'head'),
                  }}
                >
                  <div
                    style={
                      row === 'body'
                        ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
                        : undefined
                    }
                  >
                    {String((row === 'head' ? col.title : col.tableTextType === 'sequence' ? '1' : col.field) || '')}
                  </div>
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
