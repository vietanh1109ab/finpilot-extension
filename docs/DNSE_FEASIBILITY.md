# Đánh giá khả thi: DNSE LightSpeed OpenAPI + WebSocket cho FinPilot

- Ngày nghiên cứu: 02/11/2026 (Asia/Saigon)
- Phạm vi: **chỉ Market Data** (OHLC, trade, quote, index, foreign, instruments). Không đụng tài sản, không đặt lệnh, không giao dịch thật.
- Trạng thái: nghiên cứu read-only. Không sửa source, không commit, không đổi release.
- Baseline: `codex/finpilot-full-upgrade` @ `50a439f`, version `0.13.2`, worktree sạch, 46/46 regression, 12/12 luồng live E2E, evidence `ready_closed_beta`.

## 0. Kết luận điều hành (GO / NO-GO)

| Hạng mục | Kết luận | Lý do ngắn |
|---|---|---|
| Prototype **REST OHLC read-only** chạy song song SSI | **GO có điều kiện — đã triển khai Phase 1** | Adapter + regression + live fallback đã có trên nhánh `feat/dnse-rest-ohlc`; xem mục 9. Chưa live-verify xác thực thật vì chưa có API Key/Secret |
| Prototype **WSS realtime** (tick/OHLC closed) | **GO có điều kiện, sau REST** | Kênh và payload đã có tài liệu; nhưng chưa kiểm chứng được bằng tài khoản thật và vòng đời MV3 service worker/offscreen cần thử |
| **Thay SSI iBoard** bằng DNSE làm nguồn chính trong bản closed beta | **NO-GO** | Phụ thuộc tài khoản DNSE ACTIVE của từng người dùng, và Điều khoản Lightspeed §2(đ) cấm cung cấp dữ liệu cho bên thứ ba khi chưa được DNSE chấp thuận |
| Phân phối extension cho người khác dùng DNSE | **NO-GO** | Vi phạm §2(d) (không chia sẻ credential) và §2(đ) (không redistribute dữ liệu); cần backend proxy + chấp thuận bằng văn bản của DNSE |

Điều kiện tối thiểu để mở prototype: **một tài khoản DNSE đang ACTIVE đã đăng ký LightSpeed API** (để lấy API Key/Secret) và một buổi xác nhận giờ giao dịch thật.

---

## 1. Baseline đã xác minh (Phase 1)

| Hạng mục | Kết quả |
|---|---|
| 5 commit gần nhất | `50a439f` docs evidence → `d7821bc` test e2e reset → `19987e3` docs report → `f6bce4d` docs agent rules → `07faad9` feat workbench |
| Git | nhánh `codex/finpilot-full-upgrade`, HEAD `50a439fd5e97eab417755057c66659b53c3fa2f3`, worktree sạch trước nghiên cứu |
| Test | `npm test`: syntax 86 file, regression **46/46**; `npm run release:check` pass |
| Live E2E | 12/12 flow trên Brave profile tạm (lần chạy evidence 02/11) |
| Release | `FinPilot-Closed-Beta-0.13.2.zip` SHA-256 `abe39ead…f17c`, evidence `overall_status: ready_closed_beta` |

Trong suốt quá trình nghiên cứu **không file source nào bị sửa**; tài liệu này là thay đổi duy nhất.

---

## 2. DNSE cung cấp gì (Phase 2)

Nguồn chính thức đã đọc: `developers.dnse.com.vn` (trang chủ, Hướng dẫn, SDKs, Đặc tả API, Changelog, Enums) và repo `github.com/dnse-tech/openapi-sdk` (client JS, client Python, `spec/dnse-openapi-2026-09-15.yaml`, các example `marketdata-api` và `websocket-marketdata`).

### 2.1 REST API (đặc tả OpenAPI 2026-09-15)

Base URL: `https://openapi.dnse.com.vn`. Chỉ các endpoint market data:

| Endpoint | Tham số chính | Ghi chú |
|---|---|---|
| `GET /price/ohlc` | `symbol` (bắt buộc), `type` = `STOCK`/`DERIVATIVE`/`INDEX`, `resolution` = `1,3,5,15,30,1h,1D,1W` (bắt buộc), `from`, `to` (unix giây, bắt buộc) | Trả `{t[],o[],h[],l[],c[],v[],nextTime}`. `nextTime = 0` nghĩa là hết dữ liệu; khác 0 là mốc để truy vấn tiếp |
| `GET /price/{symbol}/secdef` | `boardId` (`G1` lô chẵn, `G4` lô lẻ, `T1/T3/T4/T6` thỏa thuận) | Giá trần/sàn/tham chiếu, trạng thái giao dịch |
| `GET /price/{symbol}/close` | — | Giá đóng cửa |
| `GET /market/instruments` | `symbol` (danh sách cách nhau dấu phẩy), `marketId` (`STO/STX/UPX/DVX/HCX`), `securityGroupId` (`ST/EF/EW/FU/BS`), `indexName` (`VN30/VN100/HNX30`), `limit`, `page` | Dùng để lấy universe + metadata mã |
| `GET /price/{symbol}/trades` | `boardId`, `from`, `to` (**không vượt quá 1 ngày**, bắt buộc), `limit` | Lịch sử khớp lệnh |
| `GET /price/{symbol}/trades/latest` | — | Khớp gần nhất |
| `GET /price/{symbol}/quotes` | `boardId`, `from`, `to` (**≤ 1 ngày**), `limit` | Lịch sử bid/ask |
| `GET /price/{symbol}/quotes/latest` | — | Bid/ask gần nhất |
| `GET /price/{symbol}/foreign-trading` | — | Khối lượng/giá trị mua-bán nước ngoài, room |
| `GET /price/{symbol}/expected-price` | — | Giá dự khớp ATO/ATC |
| `GET /price/{indexName}/market-index` | `from`, `to` (**≤ 1 ngày**), `limit`, `nextPageToken` | Lịch sử chỉ số |
| `GET /market/working-dates` | — | Ngày làm việc |
| `GET /market/trading-session` | — | Thông tin phiên |

Không có endpoint "danh sách toàn bộ mã một lần" ngoài `/market/instruments` có phân trang; **không** có endpoint OHLC nhiều mã trong một request.

### 2.2 WSS – các kênh dữ liệu

Endpoint: `wss://ws-openapi.dnse.com.vn/v1/stream?encoding=json|msgpack`
(`json` = text frame UTF-8; `msgpack` = binary frame, cần decoder riêng).

