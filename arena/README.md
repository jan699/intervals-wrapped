# Intervals Arena

Online týmová tréninková hra propojená s **[Intervals.icu](https://intervals.icu) API**, navržená pro hráče **kanoepola** a multisportovní týmy.

Hráči se připojí do sdílené týmové místnosti přes svůj Intervals.icu API klíč (nebo CSV export) a v reálném čase graficky sledují, jak se předjíždějí na interaktivní 60fps závodní dráze.

## Hlavní funkce

- **4 tematické sportovní vrstvy (přepínatelné jedním klikem)**
  - **Kanoepolo & Kajak** – vodní hřiště s bójkami, bránou, vlnkami a animovanými kajakáři s pádly a číslem na helmě.
  - **Cyklistika** – silniční okruh s obrubníky, pelotonem a cyklisty v týmových dresech.
  - **Síla & Posilovna** – silová aréna s atlety tlačícími zátěžové saně s olympijskými kotouči.
  - **Celkový závod** – Grand Prix dráha kombinující všechny sporty dohromady s indikátory jednotlivých disciplín.
- **Animovaný průběh závodu a předjíždění (Replay)**
  - Přehrávání tréninkového období (7 dní / 30 dní / 90 dní / Sezóna) den po dni rychlostí `1× / 2× / 4×`.
  - Automatická detekce a hlášení předjetí přímo nad závodní dráhou i v bočním feedu.
- **5 porovnávaných metrik**
  - Tréninková zátěž (**Load / TSS**), **Čas (h)**, **Vzdálenost (km)**, **Kondice (CTL)** a **Počet tréninků**.
- **Týmové místnosti & bezpečnost**
  - Založ si vlastní soukromou ligu s vlastním kódem (např. `KVS-2026`) a pošli spoluhráčům odkaz.
  - API klíče se ukládají **výhradně na serveru** zašifrované pomocí **AES-256-GCM** a nikdy se neposílají ostatním hráčům.
  - Obsahuje předpřipravenou ukázkovou místnost **`DEMO-POLO`** se 6 kanoepolisty pro okamžité vyzkoušení.
  - Podporuje i **CSV export** z Intervals.icu (pro případ, že máš aktivity importované ze Stravy).

## Spuštění lokálně

Vyžaduje pouze **Node.js 20+** (žádné externí balíčky nejsou potřeba):

```bash
npm start
```

Aplikace běží na `http://localhost:4200`.

### Proměnné prostředí (volitelné)

- `PORT` – port serveru (výchozí `4200`)
- `DATA_DIR` – adresář pro uložení databáze `db.json` (výchozí `./data`)
- `ARENA_SECRET` – vlastní tajný klíč pro šifrování uložených Intervals.icu API klíčů (pokud není nastaven, server si automaticky vygeneruje `.secret.key` v `DATA_DIR`)

## Nasazení online (Render / Railway / VPS)

Repozitář obsahuje připravený `Dockerfile` i `render.yaml`:
- **Render / Railway / Fly.io**: stačí připojit tento GitHub repozitář, nastavit proměnnou `ARENA_SECRET` a připojit perzistentní disk na `DATA_DIR`.

## Testy

```bash
npm test
```
