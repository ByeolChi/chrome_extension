# CleanShot Picker 시장 조사 (기준일 2026-11-18)

CleanShot Picker 로드맵용 시장 조사 보고서입니다. 2026-11-17에 화면 캡처·페이지 정리 도구 약 30종을 넓게 조사했고, 2026-11-18에 그중 10개를 골라 가격·기능·개인정보를 공식 페이지와 Chrome 웹 스토어에서 다시 확인했습니다. 선정 기준은 사용자가 많은 캡처 확장 5개, 기업 PC에서 흔히 쓰는 도구 3개(Snagit, Windows 캡처 도구, Edge 스크린샷), 페이지를 고친 뒤 찍는 직접 경쟁 확장 2개입니다.

근거: 각 업체의 가격·기능·개인정보처리방침 페이지, Chrome 웹 스토어·Edge 추가 기능 등록 정보, 공개 저장소의 manifest입니다([n]은 하단 출처 번호). JS로만 그려지는 페이지(Awesome Screenshot 가격, GoFullPage Premium)는 헤드리스 브라우저로 읽었습니다. "(미확인)"은 확인하지 못한 내용, "(제3자)"는 업체가 아닌 곳의 자료, "(검색 스니펫)"은 페이지를 열지 못하고 검색 결과 요약으로만 본 내용, "(11-17 조사)"는 2026-11-17 조사에서만 확인한 내용입니다. 가격은 USD(Snagit만 원화), 연간 결제 기준이며 날짜가 적힌 가격표는 없었습니다. 사용자 수와 업데이트 날짜는 Chrome 웹 스토어 표시값이고, 수집 항목은 개발자가 스토어에 직접 신고한 내용입니다. 비교표의 확장 7개는 모두 스토어의 표준 선언 세 가지(제3자에게 판매하지 않음, 핵심 기능과 무관한 용도로 쓰지 않음, 신용 평가에 쓰지 않음)를 했습니다. 일반적인 유료 제한 패턴: Free = 전체 페이지·영역 캡처와 기본 주석; 유료(월 $1~12) = 블러, 자르기, 전체 주석, URL·시각 도장, 클라우드 용량; 팀·Enterprise = SSO, 데이터 보존 정책.

## 1. 비교표

