# 食刻｜飲食與熱量日記

手機優先的飲食與熱量記錄程式，內含本機估算模式，也可以連接 OpenAI AI 服務進行文字與照片分析。

## 啟動

需要 Node.js 20 或更新版本。於此資料夾執行：

```powershell
Copy-Item .env.example .env
# 編輯 .env，填入 OPENAI_API_KEY
npm start
```

接著在瀏覽器開啟 `http://localhost:4173`。在支援的手機瀏覽器以 HTTPS 網址開啟後，可加入主畫面。沒有 API 金鑰時仍可使用本機食物資料估算；AI 模式需要有效的 API 金鑰，API 使用量可能產生費用。金鑰只讀取伺服器端 `.env`，不會送到瀏覽器。

## GitHub Pages

此專案包含 Pages 部署流程。將程式推送至 `main` 分支並在 GitHub 的 Settings → Pages 選擇 GitHub Actions，即會發布手機網頁。Pages 只提供前端示範；AI 需要另外部署 `server.mjs`，再把前端 API 路徑設定到該服務。

## Android APK

此專案包含 Android WebView 外殼與 GitHub Actions APK 建置流程。程式推送到 GitHub 後，在 Actions 執行「Build Android APK」工作流程，即會產生可下載的 APK Release。安裝時需在 Android 手機上允許從瀏覽器或檔案管理員安裝應用程式。紀錄儲存在該手機本機，不會與瀏覽器或其他裝置同步。

APK 內建本機網頁，可離線開啟食物日記與估算功能；AI 文字及照片分析仍需設定並部署後端服務。若要更新已安裝的 APK，需使用相同的簽章金鑰建置；目前工作流程產生的是 GitHub Actions 的測試簽章版本。

## 目前功能

- 記錄早餐、午餐、晚餐與點心，計算每日熱量及蛋白質、碳水、脂肪。
- 以自然語句登記食物；AI 連線時由模型拆解食物和份量，確認估算後加入紀錄。
- 拍照或選取照片；AI 連線時辨識照片中的食物並估算營養，可再用文字補充份量。
- 設定每日目標、查看近七天熱量與平均值。
- 飲食紀錄和設定存在目前瀏覽器的 `localStorage`。

## 原型限制

AI 分析使用 OpenAI Responses API 和 GPT-6.2 Sol，伺服器透過結構化輸出整理辨識結果。照片辨識和熱量、營養素數字都是估算，份量判斷可能不準，加入前請先確認。紀錄僅存於目前裝置，尚未提供帳號或跨裝置同步。部署到網路前，還需要加入登入驗證、請求限制、HTTPS 與正式的資料儲存。

