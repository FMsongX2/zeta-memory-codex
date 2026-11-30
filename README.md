# 제타 캐릭터 기억 도감

제타(zeta-ai.io) 웹에서 동작하는 크롬 익스텐션이다. 캐릭터와 대화하는 동안 캐릭터가 밝힌 과거, 취향, 관계, 아직 풀리지 않은 이야기(떡밥)를 지식 그래프로 그리고, 그래프에서 비어 있거나 막 열린 부분을 겨냥해 다음에 물어볼 질문 세 개를 추천한다. 도감 6칸과 관계 로드맵(첫 만남 → 알아가는 중 → 가까운 사이 → 도감 완성)은 그래프에서 계산해 그대로 보여 준다.

| 추천 질문과 그래프 | 노드 원문 | 떡밥 |
| --- | --- | --- |
| ![](docs/screenshots/02-backfill-llm.png) | ![](docs/screenshots/05-graph-node-quote.png) | ![](docs/screenshots/06-threads-tab.png) |

## 기획 의도

캐릭터의 외형, 성격, 배경에 끌려 대화를 시작하는 사람이 많다. 하지만 관계를 오래 이어가려면 캐릭터가 나를 알아가는 것만큼 나도 캐릭터를 하루하루 알아가야 한다. 모니터 너머의 대화만으로는 지금까지 무엇을 알게 됐고 무엇을 아직 모르는지가 잘 보이지 않는다. 그래서 캐릭터의 이야기를 도감과 로드맵으로 만들어, 대화로 빈칸을 채우며 성취감을 느끼도록 게이미피케이션했다.

첫 버전을 써 보니 도감은 무엇을 모르는지는 보여 주지만, 그래서 무엇을 물어야 하는지는 알려 주지 않았다. 다음에 할 말이 떠오르지 않거나 과거 이야기와 떡밥, 취향을 더 끌어내고 싶을 때 대화가 멈춘다. 그래서 대화에서 알게 된 것을 지식 그래프로 그리고, 그래프를 보고 다음 질문을 추천하도록 바꿨다.

## 기능

- **추천 질문 카드**: 패널 맨 위에 유형이 다른 질문 세 장이 나온다.
  - 방금 나온 이야기: 열린 떡밥이 풀릴 만한 질문, 없으면 방금 드러난 사실을 파고드는 질문
  - 관련 인물: 그래프에서 이어진 다른 캐릭터나 플레이어와의 관계
  - 잠긴 칸: 아직 열리지 않은 도감 칸을 여는 넓은 질문

  카드마다 어떤 노드를 노리는지 이유 한 줄이 붙는다. 누르면 채팅 입력창에 채워지고, 자동으로 보내지 않는다.
- **그래프 탭**: 고른 캐릭터를 가운데 두고 안쪽에 도감 6칸, 바깥에 다른 캐릭터·플레이어·떡밥을 그린 SVG 방사형 그래프. 관계 엣지에는 "보호자", "남매" 같은 이름이 붙는다. 노드를 누르면 근거가 된 원문과 말한 사람이 나온다.
- **도감 탭**: 6칸(과거, 좋아하는 것, 싫어하는 것, 속마음, 관계, 꿈) 카드와 관계 로드맵. 관계 엣지가 생기면 "관계" 칸도 열린다.
- **떡밥 탭**: 떡밥마다 떡밥을 던진 원문(foreshadow), 풀릴 조건(trigger, 모델의 추정), 풀린 내용(payoff)을 보여 준다. 새 떡밥과 떡밥 해소는 새 칸 해금과 따로 알린다.
- **원문 대조 검증**: 사실, 관계, 떡밥, 떡밥 해소 모두 근거 원문이 실제 답변에 그대로 있을 때만 저장한다. 다른 캐릭터가 대신 말한 사실은 그 대사에 주인공 이름이 있어야 한다.
- **지난 대화에서 찾기**: 익스텐션 설치 전에 나눈 대화(제타가 불러온 최근 메시지)도 분석한다.
- **저장 유지**: 플롯 단위로 `chrome.storage.local`에 저장되어 새로고침 후에도 남는다.

