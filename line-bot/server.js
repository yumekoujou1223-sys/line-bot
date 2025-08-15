// server.js（Node.js v18+想定）
// package.json に "type": "module" を推奨
import express from "express";
import crypto from "crypto";
import fetch from "node-fetch";

const app = express();
app.use(express.json());

// ★.env などで安全に管理
const CHANNEL_ACCESS_TOKEN = process.env.CHANNEL_ACCESS_TOKEN;
const CHANNEL_SECRET = process.env.CHANNEL_SECRET;

// 署名検証（LINE必須）
const validateSignature = (req) => {
  const body = JSON.stringify(req.body);
  const signature = crypto
    .createHmac("sha256", CHANNEL_SECRET)
    .update(body).digest("base64");
  return signature === req.headers["x-line-signature"];
};

// LINE返信
const reply = async (replyToken, messages) => {
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({ replyToken, messages }),
  });
};

// “身長 体重”をざっくり抽出（176 86 / 176cm 86kg など）
const parseHW = (text) => {
  const nums = text.match(/\\d+(?:\\.\\d+)?/g);
  if (!nums || nums.length < 2) return null;
  const [a, b] = nums.map(Number);
  // 大きい方を身長とみなす簡易ロジック
  const height = a > b ? a : b;
  const weight = a > b ? b : a;
  if (height < 100 || height > 230 || weight < 25 || weight > 250) return null;
  return { height, weight };
};

const compute = ({ height, weight }) => {
  const hM = height / 100;
  const bmi = weight / (hM * hM);
  const ideal = 22 * hM * hM;
  const diff = weight - ideal;
  let cat = "肥満";
  if (bmi < 18.5) cat = "低体重";
  else if (bmi < 25) cat = "普通体重";
  else if (bmi < 30) cat = "過体重";
  const weeks = Math.ceil(Math.abs(diff) / 0.5);
  const months = Math.ceil(weeks / 4);
  return { bmi, ideal, diff, cat, weeks, months };
};

const advice = (cat, diff) => {
  const core = [
    "小麦→主食から外し、玄米/雑穀/さつまいもへ",
    "砂糖→日常使いをやめ、甘味は蜂蜜を少量だけ",
    "乳製品→控えて発酵食品で腸を整える",
    "加工油→避けて蒸す/煮る中心。生はえごま/オリーブ",
  ];
  let msg = "";
  if (cat === "低体重") msg = "体力維持優先。タンパク質とカロリーを少し増やしつつ四毒抜き継続。";
  else if (cat === "普通体重") msg = "良い調子。現状キープ＋週2〜3回の自重トレで引き締め。";
  else if (cat === "過体重") msg = "夜の炭水化物を控えめに。味噌汁先行＋毎日20〜30分のウォーキング固定化。";
  else msg = "まず砂糖断ち＆外食油カット。調理は蒸す/煮るへ。";
  const tail = diff > 0.5 ? `目標まで約${diff.toFixed(1)}kg。週0.5kgペースが目安。` : "理想に近いです。維持を。";
  return `${msg}\n${tail}\n—四毒抜きの基本—\n・${core.join("\n・")}`;
};

app.post("/webhook", async (req, res) => {
  if (!validateSignature(req)) return res.status(403).end();
  const events = req.body.events || [];
  for (const ev of events) {
    if (ev.type !== "message" || ev.message.type !== "text") continue;

    const hw = parseHW(ev.message.text);
    if (!hw) {
      await reply(ev.replyToken, [{
        type: "text",
        text: "身長と体重を「176 86」のように送ってください。BMIと理想体重、四毒抜きアドバイスを返します。",
      }]);
      continue;
    }

    const r = compute(hw);
    const header =
      `身長${hw.height}cm / 体重${hw.weight.toFixed(1)}kg\n` +
      `BMI: ${r.bmi.toFixed(1)}（${r.cat}）\n` +
      `理想体重(BMI22): ${r.ideal.toFixed(1)}kg\n` +
      `差分: ${(r.diff>0?"+":"") + r.diff.toFixed(1)}kg\n` +
      `期間目安: 約${r.weeks}週（${r.months}か月）`;

    const tip = advice(r.cat, r.diff);

    await reply(ev.replyToken, [
      { type: "text", text: header },
      {
        type: "template",
        altText: "四毒抜きアドバイス",
        template: {
          type: "buttons",
          title: "四毒抜きアドバイス",
          text: tip.slice(0, 160), // 文字制限対策：長文はブログへ
          actions: [
            { type: "uri", label: "詳しい解説（ブログ）", uri: "https://あなたのブログURL/四毒抜き-基本" },
          ],
        },
      },
    ]);
  }
  res.end();
});

app.get("/", (_req, res) => res.send("LINE bot running"));
app.listen(process.env.PORT || 3000, () => console.log("Server started"));
