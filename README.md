# Intervals Wrapped

Interaktivní roční sportovní přehled ve stylu **Spotify / Strava Wrapped** postavený nad tvými daty z [Intervals.icu](https://intervals.icu).

## Co aplikace umí

- **3 způsoby načtení dat**
  - **Intervals.icu API** (Athlete ID + API klíč, autentizace přes Basic Auth `API_KEY:<klíč>`).
  - **Nahrání CSV exportu** (`Activities → Options → Download CSV`) – funguje kompletně lokálně v prohlížeči a zahrnuje i aktivity původně importované ze Stravy.
  - **Demo režim** – okamžitá ukázka na realistickém 365denním multisportovním profilu.
- **8 interaktivních karet (Stories)**
  1. Úvod & aktivní dny v roce
  2. Celkový čas, vzdálenost, převýšení a reálné přirovnání (Sněžka, maratony)
  3. Rozpad všech sportů automaticky podle dat
  4. Měsíční rytmus, nejsilnější měsíc, oblíbený den/denní doba a nejdelší série
  5. Vývoj kondice (křivka CTL), celková zátěž (TSS), rozložení intenzity, FTP / tep
  6. Největší výkony a rekordy roku
  7. Dynamický sportovní archetyp (osobnost)
  8. Sdílitelná souhrnná karta s výběrem ze 3 motivů (**Carbon**, **Paper**, **Alpine Lime**) a exportem do **PNG (1080×1920)**
- **Ovládání**: klepnutí vlevo/vpravo, šipky `←` / `→`, `Mezerník` (pauza), `Esc` (zavřít), swipe na mobilu i rychlý přehled karet.

## Spuštění lokálně

### 1. Okamžité spuštění bez instalace balíčků (doporučeno)

Vyžaduje pouze Node.js 18+:

```bash
npm start
```

Aplikace poběží na `http://localhost:4173` včetně vestavěného proxy `/api/intervals` (řeší CORS při volání Intervals.icu API).

### 2. S Vite (volitelně)

```bash
npm install
npm run dev
```

## Testy

```bash
npm test
```

## Soukromí

Veškeré výpočty i generování PNG probíhají lokálně v prohlížeči. API klíč ani CSV soubor se nikam neukládají.