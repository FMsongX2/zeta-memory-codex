// Content script entry on zeta-ai.io. The page keeps its focus on the chat: the extension
// only adds a small memory badge and, at quiet moments, a notice above the message box. The
// graph, codex and threads live in the side panel (sidepanel/), which asks this script for
// the room it shows. Room data lives in roomSession.js; the badge and notices in their own files.
(() => {
  'use strict';
  if (window.top !== window) return;

  const { createRoomSession, createMemoryBadge, createChatNotices, plotProgress, codexRules, suggestionNoticeRules: noticeRules } = globalThis.ZetaCodex;

  // Must match fetchInterceptor.js (a MAIN-world script cannot share code with this one).
  const INTERCEPTOR_MESSAGE_SOURCE = 'zeta-codex-fetch-interceptor';
  const CONTENT_SCRIPT_MESSAGE_SOURCE = 'zeta-codex-content-script';
  // Must match chatInputFiller.js, which reports typing from inside the chat iframe.
  const CHAT_INPUT_MESSAGE_SOURCE = 'zeta-codex-chat-input';
  const CHAT_FRAME_ORIGIN = 'https://frame.pingpong.ai';
  const ROOM_CHANGE_ANNOUNCE_DELAY = 200;

  // Shown in the side panel's footer.
  const analysisState = { isBusy: false, status: '' };
  let noticeState = noticeRules.createNoticeState();
  let noticeTimer = null;
  // Created at DOMContentLoaded; API responses can arrive before that, hence the ?. below.
  let badge = null;
  let notices = null;

  const session = createRoomSession({
    onChange: () => {
      updateBadge();
      announceRoomChange();
    },
    onReplyFinished: handleReplyFinished,
    onPlotLoaded: (plot, roomId) => sendToBackground({ type: 'rememberPlot', plot, roomId }),
  });
  const room = session.state;

  window.addEventListener('message', (event) => {
    if (event.source === window && event.data && event.data.source === INTERCEPTOR_MESSAGE_SOURCE) session.handleApiRecord(event.data.record);
    else if (event.origin === CHAT_FRAME_ORIGIN && event.data && event.data.source === CHAT_INPUT_MESSAGE_SOURCE) handleChatInputReport(event.data);
  });
  // fetchInterceptor.js runs earlier and may have seen the first API calls before this listener existed.
  window.postMessage({ source: CONTENT_SCRIPT_MESSAGE_SOURCE, type: 'replayRecentResponses' }, location.origin);

  function sendToBackground(message) {
    return chrome.runtime.sendMessage(message).catch((error) => ({ error: error.message }));
  }

  // The side panel redraws when the room it shows changes. Several changes in a row (plot,
  // persona, messages) are announced once.
  let announceTimer = null;
  function announceRoomChange() {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => sendToBackground({ type: 'roomSnapshotChanged' }), ROOM_CHANGE_ANNOUNCE_DELAY);
  }

  function setAnalysisState(changes) {
    Object.assign(analysisState, changes);
    announceRoomChange();
  }

  // ---------- analysis ----------

  // turns: [{ reply, userText }]. doneLabel names a batch ("지난 대화"); null for a live reply.
  // Returns the service worker's summary, or null when nothing was analysed.
  async function analyzeTurns(turns, doneLabel) {
    if (!room.plot) await session.restoreFromStorage(room.roomId || session.readRoomIdFromUrl());
    if (!room.plot) {
      setAnalysisState({ status: '방 정보를 아직 받지 못해 이번 답변을 건너뛰었습니다. 새로고침 후 다시 시도해 주세요.' });
      return null;
    }
    setAnalysisState({ isBusy: true });
    const roomId = room.roomId;
    const summary = await sendToBackground({ type: 'analyzeTurns', plot: room.plot, roomId, userName: room.userName, turns });
    // The player may have moved to another room meanwhile; that room starts clean.
    if (session.readRoomIdFromUrl() !== roomId) return null;
    if (summary.error && !summary.processed) {
      setAnalysisState({ isBusy: false, status: `추출 실패: ${summary.error}` });
      return null;
    }
    const found = `기억 ${summary.added.length}개, 관계 ${summary.relations.length}개, 떡밥 ${summary.threads.length}개`;
    const status = doneLabel ? `${doneLabel}: 답변 ${summary.processed}개에서 ${found}를 찾았습니다.` : `마지막 답변에서 ${found}를 찾았습니다.`;
    setAnalysisState({ isBusy: false, status: summary.error ? `${status} ${summary.error}` : status });
    if (summary.added.length || summary.relations.length || summary.threads.length || summary.resolved.length) badge?.setHasNewMemory(true);
    return summary;
  }

  function analyzePastConversation() {
    const turns = session.listUnanalyzedTurns();
    if (!turns.length || analysisState.isBusy) return false;
    setAnalysisState({ status: `지난 대화 ${turns.length}개를 살펴보는 중입니다.` });
    analyzeTurns(turns, '지난 대화');
    return true;
  }

  // ---------- notices over the chat ----------

  // One short note per kind, so a reply that opens several pages interrupts only once.
  function announceAnalysisChanges(summary) {
    const describe = (items, describeItem, unit) => (items.length > 1 ? `${describeItem(items[0])} 외 ${items.length - 1}${unit}` : describeItem(items[0]));
    const describePage = (unlock) => `${unlock.character} · ${codexRules.findCategory(unlock.category).label}`;
    const describeThread = (thread) => `${thread.character} · ${thread.title}`;
    if (summary.unlocked.length) notices?.showNote('새 기억', describe(summary.unlocked, describePage, '칸'));
    if (summary.resolved.length) notices?.showNote('떡밥 해소', describe(summary.resolved, describeThread, '개'), 'resolved');
  }

  async function handleReplyFinished(turn) {
    noticeState = noticeRules.recordReplyFinished(noticeState, turn.reply.id, Date.now());
    notices?.hideSuggestions();
    const summary = await analyzeTurns([turn], null);
    if (!summary) return;
    announceAnalysisChanges(summary);
    noticeState = noticeRules.recordAnalysisFinished(noticeState, turn.reply.id);
    scheduleSuggestionNotice();
  }

  // report: { type: 'playerTyping', hasDraft } or { type: 'inputPosition', top } from the iframe.
  function handleChatInputReport(report) {
    if (report.type === 'inputPosition') return notices?.setInputTopInFrame(report.top);
    if (report.type !== 'playerTyping') return;
    noticeState = noticeRules.recordPlayerTyping(noticeState, Date.now(), report.hasDraft);
    notices?.hideSuggestions();
    scheduleSuggestionNotice();
  }

  function scheduleSuggestionNotice() {
    clearTimeout(noticeTimer);
    const wait = noticeRules.millisecondsUntilNotice(noticeState, Date.now(), noticeRules.readNoticeSettings(room.settings));
    if (wait !== null) noticeTimer = setTimeout(showSuggestionNotice, wait);
  }

  function showSuggestionNotice() {
    // Settings or typing may have changed since the timer was set.
    if (noticeRules.millisecondsUntilNotice(noticeState, Date.now(), noticeRules.readNoticeSettings(room.settings)) !== 0) return scheduleSuggestionNotice();
    const suggestions = (room.graph && room.graph.suggestions) || [];
    if (!suggestions.length) return;
    noticeState = noticeRules.recordNoticeShown(noticeState);
    notices?.showSuggestions(suggestions);
  }

  // The player edits and sends the question; nothing is sent here.
  async function putQuestionInChatBox(question) {
    const result = await sendToBackground({ type: 'putQuestionInChatBox', text: question });
    if (!result.filled) notices?.showNote('입력창을 찾지 못했습니다', question);
  }

  // ---------- badge and side panel ----------

  function updateBadge() {
    if (!badge) return;
    if (!session.readRoomIdFromUrl() || !room.plot) return badge.setProgress(null);
    const characters = plotProgress.listPlotCharacters(room.plot, room.graph, room.userName);
    badge.setProgress(plotProgress.summarizeOpenPages(characters, room.graph));
  }

  // What the side panel needs besides the stored graph, which it reads itself.
  function buildRoomSnapshot() {
    const roomId = session.readRoomIdFromUrl();
    if (!roomId) return { roomId: null };
    return {
      roomId,
      plot: room.plot,
      userName: room.userName,
      unanalyzedTurnCount: room.plot ? session.listUnanalyzedTurns().length : 0,
      isBusy: analysisState.isBusy,
      status: analysisState.status,
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message) return false;
    if (message.type === 'getRoomSnapshot') sendResponse(buildRoomSnapshot());
    else if (message.type === 'analyzePastConversation') sendResponse({ started: analyzePastConversation() });
    else if (message.type === 'sidePanelShown') badge?.setHasNewMemory(false);
    return false;
  });

  // A shadow root keeps Zeta's styles and the extension's styles from affecting each other.
  function createPageWidgets() {
    const host = document.createElement('div');
    host.id = 'zeta-memory-codex';
    const shadow = host.attachShadow({ mode: 'open' });
    for (const path of ['theme/zetaTheme.css', 'content/pageWidgets.css']) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL(path);
      shadow.append(link);
    }
    badge = createMemoryBadge(shadow, { onOpen: () => sendToBackground({ type: 'openSidePanel' }) });
    notices = createChatNotices(shadow, { onPickQuestion: putQuestionInChatBox });
    document.documentElement.appendChild(host);
    updateBadge();
  }

  // Zeta changes rooms without a page load, so the URL is polled.
  let lastSeenRoomId = room.roomId;
  function watchForRoomChange() {
    const roomId = session.readRoomIdFromUrl();
    if (roomId === lastSeenRoomId) return;
    lastSeenRoomId = roomId;
    clearTimeout(noticeTimer);
    noticeState = noticeRules.createNoticeState();
    notices?.hideSuggestions();
    badge?.setHasNewMemory(false);
    analysisState.status = '';
    session.resetForRoom(roomId);
    updateBadge();
    announceRoomChange();
  }

  function start() {
    createPageWidgets();
    setInterval(watchForRoomChange, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
