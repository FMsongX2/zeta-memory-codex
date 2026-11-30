// Small HTML pieces shared by the panel sections. Every value from Zeta or the model goes
// through escapeHtml, because reply text ends up inside innerHTML.
(function (root) {
  'use strict';

  const LOCK_ICON =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 1 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 1 0-3 0v2z"/></svg>';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
  }

  function shortenText(text, maxLength) {
    return text.length > maxLength ? text.slice(0, maxLength - 1) + '…' : text;
  }

  // The original line, with who said it when someone spoke about another character.
  function renderQuote(text, speaker) {
    const attribution = speaker ? `<cite>${escapeHtml(speaker)}의 말</cite>` : '';
    return `<blockquote>${escapeHtml(text)}${attribution}</blockquote>`;
  }

  // A button that puts the question into the chat box (it never sends it).
  function renderAskButton(question, buttonLabel = '물어보기') {
    return `<button class="ask" data-action="putQuestionInChatBox" data-question="${escapeHtml(question)}">${escapeHtml(buttonLabel)}</button>`;
  }

  function renderRelationItem(relation) {
    return `<li><p class="fact">${escapeHtml(relation.from)} → ${escapeHtml(relation.to)}: ${escapeHtml(relation.label)}</p>${renderQuote(relation.evidence)}</li>`;
  }

  root.ZetaCodex.panel = root.ZetaCodex.panel || {};
  Object.assign(root.ZetaCodex.panel, { LOCK_ICON, escapeHtml, shortenText, renderQuote, renderAskButton, renderRelationItem });
})(globalThis);
