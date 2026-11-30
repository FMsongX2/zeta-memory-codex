// Runs the extension's own LLM pipeline (llmAnalysis -> applyTurn -> pickSuggestions) on the
// real replies in test/fixtures/history-real.json and prints what passed verification,
// what was rejected and why, and the suggested questions after every turn.
//
// Usage: ZMC_API_KEY=... node scripts/verify-llm.cjs [provider] [model]
//   provider defaults to hive (DeepSeek on theHive); see PROVIDERS in shared/extract.js.
//   For provider custom also set ZMC_BASE_URL.
// The key is read from the environment only and is never printed or written.
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../extension/shared/codex.js');
const zeta = require('../extension/shared/zeta.js');
const extract = require('../extension/shared/extract.js');
const graph = require('../extension/shared/graph.js');

const CHARACTERS = ['유즈', '쿠레아'];
const PLAYER = '하정';
const KINDS = ['fact', 'relation', 'thread', 'resolved'];

const quote = (text) => String(text || '').replace(/\s+/g, ' ').slice(0, 70);

async function main() {
  const apiKey = process.env.ZMC_API_KEY;
  if (!apiKey) throw new Error('ZMC_API_KEY is not set');
  const provider = process.argv[2] || 'hive';
  const settings = { provider, apiKey, model: process.argv[3] || '', baseUrl: process.env.ZMC_BASE_URL || '' };
  const { messages } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test/fixtures/history-real.json'), 'utf8'));
  const entry = codex.emptyEntry('plot', '');
  const totals = Object.fromEntries(KINDS.map((k) => [k, { passed: 0, rejected: 0 }]));

  console.log(`provider: ${provider}, model: ${settings.model || extract.PROVIDERS[provider].model}`);
  for (const turn of zeta.historyTurns(messages)) {
    const names = codex.replyCharacters(turn.reply, CHARACTERS, PLAYER);
    console.log(`\n[${turn.reply.id}] ${PLAYER}: ${turn.userText}`);
    const started = Date.now();
    let found;
    try {
      found = await extract.llmAnalysis(settings, { reply: turn.reply, characterNames: names, userName: PLAYER, userText: turn.userText, entry });
    } catch (err) {
      console.log(`  error: ${err.message}`);
      continue;
    }
    console.log(`  (${Date.now() - started} ms)`);
    const meta = { roomId: turn.reply.roomId, messageId: turn.reply.id, at: Date.now() };
    const result = graph.applyTurn(entry, turn.reply, found, { names, userName: PLAYER, meta });

    for (const f of result.added) {
      const by = f.speaker ? ` (말한 사람: ${f.speaker})` : '';
      console.log(`  PASS fact     ${f.character}${by} / ${f.category}: ${f.fact}\n                evidence: ${quote(f.evidence)}`);
    }
    for (const r of result.relations) console.log(`  PASS relation ${r.from} -> ${r.to}: ${r.label}\n                evidence: ${quote(r.evidence)}`);
    for (const t of result.threads) console.log(`  PASS thread   ${t.id} ${t.character}: ${t.title}\n                foreshadow: ${quote(t.foreshadow)}\n                trigger: ${t.trigger}`);
    for (const t of result.resolved) console.log(`  PASS resolved ${t.id} ${t.character}: ${t.title} <- payoff: ${t.payoff.fact}`);
    for (const r of result.rejected) {
      const c = r.candidate || {};
      console.log(`  FAIL ${r.kind.padEnd(8)} (${r.reason}) ${c.character || c.from || c.thread || ''}${c.speaker ? ` (speaker ${c.speaker})` : ''}: ${c.fact || c.label || c.title || ''}\n                quote: ${quote(c.evidence || c.foreshadow)}`);
    }
    totals.fact.passed += result.added.length;
    totals.resolved.passed += result.resolved.length;
    totals.relation.passed += result.relations.length;
    totals.thread.passed += result.threads.length;
    for (const r of result.rejected) totals[r.kind].rejected += 1;

    const kept = graph.pickSuggestions(entry, names, PLAYER, found.suggestions, [turn.userText]);
    const dropped = found.suggestions.filter((s) => !kept.some((k) => k.source === 'llm' && k.text === String(s.text || '').trim()));
    entry.suggestions = kept;
    const raw = found.suggestions.length;
    console.log(`  suggestions (model ${raw}, kept ${kept.filter((s) => s.source === 'llm').length}):`);
    for (const s of entry.suggestions) console.log(`    - [${s.kindLabel}, ${s.source}] ${s.text}\n        ${s.reason}`);
    for (const s of dropped) console.log(`    x not used: ${s.text} ${JSON.stringify(s.target)}`);
  }

  console.log('\nsummary');
  for (const kind of KINDS) console.log(`  ${kind.padEnd(8)} passed ${totals[kind].passed}, rejected ${totals[kind].rejected}`);
  const blood = Object.values(entry.characters)
    .flatMap((c) => c.fragments)
    .filter((f) => f.evidence.includes('피 냄새'));
  console.log(`  "피 냄새도 좋고" stored as: ${blood.map((f) => `${f.character}/${f.category}${f.speaker ? ` (said by ${f.speaker})` : ''}`).join(', ') || 'not stored'}`);
  for (const name of CHARACTERS) {
    const c = entry.characters[name] || { name, fragments: [] };
    console.log(`  ${name}: pages ${codex.unlockedCategories(c, entry.relations).join(', ') || '-'}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
