# LuaGuard — Website Obfuscate Lua (Roblox) với 5 Engine

Next.js 14 (App Router) + TypeScript, triển khai trên Vercel. Mục đích: **bảo vệ mã nguồn Lua**
cho các nhà phát triển Roblox (không dành cho mục đích cheat/exploit).

> ⚠️ **Đọc kỹ phần "Những gì chưa được kiểm thử" ở cuối file trước khi deploy production.**
> Môi trường build file này không có Internet nên không thể chạy `npm install` / `npm run build`
> để kiểm chứng trực tiếp — toàn bộ phần logic đã được **đối chiếu tĩnh, từng dòng** với mã nguồn
> gốc của 4 engine bạn cung cấp, nhưng bạn **nên tự chạy `npm run dev` ở máy mình trước khi deploy**.

## Kiến trúc tổng quan

```
app/
  page.tsx                 -> trang chính (Header + Hero + Studio + Footer)
  api/detect/route.ts      -> POST: quét heuristic xem file đã obfuscate chưa
  api/obfuscate/route.ts   -> POST: điều phối 1 trong 5 engine, trả code đã xử lý
components/                -> UI (upload, chọn engine, modal xác nhận, kết quả)
lib/
  detect.ts                -> bộ heuristic phát hiện file đã obfuscate
  engines/
    index.ts                -> registry + dispatcher (runEngine)
    meta.ts                  -> dữ liệu thuần (an toàn import ở client)
    lua-loader.ts             -> runtime Lua (fengari) dùng chung cho engine Lua thuần
    engine25ms.ts             -> Engine 1: chạy pipeline Prometheus ("25ms") thật, qua fengari
    engineCatph.ts            -> Engine 2: chạy pipeline Catph thật, qua fengari
    engineClyde.ts            -> Engine 3: chạy lexer/parser/VM thanh ghi của Clyde (TS thuần)
    engineNova.ts             -> Engine 4: chạy obfuscator chuỗi/anti-debug của Nova (TS thuần)
    engineCombined.ts          -> Engine 5: Nova -> 25ms -> Catph -> Clyde (chain 4 lớp)
    generated/                -> Lua source được "nhúng" thành module TS lúc build (xem dưới)
  clyde/                     -> mã nguồn Clyde đã port sang Next (sửa import ".js" -> không đuôi)
  nova/                      -> mã nguồn Nova (thuần TS, gần như giữ nguyên)
vendor/
  25ms/                      -> TOÀN BỘ mã nguồn Lua gốc của engine "25ms" (Prometheus fork)
  catph/                      -> TOÀN BỘ mã nguồn Lua gốc của engine "Catph"
scripts/gen-vendor.mjs       -> "nhúng" vendor/*.lua thành lib/engines/generated/*.ts
```

### Vì sao chạy được Lua thuần trên Vercel (Node.js serverless)?

Vercel không hỗ trợ runtime Lua. Engine 1 (25ms) và Engine 2 (Catph) là các pipeline
**Lua thuần** (dạng AST transform y hệt Prometheus Obfuscator), nên thay vì viết lại bằng tay,
dự án dùng **[fengari](https://fengari.io)** — một máy ảo Lua viết 100% bằng JavaScript (không
cần binary native), chạy ngay trong Node.js function của Vercel.

Thay vì đọc file `.lua` qua `io.open`/`package.path` như CLI gốc, `scripts/gen-vendor.mjs` quét
toàn bộ `vendor/25ms` và `vendor/catph`, rồi "nhúng" nội dung từng file thành một object TypeScript
(`lib/engines/generated/vendor-25ms.ts`, `vendor-catph.ts`). Lúc chạy, `lua-loader.ts` nạp object
này thẳng vào `package.preload` của Lua VM — không đụng filesystem thật ở production, nên không
phụ thuộc vào việc Vercel có "trace" đúng thư mục `vendor/` hay không.

Script này tự chạy trước `dev`/`build` (xem `"predev"`/`"prebuild"` trong `package.json`), và kết
quả **đã được chạy thử và commit sẵn** trong `lib/engines/generated/` để đảm bảo build không bao
giờ thiếu dữ liệu kể cả khi hook `pre*` của npm không được trigger bởi một package manager khác.

Engine 3 (Clyde) và Engine 4 (Nova) vốn đã là TypeScript thuần (không cần fengari) nên được import
trực tiếp như thư viện bình thường.

### Engine 5 — Hybrid

Chạy tuần tự: **Nova → 25ms (preset rút gọn, không Vmify) → Catph (preset rút gọn) → Clyde (bọc VM
thanh ghi cuối cùng)**. Lớp bọc bytecode-VM (nặng nhất, khó re-parse nhất) được cố tình để **engine
cuối cùng** đảm nhiệm, vì 3 lớp trước luôn phải trả về Lua văn bản hợp lệ để lớp sau tiếp tục xử lý.

## Luồng người dùng (đúng theo yêu cầu)

1. Upload — chỉ nhận `.lua`, web chỉ hiển thị **tên file + dung lượng**, không bao giờ hiển thị
   nội dung mã nguồn ở bất kỳ đâu trong UI.
2. Ngay sau khi chọn file, hệ thống tự quét (`/api/detect`) bằng một bộ heuristic (xem
   `lib/detect.ts`): nhận diện watermark của các obfuscator công khai phổ biến + các dấu hiệu cấu
   trúc (minify 1 dòng, mật độ `string.char`, biến đổi số học lồng nhau, tên biến kiểu
   `Illll1lI1l`, bảng proxy `__index/__newindex` lặp lại, v.v.)
