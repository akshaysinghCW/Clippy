import { lazy, Suspense, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { parseChartSpec } from '@shared/chartSpec'

// The chart library is large and only needed by answers with charts: load it on first use.
const ChartBlock = lazy(() => import('./ChartBlock').then((m) => ({ default: m.ChartBlock })))

// The agent's answers as Markdown (Stage 18). Safe by construction:
// - raw HTML in an answer is shown as text, never rendered (no rehype-raw);
// - the result is sanitised as well, in case anything slips through;
// - links open in the browser, and only http(s) and mailto links work;
// - images are never loaded (an answer could otherwise make the app fetch
//   any address); they're shown as a labelled link instead.

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function textOf(node: HastNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textOf).join('')
}

function safeHref(href: unknown): string | null {
  return typeof href === 'string' && /^(https?:|mailto:)/i.test(href) ? href : null
}

function CodeBlock({ code, children, language }: { code: string; children: React.ReactNode; language: string | null }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{language ?? 'text'}</span>
        <button
          className="link"
          onClick={() =>
            void window.clippy.copyText(code).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

const components: Components = {
  a: ({ href, children }) => {
    const safe = safeHref(href)
    return safe ? (
      <a href={safe} target="_blank" rel="noreferrer noopener" title={safe}>
        {children}
      </a>
    ) : (
      <span className="md-dead-link">{children}</span>
    )
  },
  img: ({ src, alt }) => {
    const label = alt || 'image'
    const safe = typeof src === 'string' && /^https:/i.test(src) ? src : null
    return safe ? (
      <a className="md-image" href={safe} target="_blank" rel="noreferrer noopener" title="Opens in your browser">
        [Image: {label}]
      </a>
    ) : (
      <span className="md-image">[Image: {label}]</span>
    )
  },
  pre: ({ node, children }) => {
    const code = (node as HastNode | undefined)?.children?.find((c) => c.tagName === 'code')
    const classes = (code?.properties?.className as string[] | undefined) ?? []
    const language = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length) ?? null
    const source = textOf(code).replace(/\n$/, '')
    if (language === 'chart') {
      const parsed = parseChartSpec(source)
      if ('error' in parsed) {
        return (
          <div className="chart-block chart-error">
            <p className="warn">{parsed.error}</p>
            <pre>{source}</pre>
          </div>
        )
      }
      return (
        <Suspense fallback={<div className="chart-block chart-loading">Drawing the chart…</div>}>
          <ChartBlock source={source} />
        </Suspense>
      )
    }
    return (
      <CodeBlock code={source} language={language}>
        {children}
      </CodeBlock>
    )
  },
  table: ({ children }) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  )
}

/** One answer's text, rendered. */
export function Markdown({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize, [rehypeHighlight, { detect: false, plainText: ['chart', 'text'] }]]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
