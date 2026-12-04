/**
 * `tia-bridge` 平台插件：TIA Portal V20 桥（Openness MCP 引擎 v2.7.11）。
 *
 * 1) 技能：在 `ctx.skills` 注册 `tia-bridge`，让每个会话的目录里都带着
 *    「用 MCP 工具快读 TIA 工程」的速用卡（`assets/tia-bridge.md`）。
 * 2) 工具（`tools.js`）：`tia-status`（只读体检）/ `tia-ensure`（体检+预热+备份）。
 * 3) 斜杠命令：`/tia`（体检）、`/tia-fix`（预热提速）。
 *
 * MCP 通道由 cordis.patch.yml 里的 @deepseek-ai/dsh-mcp-client 拉起（runtime\v20\TiaMcpServer.exe，
 * 写通道已放开（TIA_MCP_READ_ONLY='0'，写工程走技能卡铁流程）。本插件不做桥协议：一切以引擎 exe 的 CLI（doctor/describe/prewarm）为准。
 *
 * @module @local/dsh-tia-mcp-plugin
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { registerTiaTools } from './tools.js'

/* schemastery 只在 profile 的 node_modules 里：本插件是 link 安装（源码在工作区），
 * 裸 import 会 ERR_MODULE_NOT_FOUND。按「裸 import → DSH profile 里的绝对路径」两跳找。 */
async function loadSchema() {
  for (const spec of ['@deepseek-ai/schemastery']) {
    try {
      const mod = await import(spec)
      return mod.default ?? mod
    } catch { /* 继续 */ }
  }
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const profile = process.env.DSH_PROFILE || 'desktop'
  const fallback = join(home, 'profiles', profile, 'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs')
  try {
    const mod = await import(pathToFileURL(fallback).href)
    return mod.default ?? mod
  } catch {
    return null
  }
}

const z = await loadSchema()

const PROVIDER_NAME = 'tia-bridge'
const SKILL_BODY_URL = new URL('./assets/tia-bridge.md', import.meta.url)
const RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('./assets/', import.meta.url)),
}
const INVOCATION = { modelInvocable: true, userInvocable: true }
const DESCRIPTION =
  'TIA Portal V20 桥接（Openness MCP 引擎 v2.7.11，读写通道）：快读/受控写博图 V20 工程（块清单/梯形图逻辑/PLC 变量/交叉引用；写走铁流程：tia-ensure backup → 写块 → CompileAndDiagnosePlc → SaveProject），配 tia-status / tia-ensure 自愈工具。涉及 .ap20 工程、mcp__tia-portal__* 工具、DescribeBlockLogic、ExportBlocksAsDocuments、GetPlcTags、读西门子程序慢、改西门子程序、FindTools/CallTool 时使用。'
const WHEN_TO_USE =
  'Use for any task that reads or diagnoses a TIA Portal V20 project (.ap20): listing blocks, reading ladder/SCL logic, PLC tags, cross references, exporting blocks as text, checking whether the tia-portal MCP channel is alive, or warming up the headless instance. Trigger words include 博图, TIA Portal, V20, .ap20, tia-portal, DescribeBlockLogic, GetSoftwareTree, GetPlcTags.'

const CANDIDATE = {
  name: 'tia-bridge',
  description: DESCRIPTION,
  whenToUse: WHEN_TO_USE,
  invocation: INVOCATION,
  provider: PROVIDER_NAME,
  source: 'bundled',
  resourceBase: RESOURCE_BASE,
  rank: 600,
  locator: SKILL_BODY_URL,
}

const provider = {
  name: PROVIDER_NAME,
  list: () => Promise.resolve([CANDIDATE]),
  async get() {
    return {
      name: CANDIDATE.name,
      description: CANDIDATE.description,
      whenToUse: CANDIDATE.whenToUse,
      invocation: CANDIDATE.invocation,
      provider: CANDIDATE.provider,
      source: CANDIDATE.source,
      resourceBase: RESOURCE_BASE,
      content: await readFile(SKILL_BODY_URL, 'utf8'),
    }
  },
}

/** 插件配置（cordis.patch.yml 里本插件行的 config 传进 apply）。拿不到 schemastery 时为 undefined。 */
function buildConfig() {
  if (!z) return undefined
  return z.object({
    engineExe: z.string().default('')
      .description('V20 引擎 exe 全路径。留空用插件目录 runtime\\v20\\TiaMcpServer.exe。'),
    tiaPortalLocation: z.string().default('')
      .description('TIA Portal V20 安装根目录（如 D:\\V20\\Portal V20）。留空让引擎按注册表自找。'),
    projectPath: z.string().default('')
      .description('默认工程路径（.ap20），tia-ensure action=backup 不给 project 时用它。'),
    backupDir: z.string().default('')
      .description('备份目录。留空用工程同目录的 tia-backup\\ 子目录。'),
    timeoutMs: z.number().default(120000)
      .description('跑引擎 CLI（doctor 等）的超时毫秒数，默认 120000。'),
  })
}

export const Config = buildConfig()

/** Cordis plugin name. */
export const name = 'tia-bridge'

/** 需要的能力：技能目录 + 工具/命令注册 + 起进程 + 沙箱策略继承。 */
export const inject = ['skills', 'tools', 'commands', 'shell', 'sandboxPolicy']

/** 注册技能提供者与两个工具 / 两个斜杠命令。 */
export function apply(ctx, config = {}) {
  ctx.skills.registerProvider(() => provider)
  registerTiaTools(ctx, config)
}
