# Clef2Do competitive intelligence (Part 1)

Research only. Retrieved during one session (December 2026). Paraphrased throughout; nothing is quoted beyond a few words.

## 0. Method, labels and limits

**Evidence labels**
- **[V] Verified**: official docs, source code, repo metadata, or the store listing's own text (the listing is the vendor's statement, but it is the primary source for what the listing says).
- **[M] Marketing claim**: the vendor's own pages asserting performance, popularity or quality. I report that they claim it, not that it is true.
- **[U] User review / opinion**: store reviews, forums.
- **[?] Unknown**: could not be established.

**Tools not available.** REA reverse-engineering tools are not available in this environment. Nothing here comes from decompiling apps, inspecting network traffic, or reading app internals. All app facts come from public listings and web pages.

**Fetch failures (not bypassed)**
- hymnary.org pages (`/search`, `/advancedsearch`, `/help/faq`, `/wiki/Incipit`, `/instances`): HTTP 403 or 404 on direct fetch. Hymnary facts below come only from search-engine snippets of those pages and are marked "snippet".
- hymnquest.com home page: HTTP 403. HymnQuest facts come from search snippets.
- hymntune.library.uiowa.edu: DNS failure (host does not resolve). The Hymn Tune Index is now served from https://hymntune.library.illinois.edu/ (fetched fine).
- musescore.org node pages (e.g. /en/node/317991): HTTP 403.
- CNET page for Noteo Solfa: HTTP 412. Snippet only.
- Play Store listings fetched as text did not include install counts or star averages (except where noted). **Install counts are therefore Unknown for every Play Store app below.**
- NoteFusion pricing is loaded by script ("Loading prices…") so no prices could be read.
- GitLab web UI for OddVoices needs JavaScript; the GitLab API was used instead (Part 2).

**Search-engine date caveat.** Several third-party "review/pricing" aggregator sites (thegeeksclub, laptops251, rottenwifi, itechguides) repeat vendor text. I did not rely on them for facts except where stated, and mark them [M].

---

## 1. Identification of the named products

