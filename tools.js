/**
 * TIA 桥工具：`tia-status`（只读体检）/ `tia-ensure`（体检 + 预热 + 备份）。
 *
 * 设计约束（同 leadsys-bridge）：
 *   - 不自己实现桥协议，一切以引擎 exe 的 CLI（`TiaMcpServer.exe doctor|describe|prewarm --json`）为准
 *   - MCP 通道由 dsh 的 mcp-client 拉起（cordis.patch.yml），本文件只做体检与自愈动作
 *   - 命令串用 PowerShell 语法（DSH 的 shell 在 Windows 上就是 PowerShell），路径一律单引号包裹
 *   - 输出给人话 + 下一步，JSON 只在解析失败时附原文
 *
 * @module @local/dsh-tia-mcp-plugin/tools
 */

import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ENGINE = join(PLUGIN_DIR, 'runtime', 'v20', 'TiaMcpServer.exe')

const OUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean', description: '动作是否达成（false 时 text 里给原因与下一步）' },
    text: { type: 'string', description: '给人看的结果正文' },
  },
  required: ['ok', 'text'],
  additionalProperties: false,
}

const STATE = {
  engineExe: DEFAULT_ENGINE,
  tiaPortalLocation: 'D:\\V20\\Portal V20',
  projectPath: '',
  backupDir: '',
  timeoutMs: 120_000,
}

