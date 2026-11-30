// When the suggestion notice over the chat may appear, and how its cards are paged.
// The notice must not compete with the conversation, so it waits until the reply is analysed
// and the player has been idle for a while, disappears as soon as they type, and appears at
// most once per reply. Pure functions over a small state object, so the rules can be tested
// without a browser. Loaded as a classic script (content script) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const DEFAULT_DELAY_SECONDS = 8;
  const MIN_DELAY_SECONDS = 3;
  const MAX_DELAY_SECONDS = 60;
  // A horizontal drag or trackpad scroll shorter than this is treated as a click or jitter.
  const MIN_SWIPE_PIXELS = 40;

  // replyId: the latest finished reply. quietSince: when the player last typed (or the reply
  // finished). hasDraft: the message box has text the notice would cover or overwrite.
  function createNoticeState() {
    return { replyId: null, isAnalysed: false, quietSince: 0, hasDraft: false, shownReplyId: null };
  }

  // settings: the stored extension settings; missing fields mean the defaults.
  function readNoticeSettings(settings = {}) {
    const seconds = parseFloat(settings.suggestionDelaySeconds); // NaN for a missing or empty value
    const delaySeconds = Number.isFinite(seconds) ? Math.min(MAX_DELAY_SECONDS, Math.max(MIN_DELAY_SECONDS, seconds)) : DEFAULT_DELAY_SECONDS;
    return { isEnabled: settings.suggestionNoticeEnabled !== false, delayMilliseconds: delaySeconds * 1000 };
  }

  // Zeta empties the box when a message is sent, so a new reply starts without a draft.
  function recordReplyFinished(state, replyId, now) {
    return { ...state, replyId, isAnalysed: false, quietSince: now, hasDraft: false };
  }

  // Suggestions come from the analysis; a result for an older reply changes nothing.
  function recordAnalysisFinished(state, replyId) {
    return replyId === state.replyId ? { ...state, isAnalysed: true } : state;
  }

  function recordPlayerTyping(state, now, hasDraft) {
    return { ...state, quietSince: now, hasDraft: Boolean(hasDraft) };
  }

  function recordNoticeShown(state) {
    return { ...state, shownReplyId: state.replyId };
  }

  // Milliseconds until the notice may appear, 0 for now, or null when it must not appear for
  // the current reply at all (until the next reply or keystroke changes the state).
  function millisecondsUntilNotice(state, now, noticeSettings) {
    if (!noticeSettings.isEnabled || !state.replyId || !state.isAnalysed || state.hasDraft) return null;
    if (state.shownReplyId === state.replyId) return null;
    return Math.max(0, state.quietSince + noticeSettings.delayMilliseconds - now);
  }

  // Paging wraps around: after the last card comes the first.
  function stepCardIndex(index, cardCount, step) {
    if (!cardCount) return 0;
    return (((index + step) % cardCount) + cardCount) % cardCount;
  }

  // deltaX: horizontal movement in pixels, negative to the left. Swiping left shows the next
  // card (+1), swiping right the previous one (-1), too short a movement nothing (0).
  function readSwipeStep(deltaX, minimumPixels = MIN_SWIPE_PIXELS) {
    if (Math.abs(deltaX) < minimumPixels) return 0;
    return deltaX < 0 ? 1 : -1;
  }

  const api = {
    DEFAULT_DELAY_SECONDS,
    createNoticeState,
    readNoticeSettings,
    recordReplyFinished,
    recordAnalysisFinished,
    recordPlayerTyping,
    recordNoticeShown,
    millisecondsUntilNotice,
    stepCardIndex,
    readSwipeStep,
  };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.suggestionNoticeRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
