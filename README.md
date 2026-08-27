# dsh-peak-valley-queue

DeepSeek Harness 峰谷任务排队插件。开启开关后，输入框消息不再直接发送，而是进入任务队列；定时器在 **谷段**（DeepSeek API 峰谷计价中非峰段时段）且距下一峰段超过 x 分钟时，按序自动派发；支持 UI 直接添加任务 / 编辑 / 删除 / 拖拽排序（指针拖拽，无需 HTML5 DnD）/ 合并相邻任务 / 手动「送出」/ 暂停恢复（继续任务会重排失败/打断的任务）/ 浏览器系统通知（暂停时提醒，每 30 分钟重复）+ 可选自定义命令 / 可选的严格完成标志校验。峰段为可增删的时段列表（默认 DeepSeek 官方规则，允许重叠时段）。队列与配置本地持久化。

UI 与侧边板**解耦**：默认关闭（不创建任何面板）；开启时按**能力形状**探测宿主——任何提供 tab-host 接口（`registerTab`/`openTab`/`closeTab`）的侧边板服务都会被接受，与插件身份/名字无关（`SIDEBAR_HOST_KEYS` 只是可扩展的取键注册表；Cordis 无服务枚举，名字仅作键，资格判定全在形状）。未安装任何侧边板插件时，插件在 `shell.overlay`（list 槽、root 作用域）上**自建浮动侧边板**（可收起），并在侧边板出现/消失时自动迁移。

## 峰谷规则（DeepSeek 官方）

按 [api-docs.deepseek.com/zh-cn/quick_start/pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：
**峰段 = 北京时间周一至周五 09:00–12:00、14:00–18:00**，其余（周末、午休、夜间）为谷段。

峰段为**可增删的时段列表**（配置区「＋ 时段」/ 行尾 ✕），默认即官方规则；允许时段**重叠**（便于功能测试/临时调整）；清空列表 = 全天谷段（随时自动执行）。另可配置周末是否算峰段、时区。

状态行随峰谷切换：**谷段**显示「距下一峰段 X」，**峰段**显示「距下一谷段 X」。

## 任务状态判定

以轮次生命周期（`turn/end` reason：`completed | aborted | error | max-tokens | blocked` + `agent/error`）精确区分；**完成判定为冗余多信号**：`turn/end` 给出精确原因，`agent/status → idle` 与 10s watchdog 兜底——任一事件漏掉都不会让任务卡在「执行中」阻塞队列。

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| 进行中 | 已派发，turn 未结束（含等待授权/提问） | 队列顶部显示「执行中…」，队列不派发下一个任务 |
| 已完成 | `completed` 且无错误 | 从队列移除（结果在对话里） |
| 打断 | `aborted`（取消/F12）/ `max-tokens`（输出截断）/ `blocked` | 插回队列标记「打断」+ 暂停 |
| 失败 | `error` / `agent/error` | 插回队列标记「失败」+ 暂停 |

任何暂停（失败/打断/阻塞）都会暂停队列：新输入不再入队，并发送**浏览器系统通知**（默认开启，仅需授权一次，之后每 30 分钟重复提醒，直到「继续任务」）；通知失败只记日志、绝不阻塞队列。可选「高级：自定义命令」在暂停时执行（沙箱内运行，受限操作可能失败或触发授权确认）。点「继续任务」清除暂停，并把失败/打断的任务重置为待执行后按序重派。

可选「严格完成校验」：派发时向模型注入完成约定（回复末尾输出 `__TASK_DONE__`，无法完成则 `__TASK_NEED_MORE__`），未检测到标志视为未完成（打断）。

## 架构

单一核心 + 双入口（两种部署形态共用同一份逻辑，动态体由构建脚本生成）：

```
lib/
  host-core.js        # 宿主核心（纯 JS，无 import/export）
  client-core.js      # 客户端核心（引用 React 自由变量 + 注入的 call 适配器）
  index.js            # 静态宿主入口：webServer 路由 POST /pvq/<method>
  client.js           # 静态客户端入口：import React + fetch RPC
  dynamic-host-body.txt   # 生成：动态运行器宿主函数体（harness.handle）
  dynamic-client-body.txt # 生成：动态运行器客户端函数体（host.call）
  dynamic-host.js     # 导出 hostBody（读取上述生成文件）
  dynamic-client.js   # 导出 clientBody
scripts/
  build-dynamic.mjs   # node scripts/build-dynamic.mjs 重新生成动态体
  build-bundle.mjs    # 生成客户端静态 bundle（__ModuleLoader__ 自注册）
  smoke-bundle.mjs    # 客户端冒烟：无侧边板→自建浮动侧边板 / 有侧边板→注册不打开（默认关）/ 晚迁移 float→tab→float
  smoke-host.mjs      # 宿主核心回归（mock ctx/agents，见「开发」）
```

## 安装方式

### 方式 A：静态安装（重启后自动加载，推荐）

```bash
dsh plugin --profile web add D:\dsh-plugin\dsh-peak-valley-queue
```

CLI 会写入 profile 依赖（link）、bundles 与 node_modules 链接。然后重启 dsh 服务，插件随组合自动加载（宿主注册 `/pvq/*` 路由，客户端注册页签/开关）。代码改动经 link 依赖随重启生效，无需重新 add。

### 方式 B：动态插件（无需重启，进程内临时）

从仓库读取动态体重新定义（进程重启后需再次执行）：

```js
// 读取 lib/dynamic-host-body.txt 与 lib/dynamic-client-body.txt，
// 分别作为 code.host / code.client 传给 cordis_define，然后 cordis_run。
```

或 `node -e "import('./lib/dynamic-host.js').then(m => console.log(m.hostBody))"` 取出正文。

> 注意：两种方式不要同时启用（会重复拦截）。静态安装后以静态为准。

## 数据位置

- 状态文件：`<workspaceRoot>/.dsh/peak-valley-queue/<sessionId>.json`（队列、开关、x、峰段时段列表、通知配置）
- 归属会话锁定：`<workspaceRoot>/.dsh/peak-valley-queue/owner.json`

## 开发

```bash
npm run check    # 语法检查
npm run build    # 重新生成动态体 + 客户端 bundle + 冒烟测试（bundle 与宿主核心）
npm run smoke    # 仅跑冒烟测试（scripts/smoke-bundle.mjs + scripts/smoke-host.mjs）
npm run test     # 重建 bundle 后跑全部冒烟
```

`scripts/smoke-host.mjs` 用 mock ctx/agents 驱动宿主核心，回归覆盖：入队拦截、谷段派发、派发消息不被自身重复入队（isOurs 修复）、完成移除、失败/打断暂停、暂停时丢弃新输入、继续任务重排重派、UI 添加任务（add-task RPC）、重叠时段、开关关闭直通。`scripts/smoke-bundle.mjs` 覆盖客户端三场景：无侧边板→自建浮动侧边板、有侧边板→注册页签但不打开（默认关）、晚迁移 float→tab→float 且清理干净。
