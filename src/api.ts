import { QueryCache, QueryClient } from "@tanstack/react-query";
import type { ApiError } from "../shared/types";

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

export async function api<T = void>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": body instanceof Blob ? body.type : "application/json" },
            body: body instanceof Blob ? body : JSON.stringify(body),
          }),
    });
  } catch {
    throw new RequestError(0, "offline", "Can't reach the server. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const error = (data as ApiError | null)?.error;
  throw new RequestError(
    response.status,
    error?.code ?? "unknown",
    error?.message ?? "The server sent an unexpected answer. Please try again.",
    error?.fields,
  );
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      // The session ended while a page was open: go back to the sign-in page.
      if (error instanceof RequestError && error.code === "signed_out")
        queryClient.setQueryData(["me"], null);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, error) =>
        count < 2 && (!(error instanceof RequestError) || error.status === 0 || error.status >= 500),
    },
  },
});

/** Shows the sign-in page and forgets everything the last person saw. */
export function forgetUser() {
  queryClient.setQueryData(["me"], null);
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
}
