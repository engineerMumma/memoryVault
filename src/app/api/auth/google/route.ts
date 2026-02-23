import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const redirectUrl = new URL("/api/auth/signin/google", request.url);
  return NextResponse.redirect(redirectUrl);
}
