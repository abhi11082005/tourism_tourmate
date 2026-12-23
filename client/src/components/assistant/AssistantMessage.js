import { createElement as h, memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const styled = (tag, className) => ({ children, start }) =>
  h(tag, { className, ...(tag === 'ol' && start != null ? { start } : {}) }, children);
const heading = styled('p', 'mt-2 text-sm font-semibold');
const components = {
  p: styled('p', 'whitespace-pre-line break-words'),
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
  strong: styled('strong', 'font-semibold'),
  ul: styled('ul', 'list-disc space-y-1 pl-5'),
  ol: styled('ol', 'list-decimal space-y-1 pl-5'),
  li: styled('li', 'whitespace-pre-line break-words'),
  blockquote: styled('blockquote', 'border-l-2 border-sand-400 pl-2 italic'),
  code: styled('code', 'break-all rounded bg-black/5 px-1 py-0.5 text-xs dark:bg-white/10'),
  pre: styled('pre', 'max-w-full overflow-x-auto whitespace-pre rounded-lg bg-black/5 p-2 text-xs dark:bg-white/10'),
  table: ({ children }) => h('div', { className: 'max-w-full overflow-x-auto' },
    h('table', { className: 'w-full border-collapse text-left text-xs' }, children)),
  th: styled('th', 'border border-sand-300 p-1.5 font-semibold dark:border-ink-500'),
  td: styled('td', 'border border-sand-300 p-1.5 dark:border-ink-500'),
  hr: styled('hr', 'border-sand-300 dark:border-ink-500'),
  // Generated links are labels, not trusted navigation. Real actions use the server-built cards.
  a: styled('span', 'font-medium'),
};

// Only repair the displayed string. Keep the actual SSE output and stored history unchanged.
// A dangling emphasis marker is common at token boundaries (or after an interrupted stream).
export function repairAssistantMarkdown(raw, streaming = false) {
  let text = String(raw ?? '');
  {
    // A bare trailing delimiter has no visible content yet, even after an interrupted answer.
    // Preserve meaningful plain asterisks in saved messages; during streaming hide a single marker too.
    text = text.replace(streaming ? /(?:^|\s)(?:\*{1,3}|_{1,3}|~{1,2}|`{1,3})$/ : /(?:^|\s)(?:\*{2,3}|_{2,3}|~~)$/, '');
  }
  // A live fenced code block can render before the closing fence arrives.
  const fences = text.match(/^\s*```/gm) ?? [];
  if (fences.length % 2) return text + '\n```';
  const prose = text.replace(/^\s*```[\s\S]*?^\s*```[^\n]*/gm, '').replace(/`[^`\n]*`/g, '');
  const marks = ['**', '__', '~~', '`'];
  const open = [];
  for (const mark of marks) {
    const re = new RegExp('(?<!\\\\)' + mark.replace(/[.*+?^\$\{\}()|[\]\\]/g, '\\$&'), 'g');
    const hits = [...prose.matchAll(re)];
    if (hits.length % 2 && hits.length && /\S/.test(prose.slice(hits.at(-1).index + mark.length, hits.at(-1).index + mark.length + 1))) {
      open.push({ mark, at: hits.at(-1).index });
    }
  }
  return text + open.sort((a,b)=>b.at-a.at).map(x=>x.mark).join('');
}

function AssistantMessage({ text, streaming = false }) {
  return h('div', { className: 'min-w-0 space-y-2 leading-relaxed' },
    h(Markdown, {
      remarkPlugins: [remarkGfm],
      skipHtml: true,
      disallowedElements: ['img'],
      components,
    }, repairAssistantMarkdown(text, streaming)));
}

export default memo(AssistantMessage);
