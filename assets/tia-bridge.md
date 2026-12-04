# tia-bridge —— TIA Portal V20 快读通道（Openness MCP 引擎）

本机桥：DSH 的 MCP 客户端直接拉起 V20 引擎 `C:\Users\Admin\dsh-tia-mcp-plugin\runtime\v20\TiaMcpServer.exe`（v2.7.11），工具前缀 `mcp__tia-portal__*`，**服务端只读**（`--read-only`，一切写工具含 CallTool 一律拒绝）。

## 开工前

先 `tia-status`（体检：引擎版本 / V20 安装与 Openness 注册表 / 博图 GUI 与引擎进程 / doctor）。结论不是 ok 时按它给的下一步处理。

## 读工程的标准姿势（快路径，比解 PEData.plf 快百倍）

1. `Connect` —— 每个会话第一个工具。博图 GUI 开着时会附着到运行中的实例；要隔离就用 `ConnectIsolated`（起全新 headless，绝不碰你开着的工程）。已打开的工程用 `AttachToOpenProject` 附着。
2. `GetProjectTree` / `GetSoftwareTree`（softwarePath 如 `PLC_1`）—— 块/类型/外部源层级树。导出前必调，块路径形如 `Program blocks/FBs/FB_Motor`。
3. 按需读：
   - **读梯形图/SCL 逻辑** → `DescribeBlockLogic`（逻辑还原成文本：串联 `·`、并联 `+`、线圈 `( )/(S)/(R)`、MOVE/比较/定时器盒、常量触点标 `⟨常量⟩`）。**读程序先用它，别手解 XML。**
   - **批量导出可读文本** → `ExportBlocksAsDocuments`（V20+ 支持，.s7dcl+.s7res，比 SimaticML XML 好读好 diff）。
   - **单个块 XML** → `ExportBlock`；批量 XML → `ExportBlocks`。
   - **PLC 变量表** → `GetPlcTags`（含软件单元、按表/名/地址前缀过滤、includeConstants）。
   - **交叉引用** → `GetCrossReferences`（尽力而为）；UDT 成员 → `GetTypeInfo(includeMembers=true)`。
4. 会话结束 `CloseProject`（如开过）+ `Disconnect`。

注意：导出要求块一致（IsConsistent=false 先 `Compile`）；**在线状态导出会被拒，先 GoOffline**。

## 工具只见 48 个？用 FindTools/CallTool

会话默认只挂 lite 档 48 个工具；全部 238 个用 `FindTools`（按能力词搜，如 "cross reference" / "watch table"）找到确切名字与签名，再 `CallTool(name, argumentsJson)` 调。**别因为列表里没有就说做不到。**

## 性能

- 冷启动 headless TIA 10–28 秒（Openness 固有耗时）。
- `tia-ensure action=prewarm` 后台拉起常驻 headless 实例 → 之后首连约 1 秒。不用了 `action=prewarm_stop`。

## CLI 兜底（MCP 通道断时）

```powershell
& 'C:\Users\Admin\dsh-tia-mcp-plugin\runtime\v20\TiaMcpServer.exe' doctor --json
& 'C:\Users\Admin\dsh-tia-mcp-plugin\runtime\v20\TiaMcpServer.exe' describe '<工程.ap20>' --plc '<PLC名>'
& 'C:\Users\Admin\dsh-tia-mcp-plugin\runtime\v20\TiaMcpServer.exe' prewarm      # 停: prewarm --stop
```
退出码 0/1/2 = 成功/有失败步骤/错误；`--json` 出机器可读。

## 只读模式与写开关

- 现状：服务端 `--read-only`（cordis.patch.yml 里 `args: ['--read-only']` + `TIA_MCP_READ_ONLY: '1'`）——想写坏工程都写不了。
- 要写工程：改 cordis.patch.yml 两处为 '0'/删掉 args，重启 dsh；**写之前必跑 `tia-ensure action=backup`**（时间戳拷贝 .ap20 到工程同目录 tia-backup\\）。

## 相关工具（本插件提供）

- `tia-status` 只读体检；`tia-ensure`（doctor / prewarm / prewarm_stop / backup）。
- 斜杠命令 `/tia`（体检）、`/tia-fix`（预热）。
