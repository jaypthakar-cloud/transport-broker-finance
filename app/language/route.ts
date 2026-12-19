import { NextResponse } from "next/server";

const allowed = new Set(["en", "hi", "gu"]);

export async function POST(request: Request) {
  const form = await request.formData();
  const language = String(form.get("language") ?? "");
  const requestUrl = new URL(request.url);
  const referer = request.headers.get("referer");
  let destination = new URL("/finance", requestUrl);

  if (referer) {
    try {
      const candidate = new URL(referer);
      if (candidate.origin === requestUrl.origin) destination = candidate;
    } catch {}
  }

  const response = NextResponse.redirect(destination, 303);
  if (allowed.has(language)) {
    response.cookies.set("app_language", language, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: true,
      secure: requestUrl.protocol === "https:",
    });
  }
  return response;
}
