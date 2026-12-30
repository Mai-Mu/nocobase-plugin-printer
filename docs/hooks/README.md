# 在业务插件中接入打印 Hook

[接入示例](examples/packingHooks.ts) · [流水表定义](examples/packingPrintEvents.ts) · [TypeScript 接口](../../types/print-hooks.d.ts) · [设计与验收](design.md) · [场景配置](../scenes.md) · [HTTP API](../application-api.md)

业务插件负责建箱、发码和维护业务流水。打印插件负责按权限取数、执行处理器、匹配模板、登记批次和生成输出。**先确定一条记录代表什么，再决定是否拆分。**

| 拿到的记录 | 传入打印的 ID | 前置处理 | 后置处理 |
| --- | --- | --- | --- |
| 一行收料 103 件，最小包装 20 件，只需要纸质标签 | 收料行 ID | 拆成 20、20、20、20、20、3 | 按本次实际选中的明细写流水 |
| 审核时已生成 6 条可扫码标签 | 6 个标签 ID | 可省略，或按原行补充显示字段 | 关联标签 ID 与打印明细 ID |
| 已装箱，1 箱需要 2 份相同标贴 | 箱 ID | 可省略，场景份数填 2 | 每份一个明细 ID，同箱共用来源 ID |
| 从工单选择已生成的序列号 | 工单 ID | 先由场景展开工单，再收到去重的序列号行 | 来源 ID 为序列号 ID，选中哪张就记哪张 |
| 只需要物料、供应商加入业务表 | 原业务 ID | 可省略，复用额外取数字段或声明依赖 | 读取最终明细的 `data` |

## 跑通第一个业务插件

示例只接收按 ID 取数。先在隔离库准备业务表 `packingOrders`，主键为 `id`，整数列 `qty`、`packSize` 和字符串列 `materialCode`、`supplierCode`。示例行取 `id=42, qty=103, packSize=20, materialCode=M01, supplierCode=S12`。希望自动计次时在源表增加整数列 `printCount`。

1. 将 [packingPrintEvents.ts](examples/packingPrintEvents.ts) 放入业务插件的 `src/server/collections/`，按业务插件现有流程注册集合、执行升级并配置读取权限。只向需要查阅的角色开放流水。业务表和打印记录应在同一主库。
2. 将 [packingHooks.ts](examples/packingHooks.ts) 放入业务插件的 `src/server/`。替换源表名、业务字段名、目标流水表和两个编码。只做业务登记时可以单独调用 `registerAfterHook`，同时把示例中的 `labelQty` 改为真实的数量列。
3. 在业务插件的服务端生命周期中注册。打印插件和业务插件要在同一应用启用，每个服务节点均加载一次。下面展示合并到现有插件类的写法。

~~~ts
import { Plugin } from '@nocobase/server';
import type { PrinterHookAPI } from '@orchisky/plugin-printer/types/print-hooks';
import { registerPackingHooks } from './packingHooks';

export default class PackingPlugin extends Plugin {
  private removeHooks?: () => void;

  async load() {
    const printer = this.app.pm.get('@orchisky/plugin-printer') as unknown as PrinterHookAPI;
    if (!printer?.registerBeforeHook || !printer?.registerAfterHook) {
      throw new Error('装箱打印需要启用支持 Hook 的打印插件');
    }
    this.removeHooks = registerPackingHooks(printer);
  }

  async beforeDisable() {
    this.removeHooks?.();
    this.removeHooks = undefined;
  }
}
~~~

4. 在「打印管理 → 打印类型」创建 `PACKING`，选择业务表 `packingOrders`。在「打印扩展」选择前置 `packing.split.v1`、后置 `packing.record.v1`，保存。也可只选其中一个。绑定属于打印类型，影响引用该类型的所有模板、独立按钮和场景。
5. 发布并启用一份该类型的标签模板，文字绑定 `materialCode`、`labelQty`、`cartonIndex`、`cartonCount`。若尾箱需要不同版式，再发布一份优先级更高的模板，适用规则选 `isTail` 等于布尔值 `true`。第一份保留空规则兜底。自动模式逐条匹配，固定模式使用指定模板。
6. 创建场景 `PACKING_LABEL`，按 ID 取数，自动匹配，开启预览，份数填 2，允许 HTML。业务列表按钮绑定这个场景，目标 ID 指向 `packingOrders.id`。也可以直接走下文的 HTTP 调用。
7. 选择示例行。预览应有 12 张，尾箱的第 2 份数量为 3。取消后两张记录表都没有新增。重新预览并「打印当前张」，应得到 1 个批次、1 条明细、1 条业务流水，`splitIndex=6`、`copyIndex=2`。历史补打该明细时追加一条 `reprint` 流水。

