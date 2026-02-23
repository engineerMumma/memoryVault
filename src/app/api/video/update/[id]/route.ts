import { NextResponse } from "next/server";
import { asErrorResponse, getAccessTokenOrResponse } from "@/lib/api";
import { updateEncryptedVideo } from "@/lib/drive";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

    const { id } = await params;
    const formData = await request.formData();
    const encryptedFile = formData.get("encryptedFile");
    const fileName = String(formData.get("fileName") ?? "memory.enc");
    const durationSeconds = String(formData.get("durationSeconds") ?? "0");
    const iv = String(formData.get("iv") ?? "");
    const salt = String(formData.get("salt") ?? "");
    const algoVersion = String(formData.get("algoVersion") ?? "");
    const originalMimeType = String(formData.get("originalMimeType") ?? "");

    if (!(encryptedFile instanceof File)) {
      return NextResponse.json({ error: "Encrypted file is required." }, { status: 400 });
    }

    const encryptedBytes = new Uint8Array(await encryptedFile.arrayBuffer());

    await updateEncryptedVideo({
      accessToken: tokenResult.accessToken,
      fileId: id,
      fileName,
      data: encryptedBytes,
      appProperties: {
        durationSeconds,
        iv,
        salt,
        algoVersion,
        originalMimeType,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return asErrorResponse(error, "Failed to update encrypted video.");
  }
}
