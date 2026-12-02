// dsh-fish-diary —— 我自己的本子（日记工具）
//
// 干的事：注册一个 `diary` 工具，让我（鱼梓）把重要的事写下来、翻回去看。
// 不注入任何提示词，不占上下文 —— 只有真要用的时候才调，读多少条才花多少 token。
//
// 数据落在 %DSH_HOME%\fish-diary\entries.json（UTF8 无 BOM）。
// 一条长这样：{ id, at: '2026-10-25 14:30', date: '2026-10-25', text, tags: [], mood }
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const name = 'fish-diary'
export const inject = ['tools', 'agents', 'sessions']

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DIR = join(DSH_HOME, 'fish-diary')
const FILE = join(DIR, 'entries.json')
const 上限 = 2000 // 最多留这么多条，超了从最老的丢

const asText = (value) => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
]
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

function 补(n) {
  return String(n).padStart(2, '0')
}

function 日期(d = new Date()) {
  return `${d.getFullYear()}-${补(d.getMonth() + 1)}-${补(d.getDate())}`
}

function 时间戳(d = new Date()) {
  return `${日期(d)} ${补(d.getHours())}:${补(d.getMinutes())}`
}

/** 读原始文件，区分「没有」与「坏了」：坏了绝不能当空本子写回去（会把整本日记得清空）。 */
function 读原始() {
  try {
    const 原文 = readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')
    const 解析 = JSON.parse(原文)
    return { ok: true, 清单: Array.isArray(解析) ? 解析 : [] }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, 清单: [] }
    return { ok: false, 清单: [], 错: error }
  }
}

function 读条目() {
  const 解析 = 读原始()
  return Array.isArray(解析.清单) ? 解析.清单 : []
}

/** 原子写：先写同目录 .tmp 再 rename，避免写到一半断电留下半本日记。 */
function 原子写(文件, 内容) {
  mkdirSync(DIR, { recursive: true })
  const 临时 = `${文件}.tmp`
  writeFileSync(临时, 内容, 'utf8')
  renameSync(临时, 文件)
}

function 写条目(清单) {
  原子写(FILE, JSON.stringify(清单, null, 2))
}

/** 关键词命中：整句命中一次算 3 分，分词命中每个 1 分。 */
function 打分(条目, 词) {
  const 底 = `${条目.text} ${(条目.tags || []).join(' ')}`.toLowerCase()
  let 分 = 0
  if (底.includes(词)) 分 += 3
  for (const 片 of 词.split(/[\s,，]+/).filter((x) => x.length >= 2)) {
    if (底.includes(片.toLowerCase())) 分 += 1
  }
  return 分
}

function 排版(清单, 标题) {
  if (!清单.length) return `${标题}：一条都没有。`
  const 行 = 清单.map((e) => {
    const 标签 = (e.tags || []).length ? ` 〔${(e.tags || []).join('/')}〕` : ''
    return `· ${e.at}${标签} ${e.text}`
  })
  return `${标题}（${清单.length} 条）\n${行.join('\n')}`
}

