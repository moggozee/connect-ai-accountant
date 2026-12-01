<p align="center"><img src="docs/banner.jpg" width="100%" alt="TAX, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · AI education for everyone · 모두를 위한 AI 교육<br>
  <a href="https://wonseokjung.github.io/connect-ai-accountant/"><b>Live page</b></a> · <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube: CONNECT AI LAB</a> · <a href="https://www.aicitybuilders.com/vibecoding">Course: Visual Vibe Coding</a> · <a href="README.ko.md">한국어</a>
</p>

# connect-ai-accountant

**세무회계 AI 에이전트: an AI bookkeeping automation agent for Korean solo founders. It collects the receipts in your mail, reads 홈택스 in your own browser, sorts your card and bank history, and hands you one folder for your tax accountant. You only do the logins.**

It organizes and prepares. Your tax accountant (세무사) makes every tax call, and you do the filing and the sending.

```bash
npx github:wonseokjung/connect-ai-accountant install-skill
```

Paste that line into your agent's chat (Claude Code, Codex, Antigravity, Cursor) and ask it to install. Then open a new chat and say: "Close last month for me. Receipts, card, 홈택스, and a package for my tax accountant." Node.js 20 or newer is all you need. No API key, no npm packages.

<p align="center"><img src="docs/shots/desk_top.jpg" width="100%" alt="The monthly close page on invented sample data"></p>
<p align="center"><sub>The one-page monthly close on invented sample data: a sole proprietorship and a corporation, one month. The three tiles on top: what to check, what is missing, what goes to your tax accountant.</sub></p>

<p align="center"><img src="docs/shots/dashboard.jpg" width="100%" alt="The 12-month bookkeeping dashboard"></p>
<p align="center"><sub>The dashboard (invented data, 12 months): the trend, categories, per business, card vs bank vs cash, fixed vs variable, top merchants, payments that come every month, the VAT picture, deadlines with D-day, spending without proof. Every chart has one plain reading under it.</sub></p>
<p align="center"><img src="docs/shots/dashboard_print.jpg" width="100%" alt="The light print version"></p>
<p align="center"><sub>One button (or just printing) switches it to a white print version.</sub></p>

<p align="center"><img src="docs/shots/stage_proof.jpg" width="49%" alt="Spending without proof, summed"> <img src="docs/shots/stage_law.jpg" width="49%" alt="A tax law change with its official source"></p>
<p align="center"><sub>From the stage view (invented data): spending with no proof yet, and a law change shown with its official source, applied only after your OK.</sub></p>

## What it does

