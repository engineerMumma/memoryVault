import { NextResponse } from "next/server";
import { asErrorResponse, getAccessTokenOrResponse } from "@/lib/api";
import { deleteDriveFile } from "@/lib/drive";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

    const { id } = await params;
    await deleteDriveFile(tokenResult.accessToken, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return asErrorResponse(error, "Failed to delete video.");
  }
}
