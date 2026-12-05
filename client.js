/**
 * Browser module for dsh-tech-writer.
 *
 * `/write` emits multi-line output the reader is meant to read (help tables,
 * audit reports, intent overviews), but the generic command card folds every
 * multi-line result behind a click. This module replaces only the `write` key
 * of the keyed `conversation.chat.commandview` slot with a card that opens
 * successful output by default; errors stay folded behind their first line so
 * a failure never floods the transcript.
 *
 * React and the UI primitives come from the browser module table; nothing is
 * bundled here. Text goes through the Client locale service (see locale/).
 */
window.__ModuleLoader__.load({
  id: 'dsh-tech-writer',
  factory(require) {
    const React = require('react');
    const { DisclosureRow, IconEditOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');

    const NS = 'tech-writer';
    const COMMAND_KEY = 'write';

    const css = {
      root: 'dsh-tech-writer-command',
    };
    const style = React.createElement('style', { key: 'tech-writer-command-style' }, `
.${css.root}{display:flex;flex-direction:column}
.${css.root} .tw-sep{flex:none;width:2px;height:2px;margin:0 8px;border-radius:1px;background:var(--dsw-alias-label-caption)}
.${css.root} .tw-summary{min-width:0;overflow:hidden;flex:1 1 auto;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-overflow:ellipsis;white-space:nowrap}
.${css.root} .tw-summary[data-error]{color:var(--dsw-alias-state-error-primary)}
.${css.root} .tw-body{margin:4px 0 4px 4px;padding:12px 16px;overflow:auto;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-primary);font:var(--dsw-font-markdown-code-block-small);white-space:pre-wrap}
.${css.root} .tw-body[data-error]{color:var(--dsw-alias-state-error-primary)}
`);

    /**
     * Command card for `/write`.
     * @param props - `{ node, t }` from the commandview slot runtime.
     *   `node.outcome` is null while running, else `{ kind, text? }`.
     */
    function WriteCommandCard({ node, t }) {
      const text = node.outcome?.text;
      const body = text !== undefined && text.includes('\n') ? text : null;
      const failed = node.outcome?.kind === 'error';
      const running = node.outcome === null;
      // Successful multi-line output is the payload, not a log: open it until
      // the reader folds it. Failures stay folded behind the first line.
      const [userToggled, setUserToggled] = React.useState(false);
      const [manualOpen, setManualOpen] = React.useState(false);
      const open = !running && body !== null && (userToggled ? manualOpen : !failed);
      const summary = running
        ? t('command.running')
        : (text ?? (failed ? t('command.failed') : t('command.done')));
      return React.createElement(
        'div',
        { className: css.root, 'data-state': running ? 'running' : failed ? 'error' : 'ok' },
        style,
        React.createElement(
          DisclosureRow,
          {
            icon: React.createElement(IconEditOutlineRegular, { size: 14 }),
            title: node.name ?? t('command.title'),
            running,
            open,
            expandable: body !== null,
            expandOnRowClick: true,
            keepContentWhenOpen: true,
            onToggle: () => {
              setUserToggled(true);
              setManualOpen((value) => !open);
            },
            collapsedContent: React.createElement(
              React.Fragment,
              null,
              React.createElement('span', { className: 'tw-sep', 'data-shimmer-decoration': true, 'aria-hidden': true }),
              React.createElement('span', { className: 'tw-summary', 'data-error': failed || undefined }, summary),
            ),
          },
          open && body !== null
            ? React.createElement('pre', { className: 'tw-body', 'data-error': failed || undefined }, body)
            : null,
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.locale.register(NS, {
          zh: { 'command.title': '写作', 'command.running': '执行中', 'command.done': '已完成', 'command.failed': '执行失败' },
          en: { 'command.title': 'Writing', 'command.running': 'Running', 'command.done': 'Done', 'command.failed': 'Failed' },
        });
        ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register(
          { name: 'conversation.chat.commandview', key: COMMAND_KEY, locale: NS },
          WriteCommandCard,
        ));
      },
    };
  },
});
