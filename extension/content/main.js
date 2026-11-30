// Content script entry on zeta-ai.io: wires intercepted API responses, the service worker
// and the panel together. Room data lives in roomSession.js, what the panel shows in
// panelModel.js, and the HTML of each panel section in content/panel/.
(() => {
  'use strict';
  if (window.top !== window) return;

  const { createRoomSession, panelModel, panel } = globalThis.ZetaCodex;

  // Must match fetchInterceptor.js (a MAIN-world script cannot share code with this one).
  const INTERCEPTOR_MESSAGE_SOURCE = 'zeta-codex-fetch-interceptor';
  const CONTENT_SCRIPT_MESSAGE_SOURCE = 'zeta-codex-content-script';
  // Zeta's chat column is about 480px wide in the middle; below this width the panel would cover it.
  const MIN_WIDTH_FOR_OPEN_PANEL = 1100;
  const FRESH_HIGHLIGHT_MILLISECONDS = 1500;

  // Panel-only state; room data lives in the session.
  const panelState = {
    selectedName: null,
    activeView: 'graph', // graph | codex | threads
    selectedNodeId: null,
    isCollapsed: window.innerWidth < MIN_WIDTH_FOR_OPEN_PANEL,
    openQuoteKeys: new Set(),
    freshPageKeys: new Set(), // "name:category" pages opened a moment ago, for the highlight
    status: '',
    isBusy: false,
  };
  let panelContainer = null; // set by createPanelHost
  let notificationArea = null;

  const session = createRoomSession({
    onChange: ({ isNewPlot } = {}) => {
      if (isNewPlot) panelState.selectedName = null;
      renderPanel();
    },
    onReplyFinished: (turn) => analyzeTurns([turn], null),
    onPlotLoaded: (plot, roomId) => sendToBackground({ type: 'rememberPlot', plot, roomId }),
  });
  const room = session.state;

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== INTERCEPTOR_MESSAGE_SOURCE) return;
    session.handleApiRecord(event.data.record);
  });
  // fetchInterceptor.js runs earlier and may have seen the first API calls before this listener existed.
  window.postMessage({ source: CONTENT_SCRIPT_MESSAGE_SOURCE, type: 'replayRecentResponses' }, location.origin);

  function sendToBackground(message) {
    return chrome.runtime.sendMessage(message).catch((error) => ({ error: error.message }));
  }

  // ---------- actions ----------

  // turns: [{ reply, userText }]. doneLabel names a batch ("지난 대화"); null for a live reply.
  async function analyzeTurns(turns, doneLabel) {
    if (!room.plot) await session.restoreFromStorage(room.roomId || session.readRoomIdFromUrl());
    if (!room.plot) {
      panelState.status = '방 정보를 아직 받지 못해 이번 답변을 건너뛰었습니다. 새로고침 후 다시 시도해 주세요.';
      return renderPanel();
    }
    panelState.isBusy = true;
    renderPanel();
    const summary = await sendToBackground({ type: 'analyzeTurns', plot: room.plot, roomId: room.roomId, userName: room.userName, turns });
    panelState.isBusy = false;
    if (summary.error && !summary.processed) {
      panelState.status = `추출 실패: ${summary.error}`;
      return renderPanel();
    }
    for (const unlock of summary.unlocked) panelState.freshPageKeys.add(`${unlock.character}:${unlock.category}`);
    if (notificationArea) panel.notifyAnalysisChanges(notificationArea, summary);
    const lastChanged = [...summary.unlocked, ...summary.resolved].pop();
    if (lastChanged) panelState.selectedName = lastChanged.character;
    const found = `기억 ${summary.added.length}개, 관계 ${summary.relations.length}개, 떡밥 ${summary.threads.length}개`;
    panelState.status = doneLabel ? `${doneLabel}: 답변 ${summary.processed}개에서 ${found}를 찾았습니다.` : `마지막 답변에서 ${found}를 찾았습니다.`;
    if (summary.error) panelState.status += ` ${summary.error}`;
    setTimeout(() => panelState.freshPageKeys.clear(), FRESH_HIGHLIGHT_MILLISECONDS);
    renderPanel();
  }

  function analyzePastConversation() {
    const turns = panelModel.listUnanalyzedTurns(room);
    if (!turns.length) return;
    panelState.status = `지난 대화 ${turns.length}개를 살펴보는 중입니다.`;
    analyzeTurns(turns, '지난 대화');
  }

  // The player edits and sends the question; nothing is sent here.
  async function putQuestionInChatBox(question) {
    const result = await sendToBackground({ type: 'putQuestionInChatBox', text: question });
    panelState.status = result.filled ? '입력창에 질문을 넣었습니다. 다듬어서 보내 보세요.' : `입력창을 찾지 못했습니다. 이렇게 물어보세요: ${question}`;
    renderPanel();
  }

  function handlePanelAction(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, name, view, nodeId, quoteKey, question } = target.dataset;
    if (action === 'analyzePastConversation') return analyzePastConversation();
    if (action === 'putQuestionInChatBox') return putQuestionInChatBox(question);
    if (action === 'openOptions') sendToBackground({ type: 'openOptions' });
    else if (action === 'collapse') panelState.isCollapsed = true;
    else if (action === 'expand') panelState.isCollapsed = false;
    else if (action === 'selectView') panelState.activeView = view;
    else if (action === 'toggleNode') panelState.selectedNodeId = panelState.selectedNodeId === nodeId ? null : nodeId;
    else if (action === 'selectCharacter') {
      panelState.selectedName = name;
      panelState.selectedNodeId = null;
    } else if (action === 'toggleQuote') {
      if (panelState.openQuoteKeys.has(quoteKey)) panelState.openQuoteKeys.delete(quoteKey);
      else panelState.openQuoteKeys.add(quoteKey);
    }
    renderPanel();
  }

  // ---------- panel host ----------

  // A shadow root keeps Zeta's styles and the panel's styles from affecting each other.
  function createPanelHost() {
    const host = document.createElement('div');
    host.id = 'zeta-memory-codex';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('content/panel/panel.css')}">
      <div class="view"></div><div class="toasts" role="status"></div>`;
    panelContainer = shadow.querySelector('.view');
    notificationArea = shadow.querySelector('.toasts');
    shadow.addEventListener('click', handlePanelAction);
    // Graph nodes are SVG groups with role="button"; this makes them work from the keyboard too.
    shadow.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"][data-action]')) {
        event.preventDefault();
        handlePanelAction(event);
      }
    });
    document.documentElement.appendChild(host);
    renderPanel();
  }

  function renderPanel() {
    if (!panelContainer) return;
    if (!session.readRoomIdFromUrl()) {
      panelContainer.innerHTML = '';
      return;
    }
    notificationArea.classList.toggle('below', panelState.isCollapsed);
    panelContainer.innerHTML = panel.renderPanel(panelModel.buildPanelModel(room, panelState));
  }

  // Zeta changes rooms without a page load, so the URL is polled.
  let lastSeenRoomId = room.roomId;
  function watchForRoomChange() {
    const roomId = session.readRoomIdFromUrl();
    if (roomId === lastSeenRoomId) return;
    lastSeenRoomId = roomId;
    panelState.status = '';
    session.resetForRoom(roomId);
    renderPanel();
  }

  function start() {
    createPanelHost();
    setInterval(watchForRoomChange, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