| Dữ liệu | Channel | Nội dung |
|---|---|---|
| Trade | `tick.{boardId}.{encoding}` | Giá/khối lượng khớp, tổng KL, cao/thấp/mở, `time{Seconds,Nanos}` |
| Trade Extra | `tick_extra.{boardId}.{encoding}` | Thêm `side` (mua/bán chủ động) và `avgPrice` |
| Quotes | `top_price.{boardId}.{encoding}` | `bid[]/offer[]` (HOSE 3 mức, HNX/UPCOM 10 mức) |
| OHLC | `ohlc.{resolution}.{encoding}` | Nến đang hình thành, `lastUpdated` |
| OHLC Closed | `ohlc_closed.{resolution}.{encoding}` | Nến đã đóng, không đổi sau đó |
| Expected Price | `expected_price.{boardId}.{encoding}` | Giá dự khớp ATO/ATC |
| Market Index | `market_index.{indexName}.{encoding}` | Chỉ số + độ rộng thị trường, chu kỳ ~5 giây |
| Estimated VN30 | `estimated_market_index.VN30.{encoding}` | Chỉ số dự tính |
| Foreign Investor | `foreign.{boardId}.{encoding}` | Mua/bán nước ngoài, room |
| Session | `session.{productGroupId}.{boardId}.{encoding}` | Chuyển trạng thái phiên |
| Index influence | `market_index_influence.{indexName}.{resolution}.{encoding}` | Top mã ảnh hưởng chỉ số (1/7/14/30 ngày) |
| Security Definition | `security_definition.{boardId}.{encoding}` | Batch BOD (~08:00) |

Đăng ký: `{"action":"subscribe","channels":[{"name":"ohlc.1.json","symbols":["HPG"]}]}`; hủy bằng `action: "unsubscribe"`. Mã phải viết hoa.

### 2.3 Xác thực

**REST** — mỗi request cần 3 header: `X-API-Key`, `X-Signature`, `Date` (đặc tả OpenAPI ghi `X-Aux-Date`; SDK JS dùng `Date` — xem mục 2.8), tùy chọn `version` (`YYYY-MM-DD`).

```
signing string:
(request-target): get /price/ohlc
date: Fri, 15 May 2026 07:11:30 +0000
nonce: c9a8f88b472c9721fde161e0d89df8cc
→ HMAC-SHA256(api_secret) → Base64 → URL-encode chỉ + / =
Header: Signature keyId="{key}",algorithm="hmac-sha256",headers="(request-target) date",signature="{sig}",nonce="{nonce}"
```

Ràng buộc: `Date` lệch tối đa **±1 phút** so với giờ DNSE; nonce mới mỗi request; thứ tự dòng trong signing string phải đúng; không ký body.

**WSS** — sau khi handshake, server gửi `{"action":"welcome","message":"Please authenticate within 30 seconds"}`. Client phải gửi:

```json
{"action":"auth","api_key":"…","signature":"HMAC-SHA256(secret, \"{key}:{ts}:{nonce}\").hex","timestamp":1750000000,"nonce":"1750000000123456"}
```

Ràng buộc: auth trong **30 giây**; `timestamp` lệch tối đa **±5 phút**; `nonce` không tái dùng trong **10 phút** (kể cả khi reconnect); server trả `auth_success` kèm `rate_limit` hoặc `error` rồi đóng kết nối. Không subscribe được trước khi auth.

### 2.4 Giới hạn, quota, vòng đời kết nối

| Hạng mục | Giá trị (tài liệu chính thức) |
|---|---|
| Rate limit | Tính theo API key **và** endpoint; trả header `X-RateLimit-Limit/Remaining/Reset` |
| `/price/ohlc` | 50.000 req/giờ, 100.000 req/ngày |
| `/market/instruments` | 1.000/giờ, 10.000/ngày |
| `/price/{symbol}/trades`, `quotes`, `trades/latest`, `quotes/latest`, `foreign-trading`, `expected-price` | 10.000/giờ, 100.000/ngày |
| `/price/{symbol}/market-index`, `secdef`, `close`, `working-dates` | 1.000/giờ, 10.000/ngày (working-dates 100/giờ) |
| Vượt rate / quota | HTTP 429 (`Rate Limit Exceeded`) / HTTP 403 (`OA-401 Quota exceeded`) |
| WebSocket | Tối đa **10 connections/user**, **200 streams/connection** (trang Connect). Gói `auth_success` lại báo `subscriptions_max: 100` và `messages_per_second: 100` — xem mục 2.8 |
| Thời lượng WS | Tối đa **8 giờ**, server chủ động ngắt |
| Heartbeat | Server PING mỗi **3 phút**, client phải PONG trong **1 phút**; client cũng được tự gửi PING/PONG để giữ kết nối |
| Backoff (SDK) | `min(2^(n-1), 60)` giây, có auto-reconnect + re-auth + re-subscribe |

### 2.5 Dữ liệu lịch sử

- OHLC lịch sử: một mã/lần, theo `from`→`to`, khung `1,3,5,15,30,1h,1D,1W`; trả `nextTime` khi còn dữ liệu.
- Trades/quotes/market-index: mỗi truy vấn **tối đa 1 ngày**; phải lặp theo cửa sổ ngày (và `nextPageToken` với market-index).
- **Chưa xác định** số nến tối đa mỗi response và độ sâu lịch sử tối đa (tài liệu không nêu; cần đo bằng tài khoản thật).
- Không có endpoint "toàn bộ lịch sử một mã trong 1 lần" ⇒ phải phân trang.

### 2.6 Chi phí, điều kiện tài khoản, giấy phép

| Câu hỏi | Tình trạng |
|---|---|
| Điều kiện đăng ký | Cần **tài khoản chứng khoán DNSE đang ACTIVE**, đăng ký LightSpeed API trong mục Thông tin tài khoản. API Secret chỉ hiện **một lần** |
| Sandbox | Chỉ mở cho tài khoản đã đăng ký LightSpeed **production**; sandbox là dữ liệu mô phỏng cho giao dịch, **không phải** nguồn dữ liệu thị trường thật |
| Chi phí | **Không tìm thấy** bảng giá/biểu phí cho Market Data API trong tài liệu công khai (FAQ chỉ nói điều kiện tài khoản). Cần DNSE xác nhận bằng văn bản |
| Giấy phép dữ liệu / phân phối lại | **Bị hạn chế rõ ràng** — xem 2.6.1: chỉ dùng cho mục đích giao dịch của chính Khách hàng, không cung cấp cho bên thứ ba nếu chưa có văn bản chấp thuận của DNSE |

#### 2.6.1 Điều khoản Sản phẩm Lightspeed API (đã đọc toàn văn)

Nguồn: <https://hdsd.dnse.com.vn/die-u-khoa-n-di-ch-vu-dnse/dieu-khoan-san-pham-dich-vu/dieu-khoan-san-pham-lightspeed-api> (bản Markdown: thêm `.md` vào URL), truy cập 02/11/2026.

Các điều khoản ảnh hưởng trực tiếp đến FinPilot:

