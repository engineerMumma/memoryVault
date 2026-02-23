import { NextResponse } from "next/server";
import { asErrorResponse, getAccessTokenOrResponse } from "@/lib/api";
import { downloadDriveFile } from "@/lib/drive";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

    const { id } = await params;
    const fileBuffer = await downloadDriveFile(tokenResult.accessToken, id);

    return new NextResponse(new Uint8Array(fileBuffer), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${id}.enc"`,
      },
    });
  } catch (error) {
    return asErrorResponse(error, "Failed to download encrypted video.");
  }
}
