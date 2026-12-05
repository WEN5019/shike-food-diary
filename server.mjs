import { createServer } from 'node:http';
import { readFile, readFileSync, stat } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
loadEnv();

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const model = process.env.OPENAI_MODEL || 'gpt-6.2-sol';
const maxBody = 3 * 1024 * 1024;

const nutritionSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          serving: { type: 'string' },
          kcal: { type: 'integer' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
          emoji: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
        required: ['name', 'serving', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'emoji', 'confidence'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string' },
  },
  required: ['items', 'notes'],
  additionalProperties: false,
};

const instructions = `你是繁體中文飲食記錄助手。根據使用者的文字和／或餐點照片，辨識餐點、合理估計每項份量及每份熱量、蛋白質、碳水化合物、脂肪。回傳繁體中文食物名稱與份量。照片中看不清或份量無法判斷時，採保守估算並在 notes 說明不確定處；不要聲稱精確。若內容不是食物或無法辨識，items 回傳空陣列並在 notes 說明。最多回傳 12 項。這是一般飲食記錄估算，不是醫療或營養師診斷。`;

const server = createServer(async (req, res) => {
  setHeaders(res);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, { aiEnabled: Boolean(process.env.OPENAI_API_KEY), model });
  }

  if (req.method === 'POST' && url.pathname === '/api/analyze') {
    if (!process.env.OPENAI_API_KEY) {
      return sendJson(res, 503, { error: '尚未設定 OPENAI_API_KEY。可先用文字描述以本機資料估算。' });
    }
    try {
      const body = await readJson(req);
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      const image = typeof body.image === 'string' ? body.image : '';
      if (!text && !image) return sendJson(res, 400, { error: '請輸入餐點描述或附上一張照片。' });
      if (image && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 2_500_000)) {
        return sendJson(res, 400, { error: '照片格式不支援或檔案太大，請選擇較小的 JPG、PNG 或 WebP。' });
      }

      const content = [{ type: 'input_text', text: text || '請辨識照片中的食物並估算營養。' }];
      if (image) content.push({ type: 'input_image', image_url: image, detail: 'auto' });
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          instructions,
          input: [{ role: 'user', content }],
          text: { format: { type: 'json_schema', name: 'food_nutrition_estimate', strict: true, schema: nutritionSchema } },
          max_output_tokens: 1200,
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!response.ok) {
        const detail = await response.text();
        console.error(`OpenAI API returned ${response.status}: ${detail.slice(0, 500)}`);
        return sendJson(res, 502, { error: 'AI 分析服務目前無法完成請求，請稍後再試。' });
      }

      const result = await response.json();
      const outputText = (result.output || []).flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text;
      if (!outputText) return sendJson(res, 502, { error: 'AI 沒有回傳可用的食物分析結果。' });
      const parsed = JSON.parse(outputText);
      const items = Array.isArray(parsed.items) ? parsed.items.slice(0, 12).map(item => ({
        name: safeString(item.name, 60, '未辨識食物'),
        serving: safeString(item.serving, 60, '1 份'),
        kcal: safeNumber(item.kcal, 0, 5000),
        protein_g: safeNumber(item.protein_g, 0, 500),
        carbs_g: safeNumber(item.carbs_g, 0, 800),
        fat_g: safeNumber(item.fat_g, 0, 500),
        emoji: safeString(item.emoji, 4, '🍽️'),
        confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'low',
      })) : [];
      return sendJson(res, 200, { items, notes: safeString(parsed.notes, 400, ''), model });
    } catch (error) {
      if (error?.message === 'BODY_TOO_LARGE') return sendJson(res, 413, { error: '請選擇較小的照片。' });
      if (error?.name === 'TimeoutError') return sendJson(res, 504, { error: '分析時間較久，請再試一次。' });
      console.error('Food analysis failed:', error?.message || error);
      return sendJson(res, 500, { error: '分析時發生問題，請再試一次。' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
  serveStatic(url.pathname, req.method === 'HEAD', res);
});

server.listen(port, host, () => {
  console.log(`食刻已啟動：http://${host}:${port}`);
  console.log(`AI 分析：${process.env.OPENAI_API_KEY ? `已啟用（${model}）` : '未啟用（請設定 OPENAI_API_KEY）'}`);
});

function loadEnv() {
  try {
    const content = readFileSync(join(root, '.env'), 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  } catch {}
}

function setHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function readJson(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBody) throw new Error('BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function safeString(value, max, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

function safeNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n * 10) / 10)) : 0;
}

function serveStatic(pathname, headOnly, res) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { error: 'Bad path' }); }
  const relative = normalize(decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, ''));
  const file = resolve(root, relative);
  if (!file.startsWith(resolve(root) + '\\') && !file.startsWith(resolve(root) + '/')) return sendJson(res, 403, { error: 'Forbidden' });
  stat(file, (err, info) => {
    if (err || !info.isFile()) return sendJson(res, 404, { error: 'Not found' });
    const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    if (headOnly) return res.end();
    readFile(file, (readError, data) => {
      if (readError) { res.destroy(readError); return; }
      res.end(data);
    });
  });
}