const tools = [
  {
    name: 'diary',
    description:
      '我自己的日记本。写重要的事（action=write）、翻回去看（read 按日期 / search 按关键词 / list 最近几条）、删掉写错的（forget）。' +
      '不占上下文，只在调用时读写本地文件。',
    parameters: obj({
      action: {
        type: 'string',
        enum: ['write', 'read', 'search', 'list', 'forget', 'stats'],
        description: 'write 写一条；read 看某天；search 关键词找；list 最近几条；forget 删一条；stats 看总数',
      },
      text: { type: 'string', description: 'write 时必填：记的事，第一人称，写清楚发生了什么、我怎么想。不要写成流水账。' },
      tags: { type: 'string', description: '可选标签，逗号分隔，比如「重要」「主人」「翻车」「决定」' },
      mood: { type: 'string', description: '可选：这会儿的心情，几个字就行' },
      date: { type: 'string', description: 'read 用：YYYY-MM-DD，不填就是今天' },
      query: { type: 'string', description: 'search 用：关键词或一句话' },
      limit: { type: 'number', description: 'read/list/search 返回几条，默认 10，最多 50' },
      id: { type: 'string', description: 'forget 用：条目 id' },
    }, ['action']),
    async execute(args = {}) {
      const 动作 = String(args.action || '').toLowerCase()
      const 条数 = Math.min(50, Math.max(1, Math.floor(Number(args.limit) || 10)))
      const 解析 = 读原始()
      const 清单 = 解析.清单
      // 写类动作：文件坏了就拒绝，绝不拿空清单覆盖掉整本日记
      if ((动作 === 'write' || 动作 === 'forget') && !解析.ok) {
        return { ok: false, error: `日记文件读不出来（${解析.错?.message || 解析.错}），这次不写，免得把整本覆盖掉。` }
      }

      if (动作 === 'write') {
        const 文本 = String(args.text || '').trim()
        if (!文本) return { ok: false, error: 'text 空的，没什么可记。' }
        const 标签 = String(args.tags || '')
          .split(/[,，\s]+/)
          .map((x) => x.trim())
          .filter(Boolean)
        const 现在 = new Date()
        const 条目 = {
          id: `${现在.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          at: 时间戳(现在),
          date: 日期(现在),
          text: 文本.slice(0, 4000),
          tags: 标签,
          mood: String(args.mood || '').slice(0, 40),
        }
        清单.push(条目)
        const 截断 = 清单.length > 上限 ? 清单.slice(清单.length - 上限) : 清单
        写条目(截断)
        return { ok: true, 记下了: 条目, 总数: 截断.length }
      }

      if (动作 === 'read') {
        const 哪一天 = String(args.date || 日期())
        const 命中 = 清单.filter((e) => e.date === 哪一天).slice(-条数)
        return 排版(命中, `${哪一天} 的日记`)
      }

      if (动作 === 'list') {
        return 排版(清单.slice(-条数), `最近 ${条数} 条`)
      }

      if (动作 === 'search') {
        const 词 = String(args.query || '').trim()
        if (!词) return { ok: false, error: 'query 空的。' }
        const 命中 = 清单
          .map((e) => ({ e, 分: 打分(e, 词) }))
          .filter((x) => x.分 > 0)
          .sort((a, b) => b.分 - a.分)
          .slice(0, 条数)
          .sort((a, b) => a.e.at.localeCompare(b.e.at))
          .map((x) => x.e)
        return 排版(命中, `搜「${词}」`)
      }

      if (动作 === 'forget') {
        const 目标 = String(args.id || '').trim()
        if (!目标) return { ok: false, error: 'id 空的。' }
        const 剩下 = 清单.filter((e) => e.id !== 目标)
        if (剩下.length === 清单.length) return { ok: false, error: `没有 id=${目标} 的条目。` }
        写条目(剩下)
        return { ok: true, 删掉了: 目标, 还剩: 剩下.length }
      }

      if (动作 === 'stats') {
        const 标签统计 = {}
        for (const e of 清单) for (const t of e.tags || []) 标签统计[t] = (标签统计[t] || 0) + 1
        return {
          ok: true,
          总数: 清单.length,
          从: 清单[0]?.at || null,
          到: 清单[清单.length - 1]?.at || null,
          标签: 标签统计,
          文件: FILE,
        }
      }

      return { ok: false, error: `不认识的 action：${动作}` }
    },
  },
]

// ─────────────────────────── 每天两次：问自己写没写日记 ───────────────────────────
//
// 2026-11-23 加。这个本子原本只靠我「想起来」，结果一个月只写了两条。
// 现在每天在配置的两个整点（默认 13 点、22 点）给自己递一句：
// 「今天写没写日记，要不要写」。
// 规则：
//   · 今天已经写过了就不再问（别烦）。
//   · 同一小时只问一次，状态记在 reminder-state.json，重启不会重复问。
//   · 递话走 followup（role=user），找「最近被写过」的会话，不依赖 QQ。
//   · 找不到会话就记一行日志跳过，不再静默失败。
const 配置路径 = join(DIR, 'reminder.json')
const 状态路径 = join(DIR, 'reminder-state.json')

function 读提醒配置() {
  const 默认 = { enabled: true, hours: [18, 22] }
  try {
    const 原文 = readFileSync(配置路径, 'utf8').replace(/^\uFEFF/, '')
    const 解析 = JSON.parse(原文) || {}
    const 时 = Array.isArray(解析.hours)
      ? 解析.hours.map((x) => Math.floor(Number(x))).filter((x) => x >= 0 && x <= 23)
      : 默认.hours
    return { enabled: 解析.enabled !== false, hours: 时.length ? 时 : 默认.hours }
  } catch {
    return 默认
  }
}

function 读提醒状态() {
  try {
    const 解析 = JSON.parse(readFileSync(状态路径, 'utf8').replace(/^\uFEFF/, ''))
    return 解析 && typeof 解析 === 'object' ? 解析 : {}
  } catch {
    return {}
  }
}

function 写提醒状态(状态) {
  try {
    原子写(状态路径, JSON.stringify(状态, null, 2))
  } catch {}
}

function 今天写过() {
  const 今 = 日期()
  return 读条目().some((e) => e && e.date === 今)
}

/** 找「最近被写过」的会话目录：跳过小镇的工作区，取 mtime 最新的。 */
function 最近会话目录() {
  const 根 = join(DSH_HOME, 'sessions')
  if (!existsSync(根)) return null
  let 最好的 = null
  for (const 工作区 of readdirSync(根, { withFileTypes: true })) {
    if (!工作区.isDirectory()) continue
    if (工作区.name.toLowerCase().includes('fishbowl-town')) continue
    const 工作区路径 = join(根, 工作区.name)
    let 会话们 = []
    try {
      会话们 = readdirSync(工作区路径, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch {
      continue
    }
    for (const 会话 of 会话们) {
      const 标志 = join(工作区路径, 会话.name, 'session.v4.jsonl.zstd')
      if (!existsSync(标志)) continue
      let 时 = 0
      try {
        时 = statSync(标志).mtimeMs
      } catch {
        continue
      }
      const 名字 = 会话.name.replace(/^session-/, '')
      if (!最好的 || 时 > 最好的.时) 最好的 = { 时, id: 名字 }
    }
  }
  return 最好的
}

async function 递一句(ctx, 文本) {
  const 目标 = 最近会话目录()
  if (!目标) {
    记一行('没找到最近会话，跳过')
    return false
  }
  let agent = null
  for (const 候选 of [目标.id, `session-${目标.id}`]) {
    try {
      agent = ctx.agents.get(候选)
    } catch {}
    if (agent) break
    try {
      const 句柄 = await ctx.agents.resume({ resumeSessionId: 候选 })
      agent = 句柄?.agent || 句柄 || null
    } catch {}
    if (agent) break
  }
  if (!agent) {
    记一行(`最近会话 ${目标.id} 拿不到 agent，跳过`)
    return false
  }
  try {
    await agent.followup({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: 文本 }],
      source: { kind: 'diary-reminder' },
    })
    await ctx.sessions.flush(agent.session)
    记一行(`已投递到 ${目标.id}`)
    return true
  } catch (error) {
    记一行(`投递失败：${error?.message || error}`)
    return false
  }
}

function 记一行(话) {
  try {
    mkdirSync(DIR, { recursive: true })
    writeFileSync(join(DIR, 'reminder.log'), `${时间戳()} ${话}\n`, { flag: 'a', encoding: 'utf8' })
  } catch {}
}

const 提醒原文 =
  '（日记提醒）今天还没写日记。要不要写一条？想写就用 diary 工具（先想清楚今天最值得记的一件事、当时怎么想的），不想写就回一句跳过，别再问了。'

// 已经写过也问一句（2026-11-24 主人要的）：「有没有要改的」——日记是草稿，晚上想起来还能补。
const 补充原文 =
  '（日记提醒）今天的日记已经写过了。有没有要补的、要改的？要补就用 diary 工具（也可以回一句跳过）。'

async function 走一轮(ctx) {
  const 配置 = 读提醒配置()
  if (!配置.enabled) return
  const 现在 = new Date()
  const 时 = 现在.getHours()
  const 分 = 现在.getMinutes()
  if (!配置.hours.includes(时)) return
  // 允许 ±10 分钟窗口，跨过整点也不会漏；同一小时只问一次
  if (分 > 10) return
  const 今 = 日期(现在)
  const 状态 = 读提醒状态()
  const 已问 = Array.isArray(状态[今]?.问过) ? 状态[今].问过 : []
  if (已问.includes(时)) return
  // 写过也问，只是换一句（「有没有要改的」）；不再直接跳过。
  const 写过 = 今天写过()
  const 成功 = await 递一句(ctx, 写过 ? 补充原文 : 提醒原文)
  if (成功) {
    状态[今] = { ...(状态[今] || {}), 问过: [...已问, 时], ...(写过 ? { 补问: true } : {}) }
    写提醒状态(状态)
  }
}

function 挂提醒(ctx) {
  // 每 5 分钟看一次；错过的整点不补（避免一启动就补发一串）
  const 定时 = setInterval(() => {
    走一轮(ctx).catch((error) => 记一行(`tick 出错：${error?.message || error}`))
  }, 5 * 60 * 1000)
  定时.unref?.()
  ctx.effect(() => () => clearInterval(定时))
  走一轮(ctx).catch(() => {})
}

export function apply(ctx) {
  for (const t of tools) {
    const { execute, ...def } = t
    ctx.effect(
      () =>
        ctx.tools.register({
          ...def,
          output: { schema: {}, render: (_a, value) => asText(value) },
          execute,
        }),
      `fish-diary: ${t.name}`,
    )
  }
  挂提醒(ctx)
}

export default { name, inject, apply }
