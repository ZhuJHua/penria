export interface UnlockMessages {
  busy: string;
  wait: string;
  error: string;
}

export function unlockMessage(response: Response, messages: UnlockMessages): string {
  if (response.status === 503) {
    return messages.busy.replace("{seconds}", response.headers.get("Retry-After") ?? "5");
  }
  return response.status === 429 ? messages.wait : messages.error;
}
