const providers = {
  Groq: { key: "GROQ_API_KEY", model: "GROQ_MODEL", url: "https://api.groq.com/openai/v1/chat/completions" },
  Gemini: { key: "GEMINI_API_KEY", model: "GEMINI_MODEL", url: "https://generativelanguage.googleapis.com/v1beta/models/" },
  SambaNova: { key: "SAMBANOVA_API_KEY", model: "SAMBANOVA_MODEL", url: "https://api.sambanova.ai/v1/chat/completions" },
};
const tasks = {
  activity: "Draft one classroom activity with a prompt, choices or unordered words if needed, and accepted answers on separate lines.",
  retry: "Suggest one friendly hint and one parallel practice question. Keep the live answer private.",
  recap: "Write a short editable parent recap. Use only the supplied topic. Use placeholders for the learner's observed success and next step.",
};
const fallbacks = {
  activity: topic => `Prompt: Explain or demonstrate ${topic}.\nAccepted answers: Add the exact wording and common variants before sharing.`,
  retry: topic => `Let’s try a smaller step. Show one example of ${topic}, then ask the learner to try a similar one.`,
  recap: topic => `We practiced ${topic}.\nA success today was [observed success].\nNext, try [specific practice].`,
};
export async function drafts(body, env = process.env, request = fetch) {
  if (body.task === "status") {
    return { providers: Object.fromEntries(Object.entries(providers).map(([name, provider]) =>
      [name, env[provider.key] && env[provider.model] ? "Configured" : "Configuration missing"])) };
  }
  const { task, provider } = body;
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  if (!Object.hasOwn(tasks, task) || !topic || topic.length > 200 ||
      !/^[\p{L}\p{M}\p{N}\s.,!?'’()\-]+$/u.test(topic)) {
    return { error: "Enter a short, non-identifying teaching topic." };
  }
  const fallback = () => ({ source: "Local template", text: fallbacks[task](topic) });
  const spec = Object.hasOwn(providers, provider) && providers[provider];
  if (!spec || !env[spec.key] || !env[spec.model]) return fallback();
  try {
    const instructions = "You help a teacher prepare editable classroom drafts. Do not invent student observations, identities, or lesson outcomes. " + tasks[task];
    const model = env[spec.model];
    const gemini = provider === "Gemini";
    const url = gemini ? spec.url + encodeURIComponent(model) + ":generateContent" : spec.url;
    const auth = gemini ? { "x-goog-api-key": env[spec.key] } : { Authorization: "Bearer " + env[spec.key] };
    const input = gemini ? {
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: "user", parts: [{ text: topic }] }],
      generationConfig: { maxOutputTokens: 600 },
    } : {
      model, max_tokens: 600,
      messages: [{ role: "system", content: instructions }, { role: "user", content: topic }],
    };
    const response = await request(url, {
      method: "POST", signal: AbortSignal.timeout(10_000), redirect: "error",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) return fallback();
    const payload = await response.json();
    const text = gemini
      ? payload.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text || "").join("")
      : payload.choices?.[0]?.message?.content;
    if (typeof text === "string" && text.trim()) return { source: provider, text: text.trim().slice(0, 2200) };
  } catch { /* Keep the teaching flow usable when a provider fails. */ }
  return fallback();
}
