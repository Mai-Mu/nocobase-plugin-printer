# 打印模板 JSON V1

[设计器操作](designer.md) · [JSON Schema](template-v1.schema.json) · [TypeScript 类型](template-v1.d.ts) · [可导入示例](examples/) · [文件输出](export.md) · [切换与回退](operations.md#从旧版升级)

本协议描述一份版式。设计器导入、保存、版本发布、网页排版、文件导出和图片识别后的草稿共用同一份定义。根对象必须带数字 `schemaVersion: 1`。历史库存保留，插件只执行 V1。发布版本号、并发版本号和纸张拼版版本号各有独立含义。

## 快速试印

按模板类别新建，载入下表的模板文件，把配套数据粘贴到样例编辑框。示例均为演示值。正式使用前请确认绑定、实际字体和走纸尺寸。

| 示例 | 模板 | 试印数据 | 检查点 |
| --- | --- | --- | --- |
| 5 × 5 mm 微型码 | [MICRO_5X5](examples/MICRO_5X5.json) | [5 条短码](examples/MICRO_5X5.data.json) | [35 × 5 mm 五列纸](examples/MICRO_5X5.layout.json)，静区和位置 |
| 50 × 50 mm 装箱标签 | [BOX_PRINT](examples/BOX_PRINT.json) | [箱号与张号](examples/BOX_PRINT.data.json) | 中文、线、场景张号与二维码 |
| 100 × 70 mm 交货标签 | [DELIVERY_LABEL](examples/DELIVERY_LABEL.json) | [交货数据](examples/DELIVERY_LABEL.data.json) | 周码、箱码、补零、条形码与二维码 |
| A4 送货单 | [DELIVERY_NOTE](examples/DELIVERY_NOTE.json) | [52 条明细](examples/DELIVERY_NOTE.data.json) | 页眉、表头、跨页、末尾签字与页码 |

最小可打印示例使用 `{"sku":{"code":"BOX-01"}}`。下方完整模板给同一标识添加固定前缀，文本和二维码复用该标识。

```json
{
  "schemaVersion": 1,
  "variables": { "box": ["WH-", { "field": "sku.code", "required": true }] },
  "pages": [{
    "width": 50, "height": 30,
    "elements": [
      { "id": "code", "type": "qr", "x": 2, "y": 3, "size": 24, "value": { "var": "box" } },
      { "id": "name", "type": "text", "x": 27, "y": 10, "width": 22, "height": 10,
        "value": { "var": "box" }, "style": { "fontSize": 8, "verticalAlign": "middle" } }
    ]
  }]
}
```

### 数据边界

| 输入 | 内容与用途 |
| --- | --- |
| 模板 | `schemaVersion`、可选的 `variables`、`pages`。按 JSON 对象存储，禁止再嵌套字符串或整条模板记录 |
| 模板管理 | 名称、编码、类别 `LABEL` / `DOCUMENT`、打印类型、启停、业务规则、优先级、额外取数字段、草稿与发布历史由工作台管理 |
| 实际数据 | 一条记录是一个对象。批量输入使用对象数组。表格的明细字段是对象数组。设计器样例与业务记录分开 |
| 拼版 | 可选的 `layoutVersion: 2` 单独保存，记录物理纸张和打印机偏移，可随批次快照保存 |
| 模板与成品 | 模板不保存分页结果、DOM、运行时缓存、试印上下文或打印机地址。历史补打使用原批次的 V1 模板、业务数据与拼版。含当前时间或随机函数的版式重排时结果可能改变 |

### 单位和命名

- 纸张、坐标、宽高、页眉页脚、间距、内边距、边线、圆角、缩进、码元宽度和水印平铺尺寸为毫米。字号 `fontSize`、行高 `lineHeight`、字距 `letterSpacing` 为 pt。角度为度，静区 `quietZone` 为码元个数。数值不要附带单位。
- 左上角是原点，向右和向下为正。设计器沿用已有位置和字号输入习惯。在编辑模型边界转换 `1 mm = 72 / 25.4 pt`。保存几何量保留到小数点后 8 位，规范化时可补入默认值。
- `id` 在整份模板唯一。元素标识和变量名以 ASCII 字母或下划线开头，后续允许字母、数字、下划线和短横线，最多 96 个字符。复制生成新标识，移动和调整尺寸保留标识。
- 字段路径最长 512 字符，使用点号访问对象，不含空白、空段，分段不能以 `$` 开头。禁止使用 `constructor`、`prototype` 或 `__proto__` 作为路径段。数组用明细表展开。
- 结构校验拒绝未知属性、非法枚举、非有限数和错误的 JSON 类型。`false` 和数字 `0` 有实际语义。省略可选项表示使用该类型默认值。

## 画板与分页

`pages` 为有序数组，至少 1 个画板。标签按画板分别拼版。单据按业务记录依次输出整套画板。模板允许有空白草稿，发布时每个画板都要有元素。单个画板只能选定以下一种布局。

### 固定坐标

`elements` 按图层顺序列出所有元素，`x`、`y` 默认 0。适合标签、固定套打、表格和文字叠加的单据。尺寸是占位框，超出纸面可能被裁切。单据中，表格和长文本可按实际高度推移其设计底边之后的内容。同行或刻意重叠的元素维持原有相对位置。

| 配置 | 规则 |
| --- | --- |
| `headerEnd`、`footerStart` | 以纸面顶边为基准的两条分区线，要求 `0 ≤ headerEnd < footerStart ≤ height`。页眉区从顶部到第一条线，页脚区从第二条线到底边 |
| `guides` | 画布显示分区线。默认单据开启，标签关闭。默认单据页眉为 90 pt 和纸高 1/8 的较小值，页脚为 64 pt 和纸高 1/8 的较小值。无须预留时可显式设 `headerEnd: 0` 和 `footerStart` 等于纸高 |
| `region` | 元素可明确指定 `header`、`body` 或 `footer`。默认分区按元素顶边判定。固定页眉、页脚重复显示。正文中的静态元素设置显示条件时可作为每页固定内容，显式指定 `body` 则只占正文中的一处 |
| `layout` | 选配自动排列。`direction: "row"` 从左到右自动折行，`columnGap` 和 `rowGap` 指定间距。`direction: "column"` 从上到下排列，保留各元素横坐标，使用 `rowGap` 分隔。此配置与外层标签拼版独立 |

### 流式单据

`body` 保存有序正文块。页眉和页脚为可选的 `{ "height": 数值, "elements": [...] }`。`margin` 是四周留白，默认 0。页眉从上边距开始，页脚从下边距往上保留。页眉、页脚元素坐标相对各自区域左上角。

正文从页眉后开始，`x` 相对左边距，`gap` 是相对上一块底部的留白。省略 `gap` 时可读取 `y` 作为前置留白，保存后统一使用 `gap`。正文宽度默认占满除边距外的纸宽。表格默认设计高度 15 mm，其他元素 7 mm。表格按实际行高占位，长文本按实际内容扩展。签字放在正文最后可只输出一次。需要每页相同位置的内容放在页眉或页脚。

```json
{
  "schemaVersion": 1,
  "pages": [{
    "width": 210, "height": 297, "margin": 10,
    "header": { "height": 12, "elements": [
      { "id": "title", "type": "text", "width": 190, "height": 9, "value": "发货单", "style": { "align": "center", "fontSize": 16 } }
    ]},
    "body": [
      { "id": "items", "type": "table", "rows": "items", "subtotal": true,
        "columns": [
          { "type": "sequence", "label": "序号", "width": 20 },
          { "field": "sku.name", "label": "名称", "width": 120 },
          { "field": "quantity", "label": "数量", "width": 50, "align": "right",
            "summary": { "type": "sum", "decimals": 2 } }
        ]
      },
      { "id": "sign", "type": "text", "gap": 6, "value": "收货人签字 ____________________" }
    ],
    "footer": { "height": 10, "elements": [
      { "id": "page", "type": "text", "width": 190, "height": 8, "style": { "align": "center" },
        "value": [{ "system": "pageNo" }, " / ", { "system": "pageCount" }] }
    ]}
  }]
}
```

### 两种布局的公共参数

| 属性 | 说明 |
| --- | --- |
| `width`、`height` | 正数，决定实际纸面尺寸。A4 横向为 297 × 210。`name`、`paperSize` 和 `orientation`（`portrait` / `landscape`）用于识别纸型，调整横纵向时同步更改宽高 |
| `offset` | `{ "x": 0.5, "y": -0.3 }` 向右、向上补偿。与拼版偏移叠加，原始位置不变 |
| `rotate` | 整页旋转角度。角度不会自动互换纸面宽高，请预留旋转后的边界 |
| `textStyle` | 该画板的元素默认样式，元素 `style` 可覆盖。见下文样式表 |
| `paginate` | 单据默认自动分页。`false` 停用自动换页，标签固定单页。明确要求多页却只允许一页时会报错 |
| `footerLimits` | 按 `first`、`odd`、`even`、`last` 指定正文的下边界，均为从顶边算起的绝对位置。末页优先，其次首页，再按奇偶页，未指定时使用通用边界。末页高度影响总页数时会重新排版 |
| `padTo` | `odd` 或 `even`，单据画板末尾按需增加一页使总页数符合奇偶。重复页眉、页脚、页码和水印仍参与新增页 |
| `pageNumber` | `enabled`、`continuous`、`x`、`y`、`format`。坐标式单据默认开启，流式单据和标签默认关闭。自动定位在右下角。显式 0 坐标有效。格式可含 ${paperNo} 和 ${paperCount} 各一次，默认 `${paperNo}-${paperCount}` |
| `watermark` | `content`、`color`、`fontFamily`、`fontSize`、`rotate`、`zIndex`、`width`、`height`、`timestamp`、`format`。默认 60 × 32 mm 平铺，12 pt，旋转 -28°。时间格式使用 `YYYY-MM-DD HH:mm:ss`，还可用 `hh` 表示 12 小时制。每轴最多 64 格 |

多画板单据中，后续画板的 `pageNumber.continuous: true` 连接前一画板，按实际输出页数累计。页码隐藏的画板仍占页数。下一条记录重新编号。设计器试印单画板时只计算当前画板。内置页码和 `system` 物理计数可以同时使用，注意避免在相同位置重复输出。

## 取值、变量与字段

`value` 允许单个片段或 1 至 1024 个片段的数组。按顺序转为文本拼接，固定分隔符直接写成字符串。顶层 `variables` 用名字指向同样的取值结构，可在所有画板重复引用。单次记录和画板内复用变量结果，表格列按当前明细行独立取值。

| 写法 | 含义 |
| --- | --- |
| `"成品检验"` | 固定文本 |
| `{"field":"sku.code"}` | 记录的点号路径 |
| `{"var":"box"}` | 复用模板变量 |
| `{"system":"printPage"}` | 场景按张展开时的张号。普通样例可以直接提供同名值 |
| `{"system":"systemPrintedAt","date":"yyyyMMdd"}` | 正式打印上下文的时间 |
| `{"system":"systemPrintedBy"}`、`{"system":"printUserName"}` | 打印人。使用正式打印上下文提供的名称 |
| `[{"system":"pageNo"}," / ",{"system":"pageCount"}]` | 分页完成后填入的物理页码和总页数，只能用于无格式化或样式脚本的 `text`、`customText`、`html`。不能用作码值或再次截取、转换 |

### 转换与校验

字段与非物理计数的系统片段可带格式设置。表格列可使用相同的转换。先格式化，再截取，再补零。

| 属性 | 行为 |
| --- | --- |
| `date` | 日期格式，默认 `yyyy-MM-dd`。支持 `yyyy yy y MM M dd d HH H mm m ss s E e ww w q` 和工厂编码 `N X x n P p v`。周一为 1。含 `w` 的格式使用 ISO 周所属年。纯日期按本地日历，带时区的时刻按执行环境时区 |
| `dateScript` | 可选同步函数，接收 `value, parts`，存在时优先于日期模式。返回文本或数字。详细日历字段见[日期格式](designer.md) |
| `decimals` | 十进制定点保留 0 至 12 位。无效数值报错 |
| `boolean` | 两个字符串，分别表示真和假。`true`、`1`、`"true"`、`"1"` 为真，其他输入为假。映射允许空串和冒号 |
| `start`、`length` | 从 0 开始按 Unicode 码点截取。允许负起点，`-3` 表示倒数第三个。长度为正整数，省略取到末尾 |
| `padStart` | 以 0 左补到指定长度，不截短。长度与起始位置绝对值最多 65536 |
| `required` | 元素的必填标记传给其字段，片段可显式覆盖。表格自身标记约束明细数组，列的标记约束明细字段。发布后业务入口按提取结果检查 |

日期、数字和布尔转换三选一。同一片段可同时指定日期模式和日期函数。变量引用不得缺失或成环，最大嵌套 32 层，单个展开结果最多 8192 段、8 Mi 个字符串单元。只提取实际引用的变量、可见表格列和额外取数字段。物理页码不查业务表。函数读取的其他字段需在工作台显式登记。

## 元素

| 通用项 | 行为 |
| --- | --- |
| `id`、`type` | 必填。标识在整个模板唯一 |
| `x y width height` | 固定元素及页眉页脚需要正宽高，矩阵码可以改用 `size`，端点线使用 `x2 y2`。正文尺寸可省略 |
| `rotate zIndex` | 元素在框中心旋转，层级相同时按声明顺序绘制 |
| `fixed lockRatio linkPosition axis` | 设计器的位置锁定、宽高联动、坐标联动和拖动方向限制。`axis` 取 `x` 或 `y`，省略允许两轴。固定位置与页眉重复是不同设置 |
| `breakBefore` | 在非空的单据正文页强制另起一页。首项不会额外产生空白首页 |
| `showOn hideOn` | 显示可选 `all none first last odd even`，隐藏可选 `first last odd even`。隐藏优先。`none` 会跳过排版。对分页后的正文使用条件会隐藏该页内容，有条件重复的元素宜放在页眉或页脚 |
| `title showTitle sample required restoreField` | 内容元素标题、显示标题或码文、测试值、必填以及编辑器退出拼接时恢复的字段。`restoreField` 不参与取数。固定文字直接使用 `value`。绑定文本默认显示非空标题和全角冒号，码图默认隐藏码文 |
| `formatter styler` | 可选同步脚本，见下文。画布不执行脚本 |

### 文字、图形与图片

- `text`、`customText` 支持固定文本、单字段、拼接与变量。`longText` 在单据正文中按真实字体和行高拆页。`html` 的内容按纯文本输出，尖括号和特殊字符原样保留。`case` 可设 `upper` 或 `lower`。
- `image` 只接受嵌入的 `data:image/...;base64,...` 位图，支持 PNG、JPEG、GIF、WebP 和 BMP。`fit` 默认为 `fill`，还可用 `contain`、`cover`、`none` 或 `scale-down`。绑定图片的 `sample` 用于空样例试印。业务绑定无值时留空。
- `rect`、`oval`、`hline`、`vline` 通过框和边线定义。`line` 使用起点 `x y` 与终点 `x2 y2`，只允许向右水平线或向下垂直线。可指定 `strokeWidth` 和 `color`，默认线宽 0.25 mm。编辑器保存时可规范化为 `hline` 或 `vline`。

### 二维码与一维码

`qr` 和 `dataMatrix` 可以使用正方形 `size`，也可提供宽高。两种写法互斥。图案按可用区域的短边等比居中。QR 的 `level` 取 `L M Q H`，默认 M。显示码文时预留文字高度。

独立 QR 的 `quietZone` 默认 0，图案铺满可用的正方形。Data Matrix 默认 1。两者均允许 0 至 32，表示指定尺寸内每侧留白的码元数。周围有文字或边线时可增大静区并试印扫码。表格列中的 QR 保留 4 个码元的静区。

设计器中的二维码组件默认锁定 1∶1，设 `lockRatio: false` 可独立调整宽高。既有矩形码框打开时保留原尺寸，锁定后修改任意一边时另一边与之相等。

`barcode` 的 `format` 默认为 CODE128，表格一维码列默认为 CODE128A。支持 CODE128、CODE128A、CODE128B、CODE128C、CODE39、CODE93、CODE93FullASCII、EAN13、EAN8、EAN5、EAN2、UPC、UPCE、ITF、ITF14、MSI、MSI10、MSI11、MSI1010、MSI1110、pharmacode、codabar。`Codabar` 也可识别。

- `barColor` 指定条纹颜色。`quietZone` 左右各默认 10 个码元，允许 0 至 64。
- 省略 `moduleWidth` 或填 0 时按框宽缩放。设置正值时使用实际码元宽度。`autoWidth` 允许根据固有码宽扩大画面，需留足相邻空间。
- `textMode` 可用 `text` 或 `svg`。开启 `showTitle` 后，前者独立输出原码文，后者按编码分段在 SVG 中绘制数字和校验位。
- 空码值、非法码制输入、码图可用高度不足会报错。请用工位实际纸张、分辨率、扫描距离和码值长度验收。

## 样式与边线

`style` 用于元素，画板 `textStyle` 提供缺省值。可用属性以[结构文件](template-v1.schema.json)为准。不同组件只使用与之相关的属性。

| 用途 | 属性与约定 |
| --- | --- |
| 字体 | `fontFamily`、`fontSize`、`lineHeight`、`letterSpacing`、`weight`、`fontStyle`、`textDecoration`。字号默认 9 pt。粗细取 100 到 900 的整百数值或 `normal bold lighter bolder`。倾斜支持 `normal italic oblique`，修饰支持 `none underline line-through` |
| 颜色 | `color backgroundColor borderColor` 接受十六进制、颜色名或数字型 rgb、rgba、hsl、hsla。打印机和浏览器需安装对应字体 |
| 文字 | `align` 取 `left center right justify`。`verticalAlign` 取 `top middle bottom`。`wrap` 取 `wrap nowrap clip ellipsis`。`indent` 首行缩进，`trimLeft` 清除行首空格和制表符 |
| 内边距 | `paddingLeft paddingRight paddingTop paddingBottom`。码图在扣除内边距和边线后计算净尺寸。表格将内边距应用在单元格上 |
| 通用边框 | `borderStyle borderWidth borderRadius` 和四个布尔开关 `borderLeft borderRight borderTop borderBottom`。边线类型支持 `solid dashed dotted double`，`none` 关闭默认线。图形和表格自带默认边线 |
| 逐边设置 | `edges` 的 `left right top bottom` 控制外边。表格还有 `horizontal vertical header` 三种内线。每条边为 `{"width":0.25,"style":"solid","color":"#000"}` 或 `null`，后者明确移除此线。逐边设置覆盖通用设置 |

## 表格与单据

`table` 和 `emptyTable` 共用表格逻辑。`rows` 指向明细数组，列字段相对每条明细。示例 `rows: "items"` 和列 `field: "sku.code"` 产生业务依赖 `items.sku.code`。`sample` 可为对象数组或保存数组的文本。绑定了明细字段的业务数据为空时不会混入测试行。无动态绑定时可用静态行。空表不输出虚假汇总。

| 选项 | 规则 |
| --- | --- |
| `columns` | 一维列数组，或按表头行组成的二维列数组。跨行用 `rowspan`，跨列用 `colspan`。最底层每格对应一列数据。各行覆盖范围必须一致，不能跨出表头、重叠或缺格。每行最多 512 列，最多 64 行表头。至少有一列可见 |
| `headerStyle` | 表头可覆盖 `fontFamily fontSize lineHeight weight fontStyle color backgroundColor align verticalAlign`，默认加粗，底色为 `#e8e8e8` |
| `rowHeight headerHeight` | 表体和表头最小行高，默认 18 pt 对应的毫米数。内容换行和码图可能撑高行 |
| `repeatHeader` | `true` 或省略时每页重复，`"first"` 只显示在有首条明细的表格首页，`false` 隐藏 |
| `groupBy` | 有序的可见字段名数组。按列最终显示值组合分组，组的出现次序由排序后的首条明细决定 |
| `mergeDuplicates`、`continuousSequence` | 前者合并同页同栏同组相邻的分组单元格，保留全部明细。后者控制序号跨组连续，默认按组重置 |
| `lanes laneGap direction` | 1 至 64 个等宽栏，栏间距不得占满表格。`vertical` 先向下，`horizontal` 先向右。默认单栏向下 |
| `maxRows fill` | 每栏最多行数 1 至 65536。省略时按高度测量。`fill` 只在可分页的末页补空行，补行不参与汇总 |
| `subtotal totals` | `subtotal: true` 开启每页小计，同页多栏合并计算一次。默认末页显示整表合计，`totals: false` 可关闭。需要给相应列配置 `summary` |

### 列

- `label field type width height` 分别是列标题、明细路径、类型、列宽和码图或图片高度。列宽先换算为 pt，再按所有可见底层列的比例分配可用栏宽。缺省权重为 100 pt。`autoLabel` 记录自动生成的标题。`visible: false` 隐藏列，`fixed` 保存编辑配置。
- `type` 支持 `text sequence image qr dataMatrix barcode`。序号从 1 开始。`format` 选择条码制式，`level` 选择 QR 容错。`showTitle` 决定是否显示码文。`align headerAlign verticalAlign` 分别覆盖表体、表头、表体垂直对齐。列的 `case` 可以统一大小写。
- `sort` 取 `asc` 或 `desc`。一次最多一个可见列排序。顺序为整表函数、原始字段稳定排序、单元格计算、分组与序号、分页和汇总。空值排最后。列函数的 `index` 从 0 开始，对应排序后的行，分栏和合并不会改变定位。
- `summary.type` 为 `sum avg min max count text` 之一。`text` 设置固定文本，`align` 控制汇总对齐，`decimals` 为 0 至 6 位，`showTitle` 控制首列标题，`colspan` 用于汇总行跨列。求和等计算使用整表函数结果中的原始数值和十进制运算，忽略空值，计数按真实记录行数。
- 引擎同时测量表头、候选行与汇总。当前页放不下时整行转到下一页。完整正文也容不下时返回行号，避免截断或死循环。重复区的表格不可依赖跨页，数据量大的明细请放入正文。

## 同步函数

脚本是可选字符串。优先使用声明式取值。可写函数、表达式或含 `return` 的函数体。QuickJS 虚拟机按需加载，输入通过 JSON 复制。单次调用限制为 100 ms、16 MiB 内存和 512 KiB 栈。每个脚本最多 65536 字符。只能同步返回可序列化结果，无法直接操作宿主页面。

| 位置 | 参数顺序 | 返回 |
| --- | --- | --- |
| 文字、码、表格 `formatter` | `title, value, options, templateData, target` | 显示值，整表函数须返回对象数组 |
| 图片和 `html` 的 `formatter` | `value, options, templateData` | 位图数据地址或纯文本 |
| 元素 `styler` | `value, options, target, templateData` | 样式对象，输入是元素格式化函数之前的取值 |
| 列 `formatter` 与 `styler` | `value, row, index, display, target` | 格式化函数返回显示值。样式函数接收该显示值并返回样式 |
| `dateScript` | `value, parts` | 文本或数字。`parts` 包含 `year month day hour minute second weekday week weekYear dayOfYear`，解析失败时为 `null` |

`options` 是运行期的 pt 属性副本，编辑器提供函数参数提示。样式支持 `color backgroundColor fontFamily fontSize fontWeight fontStyle letterSpacing lineHeight textAlign textDecoration borderWidth borderStyle borderColor borderRadius`，也可用 `target.css` 设置允许的属性。长度可用数值、pt 或 px。`target` 只承接样式，模板不持有 DOM 引用。

## 校验、保存与接入

### 离线检查

将插件解压，在包含 `package.json` 的插件根目录运行以下命令。已构建的安装包只需要 Node.js 18 或以上，无需浏览器、数据库或安装开发依赖。输出每个模板的画板数、元素数、取数字段和必填字段。失败时打印错误原因和路径并以非零状态退出。校验不运行模板脚本，也不出纸。

```sh
node tools/template/check.cjs
node tools/template/check.cjs docs/examples/BOX_PRINT.json docs/examples/DELIVERY_NOTE.json
```

省略文件名时同时验证四套内置模板与本文的两个完整样例。配套的 `*.data.json` 和 `*.layout.json` 由各自的数据或拼版入口接收。集成时可使用 [TemplateV1 类型](template-v1.d.ts)。类型检查覆盖结构，数字范围和语义关系由运行时校验。

### 离线试排

在解压的插件根目录运行 `node tools/template/preview.cjs preview.html`，选择尚不存在的输出文件名。生成的 HTML 可单独复制，在 Chrome 或 Edge 中双击打开。源码目录须先完成插件构建，生成器会直接读取本次构建的 `dist/server/renderer/page.js`。

1. 选择交货、装箱、五列微标或 A4 送货单。试排自定义版式时先选对应的标签或单据类型。单标签不需要拼版时，将拼版页签设为 `null`。
2. 分别粘贴或打开模板、数据及拼版 JSON，按 Ctrl + Enter 或 Command + Enter 重新排版。翻页检查内容，使用下载按钮保存各页签。刷新或关闭页面将丢弃未保存的修改。
3. 试排文件内置样例与渲染代码。请使用脱敏数据。该工具不访问业务表，不执行发布、权限校验或计次。系统打印对话框可另存 PDF。实际出纸时先用 100% 比例核对尺寸和静区，关闭浏览器页眉页脚。

### 接入步骤

1. 使用 [Draft 7 Schema](template-v1.schema.json) 检查根结构、枚举和属性类型。正式保存仍由共享的 [validateTemplate](../src/common/template-protocol.ts) 检查元素标识、变量依赖、区域、尺寸、页码与列约束。报错带路径或元素标识。
2. 在工作台粘贴**模板对象**并另填样例数据。设计画布只取首条记录，每栏显示一条样例，不执行自定义脚本。试印使用完整脚本、字体和实际尺寸。手写简称重开后可能变为等价的规范形式。
3. 发布前复核字段映射、必填、拼版和当前打印类型。`layoutVersion: 2` 的 `x y` 为列数和行数，`width height` 为整纸尺寸，`leftMargin horizontalGap` 指定首列定位和列距，`offsetX offsetY` 为走纸补偿，`enabled` 控制是否拼版。启用后每个标签画板都须放得下。
4. 文件接口试印使用 `kind: "trial"`、单画板 `template`、`category`、`data` 和输出选项。正式业务与场景仍按编码、ID 或数据调用，不需要传设计器内部对象。参见[导出接口](export.md)与[调用场景](scenes.md)。
5. 文件导出比模板结构有额外资源限制。每模板至多 32 个画板，每画板至多 500 个元素，边长至多 1500 mm。记录、份数和画板乘积合计至多 1000，成品至多 1000 页。单个任务输入 12 MiB、产出 32 MiB。分辨率、像素和超时限制见[导出边界](export.md#运行条件和边界)。

V1 不解释旧 JSON、未知扩展或运行时缓存。新增协议字段时同时修改通用结构、语义、读写映射、渲染和测试。跨版本变更需显式区分 `schemaVersion`，避免修改原库存的解释方式。
