export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("WebSocket upgrade required", { status: 426 });
      }
      const id = env.GAME_ROOM.idFromName("slime-realm-main");
      return env.GAME_ROOM.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

export class GameRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const id = crypto.randomUUID();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      id,
      player: { x: 35000, y: 35000, n: "Held", c: "#888888", lv: 1, r: 0, ua: 0 },
    });
    server.send(JSON.stringify({ type: "welcome", id }));
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > 2000) return;
    let data;
    try { data = JSON.parse(message); } catch { return; }
    const attachment = ws.deserializeAttachment() || {};
    if (!attachment.id) return;

    if (data.type === "state" && data.player && typeof data.player === "object") {
      const p = data.player;
      const color = typeof p.c === "string" && /^#[0-9a-f]{6}$/i.test(p.c) ? p.c : "#888888";
      attachment.player = {
        x: clamp(p.x, 0, 70000),
        y: clamp(p.y, 0, 70000),
        n: cleanText(p.n, 14) || "Held",
        c: color,
        lv: clamp(p.lv, 1, 9999),
        r: clamp(p.r, 0, 30),
        ua: clamp(p.ua, 0, 209),
      };
      ws.serializeAttachment(attachment);
      this.broadcast();
      return;
    }

    if (data.type === "chat") {
      const text = cleanText(data.text, 120);
      if (!text) return;
      const player = attachment.player || {};
      const packet = JSON.stringify({
        type: "chat",
        id: attachment.id,
        name: cleanText(player.n, 14) || "Spieler",
        text,
      });
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.send(packet); } catch {}
      }
    }
  }

  webSocketClose() { this.broadcast(); }
  webSocketError() { this.broadcast(); }

  broadcast() {
    const sockets = this.ctx.getWebSockets();
    const players = [];
    for (const socket of sockets) {
      const a = socket.deserializeAttachment();
      if (a && a.id) players.push({ id: a.id, ...(a.player || {}) });
    }
    const packet = JSON.stringify({ type: "snapshot", players });
    for (const socket of sockets) {
      try { socket.send(packet); } catch {}
    }
  }
}

function clamp(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
}

function cleanText(value, max) {
  return String(value || "").replace(/[<>\u0000-\u001f]/g, "").slice(0, max);
}
