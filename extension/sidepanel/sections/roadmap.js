// The relationship roadmap: stage names, a progress bar and how many pages are left.
(function (root) {
  'use strict';

  const { codexRules } = root.ZetaCodex;
  const { escapeHtml } = root.ZetaCodex.panel;

  function renderRoadmap(characterName, openPageCount) {
    const currentStage = codexRules.stageForOpenPageCount(openPageCount);
    const nextStage = codexRules.nextStageAfter(openPageCount);
    const pageCount = codexRules.CATEGORIES.length;
    const stageItems = codexRules.RELATIONSHIP_STAGES.map((stage) => {
      const className = stage === currentStage ? 'current' : stage.minOpenPages <= openPageCount ? 'reached' : '';
      return `<li class="${className}">${escapeHtml(stage.name)}</li>`;
    }).join('');
    const percent = Math.round((openPageCount / pageCount) * 100);
    const nextText = nextStage ? `'${nextStage.name}'까지 ${nextStage.minOpenPages - openPageCount}칸 남았습니다.` : '모든 칸을 채웠습니다.';
    return `<section class="roadmap" aria-label="관계 로드맵">
      <ol aria-hidden="true">${stageItems}</ol>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${pageCount}" aria-valuenow="${openPageCount}"><div style="width:${percent}%"></div></div>
      <p class="next">${escapeHtml(characterName)} · ${escapeHtml(currentStage.name)} · ${escapeHtml(nextText)}</p>
    </section>`;
  }

  root.ZetaCodex.panel.renderRoadmap = renderRoadmap;
})(globalThis);
