import express from "express";
import { auth } from "../middleware/auth.js";
import { fetchLinkPreview } from "../utils/linkPreview.js";

const router = express.Router();

const cache = new Map(); // url -> { data, expiresAt }
const CACHE_TTL_MS = 60 * 60 * 1000;

router.post("/", auth, async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) {
      return res.status(400).json({ message: "URL is required" });
    }

    const cached = cache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.data);
    }

    const preview = await fetchLinkPreview(url);
    cache.set(url, { data: preview, expiresAt: Date.now() + CACHE_TTL_MS });

    res.json(preview);
  } catch (error) {
    res.status(422).json({ message: "Could not generate a preview for this link" });
  }
});

export default router;
