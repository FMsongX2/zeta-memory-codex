// The codex tab: six page cards. A locked card shows a hint and an ask button; an open
// card lists its memory fragments with a toggle for the original line.
(function (root) {
  'use strict';

  const { codexRules, knowledgeGraph } = root.ZetaCodex;
  const { LOCK_ICON, escapeHtml, renderQuote, renderAskButton, renderRelationItem } = root.ZetaCodex.panel;

  function renderFragmentItem(character, fragment, openQuoteKeys) {
    // Rule-based fragments are the quote itself; showing it twice would add nothing.
    if (fragment.fact === fragment.evidence) return `<li>${renderQuote(fragment.evidence, fragment.speaker)}</li>`;
    const quoteKey = `${character.name}:${fragment.messageId}:${fragment.evidence}`;
    const isQuoteOpen = openQuoteKeys.has(quoteKey);
    return `<li><p class="fact">${escapeHtml(fragment.fact)}</p>
      <button class="quote-toggle" data-action="toggleQuote" data-quote-key="${escapeHtml(quoteKey)}" aria-expanded="${isQuoteOpen}">${isQuoteOpen ? '원문 닫기' : '원문 보기'}</button>
      ${isQuoteOpen ? renderQuote(fragment.evidence, fragment.speaker) : ''}</li>`;
  }

  // character: { name, fragments }. freshPageKeys: "name:category" pages opened a moment ago.
  function renderCodexCards({ graph, character, freshPageKeys, openQuoteKeys }) {
    const relations = knowledgeGraph.listRelationsOf(graph, character.name);
    const cards = codexRules.CATEGORIES.map((category) => {
      const fragments = character.fragments.filter((fragment) => fragment.category === category.id);
      const relationsOnPage = category.id === 'bond' ? relations : [];
      if (!fragments.length && !relationsOnPage.length) {
        return `<li class="card locked"><div class="card-head">${LOCK_ICON}<span>${escapeHtml(category.label)}</span></div>
          <p class="hint">${escapeHtml(category.hint)}</p>${renderAskButton(category.buildQuestion(character.name))}</li>`;
      }
      const freshClass = freshPageKeys.has(`${character.name}:${category.id}`) ? ' fresh' : '';
      const items = fragments.map((fragment) => renderFragmentItem(character, fragment, openQuoteKeys)).join('') + relationsOnPage.map(renderRelationItem).join('');
      return `<li class="card open${freshClass}"><div class="card-head"><span>${escapeHtml(category.label)}</span></div><ul class="frags">${items}</ul></li>`;
    });
    return `<ul class="cards">${cards.join('')}</ul>`;
  }

  root.ZetaCodex.panel.renderCodexCards = renderCodexCards;
})(globalThis);
