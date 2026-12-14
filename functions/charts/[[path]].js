const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const CONTENT_TYPES = {
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const path = context.params.path?.join("/");
  const ext = path ? Object.keys(CONTENT_TYPES).find((e) => path.endsWith(e)) : null;

  if (!ext) {
    return new Response("Not found", { status: 404, headers: CORS_HEADERS });
  }

  const object = await context.env.PINGMON_R2.get(`charts/${path}`);
  if (!object) {
    return new Response("File not found", { status: 404, headers: CORS_HEADERS });
  }

  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", CONTENT_TYPES[ext]);
  headers.set("Cache-Control", "public, max-age=300");

  return new Response(object.body, { headers });
}