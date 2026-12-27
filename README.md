# Stock Dashboard 維運說明

## 大盤融資維持率與純個股籌碼卡片

- 資料來源：證交所 `BFIJ3U`、`MI_MARGN`；櫃買 `dashboardOtc/margin`、`tpex_mainboard_margin_balance`。
- 由 `actions_exercise/local/check_market_local.py`（每日 `local/run_local.sh`）產生，輸出於 `actions_exercise/output/market_indices.json` 的 `margin_summary` 與 `actions_exercise/output/margin_history.json`，並同步至本 repo 的 `market_indices.json`。
- 前端 `app.js`／`style.css` 顯示「大盤融資維持率」卡片：
  - 官方上市／上櫃維持率（整戶合併口徑，非純個股）。
  - 自算純個股維持率與融資籌碼（排除 ETF／TDR／特別股，非官方估算；請留意 `warmup_days` 與 `confidence`，未滿 20 日僅供方向參考）。
  - 警戒門檻：140% 預警、130% 舊制參考、120% 現行追繳線（2026-11-24 起）、5 日快跌 5 個百分點（程式碼另有單日快跌 3 個百分點）。
- 完整口徑與輸出欄位見 `actions_exercise/README.md`。

## 加密研究報告預覽與 Lightbox

- `reports/` 內只存在加密形式：`manifest.enc` 與隨機雜湊檔名的 `.bin`；目錄內不得有明文圖片、明文索引或密碼檔。
- 前端（`index.html`、`app.js`、`style.css`）：
  - 公司名稱旁提供「📄 報告」按鈕。
  - 首次點擊會彈出密碼 Modal；可勾選「記住此裝置」將密碼存於瀏覽器 `localStorage`，右下角「🔒 報告解鎖／🔓 鎖定報告」按鈕可清除密碼並鎖定。
  - 使用 `crypto.subtle` 即時解密 `manifest.enc` 與 `.bin` 成 Blob URL，關閉 Lightbox 時撤銷並清除。
  - Lightbox 支援同日多圖切換、頁碼、載入中／密碼錯誤／缺圖提示、點擊或雙指縮放與拖曳。
  - `index.html` 加入 `<meta name="robots" content="noindex,nofollow,noarchive">`；`robots.txt` 新增 `Disallow: /reports/`。
- 同步腳本（位於 `actions_exercise/local/`，**手動執行**，未接入每日 `local/run_local.sh`／`crontab`）：
  - `report_image_index.py`：研究報告截圖索引與比對引擎（精準比對、fallback＋OCR、SHA-256 去重）。
  - `sync_report_images.py`：僅對新增或內容變更的報告執行 `cwebp -q 80 -resize 1200 0 -metadata none`，再以 PBKDF2-SHA256＋AES-256-GCM 加密並同步到 `reports/`，自動刪除不在名單中的舊 `.bin`。

### 週末維運指令

```bash
cd ~/github/actions_exercise

python3 local/sync_report_images.py --dry-run       # 預覽
python3 local/sync_report_images.py --push          # 加密同步並 push 到 stock-dashboard/reports/
python3 local/sync_report_images.py --set-password  # 互動式更換密碼（重新加密全部圖片）
```

### 安全紅線

- 密碼檔只存在 repo 外：`~/.config/stock_dashboard/report_password`（目錄 `700`、檔案 `600`）。
- 查看密碼指令：`cat ~/.config/stock_dashboard/report_password`
- **嚴禁將實際密碼字串寫入任何 Markdown、程式碼、日誌或 Git 倉庫。** 密碼若外流，請立即執行 `--set-password` 更換並重新同步推送。

## 部署方式

- 每日資料與大盤卡片（`market_indices.json` 等）由 `actions_exercise` 的 `local/run_local.sh` 自動更新並推送。
- 研究報告加密檔（`reports/`）由 `actions_exercise/local/sync_report_images.py --push` 手動更新。
- 前端檔案（`index.html`、`app.js`、`style.css`、`robots.txt`）修改後，於本 repo 執行 `git add`、`git commit`、`git push`。

## 歷史更新紀錄：進階選股條件

- 進階選股條件中，已設定數值的欄位會以綠色外框、綠色底色與「✓ 已設定」標籤醒目顯示。
- 各條件區塊標題會顯示已設定欄位數，未設定區塊則顯示「尚未設定」。
- 快速策略每次被點擊時，都會明確將「PE 欄位版本」切換為「修正後本益比（缺值回退原始）」。
- PE 欄位版本預設為修正後本益比。
- 修正後本益比缺失或不是有效數字時，回退使用原始本益比。
- 清除進階條件後，PE 欄位版本也會恢復為修正後本益比。
