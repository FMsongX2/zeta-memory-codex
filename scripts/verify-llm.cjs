// Runs the extension's LLM extraction (Anthropic request shape) on the real replies in
// test/fixtures/history-real.json and prints which fragments pass verifyFragment.
// Usage: ANTHROPIC_API_KEY=... node scripts/verify-llm.cjs [model]
// The key is read from the environment only and is never printed or written.
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../extension/shared/codex.js');
const zeta = require('../extension/shared/zeta.js');
const extract = require('../extension/shared/extract.js');

const CHARACTERS = ['유즈', '쿠레아'];
const PLAYER = '하정';

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set');
  const model = process.argv[2] || extract.PROVIDERS.anthropic.model;
  const settings = { provider: 'anthropic', apiKey, model };
  const { messages } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test/fixtures/history-real.json'), 'utf8'));
  const entry = codex.emptyEntry('plot', '');
  let passed = 0;
  let failed = 0;

  console.log(`model: ${model}`);
  for (const turn of zeta.historyTurns(messages)) {
    const names = codex.replyCharacters(turn.reply, CHARACTERS, PLAYER);
    const known = names.flatMap((n) => (entry.characters[n] ? entry.characters[n].fragments : []));
    const prompt = extract.buildPrompt({ reply: turn.reply, characterNames: names, userText: turn.userText, known });
    const request = extract.llmRequest(settings, prompt);
    const res = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) });
    const data = await res.json();
    console.log(`\n[${turn.reply.id}] ${PLAYER}: ${turn.userText}`);
    if (!res.ok) {
      console.log(`  error ${res.status}: ${data.error && data.error.message}`);
      continue;
    }
    const candidates = extract.parseFragments(extract.llmResponseText('anthropic', data));
    const verified = [];
    for (const candidate of candidates) {
      const check = codex.verifyFragment(candidate, turn.reply, names);
      if (check.ok) verified.push(check.fragment);
      check.ok ? passed++ : failed++;
      const mark = check.ok ? 'PASS' : `FAIL (${check.reason})`;
      console.log(`  ${mark} ${candidate.character} / ${candidate.category}: ${candidate.fact}\n        evidence: ${candidate.evidence}`);
    }
    codex.mergeFragments(entry, verified, { roomId: turn.reply.roomId, messageId: turn.reply.id, at: 0 });
  }
  console.log(`\nverifyFragment: ${passed} passed, ${failed} rejected`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
