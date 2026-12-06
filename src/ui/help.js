export function createHelp(root) {
  const button = root.querySelector('[data-role="help-open"]');
  const dialog = root.querySelector('[data-role="help-dialog"]');
  const close = root.querySelector('[data-role="help-close"]');
  if (!button || !dialog || !close) return null;
  const open = () => { if (!dialog.open) dialog.showModal(); };
  const dismiss = () => dialog.close();
  const restoreFocus = () => button.focus();
  // Native Escape still closes the modal, without changing district/brush state.
  const onKeyDown = event => { if (event.key === 'Escape') event.stopPropagation(); };
  button.addEventListener('click', open);
  close.addEventListener('click', dismiss);
  dialog.addEventListener('close', restoreFocus);
  dialog.addEventListener('keydown', onKeyDown);
  return {
    destroy() {
      button.removeEventListener('click', open);
      close.removeEventListener('click', dismiss);
      dialog.removeEventListener('close', restoreFocus);
      dialog.removeEventListener('keydown', onKeyDown);
      if (dialog.open) dialog.close();
    },
  };
}
