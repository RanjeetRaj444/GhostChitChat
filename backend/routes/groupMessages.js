import express from "express";
import GroupMessage from "../models/GroupMessage.js";
import Group from "../models/Group.js";
import { auth } from "../middleware/auth.js";
import upload from "../middleware/upload.js";
import { deleteFromCloudinary } from "../utils/cloudinary.js";
import {
  getExpiresAtForGroupChat,
  getExpiresAtForPrivateChat,
} from "../utils/expiry.js";
import { extractMentions } from "../utils/mentions.js";
import User from "../models/User.js";

const router = express.Router();
// ... (keep routes until delete-for-everyone)

// Delete group message for everyone (only sender or admin can do this)
router.delete("/:messageId/delete-for-everyone", auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await GroupMessage.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    const group = await Group.findById(message.group);
    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );
    const isSender = message.sender.toString() === req.user._id.toString();

    if (!isSender && !isAdmin) {
      return res
        .status(403)
        .json({ message: "Only sender or admin can delete for everyone" });
    }

    // Check if message is within 1 hour (for non-admins)
    if (!isAdmin) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      if (message.createdAt < oneHourAgo) {
        return res.status(400).json({
          message: "Can only delete messages within 1 hour of sending",
        });
      }
    }

    // Delete media from Cloudinary if exists
    if (message.imageUrl) await deleteFromCloudinary(message.imageUrl);
    if (message.videoUrl) await deleteFromCloudinary(message.videoUrl);
    if (message.audioUrl) await deleteFromCloudinary(message.audioUrl);
    if (message.fileUrl) await deleteFromCloudinary(message.fileUrl);

    message.deletedForEveryone = true;
    message.deletedAt = new Date();
    message.content = "";
    message.imageUrl = null;
    message.videoUrl = null;
    message.audioUrl = null;
    message.fileUrl = null;
    message.fileName = null;

    await message.save();

    res.json({ success: true, messageId, groupId: message.group });
  } catch (error) {
    console.error("Delete group message for everyone error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send text message to group
router.post("/", auth, async (req, res) => {
  try {
    const { groupId, content, replyToId } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: "Message cannot be empty" });
    }

    // Verify user is a member of the group
    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const expiresAt = await getExpiresAtForGroupChat(groupId);
    const members = await User.find({ _id: { $in: group.members } }).select(
      "username",
    );
    const mentions = extractMentions(content, members);
    const message = new GroupMessage({
      group: groupId,
      sender: req.user._id,
      content: content.trim(),
      messageType: "text",
      replyTo: replyToId || null,
      readBy: [{ user: req.user._id, readAt: new Date() }],
      expiresAt,
      mentions,
    });

    await message.save();
    await message.populate("sender", "username avatar");
    await message.populate("mentions", "username");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select: "content sender messageType imageUrl videoUrl",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    // Update group's last activity
    group.lastActivity = new Date();
    await group.save();

    res.status(201).json(message);
  } catch (error) {
    console.error("Send group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send image message to group
router.post("/image", auth, upload.single("image"), async (req, res) => {
  try {
    const { groupId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No image provided" });
    }

    // Verify user is a member of the group
    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const imageUrl = req.file.path;

    const expiresAt = await getExpiresAtForGroupChat(groupId);
    const message = new GroupMessage({
      group: groupId,
      sender: req.user._id,
      content: "",
      messageType: "image",
      imageUrl: imageUrl,
      replyTo: replyToId || null,
      readBy: [{ user: req.user._id, readAt: new Date() }],
      expiresAt,
    });

    await message.save();
    await message.populate("sender", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    // Update group's last activity
    group.lastActivity = new Date();
    await group.save();

    res.status(201).json(message);
  } catch (error) {
    console.error("Send group image message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send video message to group
router.post("/video", auth, upload.single("video"), async (req, res) => {
  try {
    const { groupId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No video provided" });
    }

    // Verify user is a member of the group
    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const videoUrl = req.file.path;

    const expiresAt = await getExpiresAtForGroupChat(groupId);
    const message = new GroupMessage({
      group: groupId,
      sender: req.user._id,
      content: "",
      messageType: "video",
      videoUrl: videoUrl,
      replyTo: replyToId || null,
      readBy: [{ user: req.user._id, readAt: new Date() }],
      expiresAt,
    });

    await message.save();
    await message.populate("sender", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    // Update group's last activity
    group.lastActivity = new Date();
    await group.save();

    res.status(201).json(message);
  } catch (error) {
    console.error("Send group video message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send audio message to group
router.post("/audio", auth, upload.single("audio"), async (req, res) => {
  try {
    const { groupId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No audio provided" });
    }

    const group = await Group.findById(groupId);
    if (!group) return res.status(404).json({ message: "Group not found" });

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );
    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const audioUrl = req.file.path;

    const expiresAt = await getExpiresAtForGroupChat(groupId);
    const message = new GroupMessage({
      group: groupId,
      sender: req.user._id,
      content: "",
      messageType: "audio",
      audioUrl: audioUrl,
      replyTo: replyToId || null,
      readBy: [{ user: req.user._id, readAt: new Date() }],
      expiresAt,
    });

    await message.save();
    await message.populate("sender", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    group.lastActivity = new Date();
    await group.save();

    res.status(201).json(message);
  } catch (error) {
    console.error("Send group audio message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send file message to group
router.post("/file", auth, upload.single("file"), async (req, res) => {
  try {
    const { groupId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No file provided" });
    }

    const group = await Group.findById(groupId);
    if (!group) return res.status(404).json({ message: "Group not found" });

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );
    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const fileUrl = req.file.path;
    const fileName = req.file.originalname;

    const expiresAt = await getExpiresAtForGroupChat(groupId);
    const message = new GroupMessage({
      group: groupId,
      sender: req.user._id,
      content: "",
      messageType: "file",
      fileUrl: fileUrl,
      fileName: fileName,
      replyTo: replyToId || null,
      readBy: [{ user: req.user._id, readAt: new Date() }],
      expiresAt,
    });

    await message.save();
    await message.populate("sender", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    group.lastActivity = new Date();
    await group.save();

    res.status(201).json(message);
  } catch (error) {
    console.error("Send group file message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get messages for a group
router.get("/:groupId", auth, async (req, res) => {
  try {
    const { groupId } = req.params;
    const page = parseInt(req.query.page) || 0;
    const limit = parseInt(req.query.limit) || 50;
    const skip = page * limit;

    // Verify user is a member
    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const messages = await GroupMessage.getGroupMessages(
      groupId,
      req.user._id,
      limit,
      skip,
    );

    // Mark messages as read
    await GroupMessage.markAsRead(groupId, req.user._id);

    res.json(messages.reverse());
  } catch (error) {
    console.error("Get group messages error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Search group messages
router.get("/search/:groupId", auth, async (req, res) => {
  try {
    const { groupId } = req.params;
    const { q } = req.query;

    if (!q) return res.json([]);

    // Verify membership
    const group = await Group.findById(groupId);
    if (!group || !group.members.includes(req.user._id)) {
      return res.status(403).json({ message: "Not authorized" });
    }

    const messages = await GroupMessage.searchGroupMessages(
      groupId,
      req.user._id,
      q,
    );
    res.json(messages);
  } catch (error) {
    console.error("Search group messages error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get all starred messages from groups
router.get("/starred/all", auth, async (req, res) => {
  try {
    const messages = await GroupMessage.getStarredMessages(req.user._id);
    res.json(messages);
  } catch (error) {
    console.error("Get starred group messages error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Mark group messages as read
router.put("/read/:groupId", auth, async (req, res) => {
  try {
    const { groupId } = req.params;

    const result = await GroupMessage.markAsRead(groupId, req.user._id);

    res.json({ updated: result.modifiedCount });
  } catch (error) {
    console.error("Mark group messages as read error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Add or toggle reaction to a group message
router.post("/:messageId/react", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;

    if (!emoji) {
      return res.status(400).json({ message: "Emoji is required" });
    }

    const message = await GroupMessage.findById(messageId).populate("group");
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Check if user is a member of the group
    const group = await Group.findById(message.group);
    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    const { targetUserId } = req.body;

    // Find existing reaction
    // If targetUserId is provided and the requester is the message sender, they can remove that user's reaction
    const canModerate = message.sender.toString() === req.user._id.toString();
    const findUserId =
      targetUserId && canModerate ? targetUserId : req.user._id.toString();

    const existingReactionIndex = message.reactions.findIndex(
      (r) => r.user.toString() === findUserId,
    );

    if (existingReactionIndex > -1) {
      if (
        message.reactions[existingReactionIndex].emoji === emoji ||
        (targetUserId && canModerate)
      ) {
        message.reactions.splice(existingReactionIndex, 1);
      } else {
        message.reactions[existingReactionIndex].emoji = emoji;
        message.reactions[existingReactionIndex].createdAt = new Date();
      }
    } else if (!targetUserId) {
      message.reactions.push({
        user: req.user._id,
        emoji,
        createdAt: new Date(),
      });
    }

    await message.save();
    await message.populate("reactions.user", "username avatar");

    res.json(message);
  } catch (error) {
    console.error("React to group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Delete group message for me
router.delete("/:messageId/delete-for-me", auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await GroupMessage.findById(messageId).populate("group");
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Check if user is a member of the group
    // Note: message.group is now populated properly
    if (!message.group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const group = message.group;
    const isMember = group.members.some(
      (m) => m.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    if (!message.deletedFor.includes(req.user._id)) {
      message.deletedFor.push(req.user._id);
    }

    // Check for orphans (all current members have deleted it)
    let allMembersDeleted = true;
    for (const memberId of group.members) {
      if (
        !message.deletedFor.some((id) => id.toString() === memberId.toString())
      ) {
        allMembersDeleted = false;
        break;
      }
    }

    if (allMembersDeleted) {
      // Permanently delete
      if (message.imageUrl) await deleteFromCloudinary(message.imageUrl);
      if (message.videoUrl) await deleteFromCloudinary(message.videoUrl);
      if (message.audioUrl) await deleteFromCloudinary(message.audioUrl);
      if (message.fileUrl) await deleteFromCloudinary(message.fileUrl);

      await GroupMessage.findByIdAndDelete(messageId);
      return res.json({ success: true, messageId, deletedPermanently: true });
    }

    await message.save();

    res.json({ success: true, messageId });
  } catch (error) {
    console.error("Delete group message for me error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Edit group message
router.put("/:messageId/edit", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: "Content is required" });
    }

    const message = await GroupMessage.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    if (message.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Only sender can edit message" });
    }

    if (message.messageType === "image") {
      return res.status(400).json({ message: "Cannot edit image messages" });
    }

    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (message.createdAt < fifteenMinutesAgo) {
      return res.status(400).json({
        message: "Can only edit messages within 15 minutes of sending",
      });
    }

    const group = await Group.findById(message.group);
    const members = await User.find({
      _id: { $in: group?.members || [] },
    }).select("username");

    message.content = content.trim();
    message.isEdited = true;
    message.editedAt = new Date();
    message.mentions = extractMentions(message.content, members);

    await message.save();
    await message.populate("sender", "username avatar");
    await message.populate("mentions", "username");

    res.json(message);
  } catch (error) {
    console.error("Edit group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Clear group conversation history (delete for me only)
router.delete("/clear/:groupId", auth, async (req, res) => {
  try {
    const { groupId } = req.params;
    const { keepStarred } = req.query; // true/false
    const currentUserId = req.user._id;

    // Verify membership
    const group = await Group.findById(groupId);
    if (!group || !group.members.includes(currentUserId)) {
      return res.status(403).json({ message: "Not authorized" });
    }

    const query = { group: groupId, deletedFor: { $ne: currentUserId } };

    if (keepStarred === "true") {
      query.starredBy = { $ne: currentUserId };
    }

    const result = await GroupMessage.updateMany(query, {
      $push: { deletedFor: currentUserId },
    });

    res.json({
      success: true,
      message: "Group chat cleared",
      count: result.modifiedCount,
    });
  } catch (error) {
    console.error("Clear group chat error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Toggle star status of a group message
router.post("/:messageId/star", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const currentUserId = req.user._id;

    const message = await GroupMessage.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    const isStarred = message.starredBy.includes(currentUserId);

    if (isStarred) {
      message.starredBy = message.starredBy.filter(
        (id) => id.toString() !== currentUserId.toString(),
      );
    } else {
      message.starredBy.push(currentUserId);
    }

    await message.save();
    res.json({
      success: true,
      isStarred: message.starredBy.includes(currentUserId),
      starredBy: message.starredBy,
    });
  } catch (error) {
    console.error("Star group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Toggle pin status of a group message
router.post("/:messageId/pin", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const message = await GroupMessage.findById(messageId);

    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    message.isPinned = !message.isPinned;
    message.pinnedAt = message.isPinned ? new Date() : null;

    await message.save();
    res.json(message);
  } catch (error) {
    console.error("Pin group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Forward a group message to another group or user
router.post("/:messageId/forward", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { targetGroupId, targetUserId } = req.body;

    const originalMessage = await GroupMessage.findById(messageId);
    if (!originalMessage) {
      return res.status(404).json({ message: "Message not found" });
    }

    let forwardedMessage;

    if (targetGroupId) {
      const expiresAt = await getExpiresAtForGroupChat(targetGroupId);
      forwardedMessage = new GroupMessage({
        group: targetGroupId,
        sender: req.user._id,
        content: originalMessage.content,
        messageType: originalMessage.messageType,
        imageUrl: originalMessage.imageUrl,
        videoUrl: originalMessage.videoUrl,
        audioUrl: originalMessage.audioUrl,
        fileUrl: originalMessage.fileUrl,
        fileName: originalMessage.fileName,
        isForwarded: true,
        readBy: [{ user: req.user._id, readAt: new Date() }],
        expiresAt,
      });
    } else if (targetUserId) {
      const targetUser = await User.findById(targetUserId);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }
      if (targetUser.blockedUsers.includes(req.user._id)) {
        return res.status(403).json({ message: "You are blocked by this user" });
      }
      if (req.user.blockedUsers.includes(targetUserId)) {
        return res.status(403).json({ message: "You have blocked this user" });
      }

      // Forward from group to private chat
      const Message = (await import("../models/Message.js")).default;
      const expiresAt = await getExpiresAtForPrivateChat(req.user._id, targetUserId);
      forwardedMessage = new Message({
        sender: req.user._id,
        receiver: targetUserId,
        content: originalMessage.content,
        messageType: originalMessage.messageType,
        imageUrl: originalMessage.imageUrl,
        videoUrl: originalMessage.videoUrl,
        audioUrl: originalMessage.audioUrl,
        fileUrl: originalMessage.fileUrl,
        fileName: originalMessage.fileName,
        isForwarded: true,
        expiresAt,
      });
    }

    if (!forwardedMessage) {
      return res.status(400).json({ message: "Invalid target" });
    }

    await forwardedMessage.save();
    await forwardedMessage.populate("sender", "username avatar");

    res.status(201).json(forwardedMessage);
  } catch (error) {
    console.error("Forward group message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