| 도구 | 형태 / 사용자 수 | 유료 최저가 | 캡처, 편집, 가리기 (유료 제한 포함) | 개인정보: 저장 위치, 계정, 권한, 스토어에 신고한 수집 항목 |
|---|---|---|---|---|
| Awesome Screenshot [1] | Chrome 확장(Edge 설치 경로 안내), 데스크톱; 400만 명, 2026-11-13 업데이트 | Free(스크린샷 100개, 로컬 저장은 무제한으로 표기); Basic $5(월 결제 $6); Professional $6(월 결제 $8) | 보이는 영역, 전체 페이지, 영역, 화면 전체, 앱 창, 지연; PNG/JPG/PDF, 클립보드, 공유 링크; 도형·화살표·텍스트(Free는 기본 도구만); 블러(등급 미확인) | 로컬 저장 또는 계정 클라우드(기본값 미확인); 다운로드 하위 폴더 자동 저장(2025-01); "웹사이트 콘텐츠" 처리 신고 |
| GoFullPage [2] | Chrome·Edge 확장; 1,100만 명, 2026-11-07 | Free(무제한, 스크롤 캡처); Premium 월 $1(1주 체험); Enterprise 문의 | 전체 페이지 전용(안쪽 스크롤 영역, iframe 포함); PNG/JPEG/PDF; 자르기·주석·블러·URL과 시각 도장은 Premium | 결과를 새 탭에서 열어 로컬 저장(업로드 언급 없음); 수집 없음으로 신고; 기본 동작에 추가 권한 없음, iframe 캡처에는 선택적 전체 사이트 권한(2025-09 블로그) |
| FireShot [3] | Chrome·Firefox·Edge 확장, Windows 편집기; 300만 명, 2026-11-14 | Free(Lite, 제한 미표기); Pro 연 $39.95(월 $3.33) 또는 평생 $99.95(2대, 개인용) | 전체 페이지, 보이는 영역, 선택 영역; PDF(링크 유지)/PNG/JPEG, 클립보드; 편집·주석·블러·URL과 시각 도장·이미지 호스트 업로드는 Pro | "로컬 저장", "오프라인 동작", Pro는 "100% 비공개(기기 내 생성)"; 수집 없음으로 신고; 웹사이트 개인정보처리방침은 2019년판(웹사이트에 Google Analytics 사용) |
| FuseBase(구 Nimbus Screenshot) [4] | Chrome 확장 "FuseBase Pro"(Nimbus Web); 1만 명, 3.6점, 2026-04-30 | Capture PRO 연 구독(주문 페이지에 금액 없음; 제3자 약 연 $60) | 영역, 전체 페이지, 창; 영상 MP4/GIF; 화살표·스티커·텍스트·강조·자르기; 블러·워터마크는 Premium; Slack/Drive/Dropbox/YouTube 업로드 | FuseBase 클라우드 저장 중심, 무료판도 계정 필요(제3자); 개인 식별 정보·인증 정보·웹사이트 콘텐츠 수집 신고; SOC 2·HIPAA 배지(범위 불명); Edge 버튼은 Chrome 웹 스토어로 연결 |
| Zight(구 CloudApp) [5] | Chrome 확장+데스크톱; 8만 명, 2026-11-18 | Free(1명, 1GB, 최근 캡처 50개, 블러 없음); Create $9.95; Collaborate $12; Scale 견적 | 보이는 영역, 전체 페이지, 영역, 전체 화면; 공유 링크; 텍스트·화살표·도형; 블러는 Create부터; 캡처 전에 페이지 요소를 골라 블러(11-17 조사) | 계정 필요, 녹화는 끝나면 자동 업로드해 링크 생성; 개인 식별 정보·인증 정보·개인 통신·웹 기록·사용자 활동 수집 신고; "Request Logs"가 콘솔 로그·네트워크 요청·기기 정보 수집; Okta 등 SSO·SCIM·맞춤 데이터 보존은 Scale |
| Snagit [6] | 데스크톱(Windows/Mac), Chrome 확장 없음 | 연 ₩39,900(구독 전용, 한국 지역 스토어 표시) | 스크롤 캡처, Step Capture; PNG/JPG/GIF/PDF/MP4; 화살표·콜아웃·텍스트; 블러, Smart Redact(이메일·전화번호·카드번호를 자동으로 블러 또는 가림) | 로컬 앱, Screencast 호스팅은 공유할 때; 구매 계정으로 활성화; Screentelligence는 "기기에서 처리해 민감 데이터가 기기를 떠나지 않음"; 한국어 UI 없음 |
| Windows 캡처 도구 [7] | Windows 내장 | 무료 | 자유형·사각형·창·전체 화면·동영상, 지연; 스크린샷 폴더 자동 저장, 클립보드; 펜·형광펜·도형·자르기; Quick redact(이메일·전화번호), 텍스트 작업(OCR) | 로컬; "텍스트 인식은 모두 기기에서 처리"; AI 기능 일부는 Copilot+ PC 전용 |
| Edge 스크린샷(구 웹 캡처) [8] | Edge 내장 | 무료 | 전체 페이지 또는 선택 영역(Ctrl+Shift+S); 클립보드 복사, 저장; 펜 필기 | 업로드 언급 없음; 관리자가 WebCaptureEnabled 정책으로 끌 수 있음(2026-11-03 문서); 캡처 내용으로 시각적 이미지 검색 가능(전송 대상·기본값 미표기) |
| Content Edit & Blur [9] | Chrome·Edge 확장, MIT 오픈소스; 6천 명, 2026-10-06 | 전부 무료("유료 기능·계정 없음") | 보이는 탭 PNG 캡처; 숨기기, 텍스트 수정(Alt+R 일괄 치환), 이미지 교체; 블러(약/강, "이미지에서 되돌려질 수 있음")와 Redact(요소·영역 단색 블록); 화살표·박스·강조·메모·자유 그리기 | "백엔드, 데이터 수집, 텔레메트리, 외부 요청 없음", 편집 내용은 chrome.storage.local; 수집 없음으로 신고; 권한: `<all_urls>` 호스트 권한과 전체 사이트 콘텐츠 스크립트 |
| Hoverify [10] | 웹 개발 도구 모음 확장(Edge 지원 표기, Edge 스토어 등록은 못 찾음); 2만 명, 2026-11-13 | 연 $35(자동 갱신 없음) 또는 평생 $99, 브라우저 3개; 무료·체험 없음(14일 환불) | 보이는 영역, 전체 페이지, 드래그 영역, 단일 요소; 이미지·PDF; 주석과 편집기; 비주얼 편집기로 요소 이동·크기 조절·회전, 문구 수정 | 로컬 내보내기, 선택적 Google Drive 연결; 라이선스 계정 필요; 개인 식별 정보 수집 신고; AI는 사용자가 넣은 OpenRouter 키로 외부 모델 사용; MCP 서버는 현재 탭과 에이전트가 연 탭에만 접근 |

