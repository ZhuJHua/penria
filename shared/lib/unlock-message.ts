export function unlockMessage(response: Response, messages: DOMStringMap) {
  if (response.status === 503)
    return messages.busy!.replace("{seconds}", response.headers.get("Retry-After") ?? "5");
  return response.status === 429 ? messages.wait! : messages.error!;
}
