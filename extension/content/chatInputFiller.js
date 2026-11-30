// Runs inside the chat iframe (frame.pingpong.ai) and puts a suggested question into the
// message box. It never sends: the player decides whether and how to ask.
(() => {
  'use strict';

  // The box is a React-controlled textarea. Assigning .value alone is overwritten on React's
  // next render, so the native setter is used and an input event React listens to is fired.
  function fillChatInput(text) {
    const messageBox = document.querySelector('textarea[name="message"]');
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
})();