## 2. CleanShot Picker에 없으면서 경쟁 도구에 반복되는 기능 (빈도 x 가치: 문서·매뉴얼·보고서용 웹 화면, 기업 환경)

빈도는 비교표 10개 도구를 기준으로 직접 센 값이며 유료 등급 전용도 포함합니다.

1. **전체 페이지·영역·요소 캡처** (전체 페이지 8개: Windows 캡처 도구·Content Edit & Blur만 없음; 영역 8개: GoFullPage·Content Edit & Blur만 없음; 요소 단위는 Hoverify, FireShot Pro(11-17 조사)). 지금 흐름에 맞추면 Enter = 보이는 영역, E = 선택한 요소, F = 전체 페이지입니다. GoFullPage는 iframe까지 찍으려고 선택적 전체 사이트 권한을 요청합니다 [2]. 스크롤 이어 붙이기가 activeTab 범위 안에서 되는지 먼저 확인하세요.
2. **가벼운 주석: 박스, 화살표, 번호 배지** (10개 모두 주석 기능이 있음; GoFullPage·FireShot은 유료). 매뉴얼에서 많이 씁니다. 편집기를 새로 만들기보다 지금의 이동·크기 핸들을 재사용하는 오버레이로 만드세요.
3. **클립보드 복사** (7개: Awesome Screenshot, FireShot, Windows 캡처 도구, Edge, 그리고 GoFullPage·Zight·Snagit(11-17 조사)). 만들기 쉽고 가치가 큽니다. 새 권한과 설치 경고가 생기는지 먼저 확인하세요.
4. **민감 정보 자동 제안: 이메일, 전화번호, 카드번호, 주민등록번호** (10개 중 2개: Snagit Smart Redact, Windows 캡처 도구 Quick redact, 둘 다 기기 내 처리. 비교표 밖에서는 Xnapper, PageRedact, Blurry Site 등 10개 이상(11-17 조사)) [6][7][21]. 기업 환경에서 가치가 큽니다. 로컬 DOM 텍스트를 검사해 후보를 검은 박스로 제안하고 사용자가 확정하게 하세요. DOM 검사는 이미지, canvas, cross-origin iframe 속 글자를 놓칩니다(Jam도 iframe 공백을 문서화) [17]. 업체들의 한국형 패턴(주민등록번호) 지원은 미확인입니다.
5. **URL·시각 도장** (GoFullPage Premium, FireShot Pro, Snagit 캡처 정보(11-17 조사)). 보고서·감사 증적용으로 가치가 크고 만들기 쉽습니다.
6. **사이트별 정리 규칙 저장** (Content Edit & Blur; 비교표 밖 uBO, Page Patch, Blurry Site, RedactShield) [9][18][21]. 같은 매뉴얼을 반복해서 찍을 때 유용합니다. "전부 원상 복구" 원칙과 부딪히므로 선택 사항으로 두고 로컬에만 저장하세요.
7. **출력 형식: JPG·PDF** (JPG 4개: Awesome Screenshot, GoFullPage, FireShot, Snagit; PDF 5개: 앞의 넷과 Hoverify). 파일 이름 템플릿, 2배율 저장도 중간 가치입니다.

