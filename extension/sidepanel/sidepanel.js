// Side panel entry: the knowledge graph, codex and threads of the Zeta room open in the
// active tab, kept out of the chat so the page itself stays on the conversation.
// The room (plot, persona, unanalysed replies, analysis status) comes from that tab's content
// script (content/main.js); the graph and settings are read from chrome.storage directly.
(() => {
  'use strict';

  const { panel, panelModel, knowledgeGraph, plotProgress } = globalThis.ZetaCodex;

  const FRESH_HIGHLIGHT_MILLISECONDS = 1500;
  const container = document.getElementById('panel');

  // Panel-only state; room data lives in the tab.
  const panelState = {
    selectedName: null,
    activeView: 'graph', // graph | codex | threads
    selectedNodeId: null,
    openQuoteKeys: new Set(),
    freshPageKeys: new Set(), // "name:category" pages opened a moment ago, for the highlight
    status: '', // result of the panel's own last action; the tab's status otherwise
  };
  // tabId: the active tab. room: its snapshot, null outside a Zeta room.
  const view = { tabId: null, room: null, graph: null, settings: {} };

  // Redrawing replaces the HTML, so the scroll of the body and of the character tabs (one row
  // that scrolls sideways when the plot has many characters) is carried over.
  function render() {
    const scrollOf = (selector) => (container.querySelector(selector) || {}).scrollTop || 0;
    const bodyScroll = scrollOf('.body');
    const tabsScroll = (container.querySelector('.tabs') || {}).scrollLeft || 0;
    container.innerHTML = panel.renderPanel(panelModel.buildPanelModel(view, panelState));
    const body = container.querySelector('.body');
    const tabs = container.querySelector('.tabs');
    if (body) body.scrollTop = bodyScroll;
    if (tabs) tabs.scrollLeft = tabsScroll;
    const selectedTab = container.querySelector('.tab[aria-pressed="true"]');
    if (selectedTab) selectedTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Rejects when the tab has no content script (not Zeta, or opened before installing).
  async function requestRoomSnapshot(tabId) {
    try {
      const snapshot = await chrome.tabs.sendMessage(tabId, { type: 'getRoomSnapshot' }, { frameId: 0 });
      return snapshot && snapshot.roomId ? snapshot : null;
    } catch {
      return null;
    }
  }

  async function loadGraph(plotId) {
    const key = `codex:${plotId}`;
    const stored = (await chrome.storage.local.get(key))[key];
    return stored ? knowledgeGraph.fillMissingGraphFields(stored) : null;
  }

  async function refresh() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tab ? tab.id : null;
    const room = tabId === null ? null : await requestRoomSnapshot(tabId);
    const previousPlotId = view.room && view.room.plot && view.room.plot.id;
    const plotId = room && room.plot && room.plot.id;
    if (tabId !== view.tabId || plotId !== previousPlotId) {
      panelState.selectedName = null;
      panelState.selectedNodeId = null;
      panelState.status = '';
      // The player is looking at this room's memories now; the badge's dot can go.
      if (room) chrome.tabs.sendMessage(tabId, { type: 'sidePanelShown' }, { frameId: 0 }).catch(() => {});
    }
    if (room && view.room && room.status !== view.room.status) panelState.status = '';
    view.tabId = tabId;
    view.room = room;
    view.graph = plotId ? await loadGraph(plotId) : null;
    render();
  }

  // Pages that the new graph opens get a short highlight in the codex.
  function highlightNewlyOpenedPages(previousGraph, nextGraph) {
    const { plot, userName } = view.room;
    const openBefore = new Set(plotProgress.listOpenPageKeys(plotProgress.listPlotCharacters(plot, previousGraph, userName), previousGraph));
    const openNow = plotProgress.listOpenPageKeys(plotProgress.listPlotCharacters(plot, nextGraph, userName), nextGraph);
    for (const key of openNow) if (!openBefore.has(key)) panelState.freshPageKeys.add(key);
    setTimeout(() => panelState.freshPageKeys.clear(), FRESH_HIGHLIGHT_MILLISECONDS);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) view.settings = { ...changes.settings.newValue };
    const graphKey = view.room && view.room.plot && `codex:${view.room.plot.id}`;
    const graphChange = graphKey && changes[graphKey];
    if (graphChange) {
      const nextGraph = graphChange.newValue ? knowledgeGraph.fillMissingGraphFields(graphChange.newValue) : null;
      highlightNewlyOpenedPages(view.graph, nextGraph);
      view.graph = nextGraph;
    }
    if (changes.settings || graphChange) render();
  });

  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message && message.type === 'roomSnapshotChanged' && sender.tab && sender.tab.id === view.tabId) refresh();
    return false;
  });
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (tabId === view.tabId && changeInfo.status === 'complete') refresh();
  });

  // ---------- actions ----------

  // The player edits and sends the question; nothing is sent here.
  async function putQuestionInChatBox(question) {
    let answer = null;
    try {
      answer = await chrome.tabs.sendMessage(view.tabId, { type: 'fillChatInput', text: question });
    } catch {
      // no frame answered
    }
    panelState.status = answer && answer.filled ? '입력창에 질문을 넣었습니다. 다듬어서 보내 보세요.' : `입력창을 찾지 못했습니다. 이렇게 물어보세요: ${question}`;
    render();
  }

  function handlePanelAction(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, name, view: viewId, nodeId, quoteKey, question } = target.dataset;
    if (action === 'putQuestionInChatBox') return putQuestionInChatBox(question);
    if (action === 'openOptions') return chrome.runtime.openOptionsPage();
    if (action === 'analyzePastConversation') {
      panelState.status = '';
      return chrome.tabs.sendMessage(view.tabId, { type: 'analyzePastConversation' }, { frameId: 0 }).catch(() => {});
    }
    if (action === 'selectView') panelState.activeView = viewId;
    else if (action === 'toggleNode') panelState.selectedNodeId = panelState.selectedNodeId === nodeId ? null : nodeId;
    else if (action === 'selectCharacter') {
      panelState.selectedName = name;
      panelState.selectedNodeId = null;
    } else if (action === 'toggleQuote') {
      if (panelState.openQuoteKeys.has(quoteKey)) panelState.openQuoteKeys.delete(quoteKey);
      else panelState.openQuoteKeys.add(quoteKey);
    }
    render();
  }

  container.addEventListener('click', handlePanelAction);
  // Graph nodes are SVG groups with role="button"; this makes them work from the keyboard too.
  container.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"][data-action]')) {
      event.preventDefault();
      handlePanelAction(event);
    }
  });

  chrome.storage.local.get('settings').then(({ settings }) => {
    view.settings = { ...settings };
    refresh();
  });
})();
