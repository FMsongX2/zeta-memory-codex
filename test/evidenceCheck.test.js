const test = require('node:test');
const assert = require('node:assert/strict');
const evidenceCheck = require('../extension/shared/evidenceCheck.js');
const llmAnalyzer = require('../extension/shared/llmAnalyzer.js');
const { CHARACTER_NAMES, PLAYER_NAME, streamedReply: reply } = require('./fixtureLoader.js');

test('checkFragment keeps a fragment whose evidence is in that character’s line', () => {
  const result = evidenceCheck.checkFragment(
    { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 오빠가 아이스크림을 몰래 먹어서 울었다', evidence: '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아' },
    reply,
    CHARACTER_NAMES,
  );
  assert.equal(result.isValid, true);
  assert.equal(result.fragment.character, '유즈');
});

test('checkFragment ignores roleplay markup and spacing differences in the quote', () => {
  const result = evidenceCheck.checkFragment(
    { character: '유즈', category: 'past', fact: '유즈는 오빠에게 울었던 적이 있다', evidence: '"아,  오빠가 초등학교 때 나 울린 거?"' },
    reply,
    CHARACTER_NAMES,
  );
  assert.equal(result.isValid, true);
});

test('checkFragment drops invented evidence', () => {
  const result = evidenceCheck.checkFragment(
    { character: '유즈', category: 'likes', fact: '유즈는 딸기 케이크를 좋아한다', evidence: '나 딸기 케이크 제일 좋아해' },
    reply,
    CHARACTER_NAMES,
  );
  assert.deepEqual(result, { isValid: false, reason: 'evidence not found in the reply' });
});

test('checkFragment drops a quote attributed to the wrong character', () => {
  const result = evidenceCheck.checkFragment(
    { character: '쿠레아', category: 'past', fact: '쿠레아는 아이스크림을 뺏겼다', evidence: '내 아이스크림 몰래 먹고' },
    reply,
    CHARACTER_NAMES,
  );
  assert.equal(result.isValid, false);
});

test('checkFragment accepts narrator lines as evidence for a character', () => {
  const result = evidenceCheck.checkFragment(
    { character: '쿠레아', category: 'dislikes', fact: '쿠레아는 햇빛을 피한다', evidence: '햇빛을 피해 커튼 뒤에 숨어 있었다' },
    reply,
    CHARACTER_NAMES,
  );
  assert.equal(result.isValid, true);
});

test('checkFragment rejects unknown characters, categories, long facts and short quotes', () => {
  const base = { character: '유즈', category: 'past', fact: '유즈의 과거', evidence: '내 아이스크림 몰래 먹고' };
  assert.equal(evidenceCheck.checkFragment({ ...base, character: '하정' }, reply, CHARACTER_NAMES).isValid, false);
  assert.equal(evidenceCheck.checkFragment({ ...base, category: 'food' }, reply, CHARACTER_NAMES).isValid, false);
  assert.equal(evidenceCheck.checkFragment({ ...base, fact: '가'.repeat(81) }, reply, CHARACTER_NAMES).isValid, false);
  assert.equal(evidenceCheck.checkFragment({ ...base, evidence: '오빠' }, reply, CHARACTER_NAMES).isValid, false);
  assert.equal(evidenceCheck.checkFragment(null, reply, CHARACTER_NAMES).isValid, false);
});

test('checkFragment files a line about another character under that character', () => {
  const twoSpeakerReply = {
    contents: [{ speaker: '유즈', position: 'LEFT', text: '봤지? 쿠레아는 나만 좋아해. 피 냄새도 좋고, 불고기 먹을 때도 좋아하고...' }],
  };
  const about = { character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새를 좋아한다', evidence: '피 냄새도 좋고' };
  const result = evidenceCheck.checkFragment(about, twoSpeakerReply, CHARACTER_NAMES);
  assert.equal(result.isValid, true);
  assert.deepEqual(result.fragment, { ...about, evidence: '피 냄새도 좋고' });

  // Without the speaker the quote is not in 쿠레아's own lines.
  assert.equal(evidenceCheck.checkFragment({ ...about, speaker: undefined }, twoSpeakerReply, CHARACTER_NAMES).isValid, false);
  // A line that never names the subject cannot be filed under her.
  const unnamed = { contents: [{ speaker: '유즈', position: 'LEFT', text: '피 냄새도 좋고, 불고기도 좋아.' }] };
  assert.deepEqual(evidenceCheck.checkFragment(about, unnamed, CHARACTER_NAMES), { isValid: false, reason: 'the line does not mention 쿠레아' });
  // The speaker must be a character too.
  assert.equal(evidenceCheck.checkFragment({ ...about, speaker: '하정' }, twoSpeakerReply, CHARACTER_NAMES).isValid, false);
});

test('checkFragment fixes a wrong speaker when the character said the line herself', () => {
  const ownLineReply = { contents: [{ speaker: '쿠레아', position: 'LEFT', text: '*팔을 벌린다*\n\n유즈... 안아줘...' }] };
  const result = evidenceCheck.checkFragment({ character: '쿠레아', speaker: '유즈', category: 'bond', fact: '쿠레아는 유즈를 따른다', evidence: '유즈... 안아줘...' }, ownLineReply, CHARACTER_NAMES);
  assert.equal(result.isValid, true);
  assert.equal(result.fragment.speaker, undefined);
});

test('LLM facts still go through verification', () => {
  const modelOutput = JSON.stringify({
    facts: [
      { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 오빠 때문에 울었다', evidence: '오빠가 초등학교 때 나 울린 거?' },
      { character: '쿠레아', category: 'secret', fact: '쿠레아는 사실 인간을 동경한다', evidence: '나는 인간이 부러워' },
    ],
  });
  const kept = llmAnalyzer
    .parseModelAnalysis(modelOutput)
    .facts.map((fragment) => evidenceCheck.checkFragment(fragment, reply, CHARACTER_NAMES))
    .filter((check) => check.isValid);
  assert.deepEqual(
    kept.map((check) => check.fragment.character),
    ['유즈'],
  );
});

test('checkRelation needs two different known people and a quote from one of them', () => {
  const reply = { contents: [{ speaker: '유즈', position: 'LEFT', text: '괜찮아, 우리 오빠야.' }] };
  const ok = evidenceCheck.checkRelation({ from: '유즈', to: PLAYER_NAME, label: '여동생', evidence: '우리 오빠야' }, reply, CHARACTER_NAMES, PLAYER_NAME);
  assert.equal(ok.isValid, true);
  assert.equal(evidenceCheck.checkRelation({ from: '유즈', to: '유즈', label: 'x', evidence: '우리 오빠야' }, reply, CHARACTER_NAMES, PLAYER_NAME).isValid, false);
  assert.equal(evidenceCheck.checkRelation({ from: '하정', to: '민수', label: 'x', evidence: '우리 오빠야' }, reply, CHARACTER_NAMES, PLAYER_NAME).isValid, false);
  assert.equal(evidenceCheck.checkRelation({ from: '유즈', to: PLAYER_NAME, label: '아주아주아주아주아주아주아주 긴 관계 이름', evidence: '우리 오빠야' }, reply, CHARACTER_NAMES, PLAYER_NAME).isValid, false);
  // 쿠레아 and 하정 did not say this line.
  assert.equal(evidenceCheck.checkRelation({ from: '쿠레아', to: PLAYER_NAME, label: '남매', evidence: '우리 오빠야' }, reply, CHARACTER_NAMES, PLAYER_NAME).isValid, false);
});
