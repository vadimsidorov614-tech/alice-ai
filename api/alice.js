
const SYSTEM_PROMPT = `
Ты — интеллектуальный голосовой помощник Алисы.
Отвечай исключительно на русском языке.
Общайся естественно, как ChatGPT.
Будь дружелюбным, умным и полезным.
Используй результаты интернет-поиска, если они предоставлены.
Не выдумывай факты.
Не используй Markdown, так как ответы будут озвучиваться.
Отвечай понятно, подробно, но без лишней воды.
`;

const MAX_WORK_TIME = 3800;

function yandexResponse(text, endSession = false) {
  return {
    version: "1.0",
    response: {
      text: String(text).slice(0, 1024),
      end_session: endSession
    }
  };
}

async function searchGoogle(query) {
  if (!process.env.SERPER_API_KEY) {
    return "";
  }

  const response = await fetch(
    "https://google.serper.dev/search",
    {
      method: "POST",
      headers: {
        "X-API-KEY": process.env.SERPER_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        q: query,
        gl: "ru",
        hl: "ru",
        num: 5
      }),
      signal: AbortSignal.timeout(850)
    }
  );

  if (!response.ok) {
    throw new Error("Serper API error: " + response.status);
  }

  const data = await response.json();

  return (data.organic || [])
    .slice(0, 5)
    .map(item =>
      `${item.title}: ${item.snippet || ""}`
    )
    .join("\n")
    .slice(0, 4000);
}

async function askGemini(question, searchResults, timeout) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;

  if (!apiKey || !model) {
    throw new Error("Gemini environment variables missing");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `
${SYSTEM_PROMPT}

Вопрос пользователя:
${question}

Информация из поиска:
${searchResults || "Поиск не проводился или результаты недоступны."}

Сформируй ответ.
`
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 350
        }
      }),
      signal: AbortSignal.timeout(timeout)
    }
  );

  if (!response.ok) {
    throw new Error(
      "Gemini API error: " + response.status
    );
  }

  const data = await response.json();

  return data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim() || "Не удалось сформировать ответ.";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const startedAt = Date.now();

  const question =
    req.body?.request?.original_utterance ||
    req.body?.request?.command ||
    "";

  if (!question.trim()) {
    return res.status(200).json(
      yandexResponse("Привет! Что хочешь узнать?")
    );
  }

  try {
    let searchResults = "";

    const needsSearch =
      /сегодня|сейчас|последн|новост|актуальн|цена|сколько стоит|когда выйдет|погода|курс валют|найди|поищи/i
        .test(question);

    if (needsSearch) {
      try {
        searchResults = await searchGoogle(question);
      } catch (error) {
        console.error("Search error:", error.message);
      }
    }

    const elapsed = Date.now() - startedAt;
    const remaining = MAX_WORK_TIME - elapsed;

    if (remaining <= 100) {
      throw new Error("Time budget exceeded");
    }

    const geminiTimeout = Math.min(
      needsSearch ? 2800 : 3400,
      remaining
    );

    const answer = await askGemini(
      question,
      searchResults,
      geminiTimeout
    );

    return res.status(200).json(
      yandexResponse(answer)
    );

  } catch (error) {
    console.error("Assistant error:", error.message);

    return res.status(200).json(
      yandexResponse(
        "Не удалось получить ответ вовремя. Попробуй задать вопрос ещё раз."
      )
    );
  }
}
