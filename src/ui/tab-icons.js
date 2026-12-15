// 탭 이름 앞에 표시할 테마 연동 픽셀 도트 SVG 아이콘 (fill="currentColor"로 SillyTavern 테마 자동 추적)
const pixelSvg = (body) =>
    `<svg class="sr-tab-icon" viewBox="0 0 12 12" width="13" height="13" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;

export const TAB_ICONS = {
    // 씬판독기: 도트 돋보기
    workspaceScene: pixelSvg(
        '<rect x="3" y="1" width="4" height="1"/><rect x="2" y="2" width="1" height="1"/><rect x="7" y="2" width="1" height="1"/>' +
        '<rect x="1" y="3" width="1" height="4"/><rect x="8" y="3" width="1" height="4"/>' +
        '<rect x="2" y="7" width="1" height="1"/><rect x="7" y="7" width="1" height="1"/><rect x="3" y="8" width="4" height="1"/>' +
        '<rect x="8" y="8" width="1" height="1"/><rect x="9" y="9" width="1" height="1"/><rect x="10" y="10" width="1" height="1"/>'
    ),
    // 100로그: 도트 책/기록장
    workspaceBacklog: pixelSvg(
        '<rect x="2" y="1" width="8" height="1"/><rect x="2" y="10" width="8" height="1"/>' +
        '<rect x="1" y="2" width="1" height="8"/><rect x="10" y="2" width="1" height="8"/>' +
        '<rect x="3" y="2" width="1" height="8"/><rect x="5" y="4" width="4" height="1"/><rect x="5" y="6" width="3" height="1"/>'
    ),
    // 판독 결과: 도트 체크/리포트 막대
    results: pixelSvg(
        '<rect x="1" y="10" width="10" height="1"/>' +
        '<rect x="2" y="6" width="2" height="4"/><rect x="5" y="4" width="2" height="6"/><rect x="8" y="2" width="2" height="8"/>'
    ),
    // 전개 설정: 도트 나침반/분기 화살표
    flow: pixelSvg(
        '<rect x="1" y="5" width="5" height="2"/>' +
        '<rect x="6" y="4" width="1" height="1"/><rect x="7" y="3" width="3" height="1"/><rect x="9" y="2" width="1" height="3"/>' +
        '<rect x="6" y="7" width="1" height="1"/><rect x="7" y="8" width="3" height="1"/><rect x="9" y="7" width="1" height="3"/>'
    ),
    // 갈등용 진행: 도트 번개/충돌 스파크
    conflict: pixelSvg(
        '<rect x="6" y="1" width="3" height="1"/><rect x="5" y="2" width="3" height="1"/><rect x="4" y="3" width="3" height="1"/>' +
        '<rect x="3" y="4" width="6" height="2"/>' +
        '<rect x="5" y="6" width="3" height="1"/><rect x="4" y="7" width="3" height="1"/><rect x="3" y="8" width="3" height="1"/><rect x="2" y="9" width="2" height="2"/>'
    ),
    // 인물 판정: 도트 인물 실루엣
    characters: pixelSvg(
        '<rect x="4" y="1" width="4" height="1"/><rect x="3" y="2" width="6" height="3"/><rect x="4" y="5" width="4" height="1"/>' +
        '<rect x="2" y="7" width="8" height="1"/><rect x="1" y="8" width="10" height="3"/>'
    ),
    // 통합관리설정: 도트 톱니바퀴
    settingsShared: pixelSvg(
        '<rect x="5" y="1" width="2" height="2"/><rect x="5" y="9" width="2" height="2"/>' +
        '<rect x="1" y="5" width="2" height="2"/><rect x="9" y="5" width="2" height="2"/>' +
        '<rect x="3" y="3" width="6" height="6"/><rect x="5" y="5" width="2" height="2" fill="var(--SmartThemeBlurTintColor, #222)"/>'
    ),
    // 씬판독기설정: 도트 슬라이더
    settingsScene: pixelSvg(
        '<rect x="1" y="2" width="10" height="1"/><rect x="3" y="1" width="2" height="3"/>' +
        '<rect x="1" y="6" width="10" height="1"/><rect x="7" y="5" width="2" height="3"/>' +
        '<rect x="1" y="10" width="10" height="1"/><rect x="4" y="9" width="2" height="3"/>'
    ),
    // 100로그설정: 도트 저장 디스크
    settingsBacklog: pixelSvg(
        '<rect x="1" y="1" width="9" height="1"/><rect x="1" y="10" width="10" height="1"/>' +
        '<rect x="1" y="2" width="1" height="8"/><rect x="10" y="2" width="1" height="8"/>' +
        '<rect x="3" y="2" width="5" height="3"/><rect x="3" y="7" width="6" height="3"/>'
    ),
};
