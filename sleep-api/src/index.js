export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/ping") {
      const { event } = await req.json();
      console.log(`[watch] ${event} @ ${new Date().toISOString()}`);
      return Response.json({ ok: true });
    }
    return new Response("not found", { status: 404 });
  },
};