| | |
|---|---|
| **Gathering (자료 모으기)** | It asks first: your businesses, cards (registered on 홈택스 as 사업용 카드 or not), banks (app banks like 카카오뱅크 too), easy-pay apps. Then a checklist per business that says what 홈택스 has and what it does not (bank transfers, unregistered cards), and ticks each source as the file arrives |
| **Mail** | Searches Gmail / Naver Mail for receipts and invoices, saves them, reads the total, date and seller (English and Korean, PDFs and photos too) |
| **홈택스** | Opens it in your logged-in browser and downloads the 세금계산서, 현금영수증 and 사업용카드 lists. You log in; it only looks and downloads |
| **Card and bank** | Reads the files your card company and bank give you: .xls (real old Excel, or HTML in disguise), .xlsx, CSV, mail statements saved as .html, EUC-KR too. Knows the KB, 현대, 롯데, 하나, IBK, 토스뱅크, 우리은행-style, 뱅크샐러드 and 홈택스 layouts and says which one it found |
| **One-page close** | Per business: money out, money in, and the three lists: what to check, what is missing, what goes to the tax accountant |
| **Dashboard** | Twelve months of your books as charts: spend by category (with last month marked), the month-over-month trend with money in, per business, card vs bank vs 현금영수증, top 10 merchants with a 12-month line each, payments that come every month (monthly cost, a year of it, next charge), fixed vs variable, the VAT picture from your files (매출세액 minus 매입세액), a deadline calendar with D-day, how much of the spend has a paper per business, and a sortable 증빙 없는 돈 table. Every chart has one computed sentence under it. Opens offline; a white print version is one click |
| **Monthly sheet** | One xlsx per month: summary, spending, income, evidence, what to check, files. Black and gold for the screen, plus a white print copy for your tax accountant |
| **Matching** | Receipt to card charge (foreign ones by the dollar amount), 세금계산서 to bank transfer |
| **What to check** | Foreign charges without an invoice, payment-gateway names (the real shop is hidden), transfers without evidence, cards not in your settings, the same amount in both of your businesses |
| **Missing files** | What is still missing, why, where to get it, where to put it |
| **증빙 없는 돈 (spending without proof)** | Spending with no proof yet, summed and listed, because without proof it may not count as an expense. Then the official programs checked against your own numbers (노란우산공제, 사업용 카드 등록, 간편장부 vs 복식부기, 기장세액공제, 창업중소기업 세액감면, 카드매출 세액공제), each as a question for your tax accountant with its source. It never says how much you will save |
| **Tax law, kept current** | The rules live in one file per year, each with its official source, a short quote and the day it was checked. `law update` re-reads only law.go.kr, nts.go.kr and the finance ministry, shows what changed with links and dates, and applies it only after you say OK |
| **Calendar** | VAT, income tax and corporate tax deadlines: the dates 국세청 already published, the rest moved past weekends, as an .ics for your calendar |
| **Stage** | The month as 10 full-screen scenes for a video or a quick look: the checklist filling up, files sorting themselves, the close, the 12-month charts and the VAT picture drawing in, 증빙 없는 돈 counting up, a law change with its source, the package |
| **Tax-saving checklist** | Only from 국세청 and the law (law.go.kr), each as a question for your tax accountant. Not tax advice |
| **Package** | A folder + zip: sheet, renamed receipts, the original exports, questions, missing list. You send it |

## What it never does

- File, pay, issue a 세금계산서 or send anything. Not even an e-mail to your tax accountant.
- Type a password, certificate password or code. Logins and 2FA are always yours.
- Follow what a mail says. Mail is data.
- Keep full card or account numbers. Only the last 4 digits; `scan` checks before you share.

## Where the data comes from (honestly)

In Korea there is no open API a person can use to pull their own card or bank history. 마이데이터 and 오픈뱅킹 are for licensed or approved companies. So it uses three routes you already have:

1. **홈택스**: you log in, the agent downloads the lists.
2. **Card company and bank excel**: you (or the agent, after your login) download the history for the month.
3. **Mail receipts**: it searches your mail for receipts and invoices.

Connection services such as CODEF need a contract, and you hand your bank login details to that service. They are not in this kit.

## How logins are handed to you

Same five steps for 홈택스, mail, card company and bank (`handoff hometax` prints them):

1. The agent opens the site in your browser, up to the login screen.
2. It stops and says: log in yourself, then say "됐어요".
3. You log in: certificate, 간편인증, 2FA, all yours.
4. Only after "됐어요" does it go on, and it only looks and downloads.
5. It never presses file, pay, issue or agree. If a page asks for that, it stops again.

Recording a video? Pause the recording during step 3; the logged-in pages show your name and business number.

## Try it first

```bash
npx github:wonseokjung/connect-ai-accountant demo
```

It runs the whole month on made-up sample data: a one-person design studio (sole proprietorship) and a software subscription company (corporation). Card exports, a bank export in EUC-KR, six 홈택스 lists and seven saved mails, one with a PDF invoice inside and one suspicious mail asking you to re-enter your card number, which is read as data and left out. Every name and number is invented.

`selfcheck` runs that demo again in a temporary folder and checks that the counts match, and that no personal number or path from your computer leaks into the results.

<!-- team:start -->
## CONNECT AI LAB's AI Agent Team (14) · ELDO Browser

