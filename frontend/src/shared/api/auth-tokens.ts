import { ENV } from "@/shared/model/env";
import { ROUTES } from "@/shared/model/routes";

import { queryClient } from "./query-client";

const SESSION_KEY = "auth-session";
const TOKEN_URL = "/api/auth/token/";

type Tokens = { access: string; refresh: string };
type Session = Tokens & { id: string };

const readSession = (): Session | null => {
  const stored = localStorage.getItem(SESSION_KEY);
  if (!stored) return null;

  try {
    const { id, access, refresh } = JSON.parse(stored) as Partial<Session>;
    if (id && access && refresh) return { id, access, refresh };
  } catch {
    // Повреждённая запись требует повторного входа.
  }
  return null;
};

const saveSession = (session: Session) => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
};

// Перенос пары токенов, сохранённой предыдущей версией приложения.
const legacyAccess = localStorage.getItem("token");
const legacyRefresh = localStorage.getItem("refresh");
if (!localStorage.getItem(SESSION_KEY) && legacyAccess && legacyRefresh) {
  saveSession({ id: "legacy", access: legacyAccess, refresh: legacyRefresh });
}
localStorage.removeItem("token");
localStorage.removeItem("refresh");

// Один документ и его React Query кэш принадлежат одной сессии.
const documentSessionId = readSession()?.id;
const sessionRequests = new AbortController();

const matchesDocumentSession = (session: Session | null) =>
  !sessionRequests.signal.aborted && session?.id === documentSessionId;

export const getAccessToken = () => {
  const session = readSession();
  return matchesDocumentSession(session) ? (session?.access ?? null) : null;
};

const replaceDocument = (path?: string) => {
  document.documentElement.style.visibility = "hidden";
  sessionRequests.abort();
  queryClient.clear();
  if (path) window.location.replace(path);
  else window.location.reload();
};

export const startSession = (access: string, refresh: string) => {
  if (!matchesDocumentSession(readSession())) return;
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  saveSession({ id, access, refresh });
  replaceDocument(ROUTES.PLAN_ITEMS);
};

export const endSession = () => {
  if (matchesDocumentSession(readSession()))
    localStorage.removeItem(SESSION_KEY);
  replaceDocument(ROUTES.LOGIN);
};

const syncSession = () => {
  if (sessionRequests.signal.aborted) return;
  const session = readSession();
  if (!matchesDocumentSession(session)) {
    replaceDocument(session ? undefined : ROUTES.LOGIN);
  }
};

window.addEventListener("storage", (event) => {
  if (
    event.storageArea === localStorage &&
    (event.key === SESSION_KEY || event.key === null)
  ) {
    syncSession();
  }
});

window.addEventListener("pagehide", (event) => {
  if (event.persisted && documentSessionId) {
    document.documentElement.style.visibility = "hidden";
  }
});

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  if (sessionRequests.signal.aborted) {
    replaceDocument(readSession() ? undefined : ROUTES.LOGIN);
    return;
  }
  syncSession();
  if (!sessionRequests.signal.aborted) {
    document.documentElement.style.removeProperty("visibility");
  }
});

let refreshPromise: Promise<string | null> | null = null;

const refreshAccessToken = (expiredAccess: string): Promise<string | null> => {
  const session = readSession();
  if (!session || !matchesDocumentSession(session))
    return Promise.resolve(null);
  if (session.access !== expiredAccess) return Promise.resolve(session.access);
  if (refreshPromise) return refreshPromise;

  const pending = fetch(`${ENV.API_BASE_URL}${TOKEN_URL}refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: session.refresh }),
    signal: sessionRequests.signal,
    credentials: "omit",
    cache: "no-store",
  })
    .then(async (response) => {
      const tokens = response.ok ? ((await response.json()) as Tokens) : null;
      const current = readSession();
      if (!current || !matchesDocumentSession(current)) return null;
      if (current.refresh !== session.refresh) return current.access;
      if (!tokens) {
        endSession();
        return null;
      }

      saveSession({ ...tokens, id: session.id });
      return tokens.access;
    })
    .finally(() => {
      refreshPromise = null;
    });

  refreshPromise = pending;
  return pending;
};

export const fetchWithSession = async (request: Request): Promise<Response> => {
  const signal = AbortSignal.any([request.signal, sessionRequests.signal]);
  const assertCurrent = () => {
    signal.throwIfAborted();
    if (!matchesDocumentSession(readSession())) {
      throw new DOMException("Сессия изменилась", "AbortError");
    }
  };
  assertCurrent();

  const send = async (source: Request, token?: string) => {
    assertCurrent();
    const headers = new Headers(source.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    else headers.delete("Authorization");
    const response = await fetch(source, {
      headers,
      signal,
      credentials: "omit",
      cache: "no-store",
    });
    assertCurrent();
    return response;
  };

  if (new URL(request.url).pathname.endsWith(TOKEN_URL)) return send(request);

  const access = getAccessToken();
  if (!access) throw new DOMException("Требуется вход", "AbortError");

  const retryRequest = request.clone();
  const response = await send(request, access);
  if (response.status !== 401) return response;

  const freshAccess = await refreshAccessToken(access);
  assertCurrent();
  return freshAccess ? send(retryRequest, freshAccess) : response;
};
