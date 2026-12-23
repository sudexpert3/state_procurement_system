import type { ApiPaths } from "./schema";

import createFetchClient from "openapi-fetch";
import createClient from "openapi-react-query";

import { ENV } from "@/shared/model/env";

import { fetchWithSession } from "./auth-tokens";

export const fetchClient = createFetchClient<ApiPaths>({
  baseUrl: ENV.API_BASE_URL,
  fetch: fetchWithSession,
});

export const rqClient = createClient(fetchClient);

fetchClient.use({
  async onResponse({ response }) {
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const body = await response.json();
        if (typeof body?.message === "string") {
          message = body.message;
        } else if (body && typeof body === "object") {
          const flat = Object.values(body).flat();
          if (flat.length > 0 && flat.every((e) => typeof e === "string")) {
            message = flat.join(", ");
          }
        }
      } catch {
        // Тело ответа не JSON — оставляем сообщение по умолчанию (статус/statusText).
      }
      throw new Error(message);
    }
  },
});