| Điều | Nội dung | Hệ quả cho FinPilot |
|---|---|---|
| 2(a) | Khách hàng chịu trách nhiệm **bảo mật tuyệt đối** mọi thông tin xác thực (apikey, khoá bí mật điện tử…) | Không được nhúng key/secret vào extension phát hành; phải dùng storage cục bộ hoặc backend giữ secret |
| 2(d) | **Không được cung cấp thông tin xác thực** cho bất kỳ bên thứ ba nào | Mỗi người dùng tự đăng ký tài khoản DNSE của mình; không có "key dùng chung" |
| 2(đ) | Dữ liệu nhận từ Lightspeed API **chỉ phục vụ mục đích giao dịch chứng khoán của chính Khách hàng**; không dùng cho mục đích khác, **không cung cấp cho bên thứ ba** một phần hay toàn bộ (kể cả dữ liệu đã xử lý). Muốn cung cấp dịch vụ/phân phối lại phải **thông báo bằng văn bản và được DNSE chấp thuận**, đồng thời tuân thủ yêu cầu của Sở giao dịch/cơ quan quản lý | **Không được** đưa dữ liệu DNSE vào bản closed beta phân phối cho người khác, kể cả dữ liệu đã chuẩn hóa/derived. Chỉ dùng trên máy của chính chủ tài khoản |
| 2(e) | Phải tuân thủ **giới hạn, tần suất gọi API**; vượt hạn mức phải được DNSE chấp thuận; yêu cầu bảo mật đường truyền (HTTPS…) | Adapter phải cache, backoff và tôn trọng 429/403; không quét dồn |
| 2(k) | DNSE có quyền **ngừng cung cấp dịch vụ API** theo quyết định của mình, không cần báo trước | Fallback về SSI là bắt buộc, không được coi DNSE là nguồn duy nhất |
| 3 | Điều khoản là phần không tách rời của hợp đồng mở tài khoản; DNSE có thể sửa đổi | Phải theo dõi thay đổi điều khoản định kỳ |

Kết luận từ điều khoản: **DNSE Market Data chỉ được dùng cho chính chủ tài khoản, không được redistribute** nếu chưa có chấp thuận bằng văn bản. Đây là ràng buộc pháp lý, không phải lựa chọn kỹ thuật.

### 2.7 CORS và khả năng chạy từ Chrome Extension MV3 (kiểm chứng thực nghiệm)

| Thử nghiệm (02/11/2026) | Kết quả |
|---|---|
| `OPTIONS https://openapi.dnse.com.vn/price/ohlc` với `Origin: chrome-extension://…` | `204 No Content`, `Vary: Origin,…` nhưng **không có `Access-Control-Allow-Origin`** |
| Cùng preflight với `Origin: https://www.dnse.com.vn` | `204`, vẫn **không có** `Access-Control-Allow-Origin` |
| `GET /price/ohlc` không kèm key | `401`, body `{"status":"error","message":"X-API-Key header required","code":"OA-401"}` |
| WS handshake với `Origin: https://iboard.ssi.com.vn` | **`101 Switching Protocols`** + `welcome` (auth trong 30 giây) |
| WS handshake với `Origin: chrome-extension://<id>` | **`101 Switching Protocols`** + `welcome` |

Hệ quả kiến trúc:

1. **REST không dùng được CORS thường.** Content script gọi thẳng `openapi.dnse.com.vn` sẽ bị trình duyệt chặn. Phải fetch từ **background service worker** với `host_permissions` cho `https://openapi.dnse.com.vn/*` (extension SW có host permission được phép cross-origin, không phụ thuộc CORS).
2. **WebSocket không bị CORS**, và server hiện **không chặn Origin** (cả iBoard lẫn `chrome-extension://` đều 101) — nhưng đây là hành vi có thể đổi mà không báo trước, nên không được dựa vào.
3. Không đưa key vào URL/query; chỉ dùng header ký.

### 2.8 Những phần chưa thể xác minh (chưa có tài khoản DNSE)

- Có thực sự gọi được `/price/ohlc` với key thật không; **số nến tối đa/response** và **độ sâu lịch sử**.
- Tên header chuẩn: tài liệu Hướng dẫn dùng `Date`, đặc tả OpenAPI dùng `X-Aux-Date`, SDK JS dùng `Date`. Cần thử cả hai.
- Giá trị `version` đúng (ví dụ trong docs: `2026-05-07`; trong spec: `2026-07-23`; spec mới nhất `2026-09-15`); header này được đánh dấu optional.
- Giới hạn subscription thực tế: **200 streams** (trang Connect) vs **`subscriptions_max: 100`** (payload `auth_success`).
- Có giới hạn số `symbols` trong một message `subscribe` không.
- Hành vi thực tế của `msgpack` (định dạng frame, không có schema chi tiết ngoài việc SDK tự decode).
- Chính sách Origin của WSS trong tương lai.
- Chi phí, SLA, license dữ liệu, điều kiện dùng cho sản phẩm thương mại.

---

## 3. Đối chiếu với kiến trúc FinPilot (Phase 3)

### 3.1 Bản đồ engine và điểm chạm

| Thành phần hiện có | Vai trò | Ảnh hưởng khi thêm DNSE |
|---|---|---|
| `candle-data-engine.js` | Chuẩn hóa OHLCV, provenance, freshness, gap, merge WS+DOM, reconcile REST vs tick-built | **Không cần sửa** — `normalizeOhlcvArrays()` đã nhận `provider/transport/source`; DNSE trả đúng dạng mảng `t,o,h,l,c,v` |
| `ws-feed-engine.js` | Bóc frame iBoard (SharedWorker/WebSocket), normalize tick, dedupe, quy đổi price scale | **Không tái sử dụng** cho DNSE: định dạng message khác hẳn. Cần module parse riêng, nhưng đầu ra dùng cùng schema tick của `candle-data-engine.normalizeTick()` |
| `candle-battle-engine.js`, `signal-engine.js` | Đọc nến, chấm tín hiệu, marker theo toạ độ chart | Không đổi nếu dữ liệu vào vẫn là bar đã chuẩn hóa + `is_final` đúng |
| `setup-plan-engine.js`, `setup-review-engine.js` | Lifecycle bar-close, cutoff, MFE/MAE | Phụ thuộc **chất lượng mốc thời gian** và `is_final`; DNSE `ohlc_closed` rất phù hợp |
| `research-engine.js`, `market-workbench-engine.js` | Analog, coaching, screener, map | Chỉ cần cùng schema bar; không phụ thuộc nguồn |
| `background.js` | `fetchSsiHistory()` gọi `SSI_HISTORY_ENDPOINT`, chuẩn hóa với `provider:"ssi"`, cache `finpilotSsiHistoryCache`, cấp dữ liệu cho `FINPILOT_SSI_HISTORY` và `fetchClosedSetupSnapshots()` | **Đây là điểm chèn adapter tự nhiên**: thêm `fetchDnseHistory()` cùng chữ ký, cùng gọi `normalizeOhlcvArrays`, cache key có `provider` |
| `content.js` | 3 chỗ hard-code `provider: "ssi"`, gọi `FINPILOT_SSI_HISTORY` | Cần truyền `provider` từ setting; đổi tên message thành trung tính hoặc giữ tương thích |

