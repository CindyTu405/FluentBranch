import assert from 'node:assert/strict'
import { buildExport } from '../src/exportMarkdown.js'

const msg = (id, role, content, t, extra = {}) => ({
  id,
  role,
  content,
  model_used: role === 'assistant' ? 'gemini-x' : '',
  created_at: `2026-11-29T03:${t}:00Z`,
  parent_id: null,
  title: null,
  branch_id: null,
  anchor_message_id: null,
  ...extra,
})

const messages = [
  msg('m1', 'user', 'hello', '10'),
  msg('m2', 'assistant', 'hi there', '11'),
  msg('m3', 'user', 'more', '12'),
  msg('m4', 'assistant', 'done', '13'),
  msg('c1', 'user', 'child q', '20', { branch_id: 'bAlpha' }),
  msg('c2', 'assistant', 'child a', '21', { branch_id: 'bAlpha' }),
  msg('g1', 'user', 'grand q', '22', { branch_id: 'bChild' }),
  msg('b1', 'user', 'beta q', '23', { branch_id: 'bBeta' }),
]

const br = (id, title, anchor, start, parent = null, text = 'x', end = null) => ({
  id,
  title,
  anchor_message_id: anchor,
  anchor_text: text,
  anchor_start: start,
  anchor_end: end,
  root_message_id: 'm1',
  parent_branch_id: parent,
  created_at: '2026-11-29T03:30:00Z',
})

// Deliberately shuffled; the orphan must be skipped.
const branches = [
  br('bDup', 'Alpha', 'm4', 0, null, 'dup'),
  br('bBeta', 'Beta', 'm2', 10, null, 'bbb'),
  br('bNone', null, 'm3', 0, null, 'nnn'),
  br('bChild', 'Child', 'c2', 0, 'bAlpha', 'ccc'),
  br('bAlpha', 'Alpha', 'm2', 2, null, 'aaa'),
  br('bOrphan', 'Orphan', 'gone', 0, null, 'ooo'),
]

const base = {
  rootTitle: 'a/b?',
  messages,
  branches,
  now: new Date('2026-11-29T03:49:00Z'),
  timeZone: 'Asia/Taipei',
}
const encodePathFor = (p) => encodeURI(p)
const has = (s, sub) => assert.ok(s.includes(sub), `missing: ${sub}\n---\n${s}`)
const before = (s, a, b) => {
  const i = s.indexOf(a)
  const j = s.indexOf(b)
  assert.ok(i >= 0 && j >= 0 && i < j, `order: ${a} before ${b}\n---\n${s}`)
}

// Expected order: Alpha, Child, Beta, 分支 4 (untitled), Alpha (2nd, deduped in zip)
for (const linkStyle of ['wiki', 'markdown']) {
  const r = buildExport({ ...base, format: 'single', linkStyle })
  assert.equal(r.filename, '20261129-1149_a_b_.md')
  assert.equal(r.files.length, 1)
  assert.equal(r.files[0].path, '20261129-1149_a_b_.md')
  const s = r.files[0].content
  has(s, '---\ntitle: "a/b?"\ncreated: 2026-11-29T11:10:00+08:00\nexported: 2026-11-29T11:49:00+08:00\ntimezone: Asia/Taipei\n---\n')
  has(s, '# a/b?\n')
  has(s, '### 🧑 使用者 · 2026-11-29 11:10\nhello')
  has(s, '### 🤖 助理 · gemini-x · 2026-11-29 11:11\nhi there')
  assert.ok(!s.includes('Orphan'))
  const l = (name, n) =>
    linkStyle === 'wiki'
      ? `[[#分支：${name}]]`
      : `[${name}](#${n})`
  const alpha = l('Alpha', '分支alpha')
  const beta = l('Beta', '分支beta')
  const none = l('分支 4', '分支分支-4')
  const child = l('Child', '分支child')
  has(s, `↳ 分支：${alpha}（錨點：「aaa」）\n\n↳ 分支：${beta}（錨點：「bbb」）\n`)
  before(s, 'hi there', `↳ 分支：${alpha}`)
  before(s, `↳ 分支：${beta}`, '### 🧑 使用者 · 2026-11-29 11:12')
  has(s, `↳ 分支：${none}（錨點：「nnn」）`)
  has(s, `↳ 分支：${l('Alpha', '分支alpha')}（錨點：「dup」）`)
  has(s, `↳ 分支：${child}（錨點：「ccc」）`)
  before(s, '## 分支：Alpha\n> 從：主線 · 錨點：「aaa」', '## 分支：Child\n> 從：分支：Alpha · 錨點：「ccc」')
  before(s, '## 分支：Child', '## 分支：Beta')
  before(s, '## 分支：Beta', '## 分支：分支 4')
  before(s, '## 分支：分支 4', '## 分支：Alpha\n> 從：主線 · 錨點：「dup」')
  has(s, '## 分支：分支 4\n> 從：主線 · 錨點：「nnn」')
}
console.log('single ok')

