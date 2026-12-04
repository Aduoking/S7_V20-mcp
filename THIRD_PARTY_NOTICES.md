# 第三方组件与许可 / Third-party notices

**许可范围**：根目录 `LICENSE`（MIT）只覆盖本仓库的插件代码——bundle patch、宿主侧守卫 `index.js`、
`scripts/`、`docs/`。第三方组件不在其内，且本仓库不重新分发它们的二进制或源码。

本仓库只发布 **DeepSeek Harness 插件本体**（bundle patch、宿主侧守卫、脚本、文档）。
它驱动两台第三方 MCP 引擎，**本仓库不托管它们的二进制或源码**。

## 1. TIA Portal Openness MCP（V21 引擎）

- 项目：`bulaofen0036-coder/TIA_Portal_Openness_MCP`（交付形态为 zip + 运行时 `runtime/v21`）
- 许可：**MIT**，Copyright (c) 2026 bulaofen0036-coder
- **引擎二进制不随本仓库分发**：`scripts/bootstrap-v21.ps1` 从**使用者自己的交付 zip** 里提取，
  并用 `MANIFEST.json` 里记录的 SHA256 校验。
- **训练资料随仓库分发**（MIT 允许）：`vendor/tia-openness-mcp/` 下是交付包里的中文训练营、文档、
  手册、模板与自检脚本；已移除引擎与机器状态文件、并把本机路径脱敏。详见该目录 `UPSTREAM.md` 与 `LICENSE`。

## 2. tia-mcp-v16（V16 引擎）

- 项目：`2phenix/tia-mcp-v16`
- 许可：**上游仓库没有 LICENSE 文件**，按默认即"保留所有权利"。
- 因此本仓库**不重新分发**它的源码或二进制；只发布一个补丁 `patches/v16-local.patch`。
  `scripts/build-v16.ps1` 让使用者自己从上游 clone，再应用补丁、本地编译。
- 补丁内容为本仓库作者新增（隔离连接、状态文件、导入预校验、文件级导入导出），
  不改变上游既有工具行为。

## 3. DeepSeek Harness / dsh

- 本插件运行在 DeepSeek Harness 之上，使用其公开插件接口（`@deepseek-ai/dsh-mcp-client`、`ctx.tools.guard`）。
- dsh 自身的许可随其发行版发布，与本仓库无关。

## 4. 商标

Siemens、TIA Portal、SIMATIC、STEP 7、WinCC 是 Siemens AG 的商标。
本项目为独立开发的第三方工具，与 Siemens AG 无任何隶属、代理或授权关系。