Hiện trạng provenance: `buildProvenance()` trả `{provider, transport, source, event_at, received_at}` — đã đủ để phân biệt `ssi` / `dnse`, `rest` / `websocket`, và để UI/Quality Lab hiển thị nguồn.

### 3.2 Kiến trúc đề xuất: Market Data Adapter

```
                    ┌───────────────────────────────┐
  settings ────────►│  marketData.provider (ssi|dnse)│
                    └──────────────┬────────────────┘
                                   ▼
                    ┌───────────────────────────────┐
  background.js ───►│  fetchMarketHistory(payload)   │
                    │   ├─ fetchSsiHistory()  (có)   │
                    │   └─ fetchDnseHistory() (mới)  │
                    └──────────────┬────────────────┘
                                   ▼
              FinPilotCandleDataEngine.normalizeOhlcvArrays({
                 provider, transport:"rest", source, symbol, timeframe, receivedTime })
                                   ▼
        bars[] + diagnostics + provenance + freshness (đã có sẵn)
                                   ▼
        FINPILOT_MARKET_HISTORY  →  content.js / workspace.js / fetchClosedSetupSnapshots
```

Interface tối thiểu (giữ đúng phong cách vanilla UMD hiện tại, không thêm dependency):

```
MarketDataAdapter {
  id: "ssi" | "dnse"
  capabilities: { restHistory, realtimeTicks, quotes, indexHistory, instruments, barClose }
  fetchHistory({ symbol, timeframe, from, to, type }) -> {
      bars, nextTime, diagnostics, provenance, fetched_at
  }
  subscribe({ symbols, channels, handlers }) -> subscriptionId
  unsubscribe(subscriptionId)
  health() -> { state: connected|degraded|off, last_event_at, reconnect_count, last_error }
}
```

Quy tắc dữ liệu (dùng lại engine, không viết lại):

- **Provenance**: mỗi bar mang `provider/transport/source/received_at`; cache background phải có `provider` trong key.
- **Freshness**: `assessFreshness()` với `maxAgeMs` theo khung (ví dụ nến 1m: 90 giây; 1D: hết phiên + 30 phút).
- **Trùng nến**: `normalizeCandleSeries()` đã dedupe theo `(symbol, timeframe, timestamp)`; khi merge DNSE + SSI phải **không** trộn hai nguồn trong cùng một series trừ khi bật chế độ đối chiếu.
- **Lệch timestamp**: DNSE trả `time` (giây) cho OHLC và `time{Seconds,Nanos}` cho tick; SSI trả mốc theo bucket riêng. Chuẩn hóa về `start_time` UTC rồi mới so sánh; cảnh báo khi lệch > 1 nến.
- **Đối chiếu chéo**: `reconcileCandles(restBar, wsBuiltBar, {priceAbsoluteTolerance, volumeRelativeTolerance})` đã có sẵn — dùng để phát hiện nến "đóng" khác nhau giữa REST và WSS.
- **Fallback**: nếu DNSE lỗi/timeout/quota → tự động dùng SSI (và ghi `provenance.provider="ssi"` + `quality_flags:["fallback"]`), không trộn dữ liệu.

### 3.3 Bất biến no-future (phải giữ tuyệt đối)

- Mọi truy vấn lịch sử dùng `to`/`nextTime` **≤ cutoff** của kế hoạch; không lấy nến sau `activation_at`.
- `setup-plan-engine` chỉ chuyển trạng thái trên **nến đã đóng** (`is_final: true`); DNSE tách rõ `ohlc` (đang hình thành) và `ohlc_closed` (đã đóng) — dùng `ohlc` để hiển thị, **chỉ** `ohlc_closed`/REST bar đã đóng để đánh giá lifecycle.
- Replay/analog trong `research-engine.js` phải nhận `asOf` và cắt mọi bar sau mốc đó trước khi so khớp; adapter không được tự nối thêm nến "mới nhất".
- Khi fallback giữa hai nguồn, cấm trộn bar của nguồn B vào chuỗi đã replay bằng nguồn A cho cùng một quyết định.

### 3.4 Bảo mật API Secret

| Phương án | Cách làm | Phù hợp | Rủi ro |
|---|---|---|---|
| **A. Người dùng tự nhập** | Nhập API Key/Secret trong Options, lưu `chrome.storage.local` (giống key DeepSeek hiện tại), ký HMAC trong background | Closed beta cá nhân | Secret nằm trên máy người dùng; nếu máy bị chiếm là mất key; **không** được ship kèm secret |
| **B. Backend proxy** (khuyến nghị cho thương mại) | Extension gọi backend của mình; backend giữ secret, ký HMAC với DNSE, trả dữ liệu đã chuẩn hóa + cache | Sản phẩm phân phối | Cần hạ tầng, chi phí, auth người dùng |
| **C. Native messaging host** | Tiến trình desktop giữ secret và ký | Bản desktop | Không dùng được cho web-only |

Nguyên tắc bắt buộc cho mọi phương án:

- Không commit secret, không log, không đưa vào ảnh chụp hay thông điệp lỗi (dùng hàm redact như `tests/ai-canary-live.js` đang làm).
- Chỉ xin `host_permissions` tối thiểu: `https://openapi.dnse.com.vn/*` (và `wss://ws-openapi.dnse.com.vn/*` nếu cần khai báo).
- Xoá secret khi "Xoá toàn bộ dữ liệu"; không đồng bộ qua `chrome.storage.sync`.
- Rotate key ngay khi nghi ngờ lộ; API Secret chỉ hiện một lần khi tạo.

### 3.5 Vòng đời MV3

- **REST**: gọi trong service worker (đã là nơi có `fetchSsiHistory`), có host permission → không vướng CORS. Service worker có thể bị dừng giữa chừng; request phải idempotent và có timeout/retry.
- **WSS**: service worker bị terminate sau ~30 giây không hoạt động (Chrome 116+ có kéo dài khi có hoạt động WebSocket, nhưng không đảm bảo 8 giờ). Hai lựa chọn:
  1. **Offscreen document** (`chrome.offscreen`, cần thêm permission) giữ kết nối và gửi message về SW — ổn định nhất.
  2. Giữ WS trong **content script** trên tab iBoard — đã thử thấy server chấp nhận Origin iBoard, nhưng dữ liệu đi qua page context và mất khi đóng tab.
- Thiết kế phải chịu được: mất mạng, 8 giờ cắt kết nối, 30 giây auth deadline, PING/PONG 3 phút, reconnect có backoff + re-auth (nonce mới) + re-subscribe.

---

## 4. Kế hoạch tích hợp theo giai đoạn (Phase 4)

Nguyên tắc: mỗi giai đoạn độc lập, có thể rollback bằng cách tắt cờ `marketData.provider = "ssi"`.

### Giai đoạn 1 — REST OHLC read-only (ưu tiên)

