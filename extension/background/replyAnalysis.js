// Runs the chosen analyzer over finished replies, adds the verified results to the plot's
// graph, picks the next questions and saves everything.
(function (root) {
  'use strict';

  const { zetaApi, characterNames: nameMatching, knowledgeGraph, questionSuggestions, ruleAnalyzer, llmAnalyzer, llmProviders, graphStorage } = root.ZetaCodex;

  function isLlmEnabled(settings) {
    return settings.mode === 'llm' && Boolean(settings.apiKey);
  }

  // A custom base URL is not in the manifest's host permissions; it is reachable only after
  // the player granted that origin on the options page.
  async function ensureCustomEndpointPermission(settings) {
    if (settings.provider !== 'custom') return;
    const origin = new URL(llmProviders.buildCustomChatCompletionsUrl(settings.baseUrl)).origin;
    const isGranted = await chrome.permissions.contains({ origins: [`${origin}/*`] });
    if (!isGranted) throw new Error(`${origin} 접근 권한이 없습니다. 설정에서 다시 저장해 주세요`);
  }

  // A failed model call must not lose the reply: it is analysed by the rules instead and the
  // error is shown in the side panel.
  async function analyzeOneReply(analysisInput, settings) {
    if (!isLlmEnabled(settings)) return { findings: await ruleAnalyzer.analyzeReply(analysisInput), error: '' };
    try {
      await ensureCustomEndpointPermission(settings);
      return { findings: await llmAnalyzer.analyzeReply({ ...analysisInput, settings }), error: '' };
    } catch (error) {
      return { findings: await ruleAnalyzer.analyzeReply(analysisInput), error: `${error.message} (이번 답변은 규칙 기반으로 처리)` };
    }
  }

  // turns: [{ reply, userText }] in conversation order; replies analysed before are skipped.
  async function analyzeTurns({ plot, roomId, userName, turns }) {
    const settings = await graphStorage.readSettings();
    const graph = knowledgeGraph.adoptPlayerName(await graphStorage.loadPlotGraph(plot), userName);
    const summary = { mode: isLlmEnabled(settings) ? 'llm' : 'rules', processed: 0, added: [], unlocked: [], relations: [], threads: [], resolved: [], rejected: [], error: '' };
    const plotCharacterNames = (plot.characters || []).map((character) => character.name).filter((name) => name !== userName);
    // Characters met in earlier replies but missing from the plot list stay known.
    const knownNames = [...new Set([...plotCharacterNames, ...Object.keys(graph.characters)])].filter((name) => name !== userName);
    let characterNames = knownNames;
    let speakersOfLastReply = [];
    let lastModelSuggestions = [];
    let lastPlayerLines = [];

    for (const turn of turns) {
      if (knowledgeGraph.hasProcessedReply(graph, turn.reply.id)) continue;
      knowledgeGraph.rememberProcessedReply(graph, turn.reply.id);
      summary.processed += 1;
      const reply = nameMatching.alignReplySpeakers(turn.reply, knownNames);
      characterNames = zetaApi.listCharactersInReply(reply, knownNames, userName);
      speakersOfLastReply = zetaApi.listCharactersInReply(reply, [], userName);
      const analysisInput = { reply, characterNames, userName, userText: turn.userText, graph };
      const { findings, error } = await analyzeOneReply(analysisInput, settings);
      if (error) summary.error = error;
      const source = { roomId: reply.roomId || roomId, messageId: reply.id, at: Date.now() };
      const changes = knowledgeGraph.applyReplyFindings(graph, reply, findings, { characterNames, userName, source });
      for (const key of ['added', 'unlocked', 'relations', 'threads', 'resolved', 'rejected']) summary[key].push(...changes[key]);
      lastModelSuggestions = findings.suggestions;
      lastPlayerLines = [turn.userText];
    }

    if (summary.processed) graph.suggestions = questionSuggestions.chooseSuggestions(graph, characterNames, userName, lastModelSuggestions, lastPlayerLines, speakersOfLastReply);
    await graphStorage.savePlotGraph(graph, roomId);
    return summary;
  }

  async function rememberRoomPlot({ plot, roomId }) {
    const graph = await graphStorage.loadPlotGraph(plot);
    await graphStorage.savePlotGraph(graph, roomId);
    return { plotId: graph.plotId };
  }

  root.ZetaCodex.replyAnalysis = { analyzeTurns, rememberRoomPlot };
})(globalThis);
