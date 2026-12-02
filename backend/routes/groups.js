import express from "express";
import Group from "../models/Group.js";
import GroupMessage from "../models/GroupMessage.js"; // Import GroupMessage
import { auth } from "../middleware/auth.js";
import { deleteFromCloudinary } from "../utils/cloudinary.js"; // Import
import { avatarUpload } from "../middleware/upload.js";

const router = express.Router();

// Pushes the updated group to every member currently connected to its
// socket room, so admin/member changes don't require a manual refresh.
const broadcastGroupUpdate = (req, group) => {
  req.app.get("io")?.to(`group:${group._id}`).emit("group_updated", group);
};

// ... existing routes ...

// Delete group (creator only)
router.delete("/:groupId", auth, async (req, res) => {
  try {
    const group = await Group.findById(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    if (group.createdBy.toString() !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ message: "Only the creator can delete the group" });
    }

    // 1. Find all messages in this group
    const messages = await GroupMessage.find({ group: group._id });

    // 2. Delete media for all messages
    for (const msg of messages) {
      if (msg.imageUrl) await deleteFromCloudinary(msg.imageUrl);
      if (msg.videoUrl) await deleteFromCloudinary(msg.videoUrl);
      if (msg.audioUrl) await deleteFromCloudinary(msg.audioUrl);
      if (msg.fileUrl) await deleteFromCloudinary(msg.fileUrl);
    }

    // 3. Delete all messages
    await GroupMessage.deleteMany({ group: group._id });

    // 4. Delete group avatar if it's not default
    if (group.avatar && !group.avatar.includes("ui-avatars.com")) {
      await deleteFromCloudinary(group.avatar);
    }

    // 5. Delete the group
    await Group.findByIdAndDelete(req.params.groupId);

    req.app.get("io")?.to(`group:${req.params.groupId}`).emit("group_deleted", {
      groupId: req.params.groupId,
    });
    res.json({ message: "Group deleted successfully" });
  } catch (error) {
    console.error("Delete group error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Create a new group
router.post("/", auth, async (req, res) => {
  try {
    const { name, description, memberIds } = req.body;

    if (!name || name.trim().length < 2) {
      return res
        .status(400)
        .json({ message: "Group name must be at least 2 characters" });
    }

    // Ensure creator is included in members
    const allMembers = [
      ...new Set([req.user._id.toString(), ...(memberIds || [])]),
    ];

    const group = new Group({
      name: name.trim(),
      description: description?.trim() || "",
      members: allMembers,
      admins: [req.user._id],
      createdBy: req.user._id,
    });

    await group.save();
    await group.populate("members", "username avatar isOnline");
    await group.populate("admins", "username avatar");
    await group.populate("createdBy", "username avatar");

    res.status(201).json(group);
  } catch (error) {
    console.error("Create group error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get user's groups
router.get("/", auth, async (req, res) => {
  try {
    const groups = await Group.getUserGroups(req.user._id);
    res.json(groups);
  } catch (error) {
    console.error("Get groups error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Get group details
router.get("/:groupId", auth, async (req, res) => {
  try {
    const group = await Group.getGroupWithMembers(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    // Check if user is a member
    const isMember = group.members.some(
      (m) => m._id.toString() === req.user._id.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Not a member of this group" });
    }

    res.json(group);
  } catch (error) {
    console.error("Get group error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Update group info (admin only)
router.put("/:groupId", auth, async (req, res) => {
  try {
    const { name, description } = req.body;
    const group = await Group.findById(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    // Check if user is admin
    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );

    if (!isAdmin) {
      return res.status(403).json({ message: "Only admins can update group" });
    }

    if (name) group.name = name.trim();
    if (description !== undefined) group.description = description.trim();

    await group.save();
    await group.populate("members", "username avatar isOnline");
    await group.populate("admins", "username avatar");

    broadcastGroupUpdate(req, group);
    res.json(group);
  } catch (error) {
    console.error("Update group error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

router.post(
  "/:groupId/avatar",
  auth,
  avatarUpload.single("avatar"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const group = await Group.findById(req.params.groupId);
      if (!group) {
        return res.status(404).json({ message: "Group not found" });
      }

      const isAdmin = group.admins.some(
        (a) => a.toString() === req.user._id.toString(),
      );
      if (!isAdmin) {
        return res
          .status(403)
          .json({ message: "Only admins can update the group avatar" });
      }

      if (group.avatar && !group.avatar.includes("ui-avatars.com")) {
        await deleteFromCloudinary(group.avatar);
      }
      group.avatar = req.file.path;
      await group.save();
      await group.populate("members", "username avatar isOnline");
      await group.populate("admins", "username avatar");

      broadcastGroupUpdate(req, group);
      res.json(group);
    } catch (error) {
      console.error("Upload group avatar error:", error);
      res.status(500).json({ message: "Server error" });
    }
  },
);

// Add members to group
router.post("/:groupId/members", auth, async (req, res) => {
  try {
    const { userIds } = req.body;
    const group = await Group.findById(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    // Check if user is admin
    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );

    if (!isAdmin) {
      return res.status(403).json({ message: "Only admins can add members" });
    }

    // Add new members
    const existingMembers = group.members.map((m) => m.toString());
    const newMembers = userIds.filter((id) => !existingMembers.includes(id));

    group.members.push(...newMembers);
    await group.save();
    await group.populate("members", "username avatar isOnline");

    broadcastGroupUpdate(req, group);
    res.json(group);
  } catch (error) {
    console.error("Add members error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Remove member from group (admin only)
router.delete("/:groupId/members/:userId", auth, async (req, res) => {
  try {
    const group = await Group.findById(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );

    if (!isAdmin) {
      return res
        .status(403)
        .json({ message: "Only admins can remove members" });
    }

    // Cannot remove the creator
    if (group.createdBy.toString() === req.params.userId) {
      return res.status(400).json({ message: "Cannot remove group creator" });
    }

    group.members = group.members.filter(
      (m) => m.toString() !== req.params.userId,
    );
    group.admins = group.admins.filter(
      (a) => a.toString() !== req.params.userId,
    );

    await group.save();
    await group.populate("members", "username avatar isOnline");

    broadcastGroupUpdate(req, group);
    res.json(group);
  } catch (error) {
    console.error("Remove member error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Leave group
router.delete("/:groupId/leave", auth, async (req, res) => {
  try {
    const group = await Group.findById(req.params.groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    // Creator cannot leave, must delete group
    if (group.createdBy.toString() === req.user._id.toString()) {
      return res
        .status(400)
        .json({ message: "Creator cannot leave. Delete the group instead." });
    }

    group.members = group.members.filter(
      (m) => m.toString() !== req.user._id.toString(),
    );
    group.admins = group.admins.filter(
      (a) => a.toString() !== req.user._id.toString(),
    );

    await group.save();
    await group.populate("members", "username avatar isOnline");
    await group.populate("admins", "username avatar");

    broadcastGroupUpdate(req, group);
    res.json({ message: "Left group successfully" });
  } catch (error) {
    console.error("Leave group error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Promote member to admin
router.post("/:groupId/promote/:userId", auth, async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const group = await Group.findById(groupId);

    if (!group) return res.status(404).json({ message: "Group not found" });

    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );
    if (!isAdmin)
      return res
        .status(403)
        .json({ message: "Only admins can promote members" });

    if (!group.members.includes(userId))
      return res
        .status(400)
        .json({ message: "User is not a member of this group" });

    if (group.admins.includes(userId))
      return res.status(400).json({ message: "User is already an admin" });

    group.admins.push(userId);
    await group.save();
    await group.populate("members", "username avatar isOnline");
    await group.populate("admins", "username avatar");

    broadcastGroupUpdate(req, group);
    res.json(group);
  } catch (error) {
    console.error("Promote admin error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// Demote admin to member
router.post("/:groupId/demote/:userId", auth, async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const group = await Group.findById(groupId);

    if (!group) return res.status(404).json({ message: "Group not found" });

    const isAdmin = group.admins.some(
      (a) => a.toString() === req.user._id.toString(),
    );
    if (!isAdmin)
      return res
        .status(403)
        .json({ message: "Only admins can demote members" });

    if (group.createdBy.toString() === userId)
      return res.status(400).json({ message: "Cannot demote group creator" });

    if (!group.admins.includes(userId))
      return res.status(400).json({ message: "User is not an admin" });

    group.admins = group.admins.filter((a) => a.toString() !== userId);
    await group.save();
    await group.populate("members", "username avatar isOnline");
    await group.populate("admins", "username avatar");

    broadcastGroupUpdate(req, group);
    res.json(group);
  } catch (error) {
    console.error("Demote admin error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