제외 권장: 지연 캡처(페이지가 살아 있으므로 불필요), OCR(DOM에 텍스트가 있음), 클라우드 공유 링크(기업 환경에서 책임 문제), 블러·모자이크(일부러 뺀 기능).

## 3. CleanShot Picker의 진짜 차별점 (전수 조사는 아님: Chrome 웹 스토어의 롱테일은 검색하지 않음)

- **살아 있는 페이지를 고친 뒤 캡처까지 키보드 하나로.** 주류 도구는 찍은 뒤 픽셀을 편집합니다. 비교표에서 페이지 자체를 고치는 도구는 Content Edit & Blur(숨기기, 텍스트 수정, 단색 Redact, 보이는 탭 캡처; 이동·크기 조절은 확인 못 함)와 Hoverify(이동·크기 조절·회전, 문구 수정, 캡처; 연 $35부터) 둘뿐입니다 [9][10]. 비교표 밖에서는 Page Patch(이동·크기 조절, 캡처 없음)와 VisBug(캡처 없음, 2026-09 보관 처리)가 있습니다 [19][21].
- **이동·크기 조절 자체는 더 이상 고유 기능이 아님.** 11-17 조사에서는 "캡처 도구 중 문서화된 곳 없음"이었지만, 11-18에 Hoverify 스토어 설명에서 요소 이동·크기 조절·회전을 확인했습니다 [10]. 남는 차이는 무료, 최소 권한, 저장 후 원상 복구, 그리고 8방향 핸들·방향키 1px/10px 조정 같은 세부 조작입니다(Hoverify의 세부 조작은 미확인).
- **검은 박스 전용 가리기**는 고유 기능이라기보다 입장입니다. Content Edit & Blur도 블러 옆에 단색 Redact를 두고, 자기 블러가 "이미지에서 되돌려질 수 있다"고 안내합니다 [9]. 업계 기본은 블러이며, GoFullPage·FireShot·FuseBase·Zight는 블러를 유료 등급에 둡니다 [2-5]. 단색 막대가 안전하다는 근거로는 픽셀화 복원 도구(Bishop Fox, 2022)와, 잘라 낸 이미지에 원본이 남은 aCropalypse(2023)가 있습니다 [12][13]. CleanShot Picker의 PNG는 덮어쓴 픽셀로 새로 인코딩합니다.
- **최소 권한.** 사이트 접근은 activeTab만 쓰고, 설치 경고는 downloads 권한의 "Manage your downloads"(다운로드 관리) 하나입니다. activeTab, scripting, storage, alarms는 경고가 없습니다 [11]. 가장 가까운 Content Edit & Blur는 `<all_urls>` 호스트 권한과 전체 사이트 콘텐츠 스크립트를 씁니다 [9]. 신뢰가 중요한 이유: 사용자 10만 명 이상인 FreeVPN.One이 몰래 화면을 캡처한 사례(2025-09) [14].
- **계정·클라우드·수집 없음.** 스토어에 수집 항목을 신고한 경쟁 확장은 Zight(개인 식별 정보, 인증 정보, 개인 통신, 웹 기록, 사용자 활동), FuseBase(개인 식별 정보, 인증 정보, 웹사이트 콘텐츠), Hoverify(개인 식별 정보), Awesome Screenshot(웹사이트 콘텐츠)입니다 [1][4][5][10]. GoFullPage, FireShot, Content Edit & Blur는 "수집 없음"으로 신고했습니다 [2][3][9]. 즉 로컬·무수집만으로는 고유하지 않고, 최소 권한과 합쳐야 차별점이 됩니다.
- **저장 후 전부 원상 복구.** uBO, Page Patch, Content Edit & Blur처럼 편집을 저장해 두는 도구와 다릅니다.
- **한국어 UI.** Snagit은 한국어 UI가 없고, Content Edit & Blur는 manifest에 현지화 흔적이 없습니다(나머지는 미확인) [6][9].