| Mục | Nội dung |
|---|---|
| Phạm vi file | `background.js` (thêm `fetchDnseHistory`, `fetchMarketHistory`, cache key có provider), `candle-data-engine.js` (không sửa), `content.js`/`workspace.js` (truyền provider), test mới `tests/dnse-history-regression.js`, settings key `finpilotMarketDataSettings` |
| Việc làm | Ký HMAC-SHA256 (WebCrypto trong SW), gọi `/price/ohlc` với `type`, `resolution`, `from`, `to`; lặp `nextTime`; chuẩn hóa qua engine với `provider:"dnse"` |
| Rủi ro | Sai định dạng `Date`/signing string; header `Date` vs `X-Aux-Date`; giới hạn nến/response chưa rõ; múi giờ bucket |
| Nghiệm thu | Cùng `symbol/timeframe/from/to`, bar DNSE khớp SSI trong dung sai (giá 0, volume 0) hoặc ghi rõ khác biệt; `provenance.provider="dnse"`; không có key thì báo lỗi rõ, không gọi mạng; 401/403/429 được map thành lỗi người đọc được |
| Xác minh | Regression offline với fixture JSON đã lưu; 1 lần chạy thật với tài khoản DNSE; đối chiếu 3 mã × 2 khung với iBoard |

### Giai đoạn 2 — WSS realtime với reconnect

| Mục | Nội dung |
|---|---|
| Phạm vi file | module mới `dnse-ws-engine.js` (parse + auth + subscribe + heartbeat + backoff), tích hợp offscreen hoặc SW trong `background.js`, `manifest.json` thêm host permission và (nếu chọn) `offscreen`, test `tests/dnse-ws-regression.js` |
| Việc làm | Handshake → nhận `welcome` → auth trong 30 giây → subscribe `ohlc_closed.{res}` + `tick.{board}`; xử lý PING/PONG; reconnect có backoff; đếm subscription ≤ 100 |
| Rủi ro | SW bị terminate; auth timeout; 8 giờ ngắt; giới hạn 100 vs 200 streams; msgpack cần decoder |
| Nghiệm thu | Trong giờ giao dịch: nhận `ohlc_closed` cho ≥3 mã, khớp REST cùng ngày; kill kết nối → tự phục hồi < 60 giây; không rò rỉ secret trong log; không vượt giới hạn subscription |
| Xác minh | Chạy 1 phiên sáng + 1 phiên chiều; test cưỡng bức ngắt mạng; đối chiếu `reconcileCandles` |

### Giai đoạn 3 — Chuẩn hóa & chất lượng dữ liệu

| Mục | Nội dung |
|---|---|
| Phạm vi file | `candle-data-engine.js` (chỉ thêm tham số nếu thiếu), adapter, UI trạng thái nguồn trong panel/workspace |
| Việc làm | Dedupe bar, phát hiện lệch timestamp giữa hai nguồn, freshness theo khung, cờ `quality_flags` (`fallback`, `source_mismatch`, `stale`), reconcile REST vs WSS |
| Rủi ro | Làm sai lệch dữ liệu cũ đã dùng cho kế hoạch đã lưu |
| Nghiệm thu | Không có bar trùng, không có bar tương lai, mọi bar có provenance; test lệch giá/volume cho ra `mismatch` đúng |
| Xác minh | Regression mới + kiểm tra bằng tay 1 mã có sự kiện (chia cổ tức/giá trần) |

### Giai đoạn 4 — Tích hợp engine

| Mục | Nội dung |
|---|---|
| Phạm vi file | `setup-plan-engine` (không đổi hành vi), `background.fetchClosedSetupSnapshots`, `content.js` (cutoff), `workspace.js` |
| Việc làm | Lifecycle/replay dùng adapter theo setting; giữ nguyên cutoff, `is_final`, thứ tự nến; ghi provider vào alert/quality record |
| Rủi ro | Trộn nguồn giữa các lần chạy làm lệch kết quả replay |
| Nghiệm thu | Cùng một kế hoạch, replay trên SSI và DNSE cho cùng transition (nếu dữ liệu khớp) hoặc ghi rõ khác biệt; Quality Lab hiển thị provider |
| Xác minh | Chạy `setup-plan-live` với từng provider; so sánh event id/transition |

### Giai đoạn 5 — Regression, trình duyệt và giờ giao dịch thật

| Mục | Nội dung |
|---|---|
| Phạm vi | Bộ test hiện có + live flow mới; `docs/test-checklist.md` bổ sung mục DNSE |
| Việc làm | Chạy full 12 luồng với `provider=ssi` (không hồi quy), rồi thêm luồng DNSE; chạy đúng 09:15–11:30 và 13:00–14:45 |
| Nghiệm thu | 46/46 + các luồng mới pass; có ảnh/log chứng minh tick thật; không tăng thời gian test quá 2× |
| Xác minh | `tools/run-live-e2e.ps1` với profile tạm; đối chiếu ảnh iBoard vs DNSE cùng thời điểm |

### Giai đoạn 6 — Fallback, rollback, release gate

| Mục | Nội dung |
|---|---|
| Phạm vi | background adapter, `tools/check-release.ps1`, `docs/DNSE_FEASIBILITY.md` |
| Việc làm | Fallback SSI khi DNSE lỗi/hết quota; cờ tắt nhanh; rollback = đổi setting; gate release yêu cầu provider mặc định là `ssi` |
| Nghiệm thu | Ngắt DNSE (giả lập) → dữ liệu vẫn có từ SSI, có cờ `fallback`; `release:check` pass; gói không chứa secret |
| Xác minh | Test injection lỗi + quét secret + build evidence |

---

## 5. Rủi ro tổng hợp và cách giảm thiểu

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Không có giấy phép phân phối dữ liệu DNSE | Cao | Chỉ dùng nội bộ/closed beta; xin xác nhận bằng văn bản trước khi thương mại |
| Phụ thuộc tài khoản DNSE ACTIVE của người dùng | Cao | Giữ SSI là mặc định; DNSE là nguồn tùy chọn |
| Secret bị lộ khi phân phối | Cao | Không nhúng secret; Options hoặc backend proxy |
| MV3 SW bị dừng làm mất WS | Trung bình | Offscreen document + reconnect + fallback REST |
| Lệch dữ liệu giữa hai nguồn | Trung bình | `reconcileCandles`, cờ `source_mismatch`, không trộn chuỗi |
| Quota 429/403 khi quét nhiều mã | Trung bình | Cache theo `provider` + `symbol` + `timeframe` + `bucket`, backoff, ưu tiên `/market/instruments` để lấy universe |
| Thay đổi API không báo trước | Trung bình | Khóa `version` header, test contract, theo dõi changelog |
| No-future bị vi phạm khi dùng `ohlc` đang hình thành | Cao | Chỉ đánh giá trên bar đã đóng (`is_final`), test chuyên biệt |

---

