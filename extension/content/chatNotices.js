// The notice strip right above Zeta's message box, inside the chat column: a thin card with
// the suggested questions, paged by swiping (mouse drag or trackpad), the arrow buttons, the
// arrow keys or the dots, and short notes when a page opens or a thread resolves.
// The strip lives in the top page's shadow root but is placed over the chat iframe, using the
// message box position the iframe's content script reports (chatInputFiller.js).
// When it may appear is decided by main.js with suggestionNoticeRules.js.
(function (root) {
  'use strict';

  const { suggestionNoticeRules } = root.ZetaCodex;

  const SUGGESTION_VISIBLE_MILLISECONDS = 30000;
  const NOTE_VISIBLE_MILLISECONDS = 1800;
  const GAP_ABOVE_INPUT = 8;
  const SIDE_MARGIN = 12;
  // Used until the iframe reports where its message box is, and when there is no chat iframe.
  const FALLBACK_INPUT_AREA_HEIGHT = 132;
  const FALLBACK_COLUMN_WIDTH = 480;
  // A trackpad swipe arrives as many wheel events; one page per gesture.
  const WHEEL_GESTURE_END_MILLISECONDS = 250;
  const CHAT_FRAME_SELECTOR = 'iframe[src^="https://frame.pingpong.ai/"]';

  const ICONS = {
    previous: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function createIconButton(icon, label, onClick) {
    const button = createElement('button', 'icon-button');
    button.innerHTML = ICONS[icon];
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
  }

  // onPickQuestion(text): the player clicked a question; it goes into the message box.
  function createChatNotices(shadowRoot, { onPickQuestion }) {
    const strip = createElement('div', 'notice-strip');
    strip.setAttribute('role', 'status');
    shadowRoot.append(strip);

    let inputTopInFrame = null; // px from the top of the chat iframe, reported by the iframe
    let suggestionCard = null;
    let hideSuggestionTimer = null;

    // ---------- placement ----------

    // The chat column is the chat iframe; without one (not logged in, layout change) a
    // centred 480px column is assumed, the width of Zeta's chat.
    function measureChatColumn() {
      const frame = document.querySelector(CHAT_FRAME_SELECTOR);
      const rect = frame && frame.getBoundingClientRect();
      if (rect && rect.width > 200 && rect.height > 200) {
        const inputTop = rect.top + (inputTopInFrame === null ? rect.height - FALLBACK_INPUT_AREA_HEIGHT : inputTopInFrame);
        return { left: rect.left, width: rect.width, inputTop };
      }
      const width = Math.min(FALLBACK_COLUMN_WIDTH, window.innerWidth - 2 * SIDE_MARGIN);
      return { left: (window.innerWidth - width) / 2, width, inputTop: window.innerHeight - FALLBACK_INPUT_AREA_HEIGHT };
    }

    function placeStrip() {
      const column = measureChatColumn();
      strip.style.left = `${column.left + SIDE_MARGIN}px`;
      strip.style.width = `${column.width - 2 * SIDE_MARGIN}px`;
      strip.style.bottom = `${window.innerHeight - column.inputTop + GAP_ABOVE_INPUT}px`;
    }
    window.addEventListener('resize', placeStrip);

    function setInputTopInFrame(top) {
      inputTopInFrame = top;
      placeStrip();
    }

    // ---------- short notes ----------

    // kind: '' for a new page, 'resolved' for a resolved thread.
    function showNote(label, text, kind = '') {
      placeStrip();
      const note = createElement('div', `note ${kind}`.trim());
      note.append(createElement('span', 'label', label), createElement('span', 'text', text));
      strip.prepend(note);
      setTimeout(() => note.remove(), NOTE_VISIBLE_MILLISECONDS);
    }

    // ---------- suggestion card ----------

    function hideSuggestions() {
      clearTimeout(hideSuggestionTimer);
      if (suggestionCard) suggestionCard.remove();
      suggestionCard = null;
    }

    function scheduleAutoHide() {
      clearTimeout(hideSuggestionTimer);
      hideSuggestionTimer = setTimeout(hideSuggestions, SUGGESTION_VISIBLE_MILLISECONDS);
    }

    // suggestions: [{ kind, kindLabel, text, reason }] chosen by questionSuggestions.js.
    function showSuggestions(suggestions) {
      hideSuggestions();
      if (!suggestions.length) return;
      placeStrip();
      let index = 0;

      const card = createElement('section', 'suggestion-notice');
      card.setAttribute('aria-label', '추천 질문');
      card.setAttribute('aria-roledescription', '넘겨 볼 수 있는 카드');
      card.tabIndex = -1;
      const kind = createElement('span', 'kind');
      const hint = createElement('span', 'hint');
      const dots = createElement('span', 'dots');
      dots.setAttribute('aria-hidden', 'true');
      const question = createElement('button', 'question');
      const bar = createElement('div', 'bar');
      const pageButtons = suggestions.length > 1 ? [createIconButton('previous', '이전 질문', () => showCard(-1)), createIconButton('next', '다음 질문', () => showCard(1))] : [];
      bar.append(kind, hint, dots, ...pageButtons, createIconButton('close', '추천 닫기', hideSuggestions));
      card.append(bar, question);

      // step: -1 previous, 1 next, 0 the current card again.
      function showCard(step) {
        index = suggestionNoticeRules.stepCardIndex(index, suggestions.length, step);
        const suggestion = suggestions[index];
        kind.className = `kind ${suggestion.kind}`;
        kind.textContent = suggestion.kindLabel;
        hint.textContent = suggestion.reason;
        question.textContent = suggestion.text;
        question.setAttribute('aria-label', `${suggestion.text}. 누르면 입력창에 채워집니다.`);
        question.className = `question${step > 0 ? ' from-next' : step < 0 ? ' from-previous' : ''}`;
        dots.replaceChildren(...suggestions.map((_, dotIndex) => createElement('span', dotIndex === index ? 'current' : '')));
        if (step) scheduleAutoHide();
      }

      // A drag that pages must not also count as a click on the question.
      let dragStartX = null;
      let didSwipe = false;
      card.addEventListener('pointerdown', (event) => {
        if (event.target.closest('.icon-button')) return;
        dragStartX = event.clientX;
        didSwipe = false;
      });
      card.addEventListener('pointerup', (event) => {
        if (dragStartX === null) return;
        const step = suggestionNoticeRules.readSwipeStep(event.clientX - dragStartX);
        dragStartX = null;
        if (!step) return;
        didSwipe = true;
        showCard(step);
      });
      question.addEventListener('click', () => {
        if (didSwipe) return;
        hideSuggestions();
        onPickQuestion(suggestions[index].text);
      });

      // Trackpad: horizontal wheel deltas add up until a gesture is long enough, then the
      // rest of that gesture is ignored. Fingers moving left scroll right (positive deltaX).
      let wheelDistance = 0;
      let isWheelGestureUsed = false;
      let wheelGestureTimer = null;
      card.addEventListener(
        'wheel',
        (event) => {
          if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
          event.preventDefault();
          clearTimeout(wheelGestureTimer);
          wheelGestureTimer = setTimeout(() => {
            wheelDistance = 0;
            isWheelGestureUsed = false;
          }, WHEEL_GESTURE_END_MILLISECONDS);
          if (isWheelGestureUsed) return;
          wheelDistance += event.deltaX;
          const step = suggestionNoticeRules.readSwipeStep(-wheelDistance);
          if (!step) return;
          isWheelGestureUsed = true;
          showCard(step);
        },
        { passive: false },
      );

      card.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowRight') showCard(1);
        else if (event.key === 'ArrowLeft') showCard(-1);
        else if (event.key === 'Escape') hideSuggestions();
      });
      // The card stays while the pointer rests on it.
      card.addEventListener('pointerenter', () => clearTimeout(hideSuggestionTimer));
      card.addEventListener('pointerleave', scheduleAutoHide);

      showCard(0);
      strip.append(card);
      suggestionCard = card;
      scheduleAutoHide();
    }

    return { showSuggestions, hideSuggestions, showNote, setInputTopInFrame };
  }

  root.ZetaCodex.createChatNotices = createChatNotices;
})(globalThis);
