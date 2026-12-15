import { endpoint } from "../http/endpoint";
import { getHost } from "../http/runtime";

export default endpoint(async () => {
  const snapshot = await (await getHost()).health();
  return Response.json(snapshot, {
    status: snapshot.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
});
