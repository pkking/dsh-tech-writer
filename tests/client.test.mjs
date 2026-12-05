/**
 * Browser module contract test for client.js (the `/write` command card).
 * Runs the module's factory against a minimal React stub (no react install
 * needed) and drives the open/fold state machine plus the slot wiring.
 *
 * Run: node --test tests/client.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('client.js: /write card opens successful output by default; slot wired to key "write"', () => {

let hooks = [], cursor = 0;
const React = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  useState: (init) => {
    const i = cursor++;
    if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init;
    return [hooks[i], (v) => { hooks[i] = typeof v === 'function' ? v(hooks[i]) : v; }];
  },
};
const DisclosureRow = ({ open, children, collapsedContent }) => ({ open, content: open ? children : collapsedContent });
const primitives = { DisclosureRow, IconEditOutlineRegular: () => ({ type: 'i' }) };

let loaded;
globalThis.window = { __ModuleLoader__: { load: (m) => { loaded = m; } } };
eval(readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8'));
const mod = loaded.factory((id) => (id === 'react' ? React : id === '@deepseek-ai/dsh-client-ui-primitives' ? primitives : (() => { throw new Error(id); })()));

const reg = { locale: [], injects: [] };
let registerOpts;
mod.apply({
  locale: { register: (ns, d) => reg.locale.push([ns, Object.keys(d)]) },
  slots: { inject: (slot, fn) => reg.injects.push([slot, fn]), register: (o, C) => { registerOpts = o; return C; } },
});
reg.injects[0][1]();
assert.deepEqual(mod.inject, ['slots', 'locale']);
assert.deepEqual(reg.locale, [['tech-writer', ['zh', 'en']]]);
assert.equal(reg.injects[0][0], 'conversation.chat.commandview');
assert.equal(registerOpts.key, 'write');
assert.equal(registerOpts.locale, 'tech-writer');
const Card = reg.injects[0][1]();

const t = (k) => k;
const rowOf = (r) => r.children.find((c) => c && c.type === DisclosureRow);
// Each step: fresh render pass (cursor reset), then click via THAT render's closure.
function drive(outcome, clicks) {
  hooks = []; cursor = 0;
  let r = Card({ node: { name: 'write', outcome }, t });
  const states = [rowOf(r).props.open];
  for (let i = 0; i < clicks; i++) {
    const expandable = rowOf(r).props.expandable;
    if (expandable) rowOf(r).props.onToggle();
    cursor = 0; r = Card({ node: { name: 'write', outcome }, t });
    states.push(rowOf(r).props.open);
  }
  return states;
}
const expect = (label, got, want) => assert.deepEqual(got, want, label);
expect('running',            drive(null, 2),                                           [false, false, false]);
expect('success multiline',  drive({ kind: 'success', text: 'a\nb' }, 3),             [true, false, true, false]);
expect('success single-line',drive({ kind: 'success', text: 'ok' }, 2),               [false, false, false]);
expect('error multiline',    drive({ kind: 'error', text: 'boom\ntrace' }, 3),        [false, true, false, true]);
});
