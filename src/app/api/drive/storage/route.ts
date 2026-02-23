import { NextResponse } from "next/server";
import { getAccessTokenOrResponse, asErrorResponse } from "@/lib/api";
import { getStorageQuota } from "@/lib/drive";
import { isDriveSpaceLow } from "@/lib/storage";

export async function GET() {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

    const quota = await getStorageQuota(tokenResult.accessToken);

    return NextResponse.json({
      ...quota,
      isLowSpace: isDriveSpaceLow(quota.free),
    });
  } catch (error) {
    return asErrorResponse(error, "Unable to fetch Drive storage quota.");
  }
}
