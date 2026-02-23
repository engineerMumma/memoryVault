import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ consented: false }, { status: 200 });
  }

  const cookieStore = await cookies();
  const signature = cookieStore.get("cpv_consent_signature")?.value;
  const timestamp = cookieStore.get("cpv_consent_timestamp")?.value;

  return NextResponse.json({
    consented: Boolean(signature && timestamp),
    signature,
    timestamp,
  });
}