| Name | What I identified | How |
|---|---|---|
| **DomiSol** | https://domisol.app/ , a web (and iOS/Android) tonic sol-fa and jianpu score editor. | Searched "DomiSol tonic sol-fa app". Top official hit is domisol.app, whose own page describes a free online solfa editor ([domisol.app](https://domisol.app/)). Other results (aggregator pages) describe the same product. I did not find a second sol-fa product with this name; I can't rule out unrelated products called "Domisol". |
| **NoteFusion** | https://notefusion.studio/ , audio-to-tonic-sol-fa transcription, plus Android app `com.notefusion.com` ([Play listing](https://play.google.com/store/apps/details?id=com.notefusion.com)). | Searched "NoteFusion tonic sol-fa music education app". Filtered to the result whose own text says movable-do solfa. Other "NoteFusion" names may exist; not checked. |
| **cori** | https://cori.music/ (redirected from getcori.app), a German choir practice and organisation app; App Store listing ["cori – Choir Practice App"](https://apps.apple.com/us/app/cori-choir-practice-app/id6670766994). | Searched "cori choir practice app rehearsal parts". getcori.app returns HTTP 308 to cori.music. Site says hosted in Germany ([cori.music comparison page, snippet](https://cori.music/de/choir-app-comparison)). Note: it is unrelated to the Spanish/Italian word "coro/cori" used by choir sites. |
| **CAC HymnBook by ViroSoft** | Google Play `virosoft.hymns.cac`, titled "CAC HymnBook English & Yoruba" ([listing](https://play.google.com/store/apps/details?hl=en-US&id=virosoft.hymns.cac)). Developer name "ViroSoft Studio" is stated on a third-party mirror ([apps112](https://cac-hymnbook.apps112.com/)), not on the fetched Play text. | Search "CAC HymnBook ViroSoft Google Play". An App Store version by ViroSoft was not found [?]. |

---

## 2. Direct competitors

### 2.1 DomiSol (https://domisol.app/)

All facts below from the [domisol.app home page](https://domisol.app/) unless noted. Mostly **[M]** because it is the vendor's page; where the page states a concrete plan rule or price I treat it as **[V]** for "what the vendor currently says".

- **Audience**: church choir directors (Nigeria, Ghana, Kenya, South Africa named), music educators/students, jianpu musicians (China, Taiwan, Indonesia, Myanmar named). [V as stated]
- **Core promise**: write, play back and share hymns in tonic solfa or jianpu without a staff editor; "WhatsApp-optimised" share links. [M]
- **Features**: solfa⇄jianpu toggle; SATB editing; lyric alignment; mute/solo per voice, slow down, loop a bar; playback via Web Audio / Tone.js; PDF export (watermarked on free); AI features (photo→score, auto-harmonise, hum→solfa, lyrics→melody, translation incl. Yoruba and Twi, "sung rehearsal tracks"); works offline when installed as a PWA; Android and iOS apps. [M]
- **Sung rehearsal tracks (relevant to Stage B)**: AI singing voice named as SoulX-Singer; words sung in English, Mandarin and Cantonese; any score can be sung in solfa; a 3-minute four-part hymn costs 24 credits as a choir or 12 as a quartet; paid accounts only. Room reverb credited to OpenAIR, CC BY 4.0. [V as stated] Yoruba is **not** in the list of sung languages on that page [V as stated]; Yoruba appears only for lyric translation.
- **Pricing (public)**: Free (permanent, no card; unlimited scores, playback, share links; watermarked PDF; MP3 of your score; 10 starting AI credits). Pro $8/month (first month $3) or $80/year (first year $56 promo). Credit packs from $6 (24 credits). Schools plan by contact. Staff PDF, MIDI, MusicXML and Word export, watermark-free PDF, per-voice rehearsal MP3s are Pro. [V as stated]
- **Onboarding**: editor opens without an account at dash.domisol.app/try; a free account saves scores; mobile apps need sign-in to see saved scores. [V as stated]
- **Import/conversion**: MusicXML and MIDI import to solfa/jianpu in the browser, free, "no upload, no AI" (vendor claim); photo/PDF import is AI and paid (8 credits per page). [M/V as stated]
- **Individual part practice**: mute/solo any voice, tempo, loop. [M]
- **Sharing**: share URL, embeds; opens on a phone with no account. [M]
- **Catalogue**: "hymn library" of public-domain hymns in solfa and jianpu ([library link on home page](https://domisol.app/library/)). Size not verified [?].
- **Mobile**: Google Play app id `app.domisol.mobile`, App Store id6802461129 (links on the home page). Ratings/installs [?].
- **Popularity claims**: "nearly 10,000 musicians", "11,200+ scores", "100+ countries". [M], unverified.
- **Strengths (evidence-backed)**: native solfa/jianpu editing and export; free MusicXML import; free tier covers playback and share; SATB harmonise; solfa audio rehearsal tools; a sung-voice feature already exists (server-side, paid).
- **Weaknesses / limits (as stated by vendor)**: key output features (staff PDF, MusicXML/MIDI export, unwatermarked PDF, per-voice MP3s, photo import, sung tracks) are behind paid plans or credits; scores saved in an account; AI features need network. Whether the free tier plays SATB parts with a choir-like voice: not stated [?].
- **Opportunity for Clef2Do**: be the no-account, no-credit, local-only converter that keeps the full part-practice and print workflow free; avoid watermark and upload; offer a better choir sound without credits.

### 2.2 NoteFusion (https://notefusion.studio/)

Sources: [notefusion.studio](https://notefusion.studio/) and [Play listing](https://play.google.com/store/apps/details?id=com.notefusion.com). Mostly **[M]**.

- **Audience**: choir directors, church musicians, teachers, singers learning a part. [M]
- **Core promise**: hum, record or upload a tune or link, get movable-do tonic solfa plus staff notation; Pro adds alto, tenor and bass parts. [M]
- **Features**: movable-do across 24 keys, la-based minor, chromatic syllables (de, ra, fe, se, ta); transpose; "Learn my part" (your part loud, others soft, two-bar loop, half speed); sing-back marking (Pro); ear-training path; WhatsApp bot (voice note, link or photo → solfa PDF); hymn library (claims over 350 hymns with words and over 500 more tunes); choir plan (one director plus up to 25 singers). [M]
- **Import**: audio, YouTube/Spotify/Apple links, photo or PDF, and **MusicXML, MIDI or ABC → solfa** ([Play listing](https://play.google.com/store/apps/details?id=com.notefusion.com)). So MusicXML→solfa conversion is not unique to Clef2Do. [V as stated]
- **Pricing**: free first transcription, then 1 per week; anonymous web preview limited to 30 seconds; Pro and choir plan exist; **price amounts not retrievable** (loaded by script). [?]
- **Privacy**: vendor says audio is deleted from its servers after processing and not used to train third-party models. [M] It is a server-side service for audio.
- **Onboarding**: account needed to keep sheets; same account on web and Android; offline library in the Android app. [M]
- **Individual part practice**: yes (Learn my part), partially paid for own sheets. [M]
- **Sharing**: link, PDF, MusicXML, MIDI. [M]
- **Mobile**: Android app; web app; iOS [?].
- **Strengths**: audio→solfa is a distinct capability; hymn tunes included; WhatsApp channel; Yoruba listed for "write a song" feature.
- **Limits stated by vendor**: free usage capped; dense mixes transcribe less accurately; some features Pro-only.
- **Opportunity**: Clef2Do starts from a score file (exact) rather than audio (approximate); highlight "exact, offline, no quota".

---

## 3. Choir practice: cori (https://cori.music/)

Source: [cori.music](https://cori.music/). **[M]** except figures noted.

- **Audience**: choir directors, singers, choir associations (German-origin; pages in DE, EN, ES, FR, IT, NL). [V]
- **Core promise**: practise between rehearsals; one app for practice tracks, sheet music, scheduling, chat, tickets. [M]
- **Features**: audio mixer per voice; photo/PDF of sheet music → practice track per voice (vendor says AI reads every part, lyrics included); sing-along feedback on pitch and rhythm; practice streaks; annotated scores synced to the choir; calendar/RSVP; setlists; chat and polls; concert ticketing. [M]
- **Pricing (public)**: 30-day free trial, no card; roughly €1 per member per month paid yearly (€1.25 monthly), cheaper from member 51; the page example shows €30 per month for the whole choir paid yearly. The 30-member size behind that example is my inference from €1×30. [V as stated]
- **Onboarding**: director sets up choir, members join; trial ends on its own. [M]
- **Import**: photo/PDF scanning, uploaded audio. MusicXML or tonic sol-fa: **not mentioned on the fetched page** [?].
- **Individual part practice**: strong (mixer, loop, bookmarks, feedback). [M]
- **Sharing**: inside the choir (members/sections). [M]
- **Catalogue/search**: choir's own library only; no public hymn catalogue stated [?].
- **Mobile**: iOS and Android apps; Android Auto/Bluetooth mentioned in a user quote. [M]
- **Popularity**: "4.8 average, 175+ ratings on the App Store and Google Play". [M]
- **Strengths**: complete choir workflow; per-voice mixer; feedback on singing. 
- **Weaknesses (limits)**: subscription per member after 30 days; no stated sol-fa support [?]; cloud accounts.
- **Opportunity**: cori solves *organising* a (mostly staff-notation) choir. Clef2Do can own *reading and learning from a tonic sol-fa score* for choirs that cannot or will not pay per member.

---

## 4. Local discovery: CAC hymnbook apps

Install counts and star averages are **[?]** for all Play Store apps (not exposed in fetched text). Numbering/edition claims are as stated in the listings.

| App (developer) | Platform | What listing says | Sol-fa? | Audio? | Edition / numbering claimed | Source |
|---|---|---|---|---|---|---|
| **CAC HymnBook English & Yoruba** (ViroSoft Studio per [mirror](https://cac-hymnbook.apps112.com/)); id `virosoft.hymns.cac` | Android | English+Yoruba; **all 1100 hymns incl. 50 newly added**; number/title/lyric-phrase search; numerical and alphabetical indexes; categories by occasion; zoom; favourites; recents; share; **keyboard tunes** with tempo, pause, loop | Not mentioned [?] | "Keyboard tunes" (synth playback of melody) | 1100 hymns on Play; older mirror text says 1000 + 50 "various" | [Play](https://play.google.com/store/apps/details?hl=en-US&id=virosoft.hymns.cac), [mirror](https://cac-hymnbook.apps112.com/) |
| **CAC Hymn Book Offline** (id `com.cacapp.wealthapps`) | Android | English+Yoruba, 1,000 hymns + 50 various; offline; updated Oct 31, 2025; 535 reviews shown | Not mentioned | Not mentioned | 1,000 + 50 | [Play](https://play.google.com/store/apps/details?id=com.cacapp.wealthapps) |
| **CAC Mobile** (iDnoBLes Quantum Ideas Inc.) | Android | General Hymn Book EN and Yoruba side by side, hymn of the day, favourites, playlists, notes, KJV Bible, news, parish finder, optional ads | Not mentioned | Bible chapter audio mentioned; hymn audio not | "General Hymn Book plus extras" | [Play](https://play.google.com/store/apps/details?hl=en_SG&id=com.godhasdoneitagain.cacmobileapp) |
| **CAC Hymn Book (Twi)** (id `org.cac.nnwom`) | Android | Twi hymnal for CAC International; updated Sep 3, 2026 | Not mentioned | Not mentioned | Twi hymnal | [Play](https://play.google.com/store/apps/details?id=org.cac.nnwom) |
| **CAC Yoruba Hymns** (seller ENSIGN TECHNOLOGIES; copyright SLEY LTD) | iOS | "Songs of Praise" hymn book; description says every hymn has full tonic sol-fa and audio, offline, sing-along, streaks; **but the same listing's release notes say audio playback and tonic sol-fa are "coming soon"**; free with ads; Pro $7.99/year or $1.99/month; 73.5 MB; 94 ratings, 4.3; age rating 18+ | Claimed, contradicted by release notes | Claimed, contradicted | "CAC Songs of Praise" (Yoruba). Note this is a different book title from the "Gospel Hymn Book" | [App Store](https://apps.apple.com/us/app/cac-yoruba-hymns/id6766199053) |

- **User review [U]**: on CAC Hymn Book Offline a reviewer (Feb 2026) asks for audio for people who do not know the tunes, and 39 people marked it helpful ([Play](https://play.google.com/store/apps/details?id=com.cacapp.wealthapps)). This is evidence of unmet demand for audio per hymn.
- **Other listings found in search, not fetched**: an iOS "My CCC Hymnal" (Celestial Church of Christ; [App Store](https://apps.apple.com/us/app/my-ccc-hymnal/id6758562663)), "CCC HymnBook English & Yoruba" by ViroSoft ([Play](https://play.google.com/store/apps/details?id=virosoft.ccc.hymns)), "CAC Gospel Hymn Book" on SourceForge (aggregator; [page](https://sourceforge.net/app/cac-gospel-hymn-book/iphone/)), and "The Apostolic Hymns (Offline)" ([App Store](https://apps.apple.com/us/app/the-apostolic-hymns-offline/id6476892330)). An aggregator ranks "250+" CAC-related iOS apps ([appshunter](https://appshunter.io/ios/topics/cac-hymn-book-english)); I did not verify that count.
- **Reading across the table**: the Play apps are text-first with search and a synth melody. None I could read promises sol-fa or per-part SATB playback. The only claim of sol-fa is on iOS, and it is internally inconsistent. [V as stated]
- **Opportunity**: a hymn-number/title/first-line search plus a sol-fa score with SATB playback is not described by the Play listings above. Rights to the CAC hymnbook texts and tunes are a separate question [?] (see section 8).

### Other sol-fa and Nigerian/West African apps found
- **Solfacity** (Play `com.audiolizer.mobile`; web solfacity.com): sol-fa editor with instruments, transposition, lyrics, PDF and MIDI export. Developer contact is an email address; country not stated [?] ([Play](https://play.google.com/store/apps/details?id=com.audiolizer.mobile), [site](https://solfacity.com/)). DomiSol's page also compares itself with Solfacity and sol2snd.
- **Noteo Solfa**: Android sol-fa reader/editor with MIDI playback and instrument choice, per a CNET description (snippet only; page returned 412) ([CNET](https://download.cnet.com/noteo-solfa/3000-android-noteo-solfa.html)).
- **Solfa Tiona Editeur Solfa**: Android; francophone Protestant hymn library with an editor (Softonic text) ([Softonic](https://solfa-tiona-editeur-solfa.softonic.com/android)).
- **GH Methodist Anglican Hymnal** (Ghana): audio, tonic sol-fa and lyrics (vendor text) ([asedachorale.andro.io](https://asedachorale.andro.io/)).
- **No Nigeria-specific sol-fa score app beyond those named** was found. This is absence of evidence from limited searching, not proof.

---

## 5. Does any tool already convert MusicXML to tonic sol-fa?

Yes, several. Clef2Do's conversion is not unique.

| Tool | What it does | Status/licence | Source |
|---|---|---|---|
| DomiSol | MusicXML/MIDI → solfa/jianpu in browser, free, no account (vendor claim) | Commercial | [home page](https://domisol.app/) |
| NoteFusion | Imports MusicXML, MIDI, ABC and reads them as solfa | Commercial | [Play](https://play.google.com/store/apps/details?id=com.notefusion.com) |
| MuseScore plugin "Add solfa names as lyrics (movable Do; La or Do based minor; chromatic alteration)" | Writes sol-fa syllables as lyrics under notes | Plugin project page; licence not checked [?] | [project](https://musescore.org/en/project/add-solfa-names-lyrics-movable-do-la-or-do-based-minor-chromatic-alteration) |
| MuseScore "Solfa" notehead scheme | Uses solfa-shaped noteheads in staff notation (forum advice) [U] | Built in | [forum](https://musescore.org/en/node/368139) |
| `lasconic/tonic_solfa` | MuseScore 2 plugin, marked work in progress; 3 stars; TODO list includes rhythm and barlines | No licence shown on page [?] | [repo](https://github.com/lasconic/tonic_solfa) |
| `codewarrior4/Scorelab` | Laravel/Vue + Python (music21, OpenCV) app that converts notation PDFs to annotated solfa PDFs; SATB and key-change handling claimed; needs accounts; MIT | MIT (README) | [repo](https://github.com/codewarrior4/Scorelab) |
| Unnamed GitHub repos seen in topic listings | A TypeScript project described as writing tonic sol-fa in a boxed layout with staff conversion, in-browser, no account; and a desktop tool turning songs into SATB solfa. Repo names not identified | [?] | [topic: staff-notation](https://github.com/topics/staff-notation), [topic: satb](https://github.com/topics/satb) |

**Takeaway**: staff→sol-fa as a function exists; what is rare is the combination of free, no account, local, offline, SATB part playback and print in one PWA.

---

## 6. Indirect benchmarks: what Clef2Do can learn

### 6.1 Soundslice ([plans](https://www.soundslice.com/plans/))
- **Verified from plans table**: free plan has unlimited slices and 2 photo/PDF scan pages per month; Plus 100; Teacher and Licensing 200. Row labels list MusicXML and Guitar Pro import, MIDI-keyboard entry, stems, auto-sync; the include/exclude marks were not readable in the fetched text [?].
- **Prices**: third-party aggregators say Plus is $5/month or $50/year ([geeksclub](https://www.thegeeksclub.com/platforms/soundslice/)). Not confirmed on the official page [?].
- **Practice**: official page says playback can be slowed without changing pitch ([practice drums](https://www.soundslice.com/practice-drums/)); loop and stems exist per its plan rows.
- **Lesson for Clef2Do**: free tier gives the editor and import; the paywall is on OCR/scan volume and media attachment. Keep conversion unlimited, since it is local and costs nothing to serve.

### 6.2 Hymnary.org (all snippet-only; direct fetch 403)
- **Data model**: an "instance" is a text plus a tune as published in a given hymnal, e.g. a particular hymnal's number linking a text and a tune ([hymnary.org/instances](https://www.hymnary.org/instances), snippet). This is a many-to-many between texts and tunes, with hymnal-specific numbering on the instance.
- **Search fields**: advanced search supports field prefixes such as first line and refrain first line ([advancedsearch](https://hymnary.org/advancedsearch), snippet). Result snippets show "Used with tune/text" cross-links ([search example](https://hymnary.org/search?qu=Healing)).
- **Incipit**: tune incipits are encoded as digits for scale degrees, as in the Oxford Hymn Tune Index ([wiki/Incipit](https://hymnary.org/wiki/Incipit), snippet).
- **Tune identifiers**: standard form includes composer name at the end if known, e.g. `st_leonard_hiles` ([wiki/tune_identifiers](https://hymnary.org/wiki/tune_identifiers), snippet).
- **Rights handling**: not read [?].

### 6.3 Hymn Tune Index ([illinois.edu](https://hymntune.library.illinois.edu/))
- **Definitions** ([page](https://hymntune.library.illinois.edu/about/definitions/)): a *citation* is a tune in a specific source; a *source* is a book; a *tune* is a melody suited to strophic repetition; a *text* is a metrical religious lyric. Text code = initials of first six words plus a sequence number. Tune code is a unique id, letters mark variants. Fields: tune name, attribution, composer, incipit (first 15 notes by scale degree, ignoring rhythm and accidentals), source code, text first 2 lines.
- **Tune metre** ([tutorial](https://hymntune.library.illinois.edu/resources/tutorial/)): computed by counting digits per line of the coded tune, giving e.g. 8.6.8.6.0 where trailing 0 marks a repeated text line. Melismas go in parentheses and repeats in square brackets.
- **Direct lesson**: scale-degree digits are essentially sol-fa. Clef2Do already knows each melody's degrees, so it could generate an incipit and a *tune metre* automatically from the MusicXML and offer "find a hymn by its first notes" (typed d-r-m or tapped), plus metre matching to find alternative tunes for a text.
- **Scope**: English-language hymns printed up to 1820 ([scope](https://hymntune.library.illinois.edu/about/scope/)). So it is a model, not a data source for CAC.
- **Rights**: not covered by the pages I read [?].

### 6.4 HymnQuest (snippets only; home page 403)
- Run by the Pratt Green Trust ([hymnquest.com](https://hymnquest.com/), snippet). Indexes list tune names and metres, biblical, lectionary, thematic, liturgical and seasonal references; opening bars of over 25,000 melodies can be viewed and heard (snippet from the same site). Scale figures differ between third parties (22,000 / 26,600 / 40,900 first lines) [?] so I do not state a size.
- **Lesson**: faceted indexes (metre, tune name, scripture, season, theme) and "opening bars audible" as a search aid. Pricing/subscription not verified [?].

### 6.5 Open Hymnal (https://openhymnal.org/)
- Aim: a freely distributable database of Christian hymns as complete scores with all parts, in formats others can modify ([home](https://openhymnal.org/)). Offers PDFs, MIDI and ABC sources, plus a SWORD module ([download page](https://openhymnal.org/mobile-download.html), [home](https://openhymnal.org/)).
- **Rights handling**: a COPYING file puts everything the project itself produced (apart from the hymns) in the public domain ([COPYING](https://openhymnal.org/Abc/COPYING)); a separate `COPYING.other` carries per-item notices, e.g. words that may be reproduced for worship provided they are unaltered and the notice is kept ([COPYING.other](https://openhymnal.org/Abc/COPYING.other)); and a `COPYING.public_domain` file exists ([link](https://openhymnal.org/Abc/COPYING.public_domain)).
- **Lesson**: store a rights tier per hymn (public domain, free with notice, restricted) and ship a notice string with each item. The Open Hymnal site is a **possible seed corpus** for scores that are legally redistributable, but it is Western hymnody, not the CAC book.

---

## 7. Feature comparison

"per brief" = from the Clef2Do description given to the researcher; the Clef2Do column has been corrected where the Phase 0 audit found otherwise. "✓" means claimed on the cited page; "—" means not found on the pages read (not proof of absence).

| Feature | Clef2Do (per brief) | DomiSol | NoteFusion | cori | CAC HymnBook (ViroSoft) | CAC Yoruba Hymns (iOS) | Soundslice | Hymnary / HymnQuest / Open Hymnal |
|---|---|---|---|---|---|---|---|---|
| Free | ✓ fully | Free tier; paid exports/AI | Free tier, capped | 30-day trial, then per member | Free (ads/none stated) | Free with ads, Pro $7.99/yr | Free tier; paid scans/media | Hymnary free (not read); HymnQuest [?]; Open Hymnal free |
| Account needed | No | No to edit; yes to save | Yes to keep sheets | Yes | No | No data collected (listing) | Yes | No |
| Backend / uploads | None, local | Cloud for accounts/AI | Server for audio | Cloud | Offline | Offline | Cloud | Web |
| MusicXML/MXL → sol-fa | ✓ | ✓ | ✓ | — | — | — | n/a (staff) | n/a |
| Sol-fa + staff together | ✓ | Solfa⇄jianpu; staff export paid | ✓ | — | — | Sol-fa claimed (contradicted) | Staff/tab | Staff |
| SATB solo / My Part | ✓ | ✓ mute/solo | ✓ Learn my part | ✓ mixer | — | — | Stems/loops | — |
| Tempo, loop, transpose | ✓ | ✓ | ✓ | ✓ (tempo/loop) | Tempo + loop (keyboard tune) | — | ✓ slow/loop | — |
| Playback voice | Synth, Pipe Organ | Tone.js; AI sung (paid) | Playback (Pro for own sheets) | Recorded tracks | Keyboard tunes | Audio claimed | Recorded/synth | MIDI (Open Hymnal) |
| Lyric singing | No | AI, paid, EN/ZH | — | — | — | — | — | — |
| Print | ✓ | PDF (watermark free) | PDF (mark removed in Pro) | — | — | PDF via ad | ✓ | PDF (Open Hymnal) |
| Offline | ✓ PWA | PWA ✓ | Android library | partial [?] | ✓ | ✓ | [?] | n/a |
| Share | Practice links for built-in samples; file share (per the Phase 0 audit) | Link, WhatsApp viewer | Link, WhatsApp bot | In-choir | Share text | — | Link | — |
| Hymn catalogue / search | Library JSON in repo ([catalogue.json](../../public/library/catalogue.json)) | Public-domain hymn library | 350+ hymns (claim) | Own library | **1100 CAC hymns**, number/title/phrase search | CAC Songs of Praise | — | Hymnary: text/tune/instance; HymnQuest: metre etc. |
| CAC numbering | Target market | — | — | — | ✓ | ✓ (different book) | — | — |
| Mobile | PWA | iOS, Android, PWA | Android, web | iOS, Android | Android | iPhone | Web/apps [?] | Web |

---

## 8. Gaps and opportunities (each tied to evidence)

1. **MusicXML→sol-fa is already offered free by DomiSol and inside NoteFusion**, so conversion alone is not a moat ([DomiSol](https://domisol.app/), [NoteFusion Play](https://play.google.com/store/apps/details?id=com.notefusion.com)).
2. **Key outputs are paywalled at the leaders**: DomiSol puts staff export, MusicXML/MIDI, unwatermarked PDF and per-part MP3s on Pro ([pricing](https://domisol.app/)); NoteFusion caps free use at one transcription a week ([site](https://notefusion.studio/)). A free, unlimited, unwatermarked local flow is a real difference.
3. **Local-first/no upload is a stated concern for audio services** (NoteFusion promises deletion after processing) while Clef2Do never uploads. This is positioning, not proven user demand [?].
4. **CAC-specific apps are text-first**. The ViroSoft listing offers search and keyboard tunes but no sol-fa or SATB parts ([Play](https://play.google.com/store/apps/details?hl=en-US&id=virosoft.hymns.cac)). A reviewer on another CAC app asks for audio ([Play](https://play.google.com/store/apps/details?id=com.cacapp.wealthapps)).
5. **The only CAC app claiming sol-fa is contradicted by its own release notes** ([App Store](https://apps.apple.com/us/app/cac-yoruba-hymns/id6766199053)), suggesting unmet demand and that quality is uneven.
6. **A choir-sounding "Voice" playback is not offered free by anyone I found.** DomiSol's sung tracks are paid, server-side, English/Mandarin/Cantonese only ([DomiSol](https://domisol.app/)). Vowel playback (Stage A) in the browser is an open slot.
7. **Search by melody**: Hymn Tune Index shows incipits by scale degree and computed tune metre ([tutorial](https://hymntune.library.illinois.edu/resources/tutorial/)). A degree-based incipit search is natural for sol-fa users; I found no consumer app offering it for hymn books.
8. **Hymn/tune many-to-many with per-book numbering**: Hymnary's instance model ([snippet](https://www.hymnary.org/instances)) fits CAC, where one tune may appear under different numbers across editions (numbering differences between editions are an inference from the 1000 vs 1100 counts, not verified).
9. **Rights**: no source I read establishes who owns CAC hymnbook text or arrangements [?]. Open Hymnal's per-item notice model is a template ([COPYING.other](https://openhymnal.org/Abc/COPYING.other)).

## 9. Recommended differentiated position

Clef2Do should present itself as the free, private choir-rehearsal companion for tonic sol-fa readers: drop in any MusicXML or MXL (or open a hymn from the built-in library) and get exact sol-fa with staff beside it, then practise your own part against the others, slow it down, loop it, transpose it and print it, all on a low-end phone with no account, no upload, no watermark and no limit, even offline in church. It should not try to out-feature DomiSol's editor or NoteFusion's audio transcription; it should win on being exact (from the score, not guessed from audio), unmetered, private, and optimised for the CAC hymn-number workflow (number/title/first-line and melody-incipit search) with a choir-like voice for part learning, while leaving organisation and chat to apps such as cori and WhatsApp.

## 10. Facts I could not verify

- Play Store install counts and star averages for every Android app listed.
- Whether ViroSoft's app has any sol-fa content; whether ViroSoft has an iOS app.
- NoteFusion's prices, and its iOS availability.
- DomiSol's real user numbers, hymn-library size, and mobile app ratings.
- cori's support for MusicXML or sol-fa; precise member-count behind the €30 example.
- Soundslice's exact paid prices from an official page, and which plan rows are free (marks not readable).
- Hymnary.org and HymnQuest details beyond search-snippet text (direct pages returned 403); HymnQuest's pricing and scale.
- Hymnary and HTI rights handling.
- Who holds copyright in the CAC Gospel Hymn Book texts, tunes and sol-fa editions, and whether CAC officially licenses apps.
- Edition and numbering differences (1000 vs 1100 hymns; "Gospel Hymn Book" vs "Songs of Praise") beyond what listings state.
- Names of the unnamed GitHub sol-fa repos; licences of the MuseScore plugins.
- Whether further Nigerian sol-fa apps exist beyond those found.
- Any independent user reviews of DomiSol, NoteFusion or cori (only vendor-curated testimonials were seen on cori's page).

*Content was rephrased for compliance with licensing restrictions.*
