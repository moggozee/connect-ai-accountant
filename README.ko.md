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
| **자료 모으기** | 먼저 물어봐요. 사업체, 카드(홈택스에 사업용 카드로 등록했는지), 은행(카카오뱅크 같은 앱 은행도), 간편결제. 그 답으로 체크리스트를 만들고, 홈택스에 있는 것과 없는 것(계좌이체, 등록 안 한 카드)을 나눠서 하나씩 받아요. 받을 때마다 체크돼요 |
| **메일** | 지메일, 네이버 메일에서 영수증이랑 인보이스를 찾아서 저장하고, 금액, 날짜, 판매처를 읽어요. PDF도, 영수증 사진도요 |
| **홈택스** | 내 브라우저에서 열어서 세금계산서, 현금영수증, 사업용카드 목록을 엑셀로 받아 와요. 로그인은 여러분들이 하고, 이 친구는 보고 받기만 해요 |
| **카드, 통장** | 카드사랑 은행에서 받은 파일을 그대로 읽어요. 옛날 엑셀 .xls, 사실은 HTML인 .xls, .xlsx, CSV, 메일 명세서 .html, EUC-KR까지요. KB, 현대, 롯데, 하나, IBK, 토스뱅크, 우리은행형, 뱅크샐러드, 홈택스 양식을 알아보고 어떤 양식으로 읽었는지 알려 줘요 |
| **월 마감 페이지** | 한 장으로 봐요. 사업체마다 나간 돈, 들어온 돈, 그리고 확인할 것, 빠진 자료, 세무사님께 보낼 것 |
| **장부 대시보드** | 12개월치 장부를 그래프로 봐요. 카테고리별 지출, 지난달 대비 흐름, 사업체별, 카드·계좌이체·현금영수증, 많이 낸 곳 TOP 10(줄마다 12개월 선), 매달 나가는 구독·정기 결제(한 달, 1년, 다음 결제일), 고정비 vs 변동비, 부가세 그림(매출세액에서 매입세액 빼기), 신고 D-day 달력, 사업체별 증빙 비율, 증빙 없는 돈 표(정렬돼요). 그래프마다 "이번 달 외주가 지난달보다 늘었어요" 같은 한 줄이 붙어요. 인터넷 없이 열리고, 인쇄용 밝은 화면도 있어요 |
| **월 비용표** | 한 달에 엑셀 하나. 요약, 지출, 수입, 증빙, 확인할 것, 파일. 화면용은 검정에 골드, 세무사님께 드릴 인쇄용은 흰 바탕으로 하나 더 |
| **짝 맞추기** | 영수증이랑 카드 결제를 맞추고(해외 결제는 달러 금액으로), 세금계산서랑 계좌이체도 맞춰요 |
| **확인할 것** | 인보이스 없는 해외 결제, 결제대행사 이름만 있는 결제, 증빙 없는 이체, 설정에 없는 카드, 두 사업체에 똑같이 찍힌 금액 |
| **빠진 자료** | 뭐가 빠졌는지, 왜 필요한지, 어디서 받는지, 어디에 넣는지 |
| **증빙 없는 돈** | 증빙이 없으면 비용으로 못 넣을 수도 있거든요. 그런 돈을 다 더해서 목록으로 보여 줘요. 노란우산공제, 사업용 카드 등록, 간편장부 vs 복식부기, 기장세액공제, 창업감면 같은 제도도 내 숫자로 보고 세무사님께 여쭤볼 질문으로 바꿔 줘요. 출처도 같이요. 얼마 아낀다는 말은 안 해요 |
| **세법 업데이트** | 규칙마다 공식 출처랑 확인한 날짜가 붙어 있거든요. law update 하면 이 친구가 국가법령정보센터, 국세청, 재정경제부만 다시 읽고, 바뀐 걸 링크랑 날짜로 보여 드려요. 여러분들이 OK 해야 들어가요 |
| **신고 일정** | 부가세, 종합소득세, 법인세 날짜. 국세청이 올린 날짜는 그대로 쓰고, 나머지는 주말이면 다음 날로 밀어서 내 캘린더에 넣을 파일(.ics)까지 |
| **무대 화면** | 한 달을 장면 10개로 보여 줘요. 자료 체크리스트가 채워지고, 파일이 알아서 분류되고, 마감 숫자가 올라가고, 12개월 그래프랑 부가세 그림이 그려지고, 증빙 없는 돈, 세법 바뀐 것, 세무사 폴더까지. 영상 찍을 때 그대로 쓰면 돼요 |
| **절세 점검표** | 국세청 안내랑 법령 조문에 있는 것만, 세무사님께 물어볼 질문으로 정리해요. 세무 상담은 아니에요 |
| **세무사 전달 폴더** | 비용표, 정리한 영수증, 원본, 질문, 빠진 자료를 폴더랑 zip으로 묶어요. 보내는 건 직접 하시면 돼요 |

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
