// The threads tab. A thread reads as foreshadow (the line that raised it), trigger (what
// may unlock it, a model's guess) and payoff (the memory that resolved it).
(function (root) {
  'use strict';

  const { codexRules, questionSuggestions } = root.ZetaCodex;
  const { escapeHtml, renderQuote, renderAskButton } = root.ZetaCodex.panel;

  function renderThreadDetail(thread) {
    const statusBadge = thread.status === 'open' ? '<span class="badge open">열림</span>' : '<span class="badge resolved">해소</span>';
    const trigger = thread.trigger ? `<p class="trigger">풀릴 조건(추정): ${escapeHtml(thread.trigger)}</p>` : '';
    const payoffOrFollowUp = thread.payoff
      ? `<p class="fact">풀린 내용: ${escapeHtml(thread.payoff.fact)}</p>${renderQuote(thread.payoff.evidence, thread.payoff.speaker)}`
      : renderAskButton(questionSuggestions.buildThreadFollowUpQuestion(thread), '이어서 묻기');
    return `<h3>${statusBadge}${escapeHtml(thread.title)}</h3>${renderQuote(thread.foreshadow)}${trigger}${payoffOrFollowUp}`;
  }

  // Open threads first, newest first within each status.
  function renderThreadList(graph, characterName) {
    const openThreadsFirst = (a, b) => (a.status === b.status ? b.at - a.at : a.status === 'open' ? -1 : 1);
    const threads = graph.threads.filter((thread) => thread.character === characterName).sort(openThreadsFirst);
    if (!threads.length) {
      const subject = codexRules.nameWithParticle(characterName, '는', '은');
      return `<p class="empty">${escapeHtml(subject)} 아직 숨긴 이야기를 꺼내지 않았습니다. "나중에 말해줄게", "비밀이야" 같은 말이 나오면 여기에 남습니다.</p>`;
    }
    return `<ul class="threads">${threads.map((thread) => `<li class="thread-item ${thread.status}">${renderThreadDetail(thread)}</li>`).join('')}</ul>`;
  }

  Object.assign(root.ZetaCodex.panel, { renderThreadDetail, renderThreadList });
})(globalThis);
