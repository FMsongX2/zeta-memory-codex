// Runs the extension's own LLM path (llmAnalyzer.analyzeReply -> knowledgeGraph.applyReplyFindings
// -> questionSuggestions.chooseSuggestions) on the real replies in test/fixtures/history-real.json
// and prints what passed the evidence check, what was rejected and why, and the suggested
// questions after every reply.
//
// Usage: LLM_API_KEY=... node scripts/verify-llm.cjs [provider] [model]
//   provider defaults to hive (DeepSeek on theHive); see PROVIDERS in shared/llmProviders.js.
//   For provider custom also set LLM_BASE_URL.
// The key is read from the environment only and is never printed or written.
const codexRules = require('../extension/shared/codexRules.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const llmAnalyzer = require('../extension/shared/llmAnalyzer.js');
const llmProviders = require('../extension/shared/llmProviders.js');
const questionSuggestions = require('../extension/shared/questionSuggestions.js');
const zetaApi = require('../extension/shared/zetaApi.js');
const { CHARACTER_NAMES, PLAYER_NAME, loadRealRoomTurns } = require('../test/fixtureLoader.js');

const CANDIDATE_KINDS = ['fact', 'relation', 'thread', 'resolved'];

const shortQuote = (text) => String(text || '').replace(/\s+/g, ' ').slice(0, 70);

function printChanges(changes) {
  for (const fragment of changes.added) {
    const saidBy = fragment.speaker ? ` (말한 사람: ${fragment.speaker})` : '';
    console.log(`  PASS fact     ${fragment.character}${saidBy} / ${fragment.category}: ${fragment.fact}\n                evidence: ${shortQuote(fragment.evidence)}`);
  }
  for (const relation of changes.relations) console.log(`  PASS relation ${relation.from} -> ${relation.to}: ${relation.label}\n                evidence: ${shortQuote(relation.evidence)}`);
  for (const thread of changes.threads) console.log(`  PASS thread   ${thread.id} ${thread.character}: ${thread.title}\n                foreshadow: ${shortQuote(thread.foreshadow)}\n                trigger: ${thread.trigger}`);
  for (const thread of changes.resolved) console.log(`  PASS resolved ${thread.id} ${thread.character}: ${thread.title} <- payoff: ${thread.payoff.fact}`);
  for (const rejection of changes.rejected) {
    const candidate = rejection.candidate || {};
    const subject = candidate.character || candidate.from || candidate.thread || '';
    const speaker = candidate.speaker ? ` (speaker ${candidate.speaker})` : '';
    const content = candidate.fact || candidate.label || candidate.title || '';
    console.log(`  FAIL ${rejection.kind.padEnd(8)} (${rejection.reason}) ${subject}${speaker}: ${content}\n                quote: ${shortQuote(candidate.evidence || candidate.foreshadow)}`);
  }
}

async function main() {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY is not set');
  const provider = process.argv[2] || 'hive';
  const settings = { provider, apiKey, model: process.argv[3] || '', baseUrl: process.env.LLM_BASE_URL || '' };
  const graph = knowledgeGraph.createEmptyGraph('plot', '');
  const totals = Object.fromEntries(CANDIDATE_KINDS.map((kind) => [kind, { passed: 0, rejected: 0 }]));

  console.log(`provider: ${provider}, model: ${settings.model || llmProviders.findProvider(provider).defaultModel}`);
  for (const turn of loadRealRoomTurns()) {
    const characterNames = zetaApi.listCharactersInReply(turn.reply, CHARACTER_NAMES, PLAYER_NAME);
    console.log(`\n[${turn.reply.id}] ${PLAYER_NAME}: ${turn.userText}`);
    const startedAt = Date.now();
    let findings;
    try {
      findings = await llmAnalyzer.analyzeReply({ reply: turn.reply, characterNames, userName: PLAYER_NAME, userText: turn.userText, graph, settings });
    } catch (error) {
      console.log(`  error: ${error.message}`);
      continue;
    }
    console.log(`  (${Date.now() - startedAt} ms)`);
    const source = { roomId: turn.reply.roomId, messageId: turn.reply.id, at: Date.now() };
    const changes = knowledgeGraph.applyReplyFindings(graph, turn.reply, findings, { characterNames, userName: PLAYER_NAME, source });
    printChanges(changes);
    totals.fact.passed += changes.added.length;
    totals.resolved.passed += changes.resolved.length;
    totals.relation.passed += changes.relations.length;
    totals.thread.passed += changes.threads.length;
    for (const rejection of changes.rejected) totals[rejection.kind].rejected += 1;

    const cards = questionSuggestions.chooseSuggestions(graph, characterNames, PLAYER_NAME, findings.suggestions, [turn.userText]);
    const isUsed = (suggestion) => cards.some((card) => card.source === 'llm' && card.text === String(suggestion.text || '').trim());
    graph.suggestions = cards;
    console.log(`  suggestions (model ${findings.suggestions.length}, kept ${cards.filter((card) => card.source === 'llm').length}):`);
    for (const card of cards) console.log(`    - [${card.kindLabel}, ${card.source}] ${card.text}\n        ${card.reason}`);
    for (const suggestion of findings.suggestions.filter((item) => !isUsed(item))) console.log(`    x not used: ${suggestion.text} ${JSON.stringify(suggestion.target)}`);
  }

  console.log('\nsummary');
  for (const kind of CANDIDATE_KINDS) console.log(`  ${kind.padEnd(8)} passed ${totals[kind].passed}, rejected ${totals[kind].rejected}`);
  // The misattribution this check was written for: 유즈 says this about 쿠레아.
  const bloodFragments = Object.values(graph.characters)
    .flatMap((character) => character.fragments)
    .filter((fragment) => fragment.evidence.includes('피 냄새'));
  const describeFragment = (fragment) => `${fragment.character}/${fragment.category}${fragment.speaker ? ` (said by ${fragment.speaker})` : ''}`;
  console.log(`  "피 냄새도 좋고" stored as: ${bloodFragments.map(describeFragment).join(', ') || 'not stored'}`);
  for (const name of CHARACTER_NAMES) {
    const character = graph.characters[name] || { name, fragments: [] };
    console.log(`  ${name}: pages ${codexRules.listOpenCategories(character, graph.relations).join(', ') || '-'}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
