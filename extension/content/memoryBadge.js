// The only thing the extension keeps on Zeta's page between notices: a small "기억 5/12" chip
// in the top-right corner, outside the chat column. A dot marks memories found since the
// player last looked at the side panel; clicking the chip opens the side panel.
(function (root) {
  'use strict';

  // Three linked nodes, drawn like Zeta's white line icons.
  const GRAPH_ICON =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="4" cy="4" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="6" cy="12.5" r="2"/><path d="M5.9 4.5 10.1 5.5M4.6 5.9l.9 4.7M10.7 7.5 7.4 11.2"/></g></svg>';

  // onOpen(): the player asked for the side panel.
  function createMemoryBadge(shadowRoot, { onOpen }) {
    const button = document.createElement('button');
    button.className = 'memory-badge';
    button.hidden = true;
    shadowRoot.append(button);

    let progress = null; // { openPages, totalPages }, null outside a room
    let hasNewMemory = false;

    function render() {
      button.hidden = !progress;
      if (!progress) return;
      const count = `${progress.openPages}/${progress.totalPages}`;
      button.innerHTML = `${GRAPH_ICON}<span>기억</span><span class="count">${count}</span>${hasNewMemory ? '<span class="dot"></span>' : ''}`;
      button.setAttribute('aria-label', `기억 도감 열기, 열린 칸 ${count}${hasNewMemory ? ', 새 기억 있음' : ''}`);
    }

    function setProgress(nextProgress) {
      progress = nextProgress;
      render();
    }

    function setHasNewMemory(value) {
      hasNewMemory = value;
      render();
    }

    button.addEventListener('click', () => {
      setHasNewMemory(false);
      onOpen();
    });

    return { setProgress, setHasNewMemory };
  }

  root.ZetaCodex.createMemoryBadge = createMemoryBadge;
})(globalThis);
