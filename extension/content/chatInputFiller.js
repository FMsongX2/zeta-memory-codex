// Runs inside the chat iframe (frame.pingpong.ai), where Zeta's message box lives.
// - Puts a suggested question into the box. It never sends: the player decides whether and how to ask.
// - Tells the zeta-ai.io page (content/main.js) when the player types, so a suggestion notice
//   disappears at once and never covers a draft, and where the box is, so the notice sits right above it.
(() => {
  'use strict';

  // Must match content/main.js.
  const CHAT_INPUT_MESSAGE_SOURCE = 'zeta-codex-chat-input';
  const ZETA_ORIGIN = 'https://zeta-ai.io';
  const MESSAGE_BOX_SELECTOR = 'textarea[name="message"]';
  // The composer (box plus the buttons around it) is the tallest ancestor below this height.
  const MAX_COMPOSER_HEIGHT = 220;
  const POSITION_CHECK_MILLISECONDS = 1000;

  // The box is a React-controlled textarea. Assigning .value alone is overwritten on React's
  // next render, so the native setter is used and an input event React listens to is fired.
  function fillChatInput(text) {
    const messageBox = document.querySelector(MESSAGE_BOX_SELECTOR);
    if (!messageBox) return false;
    const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    nativeValueSetter.call(messageBox, text);
    messageBox.dispatchEvent(new Event('input', { bubbles: true }));
    messageBox.focus();
    messageBox.setSelectionRange(text.length, text.length);
    return true;
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'fillChatInput') return false;
    // Every frame of the tab gets the message; only the one holding the box answers.
    if (fillChatInput(message.text)) sendResponse({ filled: true });
    return false;
  });

  // Only chat frames embedded in Zeta report; the target origin keeps the reports there.
  if (window.top === window) return;
  function reportToZetaPage(report) {
    window.top.postMessage({ source: CHAT_INPUT_MESSAGE_SOURCE, ...report }, ZETA_ORIGIN);
  }

  document.addEventListener(
    'input',
    (event) => {
      if (!event.target.matches || !event.target.matches(MESSAGE_BOX_SELECTOR)) return;
      reportToZetaPage({ type: 'playerTyping', hasDraft: event.target.value.trim() !== '' });
    },
    true,
  );

  function measureComposerTop(messageBox) {
    let composer = messageBox;
    while (composer.parentElement && composer.parentElement !== document.body && composer.parentElement.getBoundingClientRect().height < MAX_COMPOSER_HEIGHT) {
      composer = composer.parentElement;
    }
    return Math.round(composer.getBoundingClientRect().top);
  }

  // The box appears after React renders and moves with the window size, so its position is
  // checked periodically and reported only when it changes.
  let lastReportedTop = null;
  setInterval(() => {
    const messageBox = document.querySelector(MESSAGE_BOX_SELECTOR);
    if (!messageBox) return;
    const top = measureComposerTop(messageBox);
    if (top === lastReportedTop) return;
    lastReportedTop = top;
    reportToZetaPage({ type: 'inputPosition', top });
  }, POSITION_CHECK_MILLISECONDS);
})();
