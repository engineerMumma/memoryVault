import { NextResponse } from "next/server";
import { asErrorResponse, getAccessTokenOrResponse } from "@/lib/api";
import { ensureAppFolder, listEncryptedVideos } from "@/lib/drive";

export async function GET() {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

    const folderId = await ensureAppFolder(tokenResult.accessToken);
    const videos = await listEncryptedVideos(tokenResult.accessToken, folderId);
    return NextResponse.json({ videos });
  } catch (error) {
    return asErrorResponse(error, "Failed to list encrypted videos.");
  }
}
