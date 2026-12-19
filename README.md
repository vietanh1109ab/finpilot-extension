# FinPilot Extension

Local-first Chrome / Brave Manifest V3 extension for structured trade decision journaling, real-time tape monitoring, bar-replay practice, and post-trade MFE/MAE review on **SSI iBoard**.

> **Disclaimer:** FinPilot is a local-first decision-journaling and post-trade review tool. It does **not** execute trades or provide automated financial advice.

## Architecture

```mermaid
flowchart TB
    subgraph Browser["SSI iBoard Tab"]
        WS[SharedWorker / WebSocket Tap<br/>ws-feed-engine.js]
        DOM[DOM Price Board Fallback<br/>content.js]
        UI[In-Page Overlay & Controls]
    end
    subgraph Ext["Manifest V3 Runtime"]
        BG[Background Service Worker<br/>Outbox · Dedupe · Alerts]
        WB[Dedicated Chart Workbench<br/>TradingView Lightweight Charts]
        ENG[Core Engines<br/>Candle Battle · Setup Coach · Replay Arena · Quality Lab]
        LED[SHA-256 Audit Ledger<br/>& Local Storage Backup]
    end
    WS --> BG
    DOM --> BG
    BG --> ENG
    ENG --> WB
    ENG --> LED
    ENG --> UI
```

## Core Modules

- **Dedicated Chart Workbench (`workspace.html`, `market-workbench-engine.js`):** Separate-tab analysis canvas powered by **TradingView Lightweight Charts** with region selection, evidence tagging, draggable price levels, and session snapshots.
- **Realtime Feed Tap (`ws-feed-engine.js`, `radar-engine.js`):** Taps SSI iBoard's SharedWorker / WebSocket tick stream with automatic fallback to DOM board scanning when the socket is silent.
- **Candle Battle & Setup Coach (`candle-battle-engine.js`, `setup-plan-engine.js`, `setup-review-engine.js`):** Translates OHLCV structure into explicit observations, confirmation/invalidation criteria, post-activation lifecycle tracking, and MFE/MAE post-trade reviews.
- **Bar Replay Arena (`replay-arena-engine.js`):** Samples historical candle sequences with future bars hidden to score decision discipline under realistic conditions.
- **Quality Lab & Tamper-Evident Ledger (`setup-quality-engine.js`, `storage-backup-engine.js`):** Exports provenance-tagged datasets with deterministic transition replay, quality gates (`integrity_failed | insufficient_data | data_quality_ready`), and a **SHA-256 batch audit ledger**.
- **Privacy & Secret Hygiene (`privacy-engine.js`):** Credentials, webhooks, and optional AI keys stay strictly in Extension Options with runtime log redaction.

## Local Installation (Chrome / Brave)

1. Open `chrome://extensions/` or `brave://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.
4. Navigate to `https://iboard.ssi.com.vn/`.

## Testing & Verification

Requires Node.js 22+.

```bash
# Syntax check + full regression test suite
npm test

# Run individual checks
npm run check:syntax
npm run test:regression
```

## Third-Party Attributions

- Uses [TradingView Lightweight Charts](vendor/lightweight-charts/LICENSE) (Apache-2.0) bundled in `vendor/lightweight-charts/` with provenance metadata.

## License

MIT License — see [LICENSE](LICENSE).
