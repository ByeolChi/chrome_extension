# ClickGuide 시장 조사 (기준일 2026-11-17)

ClickGuide 로드맵용 시장 조사 보고서의 한국어 번역본입니다. 영문 원본은 같은 폴더의 `click-guide-market-research-2026-11-17.md`이며, 출처 URL과 수치는 원본 그대로입니다.

근거: 이번 조사에서 직접 가져와 읽은 각 업체의 가격·문서 페이지입니다([n]은 하단 출처 번호). "(미확인)"은 확인하지 못한 내용입니다. 가격은 USD, 사용자(좌석) 1명당 월 기준이며, 한 페이지에 라벨 없는 가격이 둘이면 낮은 쪽을 연간 결제로 가정했습니다. 일반적인 유료 제한 패턴: Free = 캡처 + 공유 링크, Pro = 내보내기, 캡처 전 블러, 데스크톱 캡처, 브랜딩, 댓글, 1~2주 버전 기록, Enterprise = PII 자동 마스킹, 번역, SCORM, 분기, MCP, SSO/SCIM, 감사 로그.

## 1. 비교표

| 도구 | 캡처 방식 / 플랫폼 | 유료 최저가 | 유료 제한과 AI 기능 | 개인정보, 오프라인, 라이브 오버레이 |
|---|---|---|---|---|
| Scribe [1-6] | Chrome/Edge 확장, 데스크톱(Pro), 모바일; 클릭 스크린샷; Autocapture(2026-10) | Free; Pro Team $13-17(최소 5석), Personal $25-35 | Free: 웹 전용, 내보내기·블러 없음. Pro: PDF/HTML/MD/Word, Confluence, Smart Blur, AI 개선. Ent: 자동 마스킹, 110개 언어 번역(한국어 포함, 2025-09, 1년 넘은 정보), SSO | 클라우드, SOC 2; 자체 호스팅 언급 없음; 화면 안내(on-screen guidance)가 전 등급에 있음(요금표에서 추정, 미확인) |
| Tango [7-10] | Chrome/Edge 확장; 데스크톱(Pro) | Free(워크플로 5개); Pro $15-22 | Free: 링크/임베드만. Pro: PDF/MD/HTML, 블러, 음성으로 단계 작성. Ent: PII 자동 블러, 분기, 번역, MCP, SSO. 단계 문장은 영어로만 생성 | Guide Me/Pins: 확장+계정 필요, 확장으로 캡처한 것만 지원; 온프렘 언급 없음 |
| Guidde [12] | 확장, 데스크톱/모바일(Business); 영상+문서 | Free(영상 25개); Pro $19-29; Business $39-59 | Pro: 블러, 브랜드 키트, PDF/PPT/영상. Business: AI 음성. Ent: 번역, Magic PII 마스킹, SCORM, SSO(페이지 내용이 서로 모순) | Broadcast(앱 내 영상); SOC 2는 찾지 못함 |
| iorad [13] | Chrome/Firefox/Edge + 데스크톱; 단계마다 스크린샷 | Free; $200/월; Team $500/월(+좌석당 $50) | 브랜딩/분석/SSO는 유료. Ent: SCORM/HTML/SharePoint 패키지, 100개 이상 언어. AI 에이전트, MCP(베타) | "Try" 시뮬레이션, 임베드 |
| Dubble [14] | Chrome 확장 | Free; Pro $18(작성자 3명) | Free에 블러, PDF, 임베드 포함; Pro: 화면 녹화, API; AI 기능 표기 없음 | 언급 없음 |
| Folge [15] | 데스크톱 Win/mac; 클릭 스크린샷 | Free(가이드 5개); 일시불 $89; $155/석 | 내보내기 11종(Word/PPT/HTML/MD/JSON), Confluence/Notion; SCORM 1.2 무료(2026-07); BYOK 비전 AI | 전부 로컬; 버튼을 눌러야만 스크린샷 전송; 네트워크 드라이브에서 .flgg 파일 공유; 한국어 UI 없음 |
| StepShot / UiPath Task Capture [24] | 데스크톱 레코더(stepshot.net이 여기로 301 리다이렉트; 이름 변경 여부는 미확인) | 영업 문의 | Word/PDD 내보내기, 같은 화면의 동작 병합 | 언급 없음 |
| Glitter AI [16] | 확장 + 데스크톱 | Free; Growth $249/월(다른 출처는 사용자당 약 $16-20, 미확인) | 부가 옵션: 온디바이스 블러 $200, SCORM/PPT $100, 오프라인 플레이북 $150 | 업로드 전 블러(유료) |
| Clueso [17] | 확장으로 녹화 → 영상+문서 | Free; $40; $120 | MP4/GIF/번역은 전 요금제; Ent: PII 블러, SCORM, SSO | MCP는 전 요금제 |
| ScreenSteps [18] | 클릭 캡처 + 음성 설명 | 연 $6,000부터 | Sidekick(앱 내 안내) 포함 등급은 $9,000부터 | 언급 없음 |
| Supademo, Arcade, Navattic, Storylane, Walnut [19-23] | 스크린샷/영상; HTML(DOM) 캡처는 Navattic/Walnut은 기본, 나머지는 상위 요금제 | Supademo $38-50; Arcade $42-50; Storylane $40-50; Walnut 월 $575 이상 | AI 음성/아바타는 크레딧 과금; SSO는 Growth/Ent; Smart Blur는 확장 전용 | 오프라인 데모는 제한(Growth/Ent/부가); 라이브 오버레이 없음 |
| WalkMe, Whatfix, Pendo, Userlane [27-29] | DOM에 고정된 오버레이 | 견적제(제3자 추정 연 약 $12K-400K) | Whatfix 에이전트(2025-09), WalkMe AI 저작(2026-02), Userlane 자동 번역 | Whatfix 자체 서버/온프렘; WalkMe 콘텐츠 자체 호스팅(검색 스니펫) |
| Snagit [25] | 데스크톱 Step Capture | 연 KRW 39,900 | Smart Redact(AI), Steps 템플릿, Word(2025-08), PowerPoint(2026-02) | 로컬 앱 |
| Steps Recorder [26] | Windows 내장 | 무료 | 2023-11 지원 중단 예고(deprecated); Microsoft Learn(2026-11-11 갱신): 향후 릴리스에서 제거 예정 | 로컬 |
| Trupeer, Layerpath [30] | 확장; AI 문서/영상 | Trupeer $40-49; Layerpath $50 | Trupeer의 PII 블러는 Ent; Layerpath는 에이전트가 만드는 워크스루 | 클라우드 |

