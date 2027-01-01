import { asRecord, extractData, mcDevGet, readString } from "../_lib";
import {
  extractFilePickerBody,
  parseUploadUrlFromBody,
  resolveNetEaseUploadUrl,
} from "../../../../lib/mcdev-release-payload";
import type { UploadedNetEaseFile } from "../../../../lib/mcdev-release-types";

export type NetEaseFileType = "zip_package" | "image" | "video";

const ALLOWED_ASSET_HOST_SUFFIXES = [
  ".netease.com",
  ".163.com",
  ".127.net",
  ".126.net",
  ".163yun.com",
];

export function isAllowedNetEaseAssetUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_ASSET_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

function inferMimeAndExt(
  contentType: string,
  fallbackFileName: string,
  expectedKind: NetEaseFileType,
): { mimeType: string; fileName: string } {
  const ct = String(contentType || "").split(";")[0].trim().toLowerCase();
  const baseName = String(fallbackFileName || "").trim() ||
    (expectedKind === "zip_package"
      ? "resource.zip"
      : expectedKind === "video"
        ? "promo.mp4"
        : "image.png");

  if (expectedKind === "zip_package") {
    return {
      mimeType: ct && ct !== "application/octet-stream" ? ct : "application/zip",
      fileName: baseName.toLowerCase().endsWith(".zip") ? baseName : `${baseName}.zip`,
    };
  }

  if (expectedKind === "video") {
    const ext = ct.includes("webm") ? ".webm" : ct.includes("quicktime") ? ".mov" : ".mp4";
    const hasExt = /\.(mp4|mov|webm)$/i.test(baseName);
    return {
      mimeType: ct.startsWith("video/") ? ct : "video/mp4",
      fileName: hasExt ? baseName : `${baseName}${ext}`,
    };
  }

  // Image
  let ext = ".png";
  let mime = "image/png";
  if (ct === "image/jpeg" || ct === "image/jpg") {
    ext = ".jpg";
    mime = "image/jpeg";
  } else if (ct === "image/webp") {
    ext = ".webp";
    mime = "image/webp";
  } else if (ct === "image/gif") {
    ext = ".gif";
    mime = "image/gif";
  } else if (ct === "image/png") {
    ext = ".png";
    mime = "image/png";
  } else if (/\.(jpe?g)$/i.test(baseName)) {
    ext = ".jpg";
    mime = "image/jpeg";
  } else if (/\.webp$/i.test(baseName)) {
    ext = ".webp";
    mime = "image/webp";
  }
  const hasImgExt = /\.(png|jpe?g|webp|gif)$/i.test(baseName);
  return {
    mimeType: mime,
    fileName: hasImgExt ? baseName : `${baseName}${ext}`,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function downloadNetEaseAsset(params: {
  url: string;
  expectedKind: NetEaseFileType;
  fallbackFileName: string;
  timeoutMs?: number;
  retries?: number;
}): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string }> {
  if (!isAllowedNetEaseAssetUrl(params.url)) {
    throw new Error(`不允许下载非网易域名资源：${params.url}`);
  }

  const maxAttempts = Math.max(1, (params.retries ?? 2) + 1);
  const timeoutMs = params.timeoutMs ?? (params.expectedKind === "image" ? 25_000 : 90_000);
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(params.url, {
        method: "GET",
        cache: "no-store",
        headers: {
          Referer: "https://mcdev.webapp.163.com/",
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const err = new Error(`下载源资源失败 (HTTP ${res.status})：${params.fallbackFileName}`);
        if (!retryable || attempt + 1 >= maxAttempts) throw err;
        lastError = err;
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength === 0) {
          throw new Error(`下载的源资源为空文件：${params.fallbackFileName}`);
        }
        const contentType = res.headers.get("content-type") || "";
        const { mimeType, fileName } = inferMimeAndExt(
          contentType,
          params.fallbackFileName,
          params.expectedKind,
        );
        return { bytes: buf, fileName, mimeType };
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("下载源资源失败");
      if (attempt + 1 >= maxAttempts) throw lastError;
    } finally {
      clearTimeout(timer);
    }

    await sleep(400 * (attempt + 1));
  }

  throw lastError || new Error(`下载源资源失败：${params.fallbackFileName}`);
}

export async function uploadToNetEaseFilePicker(params: {
  sessionToken: string;
  fileType: NetEaseFileType;
  secure: boolean;
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  retries?: number;
}): Promise<UploadedNetEaseFile> {
  const maxAttempts = Math.max(1, (params.retries ?? 1) + 1);
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const tokenRes = await mcDevGet(params.sessionToken, "filepicker/file_token", {
        file_type: params.fileType,
        secure: params.secure ? "true" : "false",
      });

      if (!tokenRes.ok) {
        throw new Error(tokenRes.error || "获取网易文件上传凭证失败，请确认登录状态");
      }

      const tokenData = asRecord(extractData(tokenRes.data));
      const uploadToken = readString(tokenData, ["token", "file_token"]);
      if (!uploadToken) {
        throw new Error("网易接口未返回有效的上传凭证 token");
      }

      // CRITICAL: NetEase routes zip_package to pfp.ps.netease.com and image/video to fp.ps.netease.com.
      // The authoritative upload URL is signed inside the Base64 policy of `uploadToken`.
      const fallbackUrl = readString(tokenData, ["upload_url", "url"]);
      const uploadUrl = resolveNetEaseUploadUrl(uploadToken, fallbackUrl);

      const form = new FormData();
      form.append("Authorization", uploadToken);
      const copy = new Uint8Array(params.bytes.byteLength);
      copy.set(params.bytes);
      const blob = new Blob([copy], {
        type: params.mimeType || "application/octet-stream",
      });
      form.append("fpfile", blob, params.fileName);

      const uploadTimeoutMs = params.fileType === "image" ? 45_000 : 120_000;
      const uploadController = new AbortController();
      const uploadTimer = setTimeout(() => uploadController.abort(), uploadTimeoutMs);
      let uploadResponse: Response;
      let rawBody: string;
      try {
        uploadResponse = await fetch(uploadUrl, {
          method: "POST",
          body: form,
          headers: {
            Origin: "https://mcdev.webapp.163.com",
            Referer: "https://mcdev.webapp.163.com/",
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
          },
          signal: uploadController.signal,
        });
        rawBody = await uploadResponse.text();
      } finally {
        clearTimeout(uploadTimer);
      }
      if (!uploadResponse.ok) {
        console.error(
          "[mcdev release upload]",
          JSON.stringify({
            fileType: params.fileType,
            secure: params.secure,
            uploadHost: (() => {
              try {
                return new URL(uploadUrl).host;
              } catch {
                return "invalid";
              }
            })(),
            status: uploadResponse.status,
            body: rawBody.slice(0, 200),
          }),
        );
        const retryable = uploadResponse.status === 429 || uploadResponse.status >= 500;
        const err = new Error(
          `网易文件服务器上传失败 (${uploadResponse.status})：${rawBody.slice(0, 180)}`,
        );
        if (!retryable || attempt + 1 >= maxAttempts) throw err;
        lastError = err;
        await sleep(500 * (attempt + 1));
        continue;
      }

      const cleanBody = extractFilePickerBody(rawBody);
      const sign =
        uploadResponse.headers.get("x-ntes-signature") ||
        uploadResponse.headers.get("X-Ntes-Signature") ||
        "";
      const url = parseUploadUrlFromBody(cleanBody);
      if (!sign) {
        throw new Error(`网易文件服务器未返回签名 (x-ntes-signature)：${cleanBody.slice(0, 180)}`);
      }
      if (!url && !cleanBody.startsWith("{")) {
        throw new Error(`网易文件服务器返回异常：${cleanBody.slice(0, 180)}`);
      }

      return {
        fileInfo: {
          body: cleanBody,
          file_type: params.fileType,
          sign,
        },
        url,
        fileName: params.fileName,
        size: params.bytes.byteLength,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("上传至网易文件服务器失败");
      if (attempt + 1 >= maxAttempts) throw lastError;
      await sleep(500 * (attempt + 1));
    }
  }

  throw lastError || new Error("上传至网易文件服务器失败");
}
