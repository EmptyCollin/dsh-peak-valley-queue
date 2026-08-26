# dsh-peak-valley-queue

DeepSeek Harness 峰谷任务排队插件。开启开关后，输入框消息不再直接发送，而是进入任务队列；定时器在 **谷段**（DeepSeek API 峰谷计价中非峰段时段）且距下一峰段超过 x 分钟时，按序自动派发；支持编辑 / 删除 / 拖拽排序 / 手动「送出」/ 失败暂停恢复 / 可选的通知命令 / 可选的严格完成标志校验。队列与配置本地持久化。UI 为 better-sidebar 页签（激活时添加并选中，停用时关闭）。

## 峰谷规则（DeepSeek 官方）

按 [api-docs.deepseek.com/zh-cn/quick_start/pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：
**峰段 = 北京时间周一至周五 09:00–12:00、14:00–18:00**，其余（周末、午休、夜间）为谷段。谷段可自定义（峰段①/② 起止、周末是否算峰段、时区）。

## 任务状态判定

以轮次生命周期（`turn/end` reason：`completed | aborted | error | max-tokens | blocked` + `agent/error`）精确区分：

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| 进行中 | 已派发，turn 未结束（含等待授权/提问） | 队列顶部显示「执行中…」，队列不派发下一个任务 |
| 已完成 | `completed` 且无错误 | 从队列移除（结果在对话里） |
| 打断 | `aborted`（取消/F12）/ `max-tokens`（输出截断）/ `blocked` | 插回队列标记「打断」 |
| 失败 | `error` / `agent/error` | 插回队列标记「失败」+ 暂停 + 执行通知命令 |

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
```

## 安装方式

### 方式 A：静态安装（重启后自动加载，推荐）

1. 在 web profile 依赖中加 link，并加入 bundles：
   `~/.dsh/profiles/web/package.json`：
   - `"dependencies": { ..., "dsh-peak-valley-queue": "link:D:/dsh-plugin/dsh-peak-valley-queue" }`
   - `"dsh.profile.bundles": [ ..., "dsh-peak-valley-queue" ]`
2. 重启 dsh 服务。插件随组合自动加载（宿主注册 `/pvq/*` 路由，客户端注册页签/开关）。

### 方式 B：动态插件（无需重启，进程内临时）

从仓库读取动态体重新定义（进程重启后需再次执行）：

```js
// 读取 lib/dynamic-host-body.txt 与 lib/dynamic-client-body.txt，
// 分别作为 code.host / code.client 传给 cordis_define，然后 cordis_run。
```

或 `node -e "import('./lib/dynamic-host.js').then(m => console.log(m.hostBody))"` 取出正文。

> 注意：两种方式不要同时启用（会重复拦截）。静态安装后以静态为准。

## 数据位置

- 状态文件：`<workspaceRoot>/.dsh/peak-valley-queue/<sessionId>.json`（队列、开关、x、峰段配置、通知命令）
- 归属会话锁定：`<workspaceRoot>/.dsh/peak-valley-queue/owner.json`

## 开发

```bash
npm run check   # 语法检查
npm run build   # 重新生成动态体
```