### 在设计器里核对尾箱

打印类型的「打印扩展」会列出已选前置的生成字段。设计器中的「选择业务数据」和当前画板试印使用样例数据，不执行服务端处理器。可粘贴下面这份已拆分的尾箱数据检查排版。要核对真实的取数、拆分和模板匹配，请使用业务按钮预览或场景试渲染。

~~~json
{
  "materialCode": "M01",
  "supplierCode": "S12",
  "labelQty": 3,
  "cartonIndex": 6,
  "cartonCount": 6,
  "isTail": true,
  "printPage": 2
}
~~~

### 业务端怎样发起打印

平台内已有按钮优先使用场景配置。自定义前端沿用宿主的 API 客户端与当前登录身份，外部程序使用 [HTTP 请求和返回格式](../application-api.md)。例如向 `POST /api/printerApi:submit` 发送下列 JSON，带上平台登录凭证。测试预览可先改用 `printerApi:render` 并去掉 `requestId`。

~~~json
{
  "sceneCode": "PACKING_LABEL",
  "recordIds": [42],
  "requestId": "packing-42-20261230-01",
  "output": { "format": "html", "encoding": "base64" }
}
~~~

成功回执中的 `data.batchId` 可追溯批次，`data.copies` 是输出份数，`data.files` 交给调用方预览或打印。调用方不再展开份数、不再单独累加打印次数。正式提交成功表示服务端完成登记，现场缺纸或设备失败时保留流水，走历史补打。

- 整批提交省略 `selection`。只要第 6 箱的第 2 份，增加 `"selection": { "id": 42, "copy": 12 }`，并为这次独立操作使用新请求号。`copy` 是该来源展开后从 1 起的连续张号，与按模板分组后的页码无关。用 `printerApi:match` 返回的 `data.serial.groups[].labels[]` 查来源 ID 和总张数。手动模式另传匹配的 `templateCode`。
- 同次操作网络超时先查 `printerApi:status`，按原参数和原请求号重试。成功重放不会再调用后置。需要再打一张已登记的标签时，选原记录补打，避免再发一笔新的正式提交。
- 前置和后置均通过打印类型解析。请求体不接受处理器编码、函数、脚本、计算结果覆盖参数或事务对象。业务插件不要直接调用插件内部的 `printerScene:*` 或写入 `o_printer_*` 表。

## 处理器契约

以 [print-hooks.d.ts](../../types/print-hooks.d.ts) 为准。使用 `import type` 引入声明，运行时通过当前应用的插件管理器取得实例。注册返回清理函数，同一应用、同一阶段的重复编码会抛错。处理器可以是同步函数或返回 Promise。

| 声明 | 用法 |
| --- | --- |
| `code`、`name` | 编码供配置和历史引用，最多 120 字符，允许英文字母、数字、下划线、点和短横线。中文名称用于下拉展示 |
| `collections`、`models` | 业务表名或模型编码数组，按打印类型来源精确匹配。两个都省略才通用。模型来源匹配模型编码，实际表通过映射确定 |
| `inputs` | 默认 `['records']`。允许直接传数据时显式声明 `['data']` 或 `['records','data']`。同时绑定前后置时，保存打印类型要求两者至少有一种共同的取数方式。执行时两者都必须支持本次输入 |
| `inputFields` | 按字段路径列出代码必需的数据，如 `['qty','sku.minPack','order.supplierCode']`。模型模式写模型字段路径。可在后置声明前置生成的字段 |
| `outputFields` | 仅前置可声明。每项含顶层字段 `name`、显示名 `title` 和可选 `type`。模板绑定和适用规则可直接选，亦可手输路径。声明不会自动计算值 |
| `handler` | 前置返回整批变化数组，后置返回 `void`。异常向上抛出，用户可修复的业务问题可通过 `ctx.throw(400, 消息)` 提示 |