## 2. ClickGuide에 없으면서 경쟁 도구에 반복되는 기능 (빈도 x 가치: 로컬 우선, 한국어, 망분리 환경 기준)

빈도는 제가 읽은 페이지를 기준으로 직접 센 값입니다.

1. **DOCX/PPTX 내보내기** (8개 도구: Scribe, Folge, Snagit, Guidde, Glitter, Trupeer, iorad, UiPath). SOP는 보통 Office 파일로 다룹니다(추정). 클라이언트에서 생성하면 오프라인에서도 동작합니다. 한글 폰트를 포함해야 합니다(Tango는 CJK 지원 PDF를 내세움 [10]). 제가 읽은 페이지 중 HWP를 언급한 곳은 없었으며, 한국 시장의 기회일 수 있습니다(추정).
2. **캡처 전 민감 텍스트 자동 탐지 + 블러를 모든 단계로 전파** (자동 탐지 7개: Scribe, Supademo, Snagit, 그리고 Enterprise 전용인 Tango/Guidde/Clueso/Trupeer; 전파: Folge Bulk Blur, Snagit 유사 항목 찾기). Supademo는 이메일, 숫자, 통화를 대상으로 합니다 [19]. Scribe는 150개 이상 PII 범주를 주장합니다(업체 주장) [2]. DOM 텍스트 검사 단계를 추가하고 한국형 패턴(주민등록번호, 전화번호)을 넣을 수 있습니다. 업체들의 한국형 PII 지원 여부는 미확인입니다.
3. **로컬 "따라하기" 오버레이** (7개 이상: Tango Guide Me, Scribe, ScreenSteps, WalkMe, Whatfix, Userlane, Pendo). 서버가 필요 없고, 이미 요소 박스와 접근 가능한 이름(accessible name)을 저장하고 있습니다. 위험: 선택자 변경으로 인한 깨짐.
4. **편집 기능 보강**: 자르기/확대, 화살표, 텍스트, 번호 배지(약 9개 도구; Folge는 영역 확대를 포함한 주석 도구 9종 [15]); 회사 로고/머리글/개정 이력 템플릿(약 14개 도구).
5. **원클릭 한영 번역**(설정된 LLM 사용)(약 12개 도구; Scribe [6]와 Tango [10]에서는 Enterprise 전용).
6. **패키징과 배포**: Confluence/Notion/SharePoint용 서식 있는 텍스트 붙여넣기; SCORM 1.2(Folge는 무료 [15]; Guidde/Clueso는 Enterprise; Glitter는 $100 부가); 정책 기반 설치 방법 문서화. Tango가 Enterprise에서 "원격 확장 설치"를 판매하기 때문입니다 [7].
7. **단계 병합/분할/섹션/분기**(Tango Ent, Clueso, ScreenSteps, Folge의 중첩)와 수동 이미지 단계. 데스크톱 캡처는 약 11개 도구가 지원하지만 확장 프로그램으로는 할 수 없습니다.
8. **MCP/API**(약 12개 도구). JSON과 Markdown ZIP이 이미 오프라인 RAG 용도를 충족합니다. 스키마를 문서화하세요.