for (const linkStyle of ['wiki', 'markdown']) {
  const r = buildExport({ ...base, format: 'zip', linkStyle })
  const b = '20261129-1149_a_b_'
  assert.equal(r.filename, `${b}.zip`)
  assert.deepEqual(
    r.files.map((f) => f.path),
    [
      `${b}/${b}.md`,
      `${b}/分支/Alpha.md`,
      `${b}/分支/Child.md`,
      `${b}/分支/Beta.md`,
      `${b}/分支/分支 4.md`,
      `${b}/分支/Alpha (2).md`,
    ],
  )
  const get = (p) => r.files.find((f) => f.path === `${b}/${p}`).content
  const main = get(`${b}.md`)
  assert.ok(!main.includes('## 分支'))
  has(main, 'timezone: Asia/Taipei')
  const w = linkStyle === 'wiki'
  const mainLink = (n, enc = n) => (w ? `[[分支/${n}|${n}]]` : `[${n}](%E5%88%86%E6%94%AF/${enc}.md)`)
  has(main, `↳ 分支：${mainLink('Alpha')}（錨點：「aaa」）\n\n↳ 分支：${mainLink('Beta')}（錨點：「bbb」）`)
  has(main, `↳ 分支：${mainLink('分支 4', '%E5%88%86%E6%94%AF%204')}（錨點：「nnn」）`)
  has(main, `↳ 分支：${mainLink('Alpha (2)', 'Alpha%20%282%29')}（錨點：「dup」）`)

  const alpha = get('分支/Alpha.md')
  has(alpha, 'parent: "a/b?"')
  has(alpha, w ? `\n← 回到 [[${b}]]\n\n# Alpha\n> 從：主線 · 錨點：「aaa」\n` : `\n← 回到 [a/b?](../${b}.md)\n\n# Alpha\n> 從：主線 · 錨點：「aaa」\n`)
  has(alpha, w ? '↳ 分支：[[分支/Child|Child]]（錨點：「ccc」）' : '↳ 分支：[Child](Child.md)（錨點：「ccc」）')
  const child = get('分支/Child.md')
  has(child, 'parent: "Alpha"')
  has(child, w ? '← 回到 [[分支/Alpha|Alpha]]' : '← 回到 [Alpha](Alpha.md)')
  has(child, '> 從：分支：Alpha · 錨點：「ccc」')
  has(get('分支/Alpha (2).md'), 'title: "Alpha"')
  has(get('分支/分支 4.md'), 'title: "分支 4"')
}
console.log('zip ok')

{
  const odd = [br('bOdd', 'a#b[c]', 'm2', 0, null, 'odd')]
  const r = buildExport({ ...base, branches: odd, format: 'zip', linkStyle: 'wiki' })
  assert.ok(r.files.some((f) => f.path.endsWith('/分支/a_b_c_.md')), 'wiki-breaking chars stripped')
}
console.log('sanitize ok')