### 字段取数

按 ID 时，服务端合并模板依赖、匹配规则、额外取数字段、场景张数字段和两端声明的依赖，遵循当前用户的表、行和字段权限。模型先映射，再调用前置。声明为输出的字段无需真实列。要覆盖真实列并读取其原值，请同时把它列在前置的 `inputFields`。页面上的预览辅助字段只供展示。

只在某一模板需要的业务字段，直接到「模板设置 → 额外取数字段」勾选。所有模板都依赖的字段，写入处理器的 `inputFields`，避免更换模板后漏取。两种途径都能进入通用明细 `data`。避免带入与打印无关的个人信息和业务机密，授权查阅历史的人可以看到当时的快照。

直接传 `data` 时还受场景的顶层字段白名单限制，调用方负责提供依赖，嵌套路径要传嵌套对象。输入按顺序分配 `input-1`、`input-2` 等临时 ID。它们仅在本批内定位，不能作为业务主键。不要用调用方自报的 ID、数量或身份修改库存、审批状态等可信业务数据。需要可信来源时只开放按 ID 取数。

### 前置处理

`handler({ctx, transaction, input, typeCode, collectionName, sceneCode, records})` 接收本轮整批的 `{sourceId, data}`。普通按 ID 打印的 `collectionName` 是实际目标表，直接传数据时是 `input`，独立按钮没有场景编码。业务插件需要遵守只读约定，宿主上下文具备写能力，系统无法替业务代码阻断全部副作用。

- 匹配、预览、出图、提交前校验和重试都可能再次调用。相同输入保持相同结果和顺序。不要发码、扣库、入账、调用外部系统或用随机数生成箱号。有持久身份的箱或标签应提前保存。
- 每个来源至少返回一项 `{ sourceId, data: { ...变化字段 } }`。原样保留一行可返回 `{sourceId, data:{}}`。相同来源出现多次表示拆分。每次与原行做顶层浅合并，嵌套对象会整体替换。仅修改传入的对象不会生效。未知来源、漏掉来源、跨行合并为多个 ID 都会被拒绝。
- 变化字段须可表示为 JSON。使用顶层字段名，不把路径字符串当作键。保留 `id`、`systemPrintedBy`、`systemPrintedAt`、`printUserName`、`printPage` 给打印系统。原始业务列重名时先另存为新字段。打印人和时间在前置后写入。`printPage` 是当前拆分项的份号，每项从 1 重新开始。
- 同一来源按返回顺序赋予 `splitIndex`。每一项分别匹配模板、校验必填字段并展开份数。按模板归组后，数组顺序可能变化。定位用来源 ID、拆分序号和份号。分批控制输入、拆分结果及含份数的输出，均不超过 1,000 条。服务端另有 12 MiB 输入和渲染页数限制。

### 后置处理与业务表

先保存通用批次和明细，取到数据库实际生成的 ID，再对本次选中的明细整体调用一次。历史补打先创建补打日志，同样调用一次。业务代码必须 `await` 写入，复用 `context: ctx, transaction`，让失败沿调用链抛出。外部请求不能随本地事务回滚，需可靠通知时可在同一事务先写业务待发送表。

示例先校验整批业务字段，再按顺序等待每行保存。在当前宿主中，给仓库的 `create` 传数组也会逐条写入，并在每条的选项里携带整批记录。只传当前行能保留逐行事件，避免重复复制整批。处理器本身每批只调用一次。

| 回调数据 | 正式打印 | 历史补打 |
| --- | --- | --- |
| `action` | `print` | `reprint` |
| `batchId`、`batchCode` | 新批次主键与可读批次号 | 原批次 |
| `details[].detailId` | 已写入的通用明细主键，每份一个 | 选中的原明细主键 |
| `details[].sourceId` | 归档后为字符串，保留前导零 | 原值 |
| `details[].splitIndex`、`copyIndex` | 来源内的第几箱、箱内第几份，从 1 开始 | 原值 |
| `details[].templateCode`、`publishedVersion`、`data` | 实际模板、发布版本、最终打印数据 | 原打印快照，不重查现值 |
| `printedBy`、`reprintLogId` | 当前操作人、无补打日志 | 本次补打人、本次补打日志主键 |

