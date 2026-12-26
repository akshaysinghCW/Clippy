import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../../src/renderer/src/components/Markdown'

const html = (text: string): string => renderToStaticMarkup(<Markdown text={text} />)

describe('Markdown answers', () => {
  it('renders headings, lists, tables and coloured code', () => {
    const out = html('# Title\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1\n```')
    expect(out).toContain('<h1>Title</h1>')
    expect(out).toContain('<li>one</li>')
    expect(out).toContain('<table>')
    expect(out).toContain('hljs-keyword')
    expect(out).toContain('Copy')
  })

  it('shows raw HTML as text and never renders scripts', () => {
    const out = html('Hello <script>alert(1)</script> <img src=x onerror=alert(1)>')
    expect(out).not.toMatch(/<script/i)
    expect(out).not.toMatch(/onerror/i)
    expect(out).not.toMatch(/<img/i)
  })

  it('only keeps http(s) and mailto links, opening in the browser', () => {
    expect(html('[site](https://example.com)')).toContain('href="https://example.com" target="_blank" rel="noreferrer noopener"')
    expect(html('[mail](mailto:a@b.co)')).toContain('href="mailto:a@b.co"')
    const bad = html('[x](javascript:alert(1)) [y](file:///etc/passwd)')
    expect(bad).not.toContain('javascript:')
    expect(bad).not.toContain('file:')
  })

  it('never loads images from an answer', () => {
    const out = html('![chart](https://example.com/a.png) ![local](file:///x.png)')
    expect(out).not.toMatch(/<img/i)
    expect(out).toContain('[Image: chart]')
    expect(out).toContain('href="https://example.com/a.png"')
    expect(out).toContain('[Image: local]')
    expect(out).not.toContain('file:///x.png')
  })

  it('draws chart blocks, and shows a note for broken ones', () => {
    expect(html('```chart\n{"type":"bar","x":"m","series":[{"key":"v"}],"data":[{"m":"Jan","v":1}]}\n```')).toContain('chart-block')
    expect(html('```chart\n{broken\n```')).toContain('isn’t valid JSON')
  })
})