구조적 한계: 보이는 화면만 캡처, cross-origin iframe·closed shadow DOM 안의 개별 요소 조작 불가, chrome://·웹 스토어 페이지 불가.

주의할 점: "CleanShot" 이름이 macOS 앱 CleanShot X와 겹칩니다. 웹 스토어 등록 전에 상표·이름 위험을 확인하세요(법률 자문 아님, 미확인) [15]. 기업 기본 브라우저가 Edge인 경우가 많으니 Edge 추가 기능 등록도 고려하세요. Downloads/cleanshot 폴더 저장은 Awesome Screenshot에도 있어(2025-01) 차별점이 아닙니다 [1].

## 4. 2025~2026 트렌드

1. **민감 정보 자동 가리기가 기본 도구로 들어오고, 기기 내 처리를 강조**: Windows 캡처 도구 Quick redact(이메일·전화번호, "텍스트 인식은 기기에서"), Snagit Smart Redact(이메일·전화번호·카드번호; 2026-10부터 Microsoft OCR 기본)와 Screentelligence("민감 데이터가 기기를 떠나지 않음") [6][7]. 클라우드 도구는 이를 상위 등급에서 팝니다(Scribe·Tango·Marker.io Enterprise, Jam Team) [16][17]. Zight 영상 자동 가리기는 블러가 아니라 불투명 마스크를 씁니다 [5].
2. **캡처 전 DOM 가리기**: Marker.io CSS 클래스, Jam 속성, Zight·Scribe 요소 선택이 "민감 데이터가 서버에 가지 않음"을 내세웁니다 [5][16][17].
3. **AI·MCP가 캡처 도구로 들어옴, BYOK 포함**: Hoverify는 사용자의 OpenRouter 키로 AI를 쓰고 MCP 서버를 제공합니다. FuseBase AI 도우미, Zight AI 요약(유료), Windows 캡처 도구의 Copilot+ 전용 기능, Jam·Marker.io·BugHerd MCP(11-17 조사)도 있습니다 [4][5][7][10][17].
4. **꾸미기 앱의 AI 정리 기능은 아직 빈약**: CleanShot X 변경 기록(5.0.2, 2026-10)에 AI 정리·가리기가 없습니다 [15].
5. **구독·클라우드 확대와 일회성 구매의 공존**: Snagit 구독 전용(연 ₩39,900), Awesome Screenshot·Zight 연간 구독, FuseBase 계정·클라우드 중심. 반대로 FireShot(평생 $99.95)과 Hoverify(평생 $99, 연 구독도 자동 갱신 없음)는 일회성 구매를 유지합니다 [1][3][4][5][6][10]. 기존 강자들은 2026-11에도 계속 업데이트 중입니다(Awesome Screenshot 11-13, GoFullPage 11-07, FireShot 11-14, Zight 11-18).
6. **플랫폼 변화**: Chrome MV2 종료(Chrome 139, 스토어 정리 2026-08-31)로 기존 uBO가 Chrome에서 끝났고, VisBug는 2026-09-15 보관 처리되어 "관리되는 MV3 라이브 편집기" 자리가 비었습니다 [18][19]. Edge 스크린샷과 Windows 캡처 도구 같은 내장 기능이 기본 캡처 수요를 가져갑니다(추정) [7][8]. Chrome에는 성숙한 내장 스크린샷 UI가 없고(미확인), Gemini "화면에서 선택"은 파일이 아니라 프롬프트 입력용입니다 [20].