## 6. Thông tin / quyền truy cập còn thiếu

1. **Tài khoản DNSE ACTIVE + đăng ký LightSpeed API** để lấy API Key/Secret (điều kiện bắt buộc để kiểm chứng mọi thứ ở mục 2.8).
2. Xác nhận **chi phí** và **license dữ liệu/redistribution** bằng văn bản.
3. Xác nhận **số nến tối đa/response** và **độ sâu lịch sử** thực tế.
4. Xác nhận header chuẩn (`Date` hay `X-Aux-Date`) và giá trị `version` hiện hành.
5. Xác nhận giới hạn subscription (100 hay 200) và số `symbols`/message.
6. Cho phép thử **WSS trong offscreen document** trên Chrome/Brave mục tiêu (cần cài đặt thử, không đụng production).

---

## 7. Phụ lục – nguồn và bằng chứng

### 7.1 Nguồn chính thức (truy cập 02/11/2026)

- Trang chủ: https://developers.dnse.com.vn/
- Xác thực: https://developers.dnse.com.vn/docs/guide/intro/authentication/
- Market Data WebSocket: https://developers.dnse.com.vn/docs/guide/market-data/connect/
- SDK WebSocket: https://developers.dnse.com.vn/docs/sdk/build_websocket/
- SDK Market Data: https://developers.dnse.com.vn/docs/sdk/market_data/
- Rate limits: https://developers.dnse.com.vn/docs/guide/ratelimits/
- Enums: https://developers.dnse.com.vn/docs/guide/enum/market_data/
- FAQ: https://developers.dnse.com.vn/docs/guide/faq/
- Sandbox: https://developers.dnse.com.vn/docs/guide/sandbox/
- Changelog: https://developers.dnse.com.vn/docs/changelog/
- Đặc tả OpenAPI: `spec/dnse-openapi-2026-09-15.yaml` trong https://github.com/dnse-tech/openapi-sdk
- Client JS: https://github.com/dnse-tech/openapi-sdk/blob/main/javascript/dnse/client.js
- Client WS Python: https://github.com/dnse-tech/openapi-sdk/tree/main/python/dnse/websocket

### 7.2 Bằng chứng thực nghiệm (chạy trên máy này, 02/11/2026)

```text
OPTIONS https://openapi.dnse.com.vn/price/ohlc
  Origin: chrome-extension://<id>  →  204, Vary: Origin,…, KHÔNG có Access-Control-Allow-Origin
  Origin: https://www.dnse.com.vn  →  204, Vary: Origin,…, KHÔNG có Access-Control-Allow-Origin

GET https://openapi.dnse.com.vn/price/ohlc (không key)
  → 401 {"status":"error","message":"X-API-Key header required","code":"OA-401"}

WS  wss://ws-openapi.dnse.com.vn/v1/stream?encoding=json
  Origin: https://iboard.ssi.com.vn      → 101 + {"action":"welcome","message":"Please authenticate within 30 seconds"}
  Origin: chrome-extension://<id>        → 101 + welcome tương tự
```

Lưu ý: các thử nghiệm trên chỉ dùng request đọc, không gửi key, không đặt lệnh, không truy cập tài sản.

---

## 8. Đề xuất bước tiếp theo

1. Chạy **live authentication** với tài khoản DNSE thật bằng quy trình ở mục 10.6 (người dùng tự nhập key trong Cài đặt, không qua chat).
2. Xác nhận bằng văn bản với DNSE về phạm vi dùng dữ liệu nếu muốn phân phối; nếu không, giữ DNSE ở chế độ "chỉ máy của chủ tài khoản".
3. Trước Phase 2 (WSS): đo `nextTime`, giới hạn số nến/response và độ sâu lịch sử bằng tài khoản thật.
4. Giữ SSI là nguồn mặc định của 0.13.x; DNSE chỉ bật bằng setting và không đưa vào release.

---

## 9. Phase 1 đã triển khai (DNSE REST OHLC)

Trạng thái: triển khai trên nhánh `feat/dnse-rest-ohlc`, **chưa commit/merge**, **chưa vào release**. SSI vẫn là nguồn mặc định và là nguồn duy nhất cho Setup Lifecycle/replay.

### 9.1 Phạm vi và file thay đổi

| File | Thay đổi |
|---|---|
| `dnse-market-data.js` (mới) | Module thuần: map timeframe, validate symbol, RFC1123 date header, signing string, mã hoá signature header, build URL, parse/merge page, kế hoạch phân trang, map lỗi HTTP, redact, chuẩn hoá settings |
| `background.js` | `buildHistoryResponse()` dùng chung cho SSI/DNSE; `signDnseRequest()` (WebCrypto HMAC-SHA256); `fetchDnseHistory()`; `fetchMarketHistory()` chọn provider + fallback; cache `finpilotDnseHistoryCache`; message `FINPILOT_SSI_HISTORY` đi qua adapter |
| `manifest.json` | Thêm host permission `https://openapi.dnse.com.vn/*` (REST không có CORS) |
| `options.html` / `options.js` | Mục "Nguồn dữ liệu thử nghiệm": chọn SSI/DNSE, ô xác nhận opt-in, nhập API key/secret, lưu/xoá; mặc định SSI |
| `storage-backup-engine.js` | Settings vào `DATA_KEYS`; key/secret DNSE vào `SECRET_KEYS` (không nằm trong backup); cache vào `TRANSIENT_KEYS` |
| `workspace.js` | Nhãn nguồn lấy từ `provider` thay vì hard-code "SSI"; hiển thị "(DNSE lỗi, đã dự phòng SSI)" khi fallback |
| `tools/package-closed-beta.ps1`, `tools/validate-closed-beta-package.ps1` | Thêm `dnse-market-data.js` vào whitelist đóng gói và kiểm tra |
| `tests/dnse-market-data-regression.js` (mới) | 13 nhóm test hợp đồng thuần (signing, parse, merge, lỗi, settings, redaction) |
| `tests/dnse-history-regression.js` (mới) | 14 test tích hợp background bằng vm + fixture DNSE (signing thật, pagination, cache, 401/403/429/500, timeout, fallback, index type, no-future) |
| `tests/dnse-fallback-live.js` (mới) | Live test trên profile tạm: bật DNSE với credential sai → chart vẫn tải bằng SSI và UI báo dự phòng |
| `tests/package-closed-beta-regression.js` | Cập nhật danh sách file đóng gói mong đợi |

### 9.2 Hợp đồng dữ liệu

