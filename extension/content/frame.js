// Runs inside the chat iframe (frame.pingpong.ai). Its only job: put a suggested
// question into the message box when the panel's "물어보기" button is pressed.
// It never sends the message; the player decides whether and how to ask.
(() => {
  'use strict';

  // The box is a React-controlled textarea. Assigning .value alone is overwritten on the
  // next render, so we use the native setter and fire an input event React listens to.
  function fill(text) {
    const box = document.querySelector('textarea[name="message"]');
    if (!box) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.focus();
    box.setSelectionRange(text.length, text.length);
    return true;
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'zmc-fill') return false;
    const filled = fill(message.text);
    // Several frames get the message; only the one holding the box answers.
    if (filled) sendResponse({ filled: true });
    return false;
  });
})();
