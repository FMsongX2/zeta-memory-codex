const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../extension/shared/codex.js');
const zeta = require('../extension/shared/zeta.js');

const reply = zeta.toReply(zeta.completedMessage(fs.readFileSync(path.join(__dirname, 'fixtures', 'stream.sse'), 'utf8')));
const NAMES = ['유즈', '쿠레아'];

test('verifyFragment keeps a fragment whose evidence is in that character’s line', () => {
  const result = codex.verifyFragment(
    { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 오빠가 아이스크림을 몰래 먹어서 울었다', evidence: '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아' },
    reply,
    NAMES,
  );
  assert.equal(result.ok, true);
  assert.equal(result.fragment.character, '유즈');
});

test('verifyFragment ignores roleplay markup and spacing differences in the quote', () => {
  const result = codex.verifyFragment(
    { character: '유즈', category: 'past', fact: '유즈는 오빠에게 울었던 적이 있다', evidence: '"아,  오빠가 초등학교 때 나 울린 거?"' },
    reply,
    NAMES,
  );
  assert.equal(result.ok, true);
});

test('verifyFragment drops invented evidence', () => {
  const result = codex.verifyFragment(
    { character: '유즈', category: 'likes', fact: '유즈는 딸기 케이크를 좋아한다', evidence: '나 딸기 케이크 제일 좋아해' },
    reply,
    NAMES,
  );
  assert.deepEqual(result, { ok: false, reason: 'evidence not found in the reply' });
});

test('verifyFragment drops a quote attributed to the wrong character', () => {
  const result = codex.verifyFragment(
    { character: '쿠레아', category: 'past', fact: '쿠레아는 아이스크림을 뺏겼다', evidence: '내 아이스크림 몰래 먹고' },
    reply,
    NAMES,
  );
  assert.equal(result.ok, false);
});

test('verifyFragment accepts narrator lines as evidence for a character', () => {
  const result = codex.verifyFragment(
    { character: '쿠레아', category: 'dislikes', fact: '쿠레아는 햇빛을 피한다', evidence: '햇빛을 피해 커튼 뒤에 숨어 있었다' },
    reply,
    NAMES,
  );
  assert.equal(result.ok, true);
});

test('verifyFragment rejects unknown characters, categories, long facts and short quotes', () => {
  const base = { character: '유즈', category: 'past', fact: '유즈의 과거', evidence: '내 아이스크림 몰래 먹고' };
  assert.equal(codex.verifyFragment({ ...base, character: '하정' }, reply, NAMES).ok, false);
  assert.equal(codex.verifyFragment({ ...base, category: 'food' }, reply, NAMES).ok, false);
  assert.equal(codex.verifyFragment({ ...base, fact: '가'.repeat(81) }, reply, NAMES).ok, false);
  assert.equal(codex.verifyFragment({ ...base, evidence: '오빠' }, reply, NAMES).ok, false);
  assert.equal(codex.verifyFragment(null, reply, NAMES).ok, false);
});

test('mergeFragments unlocks a page once and skips duplicates', () => {
  const entry = codex.emptyEntry('P1', '플롯');
  const meta = { roomId: 'R', messageId: 'M1', at: 1 };
  const first = { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 울었다', evidence: '초등학교 때 나 울린 거' };
  const second = { character: '유즈', category: 'past', fact: '유즈는 아이스크림을 뺏겼다', evidence: '내 아이스크림 몰래 먹고' };

  const r1 = codex.mergeFragments(entry, [first], meta);
  assert.deepEqual(r1.unlocked, [{ character: '유즈', category: 'past' }]);
  assert.equal(r1.added[0].messageId, 'M1');

  const r2 = codex.mergeFragments(entry, [second, { ...first, fact: '다른 요약' }], { ...meta, messageId: 'M2' });
  assert.equal(r2.added.length, 1, 'same evidence counts as a duplicate');
  assert.deepEqual(r2.unlocked, [], 'the page was already open');
  assert.equal(entry.characters['유즈'].fragments.length, 2);
  assert.deepEqual(codex.unlockedCategories(entry.characters['유즈']), ['past']);
});

test('isDuplicate treats contained facts as the same memory', () => {
  const existing = [{ fact: '유즈는 아이스크림을 좋아한다', evidence: 'a' }];
  assert.equal(codex.isDuplicate({ fact: '아이스크림을 좋아한다', evidence: 'b' }, existing), true);
  assert.equal(codex.isDuplicate({ fact: '유즈는 비 오는 날을 싫어한다', evidence: 'c' }, existing), false);
});

test('markSeen reports already processed messages', () => {
  const entry = codex.emptyEntry('P1');
  assert.equal(codex.markSeen(entry, 'M1'), false);
  assert.equal(codex.markSeen(entry, 'M1'), true);
  assert.equal(codex.markSeen(entry, ''), false);
  assert.deepEqual(entry.seen, ['M1']);
});

test('replyCharacters excludes the narrator and the player persona', () => {
  const withPlayer = { contents: [...reply.contents, { speaker: '하정', position: 'RIGHT', text: '...' }] };
  assert.deepEqual(codex.replyCharacters(withPlayer, ['유즈'], '하정'), ['유즈', '쿠레아']);
});

test('stages follow the number of unlocked pages', () => {
  assert.equal(codex.stageOf(0).name, '첫 만남');
  assert.equal(codex.stageOf(3).name, '알아가는 중');
  assert.equal(codex.stageOf(6).name, '도감 완성');
  assert.equal(codex.nextStage(3).name, '가까운 사이');
  assert.equal(codex.nextStage(6), null);
});

test('josa picks the particle from the final consonant', () => {
  assert.equal(codex.josa('유즈', '는', '은'), '유즈는');
  assert.equal(codex.josa('하은', '는', '은'), '하은은');
  assert.equal(codex.CATEGORIES.find((c) => c.id === 'dislikes').ask('쿠레아'), '쿠레아가 제일 싫어하는 건 뭐야?');
});

test('verifyFragment files a line about another character under that character', () => {
  const r = {
    contents: [{ speaker: '유즈', position: 'LEFT', text: '봤지? 쿠레아는 나만 좋아해. 피 냄새도 좋고, 불고기 먹을 때도 좋아하고...' }],
  };
  const about = { character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새를 좋아한다', evidence: '피 냄새도 좋고' };
  const result = codex.verifyFragment(about, r, NAMES);
  assert.equal(result.ok, true);
  assert.deepEqual(result.fragment, { ...about, evidence: '피 냄새도 좋고' });

  // Without the speaker the quote is not in 쿠레아's own lines.
  assert.equal(codex.verifyFragment({ ...about, speaker: undefined }, r, NAMES).ok, false);
  // A line that never names the subject cannot be filed under her.
  const unnamed = { contents: [{ speaker: '유즈', position: 'LEFT', text: '피 냄새도 좋고, 불고기도 좋아.' }] };
  assert.deepEqual(codex.verifyFragment(about, unnamed, NAMES), { ok: false, reason: 'the line does not mention 쿠레아' });
  // The speaker must be a character too.
  assert.equal(codex.verifyFragment({ ...about, speaker: '하정' }, r, NAMES).ok, false);
});

test('a relation opens the 관계 page of both characters', () => {
  const yuzu = { name: '유즈', fragments: [] };
  assert.deepEqual(codex.unlockedCategories(yuzu, []), []);
  assert.deepEqual(codex.unlockedCategories(yuzu, [{ from: '유즈', to: '하정', label: '여동생' }]), ['bond']);
  assert.deepEqual(codex.unlockedCategories({ name: '쿠레아', fragments: [] }, [{ from: '유즈', to: '쿠레아', label: '보호자' }]), ['bond']);
});

test('upgradeEntry adds the graph fields to a codex saved by 0.1', () => {
  const old = { plotId: 'P1', plotName: '', characters: {}, seen: ['M1'] };
  const entry = codex.upgradeEntry(old);
  assert.equal(entry, old);
  assert.deepEqual([entry.relations, entry.threads, entry.suggestions, entry.seen], [[], [], [], ['M1']]);
});

test('verifyFragment fixes a wrong speaker when the character said the line herself', () => {
  const r = { contents: [{ speaker: '쿠레아', position: 'LEFT', text: '*팔을 벌린다*\n\n유즈... 안아줘...' }] };
  const result = codex.verifyFragment({ character: '쿠레아', speaker: '유즈', category: 'bond', fact: '쿠레아는 유즈를 따른다', evidence: '유즈... 안아줘...' }, r, NAMES);
  assert.equal(result.ok, true);
  assert.equal(result.fragment.speaker, undefined);
});
