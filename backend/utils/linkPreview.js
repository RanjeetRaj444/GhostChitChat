import ogs from "open-graph-scraper";
import dns from "node:dns/promises";
import net from "node:net";

// Blocks SSRF attempts: reject URLs that aren't plain http(s), and reject
// hostnames that resolve to private/loopback/link-local IP ranges.
const isPrivateIp = (ip) => {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
    return false;
  }
  // Conservative: treat all IPv6 as potentially unsafe/unsupported.
  return ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd");
};

export const isSafeUrl = async (urlString) => {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return false;

  try {
    const { address } = await dns.lookup(parsed.hostname);
    if (isPrivateIp(address)) return false;
  } catch {
    return false;
  }
  return true;
};

export const extractFirstUrl = (text) => {
  const match = text?.match(/https?:\/\/[^\s]+/);
  return match ? match[0] : null;
};

export const fetchLinkPreview = async (urlString) => {
  const safe = await isSafeUrl(urlString);
  if (!safe) {
    throw new Error("URL is not allowed");
  }

  const { result } = await ogs({
    url: urlString,
    timeout: 5000,
    fetchOptions: { headers: { "user-agent": "Mozilla/5.0 (compatible; GhostChitChatBot/1.0)" } },
  });

  if (!result.success) {
    throw new Error("Could not fetch preview");
  }

  return {
    url: urlString,
    title: result.ogTitle || result.twitterTitle || null,
    description: result.ogDescription || result.twitterDescription || null,
    image:
      result.ogImage?.[0]?.url || result.twitterImage?.[0]?.url || null,
    siteName: result.ogSiteName || new URL(urlString).hostname,
  };
};