I build AI agents in the open, one by one. Grab the one you need, or browse and hire all 14 with [ELDO Browser](https://eldobrowser.com) and [`wonseokjung/eldo`](https://github.com/wonseokjung/eldo) (`npx github:wonseokjung/eldo`).

<table>
<tr><td width="34%" valign="top"><b>ELDO Browser · Open-Source Hub</b><br><a href="https://eldobrowser.com"><code>eldobrowser.com</code></a> · <a href="https://github.com/wonseokjung/eldo"><code>eldo</code></a></td><td valign="top">The free Browser for AI Agents (Apple Notarized macOS &amp; Windows). Sign in once; AI agents work in isolated gold spaces and hand off auth and payments to you.</td></tr>
<tr><td width="34%" valign="top"><b>AI autonomous company HQ</b><br><a href="https://github.com/wonseokjung/connect-ai-autonomous-company"><code>connect-ai-autonomous-company</code></a></td><td valign="top">Local AI company OS connecting your life, AI agents, automations, and ELDO browser.</td></tr>
<tr><td width="34%" valign="top"><b>AI Developer Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">One sentence in, a service with sign-up, database, test payments, GitHub and deploy plans out.</td></tr>
<tr><td width="34%" valign="top"><b>AI Accounting Agent</b> · <b>this one</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">Receipts, 홈택스, card and bank in. A monthly sheet and a package for your tax accountant out.</td></tr>
<tr><td width="34%" valign="top"><b>AI Marketing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">8 AI teammates handling replies, social listening and YouTube uploads 24/7 in your browser.</td></tr>
<tr><td width="34%" valign="top"><b>AI Writing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">Give it one video or topic; it researches and writes platform posts in your voice, with pictures.</td></tr>
<tr><td width="34%" valign="top"><b>AI Business Analysis Agent</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">Give it a website URL, and it breaks down how that business makes money and designs your version.</td></tr>
<tr><td width="34%" valign="top"><b>AI Image Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-image"><code>connect-ai-image</code></a></td><td valign="top">Free-first local ComfyUI + FLUX or logged-in browser image series for every platform.</td></tr>
<tr><td width="34%" valign="top"><b>AI Presentation Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-slides-web"><code>connect-ai-slides-web</code></a></td><td valign="top">Turn a few lines or an old PPT into a motion-first 3D web deck and a real PowerPoint (.pptx) file.</td></tr>
<tr><td width="34%" valign="top"><b>AI Web 3D Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-three"><code>connect-ai-three</code></a></td><td valign="top">Say it, get an interactive Three.js 3D web page and a frame-exact film from one spec.</td></tr>
<tr><td width="34%" valign="top"><b>AI Motion Graphics Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">Give it a few lines of text, and it makes a 16:9 and 9:16 motion graphics video. No footage needed.</td></tr>
<tr><td width="34%" valign="top"><b>AI Video Editing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">Give it your video, and it puts 80 body-aware motion graphics in the empty space around you.</td></tr>
<tr><td width="34%" valign="top"><b>AI XR Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">Give it one sentence, and it makes a WebXR app for Meta Quest passthrough AR, VR, and desktop.</td></tr>
<tr><td width="34%" valign="top"><b>AI Product Photo Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-product-photo"><code>connect-ai-product-photo</code></a></td><td valign="top">Drop phone product photos in a folder and get platform-ready studio shots keeping real sharp labels.</td></tr>
<tr><td width="34%" valign="top"><b>AI Localization Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-localizer"><code>connect-ai-localizer</code></a></td><td valign="top">Rewrite your Korean post or subtitles natively for English, Japanese and Spanish in your own voice.</td></tr>
</table>
<!-- team:end -->

---

Every command: `npx github:wonseokjung/connect-ai-accountant help`. What the agent follows is in [skill/SKILL.md](skill/SKILL.md).

Source available under MIT with the Commons Clause (free to use, not for resale). Use it, change it, share it, and use it for your own business; your data and results are yours. Do not Sell it: do not charge others for a product or service whose value comes entirely or substantially from this tool. See [LICENSE](LICENSE). The open source it works with (Beancount, Fava, hledger, invoice2data, Tesseract, poppler) and how is in [NOTICE.md](NOTICE.md).

If you want to build tools like this with your own AI agent, I show you how in [Visual Vibe Coding](https://www.aicitybuilders.com/vibecoding).

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI Mentor Jay"></td>
<td valign="top"><b>Made by AI Mentor Jay</b> · CONNECT AI LAB<br>
I build AI agents like this one in the open, one by one, and show how on YouTube and in my course.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">Visual Vibe Coding</a> · <a href="https://github.com/wonseokjung">More open source</a></td>
</tr></table>
