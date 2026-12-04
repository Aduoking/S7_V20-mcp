# S7_V20 mcp — TIA Portal V20 桥（DeepSeek Harness 插件）

把博途 **TIA Portal V20** 接进 DeepSeek Harness：Openness MCP 引擎（TiaMcpServer.exe **v2.7.11**，来自 [TIA_Portal_Openness_MCP](https://github.com/bulaofen0036-coder/TIA_Portal_Openness_MCP) v2.7.11 交付包，MIT）作为 MCP 服务器，外加 DSH 宿主侧技能卡与自愈工具。**默认服务端只读**——读工程快而稳，改不了你的程序。

**2026-12-04 实测已通**（工程 `ZF1515_2PN-V90_NC26Gird_20261022`，V20）：Connect 附着开着的工程 → 设备树（S7-1500 + 2 HMI + 32 V90）→ 全部程序块清单 → `FB_LuoGe` SCL 全文、`TcpServer` 梯形图逻辑，单块 2 秒。

## 目录

| 文件 | 作用 |
| --- | --- |
| `cordis.patch.yml` | DSH 补丁：① `mcp-tia-portal`（stdio 拉起引擎，前缀 `mcp__tia-portal__*`，`--read-only`，超时 600s，断线重连 5 次）② `tia-bridge`（宿主插件） |
| `index.js` | 宿主插件入口：注册技能卡 + 工具 + `/tia`、`/tia-fix` 命令 |
| `tools.js` | `tia-status`（只读体检：引擎/博图/Openness/进程/doctor → verdict + NEXT_HINT）与 `tia-ensure`（doctor 复查 / prewarm 提速 / backup 备份 .ap20） |
| `package.json` | `@local/dsh-tia-mcp-plugin` 2.8.0 |
| `install-v20.ps1` | 安装脚本（git checkpoint → 拷引擎 → 拷插件文件 → 清死文件）。ASCII-only，PS 5.1 兼容 |
| `assets/tia-bridge.md` | 技能卡：读工程五步、FindTools/CallTool 找齐 238 个工具、CLI 兜底 |
| `runtime/v20/` | 引擎本体（TiaMcpServer.exe v2.7.11 + 全套 DLL，14 MB） |
| `scripts/fetch-engine.mjs` | 引擎交付包下载脚本（本机只有 Node fetch 栈能下 GitHub） |
| `THIRD_PARTY_NOTICES.md` | 上游许可声明 |

## 安装

```powershell
powershell -File install-v20.ps1 `
  -Extract <解压后的交付包根目录> `
  -Build <本目录> `
  -Plugin C:\Users\Admin\dsh-tia-mcp-plugin
```

安装目标 `C:\Users\Admin\dsh-tia-mcp-plugin` 已是 DSH profile 的符号链接源，改完重开 dsh 即生效。单独重下引擎：

```bash
node scripts/fetch-engine.mjs   # zip 12,220,225 B
# sha256 = 678c46fc7a6fc3fac92a3362edcd1cc3a19869405f23a5d6f0c51cb6694fd3c5
```

## 环境前提（本机已满足）

- TIA Portal V20：`D:\V20\Portal V20`；Openness 注册表 `HKLM\SOFTWARE\Siemens\Automation\Openness\20.0` 存在
- 当前用户在 `Siemens TIA Openness` Windows 组（`tia-ensure action=doctor fix=true` 可补，会弹 UAC）
- 引擎与本机 curl/PowerShell 下载栈无关——MCP 走 stdio 由 DSH 拉起

## 使用

1. 会话里先 `tia-status` 看桥的状态（ok / no_ide / engine_missing / …）
2. 按技能卡走读路径：`Connect` → `GetProjectTree` / `GetSoftwareTree` → `DescribeBlockLogic`（梯形图读成 `串联·并联+` 布尔式）/ `ExportBlocksAsDocuments`（.s7dcl 文本）/ `GetPlcTags` / `GetCrossReferences`
3. lite 档只列 48 个工具，其余 238 个用 `FindTools` 搜 + `CallTool` 调
4. 提速：`tia-ensure action=prewarm` 后台常驻 headless 博图，之后首连约 1 秒（冷启动 10–28 秒）

## 写开关（默认关）

服务端只读 = 最强写保护（盖住 CallTool 转发的所有工具）。要写工程：`cordis.patch.yml` 里删掉 `args: ['--read-only']`、`TIA_MCP_READ_ONLY` 改 `'0'`，重启 dsh；动手前先 `tia-ensure action=backup`。

## 与旧版（v2.7.8-5，V16）的差别

旧版走 V16 引擎自编译 + 宿主侧写守卫状态文件，引擎 exe 从未编译出来、从未跑通。V20 版换官方交付引擎 + 服务端只读，全链路已验证。旧 V16 历史在 `C:\Users\Admin\dsh-tia-mcp-plugin` 的 git 记录里（checkpoint commit）。

## 从这台电脑推 GitHub（2026-12-04 实测已通）

- 本仓库已配好 `core.sshCommand`（.git/config）：钥匙 = `C:\Users\Admin\Documents\deepseek-harness\default-workspace\分拣机器人小脑\ssh-keys\id_ed25519`（GitHub 账号 Aduoking 的 XX_1，指纹 EQmb…），直接 `git push` 即可，无需任何参数。
- 坑位备忘：本机 HTTPS(443/TLS) 全死（schannel SEC_E_NO_CREDENTIALS），git/curl/PowerShell 走 https 全挂；`~/.gitconfig` 有 `url.https://github.com/.insteadof = git@github.com:` 重写——远程地址必须用 `ssh://` 完整形式；环境里的 ssh 是 Windows 版（只认 `C:\` 路径，不认 `/c/`）；Windows ssh 对私钥 ACL 有严格要求（原始钥匙满足，复制出来的副本不满足）；线路半断时靠 ServerAlive 心跳防挂死。
- 完整网络情报见 `C:\Users\Admin\Documents\deepseek-harness\default-workspace\分拣机器人小脑\本地编译环境.md`。