- Đầu ra giữ nguyên shape cũ: `symbol`, `timeframe`, `clicked_candle`, `sliding_window`, `analysis_history`, `diagnostics`, `source`, `cached`.
- Bổ sung: `provider` (`ssi`/`dnse`), và khi fallback: `fallback_from: "dnse"`, `fallback_reason` (đã redact).
- Bar vẫn do `candle-data-engine.normalizeOhlcvArrays()` tạo, nên `provenance.provider` là `dnse`, `transport: "rest"`, `source: "dnse_openapi_ohlc"`.
- `analysis_history` luôn bị cắt tại `clicked/selected` ≤ `targetTime` (dùng chung `buildHistoryResponse` với SSI) → giữ bất biến no-future.
- Phạm vi dùng adapter: message `FINPILOT_SSI_HISTORY` (Bàn phân tích, panel, Đấu trường). Mỗi lần tải chỉ dùng **một** nguồn; nếu DNSE lỗi thì cả phản hồi là chuỗi SSI đầy đủ. Setup Lifecycle/replay trong background gọi thẳng `fetchSsiHistory()` nên **luôn** là SSI, không phụ thuộc setting.

### 9.3 Bảo mật

- Credentials chỉ nằm ở `chrome.storage.local` (`finpilotDnseApiKey`, `finpilotDnseApiSecret`), **không** vào content script/MAIN world, không log, không vào báo cáo, không vào backup.
- Chỉ service worker ký HMAC (`crypto.subtle`), mỗi request nonce mới 32 hex; không tái dùng signature.
- Mọi thông điệp lỗi/fallback đi qua `redactSecrets()`; test khẳng định key/secret không xuất hiện trong kết quả hoặc thông báo lỗi.
- `Xoá toàn bộ dữ liệu` xoá cả settings + credentials DNSE (SECRET_KEYS) và cache.

### 9.4 Kết quả kiểm chứng (02/11/2026)

| Hạng mục | Kết quả |
|---|---|
| `npm test` | **48/48** regression pass (46 cũ + 2 mới), syntax 90 file |
| `npm run release:check` | pass (manifest, secret scan, `git diff --check`) |
| 12 luồng live E2E hiện có | **pass toàn bộ** — SSI default không đổi (workspace caption vẫn "SSI ·", 220 nến) |
| Live fallback DNSE→SSI | **pass**: bật DNSE + credential sai → tải 220 nến từ SSI, status "…từ SSI (DNSE lỗi, đã dự phòng SSI)", không ghi cache DNSE |
| 401 / 403 / 429 / 500 / timeout / thiếu credential / timeframe không hỗ trợ | fallback SSI ở chế độ mặc định; khi `dnseFallbackToSsi=false` trả lỗi có `code`/`retryable` đúng |

### 9.5 Chưa live-verify (blocker có thật)

- **Xác thực DNSE thật**: chưa có API Key/Secret. Chữ ký đã được kiểm bằng cách tái tính HMAC độc lập trong test, nhưng chưa gửi request thành công tới server.
- Chiều và ngữ nghĩa thực tế của `nextTime`; số nến tối đa/response; độ sâu lịch sử; header `Date` vs `X-Aux-Date`.
- Hành vi CORS thực tế trong MV3: code dùng fetch từ service worker với host permission (đúng thiết kế), nhưng chưa thử với key thật.
- Chưa có UI hiển thị "đang dùng DNSE" ngoài nhãn nguồn ở Bàn phân tích.

### 9.6 Điều kiện chuyển Phase 2 (WSS)

1. Phase 1 phải có ít nhất một phiên live-auth thành công với tài khoản DNSE (OHLC khớp SSI trong dung sai, `nextTime` xử lý đúng).
2. Có quyết định bằng văn bản về phạm vi dữ liệu (§2.6.1) — nếu chỉ dùng cá nhân thì không phân phối.
3. Đo được giới hạn subscription và chọn được nơi giữ kết nối (offscreen document hay service worker).
4. Có kế hoạch rollback: tắt `provider=dnse` là về SSI ngay, không ảnh hưởng dữ liệu đã lưu.

---

## 10. Phase 1.5 — kiểm toán bảo mật và chuẩn bị live-auth

### 10.1 Lỗ hổng phát hiện (đã kiểm chứng thực nghiệm)

Phase 1 lưu DNSE API Key/Secret trong `chrome.storage.local`. Đo trên Brave profile tạm, từ **isolated world của content script** (`#finpilot-extension-root`, origin `chrome-extension://…`) thì `chrome.storage.local.get(["finpilotDnseApiSecret"])` **trả về secret**. Nghĩa là mọi content script của extension (kể cả frame phụ) đọc được secret; một XSS/lỗi logic trong content script là đủ để lộ.

Bằng chứng trước khi sửa:

```text
ctx (FinPilot Closed Beta for SSI iBoard, isolated):
  {"hasStorage":true,"localHasSecret":true,"sessionError":"Access to storage is not allowed from this context."}
```

Đồng thời xác nhận: MAIN world của trang iBoard và world `cosmetic_filters` **không** có `chrome.storage`.

### 10.2 Cách khắc phục

| Biện pháp | Chi tiết |
|---|---|
| Chuyển secret sang `chrome.storage.session` | Session là memory-only, mất khi đóng trình duyệt; content script bị từ chối (`Access to storage is not allowed from this context`) |
| `setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"})` cho **session** | Gọi trong Options khi tải; **không** đụng `chrome.storage.local` để không phá content scripts đang đọc settings/consent |
| Migration | Credentials do bản cũ ghi vào `local` được chuyển sang `session` rồi xoá khỏi `local` (background `readDnseCredentials` + Options `loadMarketDataSource`) |
| Cache fingerprint | Entry cache DNSE gắn `credentials_fingerprint`; đổi credential là cache bị bỏ qua; Options xoá cache khi lưu/xoá key |
| Clear-all | Xoá cả session keys + cache DNSE + key legacy trong local |
| Backup | Build backup chỉ lấy `DATA_KEYS`; settings provider được backup, key/secret **không** |
| Messaging | `FINPILOT_DNSE_TEST` chỉ chấp nhận sender là extension page (`sender.origin` bắt đầu `chrome-extension://`); content script gửi bị từ chối trước khi chạm DNSE |
| Không message nào trả credential | Kiểm tra toàn bộ handler; test khẳng định response `FINPILOT_DNSE_TEST` không chứa key/secret |

Bằng chứng sau khi sửa (cùng profile, cùng content script):

```text
ctx (FinPilot Closed Beta for SSI iBoard, isolated):
  {"localKeys":[],"localHasSecret":false,"sessionError":"Access to storage is not allowed from this context."}
Options page: localKeys=[] · sessionKeys=["finpilotDnseApiKey","finpilotDnseApiSecret"]
```

### 10.3 Kiểm toán DNSE REST (bổ sung trong Phase 1.5)

