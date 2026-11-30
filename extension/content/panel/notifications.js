// Short-lived notifications next to the panel: new page, new thread, thread resolved.
(function (root) {
  'use strict';

  const { codexRules } = root.ZetaCodex;
  const { escapeHtml } = root.ZetaCodex.panel;

  const VISIBLE_MILLISECONDS = 4000;

  function showNotification(container, title, text, kind) {
    const element = document.createElement('div');
    element.className = `toast${kind ? ` ${kind}` : ''}`;
    element.innerHTML = `<strong>${escapeHtml(title)}</strong>${escapeHtml(text)}`;
    container.appendChild(element);
    setTimeout(() => element.remove(), VISIBLE_MILLISECONDS);
  }

  // summary: what the service worker returned after analysing replies.
  function notifyAnalysisChanges(container, summary) {
    const describePage = (unlock) => `${unlock.character} · ${codexRules.findCategory(unlock.category).label}`;
    // Analysing past conversation can open many pages at once; one notification is enough then.
    if (summary.unlocked.length > 2) showNotification(container, '새 기억 해금', `${describePage(summary.unlocked[0])} 외 ${summary.unlocked.length - 1}칸`);
    else for (const unlock of summary.unlocked) showNotification(container, '새 기억 해금', describePage(unlock));
    for (const thread of summary.threads) showNotification(container, '새 떡밥', `${thread.character} · ${thread.title}`, 'thread');
    for (const thread of summary.resolved) showNotification(container, '떡밥 해소', `${thread.character} · ${thread.title}`, 'resolved');
  }

  Object.assign(root.ZetaCodex.panel, { showNotification, notifyAnalysisChanges });
})(globalThis);
