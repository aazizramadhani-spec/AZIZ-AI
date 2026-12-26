import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
]);

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const backendUrl = process.env.AZIZ_BACKEND_URL?.trim().replace(/\/$/, "");
  if (!backendUrl) {
    return Response.json({ detail: "Backend belum dikonfigurasi. Isi AZIZ_BACKEND_URL di environment Vercel." }, { status: 503 });
  }

  let upstreamBase: URL;
  try {
    upstreamBase = new URL(backendUrl);
    if (upstreamBase.protocol !== "https:" && upstreamBase.protocol !== "http:") throw new Error("Invalid protocol");
  } catch {
    return Response.json({ detail: "URL backend tidak valid. Periksa AZIZ_BACKEND_URL." }, { status: 503 });
  }

  const { path } = await context.params;
  // Next strips the `/api` route segment from catch-all params. FastAPI's
  // application endpoints are mounted under `/api`, so restore it here.
  // Keep the standalone health endpoint at `/health` for deployment checks.
  const encodedPath = path.map(encodeURIComponent).join("/");
  const backendPath = path[0] === "health" ? `/health/${path.slice(1).map(encodeURIComponent).join("/")}`.replace(/\/$/, "") : `/api/${encodedPath}`;
  const upstreamUrl = new URL(backendPath, upstreamBase);
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  for (const name of ["accept", "content-type", "cookie", "authorization", "range"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
      signal: request.signal,
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, name) => {
      if (name.toLowerCase() !== "set-cookie" && !HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
        responseHeaders.set(name, value);
      }
    });

    // Preserve separate session/state cookies when relaying OAuth responses.
    const cookieHeaders = upstream.headers as Headers & { getSetCookie?: () => string[] };
    for (const cookie of cookieHeaders.getSetCookie?.() ?? []) {
      responseHeaders.append("set-cookie", cookie);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return Response.json({ detail: "Backend AZIZ AI tidak dapat dijangkau. Pastikan FastAPI dan Cloudflare Tunnel aktif." }, { status: 502 });
  }
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
