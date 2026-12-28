// 自动生成。请修改 src/common/template-schema.ts 并运行 node tools/template/check.cjs --generate。
// 几何量为 mm，字号、字距和行高为 pt。范围和跨字段约束请使用配套校验器。
export type TemplatePen = { width: number; style: 'solid' | 'dotted' | 'dashed' | 'double'; color: string };
export type TemplateStyle = {
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  weight?: 'bold' | 'normal' | 'lighter' | 'bolder' | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
  fontStyle?: 'normal' | 'italic' | 'oblique';
  textDecoration?: 'none' | 'underline' | 'line-through';
  color?: string;
  backgroundColor?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  letterSpacing?: number;
  wrap?: 'wrap' | 'nowrap' | 'clip' | 'ellipsis';
  indent?: number;
  trimLeft?: boolean;
  edges?: {
    left?: TemplatePen | null;
    top?: TemplatePen | null;
    right?: TemplatePen | null;
    bottom?: TemplatePen | null;
    vertical?: TemplatePen | null;
    horizontal?: TemplatePen | null;
    header?: TemplatePen | null;
  };
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: 'none' | 'solid' | 'dashed' | 'dotted' | 'double';
  borderRadius?: number;
  borderLeft?: boolean;
  borderTop?: boolean;
  borderRight?: boolean;
  borderBottom?: boolean;
  paddingLeft?: number;
  paddingRight?: number;
  paddingTop?: number;
  paddingBottom?: number;
};
export type TemplateHeaderStyle = {
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  weight?: 'bold' | 'normal' | 'lighter' | 'bolder' | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
  fontStyle?: 'normal' | 'italic' | 'oblique';
  color?: string;
  backgroundColor?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  verticalAlign?: 'top' | 'middle' | 'bottom';
};
export type TemplateAtom =
  | string
  | {
      field: string;
      date?: string;
      dateScript?: string;
      decimals?: number;
      boolean?: [string, string];
      start?: number;
      length?: number;
      padStart?: number;
      required?: boolean;
    }
  | {
      system: 'printPage' | 'printUserName' | 'systemPrintedBy' | 'systemPrintedAt' | 'pageNo' | 'pageCount';
      date?: string;
      dateScript?: string;
      decimals?: number;
      boolean?: [string, string];
      start?: number;
      length?: number;
      padStart?: number;
      required?: boolean;
    }
  | { var: string };
