// Analyses one reply with a single LLM call. The model returns everything at once as one
// JSON object { facts, relations, threads, resolved, suggestions }; the same shape as
// ruleAnalyzer, so the service worker can use either one. Nothing it returns is trusted:
// knowledgeGraph checks every item against the reply before storing it.
// Loaded as a classic script (service worker) and as a CommonJS module (tests, scripts/verify-llm.cjs).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const zetaApi = (root.ZetaCodex && root.ZetaCodex.zetaApi) || require('./zetaApi.js');
  const llmProviders = (root.ZetaCodex && root.ZetaCodex.llmProviders) || require('./llmProviders.js');

  const LIST_LIMITS = { facts: 3, relations: 2, threads: 2, resolved: 2, suggestions: 3 };
  const MAX_KNOWN_FRAGMENTS_PER_CHARACTER = 8;

  const SYSTEM_PROMPT = [
    '너는 롤플레이 채팅을 보며 캐릭터 지식 그래프를 갱신하고, 플레이어가 다음에 물어볼 질문을 추천하는 도우미다.',
    '입력은 지금까지의 그래프 요약, 플레이어의 마지막 말, 캐릭터들의 답변이다. 출력은 JSON 하나다:',
    '{"facts":[{"character":"","speaker":"","category":"","fact":"","evidence":""}],',
    ' "relations":[{"from":"","to":"","label":"","evidence":""}],',
    ' "threads":[{"character":"","title":"","foreshadow":"","trigger":""}],',
    ' "resolved":[{"thread":"","character":"","speaker":"","category":"","fact":"","evidence":""}],',
    ' "suggestions":[{"text":"","target":{"type":"","character":"","thread":"","fact":"","category":"","other":""}}]}',
    '',
    '공통 규칙',
    '- evidence 에는 답변 원문에서 근거 구절을 한 글자도 바꾸지 말고 그대로 복사한다.',
    '- 답변에 없는 내용은 어디에도 쓰지 않는다. *...* 안의 지금 장면 행동·표정이나 순간적인 감정은 사실이 아니다.',
    '- 찾은 것이 없으면 빈 배열로 둔다.',
    '- 인물 이름은 "캐릭터" 목록의 표기 그대로 쓴다(성을 붙이거나 "언니" 같은 호칭을 붙이지 않는다). 목록에 없는 인물이 답변에서 말하면 답변의 화자 이름 그대로 쓴다.',
    '',
    `facts (최대 ${LIST_LIMITS.facts}개): 답변에서 새로 드러난 캐릭터의 과거, 취향, 싫어하는 것, 속마음, 관계, 꿈.`,
    '- character 는 그 사실의 주인공, speaker 는 그 말을 한 캐릭터다. 캐릭터 A가 "B는 단 걸 좋아해"라고 말하면 character 는 B, speaker 는 A다.',
    '- fact 는 character 이름을 주어로 한 80자 이내 한 문장이다. 그래프에 이미 있는 사실은 뺀다.',
    '- bond 는 다른 인물이나 플레이어와 이어진 지속적인 관계, 함께한 추억이다. 지금 장면의 부탁이나 반응은 bond 가 아니다.',
    `relations (최대 ${LIST_LIMITS.relations}개): 인물 사이의 지속적인 관계. from, to 는 캐릭터 이름 또는 플레이어 이름이고 label 은 "여동생", "보호자", "경계하는 상대"처럼 12자 이내 명사구다. 한 번 있었던 사건을 label 로 쓰지 않는다. 이미 있는 관계는 뺀다.`,
    `threads (최대 ${LIST_LIMITS.threads}개): 캐릭터가 언급만 하고 아직 설명하지 않은 이야기(떡밥). "나중에 말해줄게", "비밀이야", 숨기는 과거, 설명 없이 던진 의미심장한 말.`,
    '- title 은 답변에 나온 내용만으로 30자 이내 명사구로 쓰고 추측을 덧붙이지 않는다.',
    '- foreshadow 는 떡밥을 던진 구절을 원문 그대로 복사한다.',
    '- trigger 는 플레이어가 무엇을 묻거나 어떤 상황이 되면 풀릴 것 같은지 30자 이내로 쓴다. 답이 무엇일지는 쓰지 않는다.',
    'resolved: 그래프의 열린 떡밥 가운데 이번 답변에서 풀린 것(payoff). thread 에 떡밥 id 를 쓰고, 풀어 준 내용을 facts 와 같은 규칙(character 는 그 사실의 주인공)으로 fact, category, evidence 에 쓴다.',
    `suggestions (${LIST_LIMITS.suggestions}개, 아래 유형마다 1개씩): 플레이어가 다음에 캐릭터에게 건넬 질문.`,
    '- 방금 나온 이야기: 열린 떡밥이 있으면 type "thread"(thread 에 id, 이번 답변에서 새로 찾은 떡밥이면 그 title)로 그 trigger 를 노린다. 없으면 type "fact"(fact 에 이번 답변에서 드러난 사실)로 그 이야기를 더 파고든다.',
    '- 관련 인물: 그래프에서 이어진 다른 캐릭터나 플레이어와의 관계를 묻는다. type "relation", other 에 상대 이름.',
    '- 잠긴 칸: 아직 잠긴 칸을 여는 넓은 질문. type "category", category 에 잠긴 칸 id.',
    '- 플레이어가 직접 하는 반말 한 문장. 지금 장면과 세계관 안에서 자연스럽게 말하고, 플레이어 자신은 "나"로 부른다. 캐릭터가 플레이어를 부르는 호칭(예: 오빠)으로 플레이어 자신을 부르지 않는다.',
    '- 플레이어가 방금 한 질문을 되풀이하지 않고, 이번 답변으로 풀린 칸이나 떡밥은 노리지 않는다.',
    '- 답변에 나오지 않은 설정을 짐작해 넣거나 앞으로 일어날 일을 미리 말하지 않는다.',
  ].join('\n');

  // What is already known, so the model skips it and can refer to open threads by id.
  // Only this reply's speakers and their one-hop neighbours are included (after RoleRAG):
  // fewer tokens, and memories of a character who is not in the scene cannot leak into it.
  function summarizeGraphForPrompt(graph, characterNames, speakers) {
    const lines = [];
    const focusNames = speakers && speakers.length ? speakers : characterNames;
    const relations = ((graph && graph.relations) || []).filter((relation) => focusNames.includes(relation.from) || focusNames.includes(relation.to));
    for (const name of focusNames) {
      const character = (graph && graph.characters[name]) || { name, fragments: [] };
      const locked = codexRules.listLockedCategories(character, relations);
      lines.push(`[${name}] 잠긴 칸: ${locked.join(', ') || '없음'}`);
      for (const fragment of character.fragments.slice(-MAX_KNOWN_FRAGMENTS_PER_CHARACTER)) lines.push(`  - ${fragment.category}: ${fragment.fact}`);
    }
    lines.push('관계:');
    for (const relation of relations) lines.push(`  - ${relation.from} → ${relation.to}: ${relation.label}`);
    if (!relations.length) lines.push('  - 없음');
    const openThreads = ((graph && graph.threads) || []).filter((thread) => thread.status === 'open' && focusNames.includes(thread.character));
    lines.push('열린 떡밥:');
    for (const thread of openThreads) lines.push(`  - ${thread.id} (${thread.character}): ${thread.title}${thread.trigger ? ` / trigger: ${thread.trigger}` : ''}`);
    if (!openThreads.length) lines.push('  - 없음');
    return lines.join('\n');
  }

  function buildAnalysisPrompt({ reply, characterNames, userName, userText, graph }) {
    const categoryList = codexRules.CATEGORIES.map((category) => `- ${category.id}: ${category.label} (${category.hint})`).join('\n');
    const speakerLabel = (content) => (zetaApi.isNarratorLine(content) || !content.speaker ? '내레이션' : content.speaker);
    const transcript = reply.contents.map((content) => `[${speakerLabel(content)}] ${content.text}`).join('\n\n');
    const speakers = characterNames.filter((name) => reply.contents.some((content) => content.speaker === name));
    const user = [
      `캐릭터: ${characterNames.join(', ')}`,
      `플레이어: ${userName || '플레이어'}`,
      `category 값:\n${categoryList}`,
      `지금까지의 그래프 (이번 답변 화자와 이웃):\n${summarizeGraphForPrompt(graph, characterNames, speakers)}`,
      `플레이어의 말:\n${userText || '(없음)'}`,
      `캐릭터의 답변:\n${transcript}`,
    ].join('\n\n');
    return { system: SYSTEM_PROMPT, user };
  }

  // Models sometimes wrap the JSON in a code fence or add a sentence around it, so this reads
  // from the first "{" to the last "}". Each list is capped and missing lists become [].
  function parseModelAnalysis(text) {
    const raw = String(text || '');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('응답에 JSON이 없습니다');
    const data = JSON.parse(raw.slice(start, end + 1));
    const hasAnyList = data && typeof data === 'object' && Object.keys(LIST_LIMITS).some((key) => Array.isArray(data[key]));
    if (!hasAnyList) throw new Error('응답 JSON에 facts, threads, suggestions 같은 배열이 없습니다');
    const analysis = {};
    for (const [key, limit] of Object.entries(LIST_LIMITS)) analysis[key] = Array.isArray(data[key]) ? data[key].slice(0, limit) : [];
    return analysis;
  }

  // input: { reply, characterNames, userName, userText, graph, settings }.
  // fetchImplementation lets tests replace the network.
  async function analyzeReply(input, fetchImplementation) {
    const request = llmProviders.buildProviderRequest(input.settings, buildAnalysisPrompt(input));
    const response = await (fetchImplementation || fetch)(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) });
    if (!response.ok) {
      const label = llmProviders.findProvider(input.settings.provider).label;
      throw new Error(`${label} ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    return parseModelAnalysis(llmProviders.readProviderReplyText(input.settings.provider, await response.json()));
  }

  const api = { LIST_LIMITS, summarizeGraphForPrompt, buildAnalysisPrompt, parseModelAnalysis, analyzeReply };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.llmAnalyzer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
