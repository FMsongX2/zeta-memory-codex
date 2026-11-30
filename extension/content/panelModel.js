// Computes what the panel shows from the room session and the panel's own state: the graph
// (or an empty one), the plot's characters, the suggestion cards and unanalysed replies.
(function (root) {
  'use strict';

  const { zetaApi, knowledgeGraph, questionSuggestions } = root.ZetaCodex;

  const SHORT_PROVIDER_LABELS = { hive: 'DeepSeek', gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', custom: '직접 입력' };

  // The stored graph, or an empty one before the first analysis.
  function currentGraph(room) {
    return room.graph ? knowledgeGraph.fillMissingGraphFields(room.graph) : knowledgeGraph.createEmptyGraph(room.plot.id, room.plot.name);
  }

  // Characters of the plot plus any the graph met, minus the player's persona.
  function listPlotCharacters(room) {
    const storedCharacters = (room.graph && room.graph.characters) || {};
    const names = [...room.plot.characters.map((character) => character.name), ...Object.keys(storedCharacters)];
    const uniqueNames = [...new Set(names)].filter((name) => name && name !== room.userName);
    return uniqueNames.map((name) => {
      const plotCharacter = room.plot.characters.find((character) => character.name === name) || {};
      const stored = storedCharacters[name] || { fragments: [] };
      return { name, imageUrl: plotCharacter.imageUrl || stored.imageUrl || '', fragments: stored.fragments || [] };
    });
  }

  // Past replies Zeta loaded that the graph has not analysed yet.
  function listUnanalyzedTurns(room) {
    const turns = zetaApi.pairRepliesWithPlayerLines([...room.messagesById.values()]);
    return turns.filter((turn) => !(room.graph && knowledgeGraph.hasProcessedReply(room.graph, turn.reply.id)));
  }

  // Stored suggestions come from the last analysis; before that, templates fill in.
  function currentSuggestions(room, graph, characters) {
    if (graph.suggestions.length) return graph.suggestions;
    return questionSuggestions.chooseSuggestions(graph, characters.map((character) => character.name), room.userName, []);
  }

  function describeAnalysisMode(settings) {
    const isLlmEnabled = settings.mode === 'llm' && settings.apiKey;
    return isLlmEnabled ? `LLM 분석 (${SHORT_PROVIDER_LABELS[settings.provider] || settings.provider})` : '규칙 기반 분석';
  }

  // The model panelLayout.renderPanel draws. A selected character that is no longer in the
  // plot falls back to the first one.
  function buildPanelModel(room, panelState) {
    const model = { ...panelState, plot: room.plot, userName: room.userName, analysisModeLabel: describeAnalysisMode(room.settings) };
    if (!room.plot) return model;
    const graph = currentGraph(room);
    const characters = listPlotCharacters(room);
    if (!characters.some((character) => character.name === panelState.selectedName)) panelState.selectedName = characters.length ? characters[0].name : null;
    return {
      ...model,
      selectedName: panelState.selectedName,
      graph,
      characters,
      suggestions: currentSuggestions(room, graph, characters),
      pendingReplyCount: listUnanalyzedTurns(room).length,
    };
  }

  root.ZetaCodex.panelModel = { buildPanelModel, listUnanalyzedTurns };
})(globalThis);
