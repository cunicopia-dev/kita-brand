/**
 * Document templating for kita-brand PDFs.
 *
 * The {{placeholder}} syntax the rest of kita-brand uses, plus the three
 * things a document needs that a one-row card does not:
 *
 *   {{key}} / {{a.b.c}}      value, HTML-escaped (names like "O'Neil & Co" stay safe)
 *   {{{key}}}                value, raw (trusted HTML only)
 *   {{#list}}...{{/list}}    repeat for each array item; for a truthy scalar or
 *                            object, render once; for a falsy value (false,
 *                            0, "", null, missing) or [], skip
 *   {{^list}}...{{/list}}    render only when the key is false, missing or empty
 *   {{.}}                    the current item (arrays of plain strings)
 *
 * Inside a section, keys resolve against the current item first, then walk
 * out to the enclosing data. A key that resolves nowhere renders as the
 * literal {{key}} and logs a warning, so a missing field is visible on the
 * page instead of silently blank. That matches generate.js.
 *
 * Deterministic: no clock, no randomness, no locale-dependent formatting.
 * Format dates and numbers in the data, not here.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ESCAPES[ch]);
}

const TAG = /\{\{(\{)?\s*([#^/]?)\s*([^{}]+?)\s*\}?\}\}/g;

function parse(src) {
  const root = { children: [] };
  const stack = [root];
  let last = 0;
  for (const m of src.matchAll(TAG)) {
    const [whole, triple, sigil, name] = m;
    const top = stack[stack.length - 1];
    if (m.index > last) top.children.push({ type: 'text', value: src.slice(last, m.index) });
    last = m.index + whole.length;
    if (sigil === '#' || sigil === '^') {
      const node = { type: sigil === '#' ? 'section' : 'inverted', name, children: [] };
      top.children.push(node);
      stack.push(node);
    } else if (sigil === '/') {
      if (stack.length === 1 || top.name !== name) {
        throw new Error(`Template error: {{/${name}}} closes ${stack.length === 1 ? 'nothing' : `{{#${top.name}}}`}`);
      }
      stack.pop();
    } else {
      top.children.push({ type: triple ? 'raw' : 'var', name, source: whole });
    }
  }
  if (stack.length > 1) throw new Error(`Template error: {{#${stack[stack.length - 1].name}}} is never closed`);
  if (last < src.length) root.children.push({ type: 'text', value: src.slice(last) });
  return root.children;
}

const MISSING = Symbol('missing');

function lookup(contexts, name) {
  if (name === '.') return contexts[contexts.length - 1];
  const parts = name.split('.');
  for (let i = contexts.length - 1; i >= 0; i--) {
    const ctx = contexts[i];
    if (ctx !== null && typeof ctx === 'object' && parts[0] in ctx) {
      let value = ctx;
      for (const part of parts) {
        if (value === null || value === undefined || typeof value !== 'object' || !(part in value)) return MISSING;
        value = value[part];
      }
      return value;
    }
  }
  return MISSING;
}

// JavaScript falsiness (so {{#list.length}} skips an empty list), plus [].
function isEmpty(value) {
  return value === MISSING || !value || (Array.isArray(value) && value.length === 0);
}

function renderNodes(nodes, contexts, warn) {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      out += node.value;
    } else if (node.type === 'var' || node.type === 'raw') {
      const value = lookup(contexts, node.name);
      if (value === MISSING) {
        warn(node.name);
        out += node.source;
      } else if (value !== null && value !== undefined) {
        out += node.type === 'raw' ? String(value) : escapeHtml(value);
      }
    } else if (node.type === 'section') {
      const value = lookup(contexts, node.name);
      if (isEmpty(value)) continue;
      if (Array.isArray(value)) {
        for (const item of value) out += renderNodes(node.children, [...contexts, item], warn);
      } else {
        out += renderNodes(node.children, typeof value === 'object' ? [...contexts, value] : contexts, warn);
      }
    } else if (node.type === 'inverted') {
      if (isEmpty(lookup(contexts, node.name))) out += renderNodes(node.children, contexts, warn);
    }
  }
  return out;
}

/**
 * Render a template string against a data object.
 * options.onMissing(name) is called once per unresolved key (default: console.warn).
 */
export function renderTemplate(src, data, options = {}) {
  const seen = new Set();
  const onMissing = options.onMissing || (name => console.warn(`  ⚠️  Unknown placeholder: {{${name}}}`));
  const warn = name => {
    if (!seen.has(name)) { seen.add(name); onMissing(name); }
  };
  return renderNodes(parse(src), [data ?? {}], warn);
}
