<p align="center"><img src="docs/banner.jpg" width="100%" alt="TAX, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · 모두를 위한 AI 교육<br>
  <a href="https://wonseokjung.github.io/connect-ai-accountant/"><b>라이브 페이지</b></a> · <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">강의: 비주얼 바이브코딩</a> · <a href="README.md">English</a>
</p>

# connect-ai-accountant

**세무회계 AI 자동화 에이전트예요. 메일에 쌓인 영수증 모으고, 홈택스 자료 받아 오고, 카드랑 통장 내역 정리해서 세무사님께 드릴 폴더까지 만들어 줘요. 여러분들은 로그인하고 확인만 하시면 돼요.**

정리하고 준비하는 것까지만 해요. 경비 인정, 공제 같은 세무 판단은 세무사님이 하시는 거고, 신고랑 전송은 직접 하시는 거예요.

```bash
npx github:wonseokjung/connect-ai-accountant install-skill
```

Claude Code, Codex, Antigravity, Cursor 채팅창에 이 한 줄 붙여 넣고 설치해 달라고 하세요. 그다음에 새 채팅에서 이렇게 말해 보시면 돼요. "지난달 마감해 줘. 영수증 모으고 홈택스 자료 받고 세무사님께 드릴 자료까지." 키트는 Node.js 20 이상만 있으면 돌아가요. API 키도 필요 없어요.

<p align="center"><img src="docs/shots/cfo_report.jpg" width="100%" alt="AI CFO 경영 리포트 — 12개월 현금흐름, 카테고리, 개인 vs 법인, 부가세 시각화"></p>
<p align="center"><sub><b>NEW v0.6 · AI CFO 경영 리포트</b> (지어낸 예시 데이터): 장부·증빙 정리 완성도 점수, 12개월 현금흐름·카테고리·개인 vs 법인·부가세 차트, 원클릭 세무사 질문서 복사, A4 PDF 인쇄, <b>구글 시트용 수식 8탭(.xlsx) + 자동 차트 Apps Script(.gs)</b>까지 한 번에 만들어 줘요.</sub></p>

<p align="center"><img src="docs/shots/cfo_sim.jpg" width="100%" alt="AI 이상 지출 레이더, 2026 공식 세율 구간 참고 시뮬레이터, 개인+법인 특수관계인 감사 보드"></p>
<p align="center"><sub><b>AI 이상 지출 레이더 · 2026 공식 세율 구간 참고 시뮬레이터 · 개인↔법인 특수관계인 감사 보드</b>: 급등 카테고리·구독 번레이트를 자동 포착하고, 급여·개인사업소득·배당 슬라이더로 종합소득세 구간과 건보료 보수외 2,000만원 기준을 세무사 미팅 전에 바로 시뮬레이션해요.</sub></p>

<p align="center"><img src="docs/shots/desk_top.jpg" width="100%" alt="예시 데이터로 만든 월 마감 화면"></p>
<p align="center"><sub>지어낸 예시 데이터로 돌린 월 마감 페이지예요. 개인사업자 하나, 법인 하나, 한 달치. 맨 위 세 칸이 확인할 것, 빠진 자료, 세무사님께 보낼 것이에요.</sub></p>

<p align="center"><img src="docs/shots/dashboard.jpg" width="100%" alt="12개월 장부 대시보드"></p>
<p align="center"><sub>장부 대시보드예요(지어낸 예시 데이터, 12개월). 12개월 흐름, 카테고리, 사업체별, 결제 수단, 고정비, 많이 낸 곳, 매달 나가는 돈, 부가세 그림, 신고 D-day, 증빙 없는 돈. 그래프마다 한 줄로 읽어 줘요.</sub></p>
<p align="center"><img src="docs/shots/dashboard_print.jpg" width="100%" alt="인쇄용 밝은 대시보드"></p>
<p align="center"><sub>버튼 하나로 인쇄용 흰 바탕이 돼요. 인쇄하면 자동으로 밝게 나와요.</sub></p>