{
  const content = 'A 重點片語 B 另一段'
  const i1 = content.indexOf('重點片語')
  const i2 = content.indexOf('另一段')
  const m = [
    msg('m1', 'user', 'q', '10'),
    msg('m2', 'assistant', content, '11'),
    msg('c1', 'assistant', content, '12', { branch_id: 'b1' }),
  ]
  const run = (branches, format, linkStyle, messages = m) =>
    buildExport({ ...base, messages, branches, format, linkStyle })
  const two = [
    br('b1', 'One', 'm2', i1, null, '重點片語', i1 + 4),
    br('b2', 'Two', 'm2', i2, null, '另一段', i2 + 3),
  ]
  const expect = {
    'single wiki': 'A [[#分支：One|重點片語]] B [[#分支：Two|另一段]]',
    'single markdown': 'A [重點片語](#分支one) B [另一段](#分支two)',
    'zip wiki': 'A [[分支/One|重點片語]] B [[分支/Two|另一段]]',
    'zip markdown': `A [重點片語](${encodePathFor('分支/One.md')}) B [另一段](${encodePathFor('分支/Two.md')})`,
  }
  for (const format of ['single', 'zip']) {
    for (const linkStyle of ['wiki', 'markdown']) {
      const r = run(two, format, linkStyle)
      const s = r.files[0].content
      has(s, `### 🤖 助理 · gemini-x · 2026-11-29 11:11\n${expect[`${format} ${linkStyle}`]}\n`)
      assert.ok(!s.includes('↳'), 'no ↳ lines for inline branches')
    }
  }

  const fallback = (branches, messages, format = 'single', linkStyle = 'wiki') =>
    run(branches, format, linkStyle, messages)

  {
    const nl = 'x\ny z'
    const mm = [msg('m1', 'user', 'q', '10'), msg('m2', 'assistant', nl, '11')]
    const s = fallback([br('b1', 'One', 'm2', 0, null, 'x', 3)], mm).files[0].content
    has(s, `\n${nl}\n`)
    has(s, '↳ 分支：[[#分支：One]]（錨點：「x」）')
  }
  {
    const code = 'pre\n```\ncode here\n```\npost'
    const at = code.indexOf('code')
    const mm = [msg('m1', 'user', 'q', '10'), msg('m2', 'assistant', code, '11')]
    const s = fallback([br('b1', 'One', 'm2', at, null, 'code', at + 4)], mm).files[0].content
    has(s, `\n${code}\n`)
    has(s, '↳ 分支：[[#分支：One]]（錨點：「code」）')
  }
  {
    const ic = 'use `foo bar` here'
    const at = ic.indexOf('foo')
    const mm = [msg('m1', 'user', 'q', '10'), msg('m2', 'assistant', ic, '11')]
    const s = fallback([br('b1', 'One', 'm2', at, null, 'foo', at + 3)], mm).files[0].content
    has(s, `\n${ic}\n`)
    has(s, '↳ 分支：[[#分支：One]]（錨點：「foo」）')
  }
  {
    const o = [
      br('b1', 'One', 'm2', i1, null, '重點片語', i1 + 4),
      br('b2', 'Two', 'm2', i1 + 2, null, '片語 B', i1 + 6),
    ]
    const s = fallback(o, m).files[0].content
    has(s, 'A [[#分支：One|重點片語]] B 另一段\n')
    assert.equal(s.split('↳').length - 1, 1)
    has(s, '↳ 分支：[[#分支：Two]]（錨點：「片語 B」）')
  }
  {
    const o = [...two, br('b3', 'Three', 'm2', null, null, 'zzz')]
    const s = fallback(o, m).files[0].content
    has(s, 'A [[#分支：One|重點片語]] B [[#分支：Two|另一段]]\n')
    has(s, '↳ 分支：[[#分支：Three]]（錨點：「zzz」）')
    assert.equal(s.split('↳').length - 1, 1)
  }
  {
    const o = [
      br('b1', 'One', 'm2', 0, null, 'x'),
      br('b9', 'Nine', 'c1', i1, 'b1', '重點片語', i1 + 4),
    ]
    const r = fallback(o, m, 'zip', 'markdown')
    const f = r.files.find((x) => x.path.endsWith('/分支/One.md')).content
    has(f, 'A [重點片語](Nine.md) B 另一段\n')
  }
}
console.log('inline ok')