export type TemplateValue = TemplateAtom | Array<TemplateAtom>;
export type TemplateColumn = {
  label?: string;
  field?: string;
  autoLabel?: string;
  type?: 'text' | 'sequence' | 'image' | 'qr' | 'dataMatrix' | 'barcode';
  width?: number;
  height?: number;
  visible?: boolean;
  fixed?: boolean;
  rowspan?: number;
  colspan?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
  headerAlign?: 'left' | 'center' | 'right' | 'justify';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  sort?: 'asc' | 'desc';
  date?: string;
  dateScript?: string;
  decimals?: number;
  boolean?: [string, string];
  start?: number;
  length?: number;
  padStart?: number;
  required?: boolean;
  format?:
    | 'CODE128'
    | 'CODE128A'
    | 'CODE128B'
    | 'CODE128C'
    | 'CODE39'
    | 'CODE93'
    | 'CODE93FullASCII'
    | 'EAN13'
    | 'EAN8'
    | 'EAN5'
    | 'EAN2'
    | 'UPC'
    | 'UPCE'
    | 'ITF'
    | 'ITF14'
    | 'MSI'
    | 'MSI10'
    | 'MSI11'
    | 'MSI1010'
    | 'MSI1110'
    | 'pharmacode'
    | 'codabar'
    | 'Codabar';
  level?: 'L' | 'M' | 'Q' | 'H';
  showTitle?: boolean;
  formatter?: string;
  styler?: string;
  summary?: {
    type: 'count' | 'sum' | 'avg' | 'min' | 'max' | 'text';
    text?: string;
    align?: 'left' | 'center' | 'right' | 'justify';
    decimals?: number;
    showTitle?: boolean;
    colspan?: number;
  };
  case?: 'upper' | 'lower';
};
export type TemplateElement =
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'text' | 'customText' | 'longText' | 'html';
      title?: string;
      value?: TemplateValue;
      showTitle?: boolean;
      sample?: string | number | boolean;
      required?: boolean;
      restoreField?: string;
      formatter?: string;
      styler?: string;
      case?: 'upper' | 'lower';
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'image';
      title?: string;
      value?: TemplateValue;
      showTitle?: boolean;
      sample?: string;
      required?: boolean;
      restoreField?: string;
      formatter?: string;
      styler?: string;
      fit?: 'contain' | 'cover' | 'fill' | 'none' | 'scale-down';
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'qr';
      title?: string;
      value?: TemplateValue;
      showTitle?: boolean;
      sample?: string | number | boolean;
      required?: boolean;
      restoreField?: string;
      formatter?: string;
      styler?: string;
      size?: number;
      level?: 'L' | 'M' | 'Q' | 'H';
      quietZone?: number;
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'dataMatrix';
      title?: string;
      value?: TemplateValue;
      showTitle?: boolean;
      sample?: string | number | boolean;
      required?: boolean;
      restoreField?: string;
      formatter?: string;
      styler?: string;
      size?: number;
      quietZone?: number;
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'barcode';
      title?: string;
      value?: TemplateValue;
      showTitle?: boolean;
      sample?: string | number | boolean;
      required?: boolean;
      restoreField?: string;
      formatter?: string;
      styler?: string;
      format?:
        | 'CODE128'
        | 'CODE128A'
        | 'CODE128B'
        | 'CODE128C'
        | 'CODE39'
        | 'CODE93'
        | 'CODE93FullASCII'
        | 'EAN13'
        | 'EAN8'
        | 'EAN5'
        | 'EAN2'
        | 'UPC'
        | 'UPCE'
        | 'ITF'
        | 'ITF14'
        | 'MSI'
        | 'MSI10'
        | 'MSI11'
        | 'MSI1010'
        | 'MSI1110'
        | 'pharmacode'
        | 'codabar'
        | 'Codabar';
      textMode?: 'svg' | 'text';
      autoWidth?: boolean;
      moduleWidth?: number;
      barColor?: string;
      quietZone?: number;
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'line';
      formatter?: string;
      styler?: string;
      x2: number;
      y2: number;
      strokeWidth?: number;
      color?: string;
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'rect' | 'oval' | 'hline' | 'vline';
      formatter?: string;
      styler?: string;
    }
  | {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotate?: number;
      zIndex?: number;
      style?: TemplateStyle;
      fixed?: boolean;
      lockRatio?: boolean;
      linkPosition?: boolean;
      axis?: 'x' | 'y';
      breakBefore?: boolean;
      showOn?: 'all' | 'none' | 'first' | 'last' | 'odd' | 'even';
      hideOn?: 'first' | 'last' | 'odd' | 'even';
      region?: 'header' | 'footer' | 'body';
      gap?: number;
      type: 'table' | 'emptyTable';
      title?: string;
      rows?: string;
      required?: boolean;
      columns: Array<TemplateColumn> | Array<Array<TemplateColumn>>;
      sample?: string | Array<Record<string, unknown>>;
      headerStyle?: TemplateHeaderStyle;
      rowHeight?: number;
      headerHeight?: number;
      repeatHeader?: true | false | 'first';
      subtotal?: boolean;
      totals?: boolean;
      fill?: boolean;
      maxRows?: number;
      groupBy?: Array<string>;
      lanes?: number;
      laneGap?: number;
      direction?: 'horizontal' | 'vertical';
      mergeDuplicates?: boolean;
      continuousSequence?: boolean;
      formatter?: string;
      styler?: string;
    };
export type TemplateWatermark = {
  content?: string;
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  timestamp?: boolean;
  format?: string;
  width?: number;
  height?: number;
  rotate?: number;
  zIndex?: number;
};
export type TemplateBand = { height: number; elements: Array<TemplateElement> };
export type TemplatePage =
  | {
      width: number;
      height: number;
      name?: string;
      offset?: { x?: number; y?: number };
      paperSize?: string;
      pageNumber?: { enabled?: boolean; continuous?: boolean; x?: number; y?: number; format?: string };
      textStyle?: TemplateStyle;
      watermark?: TemplateWatermark;
      orientation?: 'portrait' | 'landscape';
      rotate?: number;
      padTo?: 'odd' | 'even';
      guides?: boolean;
      paginate?: boolean;
      footerLimits?: { first?: number; odd?: number; even?: number; last?: number };
      elements: Array<TemplateElement>;
      headerEnd?: number;
      footerStart?: number;
      layout?: { direction: 'row' | 'column'; rowGap?: number; columnGap?: number };
    }
  | {
      width: number;
      height: number;
      name?: string;
      offset?: { x?: number; y?: number };
      paperSize?: string;
      pageNumber?: { enabled?: boolean; continuous?: boolean; x?: number; y?: number; format?: string };
      textStyle?: TemplateStyle;
      watermark?: TemplateWatermark;
      orientation?: 'portrait' | 'landscape';
      rotate?: number;
      padTo?: 'odd' | 'even';
      guides?: boolean;
      paginate?: boolean;
      footerLimits?: { first?: number; odd?: number; even?: number; last?: number };
      margin?: number;
      header?: TemplateBand;
      body: Array<TemplateElement>;
      footer?: TemplateBand;
    };
export type TemplateV1 = { schemaVersion: 1; variables?: Record<string, TemplateValue>; pages: Array<TemplatePage> };
