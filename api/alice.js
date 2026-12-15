export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const question =
    req.body?.request?.original_utterance || "Привет";

  return res.status(200).json({
    version: "1.0",
    response: {
      text: "Привет! Я Алиса на искусственном интеллекте. Ты сказал: " + question,
      end_session: false
    }
  });
}
