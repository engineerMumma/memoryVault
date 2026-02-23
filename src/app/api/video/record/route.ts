import { NextResponse } from "next/server";
import { getAccessTokenOrResponse } from "@/lib/api";

export async function POST(request: Request) {
  const tokenResult = await getAccessTokenOrResponse();
  if (tokenResult instanceof NextResponse) {
    return tokenResult;
  }

  const body = await request.json();
  const action = body.action === "start" ? "start" : "stop";

  return NextResponse.json({
    ok: true,
    action,
    recordedAt: new Date().toISOString(),
  });
}
