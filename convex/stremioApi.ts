export async function stremioApi(
  path: string,
  payload: object,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("https://api.strem.io/api/" + path, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw Error("Stremio nedostupné");
    const data = await response.json();
    if (data.error) throw Error("Stremio odmítlo požadavek");
    return data.result;
  } finally {
    clearTimeout(timer);
  }
}
