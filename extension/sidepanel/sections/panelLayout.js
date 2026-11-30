// Puts the side panel together: header, suggestion cards, character tabs, roadmap, the
// graph/codex/threads views and the footer. Takes a plain model built by panelModel.js and
// returns HTML, so every section can be read without the event wiring around it.
(function (root) {
  'use strict';

  const { codexRules, plotProgress } = root.ZetaCodex;
  const panel = root.ZetaCodex.panel;
  const { escapeHtml } = panel;

  const VIEWS = [
    { id: 'graph', label: '그래프' },
    { id: 'codex', label: '도감' },
    { id: 'threads', label: '떡밥' },
  ];

  function renderCharacterTab(character, model) {
    const avatar = character.imageUrl ? `<img src="${escapeHtml(character.imageUrl)}" alt="">` : '<span class="avatar"></span>';
    const isSelected = character.name === model.selectedName;
    return `<button class="tab" aria-pressed="${isSelected}" data-action="selectCharacter" data-name="${escapeHtml(character.name)}">
      ${avatar}<span>${escapeHtml(character.name)}</span><span class="count">${plotProgress.countOpenPages(character, model.graph)}/${codexRules.CATEGORIES.length}</span></button>`;
  }

  function renderSelectedView(character, model) {
    const sectionInput = { graph: model.graph, character, userName: model.userName, selectedNodeId: model.selectedNodeId, freshPageKeys: model.freshPageKeys, openQuoteKeys: model.openQuoteKeys };
    if (model.activeView === 'codex') return panel.renderCodexCards(sectionInput);
    if (model.activeView === 'threads') return panel.renderThreadList(model.graph, character.name);
    return panel.renderGraphView(sectionInput);
  }

  function renderCharacterSection(character, model) {
    const openThreadCount = model.graph.threads.filter((thread) => thread.character === character.name && thread.status === 'open').length;
    const viewTabs = VIEWS.map((view) => {
      const label = view.id === 'threads' && openThreadCount ? `${view.label} ${openThreadCount}` : view.label;
      return `<button role="tab" aria-selected="${model.activeView === view.id}" data-action="selectView" data-view="${view.id}">${escapeHtml(label)}</button>`;
    }).join('');
    return `${panel.renderRoadmap(character.name, plotProgress.countOpenPages(character, model.graph))}
      <div class="views" role="tablist">${viewTabs}</div><div role="tabpanel">${renderSelectedView(character, model)}</div>`;
  }

  function renderFooter(model) {
    const hasPending = model.pendingReplyCount > 0;
    const buttonText = model.isBusy ? '대화를 분석하는 중' : hasPending ? `지난 대화에서 찾기 (${model.pendingReplyCount})` : '지난 대화를 모두 확인했습니다';
    const status = model.status ? ` · ${escapeHtml(model.status)}` : '';
    return `<footer>
      <button class="backfill" data-action="analyzePastConversation" ${hasPending && !model.isBusy ? '' : 'disabled'}>${buttonText}</button>
      <p class="status">${escapeHtml(model.analysisModeLabel)}${status}</p>
    </footer>`;
  }

  // The whole side panel. Before a Zeta room is open in the tab there is only a hint.
  function renderPanel(model) {
    const tools = '<div class="tools"><button data-action="openOptions">설정</button></div>';
    if (!model.plot) {
      const hint = model.hasRoom ? '방 정보를 불러오는 중입니다.' : '제타 대화방을 열면 그 방의 캐릭터 그래프와 도감이 여기에 나타납니다.';
      return `<header><div class="title"><strong>기억 도감</strong></div>${tools}</header>
        <div class="body"><p class="empty">${hint}</p></div>`;
    }
    const selected = model.characters.find((character) => character.name === model.selectedName);
    return `<header><div class="title"><strong>기억 도감</strong><span>${escapeHtml(model.plot.name)}</span></div>${tools}</header>
      <div class="body">
        ${panel.renderSuggestionCards(model.suggestions)}
        <nav class="tabs" aria-label="캐릭터">${model.characters.map((character) => renderCharacterTab(character, model)).join('')}</nav>
        ${selected ? renderCharacterSection(selected, model) : '<p class="empty">아직 등장한 캐릭터가 없습니다.</p>'}
      </div>
      ${renderFooter(model)}`;
  }

  panel.renderPanel = renderPanel;
})(globalThis);
