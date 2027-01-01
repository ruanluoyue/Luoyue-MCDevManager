import { readFile } from "node:fs/promises";
import { getSessionToken, json, unauthorized } from "../../_lib";
import { getSelfTestDownloadInfo } from "../../../selftest/_engine";
import {
  uploadToNetEaseFilePicker,
  type NetEaseFileType,
} from "../_filepicker";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export async function POST(request: Request) {
  const token = getSessionToken(request);
  if (!token) return unauthorized();

  const contentType = (request.headers.get("content-type") || "").toLowerCase();

  try {
    // Mode 1: Direct server-side upload of a completed SelfTest build artifact (zero client re-upload!)
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as {
        buildId?: string;
        fileType?: string;
      };
      const buildId = String(body.buildId || "").trim();
      if (!buildId) {
        return json({ ok: false, error: "缺少 buildId 参数" }, { status: 400 });
      }
      const downloadInfo = getSelfTestDownloadInfo(buildId);
      if (!downloadInfo) {
        return json(
          { ok: false, error: "未找到对应的自测打包产物（可能已过期，请重新打包）" },
          { status: 404 },
        );
      }

      const bytes = await readFile(downloadInfo.outputPath);
      const uploaded = await uploadToNetEaseFilePicker({
        sessionToken: token,
        fileType: "zip_package",
        secure: true,
        bytes,
        fileName: downloadInfo.outputName,
        mimeType: "application/zip",
      });

      return json({ ok: true, file: uploaded });
    }

    // Mode 2: Multipart FormData upload from browser (PE zip, channel/cover/proof image, promo video)
    const formData = await request.formData();
    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return json({ ok: false, error: "未接收到上传文件" }, { status: 400 });
    }

    const requestedType = String(formData.get("fileType") || "").trim().toLowerCase();
    const nameLower = fileEntry.name.toLowerCase();

    let fileType: NetEaseFileType = "zip_package";
    if (requestedType === "video" || /\.(mp4|mov|webm)$/i.test(nameLower)) {
      fileType = "video";
    } else if (
      requestedType === "image" ||
      /\.(png|jpe?g|webp|gif)$/i.test(nameLower)
    ) {
      fileType = "image";
    }

    if (fileType === "image" && fileEntry.size > MAX_IMAGE_BYTES) {
      return json({ ok: false, error: "图片大小不能超过 10MB" }, { status: 400 });
    }
    if (fileType === "video" && fileEntry.size > MAX_VIDEO_BYTES) {
      return json({ ok: false, error: "视频大小不能超过 50MB" }, { status: 400 });
    }

    const secure = fileType === "zip_package";
    const defaultMime =
      fileType === "video"
        ? "video/mp4"
        : fileType === "image"
          ? nameLower.endsWith(".png")
            ? "image/png"
            : "image/jpeg"
          : "application/zip";

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const uploaded = await uploadToNetEaseFilePicker({
      sessionToken: token,
      fileType,
      secure,
      bytes,
      fileName:
        fileEntry.name ||
        (fileType === "video"
          ? "promo.mp4"
          : fileType === "image"
            ? "image.png"
            : "resource.zip"),
      mimeType: fileEntry.type || defaultMime,
    });

    return json({ ok: true, file: uploaded });
  } catch (error) {
    return json(
      { ok: false, error: error instanceof Error ? error.message : "上传至网易文件服务器失败" },
      { status: 502 },
    );
  }
}
