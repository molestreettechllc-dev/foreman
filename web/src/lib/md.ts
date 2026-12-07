// Tiny safe markdown: escape first, then format. Output is only ever built from escaped text.
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => (/^(https?:\/\/)/.test(u) ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t))

export function md(src: string): string {
  let out = '', list: 'ul' | 'ol' | null = null, code: string | null = null
  const close = () => { if (list) { out += `</${list}>`; list = null } }
  for (const line of (src || '').split('\n')) {
    if (code !== null) { if (/^```/.test(line)) { out += `<pre><code>${esc(code)}</code></pre>`; code = null } else code += line + '\n'; continue }
    if (/^```/.test(line)) { close(); code = ''; continue }
    let m
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { close(); out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; continue }
    if ((m = line.match(/^\s*[-*] \[( |x|X)\] (.*)$/))) { if (list !== 'ul') { close(); out += '<ul class="checks">'; list = 'ul' } out += `<li>${m[1] !== ' ' ? '✓' : '○'} ${inline(m[2])}</li>`; continue }
    if ((m = line.match(/^\s*[-*] (.*)$/))) { if (list !== 'ul') { close(); out += '<ul>'; list = 'ul' } out += `<li>${inline(m[1])}</li>`; continue }
    if ((m = line.match(/^\s*\d+\. (.*)$/))) { if (list !== 'ol') { close(); out += '<ol>'; list = 'ol' } out += `<li>${inline(m[1])}</li>`; continue }
    if (/^>\s?/.test(line)) { close(); out += `<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`; continue }
    if (!line.trim()) { close(); continue }
    close(); out += `<p>${inline(line)}</p>`
  }
  close()
  if (code !== null) out += `<pre><code>${esc(code)}</code></pre>`
  return out
}
