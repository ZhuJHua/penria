import { endpoint } from "@/server/endpoint";
import { getHost } from "@/server/runtime";

export const GET = endpoint(async () => {
  const snapshot = await (await getHost()).health();
  return Response.json(snapshot, {
    status: snapshot.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
});
