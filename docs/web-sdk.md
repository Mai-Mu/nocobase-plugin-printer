# 二开页面与 Web SDK

适用于运行在平台客户端中的 React 页面、自定义插件和业务事件。Web SDK 只取当前应用已经加载的打印服务，复用它的登录、语言、预览和出图流程。它依赖对应版本的打印插件。纯外部网站应由自己的后端调用[第三方应用 API](application-api.md)。

## 两种接法

### 已有平台插件，直接调用服务

如果代码里已经能取得平台 `app`，不用另外安装前端包。请在应用完成加载后的点击事件中调用。

~~~js
async function printBoxes(app, selectedRows) {
  const ids = selectedRows.map(row => row.id)
  if (!ids.length) return
  const service = app.pm.get('@orchisky/plugin-printer')?.printer
  if (!service) throw new Error('请先启用支持打印场景的打印管理插件')
  const receipt = await service.print('BOX_PRINT', ids)
  if (receipt.status === 'submitted') {
    console.log('已提交批次', receipt.batchId)
  }
}
~~~

只传场景编码和业务记录 ID，场景会确定类型、选版、预览、每条张数和打印方式。确认对象属于预期业务表时建议再传 `expectedCollection`。

### 网页静默打印

在打印场景选择「静默打印」后，现有 `printer.print` 和 `PrinterButton` 调用自动采用[工位的 PrintHelper 3.0](silent-print.md)。通过 `scenes()` 或 `match()` 返回的 `scene.printServer === true` 可以识别静默方式。调用方不用提供打印机，文件类方法保持原行为。

Web SDK 1.2.0 为成功回执增加了可选的 `localJobs` 数组，每项包括 `printer`、可选的助手 `jobId` 和从 1 开始的物理页段 `firstPage`、`lastPage`。这些信息只由网页返回。若助手提交失败，错误上可能已带有平台 `receipt`，请先检查记录和队列，避免自动重试。

### React 页面，安装 SDK 使用现成按钮

将交付目录 `sdk/web/orchisky-printer-sdk-1.2.0.tgz` 放入二开项目的 `vendor` 目录，使用项目原有的包管理器添加本地依赖。示例以 Yarn 为例。

~~~sh
yarn add file:./vendor/orchisky-printer-sdk-1.2.0.tgz
~~~

依赖由宿主提供的 React 18、Ant Design 5 和平台客户端 1.x。SDK 提供 ESM、CommonJS 和 TypeScript 类型。也可以把 `sdk/web/index.tsx` 与 `types.ts` 一起复制到项目的 `src/printer`，将导入改为本地路径。只选一种方式接入。

~~~tsx
import React from 'react'
import { message } from 'antd'
import { PrinterButton } from '@orchisky/printer-sdk'

export function BoxAction({ids, reload}: {
  ids: (number | string)[]
  reload: () => void
}) {
  return (
    <PrinterButton
      sceneCode="BOX_PRINT"
      recordIds={ids}
      expectedCollection="demoBoxes"
      buttonProps={{type:'primary', disabled:!ids.length}}
      onResult={result => {
        if (result.status === 'submitted') reload()
      }}
      onError={err => message.error(
        err instanceof Error ? err.message : '打印失败'
      )}
    >
      打印装箱标签
    </PrinterButton>
  )
}
~~~

`demoBoxes` 是示例表名，改成实际业务表标识。可不传 `children`，按钮会显示应用当前语言的打印文案。`buttonProps` 用于按钮大小、图标、禁用和样式。正在提交期间自动显示加载状态。关闭预览返回 `cancelled`，不会触发错误回调。

## 复用自己的按钮或业务事件

~~~tsx
import React from 'react'
import { usePrinter } from '@orchisky/printer-sdk'
import { Button, message } from 'antd'

