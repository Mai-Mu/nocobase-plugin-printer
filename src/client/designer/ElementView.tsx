import { cellBorders, cellStyle, defaultElementFont, effectiveEdges, outerBorders } from '../engine/paper-style';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { theme } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import { pageStyle } from '../../common/design-model';
import type { CanvasSample } from '../engine/template';
import { tablePaginator } from '../engine/table-pages';
import { paintCode, codeArea } from '../engine/code-view';
import { useT } from '../locale';
import { designText } from '../engine/text-derive';
import type { MatrixGraphic } from '../engine/matrix-derive';
import { codeCaptionHeight } from '../engine/matrix-view';
import { Item, kindOf, names } from './designer-derive';

// 工具栏跟随用户主题，纸张与油墨始终按浅色纸面呈现。
export const paperTokens = theme.getDesignToken();

function TableSample({ sample, width }: { sample: CanvasSample; width: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const holder = ref.current,
      table = sample.table;
    try {
      const definition = {
        ...table,
        options: { ...table.options, width, autoCompletion: false, maxRows: 1, tableFooterRepeat: 'no' },
        tableData: { ...table.tableData, subtotal: false },
      };
      const view = tablePaginator(definition, sample.rows, holder, t)(Infinity, false);
      holder.replaceChildren(view.node);
    } catch (error) {
      holder.textContent = error.message;
    }
  }, [sample, width, t]);
  return <div ref={ref} style={{ width: '100%', height: '100%', overflow: 'hidden' }} />;
}

function CodeView({ value, kind, options: o }: { value: string; kind: string; options: Item['options'] }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    try {
      paintCode(node, kind, value, codeArea(o, kind), t);
    } catch {
      node.textContent = value;
    }
  }, [value, kind, o, t]);
  return (
    <div
      ref={ref}
      style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}
    />
  );
}

function DataMatrix({ value, color, quiet }: { value: string; color: string; quiet?: number }) {
  const t = useT();
  const [graphic, setGraphic] = useState<MatrixGraphic | null>();
  useEffect(() => {
    let active = true;
    import('../engine/matrix-derive')
      .then(({ encodeMatrix }) => {
        if (active) setGraphic(encodeMatrix(value, t, quiet));
      })
      .catch(() => {
        if (active) setGraphic(null);
      });
    return () => {
      active = false;
    };
  }, [value, t, quiet]);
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

// 画布可按首条数据取样，完整分页与脚本执行留给试印。
export const ElementView = React.memo(function ElementView({
  item,
  panelFont,
  defaults,
  sample,
}: {
  sample?: CanvasSample;
  item: Item;
  panelFont?: string;
  defaults?: Record<string, any>;
}) {
  const t = useT();
  const kind = kindOf(item);
  const o = {
    ...pageStyle(defaults),
    ...item.options,
    fontFamily: item.options.fontFamily || defaultElementFont(kind, panelFont),
  } as Item['options'];
  const color = o.color || paperTokens.colorTextBase;
  const table = kind === 'table' || kind === 'emptyTable';
  const edges = effectiveEdges(o, kind);
  const shape = kind === 'rect' || kind === 'oval';
  const code = kind === 'barcode' || kind === 'qrcode';
  const value = sample?.value || String(o.testData ?? (o.field || o.title || '01'));
  const source = sample?.src || o.src;
  const title = String(o.title ?? '');
  const field = o.field;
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
    lineHeight: pt(o.lineHeight || Math.max(9.75, ((o.fontSize || 9) * 13) / 12)),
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
    const line = codeCaptionHeight(o);
    content =
      kind === 'qrcode' && o.qrcodeType === 'datamatrix' ? (
        <>
          <div style={{ flex: 1, minHeight: 0 }}>
            <DataMatrix value={value} color={color} quiet={o.quietZone} />
          </div>
          {line > 0 && <span style={{ lineHeight: pt(line), whiteSpace: 'nowrap', textAlign: 'center' }}>{value}</span>}
        </>
      ) : (
        <CodeView value={value} kind={kind} options={o} />
      );
  } else if (kind === 'image') {
    content = /^data:image\/(?:png|gif|webp|jpeg|bmp);base64,/i.test(source) ? (
      <img
        src={source}
        alt={title}
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: o.fit || 'fill' }}
      />
    ) : (
      <PictureOutlined style={{ margin: 'auto' }} />
    );
  } else if (sample?.table) {
    return <TableSample sample={sample} width={o.width} />;
  } else if (table) {
    const columns = o.columns;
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
          whiteSpace: o.textContentWrap && o.textContentWrap !== 'wrap' ? 'pre' : 'pre-wrap',
          textIndent: pt(o.longTextIndent),
          textOverflow: o.textContentWrap === 'ellipsis' ? 'ellipsis' : 'clip',
          overflow: 'hidden',
        }}
      >
        {sample?.value ??
          (kind === 'html'
            ? String(o.content ?? title)
            : kind === 'longText' && !field && o.dataType !== 'format'
              ? String(o.testData ?? title)
              : designText(field && o.testData == null ? { ...o, testData: '{' + field + '}' } : o, title, field))}
      </span>
    );
  }
  return <div style={visual}>{content}</div>;
});
