# Market Pulse — Vercel

Gotowa wersja aplikacji z frontendem statycznym + Vercel Functions.

## Co zostało poprawione

- naprawione uszkodzone escapowanie HTML/CSS/JS z pierwotnego pliku;
- usunięte bezpośrednie wywołania Binance z przeglądarki — frontend korzysta z `/api/binance`;
- Telegram działa przez `/api/telegram`, więc token bota nie trafia do JavaScriptu klienta;
- token Telegrama jest przechowywany jako Vercel Environment Variable;
- stan paper tradingu jest zapisywany w `localStorage`, więc restart/deploy funkcji nie zeruje konta użytkownika;
- poprawione RSI (bez przechowywania średnich jako właściwości tablicy);
- poprawiona obsługa niegotowych MACD/EMA;
- bezpieczniejsze renderowanie tekstu symboli;
- lista zawiera 26 rzeczywistych symboli Binance Spot zamiast nieistniejących `NVDAUSDT`, `TSLAUSDT`, `XAGUSDT`, `SPXUSDT` itd.;
- backend waliduje endpointy, symbole i interwały;
- ograniczenie limitu klines do 1000;
- responsive layout;
- zachowany paper trading, SL/TP, fee, slippage, auto-trader, MTF, RSI filter, backtest i Telegram.

## Ważne

To nadal jest **paper trading**. Nie ma tu składania prawdziwych zleceń na Binance i celowo nie ma klucza Binance API.

### Deploy przez Vercel Dashboard

1. Wrzuć ten folder do GitHub jako nowe repo.
2. Wejdź do Vercel.
3. `Add New -> Project`.
4. Wybierz repo.
5. Framework może pozostać jako `Other`.
6. Build Command: `npm run build`.
7. Output Directory: pozostaw puste.
8. Deploy.
9. Po deployu wejdź w `Project -> Settings -> Environment Variables`.
10. Dodaj:

`TELEGRAM_BOT_TOKEN` = token Twojego bota Telegram.

11. Zaznacz Production (i Preview, jeśli chcesz testować preview).
12. Zrób redeploy.
13. W aplikacji wpisz tylko `Chat ID` i kliknij `Testuj`.

### Deploy z CLI

Wymagany Node.js 20+ i Vercel CLI:

```bash
npm install
npm i -g vercel
vercel login
vercel
```

Przy deployu produkcyjnym:

```bash
vercel --prod
```

Env możesz ustawić przez dashboard albo CLI. Nie commituj `.env`.

### Lokalny test

```bash
npm install
npm run dev
```

Otwórz adres podany przez `vercel dev`.

## Struktura

```text
market-pulse-vercel/
├─ api/
│  ├─ binance.js
│  └─ telegram.js
├─ src/
│  ├─ main.js
│  └─ styles.css
├─ .env.example
├─ .gitignore
├─ index.html
├─ package.json
├─ vercel.json
└─ README.md
```

## Dlaczego nie ma prawdziwych akcji tradingowych

Frontend symuluje wejście/wyjście i koszty. Prawdziwe składanie zleceń wymaga podpisywania prywatnych requestów i trzymania sekretów po stronie serwera. Nie należy wkładać klucza Binance do frontendowego JS.
