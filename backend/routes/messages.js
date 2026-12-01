import express from "express";
import Message from "../models/Message.js";
import { auth } from "../middleware/auth.js";
import upload from "../middleware/upload.js";
import mongoose from "mongoose";
import { deleteFromCloudinary } from "../utils/cloudinary.js";
import {
  getExpiresAtForPrivateChat,
  getExpiresAtForGroupChat,
} from "../utils/expiry.js";
import { extractMentions } from "../utils/mentions.js";

const router = express.Router();

// ... existing routes ...

// Delete message for everyone (only sender can do this)
router.delete("/:messageId/delete-for-everyone", auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Only sender can delete for everyone
    if (message.sender.toString() !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ message: "Only sender can delete for everyone" });
    }

    // Check if message is within 1 hour (like WhatsApp)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    if (message.createdAt < oneHourAgo) {
      return res.status(400).json({
        message: "Can only delete messages within 1 hour of sending",
      });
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

    res.json({ success: true, messageId, receiverId: message.receiver });
  } catch (error) {
    console.error("Delete message for everyone error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// ... inside clear chat ...
// Clear conversation history (delete for me only)
router.delete("/clear/:userId", auth, async (req, res) => {
  try {
    const { userId } = req.params;
    const { keepStarred } = req.query; // true/false
    const currentUserId = req.user._id;

    const query = {
      $or: [
        { sender: currentUserId, receiver: userId },
        { sender: userId, receiver: currentUserId },
      ],
      deletedFor: { $ne: currentUserId },
    };

    if (keepStarred === "true") {
      query.starredBy = { $ne: currentUserId };
    }

    // Update messages to add current user to deletedFor
    await Message.updateMany(query, {
      $push: { deletedFor: currentUserId },
    });

    // Clean up orphaned messages (deleted by both sender and receiver)
    // Find messages where both sender and receiver are in deletedFor
    // Only process messages that involved these two users
    const orphanedMessages = await Message.find({
      $or: [
        { sender: currentUserId, receiver: userId },
        { sender: userId, receiver: currentUserId },
      ],
      // We need to check if both sender and receiver are in deletedFor
      // But since we know the participants are currentUserId and userId,
      // we can check if deletedFor contains BOTH of them.
      deletedFor: { $all: [currentUserId, userId] },
    });

    // Delete media for orphaned messages and remove them from DB
    for (const msg of orphanedMessages) {
      if (msg.imageUrl) await deleteFromCloudinary(msg.imageUrl);
      if (msg.videoUrl) await deleteFromCloudinary(msg.videoUrl);
      if (msg.audioUrl) await deleteFromCloudinary(msg.audioUrl);
      if (msg.fileUrl) await deleteFromCloudinary(msg.fileUrl);

      await Message.findByIdAndDelete(msg._id);
    }

    res.json({
      success: true,
      message: "Chat cleared",
      count: orphanedMessages.length, // or orphaned count
    });
  } catch (error) {
    console.error("Clear chat error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send text message
router.post("/", auth, async (req, res) => {
  try {
    const { receiverId, content, replyToId } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: "Message cannot be empty" });
    }

    // Check for blocks
    const receiver = await mongoose.model("ChatUser").findById(receiverId);
    if (!receiver) return res.status(404).json({ message: "User not found" });

    if (receiver.blockedUsers.includes(req.user._id)) {
      return res.status(403).json({ message: "You are blocked by this user" });
    }
    if (req.user.blockedUsers.includes(receiverId)) {
      return res.status(403).json({ message: "You have blocked this user" });
    }

    const expiresAt = await getExpiresAtForPrivateChat(req.user._id, receiverId);
    const mentions = extractMentions(content, [req.user, receiver]);
    const message = new Message({
      sender: req.user._id,
      receiver: receiverId,
      content,
      messageType: "text",
      replyTo: replyToId || null,
      expiresAt,
      mentions,
    });

    await message.save();

    // Automatically add to contacts
    await mongoose.model("ChatUser").findByIdAndUpdate(req.user._id, {
      $addToSet: { contacts: receiverId },
    });
    await mongoose.model("ChatUser").findByIdAndUpdate(receiverId, {
      $addToSet: { contacts: req.user._id },
    });
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    await message.populate("mentions", "username");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select: "content sender messageType imageUrl",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    res.status(201).json(message);
  } catch (error) {
    console.error("Send message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send image message
router.post("/image", auth, upload.single("image"), async (req, res) => {
  try {
    const { receiverId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No image provided" });
    }

    const imageUrl = req.file.path;

    // Check for blocks
    const receiver = await mongoose.model("ChatUser").findById(receiverId);
    if (!receiver) return res.status(404).json({ message: "User not found" });

    if (receiver.blockedUsers.includes(req.user._id)) {
      return res.status(403).json({ message: "You are blocked by this user" });
    }
    if (req.user.blockedUsers.includes(receiverId)) {
      return res.status(403).json({ message: "You have blocked this user" });
    }

    const expiresAt = await getExpiresAtForPrivateChat(req.user._id, receiverId);
    const message = new Message({
      sender: req.user._id,
      receiver: receiverId,
      content: "",
      messageType: "image",
      imageUrl: imageUrl,
      replyTo: replyToId || null,
      expiresAt,
    });

    await message.save();

    // Automatically add to contacts
    await mongoose.model("ChatUser").findByIdAndUpdate(req.user._id, {
      $addToSet: { contacts: receiverId },
    });
    await mongoose.model("ChatUser").findByIdAndUpdate(receiverId, {
      $addToSet: { contacts: req.user._id },
    });
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    res.status(201).json(message);
  } catch (error) {
    console.error("Send image message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send video message
router.post("/video", auth, upload.single("video"), async (req, res) => {
  try {
    const { receiverId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No video provided" });
    }

    const videoUrl = req.file.path;

    // Check for blocks
    const receiver = await mongoose.model("ChatUser").findById(receiverId);
    if (!receiver) return res.status(404).json({ message: "User not found" });

    if (receiver.blockedUsers.includes(req.user._id)) {
      return res.status(403).json({ message: "You are blocked by this user" });
    }
    if (req.user.blockedUsers.includes(receiverId)) {
      return res.status(403).json({ message: "You have blocked this user" });
    }

    const expiresAt = await getExpiresAtForPrivateChat(req.user._id, receiverId);
    const message = new Message({
      sender: req.user._id,
      receiver: receiverId,
      content: "",
      messageType: "video",
      videoUrl: videoUrl,
      replyTo: replyToId || null,
      expiresAt,
    });

    await message.save();

    // Automatically add to contacts
    await mongoose.model("ChatUser").findByIdAndUpdate(req.user._id, {
      $addToSet: { contacts: receiverId },
    });
    await mongoose.model("ChatUser").findByIdAndUpdate(receiverId, {
      $addToSet: { contacts: req.user._id },
    });
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    res.status(201).json(message);
  } catch (error) {
    console.error("Send video message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send audio message
router.post("/audio", auth, upload.single("audio"), async (req, res) => {
  try {
    const { receiverId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No audio provided" });
    }

    const audioUrl = req.file.path;

    const receiver = await mongoose.model("ChatUser").findById(receiverId);
    if (!receiver) return res.status(404).json({ message: "User not found" });

    if (receiver.blockedUsers.includes(req.user._id)) {
      return res.status(403).json({ message: "You are blocked by this user" });
    }
    if (req.user.blockedUsers.includes(receiverId)) {
      return res.status(403).json({ message: "You have blocked this user" });
    }

    const expiresAt = await getExpiresAtForPrivateChat(req.user._id, receiverId);
    const message = new Message({
      sender: req.user._id,
      receiver: receiverId,
      content: "",
      messageType: "audio",
      audioUrl: audioUrl,
      replyTo: replyToId || null,
      expiresAt,
    });

    await message.save();

    await mongoose.model("ChatUser").findByIdAndUpdate(req.user._id, {
      $addToSet: { contacts: receiverId },
    });
    await mongoose.model("ChatUser").findByIdAndUpdate(receiverId, {
      $addToSet: { contacts: req.user._id },
    });
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    res.status(201).json(message);
  } catch (error) {
    console.error("Send audio message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Send file message
router.post("/file", auth, upload.single("file"), async (req, res) => {
  try {
    const { receiverId, replyToId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No file provided" });
    }

    const fileUrl = req.file.path;
    const fileName = req.file.originalname;

    const receiver = await mongoose.model("ChatUser").findById(receiverId);
    if (!receiver) return res.status(404).json({ message: "User not found" });

    if (receiver.blockedUsers.includes(req.user._id)) {
      return res.status(403).json({ message: "You are blocked by this user" });
    }
    if (req.user.blockedUsers.includes(receiverId)) {
      return res.status(403).json({ message: "You have blocked this user" });
    }

    const expiresAt = await getExpiresAtForPrivateChat(req.user._id, receiverId);
    const message = new Message({
      sender: req.user._id,
      receiver: receiverId,
      content: "",
      messageType: "file",
      fileUrl: fileUrl,
      fileName: fileName,
      replyTo: replyToId || null,
      expiresAt,
    });

    await message.save();

    await mongoose.model("ChatUser").findByIdAndUpdate(req.user._id, {
      $addToSet: { contacts: receiverId },
    });
    await mongoose.model("ChatUser").findByIdAndUpdate(receiverId, {
      $addToSet: { contacts: req.user._id },
    });
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    if (replyToId) {
      await message.populate({
        path: "replyTo",
        select:
          "content sender messageType imageUrl videoUrl audioUrl fileUrl fileName",
        populate: { path: "sender", select: "username avatar" },
      });
    }

    res.status(201).json(message);
  } catch (error) {
    console.error("Send file message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get all conversations
router.get("/", auth, async (req, res) => {
  try {
    const conversations = await Message.getUserConversations(req.user._id);
    res.json(conversations);
  } catch (error) {
    console.error("Get conversations error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Search messages
router.get("/search", auth, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.json([]);

    const messages = await Message.searchMessages(req.user._id, q);
    res.json(messages);
  } catch (error) {
    console.error("Search messages error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get starred messages
router.get("/starred/all", auth, async (req, res) => {
  try {
    const messages = await Message.getStarredMessages(req.user._id);
    res.json(messages);
  } catch (error) {
    console.error("Get starred messages error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get messages for a conversation
router.get("/:userId", auth, async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user._id;
    const page = parseInt(req.query.page) || 0;
    const limit = parseInt(req.query.limit) || 50;
    const skip = page * limit;
    const messages = await Message.getConversation(
      currentUserId,
      userId,
      limit,
      skip,
    );

    // Always mark incoming messages as read in the DB (this is the reader's
    // own unread-count source of truth). Whether the SENDER gets to see
    // that it was read is handled separately below and over the socket —
    // disabling read receipts must never leave your own unread badge stuck.
    await Message.updateMany(
      { sender: userId, receiver: currentUserId, isRead: false },
      { isRead: true, readAt: Date.now() },
    );

    // Mask the read status of messages WE sent if the other participant
    // has disabled read receipts, so our UI never shows "Read" for them.
    const otherUser = await mongoose
      .model("ChatUser")
      .findById(userId)
      .select("readReceiptsEnabled");
    const maskReadStatus = otherUser?.readReceiptsEnabled === false;

    const result = messages.map((msg) => {
      if (
        maskReadStatus &&
        msg.sender?._id?.toString() === currentUserId.toString()
      ) {
        return { ...msg.toObject(), isRead: false, readAt: null };
      }
      return msg;
    });

    res.json(result.reverse());
  } catch (error) {
    console.error("Get conversation error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Mark messages as read
router.put("/read/:userId", auth, async (req, res) => {
  try {
    const { userId } = req.params;

    const result = await Message.updateMany(
      { sender: userId, receiver: req.user._id, isRead: false },
      { isRead: true, readAt: Date.now() },
    );

    res.json({ updated: result.modifiedCount });
  } catch (error) {
    console.error("Mark messages as read error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Add or toggle reaction to a message
router.post("/:messageId/react", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;

    if (!emoji) {
      return res.status(400).json({ message: "Emoji is required" });
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Check if user is part of the conversation
    const isParticipant =
      message.sender.toString() === req.user._id.toString() ||
      message.receiver.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({ message: "Not authorized" });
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
      // If same emoji (or we are moderating), remove reaction; otherwise update it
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
      // Add new reaction (only if not trying to moderate a non-existent reaction)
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
    console.error("React to message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Delete message for me
router.delete("/:messageId/delete-for-me", auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Check if user is part of the conversation
    const isParticipant =
      message.sender.toString() === req.user._id.toString() ||
      message.receiver.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({ message: "Not authorized" });
    }

    // Add user to deletedFor array if not already there
    if (!message.deletedFor.includes(req.user._id)) {
      message.deletedFor.push(req.user._id);
    }

    // Check for orphans (both participants deleted it)
    const senderDeleted = message.deletedFor.some(
      (id) => id.toString() === message.sender.toString(),
    );
    const receiverDeleted = message.deletedFor.some(
      (id) => id.toString() === message.receiver.toString(),
    );

    if (senderDeleted && receiverDeleted) {
      // Permanently delete
      if (message.imageUrl) await deleteFromCloudinary(message.imageUrl);
      if (message.videoUrl) await deleteFromCloudinary(message.videoUrl);
      if (message.audioUrl) await deleteFromCloudinary(message.audioUrl);
      if (message.fileUrl) await deleteFromCloudinary(message.fileUrl);

      await Message.findByIdAndDelete(messageId);
      return res.json({ success: true, messageId, deletedPermanently: true });
    }

    await message.save();

    res.json({ success: true, messageId });
  } catch (error) {
    console.error("Delete message for me error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Edit message (only sender, within time limit)
router.put("/:messageId/edit", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: "Content is required" });
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Only sender can edit
    if (message.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Only sender can edit message" });
    }

    // Can't edit image messages
    if (message.messageType === "image") {
      return res.status(400).json({ message: "Cannot edit image messages" });
    }

    // Check if message is within 15 minutes
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (message.createdAt < fifteenMinutesAgo) {
      return res.status(400).json({
        message: "Can only edit messages within 15 minutes of sending",
      });
    }

    const otherUser = await mongoose
      .model("ChatUser")
      .findById(message.receiver)
      .select("username");

    message.content = content.trim();
    message.isEdited = true;
    message.editedAt = new Date();
    message.mentions = extractMentions(message.content, [req.user, otherUser]);

    await message.save();
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");
    await message.populate("mentions", "username");

    res.json(message);
  } catch (error) {
    console.error("Edit message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Toggle star status of a message
router.post("/:messageId/star", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const currentUserId = req.user._id;

    const message = await Message.findById(messageId);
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
    console.error("Star message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Toggle pin status of a message
router.post("/:messageId/pin", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const message = await Message.findById(messageId);

    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    message.isPinned = !message.isPinned;
    message.pinnedAt = message.isPinned ? new Date() : null;

    await message.save();
    res.json(message);
  } catch (error) {
    console.error("Pin message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Forward a message to another user or into a group
router.post("/:messageId/forward", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { targetUserId, targetGroupId } = req.body;

    const originalMessage = await Message.findById(messageId);
    if (!originalMessage) {
      return res.status(404).json({ message: "Message not found" });
    }

    let forwardedMessage;

    if (targetGroupId) {
      const GroupMessage = (await import("../models/GroupMessage.js")).default;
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
      await forwardedMessage.save();
      await forwardedMessage.populate("sender", "username avatar");
    } else if (targetUserId) {
      const targetUser = await mongoose.model("ChatUser").findById(targetUserId);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }
      if (targetUser.blockedUsers.includes(req.user._id)) {
        return res.status(403).json({ message: "You are blocked by this user" });
      }
      if (req.user.blockedUsers.includes(targetUserId)) {
        return res.status(403).json({ message: "You have blocked this user" });
      }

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
      await forwardedMessage.save();
      await forwardedMessage.populate("sender", "username avatar");
      await forwardedMessage.populate("receiver", "username avatar");
    } else {
      return res.status(400).json({ message: "Invalid target" });
    }

    res.status(201).json(forwardedMessage);
  } catch (error) {
    console.error("Forward message error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