| 첫 방문 | 카드를 눌러 입력창 채우기 | 메시지 전송 후 | 새로고침 후 도감 | 접힌 상태 |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/01-panel-first-visit.png) | ![](docs/screenshots/03-suggestion-fills-input.png) | ![](docs/screenshots/04-after-message.png) | ![](docs/screenshots/07-codex-after-reload.png) | ![](docs/screenshots/09-collapsed.png) |

## 설치

빌드 단계가 없다. 저장소의 `extension/` 폴더를 그대로 불러온다.

1. 이 저장소를 내려받는다.
   ```bash
   git clone <저장소 URL>
   ```
2. Chrome에서 `chrome://extensions`를 연다.
3. 오른쪽 위 **개발자 모드**를 켠다. 개발자 모드가 꺼져 있으면 압축 해제된 익스텐션이 비활성화된다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고 저장소 안의 `extension/` 폴더를 선택한다.
5. 제타(https://zeta-ai.io)에 로그인한 뒤 대화방(`/ko/rooms/...`)을 연다. 이미 열어 둔 탭이 있으면 새로고침한다.

## 사용법

1. 대화방을 열면 오른쪽에 "기억 도감" 패널이 나타난다. 캐릭터 탭으로 캐릭터를 바꾸고, 그래프·도감·떡밥 탭으로 보기를 바꾼다.
2. 무엇을 물어볼지 모르겠으면 맨 위 추천 질문 카드를 누른다. 입력창에 채워진 질문을 다듬어 보낸다.
3. 캐릭터가 답하면 그래프에 사실, 관계, 떡밥이 더해지고 추천 질문이 바뀐다. 새 칸, 새 떡밥, 떡밥 해소는 알림으로 뜬다.
4. 설치 전에 나눈 대화가 있으면 **지난 대화에서 찾기**를 누른다.
5. **접기**로 패널을 작은 버튼으로 줄일 수 있다.

## 설정 (선택)

패널의 **설정** 또는 툴바의 익스텐션 아이콘을 누르면 설정 페이지가 열린다.

![설정 페이지](docs/screenshots/08-options.png)

| 항목 | 설명 |
| --- | --- |
| 분석 방식 | 규칙 기반(기본) 또는 LLM |
| 제공자 | DeepSeek(theHive, 기본 선택), Google Gemini(OpenAI 호환 엔드포인트), OpenAI, Anthropic, OpenAI 호환 주소 직접 입력 |
| base URL | 직접 입력할 때만. `https://host/v1` 또는 `.../chat/completions`. 저장할 때 그 주소에 대한 권한을 브라우저가 묻는다(`optional_host_permissions`). 로컬 모델은 `http://localhost`도 허용 |
| API 키 | 이 브라우저의 `chrome.storage.local`에만 저장되고 선택한 제공자 API로만 전송된다 |
| 모델 | 비워 두면 기본값을 쓴다 (`deepseek-ai/deepseek-v4.1-flash-1017`, `gemini-2.5-flash`, `gpt-4.1-mini`, `claude-haiku-4-5`). 직접 입력한 주소는 모델 이름이 필수 |

| 방식 | 동작 |
| --- | --- |
| 규칙 기반 | 캐릭터 본인 대사에서 `*행동 묘사*`를 뺀 문장을 키워드로 분류해 사실로 저장한다. "나중에 말해줄게", "비밀이야", "아직 말 못 해", "언젠가 알게 될 거야" 같은 문장은 떡밥으로 저장한다. 추천 질문은 정해진 문장(떡밥은 그 원문을 인용)으로 만든다. 관계와 떡밥 해소는 찾지 못한다 |
| LLM | 답변 하나당 한 번 호출해 `{facts, relations, threads, resolved, suggestions}` JSON 하나를 받는다. 입력은 이번 답변 화자와 그 한 단계 이웃만 담은 그래프 요약, 플레이어의 마지막 말, 답변 원문이다. 호출이 실패하면 그 답변은 규칙 기반으로 처리하고 패널에 오류를 표시한다 |

## 코드 지도

제타의 채팅 화면은 `frame.pingpong.ai`의 cross-origin iframe 안에 그려지므로 최상위 페이지에서 메시지 DOM을 읽을 수 없다. 대신 최상위 페이지가 `api.zeta-ai.io`를 `window.fetch`로 호출한다는 점을 이용해, 페이지의 MAIN world에서 fetch를 감싸 응답 사본을 읽는다. 파일은 아래 데이터 흐름 순서대로 하나의 역할씩 맡는다.

```mermaid
flowchart LR
  intercept["응답 가로채기<br/>content/fetchInterceptor.js<br/>(MAIN world)"]
  session["방 정보 보관<br/>content/roomSession.js"]
  analyze["답변 분석<br/>shared/ruleAnalyzer.js 또는<br/>shared/llmAnalyzer.js"]
  check["원문 근거 확인<br/>shared/evidenceCheck.js"]
  merge["그래프에 반영·저장<br/>shared/knowledgeGraph.js<br/>background/graphStorage.js"]
  suggest["추천 질문 고르기<br/>shared/questionSuggestions.js"]
  draw["패널 그리기<br/>content/panelModel.js<br/>content/panel/*.js"]
  fill["입력창 채우기<br/>content/chatInputFiller.js<br/>(채팅 iframe)"]

  intercept -- "postMessage" --> session
  session -- "analyzeTurns (서비스 워커)" --> analyze
  analyze --> check --> merge --> suggest
  suggest -- "storage.onChanged" --> draw
  draw -- "카드 클릭 → tabs.sendMessage" --> fill
```

| 파일 | 역할 |
| --- | --- |
| `extension/manifest.json` | MV3 설정. 콘텐츠 스크립트 3묶음(MAIN world 가로채기, 패널, 채팅 iframe), 서비스 워커, 설정 페이지 |
| **shared/** | 서비스 워커, 콘텐츠 스크립트, Node 테스트가 같은 코드를 그대로 불러 쓰는 규칙들 |
| `shared/codexRules.js` | 도감 6칸(카테고리), 관계 단계, 열린 칸 계산, 이름 뒤 조사 |
| `shared/zetaApi.js` | 제타 API 응답 해석: 어떤 호출인지, SSE에서 완성된 답변 꺼내기, 플롯·지난 메시지 형식, 답변 속 캐릭터 목록 |
| `shared/evidenceCheck.js` | 원문 근거 확인: 기억 조각·관계·떡밥·떡밥 해소가 답변 원문에 그대로 있는지 대조 |
| `shared/knowledgeGraph.js` | 지식 그래프 구조, 답변 하나의 분석 결과를 확인 후 반영(`applyReplyFindings`), 처리한 답변 기록 |
| `shared/questionSuggestions.js` | 추천 질문 3장 고르기(방금 나온 이야기 / 관련 인물 / 잠긴 칸), 정해진 질문 문장 |
| `shared/graphLayout.js` | 그래프 탭의 노드 좌표 계산(방사형 두 고리) |
| `shared/ruleAnalyzer.js` | 규칙 기반 분석기: 키워드로 기억 조각과 떡밥 찾기 |
| `shared/llmAnalyzer.js` | LLM 분석기: 프롬프트, 그래프 요약(화자의 한 단계 이웃), 응답 JSON 해석 |
| `shared/llmProviders.js` | 제공자별 요청 형식(OpenAI 호환, Anthropic)과 엔드포인트, 직접 입력 주소 처리 |
| **background/** | 서비스 워커가 쓰는 부분 |
| `background.js` | 서비스 워커 진입점: 스크립트 불러오기, 메시지 처리, 요청을 하나씩 순서대로 실행 |
| `background/replyAnalysis.js` | 분석기 선택(LLM 실패 시 규칙), 그래프 반영, 추천 질문 저장 |
| `background/graphStorage.js` | `chrome.storage.local` 읽기·쓰기(그래프, 방–플롯 연결, 설정) |
| **content/** | 제타 페이지에서 도는 부분 |
| `content/fetchInterceptor.js` | MAIN world에서 `window.fetch`를 감싸 응답 사본을 넘긴다. 원래 응답은 건드리지 않는다 |
| `content/roomSession.js` | 지금 방의 플롯, 페르소나, 지난 메시지, 저장된 그래프, 설정을 보관 |
| `content/panelModel.js` | 패널이 보여 줄 값 계산(캐릭터 목록, 추천 카드, 아직 분석하지 않은 답변 수) |
| `content/main.js` | 진입점: 위 파일들과 서비스 워커를 연결하고 패널 버튼 동작을 처리 |
| `content/panel/*.js` | 패널 섹션별 HTML: `panelLayout`(전체 틀), `suggestionCards`, `roadmap`, `graphView`(SVG), `codexCards`, `threadList`, `notifications`, `htmlHelpers` |
| `content/chatInputFiller.js` | 채팅 iframe 안에서 React가 관리하는 입력창에 질문을 채운다. 보내지는 않는다 |
| `extension/options/` | 설정 페이지 |
| `scripts/verify-llm.cjs` | 실제 대화 기록으로 익스텐션과 같은 LLM 경로를 실행해 결과를 출력 |
| `test/` | `node --test` 단위 테스트(모듈마다 한 파일)와 실제 응답 형식의 fixture |

왜 이렇게 나눴는지:

- **분석기 두 개를 같은 모양으로**: `ruleAnalyzer.analyzeReply`와 `llmAnalyzer.analyzeReply`는 같은 입력을 받아 같은 모양(`{ facts, relations, threads, resolved, suggestions }`)을 돌려준다. 서비스 워커는 설정에 따라 하나를 고르고, LLM이 실패하면 같은 답변을 규칙으로 다시 분석한다.
- **제공자별 요청 형식 분리**: 제공자마다 다른 것은 HTTP 요청 모양뿐이라 `llmProviders.js`의 두 형식(`openAiChatCompletions`, `anthropicMessages`)에만 그 차이를 모았다. 새 제공자는 `PROVIDERS`에 한 줄로 추가한다.
- **원문 근거 확인을 따로**: 어떤 분석기가 무엇을 내든 저장 전에 같은 대조를 거치게 하려고 분석과 확인을 다른 파일로 뒀다.
- **패널은 값 → HTML**: `panelModel.js`가 화면에 쓸 값을 모으고, `content/panel/`의 함수들은 그 값을 받아 HTML 문자열만 만든다. 클릭 처리와 상태는 `main.js` 한 곳에 있다.
- **빌드 없음**: `shared/` 파일은 classic script(콘텐츠 스크립트, `importScripts`)와 CommonJS(`require`)를 겸한다. 각 파일은 `globalThis.ZetaCodex.<파일 이름>`에 자신을 등록하고, Node에서는 `module.exports`로 내보낸다. 그래서 `manifest.json`과 `background.js`의 불러오는 순서가 의존 순서다.

### 저장 형식

```js
// chrome.storage.local
{
  "codex:{plotId}": {
    plotId, plotName,
    characters: { "쿠레아": { name, imageUrl, fragments: [
      { character, speaker?, category, fact, evidence, roomId, messageId, at }   // 기억 조각(사실 노드): 분석기가 낸 facts 중 근거 확인을 통과한 것
    ] } },
    relations: [{ from, to, label, evidence, messageId, at }],                   // 이름 붙은 엣지
    threads: [{ id, character, title, foreshadow, trigger, status, payoff?, messageId, at }], // 떡밥
    suggestions: [{ text, kind, kindLabel, reason, target, source }],            // 마지막 추천
    seen: ["MESSAGE-..."]          // 이미 분석한 답변 id (최근 500개)
  },
  "room:{roomId}": "{plotId}",
  "settings": { mode, provider, apiKey, model, baseUrl }
}
```

### 참고한 연구

- 추천 카드 세 유형은 Hu et al., "Asking Follow-up Questions for Information Elicitation"(CSCW 2024)의 후속 질문 분류(언급된 개념, 관련 개념, 일반)를 따랐다.
- 떡밥을 foreshadow, trigger, payoff로 저장하고 trigger를 노려 묻는 구조는 CFPG(Yun et al., arXiv 2601.07033)를 참고했다.
- LLM 입력을 이번 화자의 한 단계 이웃으로 줄인 것은 RoleRAG(Wang et al., arXiv 2505.18541)를 참고했다.
- 근거를 원문 그대로 복사하게 하고 코드로 대조하는 방식, 노드마다 출처를 남기는 방식, LLM이 없을 때 규칙으로 동작하는 구조는 설명서 5장에 출처와 함께 정리했다. Chaotic Lorebooks(AGPL-3.0)는 구조만 참고했고 코드는 가져오지 않았다.

## LLM 실제 검증

테스트 대화방의 실제 기록(`test/fixtures/history-real.json`, 캐릭터 답변 4개)을 익스텐션과 같은 함수로 DeepSeek(theHive)에 보내 3회 실행했다. 키는 환경 변수로만 넘긴다.

```bash
LLM_API_KEY=... node scripts/verify-llm.cjs            # 기본 제공자 hive
LLM_API_KEY=... node scripts/verify-llm.cjs openai gpt-4.1-mini
```

| 항목 | 1회 | 2회 | 3회 |
| --- | --- | --- | --- |
| 사실 통과 / 탈락 | 10 / 0 | 12 / 0 | 12 / 0 |
| 관계 통과 / 탈락 | 3 / 0 | 2 / 0 | 1 / 0 |
| 떡밥 통과 / 탈락 | 2 / 0 | 1 / 0 | 1 / 0 |
| 떡밥 해소 통과 / 탈락 | 0 / 1 | 0 / 0 | 0 / 0 |

- 첫 버전에서 유즈의 "좋아하는 것"으로 잘못 저장되던 "피 냄새도 좋고, 불고기 먹을 때도 좋아하고..."(유즈가 쿠레아에 대해 한 말)는 3회 모두 쿠레아의 "좋아하는 것", 말한 사람 유즈로 저장됐다.
- 탈락 1건은 모델이 해소 근거에 원문 대신 자기가 쓴 요약문을 넣은 경우다. 개발 중에는 쿠레아 본인 대사의 화자를 유즈로 적은 사실이 두 번 탈락해, 근거가 주인공 본인 대사에 있으면 화자를 바로잡도록 고쳤다.
- 모델이 낸 추천 질문 36개 중 26개가 쓰였다. 예: "그 친구가 공원에서 정확히 뭘 봤대?"(떡밥), "쿠레아, 왜 유즈한테만 그러는 거야?"(방금 나온 사실), "쿠레아한테 피를 준다는 건 무슨 뜻이야?"(관련 인물), "쿠레아는 앞으로 뭐 하고 싶어?"(잠긴 칸).
- 남은 문제: 원문 대조는 해석까지 검사하지 못한다(피를 주는 이야기가 "뽀뽀"로 요약된 사례). 플레이어가 자신을 "오빠"라고 부르는 추천 질문이 3회 실행에서 2개 남았다. 호출 하나는 2.4~7.9초 걸렸다.

실행 기록 원본은 `docs/llm-check/`에 있다. 실제 대화방에서는 LLM 방식으로 메시지 2개를 보내 추천 카드, 그래프 갱신, 새 떡밥과 떡밥 해소 알림을 확인했다. 자세한 결과와 그 과정에서 고친 문제는 [설명서](docs/설명서.pdf) 6~7장에 있다.

## 테스트

Node.js 20 이상이 필요하다. 외부 패키지는 쓰지 않는다.

```bash
node --test test/
# 또는
npm test
```

57개 테스트가 근거 원문 대조(주인공과 화자 분리, 잘못 적힌 화자 바로잡기), 관계·떡밥·해소 검증과 병합, 추천 질문의 유형 배분과 걸러내기, 그래프 배치, 규칙 기반 사실·떡밥 감지, LLM 요청 형식(DeepSeek, 직접 입력 주소)과 응답 파싱, 그래프 요약 범위, SSE 파싱을 다룬다.

## 한계

- 원문 대조는 지어낸 근거를 막지만 요약과 분류가 맞는지는 보장하지 않는다.
- 떡밥의 trigger는 모델의 추정이고, 떡밥 해소는 LLM 방식에서만 판단한다.
- 규칙 기반 방식은 관계를 찾지 못하고, 주어가 생략된 문장을 화자의 이야기로 저장한다.
- 사실이 뒤집혀도 이전 사실을 고치지 않는다. 장소, 물건 노드는 없다.
- 이번 변경 뒤 실제 대화방은 LLM 방식으로 확인했다. 규칙 기반 방식은 단위 테스트로 확인했다.
- 제타 웹의 API 경로나 응답 형식이 바뀌면 `shared/zetaApi.js`를 고쳐야 한다.
