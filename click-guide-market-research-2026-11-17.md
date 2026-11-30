# ClickGuide market scan (as of 2026-11-17)

ClickGuide 로드맵용 시장 조사 보고서(영문). 기준일 2026-11-17.

Evidence: vendor pricing/docs pages fetched this session ([n] = source list). "(unv.)" = unverified. USD per seat/month; where a page showed two unlabeled prices I assumed lower = annual. Typical paywall pattern: Free = capture + share link; Pro = export, pre-capture blur, desktop capture, branding, comments, 1-2 weeks of version history; Enterprise = auto-PII redaction, translation, SCORM, branching, MCP, SSO/SCIM, audit logs.

## 1. Comparison

| Tool | Capture / platform | Entry paid price | Paywall and AI highlights | Privacy, offline, live overlay |
|---|---|---|---|---|
| Scribe [1-6] | Chrome/Edge ext, desktop (Pro), mobile; click screenshots; Autocapture (Oct 2026) | Free; Pro Team $13-17 (5 seats min), Personal $25-35 | Free: web only, no export/blur. Pro: PDF/HTML/MD/Word, Confluence, Smart Blur, AI improve. Ent: auto-redaction, 110-language translation incl. Korean (Sep 2025, >1 yr old), SSO | Cloud, SOC 2; no self-host stated; on-screen guidance on all tiers (table-derived, unv.) |
| Tango [7-10] | Chrome/Edge ext; desktop (Pro) | Free (5 workflows); Pro $15-22 | Free: link/embed only. Pro: PDF/MD/HTML, blur, voice-to-steps. Ent: auto-PII blur, branching, translation, MCP, SSO. Step text English-only | Guide Me/Pins: needs extension+account, extension captures only; no on-prem stated |
| Guidde [12] | Ext, desktop/mobile (Business); video+doc | Free (25 videos); Pro $19-29; Business $39-59 | Pro: blur, brand kit, PDF/PPT/video. Business: AI voice. Ent: translation, Magic PII redaction, SCORM, SSO (page self-contradicts) | Broadcast in-app video; SOC 2 not found |
| iorad [13] | Chrome/Firefox/Edge + desktop; screenshot per step | Free; $200/mo; Team $500/mo (+$50/seat) | Branding/analytics/SSO paid. Ent: SCORM/HTML/SharePoint packages, 100+ languages. AI agents, MCP (beta) | "Try" simulation, embed |
| Dubble [14] | Chrome ext | Free; Pro $18 (3 creators) | Free has blur, PDF, embed; Pro: screen recording, API; no AI listed | Not stated |
| Folge [15] | Desktop Win/mac; click screenshots | Free (5 guides); $89 once; $155/seat | 11 export formats (Word/PPT/HTML/MD/JSON), Confluence/Notion; SCORM 1.2 free (Jul 2026); BYOK vision AI | All local; screenshot sent only on button press; shared .flgg on network drives; no Korean UI |
| StepShot / UiPath Task Capture [24] | Desktop recorder (stepshot.net 301-redirects here; rebrand unconfirmed) | Sales-led | Word/PDD export, merges same-screen actions | Not stated |
| Glitter AI [16] | Ext + desktop | Free; Growth $249/mo (other sources ~$16-20/user, unv.) | Add-ons: on-device blur $200, SCORM/PPT $100, offline playbooks $150 | Blur before upload (paid) |
| Clueso [17] | Ext recording to video+article | Free; $40; $120 | MP4/GIF/translation all plans; Ent: PII blur, SCORM, SSO | MCP all plans |
| ScreenSteps [18] | Click capture + narration | From $6,000/yr | Sidekick in-app tier from $9,000 | Not stated |
| Supademo, Arcade, Navattic, Storylane, Walnut [19-23] | Screenshot/video; HTML (DOM) capture core at Navattic/Walnut, paid tier elsewhere | Supademo $38-50; Arcade $42-50; Storylane $40-50; Walnut $575+/mo | Credits for AI voice/avatars; SSO Growth/Ent; Smart Blur extension-only | Offline demos gated (Growth/Ent/add-on); no live overlay |
| WalkMe, Whatfix, Pendo, Userlane [27-29] | DOM-anchored overlays | Quote-only (third-party est. ~$12K-400K/yr) | Whatfix agents (Sep 2025), WalkMe AI authoring (Feb 2026), Userlane auto-translate | Whatfix own-server/on-prem; WalkMe self-hosted content (snippet) |
| Snagit [25] | Desktop Step Capture | KRW 39,900/yr | Smart Redact (AI), Steps templates, Word (Aug 2025), PowerPoint (Feb 2026) | Local app |
| Steps Recorder [26] | Windows built-in | Free | Deprecated Nov 2023; Microsoft Learn (updated 2026-11-11): "removed in a future release" | Local |
| Trupeer, Layerpath [30] | Ext; AI docs/video | Trupeer $40-49; Layerpath $50 | Trupeer PII blur Ent; Layerpath agent-built walkthroughs | Cloud |

## 2. Recurring features ClickGuide lacks (frequency x value for local-first, Korean, air-gapped)

Counts are my tally of pages read.

