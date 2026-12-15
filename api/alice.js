
const SYSTEM_PROMPT = `
Ты — интеллектуальный голосовой помощник Алисы.
Отвечай на русском языке.
Общайся естественно, как ChatGPT.
Будь дружелюбным, умным и полезным.
Используй результаты интернет-поиска, если они предоставлены.
Не выдумывай факты.
Отвечай понятно и без Markdown, так как ответы будут озвучиваться.
`;

async function searchGoogle(query) {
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
      signal: AbortSignal.timeout(5000)
    }
  );

  if (!response.ok) {
    throw new Error("Serper API error");
  }

  const data = await response.json();

  return (data.organic || [])
    .slice(0, 5)
    .map(item =>
      `${item.title}: ${item.snippet || ""}`
    )
    .join("\n");
}

async function askGemini(question, searchResults) {
  const model = process.env.GEMINI_MODEL;

  if (!model) {
    throw new Error("GEMINI_MODEL is missing");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `
${SYSTEM_PROMPT}

Вопрос пользователя:
${question}

Информация из поиска:
${searchResults || "Поиск не проводился."}

Сформируй ответ.
`
          }]
        }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 350
        }
      }),
      signal: AbortSignal.timeout(10000)
    }
  );

  if (!response.ok) {
    throw new Error("Gemini API error: " + await response.text());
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

  const question =
    req.body?.request?.original_utterance ||
    req.body?.request?.command ||
    "";

  if (!question.trim()) {
    return res.status(200).json({
      version: "1.0",
      response: {
        text: "Привет! Что хочешь узнать?",
        end_session: false
      }
    });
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

    const answer = await askGemini(question, searchResults);

    return res.status(200).json({
      version: "1.0",
      response: {
        text: answer.slice(0, 1024),
        end_session: false
      }
    });

  } catch (error) {
    console.error("Assistant error:", error);

    return res.status(200).json({
      version: "1.0",
      response: {
        text: "Извини, произошла ошибка. Попробуй ещё раз.",
        end_session: false
      }
    });
  }
}