## 5. 미확인 또는 오래된 정보

- 가격 미확인: FuseBase Capture 금액(주문 페이지에 금액 없음, 제3자 약 연 $60), Awesome Screenshot 팀 가격, GoFullPage Enterprise, FireShot Lite 제한, Snagit 미국 가격(약 연 $39, 검색 스니펫)과 원화 가격의 VAT 포함 여부.
- 개인정보 미확인: Awesome Screenshot 기본 저장 위치·계정 필요 여부·텔레메트리, GoFullPage 개인정보처리방침(JS 전용 페이지), Zight 스크린샷 기본 업로드 여부와 AI 처리 위치, Snagit·Windows 캡처 도구·Edge 텔레메트리, Edge 시각적 검색의 전송 대상과 기본값, Hoverify 개인정보처리방침. 경쟁 확장의 설치 권한은 Content Edit & Blur만 manifest로 확인했습니다.
- 기능 미확인: Content Edit & Blur의 이동·크기 조절과 다운로드 처리, Hoverify의 블러·가리기·지연, Snagit 텍스트 추출, 대부분 도구의 한국어 UI.
- Edge 추가 기능: Edge 스토어 검색은 관련도 순이라 "찾지 못함"이 "없음"은 아닙니다(Awesome Screenshot은 업체가 등록돼 있다고 안내). Zight, FuseBase, Hoverify는 찾지 못했습니다.
- FuseBase: 예전 Nimbus 등록(ID bpconcjc…)은 2026-11-18에 빈 페이지로 열려 상태를 확인하지 못했습니다.
- 오래된 정보: FireShot 개인정보처리방침(2019-10-10), Snagit for Chrome 은퇴(2016, 제3자).
- 11-17 조사와 달라진 것: Hoverify 요소 이동·크기 조절(11-17 "없음" → 11-18 스토어 설명에서 확인), Content Edit & Blur 주석 기능(11-18 확인). Awesome Screenshot, GoFullPage, Snagit 가격은 11-17의 제3자 추정치를 공식 페이지 값으로 바꿨습니다.
- 비교표에서 제외(11-17 조사에 있음): CleanShot X, Shottr, ShareX, Xnapper, Screely, Pika/shots.so, Screenity, Firefox·Chrome DevTools 내장 캡처, VisBug, uBO, Page Patch·PageRedact 등 소형 확장, Jam·Marker.io·BugHerd, Scribe·Tango.

## 출처

