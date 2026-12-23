import { CHAIR_GIFT_MP4_BASE64 } from "@/lib/lp/chair-gift-video";

/**
 * Serves the Gift v1 ad video for /lp/chair. The bytes live base64-encoded
 * in lib/lp/chair-gift-video.ts (the available GitHub push path is UTF-8
 * text only). The landing page uses preload="none", so this is fetched only
 * when a visitor presses play; the immutable cache header lets the CDN
 * serve repeat plays.
 */

let cached: Buffer | null = null;

function videoBytes(): Buffer {
  if (!cached) cached = Buffer.from(CHAIR_GIFT_MP4_BASE64, "base64");
  return cached;
}

export function GET(request: Request) {
  const bytes = videoBytes();
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };

  const range = request.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (match && (match[1] !== "" || match[2] !== "")) {
    let start: number;
    let end: number;
    if (match[1] === "") {
      // Suffix range: last N bytes.
      const suffix = Number(match[2]);
      start = Math.max(0, bytes.length - suffix);
      end = bytes.length - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === "" ? bytes.length - 1 : Math.min(Number(match[2]), bytes.length - 1);
    }
    if (start > end || start >= bytes.length) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${bytes.length}` },
      });
    }
    const slice = bytes.subarray(start, end + 1);
    return new Response(new Uint8Array(slice), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
        "Content-Length": String(slice.length),
      },
    });
  }

  return new Response(new Uint8Array(bytes), {
    headers: { ...headers, "Content-Length": String(bytes.length) },
  });
}