3. Nếu nghi ngờ đã obfuscate → hiện modal: **"File mà bạn đưa đã obfuscate rồi. Bạn có muốn
   obfuscate tiếp? Có / Không"**. Chọn "Không" sẽ reset để chọn file khác; chọn "Có" sẽ tiếp tục.
4. Chọn 1 trong 5 engine (card hiển thị tagline + mô tả + độ mạnh).
5. Bấm "Bắt đầu Obfuscate" → gọi đúng engine đã chọn → trả về file kết quả để **tải xuống**
   (không hiển thị code trong UI, chỉ hiện thống kê: dung lượng trước/sau, thời gian xử lý, số lớp).

Server-side cũng tự quét lại (`app/api/obfuscate/route.ts`) trước khi obfuscate, để flag `force`
không thể bị giả mạo nhằm bỏ qua bước xác nhận.

## Chạy thử ở máy local

```bash
npm install
npm run dev
# mở http://localhost:3000
```

`npm run dev` sẽ tự chạy `scripts/gen-vendor.mjs` trước (qua hook `predev`). Nếu bạn sửa bất kỳ
file nào trong `vendor/25ms` hoặc `vendor/catph`, chạy lại `npm run gen:vendor` để cập nhật.

## Deploy lên Vercel

```bash
npm i -g vercel   # nếu chưa có
vercel            # lần đầu: link project
vercel --prod      # deploy production
```

Hoặc đơn giản hơn: push code lên GitHub rồi "Import Project" trên vercel.com — Next.js được
auto-detect, không cần cấu hình thêm.

### Lưu ý về giới hạn thời gian chạy (quan trọng)

Mỗi request obfuscate chạy đồng bộ trong 1 Node.js function. File lớn hoặc **Engine 5 (Hybrid)**
có thể mất vài giây đến vài chục giây tuỳ độ dài script. Route đã khai báo
`export const maxDuration = 60;` — nhưng **gói Hobby của Vercel giới hạn cứng 10s** cho mỗi
function (gói Pro trở lên mới cho phép tới 60s+). Nếu bạn gặp lỗi timeout khi dùng Engine 5 trên
file lớn, hãy:
- nâng cấp lên Vercel Pro, hoặc
- giảm giới hạn kích thước file ở `MAX_BYTES` trong `app/api/obfuscate/route.ts`, hoặc
- bỏ bớt 1-2 lớp trong `lib/engines/engineCombined.ts`.

## Những gì đã được xác minh tĩnh (so khớp trực tiếp với mã nguồn bạn gửi)

- API `Prometheus.Pipeline:fromConfig(config)` / `pipeline:apply(code, filename)` cho cả 2 engine
  Lua (25ms, Catph) — đọc trực tiếp từ `pipeline.lua` gốc, khớp 100% với cách `cli.lua` gốc gọi.
- Tên preset có sẵn: `"Strong"` (25ms) và `"catph"` (Catph) — lấy từ `presets.lua` gốc, không tự
  bịa.
- Toàn bộ step phụ thuộc binary ngoài (`LuauBytecode` cần `luau-compile.exe`, `CustomVM`,
  `IronBrew2VM`) đã được loại khỏi preset dùng trong web này — những step đó được `require` qua
  `pcall`/`safeRequire` trong chính mã nguồn gốc nên không có rủi ro crash, nhưng web này **không
  dùng** chúng vì không thể chạy binary ngoài trên Vercel.
- Chữ ký hàm của Clyde (`lex`, `parse`, `obfuscate`, `encodeStrings`, `scrambleControlFlow`,
  `regCompile`, `generateRegVM`) và các field trong từng `*Options` interface — đối chiếu trực
  tiếp với `src/server.ts`, `src/obfuscator/*.ts`, `src/vm/*.ts` gốc.
- Toàn bộ import nội bộ của Clyde đã được quét bằng script để đảm bảo mọi đường dẫn `./x`, `../y`
  đều trỏ tới file có thật sau khi port sang thư mục mới.
- `obfuscateLua(code, level)` của Nova — lấy nguyên hàm từ `src/utils/obfuscator.ts` gốc, không
  sửa logic.

## Những gì CHƯA được kiểm thử trực tiếp (do sandbox build không có Internet/Lua runtime)

- Chưa chạy được `npm install` / `next build` thật (không có mạng trong môi trường tạo ra file
  này) — cú pháp TypeScript đã được rà soát kỹ nhưng **bạn nên `npm run build` ở máy mình trước
  khi deploy** để bắt các lỗi type nhỏ nếu có.
- Chưa có interpreter Lua nào trong sandbox để chạy thử trực tiếp `vendor/25ms` / `vendor/catph`
  qua fengari — các API đã được đối chiếu đúng với mã nguồn gốc, nhưng hành vi runtime chính xác
  của fengari (một VM Lua viết bằng JS) với một số cạnh của thư viện chuẩn chỉ có thể xác nhận
  100% khi chạy thật. Nếu gặp lỗi khi chạy Engine 1/2/5, khả năng cao nằm ở một lời gọi thư viện
  chuẩn Lua mà fengari implement hơi khác bản Lua gốc — hãy báo lỗi cụ thể (`[lua-loader] ...`)
  để vá nhanh.
- Bộ heuristic phát hiện "đã obfuscate" (`lib/detect.ts`) là **suy đoán có trọng số**, không phải
  phép thử tuyệt đối — có thể có false positive/negative với các obfuscator lạ.

## Thông báo đạo đức & pháp lý

Công cụ này tạo ra để **bảo vệ mã nguồn** (chống đọc trộm/chỉnh sửa trái phép), **không** được
thiết kế và không nên dùng cho mục đích gian lận (cheat/exploit) trong game. Người triển khai và
người dùng chịu trách nhiệm về nội dung mình tải lên/sử dụng.