- [1] Awesome Screenshot: https://www.awesomescreenshot.com/pricing , https://chromewebstore.google.com/detail/awesome-screenshot-screen/nlipoenfbbikpbjkfpfillcgkoblgpmj , https://blog.awesomescreenshot.com/2025/01/07/automatically-save-screenshots-to-your-computer-and-more-to-enhance-effciency/ , https://support.awesomescreenshot.com/hc/en-us/articles/900004855166-How-to-install-the-Awesome-Screenshot-Edge-Add-on-or-the-Awesome-Screenshot-Chrome-Extension-on-the-Microsoft-Edge-browser (검색 스니펫)
- [2] GoFullPage: https://gofullpage.com/premium , https://chromewebstore.google.com/detail/gofullpage-full-page-scre/fdpohaocaechififmbbbbbknoalclacl , https://microsoftedge.microsoft.com/addons/detail/gofullpage-full-page-sc/hfaciehifhdcgoolaejkoncjciicbemc , https://blog.gofullpage.com/2025/09/02/your-privacy-our-priority-a-guide-to-gofullpages-permissions
- [3] FireShot: https://getfireshot.com/buy.php , https://chromewebstore.google.com/detail/fireshot-capture-page-scre/mcbpblocgmgfnpjjppndjkmgjaogfceg , https://microsoftedge.microsoft.com/addons/search/fireshot , https://getfireshot.com/privacy.php
- [4] FuseBase: https://thefusebase.com/screenshot/ , https://app.nimbusweb.me/order-capture-pro/ , https://thefusebase.com/pricing/ , https://chromewebstore.google.com/detail/fusebase-pro/fddbloohgcjopkmnjdeodjcfbgiimpcn , https://www.superchargebrowser.com/library/nimbus-screenshot-alternative-fusebase/ (제3자, 검색 스니펫) , https://www.screensnap.pro/blog/nimbus-screenshot-review (제3자, 경쟁사 작성)
- [5] Zight: https://zight.com/pricing/ , https://chromewebstore.google.com/detail/ojnikmlgjpfiogeijjkpeakbedjhjcch , https://zight.com/legal/privacy-policy/ , https://zight.com/features/video-blur/
- [6] Snagit: https://www.techsmith.com/store/snagit , https://www.techsmith.com/snagit/ , https://www.techsmith.com/snagit/features/screenshot-website/ (검색 스니펫) , https://support.techsmith.com/hc/en-us/articles/42674936732685-Snagit-Windows-2026-Version-History , https://alchetron.com/Snagit (제3자, 오래됨)
- [7] Windows 캡처 도구: https://support.microsoft.com/en-us/windows/use-snipping-tool-to-capture-screenshots-00246869-1843-655f-f220-97299b865f6b
- [8] Edge 스크린샷: https://explore.microsoft.com/en-us/edge/features/web-capture , https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/webcaptureenabled
- [9] Content Edit & Blur: https://chromewebstore.google.com/detail/content-edit-blur/adgnogkndmhcblbonkhgfbbngeghpboh , https://github.com/HasanAboShally/web-content-edit-and-blur--browser-extension , https://raw.githubusercontent.com/HasanAboShally/web-content-edit-and-blur--browser-extension/master/manifest.json , https://raw.githubusercontent.com/HasanAboShally/web-content-edit-and-blur--browser-extension/master/background.js , https://microsoftedge.microsoft.com/addons/detail/content-edit-blur/chlpcaigaedflhkfgmhkpknlcchkeodl
- [10] Hoverify: https://tryhoverify.com/pricing/ , https://chromewebstore.google.com/detail/hoverify/bbpokcagpggnekcmamgdieebhpkjmljm
- [11] Chrome 권한 문서: https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings , https://developer.chrome.com/docs/extensions/reference/permissions-list , https://developer.chrome.com/docs/extensions/develop/concepts/activeTab
- [12] https://bishopfox.com/blog/unredacter-tool-never-pixelation
- [13] https://en.wikipedia.org/wiki/ACropalypse
- [14] https://dataconomy.com/2025/09/15/freevpn-one-chrome-extension-stole-user-screenshots
- [15] CleanShot X: https://cleanshot.com/pricing , https://cleanshot.com/changelog
- [16] Scribe·Tango: https://scribe.com/pricing , https://www.tango.ai/pricing
- [17] Jam·Marker.io: https://jam.dev/docs/auto-blur , https://jam.dev/pricing , https://help.marker.io/en/articles/9657817-sensitive-data-masking
- [18] MV2 종료와 uBO: https://developer.chrome.com/docs/extensions/develop/migrate/mv2-deprecation-timeline , https://github.com/uBlockOrigin/uBlock-issues/wiki/Element-zapper
- [19] VisBug: https://api.github.com/repos/GoogleChromeLabs/ProjectVisBug
- [20] Gemini: https://letsdatascience.com/news/google-adds-select-from-screen-to-gemini-in-chrome-eb15bda2
- [21] 비교표 밖 소형 확장·앱: https://chromewebstore.google.com/detail/hmjnmficcjmnmjbeehehdgmlcleempjk (Page Patch) , https://chromewebstore.google.com/detail/pageredact-screenshot-red/dkckcddbnmmpghceacnpomegapdgfjji , https://chromewebstore.google.com/detail/blurry-site/nceghmchnpfippfofmbagckbinnkgaje , https://xnapper.com/
