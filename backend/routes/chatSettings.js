import express from "express";
import ChatSettings from "../models/ChatSettings.js";
import { auth } from "../middleware/auth.js";

const router = express.Router();

router.get("/private/:userId", auth, async (req, res) => {
  try {
    const key = ChatSettings.makePrivateKey(req.user._id, req.params.userId);
    const settings = await ChatSettings.findOne({ scope: "private", key });
    res.json({ disappearingDuration: settings?.disappearingDuration || "off" });
  } catch (error) {
    console.error("Get private chat settings error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.put("/private/:userId", auth, async (req, res) => {
  try {
    const { disappearingDuration } = req.body;
    if (!["off", "24h", "7d", "90d"].includes(disappearingDuration)) {
      return res.status(400).json({ message: "Invalid duration" });
    }

    const key = ChatSettings.makePrivateKey(req.user._id, req.params.userId);
    const settings = await ChatSettings.findOneAndUpdate(
      { scope: "private", key },
      { disappearingDuration },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    res.json({ disappearingDuration: settings.disappearingDuration });
  } catch (error) {
    console.error("Update private chat settings error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/group/:groupId", auth, async (req, res) => {
  try {
    const settings = await ChatSettings.findOne({
      scope: "group",
      key: req.params.groupId,
    });
    res.json({ disappearingDuration: settings?.disappearingDuration || "off" });
  } catch (error) {
    console.error("Get group chat settings error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.put("/group/:groupId", auth, async (req, res) => {
  try {
    const { disappearingDuration } = req.body;
    if (!["off", "24h", "7d", "90d"].includes(disappearingDuration)) {
      return res.status(400).json({ message: "Invalid duration" });
    }

    const settings = await ChatSettings.findOneAndUpdate(
      { scope: "group", key: req.params.groupId },
      { disappearingDuration },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    res.json({ disappearingDuration: settings.disappearingDuration });
  } catch (error) {
    console.error("Update group chat settings error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
