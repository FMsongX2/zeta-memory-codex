// Computes what the side panel shows from the room the tab reported, the stored graph and the
// panel's own state: the graph (or an empty one), the plot's characters, the suggestion cards
// and how many replies are not analysed yet.
(function (root) {
  'use strict';

  const { knowledgeGraph, questionSuggestions, plotProgress } = root.ZetaCodex;

  const SHORT_PROVIDER_LABELS = { hive: 'DeepSeek', gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', custom: '직접 입력' };

  function describeAnalysisMode(settings) {
    const isLlmEnabled = settings.mode === 'llm' && settings.apiKey;
    return isLlmEnabled ? `LLM 분석 (${SHORT_PROVIDER_LABELS[settings.provider] || settings.provider})` : '규칙 기반 분석';
  }

  // Stored suggestions come from the last analysis; before that, templates fill in.
  function currentSuggestions(graph, characters, userName) {
    if (graph.suggestions.length) return graph.suggestions;
    return questionSuggestions.chooseSuggestions(graph, characters.map((character) => character.name), userName, []);
  }

  // view: { room, graph, settings } where room is the tab's snapshot (content/main.js) or null.
  // A selected character that is no longer in the plot falls back to the first one.
  function buildPanelModel(view, panelState) {
    const model = { ...panelState, hasRoom: Boolean(view.room), plot: view.room && view.room.plot, analysisModeLabel: describeAnalysisMode(view.settings) };
    if (!model.plot) return model;
    const { plot, userName } = view.room;
    // A copy, so relations with the player show this room's persona without touching storage.
    const graph = view.graph ? knowledgeGraph.adoptPlayerName(structuredClone(view.graph), userName) : knowledgeGraph.createEmptyGraph(plot.id, plot.name);
    const characters = plotProgress.listPlotCharacters(plot, graph, userName);
    if (!characters.some((character) => character.name === panelState.selectedName)) panelState.selectedName = characters.length ? characters[0].name : null;
    return {
      ...model,
      userName,
      selectedName: panelState.selectedName,
      graph,
      characters,
      suggestions: currentSuggestions(graph, characters, userName),
      pendingReplyCount: view.room.unanalyzedTurnCount,
      isBusy: view.room.isBusy,
      status: panelState.status || view.room.status,
    };
  }

  root.ZetaCodex.panelModel = { buildPanelModel };
})(globalThis);