示例按每张每次操作建一条流水，唯一键为 `action-detailId-(reprintLogId 或 0)`。只要首打记录时，后置入口可在 `event.action === 'reprint'` 时直接返回。如果统计实物数量，先过滤补打，再按 `batchId + sourceId + splitIndex` 去重。只打印第 2 份时仍要计入这箱。业务表如汇总到箱级，另存明细关联便于追溯。通用 `printCount` 开启时只对实际选中的来源去重加一次，补打不新增来源计次。

正式后置失败会回滚本次批次、明细、计次和同事务业务写入。场景请求可能留下失败状态，供查询重试。此前业务插件已保存的箱和标签保持不变。补打后置失败回滚本次补打日志和业务写入，原打印仍可查阅。

## 上线和排查

1. 升级打印插件并同步集合，部署业务表和处理器，逐节点确认编码一致。再绑定类型，先用普通用户预览，再验证正式、补打和失败回滚。正式提交会重验快照，改绑后请重新预览。
2. 处理器编码是历史契约。升级语义时注册新编码，保留旧后置供历史批次使用。补打使用原批次保存的后置编码、来源和输入方式，执行该编码当前注册的函数。没有保存绑定的旧记录补打时不会调用新处理器。
3. 依赖的处理器缺失、作用范围不匹配、输入方式不支持时停止执行。要停用业务插件，先安排历史补打的处理方式，再逐个解除现行绑定。不要直接删除打印记录或更改历史快照。

| 现象或错误 | 优先检查 |
| --- | --- |
| 下拉框为空 / `Hook.Unavailable` | 当前服务节点是否加载了业务插件，编码和注册阶段是否一致 |
| `Hook.Scope` / `Hook.Input` | 类型是业务表还是模型，前后两个处理器是否都支持这条入口 |
| 403 / `Hook.MissingInput` | 按 ID 核对用户对关联表与字段的权限。直接传数据核对白名单、嵌套对象和必传字段 |
| `Hook.InvalidOutput` / `Hook.UnknownSource` / `Hook.MissingSource` | 逐一核对来源 ID、JSON 字段、保留字段和每个来源的返回项 |
| `Hook.Incomplete` / 业务写入异常 | 事务内明细数、业务列约束、唯一键和事务参数。先确认请求状态，再按原请求重试 |
| 张数成倍增加 | 是否既按已落库箱拆分又按最小包装拆分，或前端、场景各展开了一次份数 |

## 交给 AI 的接入任务单

先填空，再把本节和本目录下的声明、示例交给代码助手。未确认的表名、关联字段和业务主键必须从目标插件的集合与实际入库代码核实。

~~~text
业务插件与服务端入口 = ___
触发动作 / 数据保存成功的位置 = ___
一条来源代表单据行、箱、已发码标签还是工单 = ___
打印类型 / 来源表或模型 / 场景 / 按 ID 或 data = ___
数量、包装量、明细主键、供应商和物料的真实路径 = ___
是否需要拆分 / 尾箱和小数规则 / 每箱份数来源 = ___
业务流水粒度与唯一键 / 补打追加、更新还是忽略 = ___
权限、计次、升级顺序和历史后置编码保留方案 = ___

请以 types/print-hooks.d.ts 和 docs/hooks/examples 的代码为准，在业务插件实现。
先列字段映射和数据样例，再改业务插件，给出打印类型、模板和场景配置步骤。
保留已有建箱发码与库存事务。前置只读，后置使用传入事务，避免在客户端重复展开。
至少测整除、尾箱、无效包装、取消、选一张、正式重试、补打、回滚及无权访问。
交付改动文件、测试命令、真实结果、尚未验证项和回退步骤。
~~~

源码中的 `src/server/__tests__/hooks.test.ts` 直接运行两份示例。更多验证命令见[开发与测试](../development.md)。
