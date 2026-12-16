export type BrowserChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type BrowserChatSource = {
  title: string;
  url: string;
};

export type BrowserChatReply = {
  text: string;
  sources: BrowserChatSource[];
};

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_VIBECODE_OPENAI_API_KEY;

export async function askBrowserChat(
  messages: BrowserChatMessage[],
  browse: boolean,
): Promise<BrowserChatReply> {
  if (!OPENAI_API_KEY) {
    throw new Error("Chat is not connected yet. Add the OpenAI key in the app API settings.");
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-5.2",
      input: messages.slice(-12),
      ...(browse ? { tools: [{ type: "web_search" }] } : {}),
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message || "I couldn’t get a reply. Please try again.");
  }

  const output = Array.isArray(payload.output) ? payload.output : [];
  const text = typeof payload.output_text === "string"
    ? payload.output_text
    : output.flatMap((item: any) => item.content ?? [])
        .filter((part: any) => part.type === "output_text")
        .map((part: any) => part.text ?? "")
        .join("\n");
  const sources = new Map<string, BrowserChatSource>();
  for (const item of output) {
    for (const part of item.content ?? []) {
      for (const annotation of part.annotations ?? []) {
        const url = annotation.url ?? annotation.url_citation?.url;
        if (url && /^https?:\/\//.test(url)) {
          sources.set(url, {
            title: annotation.title ?? annotation.url_citation?.title ?? new URL(url).hostname,
            url,
          });
        }
      }
    }
  }

  if (!text.trim()) throw new Error("I couldn’t get a reply. Please try again.");
  return { text: text.trim(), sources: [...sources.values()] };
}
