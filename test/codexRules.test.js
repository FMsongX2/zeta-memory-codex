const test = require('node:test');
const assert = require('node:assert/strict');
const codexRules = require('../extension/shared/codexRules.js');

test('stages follow the number of unlocked pages', () => {
  assert.equal(codexRules.stageForOpenPageCount(0).name, '첫 만남');
  assert.equal(codexRules.stageForOpenPageCount(3).name, '알아가는 중');
  assert.equal(codexRules.stageForOpenPageCount(6).name, '도감 완성');
  assert.equal(codexRules.nextStageAfter(3).name, '가까운 사이');
  assert.equal(codexRules.nextStageAfter(6), null);
});

test('nameWithParticle picks the particle from the final consonant', () => {
  assert.equal(codexRules.nameWithParticle('유즈', '는', '은'), '유즈는');
  assert.equal(codexRules.nameWithParticle('하은', '는', '은'), '하은은');
  assert.equal(codexRules.CATEGORIES.find((category) => category.id === 'dislikes').buildQuestion('쿠레아'), '쿠레아가 제일 싫어하는 건 뭐야?');
});

test('a relation opens the 관계 page of both characters', () => {
  const yuzu = { name: '유즈', fragments: [] };
  assert.deepEqual(codexRules.listOpenCategories(yuzu, []), []);
  assert.deepEqual(codexRules.listOpenCategories(yuzu, [{ from: '유즈', to: '하정', label: '여동생' }]), ['bond']);
  assert.deepEqual(codexRules.listOpenCategories({ name: '쿠레아', fragments: [] }, [{ from: '유즈', to: '쿠레아', label: '보호자' }]), ['bond']);
});