1. **DOCX/PPTX export** (8 vendors: Scribe, Folge, Snagit, Guidde, Glitter, Trupeer, iorad, UiPath). Office files are the usual SOP medium (inference); client-side generation works offline. Embed Korean fonts (Tango advertises CJK-safe PDFs [10]). No page I read mentions HWP, a possible Korean opening (inference).
2. **Automatic sensitive-text detection before capture, plus blur-propagation across steps** (7 auto-detect: Scribe, Supademo, Snagit, and Enterprise-only Tango/Guidde/Clueso/Trupeer; propagation: Folge Bulk Blur, Snagit lookalikes). Supademo targets emails, numbers, currency [19]; Scribe claims 150+ PII categories (vendor claim) [2]. Add a DOM-text pass with Korean patterns (resident-ID, phone); vendors' Korean PII coverage unverified.
3. **Local "walk me through" overlay** (7+: Tango Guide Me, Scribe, ScreenSteps, WalkMe, Whatfix, Userlane, Pendo). Needs no server, and you already store element box and accessible name. Risk: selector drift.
4. **Editor polish**: crop/zoom, arrows, text, number badges (about 9 vendors; Folge has 9 annotation tools incl. region zoom [15]); company logo/header/revision template (about 14 vendors).
5. **One-click KO/EN translation** via your configured LLM (about 12 vendors; Enterprise-only at Scribe [6] and Tango [10]).
6. **Packaging and deployment**: rich-text paste for Confluence/Notion/SharePoint; SCORM 1.2 (Folge free [15]; Guidde/Clueso Enterprise; Glitter $100 add-on); documented policy-based install, since Tango sells "remote extension install" at Enterprise [7].
7. **Merge/split/sections/branching** (Tango Ent, Clueso, ScreenSteps, Folge nesting) and manual image steps. Desktop capture exists at about 11 vendors, but an extension cannot do it.
8. **MCP/API** (about 12 vendors). Your JSON and Markdown ZIP already cover offline RAG; document the schema.

Skip: voiceover/video, autocapture, analytics, SSO/SCIM.

## 3. Genuine differentiators (not exhaustive: Chrome Web Store long tail not searched)

- **Local-first, no-account browser extension.** Folge is local but desktop-only [15]. Scribe's security page lists no self-host or offline mode [5]. Tango Guide Me needs an account [9].
- **Deterministic offline Korean sentences.** Tango writes English only [10]. Scribe's Korean step text is unverified. Folge has no Korean UI, and its AI descriptions need a vision model [15].
- **In-network LLM, screenshots off by default.** Folge also takes OpenAI-compatible keys but sends screenshots on request [15]. Scribe sends text, not images, to third-party providers (30-day deletion; Enterprise can disable) [5]. Walnut includes BYOK only at its top tier [23].
- **Ungated exports and masking.** Rivals gate export and pre-capture blur at $13-35/seat and auto-redaction at Enterprise [1][4][7][12]. Offline packages are gated at Glitter, Navattic, Storylane and Walnut.

Structural limits: visible viewport only, no native apps, no sharing links.

## 4. 2025-2026 trends

1. **Passive capture and "docs for agents"**: Scribe Autocapture, 6 Oct 2026 (admin-scoped apps, secure fields muted, human review) [2][3]; Optimize agent chat (Jul-Nov 2026) [3]; store listing targets "teams and AI agents" [34]; Layerpath agents.
2. **MCP everywhere**: Tango MCP (4 Nov 2026, Enterprise) [8]; Clueso, Supademo, Arcade, Storylane, Glitter; iorad beta; Walnut nav-listed.
3. **Redaction moves before capture**: Scribe Smart Blur [4]; Snagit Smart Redact finds lookalikes (Dec 2025) [25]; Folge Bulk Blur (May 2026) [15].
4. **One capture, many formats**: Tango voice (Jan), translation (Feb), branching (Mar), video embeds (Apr 2026) [8]; WalkMe simulations and 50+ languages [27].
5. **Credit pricing and volatility**: Arcade credits (page cites an 18 Nov 2026 change) [20]; Scribe Pro Team $13 to $23 to $13 per a tracker (unv.) [32]; Tango raised 1-2 user Pro (competitor-written) [31].
6. **DAP convergence**: WalkMe Action Bar free intro (Feb 2026) [27]; Whatfix agents (Sep 2025, stale) [28].
7. **Local-first niche is filling**: Folge on-prem support (Aug 2025, details unv.), shared-drive Open Guide (Jun 2026) [15]. Korea's public-sector N2SF allows gen-AI/cloud only for open-grade data; confidential stays isolated, sensitive strictly controlled; no nationwide deadline in these articles [33].

## 5. Unverified or stale

- Search-snippet only: Tango translation languages incl. Korean [11]; Pendo AI guides (403); Scribe help pages (403); WalkMe self-hosting.
- Whatfix/WalkMe/Pendo prices are third-party estimates; several comparison pages are competitor-written. Tango's Guide Me tiering differs between Tango's page and [31]; I used Tango's.
- Glitter prices conflict; Dubble AI/security not stated; iorad capture internals unknown.
- Supademo's page carries "notes for AI systems," which I ignored.
- Some press says Steps Recorder was removed in 24H2; Microsoft's removed list does not include it.
- Not researched: Guidejar, HowdyGo, Whale, Stonly, UserGuiding.

## Sources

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
- [11] https://help.tango.ai/en/articles/13441644-how-do-workflow-translations-work (search snippet only)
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
- [31] https://www.layerpath.com/compare/scribe-vs-tango (competitor-written)
- [32] https://pricingsaas.com/companies/scribe/diffs/2026W41 (third-party tracker)
- [33] https://www.newsis.com/view/NISX20260313_0003547805, https://www.ddaily.co.kr/page/view/2026030609563895169
- [34] https://chromewebstore.google.com/detail/scribe-ai-documentation-s/okfkdaglfjjjfefdcppliegebpoegaii