/** PowerShell 单引号转义：内部单引号写两遍。 */
function psq(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

/** shell.execute 在 0.1.7 起是两步（拿句柄再取结果），这里收成一步并兼容旧的一步形态。 */
async function shellResult(ctx, spec) {
  const handle = await ctx.shell.execute(spec)
  if (handle && typeof handle.result === 'function') return await handle.result()
  return handle
}

/** 按会话沙箱策略跑引擎 CLI，返回 { code, out, err, timedOut }。 */
async function cli(ctx, exec, args, timeoutMs) {
  const command = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; & ${psq(STATE.engineExe)} ${args.map(psq).join(' ')}`
  const policy = ctx.sandboxPolicy && exec && exec.agent
    ? ctx.sandboxPolicy.resolve({ session: exec.agent.session })
    : undefined
  const spec = ctx.shell.resolve({
    command,
    workdir: dirname(STATE.engineExe),
    timeoutMs: timeoutMs || STATE.timeoutMs,
    ...(policy ? { sandboxPolicy: policy } : {}),
  })
  const res = await shellResult(ctx, spec)
  return {
    code: typeof res?.exitCode === 'number' ? res.exitCode : 0,
    out: String(res?.stdout?.text ?? '').trim(),
    err: String(res?.stderr?.text ?? '').trim(),
    timedOut: Boolean(res?.timedOut),
  }
}

/** 跑一条裸 PowerShell 命令（探测用，不经引擎）。 */
async function ps(ctx, exec, script, timeoutMs = 30_000) {
  const policy = ctx.sandboxPolicy && exec && exec.agent
    ? ctx.sandboxPolicy.resolve({ session: exec.agent.session })
    : undefined
  const spec = ctx.shell.resolve({
    command: script,
    timeoutMs,
    ...(policy ? { sandboxPolicy: policy } : {}),
  })
  const res = await shellResult(ctx, spec)
  return {
    code: typeof res?.exitCode === 'number' ? res.exitCode : 0,
    out: String(res?.stdout?.text ?? '').trim(),
    err: String(res?.stderr?.text ?? '').trim(),
  }
}

/** 从 cli 输出里抠出 JSON（引擎有时会在 JSON 前后混提示行）。 */
function parseJson(text) {
  const s = String(text ?? '').trim()
  if (!s) return null
  const tryParse = (chunk) => {
    try { return JSON.parse(chunk) } catch { return null }
  }
  const whole = tryParse(s)
  if (whole) return whole
  const start = Math.min(...['{', '['].map((c) => (s.indexOf(c) < 0 ? Number.MAX_SAFE_INTEGER : s.indexOf(c))))
  if (start === Number.MAX_SAFE_INTEGER) return null
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'))
  if (end <= start) return null
  return tryParse(s.slice(start, end + 1))
}

/** 数指定名字的进程数（tasklist CSV，无进程时输出 INFO: 行）。 */
async function countProcess(ctx, exec, imageName) {
  const r = await ps(ctx, exec, `tasklist /FI ${psq(`IMAGENAME eq ${imageName}`)} /FO CSV /NH`)
  const rows = r.out.split(/\r?\n/).filter((l) => l.trim().startsWith('"'))
  return rows.length
}

/** 引擎 doctor（CLI 默认不 --fix，安全）。 */
async function doctor(ctx, exec, fix = false) {
  const args = ['doctor', '--json']
  if (fix) args.push('--fix')
  const r = await cli(ctx, exec, args, 180_000)
  const data = parseJson(r.out)
  return { code: r.code, data, raw: r, timedOut: r.timedOut }
}

/** 把 doctor 的 JSON 尽力格式化成人话（引擎返回结构未知时保底贴原文）。 */
function fmtDoctor(d) {
  const data = d.data
  if (!data) {
    const body = d.raw?.out || d.raw?.err || '(无输出)'
    return `doctor 没给出 JSON（退出码 ${d.code}${d.timedOut ? '，超时' : ''}）\n${body.slice(0, 800)}`
  }
  const lines = []
  const verdict = data.verdict ?? data.status ?? data.result ?? null
  if (verdict != null) lines.push(`doctor 结论: ${typeof verdict === 'string' ? verdict : JSON.stringify(verdict)}`)
  const steps = data.checks ?? data.steps ?? data.items ?? null
  if (Array.isArray(steps)) {
    for (const s of steps) {
      const name = s.name ?? s.check ?? s.step ?? '?'
      const ok = s.ok ?? s.passed ?? s.success
      const detail = s.detail ?? s.message ?? s.fix ?? ''
      lines.push(`  ${ok === false ? '✗' : ok === true ? '✓' : '·'} ${name}${detail ? ` — ${String(detail).slice(0, 120)}` : ''}`)
    }
  }
  if (!lines.length) lines.push(JSON.stringify(data, null, 1).slice(0, 1200))
  return lines.join('\n')
}

const NEXT_HINT = {
  ok: '下一步：直接用 mcp__tia-portal__* 工具读工程（Connect 先行；详见技能卡 tia-bridge）。首次连接冷启动 10–28 秒，嫌慢可 tia-ensure action=prewarm。',
  engine_missing: '下一步：引擎 exe 不在——从 downloads\\extract\\TIA_MCP_Delivery_v2.7.11\\runtime\\v20\\ 重拷到插件 runtime\\v20\\。',
  env_broken: '下一步：V20 安装或 Openness 环境有问题——按 doctor 输出处理；用户组问题可 tia-ensure action=doctor fix=true（会弹 UAC）。',
  engine_down: '下一步：环境正常但 dsh 的 MCP 客户端没把引擎拉起来——重启 dsh（或 plugin_manager 里把 dsh-tia-mcp-plugin 关了再开）。',
  doctor_fail: '下一步：doctor 失败——按上面的原文定位；需要修 Openness 用户组时 tia-ensure action=doctor fix=true（会弹 UAC）。',
}

/** 只读体检：引擎 exe / V20 安装与 Openness 注册表 / Portal 与引擎进程 / doctor。 */
async function status(ctx, exec) {
  const lines = []

  // 1) 引擎 exe
  const exeMissing = !existsSync(STATE.engineExe)
  if (exeMissing) {
    lines.push(`引擎     : 不存在 ${STATE.engineExe}`)
    return { ok: false, verdict: 'engine_missing', text: lines.join('\n') }
  }
  const ver = await ps(ctx, exec, `(Get-Item -LiteralPath ${psq(STATE.engineExe)}).VersionInfo.FileVersion`)
  lines.push(`引擎     : ${STATE.engineExe.split(/[\\\\/]/).pop()}  版本=${ver.out || '?'}  （进程 ${await countProcess(ctx, exec, 'TiaMcpServer.exe')} 个）`)

  // 2) TIA V20 安装
  const portalExe = join(STATE.tiaPortalLocation, 'Bin', 'Siemens.Automation.Portal.exe')
  const portalOk = STATE.tiaPortalLocation ? existsSync(portalExe) : null
  const reg = await ps(ctx, exec, `Test-Path ${psq('HKLM:\\SOFTWARE\\Siemens\\Automation\\Openness\\20.0')}`)
  lines.push(`PortalV20: ${portalOk === null ? '(未配置安装根)' : portalOk ? `在 ${STATE.tiaPortalLocation}` : `主程序缺失 ${portalExe}`}  Openness注册表=${reg.out === 'True' ? '有' : '无'}`)

  // 3) 用户 GUI 里的 Portal
  const gui = await countProcess(ctx, exec, 'Siemens.Automation.Portal.exe')
  lines.push(`博图 GUI : ${gui > 0 ? `在运行（${gui} 个进程）——MCP 可 AttachToOpenProject 附着你开着的工程` : '没开'}`)

  // 4) doctor
  const d = await doctor(ctx, exec)
  lines.push('doctor   :')
  lines.push(fmtDoctor(d).split('\n').map((l) => `  ${l}`).join('\n'))

  let verdict = 'ok'
  if (!portalOk || reg.out !== 'True') verdict = 'env_broken'
  else if (d.code !== 0 || d.timedOut) verdict = 'doctor_fail'
  else if (Number(await countProcess(ctx, exec, 'TiaMcpServer.exe')) === 0) verdict = 'engine_down'
  return { ok: verdict === 'ok', verdict, text: lines.join('\n') }
}

function backupTarget(args) {
  const project = (args.project && String(args.project).trim()) || STATE.projectPath
  if (!project) return { error: '没给 project，配置里也没设默认工程路径（cordis.patch.yml 的 projectPath）。' }
  if (!existsSync(project)) return { error: `工程文件不存在: ${project}` }
  const dir = STATE.backupDir || join(dirname(project), 'tia-backup')
  const name = String(project).split(/[\\/]/).pop().replace(/\.ap\d+$/i, '')
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '_').replace(/-/g, '')
  return { project, dir, dest: join(dir, `${name}_${stamp}_backup.ap20`) }
}

/** 装修 on ctx：两个工具 + 两个斜杠命令。 */
export function registerTiaTools(ctx, config = {}) {
  const cfg = config && typeof config === 'object' ? config : {}
  if (typeof cfg.engineExe === 'string' && cfg.engineExe.trim()) STATE.engineExe = cfg.engineExe.trim()
  if (typeof cfg.tiaPortalLocation === 'string' && cfg.tiaPortalLocation.trim()) STATE.tiaPortalLocation = cfg.tiaPortalLocation.trim()
  if (typeof cfg.projectPath === 'string' && cfg.projectPath.trim()) STATE.projectPath = cfg.projectPath.trim()
  if (typeof cfg.backupDir === 'string' && cfg.backupDir.trim()) STATE.backupDir = cfg.backupDir.trim()
  if (typeof cfg.timeoutMs === 'number' && cfg.timeoutMs > 0) STATE.timeoutMs = cfg.timeoutMs

  ctx.tools.register({
    name: 'tia-status',
    description:
      '只读体检本机 TIA Portal V20 桥（Openness MCP 引擎 TiaMcpServer.exe）：引擎 exe 与版本、V20 安装与 Openness 注册表、博图 GUI / 引擎进程在不在、doctor 体检结果，并给一条结论（ok / engine_missing / env_broken / engine_down / doctor_fail）与下一步。用户问"桥通不通/能不能读工程/为什么 MCP 工具连不上"或读工程之前先用它确认。不动工程文件。',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    output: { schema: OUT_SCHEMA, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(_args, exec) {
      const st = await status(ctx, exec)
      const sep = ['', NEXT_HINT[st.verdict] ?? '']
      return { ok: st.ok, text: `${st.text}\n结论     : ${st.verdict}${sep.join('\n')}` }
    },
  })

  ctx.tools.register({
    name: 'tia-ensure',
    description:
      '维护 TIA Portal V20 桥：doctor=重跑引擎体检（fix=true 时加 --fix 修 Openness 用户组，会弹 UAC）；prewarm=后台拉起常驻 headless TIA 实例，之后 MCP 首连约 1 秒（冷启动 10–28 秒）；prewarm_stop=关掉那个 headless 实例；backup=按时间戳拷贝 .ap20 工程到备份目录（工程同目录 tia-backup\\）。写工程前、MCP 通道慢或断时用。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['doctor', 'prewarm', 'prewarm_stop', 'backup'], description: 'doctor 体检 / prewarm 预热提速 / prewarm_stop 停预热 / backup 备份工程。' },
        fix: { type: 'boolean', description: '仅 action=doctor：true 时加 --fix（会弹 UAC 把当前用户加进 Siemens TIA Openness 组）。默认 false。' },
        project: { type: 'string', description: '仅 action=backup：工程路径（.ap20）。缺省用插件配置里的默认工程。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: { schema: OUT_SCHEMA, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      const action = String(args.action ?? '').trim()

      if (action === 'doctor') {
        const d = await doctor(ctx, exec, Boolean(args.fix))
        const st = await status(ctx, exec)
        return { ok: d.code === 0 && !d.timedOut, text: `${fmtDoctor(d)}\n\n复核:\n${st.text}\n结论     : ${st.verdict}\n\n${NEXT_HINT[st.verdict] ?? ''}` }
      }

      if (action === 'prewarm') {
        const r = await ps(
          ctx,
          exec,
          `Start-Process -FilePath ${psq(STATE.engineExe)} -ArgumentList 'prewarm' -WindowStyle Hidden -WorkingDirectory ${psq(dirname(STATE.engineExe))}`,
        )
        if (r.code !== 0) return { ok: false, text: `prewarm 启动失败（退出码 ${r.code}）\n${r.err || r.out || '(无输出)'}` }
        await new Promise((resolve) => setTimeout(resolve, 4000))
        const n = await countProcess(ctx, exec, 'TiaMcpServer.exe')
        return {
          ok: n > 0,
          text: `prewarm 已后台拉起（引擎进程 ${n} 个）。之后 MCP 首连约 1 秒。\n下一步：直接 Connect；要停掉预热实例用 tia-ensure action=prewarm_stop。`,
        }
      }

      if (action === 'prewarm_stop') {
        const r = await cli(ctx, exec, ['prewarm', '--stop'], 60_000)
        return { ok: r.code === 0, text: `prewarm --stop 退出码 ${r.code}\n${(r.out || r.err || '(无输出)').slice(0, 500)}` }
      }

      if (action === 'backup') {
        const t = backupTarget(args)
        if (t.error) return { ok: false, text: t.error }
        const r = await ps(
          ctx,
          exec,
          `New-Item -ItemType Directory -Force -Path ${psq(t.dir)} | Out-Null; Copy-Item -LiteralPath ${psq(t.project)} -Destination ${psq(t.dest)} -Force; if (Test-Path -LiteralPath ${psq(t.dest)}) { (Get-Item -LiteralPath ${psq(t.dest)}).Length } else { 'COPY_FAILED' }`,
        )
        if (r.out === 'COPY_FAILED' || r.code !== 0) {
          return { ok: false, text: `备份失败（退出码 ${r.code}）\n${r.err || r.out || '(无输出)'}` }
        }
        return { ok: true, text: `备份     : ${t.dest}（${r.out} B）\n下一步：可以放心动工程了；写开关在 cordis.patch.yml 的 TIA_MCP_READ_ONLY。` }
      }

      throw new Error('action 只能是 doctor / prewarm / prewarm_stop / backup')
    },
  })

  ctx.commands.register({
    name: 'tia',
    description: 'TIA V20 桥体检：引擎 / V20 安装与 Openness / 进程 / doctor / 结论与下一步',
    input: { hint: '（无参数）' },
    handler: async (payload) => {
      const st = await status(ctx, payload?.exec)
      return `${st.text}\n结论     : ${st.verdict}\n\n${NEXT_HINT[st.verdict] ?? ''}`
    },
  })

  ctx.commands.register({
    name: 'tia-fix',
    description: 'TIA V20 桥提速：后台拉起常驻 headless TIA，之后 MCP 首连约 1 秒',
    input: { hint: '（无参数）' },
    handler: async (payload) => {
      const r = await ps(ctx, payload?.exec, `Start-Process -FilePath ${psq(STATE.engineExe)} -ArgumentList 'prewarm' -WindowStyle Hidden -WorkingDirectory ${psq(dirname(STATE.engineExe))}`)
      return r.code === 0 ? 'prewarm 已后台拉起，之后 MCP 首连约 1 秒。' : `prewarm 启动失败（退出码 ${r.code}）\n${r.err || r.out || '(无输出)'}`
    },
  })
}

export const _internals = { psq, parseJson, STATE }