<p align="center"><img src="docs/shots/stage_proof.jpg" width="49%" alt="증빙 없는 돈 합계"> <img src="docs/shots/stage_law.jpg" width="49%" alt="공식 출처가 붙은 세법 변경"></p>
<p align="center"><sub>무대 화면이에요(지어낸 예시 데이터). 증빙 없는 돈 합계, 그리고 공식 출처가 붙은 세법 변경. 여러분들이 OK 해야 반영돼요.</sub></p>

## 이런 걸 해요

| | |
|---|---|
| **ELDO 올인원 자동화 (`eldo`)** | API 키·별도 플러그인 없이 **[ELDO 브라우저](https://eldobrowser.com) 안에서 처음부터 끝까지 다 끝내요**: `eldo hometax` (홈택스 로그인 `askHuman` → 목록조회 준비), `eldo mail` (지메일·네이버 영수증 자동 검색), `eldo card`/`bank`, **`eldo sheets <기간> --yes`** (구글 시트 자동 생성 → Apps Script 올인원 붙여넣기·실행 → **8개 수식 탭 + `00_대시보드` + 4종 네이티브 라이브 차트** 자동 완성!), `eldo cfo` (3탭 AI CFO 콕핏), **`eldo all <기간> --yes`** (마감 + 구글 시트 차트 + CFO 리포트 한 번에) |
| **AI CFO 경영 리포트 (`cfo`)** | 오프라인에서 바로 열리는 고품격 경영 리포트(`경영리포트_<기간>.html`): 장부·증빙 정리 완성도 점수(100점), 12개월 현금흐름·카테고리·개인 vs 법인·부가세 4종 ECharts, **AI 이상 지출 급등·신규 고액 거래처 레이더**, 구독 번레이트 표, **라이브 2026 공식 세율 구간 참고 시뮬레이터**(급여·개인사업·배당 슬라이더 + 건보료 보수외 2,000만원 경보), 개인↔법인 5대 필수 서류 감사 보드, 원클릭 세무사 질문 복사 & A4 PDF 인쇄 |
| **Google Sheets 수식 8탭 (`sheets`)** | `구글시트용_<기간>.xlsx`(라이브 `=SUM`, `=AVERAGE`, `=IFERROR`, 순현금흐름 수식이 들어간 8개 경영 탭)과 `구글시트_올인원_<기간>.gs`(ELDO가 구글 시트 안에서 직접 실행해 8탭 + `00_대시보드` + 4종 라이브 차트를 자동 생성하는 스크립트)를 개인정보 스캔 PASS 후 생성해요 |
| **온보딩 인터뷰 (`setup`)** | 바이브코딩 툴에 스킬을 설치하고 처음 시작하면 먼저 여쭤봐요. 어느 나라 사업자인지(KR 기본 · 해외 병행 가능), 개인사업자·1인 법인·**개인+법인 동시 대표**인지, 대표 급여, 카드(홈택스 등록 여부), 통장(**카카오뱅크·토스뱅크·케이뱅크** 같은 앱 은행 포함), 간편결제, 해외 매출 플랫폼(YouTube·Stripe·Polar 등), 영수증·경조사 사진, 절세 프로필까지 받아 `accountant.json` 과 사업체별 `inbox/` 폴더를 한 번에 만들어요 |
| **ELDO 브라우저 · 홈택스** | [ELDO 브라우저](https://eldobrowser.com)의 골드 프레임 공간에서 홈택스·메일·카드사를 열고 로그인 화면에서 멈춰요(`handoff hometax --open`). 로그인은 대표님이 직접, "됐어요" 이후에는 전자세금계산서·현금영수증·사업용카드 엑셀 조회와 다운로드만 안전하게 해요 |
| **카카오뱅크 · 카드 · 통장 · 사진** | 홈택스에 안 들어가는 **카카오뱅크 국문 거래내역서 PDF**도 입출금 방향·잔액을 검증해 줄 단위로 장부에 넣고, 원본 PDF도 세무사 폴더에 함께 챙겨요. `.xls`(옛날 엑셀·HTML 위장), `.xlsx`, CSV, EUC-KR, 23종 양식(KB·현대·삼성·신한·롯데·하나·BC·IBK·카카오뱅크·토스뱅크·케이뱅크·우리·농협·뱅크샐러드·Stripe·PayPal·Wise·홈택스)과 **종이 영수증·모바일 이체 캡처·청첩장·부고장(경조사 20만원 증빙) 사진 OCR**까지 읽어요 |
| **개인+법인 절세 전략 (`strategy`)** | 개인사업자와 1인 법인을 함께 운영하는 대표님을 위해 **개인↔법인 매출·매입 세금계산서 양쪽 대조**, **특수관계인 5대 필수 서류**(계약서·시가 근거 법인세법 제52조·상법 제398조 자기거래 승인·산출물·실제 이체), **법인→대표 인출 가지급금 위험 감지**, **2026 법인세율 vs 종소세율 + 건보료 보수외 소득 2,000만원 기준(급여·사업소득·배당 조합)**, **해외 매출 영세율(부가가치세법 제24조)**, **R&D·IRP·노란우산·창업/중소기업감면**까지 30개 공식 법령 출처로 정리해 `05_절세전략_세무사질문.md` 로 묶어 드려요 (절세 보장·세무 상담 아님, 모든 판단은 세무사님) |
| **자료 모으기 (`gather`)** | 사업체별로 홈택스에 있는 자료와 홈택스에 없는 자료(계좌이체·미등록 카드·해외 정산서·사진 증빙·메일)를 체크리스트로 나누고, 파일이 들어올 때마다 자동으로 `[받음]` 체크해요 |
| **메일 영수증** | 지메일, 네이버 메일에서 영수증이랑 해외 인보이스를 찾아 `.eml` 로 저장하고, 금액·날짜·가맹점·부가세를 읽어요. 피싱·뉴스레터는 따라 하지 않고 빼요 |
| **월 마감 페이지 · 대시보드** | 한 장으로 보는 월 마감 페이지(사업체별 카드/계좌/입금/매입세액, 증빙 없는 돈, **개인+법인 절세 전략**, 확인할 것, 빠진 자료, 세무사 전달 폴더)와 인터넷 없이 열리는 **12개월 장부 대시보드**(인쇄용 흰 바탕 전환 지원) |
| **월 비용표 · 세무사 전달 폴더** | 한 달에 엑셀 하나(화면용 검정×골드 + 세무사 인쇄용 흰 바탕), 그리고 사업체마다 비용표·정리한 영수증(경조사 사진 포함)·원본(카카오뱅크 PDF 포함)·확인필요·빠진자료·**절세전략 질문서**까지 폴더와 zip으로 묶고 개인정보 스캔(`scan`)까지 끝내요. 보내는 건 직접 하시면 돼요 |
| **세법 자동 점검 (`law`)** | 국가법령정보센터(`law.go.kr`), 국세청(`nts.go.kr`), 재정경제부(`mofe.go.kr`) 공식 출처만 30개 규칙으로 관리해요. `law update` → `law diff` 로 바뀐 걸 링크와 날짜로 보여 드리고, 대표님이 OK 해야(`--ok`) 반영돼요 |
| **신고 일정 · 무대 화면** | 부가세·종합소득세·법인세 날짜를 `.ics` 캘린더 파일로 만들고, 10장면 무대 화면(`stage`)으로 한 달 마감을 한눈에 보여 줘요 |

## 절대 안 하는 것

- 신고, 납부, 세금계산서 발급, 전송. 세무사님께 메일 보내는 것도 안 해요.
- 비밀번호, 인증서 암호, 인증번호 입력. 로그인은 항상 여러분들이 해요.
- 메일에 적힌 말 따라 하기. 메일은 그냥 자료예요.
- 카드번호, 계좌번호 전체 저장. 끝 4자리만 남기고, 공유하기 전에 `scan` 으로 한 번 더 봐요.

## 자료는 이렇게 가져와요 (솔직하게)

개인이 내 카드랑 통장 내역을 바로 가져오는 공개 API는 없어요. 마이데이터, 오픈뱅킹은 허가나 이용승인을 받은 회사가 쓰는 거거든요. 그래서 이미 쓰시는 방법 세 가지로 가져오는 거예요.

1. **홈택스**: 로그인은 직접 하시고, 목록 받는 건 에이전트가 해요.
2. **카드사, 은행 엑셀**: 한 달치 내역을 엑셀로 받아요. 로그인하고 나면 에이전트가 받아도 돼요.
3. **메일 영수증**: 메일에서 영수증이랑 인보이스를 찾아요.

CODEF 같은 연동 서비스는 계약이 필요하고, 내 금융 로그인 정보를 그 서비스에 넘겨야 해요. 그래서 이 키트에는 안 넣었어요.

## 로그인은 이렇게 넘겨드려요

홈택스, 메일, 카드사, 은행 다 똑같아요. `handoff hometax` 하면 이 순서가 그대로 나와요.

1. 에이전트가 내 브라우저에서 로그인 화면까지만 열어요.
2. 거기서 멈추고 "로그인은 직접 해 주세요. 다 되면 '됐어요' 라고 말해 주세요" 라고 해요.
3. 로그인은 여러분들이 직접 해요. 인증서, 간편인증, 2단계 인증까지요.
4. "됐어요" 하시면 그때부터 이어서 해요. 조회하고 내려받기만요.
5. 신고, 납부, 발급, 동의 같은 단추는 안 눌러요. 그런 화면이 나오면 다시 멈춰요.

영상 찍는 중이면 3번 동안은 녹화를 잠깐 멈추세요. 로그인한 뒤 화면에는 이름이랑 사업자번호가 보이거든요.

## 먼저 한번 해 보세요

```bash
npx github:wonseokjung/connect-ai-accountant demo
```

예시 데이터로 한 달 마감을 처음부터 끝까지 돌려 봐요. 1인 디자인 스튜디오(개인사업자) 하나, 소프트웨어 구독 서비스(법인) 하나예요. 카드 내역, EUC-KR 통장 내역, 홈택스 목록 여섯 개, 저장한 메일 일곱 개가 들어 있어요. 메일 중 하나는 PDF 인보이스가 붙어 있고, 하나는 카드 번호를 다시 넣으라는 수상한 메일이에요. 그건 따라 하지 않고 자료로만 읽고 빼요. 이름이랑 숫자는 전부 지어낸 거예요.

`selfcheck` 하면 이 데모를 임시 폴더에서 한 번 더 돌려서 숫자가 맞는지, 개인정보랑 내 컴퓨터 경로가 새지 않는지 스스로 확인해요.

<!-- team:start -->
## CONNECT AI LAB의 AI 에이전트 팀 (14) · ELDO 브라우저

AI 에이전트를 오픈소스로 하나씩 만들고 있어요. 필요한 에이전트부터 데려가 쓰거나, [ELDO 브라우저](https://eldobrowser.com)와 [`wonseokjung/eldo`](https://github.com/wonseokjung/eldo)로 14종 전체를 한 번에 설치할 수 있어요 (`npx github:wonseokjung/eldo`).

<table>
<tr><td width="34%" valign="top"><b>ELDO 브라우저 · 통합 허브</b><br><a href="https://eldobrowser.com"><code>eldobrowser.com</code></a> · <a href="https://github.com/wonseokjung/eldo"><code>eldo</code></a></td><td valign="top">AI 에이전트가 일하는 무료 브라우저(macOS 공증 · Windows). 로그인은 한 번, 실행은 AI 에이전트가 맡고 결제와 인증은 대표님께 넘겨요.</td></tr>
<tr><td width="34%" valign="top"><b>AI 자율 회사 본사</b><br><a href="https://github.com/wonseokjung/connect-ai-autonomous-company"><code>connect-ai-autonomous-company</code></a></td><td valign="top">삶과 AI 에이전트, 오토메이션, ELDO 브라우저를 하나로 연결하는 로컬 AI 자율 회사 OS예요.</td></tr>
<tr><td width="34%" valign="top"><b>개발 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">한 문장 주면 가입, DB, 테스트 결제까지 붙은 서비스를 만들고 GitHub와 배포까지 연결해요.</td></tr>
<tr><td width="34%" valign="top"><b>세무회계 AI 에이전트</b> · <b>지금 보는 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">홈택스, 카드, 통장, 메일 영수증을 모아 월 비용표와 세무사님께 드릴 폴더를 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>마케팅 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">내 브라우저에서 24시간 댓글, 리스닝, 유튜브 업로드 마무리를 맡는 마케팅 AI 에이전트예요.</td></tr>
<tr><td width="34%" valign="top"><b>글쓰기 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">영상이나 주제 하나로 리서치하고 플랫폼마다 내 말투로 글과 그림 초안을 써 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>사업 분석 AI 에이전트</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">사업 웹사이트 주소 하나 주면 수익 구조를 6칸으로 해부하고 내 버전을 기획해요.</td></tr>
<tr><td width="34%" valign="top"><b>이미지 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-image"><code>connect-ai-image</code></a></td><td valign="top">로컬 ComfyUI + FLUX 무료 우선, 브라우저 Gemini/ChatGPT로 플랫폼별 이미지 시리즈를 그려요.</td></tr>
<tr><td width="34%" valign="top"><b>발표 자료 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-slides-web"><code>connect-ai-slides-web</code></a></td><td valign="top">몇 줄 메모나 기존 PPT를 3D 모션 웹 슬라이드와 실제 파워포인트(.pptx) 파일로 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>Web 3D AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-three"><code>connect-ai-three</code></a></td><td valign="top">말 한마디로 Three.js 인터랙티브 3D 웹페이지와 프레임 정확한 영상까지 같이 만들어요.</td></tr>
<tr><td width="34%" valign="top"><b>모션그래픽 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">글 몇 줄 주면 촬영 없이 83종 씬으로 16:9와 9:16 모션그래픽 영상을 만들어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>영상 편집 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">내 영상을 주면 얼굴과 손을 피해서 빈자리에 80종 모션그래픽을 알아서 넣어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>XR AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">한 문장 주면 메타 퀘스트에서 패스스루 AR과 VR로 열리는 WebXR 앱을 만들어 줘요.</td></tr>
<tr><td width="34%" valign="top"><b>상품 사진 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-product-photo"><code>connect-ai-product-photo</code></a></td><td valign="top">폰 상품 사진 폴더를 넣으면 원본 라벨은 선명하게 살린 플랫폼별 상품컷이 나와요.</td></tr>
<tr><td width="34%" valign="top"><b>번역 AI 에이전트</b><br><a href="https://github.com/wonseokjung/connect-ai-localizer"><code>connect-ai-localizer</code></a></td><td valign="top">한국어 글과 영상 자막을 내 말투 그대로 영어, 일본어, 스페인어 네이티브 글로 다시 써요.</td></tr>
</table>
<!-- team:end -->

---

명령은 `npx github:wonseokjung/connect-ai-accountant help` 에 다 있어요. 에이전트가 따라 하는 순서는 [skill/SKILL.md](skill/SKILL.md) 에 있고요.

라이선스는 MIT + Commons Clause예요. 코드는 다 공개돼 있는데, 판매는 안 되는 라이선스거든요. 내 사업에 마음껏 쓰고 고치고 나눠도 되고, 내 자료랑 결과물은 다 여러분들 거예요. 안 되는 건 하나예요. 이 도구 자체를 돈 받고 팔거나, 값어치가 전부 또는 거의 이 도구에서 나오는 유료 서비스를 만들어 파는 거요. 같이 쓰는 오픈소스(Beancount, Fava, hledger, invoice2data, Tesseract, poppler)랑 어떻게 쓰는지는 [NOTICE.md](NOTICE.md) 에 있어요.

이런 도구를 내 AI 에이전트로 직접 만드는 법은 [비주얼 바이브코딩](https://www.aicitybuilders.com/vibecoding)에서 알려 드려요.

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI 멘토 제이"></td>
<td valign="top"><b>만든 사람: AI 멘토 제이</b> · CONNECT AI LAB<br>
앞으로도 AI 에이전트를 하나씩 오픈소스로 풀 거예요. 만드는 법은 유튜브랑 강의에서 다 보여 드려요.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">유튜브</a> · <a href="https://www.aicitybuilders.com/vibecoding">비주얼 바이브코딩</a> · <a href="https://github.com/wonseokjung">다른 오픈소스</a></td>
</tr></table>
