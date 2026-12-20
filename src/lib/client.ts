import { createAuthClient } from "better-auth/react";
export const authClient = createAuthClient();
export async function pair(
  action: "start" | "decide" | "poll",
  body: object = {},
) {
  const response = await fetch("/api/auth/pair/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error(
      response.status === 429
        ? "Příliš mnoho pokusů. Počkejte minutu."
        : "Párování selhalo. Zkontrolujte připojení a adresu aplikace.",
    );
  return response.json();
}
