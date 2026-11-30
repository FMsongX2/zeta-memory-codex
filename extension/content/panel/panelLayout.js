// Puts the panel together: header, suggestion cards, character tabs, roadmap, the
// graph/codex/threads views and the footer. Takes a plain model built by main.js and
// returns HTML, so every section can be read without the event wiring around it.
(function (root) {
  'use strict';

  const { codexRules } = root.ZetaCodex;
  const panel = root.ZetaCodex.panel;
  const { escapeHtml } = panel;

  const VIEWS = [
    { id: 'graph', label: '그래프' },
    { id: 'codex', label: '도감' },
    { id: 'threads', label: '떡밥' },
  ];

  function countOpenPages(character, graph) {
    return codexRules.listOpenCategories(character, graph.relations).length;
  }

  function renderCharacterTab(character, model) {
    const avatar = character.imageUrl ? `<img src="${escapeHtml(character.imageUrl)}" alt="">` : '<span class="avatar"></span>';
    const isSelected = character.name === model.selectedName;
    return `<button class="tab" aria-pressed="${isSelected}" data-action="selectCharacter" data-name="${escapeHtml(character.name)}">
      ${avatar}<span>${escapeHtml(character.name)}</span><span class="count">${countOpenPages(character, model.graph)}/${codexRules.CATEGORIES.length}</span></button>`;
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
    return `${panel.renderRoadmap(character.name, countOpenPages(character, model.graph))}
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

  function renderOpenPanel(model) {
    const tools = `<div class="tools"><button data-action="openOptions">설정</button><button data-action="collapse" aria-label="도감 접기">접기</button></div>`;
    if (!model.plot) {
      return `<header><div class="title"><strong>기억 도감</strong><span>방 정보를 불러오는 중</span></div>${tools}</header>
        <div class="body"><p class="empty">대화방을 열면 캐릭터 도감이 나타납니다.</p></div>`;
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

  // The collapsed launcher shows the total of open pages, e.g. "기억 도감 9/12".
  function renderCollapsedLauncher(model) {
    if (!model.plot) return `<button class="launcher" data-action="expand">기억 도감 </button>`;
    const openPages = model.characters.reduce((sum, character) => sum + countOpenPages(character, model.graph), 0);
    return `<button class="launcher" data-action="expand">기억 도감 ${openPages}/${model.characters.length * codexRules.CATEGORIES.length}</button>`;
  }

  function renderPanel(model) {
    if (model.isCollapsed) return renderCollapsedLauncher(model);
    return `<aside class="panel" aria-label="캐릭터 기억 도감">${renderOpenPanel(model)}</aside>`;
  }

  panel.renderPanel = renderPanel;
})(globalThis);
