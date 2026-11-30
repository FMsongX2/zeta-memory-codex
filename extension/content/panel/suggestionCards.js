// The suggested-question cards at the top of the panel: kind label, question, and which
// node the question aims at.
(function (root) {
  'use strict';

  const { escapeHtml } = root.ZetaCodex.panel;

  // suggestions: cards chosen by questionSuggestions.chooseSuggestions.
  function renderSuggestionCards(suggestions) {
    if (!suggestions.length) return '';
    const cards = suggestions
      .map(
        (suggestion) => `<li><button class="suggestion ${escapeHtml(suggestion.kind)}" data-action="putQuestionInChatBox" data-question="${escapeHtml(suggestion.text)}">
          <span class="kind">${escapeHtml(suggestion.kindLabel)}</span><span class="q">${escapeHtml(suggestion.text)}</span><span class="why">${escapeHtml(suggestion.reason)}</span></button></li>`,
      )
      .join('');
    return `<section class="suggest" aria-label="추천 질문"><h2>다음에 물어볼 만한 것</h2><ol>${cards}</ol>
      <p class="note">누르면 입력창에 채워집니다. 보내기 전에 다듬어 보세요.</p></section>`;
  }

  root.ZetaCodex.panel.renderSuggestionCards = renderSuggestionCards;
})(globalThis);
