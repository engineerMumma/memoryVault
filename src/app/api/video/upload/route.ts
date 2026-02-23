import { NextResponse } from "next/server";
import { asErrorResponse, getAccessTokenOrResponse } from "@/lib/api";
import { ensureAppFolder, uploadEncryptedVideo } from "@/lib/drive";

export async function POST(request: Request) {
  try {
    const tokenResult = await getAccessTokenOrResponse();
    if (tokenResult instanceof NextResponse) {
      return tokenResult;
    }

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

    if (!iv || !salt || !algoVersion) {
      return NextResponse.json({ error: "Encryption metadata is incomplete." }, { status: 400 });
    }

    const folderId = await ensureAppFolder(tokenResult.accessToken);
    const encryptedBytes = new Uint8Array(await encryptedFile.arrayBuffer());

    const fileId = await uploadEncryptedVideo({
      accessToken: tokenResult.accessToken,
      folderId,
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

    return NextResponse.json({ ok: true, fileId });
  } catch (error) {
    return asErrorResponse(error, "Encrypted video upload failed.");
  }
}