제외 권장: 음성 해설/영상, 자동 캡처(Autocapture), 분석, SSO/SCIM.

## 3. ClickGuide의 진짜 차별점 (전수 조사는 아님: Chrome 웹 스토어의 롱테일은 검색하지 않음)

- **로컬 우선, 계정이 필요 없는 브라우저 확장.** Folge는 로컬이지만 데스크톱 전용입니다 [15]. Scribe의 보안 페이지에는 자체 호스팅이나 오프라인 모드가 없습니다 [5]. Tango Guide Me는 계정이 필요합니다 [9].
- **결정적(deterministic)이고 오프라인인 한국어 문장.** Tango는 영어로만 생성합니다 [10]. Scribe의 한국어 단계 문장 지원은 미확인입니다. Folge는 한국어 UI가 없고, AI 설명에는 비전 모델이 필요합니다 [15].
- **사내망 LLM, 스크린샷은 기본적으로 미전송.** Folge도 OpenAI 호환 키를 받지만 요청 시 스크린샷을 보냅니다 [15]. Scribe는 이미지가 아닌 텍스트만 외부 AI 제공업체에 보냅니다(30일 내 삭제, Enterprise는 끌 수 있음) [5]. Walnut은 BYOK를 최상위 등급에서만 포함합니다 [23].
- **제한 없는 내보내기와 마스킹.** 경쟁사는 내보내기와 캡처 전 블러를 좌석당 월 $13-35 유료 등급에서, 자동 마스킹을 Enterprise에서 제한합니다 [1][4][7][12]. 오프라인 패키지는 Glitter, Navattic, Storylane, Walnut에서 제한됩니다.

구조적 한계: 보이는 화면(뷰포트)만 캡처, 네이티브 앱 불가, 공유 링크 없음.

## 4. 2025~2026 트렌드

1. **수동(passive) 캡처와 "에이전트를 위한 문서"**: Scribe Autocapture, 2026-10-06(관리자가 지정한 앱 한정, 보안 필드는 입력 무음 처리, 사람이 검토) [2][3]; Optimize 에이전트 채팅(2026-07~11) [3]; 스토어 설명이 "팀과 AI 에이전트"를 겨냥 [34]; Layerpath 에이전트.
2. **MCP 확산**: Tango MCP(2026-11-04, Enterprise) [8]; Clueso, Supademo, Arcade, Storylane, Glitter; iorad는 베타; Walnut은 메뉴에만 표기.
3. **마스킹이 캡처 전으로 이동**: Scribe Smart Blur [4]; Snagit Smart Redact가 유사 항목을 찾음(2025-12) [25]; Folge Bulk Blur(2026-05) [15].
4. **한 번의 캡처, 여러 형식**: Tango 음성(1월), 번역(2월), 분기(3월), 영상 임베드(4월, 모두 2026) [8]; WalkMe 시뮬레이션과 50개 이상 언어 [27].
5. **크레딧 과금과 가격 변동**: Arcade 크레딧(페이지에 2026-11-18 변경이 언급됨) [20]; Scribe Pro Team이 $13 → $23 → $13으로 바뀌었다는 추적 사이트 기록(미확인) [32]; Tango가 1~2인 Pro 가격을 올림(경쟁사가 작성한 자료) [31].
6. **DAP 융합**: WalkMe Action Bar 기본 버전 무료 제공(2026-02) [27]; Whatfix 에이전트(2025-09, 오래된 정보) [28].
7. **로컬 우선 틈새가 채워지는 중**: Folge 온프렘 지원(2025-08, 세부 내용 미확인), 공유 드라이브용 Open Guide(2026-06) [15]. 한국 공공부문의 국가망보안체계(N2SF)는 생성형 AI/클라우드를 공개(O) 등급 데이터에만 허용하고, 기밀(C) 등급은 계속 격리하며 민감(S) 등급은 엄격히 통제합니다. 해당 기사들에는 전국 단위 시행 기한이 없습니다 [33].

