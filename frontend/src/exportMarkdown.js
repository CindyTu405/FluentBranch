/* eslint-disable no-control-regex -- filenames must not contain control characters */
const UNSAFE = /[/\\:*?"<>|#^[\]\u0000-\u001f\u007f]/g

function safeName(title) {
  const s = (title || '').replace(UNSAFE, '_').trim().slice(0, 80).trim()
  return s || '對話'
}

function parts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const p = {}
  for (const { type, value } of fmt.formatToParts(date)) p[type] = value
  return p
}

function stamp(date, timeZone) {
  const p = parts(date, timeZone)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

function compactStamp(date, timeZone) {
  const p = parts(date, timeZone)
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`
}

function isoWithOffset(date, timeZone) {
  const p = parts(date, timeZone)
  // Truncate to whole seconds so the offset is exact.
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const offsetMin = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000)
  const sign = offsetMin < 0 ? '-' : '+'
  const abs = Math.abs(offsetMin)
  const hh = String(Math.floor(abs / 60)).padStart(2, '0')
  const mm = String(abs % 60).padStart(2, '0')
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sign}${hh}:${mm}`
}

function yamlString(s) {
  return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

// GitHub heading anchor: lowercase, drop punctuation (including full-width), spaces to hyphens.
function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replace(/ /g, '-')
}

function encodePath(path) {
  // encodeURI leaves these, which would break a markdown link target.
  return encodeURI(path).replace(/[#?()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function orderBranches(messages, branches) {
  const byId = new Map(messages.map((m) => [m.id, m]))
  const lines = new Map()
  for (const m of messages) {
    const key = m.branch_id ?? null
    if (!lines.has(key)) lines.set(key, [])
    lines.get(key).push(m)
  }
  for (const list of lines.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at))

  const kept = []
  for (const b of branches) {
    const anchor = byId.get(b.anchor_message_id)
    if (!anchor) continue
    const idx = lines.get(anchor.branch_id ?? null).findIndex((m) => m.id === anchor.id)
    kept.push({ ...b, anchorIndex: idx })
  }
  const keptIds = new Set(kept.map((b) => b.id))
  const cmp = (a, b) =>
    a.anchorIndex - b.anchorIndex ||
    (a.anchor_start ?? 0) - (b.anchor_start ?? 0) ||
    a.created_at.localeCompare(b.created_at)
  const children = new Map()
  const roots = []
  for (const b of kept) {
    if (b.parent_branch_id != null && keptIds.has(b.parent_branch_id)) {
      if (!children.has(b.parent_branch_id)) children.set(b.parent_branch_id, [])
      children.get(b.parent_branch_id).push(b)
    } else {
      roots.push(b)
    }
  }
  const ordered = []
  const walk = (list) => {
    for (const b of [...list].sort(cmp)) {
      ordered.push(b)
      walk(children.get(b.id) || [])
    }
  }
  walk(roots)
  return { ordered, lines }
}

export function buildExport({ rootTitle, messages, branches, format, linkStyle, now, timeZone }) {
  const { ordered, lines } = orderBranches(messages, branches)
  const title = rootTitle || '對話'
  const base = `${compactStamp(now, timeZone)}_${safeName(title)}`
  const exported = isoWithOffset(now, timeZone)
  const zip = format === 'zip'
  const wiki = linkStyle === 'wiki'

  const info = new Map()
  const used = new Set()
  ordered.forEach((b, i) => {
    const display = (b.title || '').trim() || `分支 ${i + 1}`
    const stem = safeName(display)
    let file = stem
    let n = 1
    // Lowercase compare: zip may be extracted on a case-insensitive filesystem.
    while (used.has(file.toLowerCase())) {
      n += 1
      file = `${stem} (${n})`
    }
    used.add(file.toLowerCase())
    info.set(b.id, { display, file })
  })

  const anchored = new Map()
  for (const b of ordered) {
    if (!anchored.has(b.anchor_message_id)) anchored.set(b.anchor_message_id, [])
    anchored.get(b.anchor_message_id).push(b)
  }

  const mainLine = lines.get(null) || []
  const rootCreated = mainLine.length ? mainLine[0].created_at : null
  const frontmatter = (t, created, extra) =>
    [
      '---',
      `title: ${yamlString(t)}`,
      `created: ${created ? isoWithOffset(new Date(created), timeZone) : exported}`,
      `exported: ${exported}`,
      `timezone: ${timeZone}`,
      ...(extra ? [extra] : []),
      '---',
      '',
    ].join('\n')

  // inBranchFile: markdown links between files in 分支/ are siblings, not 分支/-prefixed.
  // text overrides the visible link text (inline anchors); default keeps the ↳ line form.
  const branchLink = (b, inBranchFile, text) => {
    const { display, file } = info.get(b.id)
    if (!zip) {
      return wiki
        ? `[[#分支：${display}${text != null ? `|${text}` : ''}]]`
        : `[${text ?? display}](#${slug(`分支：${display}`)})`
    }
    if (wiki) return `[[分支/${file}|${text ?? file}]]`
    return `[${text ?? file}](${encodePath(inBranchFile ? `${file}.md` : `分支/${file}.md`)})`
  }

  const inlineable = (b, content) => {
    const { anchor_start: start, anchor_end: end } = b
    if (!Number.isInteger(start) || !Number.isInteger(end)) return false
    if (start < 0 || start >= end || end > content.length) return false
    if (/[\n\r`*_~[\]|<>\\]/.test(content.slice(start, end))) return false
    const fences = content.slice(0, start).split('\n').filter((l) => /^ *```/.test(l)).length
    if (fences % 2 !== 0) return false
    const lineHead = content.slice(content.lastIndexOf('\n', start - 1) + 1, start)
    return (lineHead.match(/`/g) || []).length % 2 === 0
  }

  const pickInline = (m) => {
    const chosen = []
    for (const b of anchored.get(m.id) || []) {
      if (!inlineable(b, m.content)) continue
      if (chosen.some((c) => b.anchor_start < c.anchor_end && c.anchor_start < b.anchor_end)) continue
      chosen.push(b)
    }
    return chosen
  }

  const messageBlocks = (line, inBranchFile) => {
    const out = []
    for (const m of line) {
      const when = stamp(new Date(m.created_at), timeZone)
      const head =
        m.role === 'user'
          ? `### 🧑 使用者 · ${when}`
          : `### 🤖 助理 · ${m.model_used ? `${m.model_used} · ` : ''}${when}`
      const chosen = pickInline(m)
      let content = m.content
      // Right-to-left so earlier offsets stay valid.
      for (const b of [...chosen].sort((x, y) => y.anchor_start - x.anchor_start)) {
        const slice = content.slice(b.anchor_start, b.anchor_end)
        content = content.slice(0, b.anchor_start) + branchLink(b, inBranchFile, slice) + content.slice(b.anchor_end)
      }
      out.push(`${head}\n${content}\n`)
      for (const b of anchored.get(m.id) || []) {
        if (chosen.includes(b)) continue
        out.push(`↳ 分支：${branchLink(b, inBranchFile)}（錨點：「${b.anchor_text}」）\n`)
      }
    }
    return out
  }

  const fromLine = (b) => {
    const parent = b.parent_branch_id != null ? info.get(b.parent_branch_id) : null
    return `> 從：${parent ? `分支：${parent.display}` : '主線'} · 錨點：「${b.anchor_text}」\n`
  }

  const mainBody = [`# ${title}\n`, ...messageBlocks(mainLine, false)]

  if (!zip) {
    const out = [frontmatter(title, rootCreated), ...mainBody]
    for (const b of ordered) {
      out.push(
        `## 分支：${info.get(b.id).display}\n${fromLine(b)}`,
        ...messageBlocks(lines.get(b.id) || [], false),
      )
    }
    return { filename: `${base}.md`, files: [{ path: `${base}.md`, content: out.join('\n') }] }
  }

  const files = [
    { path: `${base}/${base}.md`, content: [frontmatter(title, rootCreated), ...mainBody].join('\n') },
  ]
  for (const b of ordered) {
    const { display, file } = info.get(b.id)
    const parent = b.parent_branch_id != null ? info.get(b.parent_branch_id) : null
    let back
    if (parent) {
      back = wiki
        ? `[[分支/${parent.file}|${parent.file}]]`
        : `[${parent.file}](${encodePath(`${parent.file}.md`)})`
    } else {
      back = wiki ? `[[${base}]]` : `[${title}](${encodePath(`../${base}.md`)})`
    }
    const content = [
      frontmatter(display, b.created_at, `parent: ${yamlString(parent ? parent.display : title)}`),
      `← 回到 ${back}\n`,
      `# ${display}\n${fromLine(b)}`,
      ...messageBlocks(lines.get(b.id) || [], true),
    ].join('\n')
    files.push({ path: `${base}/分支/${file}.md`, content })
  }
  return { filename: `${base}.zip`, files }
}