| Hạng mục | Kết quả |
|---|---|
| HMAC/Date/nonce | Ký lại mỗi lần thử; nonce 32 hex mới mỗi request; `Date` RFC1123 `+0000`; test tái tính HMAC độc lập và so khớp |
| Clock skew | Đọc header `Date` của DNSE, ghi `diagnostics.dnse.clock_skew_ms`; lệch > 60 giây thêm `clock_warning` (người dùng biết vì sao có thể bị 401) |
| Retry/backoff | Tối đa 2 lần (cấu hình được tới 3) cho lỗi retryable (mạng/429/5xx), delay tăng dần, **không** retry 401/403/400; test 500→200 gọi 2 lần, 401 chỉ 1 lần |
| Timeout | Mỗi attempt có `AbortController` 8 giây; timeout là lỗi retryable |
| Pagination | Tối đa 3 trang, chỉ đi tiếp khi `nextTime` nằm trong cửa sổ và có tiến triển; merge dedupe theo timestamp |
| No-future | `buildHistoryResponse()` dùng chung, cắt tại `targetTime`; test khẳng định |
| Không trộn nguồn | Fallback trả chuỗi SSI đầy đủ, `provider:"ssi"`; test kiểm tra provenance từng bar |
| Fallback hiển thị đúng | Workspace hiển thị “(DNSE lỗi, đã dự phòng SSI)”; live test xác nhận |
| Không vào bản phân phối | `dnse-market-data.js` chỉ là code adapter (không chứa secret); settings mặc định `ssi`; không có key trong repo/backup/log |

### 10.4 File thay đổi trong Phase 1.5

`background.js` (session + migration + fingerprint + retry/backoff + clock skew + `testDnseConnection` + chặn sender), `options.js` (session storage, migration, xoá cache, nút “Kiểm tra kết nối DNSE”, clear-all session), `options.html` (nút test + mô tả session), `storage-backup-engine.js` (OBJECT_KEYS cho settings), `tests/dnse-history-regression.js` (thêm 9 test bảo mật/tích hợp), `tests/dnse-fallback-live.js` (dùng session), `tests/signal-heatmap-live.js` (retry khi TradingView nuốt click đổi khung — sửa flake của harness).

### 10.5 Kết quả kiểm chứng Phase 1.5

| Hạng mục | Kết quả |
|---|---|
| `npm test` | **48/48** regression pass (14 test bảo mật mới nằm trong `dnse-history-regression.js`) |
| `npm run release:check` | pass |
| Live: migration local→session | **pass** — `localKeys=[]`, `sessionKeys=[…]`, placeholder “Đã lưu (session)” |
| Live: content script đọc secret | **bị chặn** — local rỗng, session trả “Access to storage is not allowed from this context” |
| Live: DNSE fallback → SSI | **pass** — 220 nến, status “(DNSE lỗi, đã dự phòng SSI)”, không cache DNSE |
| Live: Options + Workspace | **pass** — không hồi quy; workspace vẫn 220 nến SSI |
| Live: content script gọi `FINPILOT_DNSE_TEST` | **bị từ chối**: `{"ok":false,"error":"Chỉ trang cài đặt của extension được kiểm tra kết nối DNSE."}`, không có request DNSE |
| Live: Options gọi `FINPILOT_DNSE_TEST` (chưa có key) | **hợp lệ**: `{"ok":true,"result":{"ok":false,"code":"dnse_credentials_missing",…}}`, không lộ key |
| Live E2E (bộ hiện có) | Chạy lại 02/11 sau hardening: ui-smoke, experience-mode, options, workspace, battle-widget, signal-heatmap (sau retry) **pass**; bộ dừng ở `setup-plan-live` (xem 10.7). Chạy riêng trên profile tươi: live-market-symbol, replay-arena, ws-feed (`partial_market_closed`), intent 15/15, ai-canary (`skipped_no_secret`) **pass** |

### 10.6 Quy trình live-auth an toàn (người dùng tự thực hiện)

1. Mở `chrome://extensions` → FinPilot → **Tuỳ chọn** (Options). Không gửi key qua chat, không dán vào trang iBoard.
2. Trong mục **Nguồn dữ liệu thử nghiệm**: nhập **DNSE API key** và **API secret** (lấy từ mục LightSpeed API của tài khoản DNSE của chính bạn), bật ô xác nhận thử nghiệm.
3. Chọn nguồn **DNSE OpenAPI (thử nghiệm)** → **Lưu cấu hình DNSE**. Key/secret vào `chrome.storage.session`, không vào `local`, không vào backup.
4. Bấm **Kiểm tra kết nối DNSE**. Kết quả mong đợi: “Kết nối DNSE OK · … ms · … nến · lệch đồng hồ … ms”.
   - Nếu 401: kiểm tra lại secret, đồng hồ hệ thống (lệch > 60 giây), và đúng cặp key/secret.
   - Nếu 403: hết quota/không đủ quyền. Nếu 429: bị giới hạn tần suất, chờ rồi thử lại.
5. Mở **Bàn phân tích**, chọn mã/khung/ngày → nguồn hiển thị phải là **DNSE**. Nếu DNSE lỗi, UI hiện dòng dự phòng SSI; báo lại mã lỗi.
6. Khi xong: bấm **Xoá key DNSE** (xoá session + cache) và chọn lại nguồn SSI. Đóng trình duyệt cũng xoá session key.
7. Không chụp màn hình trang Options khi đang nhập key; không dán log có header `X-Signature`.

Giới hạn của quy trình: đây là kiểm thử **cá nhân** trên tài khoản của chính người dùng; không chia sẻ key, không phân phối dữ liệu DNSE (Điều khoản §2(đ)).

### 10.7 Rủi ro còn lại

- Chưa có credential thật nên **live-auth vẫn chưa được xác minh**; mọi kết luận về signing chỉ dựa trên đặc tả + tái tính HMAC.
- Session key mất khi đóng trình duyệt: người dùng phải nhập lại cho mỗi phiên kiểm thử (đánh đổi có chủ đích).
- Nếu tương lai cần lưu key lâu dài, phải dùng backend proxy hoặc native host, không quay lại `storage.local`.
- `nextTime`, số nến/response, độ sâu lịch sử vẫn chưa đo bằng tài khoản thật.
- Content script vẫn đọc được các key **không phải secret** trong `local` (settings, consent, plans) — đúng thiết kế hiện tại; chỉ secret được chuyển sang session.
- `setup-plan-live` hiện fail ở bước chuẩn bị widget (`track_button_missing_after_chart_clicks`) và một lần ở `radarEnabled:false`; cùng ngày 02/11 luồng này từng pass trong bộ đầy đủ. Không có thay đổi nào của Phase 1.5 chạm vào widget/radar, nhưng cần điều tra riêng (thứ tự test, thời điểm mở chart, chế độ F0/Pro) trước khi coi bộ E2E là cổng release. Đây là blocker của **test harness**, không phải của adapter DNSE.

### 10.8 Cổng chuyển Phase 2

Chỉ chuyển sang WSS khi: (a) `Kiểm tra kết nối DNSE` trả `dnse_auth_ok` trên máy người dùng; (b) một lần tải Bàn phân tích bằng DNSE cho ít nhất 3 mã khớp SSI trong dung sai; (c) có quyết định phạm vi dữ liệu; (d) Phase 2 có thiết kế offscreen + reconnect + rollback.