export function PrintBox({id}: {id: string}) {
  const printer = usePrinter()
  return <Button onClick={async () => {
    try {
      const result = await printer.print('BOX_PRINT', [id])
      if (result.status === 'submitted') {
        message.success('已提交 ' + result.copies + ' 份')
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打印失败')
    }
  }}>打印</Button>
}
~~~

在插件的命令、事件函数中使用 `getPrinter(app)`，无需调用 React Hook。`usePrinter()` 和 `getPrinter(app)` 都在插件未就绪时抛出 `PRINTER_PLUGIN_UNAVAILABLE`，应在打印插件已启用且初始化完成后挂载入口。

~~~ts
import { getPrinter } from '@orchisky/printer-sdk'

async function printWithLocalData(app: Parameters<typeof getPrinter>[0]) {
  const printer = getPrinter(app)
  return printer.print({
    sceneCode: 'BOX_PRINT',
    data: [{code:'BOX-001',pieces:2}, {code:'BOX-002',pieces:1}]
  })
}
~~~

## 方法与约定

| 方法 | 适用情况 | 返回 |
| --- | --- | --- |
| `scenes(signal?)` | 构建当前用户的场景列表 | `SceneInfo[]` |
| `match(input, signal?)` | 需要自定义选版或提前判断是否可打印 | `scene`、整批通用的 `matches` |
| `print(sceneCode, ids)` | 现成按钮或自研业务事件 | 取消结果或已提交回执 |
| `print(input)` | 限定模板、传 JSON 或使用来源表保护 | 走相同的打印流程 |
| `render(input, signal?)` | 在线预览、导出文件 | 文件结果，不增加正式打印次数 |
| `submit(input, signal?)` | 页面自己接收文件并正式入账 | 文件结果及批次，必传请求号 |
| `status(requestId, signal?)` | 网络超时后核对状态 | 任务状态、尝试次数、结果摘要 |

- 首选 `sceneCode`。也支持 `{typeCode:'BOX',recordIds:[1]}` 或 `{templateCode:'TPL-…',recordIds:[1]}` 的简写。必须能唯一定位启用场景，多条时返回冲突。指定模板也要符合场景限制及适用规则。
- `recordIds` 与 `data` 二选一。大整数 ID 用字符串。`data` 支持单个对象或数组，必须符合场景白名单。输入在打开窗口时复制，避免表单后续变更污染已打开的预览。
- `timeZone` 默认使用浏览器的本地时区。`revision` 是场景修订号，`publishedVersion` 是模板发布版本号。手动选版后建议带上修订号。服务端不允许调用方自行传入模板 JSON、规则、源表查询、任意数量或计次开关。
- 单应用同时只打开一个打印会话。已有窗口时重复点击会收到忙碌提示。按钮包含点击保护，自己写点击事件时也应禁用正在处理的入口。 平台的 `Action` 可能在等待回调时覆盖全屏加载层。在这类异步按钮中使用 `onClick={() => { void openPrint() }}`，在 `openPrint` 内处理报错和按钮锁，避免把等待操作员关闭弹窗的 Promise 返回给全屏加载组件。

## 按工单选择序列号

所有启用场景对登录用户开放。前台用路由和按钮控制入口，按 ID 查询保留平台数据权限。配置好[工单场景](scenes.md#从工单打印已有序列号)后，调用 `await printer.print('WORK_SERIAL', orderIds)`，传入工单主键。开启预览时可按工单切换并打印当前张或全部。指定来源表时应填工单表名。

自定义页面可调用 `match` 展示工单分组，随后仅渲染操作员选定的一份。下面以自动匹配模式第一组的第一张为例。

~~~ts
const input = { sceneCode: 'WORK_SERIAL', recordIds: [12, 15] }
const { scene, serial } = await printer.match(input)
const label = serial?.groups[0]?.labels[0]
if (label) {
  const file = await printer.render({
    ...input,
    revision: scene.revision,
    selection: { id: label.id, copy: 1 },
    output: { format: 'png' }
  })
}
~~~

`copy` 从 1 到该序列号的 `copies`。省略 `selection` 处理整批。正式的文件提交还需使用独立的 `requestId`。预览弹窗的导出按钮始终导出整批。

## 自己做选版和文件预览

~~~ts
import type { Printer } from '@orchisky/printer-sdk'

async function preview(
  printer: Printer,
  choose: (items: {code:string, name:string}[]) => Promise<string | undefined>,
  signal?: AbortSignal,
) {
  const src = {sceneCode:'BOX_PRINT', recordIds:['1']}
  const found = await printer.match(src, signal)
  let templateCode: string | undefined
  if (found.scene.printMode === 'manual') {
    if (!found.matches.length) throw new Error('请按可用模板分批')
    templateCode = await choose(found.matches)
    if (!templateCode) return
  }
  const result = await printer.render({
    ...src,
    templateCode,
    revision: found.scene.revision,
    output: {format:'png'}
  }, signal)
  return result.files.map((file, i) => ({
    name:file.name,
    src:'data:' + result.mimeType + ';base64,' + file.base64,
    size:result.pages[i],
  }))
}
~~~

如果只是使用标准预览，直接 `print` 即可。上述代码适合自行做预览或下载。`render` 和 `submit` 返回 Base64 文件集合。PNG 每页一个文件，PDF 所有页在一个文件里。网页展示大批量图片时，仅为当前可见页创建图片。大量文件可从现成预览下载，或按[接口定义](openapi.json)使用平台客户端发起二进制请求。

## 超时后不要重复计次

~~~ts
import type { Printer } from '@orchisky/printer-sdk'

async function issueFile(printer:Printer, requestId:string, id:string) {
  // requestId 来自已持久化的本次业务操作
  return printer.submit({
    sceneCode:'BOX_PRINT',
    recordIds:[id],
    requestId,
    output:{format:'pdf'}
  })
}
~~~

1. 在业务操作第一次发起前保存请求号。需要跟踪网页提交时使用 `printer.print({sceneCode,recordIds,requestId})`。
2. 发生超时先调用 `printer.status(requestId)`。正确的做法是复核原请求，不能既调用 `print` 又用 `submit` 记一次。
3. 已完成时优先使用原结果。`submit` 原样重试可得到相同批次及 `replayed:true`。业务数据或版式改变后可能返回 409，此时核对历史。浏览器重新打开会得到新的预览快照，不要把重新打开打印窗口当成原请求重放。
4. `submitted` 表示服务端已完成提交，浏览器打印流程已发起或助手已接收全部任务。用户在系统对话框里取消仍保留该批次。对已经落账但未成功出纸的业务，按原批次补打。

`render`、`submit`、`match`、`status` 和 `scenes` 可传 `AbortSignal`。终止等待不能撤销已经提交的数据库事务。服务器拒绝请求时可从平台错误响应的 `errors[0].message` 和响应头 `X-Printer-Error` 读取详情。