## 5. 미확인 또는 오래된 정보

- 검색 스니펫에만 근거: Tango 번역 언어에 한국어가 포함되는지 [11]; Pendo AI 가이드(페이지 403); Scribe 도움말 페이지(403); WalkMe 자체 호스팅.
- Whatfix/WalkMe/Pendo 가격은 제3자 추정치이며, 여러 비교 페이지는 경쟁사가 작성했습니다. Guide Me의 등급 구분은 Tango 페이지와 [31]이 서로 다르며, Tango 페이지를 따랐습니다.
- Glitter 가격이 출처마다 상충합니다; Dubble의 AI/보안 정보는 없음; iorad의 캡처 내부 방식은 모름.
- Supademo 페이지에 "AI 시스템용 안내(notes for AI systems)"가 있었으며 무시했습니다.
- 일부 언론은 Steps Recorder가 24H2에서 제거됐다고 하지만, Microsoft의 제거 목록에는 없습니다.
- 조사하지 않음: Guidejar, HowdyGo, Whale, Stonly, UserGuiding.

## 출처

- [1] https://scribe.com/pricing
- [2] https://scribe.com/capture/autocapture
- [3] https://scribe.launchnotes.io/
- [4] https://scribe.com/library/smart-blur
- [5] https://scribe.com/security
- [6] https://scribe.launchnotes.io/announcements/translation
- [7] https://www.tango.ai/pricing
- [8] https://tango.launchnotes.io/
- [9] https://help.tango.ai/en/articles/6790534-what-is-guide-me
- [10] https://help.tango.ai/en/articles/5971712-can-tango-be-used-in-different-languages
- [11] https://help.tango.ai/en/articles/13441644-how-do-workflow-translations-work (검색 스니펫만 확인)
- [12] https://www.guidde.com/pricing
- [13] https://www.iorad.com/pricing
- [14] https://dubble.so/pricing
- [15] https://www.folge.me/pricing, https://folge.me/changelog, https://folge.me/help/guide/editor/ai-descriptions.html
- [16] https://www.glitter.io/pricing
- [17] https://www.clueso.io/pricing
- [18] https://www.screensteps.com/pricing
- [19] https://supademo.com/pricing, https://docs.supademo.com/create/by-demo-type/guided-screenshot-and-video-demos/smart-blur
- [20] https://www.arcade.software/pricing, https://www.arcade.software/pricing-interactive-demos
- [21] https://www.navattic.com/pricing
- [22] https://www.storylane.io/pricing
- [23] https://www.walnut.io/pricing
- [24] https://www.uipath.com/product/task-capture
- [25] https://www.techsmith.com/?p=308034, https://www.techsmith.com/store/snagit
- [26] https://learn.microsoft.com/en-us/windows/whats-new/deprecated-features, https://learn.microsoft.com/en-us/windows/whats-new/removed-features
- [27] https://www.walkme.com/blog/q1-26-release/
- [28] https://itbrief.co.uk/story/whatfix-unveils-ai-agents-to-boost-enterprise-user-productivity, https://support.whatfix.com/docs/does-whatfix-support-both-on-premise-and-cloud-deployments
- [29] https://docs.userlane.com/docs/create-userlane-content-with-ai
- [30] https://www.trupeer.ai/pricing, https://www.layerpath.com/pricing
- [31] https://www.layerpath.com/compare/scribe-vs-tango (경쟁사가 작성한 자료)
- [32] https://pricingsaas.com/companies/scribe/diffs/2026W41 (제3자 추적 사이트)
- [33] https://www.newsis.com/view/NISX20260313_0003547805, https://www.ddaily.co.kr/page/view/2026030609563895169
- [34] https://chromewebstore.google.com/detail/scribe-ai-documentation-s/okfkdaglfjjjfefdcppliegebpoegaii
